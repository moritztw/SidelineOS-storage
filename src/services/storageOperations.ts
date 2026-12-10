import type {
  BenutzerSpeicherStatus,
  ClubSpeicherStatus,
  PluginCoreAdminScope,
  PluginDbScope,
  PluginSelfServiceStorageScope,
} from '@sidelineos/plugin-sdk';
import type {
  ApplyDefaultQuotaResult,
  CleanupProcessResult,
  CleanupQueueEntryDTO,
  MigrateClubNodeResult,
  MigrateScopeNodeResult,
  MigrateUserNodeResult,
  ReconcileClubUsageResult,
  ReconcileScopeUsageResult,
  ReconcileTeamUsageResult,
  ReconcileUserUsageResult,
  StorageJobRunDTO,
  StorageJobStatus,
  StorageJobType,
  StorageOwnerScopeType,
  StorageQuotaPolicyDTO,
} from '../types/storage';
import {
  formatQualifiedNodeId,
  isComparableSinglePartEtag,
  normalizeEtag,
  StorageRouterError,
} from './driverContract';
import type { StorageDriverRouter } from './driverRouter';
import {
  DEFAULT_QUOTA_BYTES,
  DEFAULT_SOFT_LIMIT_PERCENT,
  DEFAULT_USER_QUOTA_BYTES,
  formatOwnerScope,
  StorageValidationError,
  type ValidatedQuotaPolicyParams,
  type ValidatedScopeQuotaParams,
} from './validation';

/** Exponentielle Backoff-Staffel in Sekunden: 1m, 5m, 15m, 1h, 6h, 24h */
export const CLEANUP_BACKOFF_SECONDS = [60, 300, 900, 3600, 21600, 86400] as const;

interface QuotaPolicyRow {
  id: number;
  scope_type?: StorageOwnerScopeType;
  default_quota_bytes: string | number | null;
  default_soft_limit_percent: number;
  default_qualified_node_id: string | null;
  updated_at: string | Date;
}

interface ScopeOverrideRow {
  owner_scope: string;
  explicit_unlimited: boolean;
}

interface CleanupQueueRow {
  id: string | number;
  driver_id: string;
  node_id: string;
  object_key: string;
  attempts: number;
  last_error: string | null;
  next_retry_at: string | Date;
  created_at: string | Date;
}

interface JobRunRow {
  id: string | number;
  job_type: StorageJobType;
  owner_scope?: string | null;
  club_id: string | null;
  source_qualified_node_id: string | null;
  target_qualified_node_id: string | null;
  status: StorageJobStatus;
  objects_processed: number;
  bytes_processed: string | number;
  summary: string;
  created_at: string | Date;
}

