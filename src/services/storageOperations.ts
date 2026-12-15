import type {
  BenutzerSpeicherStatus,
  PluginCoreAdminScope,
  PluginDbScope,
  PluginSelfServiceStorageScope,
  SpaceSpeicherStatus,
  StorageDriverNodeDescriptor,
} from '@sidelineos/plugin-sdk';
import type {
  ApplyDefaultQuotaResult,
  CleanupProcessResult,
  CleanupQueueEntryDTO,
  CopyScopeObjectItemInput,
  CopyScopeObjectsResult,
  MigrateScopeNodeResult,
  MigrateScopeObjectsResult,
  MigrateSpaceNodeResult,
  MigrateUserNodeResult,
  ReconcileScopeUsageResult,
  ReconcileSpaceUsageResult,
  ReconcileUserUsageResult,
  StorageJobRunDTO,
  StorageJobStatus,
  StorageJobType,
  StorageOwnerScope,
  StorageOwnerScopeType,
  StoragePoolKind,
  StorageQuotaPolicyDTO,
  StorageStatusSnapshotDTO,
} from '../types/storage';
import {
  formatQualifiedNodeId,
  isComparableSinglePartEtag,
  normalizeEtag,
  StorageRouterError,
} from './driverContract';
import type { ResolvedDriverTarget, StorageDriverRouter } from './driverRouter';
import {
  deriveScopeAndPluginFromKey,
  getObjectLocation,
  inferPoolKindForNode,
  listObjectLocations,
  upsertObjectLocation,
} from './objectLocations';
import {
  DEFAULT_QUOTA_BYTES,
  DEFAULT_SOFT_LIMIT_PERCENT,
  DEFAULT_USER_QUOTA_BYTES,
  formatOwnerScope,
  objectPrefixForScope,
  StorageValidationError,
  validateEntityUri,
  validateObjectKeyForScope,
  validateObjectPrefixForScope,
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
  space_id?: string | null;
  club_id?: string | null;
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

function scopeDisplayLabel(scopeType: StorageOwnerScopeType, targetId: string): string {
  return scopeType === 'user' ? `Benutzer '${targetId}'` : `Space '${targetId}'`;
}

function isNodeByoForOwner(
  descriptor: StorageDriverNodeDescriptor | undefined,
  ownerScope: StorageOwnerScope
): boolean {
  return Boolean(descriptor?.ownerScope && descriptor.ownerScope === ownerScope);
}

function assertNodeAllowedForScope(
  descriptor: StorageDriverNodeDescriptor | undefined,
  qualifiedNodeId: string,
  ownerScope: StorageOwnerScope
): StorageDriverNodeDescriptor {
  if (!descriptor) {
    throw new StorageValidationError(
      `Ziel-Node '${qualifiedNodeId}' existiert nicht bei den registrierten Drivern.`,
      'TARGET_NODE_NOT_FOUND',
      404
    );
  }
  if (descriptor.status !== 'ACTIVE') {
    throw new StorageValidationError(
      `Ziel-Node '${descriptor.qualifiedNodeId}' hat Status '${descriptor.status}' und akzeptiert keine Schreib-/Migrationsvorgänge (erforderlich: ACTIVE).`,
      'TARGET_NODE_NOT_ACTIVE',
      409
    );
  }
  if (
    descriptor.ownerScope &&
    descriptor.ownerScope !== 'system' &&
    descriptor.ownerScope !== ownerScope
  ) {
    throw new StorageValidationError(
      `Node '${descriptor.qualifiedNodeId}' gehört zu einem fremden Scope (${descriptor.ownerScope}) und darf nicht für '${ownerScope}' verwendet werden.`,
      'STORAGE_NODE_SCOPE_MISMATCH',
      403
    );
  }
  return descriptor;
}

async function copyAndVerifySingleObject(params: {
  sourceTarget: ResolvedDriverTarget;
  targetTarget: ResolvedDriverTarget;
  sourceKey: string;
  targetKey: string;
  fallbackContentType?: string;
  fallbackEtag?: string;
}): Promise<{ sizeBytes: number; etag: string | null }> {
  const { sourceTarget, targetTarget, sourceKey, targetKey, fallbackContentType, fallbackEtag } =
    params;

  const readRes = await sourceTarget.driver.readObjectStream({
    nodeId: sourceTarget.nodeId,
    key: sourceKey,
  });

  const expectedSize = readRes.body.byteLength;
  if (readRes.size !== expectedSize) {
    throw new StorageRouterError(
      `Quellobjekt '${sourceKey}' meldete widersprüchliche Größe (${readRes.size} vs. ${expectedSize} Bytes).`,
      'DRIVER_OPERATION_FAILED',
      502
    );
  }

  const writeRes = await targetTarget.driver.writeObjectStream({
    nodeId: targetTarget.nodeId,
    key: targetKey,
    body: readRes.body,
    contentType: readRes.contentType ?? fallbackContentType,
  });

  const statRes = await targetTarget.driver.statObject({
    nodeId: targetTarget.nodeId,
    key: targetKey,
  });

  if (!statRes) {
    throw new StorageRouterError(
      `Verifikation fehlgeschlagen: Objekt '${targetKey}' auf Ziel-Node '${targetTarget.qualifiedNodeId}' nicht auffindbar.`,
      'DRIVER_OPERATION_FAILED',
      502
    );
  }

  if (statRes.size !== expectedSize) {
    throw new StorageRouterError(
      `Verifikation fehlgeschlagen für '${targetKey}': erwartete Größe ${expectedSize} Bytes, gefunden ${statRes.size} Bytes.`,
      'DRIVER_OPERATION_FAILED',
      502
    );
  }

  const writeEtag = normalizeEtag(writeRes.etag);
  const statEtag = normalizeEtag(statRes.etag);
  if (writeEtag && statEtag && writeEtag !== statEtag) {
    throw new StorageRouterError(
      `ETag-Verifikation fehlgeschlagen für '${targetKey}': Write-ETag '${writeEtag}' != Stat-ETag '${statEtag}'.`,
      'DRIVER_OPERATION_FAILED',
      502
    );
  }

  const sourceEtag = normalizeEtag(readRes.etag ?? fallbackEtag);
  if (
    sourceTarget.driverId === targetTarget.driverId &&
    sourceEtag &&
    statEtag &&
    isComparableSinglePartEtag(sourceEtag) &&
    isComparableSinglePartEtag(statEtag) &&
    sourceEtag !== statEtag
  ) {
    throw new StorageRouterError(
      `ETag-Abweichung zwischen Quell- und Zielobjekt '${targetKey}' (${sourceEtag} != ${statEtag}).`,
      'DRIVER_OPERATION_FAILED',
      502
    );
  }

  return {
    sizeBytes: expectedSize,
    etag: statEtag ?? writeEtag ?? null,
  };
}

export async function recordJobRun(
  db: PluginDbScope,
  params: {
    jobType: StorageJobType;
    ownerScope?: string | null;
    spaceId?: string | null;
    sourceQualifiedNodeId?: string | null;
    targetQualifiedNodeId?: string | null;
    status: StorageJobStatus;
    objectsProcessed: number;
    bytesProcessed: number;
    summary: string;
  }
): Promise<void> {
  const derivedOwnerScope =
    params.ownerScope ?? (params.spaceId ? formatOwnerScope('space', params.spaceId) : null);

  await db.query(
    `INSERT INTO storage_job_runs (
       job_type,
       owner_scope,
       space_id,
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
      params.spaceId ?? null,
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
    `SELECT id, job_type, owner_scope, space_id, club_id, source_qualified_node_id, target_qualified_node_id,
            status, objects_processed, bytes_processed, summary, created_at
     FROM storage_job_runs
     ORDER BY created_at DESC, id DESC
     LIMIT $1`,
    [safeLimit]
  );

  return res.rows.map((row) => {
    const spaceId = row.space_id ?? row.club_id ?? null;
    return {
      id: toSafeNumber(row.id),
      jobType: row.job_type,
      ownerScope: row.owner_scope ?? (spaceId ? formatOwnerScope('space', spaceId) : null),
      spaceId,
      sourceQualifiedNodeId: row.source_qualified_node_id,
      targetQualifiedNodeId: row.target_qualified_node_id,
      status: row.status,
      objectsProcessed: toSafeNumber(row.objects_processed),
      bytesProcessed: toSafeNumber(row.bytes_processed),
      summary: row.summary ?? '',
      createdAt: toIsoString(row.created_at),
    };
  });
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

export async function getExplicitUnlimitedSpaceIds(db: PluginDbScope): Promise<string[]> {
  const scopes = await getExplicitUnlimitedScopes(db, 'space');
  return scopes.map((s) => s.slice('space:'.length));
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

  const explicitUnlimitedSpaceIds =
    scopeType === 'space' ? explicitUnlimitedScopes.map((s) => s.slice('space:'.length)) : [];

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
      explicitUnlimitedSpaceIds,
      explicitUnlimitedScopes,
    };
  }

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
    explicitUnlimitedSpaceIds,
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
  const explicitUnlimitedSpaceIds =
    scopeType === 'space' ? explicitUnlimitedScopes.map((s) => s.slice('space:'.length)) : [];

  return {
    scopeType,
    defaultQuotaBytes: nextQuotaBytes,
    defaultSoftLimitPercent: nextSoftLimit,
    defaultQualifiedNodeId: nextDefaultNodeId,
    updatedAt,
    explicitUnlimitedSpaceIds,
    explicitUnlimitedScopes,
    coreSynced,
  };
}

export async function getQuotaPolicy(
  db: PluginDbScope,
  coreAdmin?: PluginCoreAdminScope
): Promise<StorageQuotaPolicyDTO> {
  return getScopeQuotaPolicy(db, 'space', coreAdmin);
}

export async function updateQuotaPolicy(
  db: PluginDbScope,
  input: ValidatedQuotaPolicyParams,
  coreAdmin?: PluginCoreAdminScope
): Promise<StorageQuotaPolicyDTO> {
  return updateScopeQuotaPolicy(db, 'space', input, coreAdmin);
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
): Promise<{ speicher: SpaceSpeicherStatus | BenutzerSpeicherStatus; explicitUnlimited: boolean }> {
  if (!coreAdmin.storageQuota) {
    throw new StorageValidationError(
      'Capability `core:storage-quota-manage` ist nicht freigegeben.',
      'CAPABILITY_REQUIRED',
      403
    );
  }

  const speicher =
    scopeType === 'user'
      ? await coreAdmin.storageQuota.setUserQuota(targetId, {
          quotaBytes: params.quotaBytes,
          softLimitPercent: params.softLimitPercent,
        })
      : await coreAdmin.storageQuota.setSpaceQuota(targetId, {
          quotaBytes: params.quotaBytes,
          softLimitPercent: params.softLimitPercent,
        });

  if (!speicher) {
    throw new StorageValidationError(
      `${scopeDisplayLabel(scopeType, targetId)} wurde nicht gefunden.`,
      scopeType === 'user' ? 'USER_NOT_FOUND' : 'SPACE_NOT_FOUND',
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

export async function setSpaceQuotaWithOverride(
  db: PluginDbScope,
  spaceId: string,
  params: ValidatedScopeQuotaParams,
  coreAdmin: PluginCoreAdminScope
): Promise<{ speicher: SpaceSpeicherStatus; explicitUnlimited: boolean }> {
  return setScopeQuotaWithOverride(db, 'space', spaceId, params, coreAdmin);
}

export async function setUserQuotaWithOverride(
  db: PluginDbScope,
  userUuid: string,
  params: ValidatedScopeQuotaParams,
  coreAdmin: PluginCoreAdminScope
): Promise<{ speicher: BenutzerSpeicherStatus; explicitUnlimited: boolean }> {
  return setScopeQuotaWithOverride(db, 'user', userUuid, params, coreAdmin);
}

export async function applyDefaultQuotaToSpaces(
  db: PluginDbScope,
  requestedSpaceIds: string[] | undefined,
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
  const explicitUnlimitedSet = new Set(policy.explicitUnlimitedSpaceIds);

  let targetIds: string[];
  if (Array.isArray(requestedSpaceIds) && requestedSpaceIds.length > 0) {
    targetIds = Array.from(new Set(requestedSpaceIds.map((id) => id.trim()).filter(Boolean)));
  } else if (coreAdmin.org?.listSpaces) {
    const spaces = await coreAdmin.org.listSpaces({ includeArchived: true });
    // Nur Spaces mit eigenem Pool (keine Unter-Spaces mit inherit_parent) automatisch begrenzen
    targetIds = spaces.filter((s) => s.storageMode === 'own').map((s) => s.id);
  } else {
    targetIds = [];
  }

  const appliedSpaceIds: string[] = [];
  const skippedAlreadyConfigured: string[] = [];
  const skippedExplicitUnlimited: string[] = [];

  for (const spaceId of targetIds) {
    if (explicitUnlimitedSet.has(spaceId)) {
      skippedExplicitUnlimited.push(spaceId);
      continue;
    }

    const currentStorage = await coreAdmin.storageQuota.getSpaceStorage(spaceId);
    if (!currentStorage) {
      continue;
    }

    if (currentStorage.quotaBytes !== null) {
      skippedAlreadyConfigured.push(spaceId);
      continue;
    }

    await coreAdmin.storageQuota.setSpaceQuota(spaceId, {
      quotaBytes: effectiveDefaultBytes,
      softLimitPercent: policy.defaultSoftLimitPercent,
    });
    appliedSpaceIds.push(spaceId);
  }

  return {
    appliedSpaceIds,
    skippedAlreadyConfigured,
    skippedExplicitUnlimited,
    defaultQuotaBytes: effectiveDefaultBytes,
    defaultSoftLimitPercent: policy.defaultSoftLimitPercent,
  };
}

/**
 * Exakter, paginierter Multi-Pool-Verbrauchsabgleich über `driver.listObjects`
 * für kanonische Präfixe `spaces/<spaceId>/` bzw. `users/<userUuid>/`.
 *
 * Aktualisiert zugleich `storage_object_locations` und trennt System-Pool-Verbrauch
 * (wird an Core gemeldet) von eigenem BYO-Verbrauch (`byoUsedBytes`).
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

  const ownerScope = formatOwnerScope(scopeType, targetId);
  const existingStorage =
    scopeType === 'user'
      ? await coreAdmin.storageQuota.getUserStorage(targetId)
      : await coreAdmin.storageQuota.getSpaceStorage(targetId);

  const coreNodeId =
    scopeType === 'user'
      ? await coreAdmin.storageNodes?.getUserNode(targetId)
      : await coreAdmin.storageNodes?.getSpaceNode(targetId);

  const rawNodeId = nodeIdOverride ?? existingStorage?.nodeId ?? coreNodeId ?? 'default';

  let primaryQualifiedNodeId: string | null = null;
  let systemObjectsCounted = 0;
  let systemUsedBytes = 0;
  let byoObjectsCounted = 0;
  let byoUsedBytes = 0;

  try {
    const allNodes = await router.listAllNodes();
    const descriptorByQualified = new Map(allNodes.map((n) => [n.qualifiedNodeId, n]));
    const primaryTarget = await router.resolveDriverAndNode(rawNodeId);
    primaryQualifiedNodeId = primaryTarget.qualifiedNodeId;
    const prefix = objectPrefixForScope(scopeType, targetId);

    // Alle relevanten Nodes scannen: aktiver Node + eigene BYO-Nodes + Nodes mit bekannten Objekten
    const candidateNodeIds = new Set<string>([primaryTarget.qualifiedNodeId]);
    if (!nodeIdOverride) {
      for (const n of allNodes) {
        if (n.ownerScope === ownerScope) {
          candidateNodeIds.add(n.qualifiedNodeId);
        }
      }
      const existingTracked = await listObjectLocations(db, { ownerScope, limit: 1000 });
      for (const loc of existingTracked) {
        candidateNodeIds.add(loc.qualifiedNodeId);
      }
    }

    const seenKeys = new Set<string>();
    for (const candidateId of candidateNodeIds) {
      let target: ResolvedDriverTarget;
      try {
        target = await router.resolveDriverAndNode(candidateId);
      } catch {
        continue;
      }

      const descriptor = descriptorByQualified.get(target.qualifiedNodeId);
      const isByo = isNodeByoForOwner(descriptor, ownerScope);
      const poolKind: StoragePoolKind = inferPoolKindForNode(descriptor, ownerScope, {
        inheritedFromParent: Boolean(existingStorage?.geerbterPoolSpaceId),
      });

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
          const size = Math.max(0, Math.trunc(obj.size));
          if (seenKeys.has(obj.key)) continue;
          seenKeys.add(obj.key);

          if (isByo) {
            byoObjectsCounted += 1;
            byoUsedBytes += size;
          } else {
            systemObjectsCounted += 1;
            systemUsedBytes += size;
          }

          await upsertObjectLocation(db, {
            objectKey: obj.key,
            ownerScope,
            qualifiedNodeId: target.qualifiedNodeId,
            driverId: target.driverId,
            nodeId: target.nodeId,
            poolKind,
            sizeBytes: size,
            etag: normalizeEtag(obj.etag),
          });
        }

        if (!page.isTruncated || !page.nextCursor || page.nextCursor === cursor) {
          break;
        }
        cursor = page.nextCursor;
      }
    }

    // Verwaiste Standort-Einträge bereinigen, die auf keinem gescannten Node mehr existieren
    const trackedAfter = await listObjectLocations(db, { ownerScope, limit: 1000 });
    for (const row of trackedAfter) {
      if (candidateNodeIds.has(row.qualifiedNodeId) && !seenKeys.has(row.objectKey)) {
        await db.query('DELETE FROM storage_object_locations WHERE object_key = $1', [
          row.objectKey,
        ]);
      }
    }

    const updated =
      scopeType === 'user'
        ? (await coreAdmin.storageQuota.reconcileUserUsage(targetId, systemUsedBytes)) ?? null
        : (await coreAdmin.storageQuota.reconcileSpaceUsage(targetId, systemUsedBytes)) ?? null;

    await recordJobRun(db, {
      jobType: 'RECONCILE',
      ownerScope,
      spaceId: scopeType === 'space' ? targetId : null,
      sourceQualifiedNodeId: primaryTarget.qualifiedNodeId,
      status: 'SUCCEEDED',
      objectsProcessed: systemObjectsCounted + byoObjectsCounted,
      bytesProcessed: systemUsedBytes + byoUsedBytes,
      summary: `Verbrauchsabgleich (${ownerScope}) abgeschlossen: ${systemObjectsCounted} System-Objekte (${systemUsedBytes} Bytes), ${byoObjectsCounted} BYO-Objekte (${byoUsedBytes} Bytes).`,
    });

    return {
      scopeType,
      targetId,
      ownerScope,
      ...(scopeType === 'space' ? { spaceId: targetId } : { userUuid: targetId }),
      qualifiedNodeId: primaryTarget.qualifiedNodeId,
      driverId: primaryTarget.driverId,
      nodeId: primaryTarget.nodeId,
      objectsCounted: systemObjectsCounted,
      exactUsedBytes: systemUsedBytes,
      byoObjectsCounted,
      byoUsedBytes,
      previousUsedBytes: existingStorage?.usedBytes ?? null,
      storage: updated,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Verbrauchsabgleich fehlgeschlagen.';
    await recordJobRun(db, {
      jobType: 'RECONCILE',
      ownerScope,
      spaceId: scopeType === 'space' ? targetId : null,
      sourceQualifiedNodeId: primaryQualifiedNodeId ?? rawNodeId,
      status: 'FAILED',
      objectsProcessed: systemObjectsCounted + byoObjectsCounted,
      bytesProcessed: systemUsedBytes + byoUsedBytes,
      summary: `Verbrauchsabgleich (${ownerScope}) fehlgeschlagen: ${message}`,
    });
    throw err;
  }
}

export async function reconcileSpaceStorageUsage(params: {
  spaceId: string;
  nodeIdOverride?: string;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin: PluginCoreAdminScope;
}): Promise<ReconcileSpaceUsageResult> {
  const result = await reconcileScopeStorageUsage({
    scopeType: 'space',
    targetId: params.spaceId,
    nodeIdOverride: params.nodeIdOverride,
    db: params.db,
    router: params.router,
    coreAdmin: params.coreAdmin,
  });
  return { ...result, spaceId: params.spaceId };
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
 * Verifizierte Gesamt-Scope-Migration zwischen beliebigen Nodes (`spaces/<id>/` bzw. `users/<uuid>/`).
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

  if (!selfServiceStorage && !coreAdmin?.storageNodes) {
    throw new StorageValidationError(
      'Capability `core:storage-nodes-manage` ist nicht freigegeben.',
      'CAPABILITY_REQUIRED',
      403
    );
  }

  const allNodes = await router.listAllNodes();
  const targetTarget = await router.resolveDriverAndNode(targetQualifiedNodeId);
  const targetDescriptor = assertNodeAllowedForScope(
    allNodes.find(
      (n) =>
        n.qualifiedNodeId === targetTarget.qualifiedNodeId ||
        (n.driverId === targetTarget.driverId && n.nodeId === targetTarget.nodeId)
    ),
    targetTarget.qualifiedNodeId,
    ownerScope
  );

  // Quell-Node ermitteln
  let rawSourceNodeId = 'default';
  let currentStorageSnapshot: StorageStatusSnapshotDTO | null = null;
  if (selfServiceStorage) {
    currentStorageSnapshot = await selfServiceStorage.getOwnStorageStatus();
    rawSourceNodeId = currentStorageSnapshot?.nodeId ?? 'default';
  } else if (coreAdmin?.storageNodes) {
    const coreNodeId =
      scopeType === 'user'
        ? await coreAdmin.storageNodes.getUserNode(targetId)
        : await coreAdmin.storageNodes.getSpaceNode(targetId);

    currentStorageSnapshot =
      scopeType === 'user'
        ? (await coreAdmin.storageQuota?.getUserStorage(targetId)) ?? null
        : (await coreAdmin.storageQuota?.getSpaceStorage(targetId)) ?? null;

    rawSourceNodeId = coreNodeId ?? currentStorageSnapshot?.nodeId ?? 'default';
  }

  const sourceTarget = await router.resolveDriverAndNode(rawSourceNodeId);
  const sourceDescriptor = allNodes.find(
    (n) =>
      n.qualifiedNodeId === sourceTarget.qualifiedNodeId ||
      (n.driverId === sourceTarget.driverId && n.nodeId === sourceTarget.nodeId)
  );

  if (sourceTarget.qualifiedNodeId === targetTarget.qualifiedNodeId) {
    throw new StorageValidationError(
      `${scopeDisplayLabel(scopeType, targetId)} liegt bereits auf Node '${targetTarget.qualifiedNodeId}'.`,
      'SAME_NODE_MIGRATION',
      400
    );
  }

  const sourceIsByo = isNodeByoForOwner(sourceDescriptor, ownerScope);
  const targetIsByo = isNodeByoForOwner(targetDescriptor, ownerScope);
  const targetPoolKind = inferPoolKindForNode(targetDescriptor, ownerScope);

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

    const totalPlannedBytes = sourceKeys.reduce((sum, item) => sum + Math.max(0, item.size), 0);
    const systemQuotaDeltaBytes =
      sourceIsByo && !targetIsByo
        ? totalPlannedBytes
        : !sourceIsByo && targetIsByo
          ? -totalPlannedBytes
          : 0;

    if (
      systemQuotaDeltaBytes > 0 &&
      currentStorageSnapshot &&
      currentStorageSnapshot.quotaBytes !== null
    ) {
      const currentUsed = Math.max(0, currentStorageSnapshot.usedBytes);
      if (currentUsed + systemQuotaDeltaBytes > currentStorageSnapshot.quotaBytes) {
        throw new StorageValidationError(
          `System-Quota reicht nicht aus, um ${totalPlannedBytes} Bytes von BYO auf den System-Node zu migrieren (Limit: ${currentStorageSnapshot.quotaBytes} Bytes).`,
          'STORAGE_QUOTA_EXCEEDED',
          413
        );
      }
    }

    for (const item of sourceKeys) {
      const verified = await copyAndVerifySingleObject({
        sourceTarget,
        targetTarget,
        sourceKey: item.key,
        targetKey: item.key,
        fallbackContentType: item.contentType,
        fallbackEtag: item.etag,
      });

      await upsertObjectLocation(db, {
        objectKey: item.key,
        ownerScope,
        qualifiedNodeId: targetTarget.qualifiedNodeId,
        driverId: targetTarget.driverId,
        nodeId: targetTarget.nodeId,
        poolKind: targetPoolKind,
        sizeBytes: verified.sizeBytes,
        etag: verified.etag,
      });

      objectsMigrated += 1;
      bytesMigrated += verified.sizeBytes;
      migratedSourceKeys.push(item.key);
    }

    let updatedStorage = selfServiceStorage
      ? await selfServiceStorage.assignOwnNode(targetNodeIdToAssign ?? targetTarget.qualifiedNodeId)
      : scopeType === 'user'
        ? await coreAdmin!.storageNodes!.assignUserNode(targetId, targetTarget.qualifiedNodeId)
        : await coreAdmin!.storageNodes!.assignSpaceNode(targetId, targetTarget.qualifiedNodeId);

    if (!skipCoreReconcile && coreAdmin?.storageQuota) {
      const nextSystemBytes = targetIsByo ? 0 : bytesMigrated;
      const reconciled =
        scopeType === 'user'
          ? await coreAdmin.storageQuota.reconcileUserUsage(targetId, nextSystemBytes)
          : await coreAdmin.storageQuota.reconcileSpaceUsage(targetId, nextSystemBytes);
      if (reconciled) {
        updatedStorage = reconciled;
      }
    }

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
      spaceId: scopeType === 'space' ? targetId : null,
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
      ...(scopeType === 'space' ? { spaceId: targetId } : { userUuid: targetId }),
      sourceQualifiedNodeId: sourceTarget.qualifiedNodeId,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      sourceDriverId: sourceTarget.driverId,
      targetDriverId: targetTarget.driverId,
      crossDriver,
      objectsMigrated,
      bytesMigrated,
      systemQuotaDeltaBytes,
      cleanupScheduledCount: migratedSourceKeys.length,
      cleanupDelayMinutes,
      storage: updatedStorage,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Migration fehlgeschlagen.';
    await recordJobRun(db, {
      jobType: 'MIGRATE',
      ownerScope,
      spaceId: scopeType === 'space' ? targetId : null,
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

export async function migrateSpaceBetweenNodes(params: {
  spaceId: string;
  targetQualifiedNodeId: string;
  cleanupDelayMinutes?: number;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin: PluginCoreAdminScope;
}): Promise<MigrateSpaceNodeResult> {
  const result = await migrateScopeBetweenNodes({
    scopeType: 'space',
    targetId: params.spaceId,
    targetQualifiedNodeId: params.targetQualifiedNodeId,
    cleanupDelayMinutes: params.cleanupDelayMinutes,
    db: params.db,
    router: params.router,
    coreAdmin: params.coreAdmin,
  });
  return { ...result, spaceId: params.spaceId };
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

/**
 * Ebene 1 — Feingranulare In-Scope Einzel- & Datensatz-Migration (Tiering):
 * Verschiebt gezielt einzelne Objekt-Keys, ein Präfix oder eine `entityUri`
 * innerhalb desselben Eigentümer-Scopes auf einen anderen erlaubten Node/Pool,
 * aktualisiert `storage_object_locations` atomar und korrigiert die Core-System-Quota
 * bei Wechseln zwischen System-Pool und eigenem BYO-Pool.
 */
export async function migrateScopeObjects(params: {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  objectKeys?: string[];
  prefix?: string;
  entityUri?: string;
  targetQualifiedNodeId: string;
  cleanupDelayMinutes?: number;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin?: PluginCoreAdminScope;
  selfServiceStorage?: PluginSelfServiceStorageScope;
}): Promise<MigrateScopeObjectsResult> {
  const {
    scopeType,
    targetId,
    db,
    router,
    coreAdmin,
    selfServiceStorage,
  } = params;
  const cleanupDelayMinutes = params.cleanupDelayMinutes ?? 0;
  const ownerScope = formatOwnerScope(scopeType, targetId);

  const hasKeys = Array.isArray(params.objectKeys) && params.objectKeys.length > 0;
  const hasPrefix = typeof params.prefix === 'string' && params.prefix.trim().length > 0;
  const hasEntity = typeof params.entityUri === 'string' && params.entityUri.trim().length > 0;

  if (!hasKeys && !hasPrefix && !hasEntity) {
    throw new StorageValidationError(
      'Bitte gib mindestens objectKeys, prefix oder entityUri für die Einzel-Migration an.',
      'EMPTY_MIGRATION_SELECTION'
    );
  }

  const allNodes = await router.listAllNodes();
  const descriptorByQualified = new Map(allNodes.map((n) => [n.qualifiedNodeId, n]));
  const targetTarget = await router.resolveDriverAndNode(params.targetQualifiedNodeId);
  const targetDescriptor = assertNodeAllowedForScope(
    descriptorByQualified.get(targetTarget.qualifiedNodeId) ??
      allNodes.find(
        (n) => n.driverId === targetTarget.driverId && n.nodeId === targetTarget.nodeId
      ),
    targetTarget.qualifiedNodeId,
    ownerScope
  );
  const targetIsByo = isNodeByoForOwner(targetDescriptor, ownerScope);
  const targetPoolKind = inferPoolKindForNode(targetDescriptor, ownerScope);

  // Aktuellen Scope-Status für Fallback-Node & Quota-Prüfung laden
  const currentStorage: StorageStatusSnapshotDTO | null = selfServiceStorage
    ? await selfServiceStorage.getOwnStorageStatus()
    : scopeType === 'user'
      ? (await coreAdmin?.storageQuota?.getUserStorage(targetId)) ?? null
      : (await coreAdmin?.storageQuota?.getSpaceStorage(targetId)) ?? null;

  const fallbackNodeId = currentStorage?.nodeId ?? 'default';

  // Ziel-Auswahl auf konkrete Objektliste auflösen
  const candidates = new Map<
    string,
    {
      key: string;
      sourceQualifiedNodeId: string;
      pluginId: string | null;
      entityUri: string | null;
      estimatedSize: number;
      etag?: string;
    }
  >();

  if (hasKeys) {
    for (const rawKey of params.objectKeys!) {
      const validKey = validateObjectKeyForScope(rawKey, scopeType, targetId);
      const tracked = await getObjectLocation(db, validKey);
      const sourceQualifiedNodeId =
        tracked?.qualifiedNodeId ?? (await router.resolveDriverAndNode(fallbackNodeId)).qualifiedNodeId;
      candidates.set(validKey, {
        key: validKey,
        sourceQualifiedNodeId,
        pluginId: tracked?.pluginId ?? deriveScopeAndPluginFromKey(validKey)?.pluginId ?? null,
        entityUri: tracked?.entityUri ?? null,
        estimatedSize: tracked?.sizeBytes ?? 0,
        etag: tracked?.etag ?? undefined,
      });
    }
  }

  if (hasEntity) {
    const validEntityUri = validateEntityUri(params.entityUri);
    const trackedByEntity = await listObjectLocations(db, {
      ownerScope,
      entityUri: validEntityUri,
      limit: 1000,
    });
    for (const loc of trackedByEntity) {
      candidates.set(loc.objectKey, {
        key: loc.objectKey,
        sourceQualifiedNodeId: loc.qualifiedNodeId,
        pluginId: loc.pluginId,
        entityUri: loc.entityUri,
        estimatedSize: loc.sizeBytes,
        etag: loc.etag ?? undefined,
      });
    }
  }

  if (hasPrefix) {
    const validPrefix = validateObjectPrefixForScope(params.prefix, scopeType, targetId);
    const trackedByPrefix = await listObjectLocations(db, {
      ownerScope,
      prefix: validPrefix,
      limit: 1000,
    });
    for (const loc of trackedByPrefix) {
      candidates.set(loc.objectKey, {
        key: loc.objectKey,
        sourceQualifiedNodeId: loc.qualifiedNodeId,
        pluginId: loc.pluginId,
        entityUri: loc.entityUri,
        estimatedSize: loc.sizeBytes,
        etag: loc.etag ?? undefined,
      });
    }
    // Auch aktive Quelle direkt scannen, falls Objekte noch nicht in location-Tabelle stehen
    const fallbackTarget = await router.resolveDriverAndNode(fallbackNodeId);
    const listed = await fallbackTarget.driver.listObjects({
      nodeId: fallbackTarget.nodeId,
      prefix: validPrefix,
      limit: 1000,
    });
    for (const obj of listed.objects) {
      if (!candidates.has(obj.key)) {
        candidates.set(obj.key, {
          key: obj.key,
          sourceQualifiedNodeId: fallbackTarget.qualifiedNodeId,
          pluginId: deriveScopeAndPluginFromKey(obj.key)?.pluginId ?? null,
          entityUri: null,
          estimatedSize: obj.size,
          etag: obj.etag,
        });
      }
    }
  }

  const workItems = Array.from(candidates.values());
  if (workItems.length === 0) {
    throw new StorageValidationError(
      'Keine passenden Objekte für die ausgewählte Einzel-Migration gefunden.',
      'NO_OBJECTS_MATCHED',
      404
    );
  }

  // Größen und System-Quota-Delta vorab präzise bestimmen (BYO -> System muss vor Copy geprüft werden!)
  let plannedSystemDelta = 0;
  const resolvedItems: Array<{
    key: string;
    sourceTarget: ResolvedDriverTarget;
    sourceIsByo: boolean;
    pluginId: string | null;
    entityUri: string | null;
    sizeBytes: number;
    etag?: string;
  }> = [];

  let objectsSkipped = 0;
  for (const item of workItems) {
    const sourceTarget = await router.resolveDriverAndNode(item.sourceQualifiedNodeId);
    if (sourceTarget.qualifiedNodeId === targetTarget.qualifiedNodeId) {
      objectsSkipped += 1;
      continue;
    }

    const stat = await sourceTarget.driver.statObject({
      nodeId: sourceTarget.nodeId,
      key: item.key,
    });
    if (!stat) {
      throw new StorageValidationError(
        `Quellobjekt '${item.key}' wurde auf Node '${sourceTarget.qualifiedNodeId}' nicht gefunden.`,
        'SOURCE_OBJECT_NOT_FOUND',
        404
      );
    }

    const sourceDesc = descriptorByQualified.get(sourceTarget.qualifiedNodeId);
    const sourceIsByo = isNodeByoForOwner(sourceDesc, ownerScope);
    const sizeBytes = Math.max(0, Math.trunc(stat.size));

    if (sourceIsByo && !targetIsByo) {
      plannedSystemDelta += sizeBytes;
    } else if (!sourceIsByo && targetIsByo) {
      plannedSystemDelta -= sizeBytes;
    }

    resolvedItems.push({
      key: item.key,
      sourceTarget,
      sourceIsByo,
      pluginId: item.pluginId,
      entityUri: item.entityUri,
      sizeBytes,
      etag: stat.etag ?? item.etag,
    });
  }

  if (plannedSystemDelta > 0 && currentStorage && currentStorage.quotaBytes !== null) {
    const nextUsed = Math.max(0, currentStorage.usedBytes) + plannedSystemDelta;
    if (nextUsed > currentStorage.quotaBytes) {
      throw new StorageValidationError(
        `System-Quota reicht nicht aus: Verschiebung von BYO auf System-Pool benötigt ${plannedSystemDelta} Bytes (verfügbar: ${Math.max(0, currentStorage.quotaBytes - currentStorage.usedBytes)} Bytes).`,
        'STORAGE_QUOTA_EXCEEDED',
        413
      );
    }
  }

  let objectsMigrated = 0;
  let bytesMigrated = 0;
  let actualSystemQuotaDelta = 0;
  let cleanupScheduledCount = 0;
  const migratedKeys: string[] = [];

  try {
    for (const item of resolvedItems) {
      const verified = await copyAndVerifySingleObject({
        sourceTarget: item.sourceTarget,
        targetTarget,
        sourceKey: item.key,
        targetKey: item.key,
        fallbackEtag: item.etag,
      });

      await upsertObjectLocation(db, {
        objectKey: item.key,
        ownerScope,
        qualifiedNodeId: targetTarget.qualifiedNodeId,
        driverId: targetTarget.driverId,
        nodeId: targetTarget.nodeId,
        poolKind: targetPoolKind,
        pluginId: item.pluginId,
        entityUri: item.entityUri,
        sizeBytes: verified.sizeBytes,
        etag: verified.etag,
      });

      if (cleanupDelayMinutes > 0) {
        const nextRetryAt = new Date(Date.now() + cleanupDelayMinutes * 60 * 1000).toISOString();
        await db.query(
          `INSERT INTO cleanup_queue (driver_id, node_id, object_key, attempts, last_error, next_retry_at)
           VALUES ($1, $2, $3, 0, NULL, $4)`,
          [item.sourceTarget.driverId, item.sourceTarget.nodeId, item.key, nextRetryAt]
        );
        cleanupScheduledCount += 1;
      } else {
        try {
          await item.sourceTarget.driver.deleteObject({
            nodeId: item.sourceTarget.nodeId,
            key: item.key,
          });
        } catch (delErr) {
          const delMsg = delErr instanceof Error ? delErr.message : 'Löschen auf Quelle fehlgeschlagen.';
          const nextRetryAt = new Date(Date.now() + 60 * 1000).toISOString();
          await db.query(
            `INSERT INTO cleanup_queue (driver_id, node_id, object_key, attempts, last_error, next_retry_at)
             VALUES ($1, $2, $3, 1, $4, $5)`,
            [item.sourceTarget.driverId, item.sourceTarget.nodeId, item.key, delMsg, nextRetryAt]
          );
          cleanupScheduledCount += 1;
        }
      }

      if (item.sourceIsByo && !targetIsByo) {
        actualSystemQuotaDelta += verified.sizeBytes;
      } else if (!item.sourceIsByo && targetIsByo) {
        actualSystemQuotaDelta -= verified.sizeBytes;
      }

      objectsMigrated += 1;
      bytesMigrated += verified.sizeBytes;
      migratedKeys.push(item.key);
    }

    // System-Quota-Verbrauch im Core korrigieren, falls System <-> BYO gewechselt wurde
    let updatedStorage: StorageStatusSnapshotDTO | null = currentStorage;
    if (actualSystemQuotaDelta !== 0 && coreAdmin?.storageQuota) {
      const baseUsed = Math.max(0, currentStorage?.usedBytes ?? 0);
      const nextSystemUsed = Math.max(0, baseUsed + actualSystemQuotaDelta);
      try {
        const reconciled =
          scopeType === 'user'
            ? await coreAdmin.storageQuota.reconcileUserUsage(targetId, nextSystemUsed)
            : await coreAdmin.storageQuota.reconcileSpaceUsage(targetId, nextSystemUsed);
        if (reconciled) {
          updatedStorage = reconciled;
        }
      } catch {
        // Im reinen Self-Service ohne Sysadmin-Recht darf Reconcile-403 den erfolgreichen Transfer nicht abbrechen
      }
    }

    await recordJobRun(db, {
      jobType: 'MIGRATE_OBJECTS',
      ownerScope,
      spaceId: scopeType === 'space' ? targetId : null,
      sourceQualifiedNodeId: resolvedItems[0]?.sourceTarget.qualifiedNodeId ?? null,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      status: 'SUCCEEDED',
      objectsProcessed: objectsMigrated,
      bytesProcessed: bytesMigrated,
      summary: `Einzel-Migration (${ownerScope}): ${objectsMigrated} Objekte (${bytesMigrated} Bytes) nach ${targetTarget.qualifiedNodeId} verschoben (System-Quota-Delta: ${actualSystemQuotaDelta >= 0 ? '+' : ''}${actualSystemQuotaDelta} Bytes).`,
    });

    return {
      scopeType,
      targetId,
      ownerScope,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      targetPoolKind,
      objectsMigrated,
      objectsSkipped,
      bytesMigrated,
      systemQuotaDeltaBytes: actualSystemQuotaDelta,
      cleanupScheduledCount,
      migratedKeys,
      storage: updatedStorage,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Einzel-Migration fehlgeschlagen.';
    await recordJobRun(db, {
      jobType: 'MIGRATE_OBJECTS',
      ownerScope,
      spaceId: scopeType === 'space' ? targetId : null,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      status: 'FAILED',
      objectsProcessed: objectsMigrated,
      bytesProcessed: bytesMigrated,
      summary: `Einzel-Migration (${ownerScope}) fehlgeschlagen: ${message}`,
    });
    throw err;
  }
}

/**
 * Ebene 2 — Verifizierte, serverseitige Cross-Scope-Objektkopie:
 * Begleitet Fach-Plugins beim berechtigten Kopieren von Datensätzen inkl. Metadaten
 * über Eigentümergrenzen hinweg (z. B. Vereins-Space -> persönlicher Benutzer-Storage),
 * ohne die Quelldateien zu löschen und ohne Browser-Download/Re-Upload.
 */
export async function copyObjectsAcrossScopes(params: {
  sourceScopeType: StorageOwnerScopeType;
  sourceTargetId: string;
  targetScopeType: StorageOwnerScopeType;
  targetTargetId: string;
  items: CopyScopeObjectItemInput[];
  targetNodeId?: string;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin?: PluginCoreAdminScope;
}): Promise<CopyScopeObjectsResult> {
  const {
    sourceScopeType,
    sourceTargetId,
    targetScopeType,
    targetTargetId,
    items,
    db,
    router,
    coreAdmin,
  } = params;

  if (!Array.isArray(items) || items.length === 0) {
    throw new StorageValidationError(
      'Mindestens ein Objekt-Paar (sourceKey, targetKey) ist für die Cross-Scope-Kopie erforderlich.',
      'EMPTY_COPY_SELECTION'
    );
  }

  const sourceOwnerScope = formatOwnerScope(sourceScopeType, sourceTargetId);
  const targetOwnerScope = formatOwnerScope(targetScopeType, targetTargetId);

  const allNodes = await router.listAllNodes();
  const descriptorByQualified = new Map(allNodes.map((n) => [n.qualifiedNodeId, n]));

  const sourceStorage =
    sourceScopeType === 'user'
      ? (await coreAdmin?.storageQuota?.getUserStorage(sourceTargetId)) ?? null
      : (await coreAdmin?.storageQuota?.getSpaceStorage(sourceTargetId)) ?? null;

  const targetStorage =
    targetScopeType === 'user'
      ? (await coreAdmin?.storageQuota?.getUserStorage(targetTargetId)) ?? null
      : (await coreAdmin?.storageQuota?.getSpaceStorage(targetTargetId)) ?? null;

  const rawTargetNodeId = params.targetNodeId ?? targetStorage?.nodeId ?? 'default';
  const targetTarget = await router.resolveDriverAndNode(rawTargetNodeId);
  const targetDescriptor = assertNodeAllowedForScope(
    descriptorByQualified.get(targetTarget.qualifiedNodeId) ??
      allNodes.find(
        (n) => n.driverId === targetTarget.driverId && n.nodeId === targetTarget.nodeId
      ),
    targetTarget.qualifiedNodeId,
    targetOwnerScope
  );
  const targetIsByo = isNodeByoForOwner(targetDescriptor, targetOwnerScope);
  const targetPoolKind = inferPoolKindForNode(targetDescriptor, targetOwnerScope);

  const resolvedCopies: Array<{
    sourceKey: string;
    targetKey: string;
    sourceTarget: ResolvedDriverTarget;
    pluginId: string | null;
    entityUri: string | null;
    sizeBytes: number;
    etag?: string;
  }> = [];

  let totalBytesPlanned = 0;
  for (const item of items) {
    const sourceKey = validateObjectKeyForScope(item.sourceKey, sourceScopeType, sourceTargetId);
    const targetKey = validateObjectKeyForScope(item.targetKey, targetScopeType, targetTargetId);
    const entityUri = item.entityUri ? validateEntityUri(item.entityUri) : null;

    const tracked = await getObjectLocation(db, sourceKey);
    const sourceTarget = await router.resolveDriverAndNode(
      tracked?.qualifiedNodeId ?? sourceStorage?.nodeId ?? 'default'
    );
    const stat = await sourceTarget.driver.statObject({
      nodeId: sourceTarget.nodeId,
      key: sourceKey,
    });
    if (!stat) {
      throw new StorageValidationError(
        `Quellobjekt '${sourceKey}' wurde auf Node '${sourceTarget.qualifiedNodeId}' nicht gefunden.`,
        'SOURCE_OBJECT_NOT_FOUND',
        404
      );
    }

    const sizeBytes = Math.max(0, Math.trunc(stat.size));
    totalBytesPlanned += sizeBytes;
    resolvedCopies.push({
      sourceKey,
      targetKey,
      sourceTarget,
      pluginId: item.pluginId ?? tracked?.pluginId ?? deriveScopeAndPluginFromKey(targetKey)?.pluginId ?? null,
      entityUri,
      sizeBytes,
      etag: stat.etag,
    });
  }

  // Ziel-System-Quota vorab prüfen (wenn Ziel kein eigener BYO-Node ist)
  if (!targetIsByo && targetStorage && targetStorage.quotaBytes !== null) {
    if (Math.max(0, targetStorage.usedBytes) + totalBytesPlanned > targetStorage.quotaBytes) {
      throw new StorageValidationError(
        `Ziel-Quota von '${targetOwnerScope}' reicht nicht aus (${totalBytesPlanned} Bytes benötigt).`,
        'STORAGE_QUOTA_EXCEEDED',
        413
      );
    }
  }

  let objectsCopied = 0;
  let bytesCopied = 0;
  const copiedKeys: string[] = [];

  try {
    for (const entry of resolvedCopies) {
      const verified = await copyAndVerifySingleObject({
        sourceTarget: entry.sourceTarget,
        targetTarget,
        sourceKey: entry.sourceKey,
        targetKey: entry.targetKey,
        fallbackEtag: entry.etag,
      });

      await upsertObjectLocation(db, {
        objectKey: entry.targetKey,
        ownerScope: targetOwnerScope,
        qualifiedNodeId: targetTarget.qualifiedNodeId,
        driverId: targetTarget.driverId,
        nodeId: targetTarget.nodeId,
        poolKind: targetPoolKind,
        pluginId: entry.pluginId,
        entityUri: entry.entityUri,
        sizeBytes: verified.sizeBytes,
        etag: verified.etag,
      });

      objectsCopied += 1;
      bytesCopied += verified.sizeBytes;
      copiedKeys.push(entry.targetKey);
    }

    const targetSystemQuotaDeltaBytes = targetIsByo ? 0 : bytesCopied;
    if (targetSystemQuotaDeltaBytes > 0 && coreAdmin?.storageQuota) {
      const nextUsed = Math.max(0, targetStorage?.usedBytes ?? 0) + targetSystemQuotaDeltaBytes;
      try {
        if (targetScopeType === 'user') {
          await coreAdmin.storageQuota.reconcileUserUsage(targetTargetId, nextUsed);
        } else {
          await coreAdmin.storageQuota.reconcileSpaceUsage(targetTargetId, nextUsed);
        }
      } catch {
        // Optional, falls Aufrufer kein Sysadmin-Reconcile besitzt
      }
    }

    await recordJobRun(db, {
      jobType: 'COPY_OBJECTS',
      ownerScope: targetOwnerScope,
      spaceId: targetScopeType === 'space' ? targetTargetId : null,
      sourceQualifiedNodeId: resolvedCopies[0]?.sourceTarget.qualifiedNodeId ?? null,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      status: 'SUCCEEDED',
      objectsProcessed: objectsCopied,
      bytesProcessed: bytesCopied,
      summary: `Cross-Scope-Kopie (${sourceOwnerScope} -> ${targetOwnerScope}): ${objectsCopied} Objekte (${bytesCopied} Bytes) verifiziert auf ${targetTarget.qualifiedNodeId} kopiert.`,
    });

    return {
      sourceOwnerScope,
      targetOwnerScope,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      targetPoolKind,
      objectsCopied,
      bytesCopied,
      targetSystemQuotaDeltaBytes,
      copiedKeys,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Cross-Scope-Kopie fehlgeschlagen.';
    await recordJobRun(db, {
      jobType: 'COPY_OBJECTS',
      ownerScope: targetOwnerScope,
      spaceId: targetScopeType === 'space' ? targetTargetId : null,
      targetQualifiedNodeId: targetTarget.qualifiedNodeId,
      status: 'FAILED',
      objectsProcessed: objectsCopied,
      bytesProcessed: bytesCopied,
      summary: `Cross-Scope-Kopie (${sourceOwnerScope} -> ${targetOwnerScope}) fehlgeschlagen: ${message}`,
    });
    throw err;
  }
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