function toIsoString(value: string | Date | undefined | null): string {
  if (!value) return new Date().toISOString();
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function toSafeNumber(value: string | number | null | undefined, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toNullableSafeNumber(
  value: string | number | null | undefined,
  fallback: number | null
): number | null {
  if (value === null) return null;
  if (value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function policyRowIdForScope(scopeType: StorageOwnerScopeType): number {
  return scopeType === 'user' ? 2 : 1;
}

function defaultQuotaFallbackForScope(scopeType: StorageOwnerScopeType): number {
  return scopeType === 'user' ? DEFAULT_USER_QUOTA_BYTES : DEFAULT_QUOTA_BYTES;
}

function objectPrefixForScope(scopeType: StorageOwnerScopeType, targetId: string): string {
  return scopeType === 'user' ? `users/${targetId}/` : `clubs/${targetId}/`;
}

function scopeDisplayLabel(scopeType: StorageOwnerScopeType, targetId: string): string {
  return scopeType === 'user' ? `Benutzer '${targetId}'` : `Verein '${targetId}'`;
}

export async function recordJobRun(
  db: PluginDbScope,
  params: {
    jobType: StorageJobType;
    ownerScope?: string | null;
    clubId?: string | null;
    sourceQualifiedNodeId?: string | null;
    targetQualifiedNodeId?: string | null;
    status: StorageJobStatus;
    objectsProcessed: number;
    bytesProcessed: number;
    summary: string;
  }
): Promise<void> {
  const derivedOwnerScope =
    params.ownerScope ?? (params.clubId ? formatOwnerScope('club', params.clubId) : null);

  await db.query(
    `INSERT INTO storage_job_runs (
       job_type,
       owner_scope,
       club_id,
       source_qualified_node_id,
       target_qualified_node_id,
       status,
       objects_processed,
       bytes_processed,
       summary
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      params.jobType,
      derivedOwnerScope,
      params.clubId ?? null,
      params.sourceQualifiedNodeId ?? null,
      params.targetQualifiedNodeId ?? null,
      params.status,
      params.objectsProcessed,
      params.bytesProcessed,
      params.summary,
    ]
  );
}

export async function listRecentJobRuns(
  db: PluginDbScope,
  limit = 25
): Promise<StorageJobRunDTO[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const res = await db.query<JobRunRow>(
    `SELECT id, job_type, owner_scope, club_id, source_qualified_node_id, target_qualified_node_id,
            status, objects_processed, bytes_processed, summary, created_at
     FROM storage_job_runs
     ORDER BY created_at DESC, id DESC
     LIMIT $1`,
    [safeLimit]
  );

  return res.rows.map((row) => ({
    id: toSafeNumber(row.id),
    jobType: row.job_type,
    ownerScope: row.owner_scope ?? (row.club_id ? formatOwnerScope('club', row.club_id) : null),
    clubId: row.club_id,
    sourceQualifiedNodeId: row.source_qualified_node_id,
    targetQualifiedNodeId: row.target_qualified_node_id,
    status: row.status,
    objectsProcessed: toSafeNumber(row.objects_processed),
    bytesProcessed: toSafeNumber(row.bytes_processed),
    summary: row.summary ?? '',
    createdAt: toIsoString(row.created_at),
  }));
}

export async function getExplicitUnlimitedScopes(
  db: PluginDbScope,
  scopeType?: StorageOwnerScopeType
): Promise<string[]> {
  if (scopeType) {
    const prefix = `${scopeType}:%`;
    const res = await db.query<ScopeOverrideRow>(
      `SELECT owner_scope, explicit_unlimited
       FROM scope_quota_overrides
       WHERE explicit_unlimited = TRUE AND owner_scope LIKE $1
       ORDER BY owner_scope ASC`,
      [prefix]
    );
    return res.rows.map((r) => r.owner_scope);
  }

  const res = await db.query<ScopeOverrideRow>(
    `SELECT owner_scope, explicit_unlimited
     FROM scope_quota_overrides
     WHERE explicit_unlimited = TRUE
     ORDER BY owner_scope ASC`
  );
  return res.rows.map((r) => r.owner_scope);
}

export async function getExplicitUnlimitedClubIds(db: PluginDbScope): Promise<string[]> {
  const scopes = await getExplicitUnlimitedScopes(db, 'club');
  return scopes.map((s) => s.slice('club:'.length));
}

export async function getExplicitUnlimitedUserUuids(db: PluginDbScope): Promise<string[]> {
  const scopes = await getExplicitUnlimitedScopes(db, 'user');
  return scopes.map((s) => s.slice('user:'.length));
}

export async function getScopeQuotaPolicy(
  db: PluginDbScope,
  scopeType: StorageOwnerScopeType,
  coreAdmin?: PluginCoreAdminScope
): Promise<StorageQuotaPolicyDTO> {
  const [policyRes, explicitUnlimitedScopes] = await Promise.all([
    db.query<QuotaPolicyRow>(
      `SELECT id, scope_type, default_quota_bytes, default_soft_limit_percent, default_qualified_node_id, updated_at
       FROM storage_quota_policies
       WHERE scope_type = $1`,
      [scopeType]
    ),
    getExplicitUnlimitedScopes(db, scopeType),
  ]);

  const explicitUnlimitedClubIds =
    scopeType === 'club' ? explicitUnlimitedScopes.map((s) => s.slice('club:'.length)) : [];

  const row = policyRes.rows[0];
  const scopeDefaultFallback = defaultQuotaFallbackForScope(scopeType);

  if (row) {
    return {
      scopeType,
      defaultQuotaBytes: toNullableSafeNumber(row.default_quota_bytes, scopeDefaultFallback),
      defaultSoftLimitPercent: toSafeNumber(
        row.default_soft_limit_percent,
        DEFAULT_SOFT_LIMIT_PERCENT
      ),
      defaultQualifiedNodeId: row.default_qualified_node_id ?? null,
      updatedAt: toIsoString(row.updated_at),
      explicitUnlimitedClubIds,
      explicitUnlimitedScopes,
    };
  }

  // Fallback auf Core-Standardwerte, falls Policy-Zeile noch nicht vorhanden ist
  let fallbackBytes: number | null = scopeDefaultFallback;
  let fallbackSoft = DEFAULT_SOFT_LIMIT_PERCENT;
  let fallbackNode: string | null = null;

  const coreGetter =
    scopeType === 'user'
      ? coreAdmin?.storageQuota?.getDefaultUserQuota
      : coreAdmin?.storageQuota?.getDefaultQuota;

  if (coreGetter) {
    try {
      const coreDefaults = await coreGetter();
      if (scopeType === 'user') {
        fallbackBytes = coreDefaults.defaultQuotaBytes;
      } else if (coreDefaults.defaultQuotaBytes !== null && coreDefaults.defaultQuotaBytes > 0) {
        fallbackBytes = coreDefaults.defaultQuotaBytes;
      }
      fallbackSoft = coreDefaults.defaultSoftLimitPercent;
      fallbackNode =
        coreDefaults.defaultNodeId && coreDefaults.defaultNodeId !== 'default'
          ? coreDefaults.defaultNodeId
          : null;
    } catch {
      // Lokale Defaults beibehalten
    }
  }

  return {
    scopeType,
    defaultQuotaBytes: fallbackBytes,
    defaultSoftLimitPercent: fallbackSoft,
    defaultQualifiedNodeId: fallbackNode,
    updatedAt: new Date().toISOString(),
    explicitUnlimitedClubIds,
    explicitUnlimitedScopes,
  };
}

export async function updateScopeQuotaPolicy(
  db: PluginDbScope,
  scopeType: StorageOwnerScopeType,
  input: ValidatedQuotaPolicyParams,
  coreAdmin?: PluginCoreAdminScope
): Promise<StorageQuotaPolicyDTO> {
  const current = await getScopeQuotaPolicy(db, scopeType, coreAdmin);
  const nextQuotaBytes = input.hasDefaultQuotaBytes
    ? input.defaultQuotaBytes ?? null
    : current.defaultQuotaBytes;
  const nextSoftLimit = input.defaultSoftLimitPercent ?? current.defaultSoftLimitPercent;
  const nextDefaultNodeId = input.hasDefaultQualifiedNodeId
    ? input.defaultQualifiedNodeId ?? null
    : current.defaultQualifiedNodeId;

  const updatedAt = new Date().toISOString();
  const rowId = policyRowIdForScope(scopeType);

  await db.query(
    `INSERT INTO storage_quota_policies (
       id,
       scope_type,
       default_quota_bytes,
       default_soft_limit_percent,
       default_qualified_node_id,
       updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (scope_type) DO UPDATE SET
       default_quota_bytes = EXCLUDED.default_quota_bytes,
       default_soft_limit_percent = EXCLUDED.default_soft_limit_percent,
       default_qualified_node_id = EXCLUDED.default_qualified_node_id,
       updated_at = EXCLUDED.updated_at`,
    [rowId, scopeType, nextQuotaBytes, nextSoftLimit, nextDefaultNodeId, updatedAt]
  );

  let coreSynced = false;
  if (scopeType === 'user') {
    if (coreAdmin?.storageQuota?.setDefaultUserQuota) {
      await coreAdmin.storageQuota.setDefaultUserQuota({
        defaultQuotaBytes: nextQuotaBytes,
        defaultSoftLimitPercent: nextSoftLimit,
        defaultNodeId: nextDefaultNodeId ?? 'default',
      });
      coreSynced = true;
    }
  } else if (coreAdmin?.storageQuota?.setDefaultQuota) {
    await coreAdmin.storageQuota.setDefaultQuota({
      defaultQuotaBytes: nextQuotaBytes,
      defaultSoftLimitPercent: nextSoftLimit,
      defaultNodeId: nextDefaultNodeId ?? 'default',
    });
    coreSynced = true;
  }

  const explicitUnlimitedScopes = await getExplicitUnlimitedScopes(db, scopeType);
  const explicitUnlimitedClubIds =
    scopeType === 'club' ? explicitUnlimitedScopes.map((s) => s.slice('club:'.length)) : [];

  return {
    scopeType,
    defaultQuotaBytes: nextQuotaBytes,
    defaultSoftLimitPercent: nextSoftLimit,
    defaultQualifiedNodeId: nextDefaultNodeId,
    updatedAt,
    explicitUnlimitedClubIds,
    explicitUnlimitedScopes,
    coreSynced,
  };
}

export async function getQuotaPolicy(
  db: PluginDbScope,
  coreAdmin?: PluginCoreAdminScope
): Promise<StorageQuotaPolicyDTO> {
  return getScopeQuotaPolicy(db, 'club', coreAdmin);
}

export async function updateQuotaPolicy(
  db: PluginDbScope,
  input: ValidatedQuotaPolicyParams,
  coreAdmin?: PluginCoreAdminScope
): Promise<StorageQuotaPolicyDTO> {
  return updateScopeQuotaPolicy(db, 'club', input, coreAdmin);
}

export async function getUserQuotaPolicy(
  db: PluginDbScope,
  coreAdmin?: PluginCoreAdminScope
): Promise<StorageQuotaPolicyDTO> {
  return getScopeQuotaPolicy(db, 'user', coreAdmin);
}

export async function updateUserQuotaPolicy(
  db: PluginDbScope,
  input: ValidatedQuotaPolicyParams,
  coreAdmin?: PluginCoreAdminScope
): Promise<StorageQuotaPolicyDTO> {
  return updateScopeQuotaPolicy(db, 'user', input, coreAdmin);
}

export async function setScopeQuotaWithOverride(
  db: PluginDbScope,
  scopeType: StorageOwnerScopeType,
  targetId: string,
  params: ValidatedScopeQuotaParams,
  coreAdmin: PluginCoreAdminScope
): Promise<{ speicher: ClubSpeicherStatus | BenutzerSpeicherStatus; explicitUnlimited: boolean }> {
  if (!coreAdmin.storageQuota) {
    throw new StorageValidationError(
      'Capability `core:storage-quota-manage` ist nicht freigegeben.',
      'CAPABILITY_REQUIRED',
      403
    );
  }

  let speicher: ClubSpeicherStatus | BenutzerSpeicherStatus | null = null;
  if (scopeType === 'user') {
    if (!coreAdmin.storageQuota.setUserQuota) {
      throw new StorageValidationError(
        'Die laufende SidelineOS-Core-Version unterstützt `storageQuota.setUserQuota` nicht.',
        'CORE_FEATURE_UNAVAILABLE',
        501
      );
    }
    speicher = await coreAdmin.storageQuota.setUserQuota(targetId, {
      quotaBytes: params.quotaBytes,
      softLimitPercent: params.softLimitPercent,
    });
  } else {
    speicher = await coreAdmin.storageQuota.setClubQuota(targetId, {
      quotaBytes: params.quotaBytes,
      softLimitPercent: params.softLimitPercent,
    });
  }

  if (!speicher) {
    throw new StorageValidationError(
      `${scopeDisplayLabel(scopeType, targetId)} wurde nicht gefunden.`,
      scopeType === 'user' ? 'USER_NOT_FOUND' : 'CLUB_NOT_FOUND',
      404
    );
  }

  const explicitUnlimited = params.quotaBytes === null && params.explicitUnlimited;
  const ownerScope = formatOwnerScope(scopeType, targetId);

  await db.query(
    `INSERT INTO scope_quota_overrides (owner_scope, explicit_unlimited, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (owner_scope) DO UPDATE SET
       explicit_unlimited = EXCLUDED.explicit_unlimited,
       updated_at = EXCLUDED.updated_at`,
    [ownerScope, explicitUnlimited, new Date().toISOString()]
  );

  return { speicher, explicitUnlimited };
}

export async function setClubQuotaWithOverride(
  db: PluginDbScope,
  clubId: string,
  params: ValidatedScopeQuotaParams,
  coreAdmin: PluginCoreAdminScope
): Promise<{ speicher: ClubSpeicherStatus; explicitUnlimited: boolean }> {
  return setScopeQuotaWithOverride(db, 'club', clubId, params, coreAdmin);
}

export async function setUserQuotaWithOverride(
  db: PluginDbScope,
  userUuid: string,
  params: ValidatedScopeQuotaParams,
  coreAdmin: PluginCoreAdminScope
): Promise<{ speicher: BenutzerSpeicherStatus; explicitUnlimited: boolean }> {
  return setScopeQuotaWithOverride(db, 'user', userUuid, params, coreAdmin);
}

export async function applyDefaultQuotaToClubs(
  db: PluginDbScope,
  requestedClubIds: string[] | undefined,
  coreAdmin: PluginCoreAdminScope
): Promise<ApplyDefaultQuotaResult> {
  if (!coreAdmin.storageQuota) {
    throw new StorageValidationError(
      'Capability `core:storage-quota-manage` ist nicht freigegeben.',
      'CAPABILITY_REQUIRED',
      403
    );
  }

  const policy = await getQuotaPolicy(db, coreAdmin);
  const effectiveDefaultBytes = policy.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES;
  const explicitUnlimitedSet = new Set(policy.explicitUnlimitedClubIds);

  let targetIds: string[];
  if (Array.isArray(requestedClubIds) && requestedClubIds.length > 0) {
    targetIds = Array.from(new Set(requestedClubIds.map((id) => id.trim()).filter(Boolean)));
  } else if (coreAdmin.org?.listClubs) {
    const clubs = await coreAdmin.org.listClubs();
    targetIds = clubs.map((c) => c.id);
  } else {
    targetIds = [];
  }

  const appliedClubIds: string[] = [];
  const skippedAlreadyConfigured: string[] = [];
  const skippedExplicitUnlimited: string[] = [];

  for (const clubId of targetIds) {
    if (explicitUnlimitedSet.has(clubId)) {
      skippedExplicitUnlimited.push(clubId);
      continue;
    }

    const currentStorage = await coreAdmin.storageQuota.getClubStorage(clubId);
    if (!currentStorage) {
      continue;
    }

    if (currentStorage.quotaBytes !== null) {
      skippedAlreadyConfigured.push(clubId);
      continue;
    }

    await coreAdmin.storageQuota.setClubQuota(clubId, {
      quotaBytes: effectiveDefaultBytes,
      softLimitPercent: policy.defaultSoftLimitPercent,
    });
    appliedClubIds.push(clubId);
  }

  return {
    appliedClubIds,
    skippedAlreadyConfigured,
    skippedExplicitUnlimited,
    defaultQuotaBytes: effectiveDefaultBytes,
    defaultSoftLimitPercent: policy.defaultSoftLimitPercent,
  };
}

/**
 * Exakter, paginierter Verbrauchsabgleich über `driver.listObjects` für
 * `clubs/<clubId>/` bzw. `users/<userUuid>/`.
 */
export async function reconcileScopeStorageUsage(params: {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  nodeIdOverride?: string;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin: PluginCoreAdminScope;
}): Promise<ReconcileScopeUsageResult> {
  const { scopeType, targetId, nodeIdOverride, db, router, coreAdmin } = params;

  if (!coreAdmin.storageQuota) {
    throw new StorageValidationError(
      'Capability `core:storage-quota-manage` ist nicht freigegeben.',
      'CAPABILITY_REQUIRED',
      403
    );
  }

  if (scopeType === 'user' && !coreAdmin.storageQuota.reconcileUserUsage) {
    throw new StorageValidationError(
      'Die laufende SidelineOS-Core-Version unterstützt `storageQuota.reconcileUserUsage` nicht.',
      'CORE_FEATURE_UNAVAILABLE',
      501
    );
  }

  const ownerScope = formatOwnerScope(scopeType, targetId);
  const existingStorage =
    scopeType === 'user'
      ? await coreAdmin.storageQuota.getUserStorage?.(targetId)
      : await coreAdmin.storageQuota.getClubStorage(targetId);

  const coreNodeId =
    scopeType === 'user'
      ? await coreAdmin.storageNodes?.getUserNode?.(targetId)
      : await coreAdmin.storageNodes?.getClubNode(targetId);

  const rawNodeId = nodeIdOverride ?? existingStorage?.nodeId ?? coreNodeId ?? 'default';

  let resolvedQualifiedNodeId: string | null = null;
  let objectsCounted = 0;
  let exactUsedBytes = 0;

  try {
    const target = await router.resolveDriverAndNode(rawNodeId);
    resolvedQualifiedNodeId = target.qualifiedNodeId;
    const prefix = objectPrefixForScope(scopeType, targetId);

    let cursor: string | undefined = undefined;
    let guard = 0;
    while (guard < 10_000) {
      guard += 1;
      const page = await target.driver.listObjects({
        nodeId: target.nodeId,
        prefix,
        cursor,
        limit: 1000,
      });

      for (const obj of page.objects) {
        objectsCounted += 1;
        exactUsedBytes += Math.max(0, Math.trunc(obj.size));
      }

      if (!page.isTruncated || !page.nextCursor || page.nextCursor === cursor) {
        break;
      }
      cursor = page.nextCursor;
    }

    const updated =
      scopeType === 'user'
        ? (await coreAdmin.storageQuota.reconcileUserUsage!(targetId, exactUsedBytes)) ?? null
        : await coreAdmin.storageQuota.reconcileClubUsage(targetId, exactUsedBytes);

    await recordJobRun(db, {
      jobType: 'RECONCILE',
      ownerScope,
      clubId: scopeType === 'club' ? targetId : null,
      sourceQualifiedNodeId: target.qualifiedNodeId,
      status: 'SUCCEEDED',
      objectsProcessed: objectsCounted,
      bytesProcessed: exactUsedBytes,
      summary: `Verbrauchsabgleich (${ownerScope}) abgeschlossen: ${objectsCounted} Objekte (${exactUsedBytes} Bytes) auf ${target.qualifiedNodeId}.`,
    });

    return {
      scopeType,
      targetId,
      ownerScope,
      ...(scopeType === 'club' ? { clubId: targetId } : { userUuid: targetId }),
      qualifiedNodeId: target.qualifiedNodeId,
      driverId: target.driverId,
      nodeId: target.nodeId,
      objectsCounted,
      exactUsedBytes,
      previousUsedBytes: existingStorage?.usedBytes ?? null,
      storage: updated,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Verbrauchsabgleich fehlgeschlagen.';
    await recordJobRun(db, {
      jobType: 'RECONCILE',
      ownerScope,
      clubId: scopeType === 'club' ? targetId : null,
      sourceQualifiedNodeId: resolvedQualifiedNodeId ?? rawNodeId,
      status: 'FAILED',
      objectsProcessed: objectsCounted,
      bytesProcessed: exactUsedBytes,
      summary: `Verbrauchsabgleich (${ownerScope}) fehlgeschlagen: ${message}`,
    });
    throw err;
  }
}

export async function reconcileClubStorageUsage(params: {
  clubId: string;
  nodeIdOverride?: string;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin: PluginCoreAdminScope;
}): Promise<ReconcileClubUsageResult> {
  const result = await reconcileScopeStorageUsage({
    scopeType: 'club',
    targetId: params.clubId,
    nodeIdOverride: params.nodeIdOverride,
    db: params.db,
    router: params.router,
    coreAdmin: params.coreAdmin,
  });
  return { ...result, clubId: params.clubId };
}

export async function reconcileUserStorageUsage(params: {
  userUuid: string;
  nodeIdOverride?: string;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin: PluginCoreAdminScope;
}): Promise<ReconcileUserUsageResult> {
  const result = await reconcileScopeStorageUsage({
    scopeType: 'user',
    targetId: params.userUuid,
    nodeIdOverride: params.nodeIdOverride,
    db: params.db,
    router: params.router,
    coreAdmin: params.coreAdmin,
  });
  return { ...result, userUuid: params.userUuid };
}

/**
 * Exakter, paginierter Verbrauchsabgleich für optionale Team-Unterkontingente
 * über den Präfix `clubs/<clubId>/teams/<teamId>/` auf dem Vereins-Node.
 */
export async function reconcileTeamStorageUsage(params: {
  clubId: string;
  teamId: string;
  nodeIdOverride?: string;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin: PluginCoreAdminScope;
}): Promise<ReconcileTeamUsageResult> {
  const { clubId, teamId, nodeIdOverride, db, router, coreAdmin } = params;

  if (!coreAdmin.storageQuota?.reconcileTeamUsage) {
    throw new StorageValidationError(
      'Die laufende SidelineOS-Core-Version unterstützt `storageQuota.reconcileTeamUsage` nicht.',
      'CORE_FEATURE_UNAVAILABLE',
      501
    );
  }

  const ownerScope = `team:${teamId}` as const;
  const [existingTeamStorage, clubStorage, clubNodeId] = await Promise.all([
    coreAdmin.storageQuota.getTeamStorage?.(teamId) ?? Promise.resolve(null),
    coreAdmin.storageQuota.getClubStorage(clubId),
    coreAdmin.storageNodes?.getClubNode(clubId) ?? Promise.resolve(null),
  ]);

  const rawNodeId = nodeIdOverride ?? clubStorage?.nodeId ?? clubNodeId ?? 'default';
  let resolvedQualifiedNodeId: string | null = null;
  let objectsCounted = 0;
  let exactUsedBytes = 0;

  try {
    const target = await router.resolveDriverAndNode(rawNodeId);
    resolvedQualifiedNodeId = target.qualifiedNodeId;
    const prefix = `clubs/${clubId}/teams/${teamId}/`;

    let cursor: string | undefined = undefined;
    let guard = 0;
    while (guard < 10_000) {
      guard += 1;
      const page = await target.driver.listObjects({
        nodeId: target.nodeId,
        prefix,
        cursor,
        limit: 1000,
      });

      for (const obj of page.objects) {
        objectsCounted += 1;
        exactUsedBytes += Math.max(0, Math.trunc(obj.size));
      }

      if (!page.isTruncated || !page.nextCursor || page.nextCursor === cursor) {
        break;
      }
      cursor = page.nextCursor;
    }

    const updated = (await coreAdmin.storageQuota.reconcileTeamUsage(teamId, exactUsedBytes)) ?? null;

    await recordJobRun(db, {
      jobType: 'RECONCILE',
      ownerScope,
      clubId,
      sourceQualifiedNodeId: target.qualifiedNodeId,
      status: 'SUCCEEDED',
      objectsProcessed: objectsCounted,
      bytesProcessed: exactUsedBytes,
      summary: `Team-Verbrauchsabgleich (${ownerScope}) abgeschlossen: ${objectsCounted} Objekte (${exactUsedBytes} Bytes) auf ${target.qualifiedNodeId}.`,
    });

    return {
      teamId,
      clubId,
      ownerScope,
      qualifiedNodeId: target.qualifiedNodeId,
      driverId: target.driverId,
      nodeId: target.nodeId,
      objectsCounted,
      exactUsedBytes,
      previousUsedBytes: existingTeamStorage?.usedBytes ?? null,
      storage: updated,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Team-Verbrauchsabgleich fehlgeschlagen.';
    await recordJobRun(db, {
      jobType: 'RECONCILE',
      ownerScope,
      clubId,
      sourceQualifiedNodeId: resolvedQualifiedNodeId ?? rawNodeId,
      status: 'FAILED',
      objectsProcessed: objectsCounted,
      bytesProcessed: exactUsedBytes,
      summary: `Team-Verbrauchsabgleich (${ownerScope}) fehlgeschlagen: ${message}`,
    });
    throw err;
  }
}

/**
 * Verifizierte Scope-Migration zwischen beliebigen Nodes (Club oder Benutzer),
 * sowohl innerhalb desselben Drivers als auch über unterschiedliche Driver (Cross-Driver).
 * Unterstützt sowohl Sysadmin-Migrationen als auch mandantenisolierte Self-Service-Migrationen.
 */
export async function migrateScopeBetweenNodes(params: {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  targetQualifiedNodeId: string;
  targetNodeIdToAssign?: string;
  cleanupDelayMinutes?: number;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin?: PluginCoreAdminScope;
  selfServiceStorage?: PluginSelfServiceStorageScope;
  skipCoreReconcile?: boolean;
}): Promise<MigrateScopeNodeResult> {
  const {
    scopeType,
    targetId,
    targetQualifiedNodeId,
    targetNodeIdToAssign,
    db,
    router,
    coreAdmin,
    selfServiceStorage,
    skipCoreReconcile = false,
  } = params;
  const cleanupDelayMinutes = params.cleanupDelayMinutes ?? 60;
  const ownerScope = formatOwnerScope(scopeType, targetId);

  if (!selfServiceStorage) {
    if (!coreAdmin?.storageNodes) {
      throw new StorageValidationError(
        'Capability `core:storage-nodes-manage` ist nicht freigegeben.',
        'CAPABILITY_REQUIRED',
        403
      );
    }

    if (scopeType === 'user' && !coreAdmin.storageNodes.assignUserNode) {
      throw new StorageValidationError(
        'Die laufende SidelineOS-Core-Version unterstützt `storageNodes.assignUserNode` nicht.',
        'CORE_FEATURE_UNAVAILABLE',
        501
      );
    }
  }

  // 1) Ziel-Node prüfen: muss existieren und status === 'ACTIVE' haben
  const allNodes = await router.listAllNodes();
  const targetTarget = await router.resolveDriverAndNode(targetQualifiedNodeId);
  const targetDescriptor = allNodes.find(
    (n) =>
      n.qualifiedNodeId === targetTarget.qualifiedNodeId ||
      (n.driverId === targetTarget.driverId && n.nodeId === targetTarget.nodeId)
  );

  if (!targetDescriptor) {
    throw new StorageValidationError(
      `Ziel-Node '${targetTarget.qualifiedNodeId}' existiert nicht bei den registrierten Drivern.`,
      'TARGET_NODE_NOT_FOUND',
      404
    );
  }

  if (targetDescriptor.status !== 'ACTIVE') {
    throw new StorageValidationError(
      `Ziel-Node '${targetDescriptor.qualifiedNodeId}' hat Status '${targetDescriptor.status}' und akzeptiert keine Migrationen (erforderlich: ACTIVE).`,
      'TARGET_NODE_NOT_ACTIVE',
      409
    );
  }

  // 2) Quell-Node ermitteln
  let rawSourceNodeId = 'default';
  if (selfServiceStorage) {
    const ownStatus = await selfServiceStorage.getOwnStorageStatus();
    rawSourceNodeId = ownStatus?.nodeId ?? 'default';
  } else if (coreAdmin?.storageNodes) {
    const coreNodeId =
      scopeType === 'user'
        ? await coreAdmin.storageNodes.getUserNode?.(targetId)
        : await coreAdmin.storageNodes.getClubNode(targetId);

    const coreStorageNodeId =
      scopeType === 'user'
        ? (await coreAdmin.storageQuota?.getUserStorage?.(targetId))?.nodeId
        : (await coreAdmin.storageQuota?.getClubStorage(targetId))?.nodeId;

    rawSourceNodeId = coreNodeId ?? coreStorageNodeId ?? 'default';
  }

  const sourceTarget = await router.resolveDriverAndNode(rawSourceNodeId);

  if (sourceTarget.qualifiedNodeId === targetTarget.qualifiedNodeId) {
    throw new StorageValidationError(
      `${scopeDisplayLabel(scopeType, targetId)} liegt bereits auf Node '${targetTarget.qualifiedNodeId}'.`,
      'SAME_NODE_MIGRATION',
      400
    );
  }

  let objectsMigrated = 0;
  let bytesMigrated = 0;
  const migratedSourceKeys: string[] = [];

  try {
    const prefix = objectPrefixForScope(scopeType, targetId);
    const sourceKeys: Array<{ key: string; size: number; etag?: string; contentType?: string }> = [];

    let cursor: string | undefined = undefined;
    let guard = 0;
    while (guard < 10_000) {
      guard += 1;
      const page = await sourceTarget.driver.listObjects({
        nodeId: sourceTarget.nodeId,
        prefix,
        cursor,
        limit: 1000,
      });

      for (const obj of page.objects) {
        sourceKeys.push({
          key: obj.key,
          size: obj.size,
          etag: obj.etag,
          contentType: obj.contentType,
        });
      }

      if (!page.isTruncated || !page.nextCursor || page.nextCursor === cursor) {
        break;
      }
      cursor = page.nextCursor;
    }

    // 3) Stream-Kopie & Verifikation jedes Objekts
    for (const item of sourceKeys) {
      const readRes = await sourceTarget.driver.readObjectStream({
        nodeId: sourceTarget.nodeId,
        key: item.key,
      });

      const expectedSize = readRes.body.byteLength;
      if (readRes.size !== expectedSize) {
        throw new StorageRouterError(
          `Quellobjekt '${item.key}' meldete widersprüchliche Größe (${readRes.size} vs. ${expectedSize} Bytes).`,
          'DRIVER_OPERATION_FAILED',
          502
        );
      }

      const writeRes = await targetTarget.driver.writeObjectStream({
        nodeId: targetTarget.nodeId,
        key: item.key,
        body: readRes.body,
        contentType: readRes.contentType ?? item.contentType,
      });

      const statRes = await targetTarget.driver.statObject({
        nodeId: targetTarget.nodeId,
        key: item.key,
      });

      if (!statRes) {
        throw new StorageRouterError(
          `Verifikation fehlgeschlagen: Objekt '${item.key}' auf Ziel-Node '${targetTarget.qualifiedNodeId}' nicht auffindbar.`,
          'DRIVER_OPERATION_FAILED',
          502
        );
      }

      if (statRes.size !== expectedSize) {
        throw new StorageRouterError(
          `Verifikation fehlgeschlagen für '${item.key}': erwartete Größe ${expectedSize} Bytes, gefunden ${statRes.size} Bytes.`,
          'DRIVER_OPERATION_FAILED',
          502
        );
      }

      const writeEtag = normalizeEtag(writeRes.etag);
      const statEtag = normalizeEtag(statRes.etag);
      if (writeEtag && statEtag && writeEtag !== statEtag) {
        throw new StorageRouterError(
          `ETag-Verifikation fehlgeschlagen für '${item.key}': Write-ETag '${writeEtag}' != Stat-ETag '${statEtag}'.`,
          'DRIVER_OPERATION_FAILED',
          502
        );
      }

      const sourceEtag = normalizeEtag(readRes.etag ?? item.etag);
      if (
        sourceTarget.driverId === targetTarget.driverId &&
        sourceEtag &&
        statEtag &&
        isComparableSinglePartEtag(sourceEtag) &&
        isComparableSinglePartEtag(statEtag) &&
        sourceEtag !== statEtag
      ) {
        throw new StorageRouterError(
          `ETag-Abweichung zwischen Quell- und Zielobjekt '${item.key}' (${sourceEtag} != ${statEtag}).`,
          'DRIVER_OPERATION_FAILED',
          502
        );
      }

      objectsMigrated += 1;
      bytesMigrated += expectedSize;
      migratedSourceKeys.push(item.key);
    }

    // 4) Nach 100 % verifizierter Übertragung atomar im Core umschalten
    let updatedStorage = selfServiceStorage
      ? await selfServiceStorage.assignOwnNode(targetNodeIdToAssign ?? targetTarget.qualifiedNodeId)
      : scopeType === 'user'
        ? await coreAdmin!.storageNodes!.assignUserNode!(targetId, targetTarget.qualifiedNodeId)
        : await coreAdmin!.storageNodes!.assignClubNode(targetId, targetTarget.qualifiedNodeId);

    // 5) Verbrauch synchronisieren (im Self-Service-Modus ohne Sysadmin-Rechte überspringen)
    if (!skipCoreReconcile && coreAdmin?.storageQuota) {
      const reconciled =
        scopeType === 'user'
          ? await coreAdmin.storageQuota.reconcileUserUsage?.(targetId, bytesMigrated)
          : await coreAdmin.storageQuota.reconcileClubUsage(targetId, bytesMigrated);
      if (reconciled) {
        updatedStorage = reconciled;
      }
    }

    // 6) Quellobjekte verzögert in die zentrale Cleanup-Queue einplanen
    const nextRetryAt = new Date(Date.now() + cleanupDelayMinutes * 60 * 1000).toISOString();
    for (const key of migratedSourceKeys) {
      await db.query(
        `INSERT INTO cleanup_queue (driver_id, node_id, object_key, attempts, last_error, next_retry_at)
         VALUES ($1, $2, $3, 0, NULL, $4)`,
        [sourceTarget.driverId, sourceTarget.nodeId, key, nextRetryAt]
      );
    }

    const crossDriver = sourceTarget.driverId !== targetTarget.driverId;

    await recordJobRun(db, {
      jobType: 'MIGRATE',
      ownerScope,
      clubId: scopeType === 'club' ? targetId : null,
      sourceQualifiedNodeId: sourceTarget.qualifiedNodeId,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      status: 'SUCCEEDED',
      objectsProcessed: objectsMigrated,
      bytesProcessed: bytesMigrated,
      summary: `${crossDriver ? 'Cross-Driver-Migration' : 'Node-Migration'} (${ownerScope}) verifiziert abgeschlossen: ${objectsMigrated} Objekte (${bytesMigrated} Bytes) von ${sourceTarget.qualifiedNodeId} nach ${targetTarget.qualifiedNodeId}.`,
    });

    return {
      scopeType,
      targetId,
      ownerScope,
      ...(scopeType === 'club' ? { clubId: targetId } : { userUuid: targetId }),
      sourceQualifiedNodeId: sourceTarget.qualifiedNodeId,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      sourceDriverId: sourceTarget.driverId,
      targetDriverId: targetTarget.driverId,
      crossDriver,
      objectsMigrated,
      bytesMigrated,
      cleanupScheduledCount: migratedSourceKeys.length,
      cleanupDelayMinutes,
      storage: updatedStorage,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Migration fehlgeschlagen.';
    await recordJobRun(db, {
      jobType: 'MIGRATE',
      ownerScope,
      clubId: scopeType === 'club' ? targetId : null,
      sourceQualifiedNodeId: sourceTarget.qualifiedNodeId,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      status: 'FAILED',
      objectsProcessed: objectsMigrated,
      bytesProcessed: bytesMigrated,
      summary: `Migration (${ownerScope}) abgebrochen (${sourceTarget.qualifiedNodeId} -> ${targetTarget.qualifiedNodeId}): ${message}`,
    });
    throw err;
  }
}

export async function migrateClubBetweenNodes(params: {
  clubId: string;
  targetQualifiedNodeId: string;
  cleanupDelayMinutes?: number;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin: PluginCoreAdminScope;
}): Promise<MigrateClubNodeResult> {
  const result = await migrateScopeBetweenNodes({
    scopeType: 'club',
    targetId: params.clubId,
    targetQualifiedNodeId: params.targetQualifiedNodeId,
    cleanupDelayMinutes: params.cleanupDelayMinutes,
    db: params.db,
    router: params.router,
    coreAdmin: params.coreAdmin,
  });
  return { ...result, clubId: params.clubId };
}

export async function migrateUserBetweenNodes(params: {
  userUuid: string;
  targetQualifiedNodeId: string;
  cleanupDelayMinutes?: number;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin: PluginCoreAdminScope;
}): Promise<MigrateUserNodeResult> {
  const result = await migrateScopeBetweenNodes({
    scopeType: 'user',
    targetId: params.userUuid,
    targetQualifiedNodeId: params.targetQualifiedNodeId,
    cleanupDelayMinutes: params.cleanupDelayMinutes,
    db: params.db,
    router: params.router,
    coreAdmin: params.coreAdmin,
  });
  return { ...result, userUuid: params.userUuid };
}

export async function listCleanupQueue(
  db: PluginDbScope,
  limit = 100
): Promise<CleanupQueueEntryDTO[]> {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
  const res = await db.query<CleanupQueueRow>(
    `SELECT id, driver_id, node_id, object_key, attempts, last_error, next_retry_at, created_at
     FROM cleanup_queue
     ORDER BY next_retry_at ASC, id ASC
     LIMIT $1`,
    [safeLimit]
  );

  return res.rows.map((row) => ({
    id: toSafeNumber(row.id),
    driverId: row.driver_id,
    nodeId: row.node_id,
    qualifiedNodeId: formatQualifiedNodeId(row.driver_id, row.node_id),
    objectKey: row.object_key,
    attempts: toSafeNumber(row.attempts),
    lastError: row.last_error,
    nextRetryAt: toIsoString(row.next_retry_at),
    createdAt: toIsoString(row.created_at),
  }));
}

export async function countCleanupQueue(
  db: PluginDbScope
): Promise<{ dueCount: number; totalCount: number }> {
  const nowIso = new Date().toISOString();
  const [dueRes, totalRes] = await Promise.all([
    db.query<{ count: string | number }>(
      'SELECT COUNT(*) AS count FROM cleanup_queue WHERE next_retry_at <= $1',
      [nowIso]
    ),
    db.query<{ count: string | number }>('SELECT COUNT(*) AS count FROM cleanup_queue'),
  ]);

  return {
    dueCount: toSafeNumber(dueRes.rows[0]?.count),
    totalCount: toSafeNumber(totalRes.rows[0]?.count),
  };
}

export async function removeCleanupQueueEntry(db: PluginDbScope, id: number): Promise<boolean> {
  const res = await db.query('DELETE FROM cleanup_queue WHERE id = $1', [id]);
  return res.rowCount > 0;
}

export async function processCleanupQueue(
  db: PluginDbScope,
  router: StorageDriverRouter,
  options: { limit?: number; includeScheduled?: boolean } = {}
): Promise<CleanupProcessResult> {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 100)));
  const nowIso = new Date().toISOString();

  const res = options.includeScheduled
    ? await db.query<CleanupQueueRow>(
        `SELECT id, driver_id, node_id, object_key, attempts, last_error, next_retry_at, created_at
         FROM cleanup_queue
         ORDER BY next_retry_at ASC, id ASC
         LIMIT $1`,
        [safeLimit]
      )
    : await db.query<CleanupQueueRow>(
        `SELECT id, driver_id, node_id, object_key, attempts, last_error, next_retry_at, created_at
         FROM cleanup_queue
         WHERE next_retry_at <= $1
         ORDER BY next_retry_at ASC, id ASC
         LIMIT $2`,
        [nowIso, safeLimit]
      );

  let deleted = 0;
  let rescheduled = 0;
  const errors: CleanupProcessResult['errors'] = [];

  for (const row of res.rows) {
    const id = toSafeNumber(row.id);
    const driver = router.getDriver(row.driver_id);

    try {
      if (!driver) {
        throw new Error(`Storage-Driver '${row.driver_id}' ist derzeit nicht registriert.`);
      }
      await driver.deleteObject({ nodeId: row.node_id, key: row.object_key });
      await db.query('DELETE FROM cleanup_queue WHERE id = $1', [id]);
      deleted += 1;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Löschung fehlgeschlagen.';
      const nextAttempt = toSafeNumber(row.attempts) + 1;
      const backoffIdx = Math.min(nextAttempt - 1, CLEANUP_BACKOFF_SECONDS.length - 1);
      const backoffSeconds = CLEANUP_BACKOFF_SECONDS[Math.max(0, backoffIdx)];
      const nextRetryAt = new Date(Date.now() + backoffSeconds * 1000).toISOString();

      await db.query(
        `UPDATE cleanup_queue
         SET attempts = $1, last_error = $2, next_retry_at = $3
         WHERE id = $4`,
        [nextAttempt, errorMsg, nextRetryAt, id]
      );
      rescheduled += 1;
      errors.push({
        id,
        driverId: row.driver_id,
        nodeId: row.node_id,
        objectKey: row.object_key,
        error: errorMsg,
      });
    }
  }

  const processed = res.rows.length;
  if (processed > 0) {
    await recordJobRun(db, {
      jobType: 'CLEANUP',
      status: rescheduled === 0 ? 'SUCCEEDED' : 'FAILED',
      objectsProcessed: deleted,
      bytesProcessed: 0,
      summary: `Cleanup-Lauf: ${deleted} von ${processed} Objekten gelöscht, ${rescheduled} erneut eingeplant.`,
    });
  }

  return {
    processed,
    deleted,
    rescheduled,
    errors,
  };
}
