import type {
  PluginBackendAnfrage,
  PluginBackendKontext,
  PluginCoreAdminScope,
  PluginDbScope,
  PluginSelfServiceStorageScope,
  SpaceLockInfo,
  SpaceStatus,
  SpaceStorageMode,
  SpeicherStatus,
  StorageDriverAdapter,
  StorageDriverConfigField,
  StorageDriverNodeDescriptor,
} from '@sidelineos/plugin-sdk';
import type {
  LocationsListResponseDTO,
  MigrateScopeObjectsResult,
  ScopePoolSummaryDTO,
  SelfServiceActivateResultDTO,
  SelfServiceDriverDTO,
  SelfServiceOverviewDTO,
  SelfServiceStorageStatusDTO,
  SelfServiceTestResultDTO,
  StorageOwnerScope,
  StorageOwnerScopeType,
} from '../types/storage';
import { parseQualifiedNodeId } from './driverContract';
import type { StorageDriverRouter } from './driverRouter';
import { listObjectLocations, summarizeLocationsByNode } from './objectLocations';
import { migrateScopeBetweenNodes, migrateScopeObjects } from './storageOperations';
import {
  formatOwnerScope,
  redactSecretsInText,
  StorageValidationError,
  validateByoNodeLabel,
  validateDriverId,
  validateNodeIdSegment,
  validateQualifiedNodeId,
  validateSpaceId,
  validateUserUuid,
} from './validation';

export interface ResolvedSelfServiceContext {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  ownerScope: StorageOwnerScope;
  selfServiceStorage: PluginSelfServiceStorageScope;
  storageMode?: SpaceStorageMode;
  spaceStatus?: SpaceStatus;
  isReadOnly: boolean;
  lockInfo: SpaceLockInfo | null;
  inheritedPoolSpaceId: string | null;
  inheritedPoolSpaceName: string | null;
}

export class SpaceLockedError extends StorageValidationError {
  readonly lockOwnerNode: string | null;
  readonly lockExpiresAt: string | null;

  constructor(message: string, lockInfo?: SpaceLockInfo | null) {
    super(message, 'SPACE_LOCKED', 423);
    this.name = 'SpaceLockedError';
    this.lockOwnerNode = lockInfo?.ownerNode ?? null;
    this.lockExpiresAt = lockInfo?.expiresAt ?? null;
  }
}

export function assertSelfServiceWritable(scope: ResolvedSelfServiceContext): void {
  if (scope.spaceStatus === 'ARCHIVED') {
    throw new StorageValidationError(
      'Dieser Space ist archiviert. Änderungen am Speicher oder Migrationen sind im Lesemodus gesperrt.',
      'SPACE_ARCHIVED',
      409
    );
  }
  if (scope.spaceStatus === 'LOCKED') {
    throw new SpaceLockedError(
      'Dieser Space ist derzeit gesperrt (Checkout-Lock). Schreib- und Migrationsvorgänge sind vorübergehend blockiert.',
      scope.lockInfo
    );
  }
  if (scope.isReadOnly) {
    throw new StorageValidationError(
      'Dieser Bereich befindet sich im schreibgeschützten Modus.',
      'SCOPE_READ_ONLY',
      403
    );
  }
}

/**
 * Erzwingt strikte Scope- & Eigentümer-Prüfung für alle Self-Service-Endpunkte (SDK v3.0):
 * - `user`-Scope: jeder eingeloggte Benutzer ausschließlich für `user:<ctx.user.uuid>`
 * - `space`-Scope: ausschließlich `SPACE_ADMIN` dieses Spaces (oder Sysadmin) für `space:<ctx.space.id>`
 * - `system`: abgelehnt (403)
 */
export function resolveSelfServiceContext(
  req: PluginBackendAnfrage,
  ctx: PluginBackendKontext
): ResolvedSelfServiceContext {
  if (req.scope === 'user') {
    if (!ctx.user?.uuid) {
      throw new StorageValidationError('Authentifizierung erforderlich.', 'AUTH_REQUIRED', 401);
    }
    const userUuid = validateUserUuid(ctx.user.uuid);
    const ownerScope = formatOwnerScope('user', userUuid);
    if (!ctx.selfServiceStorage) {
      throw new StorageValidationError(
        'Self-Service-Storage ist in dieser SidelineOS-Core-Version oder ohne freigegebene Capability `storage:provider` nicht verfügbar.',
        'SELF_SERVICE_UNAVAILABLE',
        501
      );
    }
    if (ctx.selfServiceStorage.ownerScope !== ownerScope) {
      throw new StorageValidationError(
        'Ungültige Scope-Zuordnung für Self-Service-Storage.',
        'STORAGE_NODE_SCOPE_MISMATCH',
        403
      );
    }
    return {
      scopeType: 'user',
      targetId: userUuid,
      ownerScope,
      selfServiceStorage: ctx.selfServiceStorage,
      isReadOnly: false,
      lockInfo: null,
      inheritedPoolSpaceId: null,
      inheritedPoolSpaceName: null,
    };
  }

  if (req.scope === 'space') {
    if (!ctx.space?.id) {
      throw new StorageValidationError(
        'Kein aktiver Space-Kontext vorhanden.',
        'SPACE_CONTEXT_REQUIRED',
        400
      );
    }
    if (ctx.effectiveRole !== 'SPACE_ADMIN' && !ctx.user?.istSysadmin) {
      throw new StorageValidationError(
        'Nur Space-Administratoren (SPACE_ADMIN) dürfen den Space-Speicher verwalten.',
        'SPACE_ADMIN_REQUIRED',
        403
      );
    }
    const spaceId = validateSpaceId(ctx.space.id);
    const ownerScope = formatOwnerScope('space', spaceId);
    if (!ctx.selfServiceStorage) {
      throw new StorageValidationError(
        'Self-Service-Storage ist in dieser SidelineOS-Core-Version oder ohne freigegebene Capability `storage:provider` nicht verfügbar.',
        'SELF_SERVICE_UNAVAILABLE',
        501
      );
    }
    if (ctx.selfServiceStorage.ownerScope !== ownerScope) {
      throw new StorageValidationError(
        'Ungültige Scope-Zuordnung für Space-Self-Service-Storage.',
        'STORAGE_NODE_SCOPE_MISMATCH',
        403
      );
    }

    const inheritedId =
      ctx.space.storageMode === 'inherit_parent'
        ? (ctx.space.speicher?.geerbterPoolSpaceId ?? ctx.space.parentSpaceId ?? ctx.space.rootSpaceId ?? null)
        : null;
    const inheritedCrumb =
      inheritedId && Array.isArray(ctx.spaceBreadcrumbs)
        ? ctx.spaceBreadcrumbs.find((c) => c.id === inheritedId)
        : undefined;

    const lockInfo: SpaceLockInfo | null =
      ctx.lockInfo ??
      (ctx.space.status === 'LOCKED' && ctx.space.lockOwnerNode
        ? {
            ownerNode: ctx.space.lockOwnerNode,
            expiresAt: ctx.space.lockExpiresAt ?? null,
          }
        : null);

    return {
      scopeType: 'space',
      targetId: spaceId,
      ownerScope,
      selfServiceStorage: ctx.selfServiceStorage,
      storageMode: ctx.space.storageMode,
      spaceStatus: ctx.space.status,
      isReadOnly:
        Boolean(ctx.isReadOnly) ||
        ctx.space.status === 'ARCHIVED' ||
        ctx.space.status === 'LOCKED',
      lockInfo,
      inheritedPoolSpaceId: inheritedId,
      inheritedPoolSpaceName: inheritedCrumb?.name ?? null,
    };
  }

  throw new StorageValidationError(
    'Self-Service-Storage ist nur im persönlichen Benutzer- oder Space-Kontext verfügbar.',
    'SELF_SERVICE_FORBIDDEN',
    403
  );
}

function collectSecretValues(
  config: Record<string, unknown>,
  schema: readonly StorageDriverConfigField[] | undefined
): string[] {
  const secrets: string[] = [];
  if (schema) {
    for (const field of schema) {
      if (field.secret || field.type === 'password') {
        const val = config[field.key];
        if (typeof val === 'string' && val.trim().length > 0) {
          secrets.push(val);
        }
      }
    }
  }
  for (const [key, val] of Object.entries(config)) {
    if (/secret|password|token|key/i.test(key) && typeof val === 'string' && val.trim().length > 0) {
      secrets.push(val);
    }
  }
  return secrets;
}

function requireSelfServiceDriver(
  router: StorageDriverRouter,
  rawDriverId: unknown
): { driverId: string; driver: StorageDriverAdapter } {
  const driverId = validateDriverId(rawDriverId);
  const driver = router.getDriver(driverId);
  if (!driver) {
    throw new StorageValidationError(
      `Storage-Driver '${driverId}' ist nicht registriert.`,
      'DRIVER_NOT_FOUND',
      404
    );
  }
  if (!driver.supportsSelfService) {
    throw new StorageValidationError(
      `Storage-Driver '${driverId}' unterstützt keinen Self-Service (BYO-Storage).`,
      'SELF_SERVICE_UNSUPPORTED',
      400
    );
  }
  return { driverId, driver };
}

function toSelfServiceStatusDTO(
  raw: SpeicherStatus | null,
  ownNodes: readonly StorageDriverNodeDescriptor[],
  allNodes: readonly StorageDriverNodeDescriptor[],
  scope: Pick<
    ResolvedSelfServiceContext,
    'storageMode' | 'inheritedPoolSpaceId' | 'inheritedPoolSpaceName'
  >
): SelfServiceStorageStatusDTO {
  const nodeId = raw?.nodeId ?? 'default';
  const matchedOwn = ownNodes.find((n) => n.qualifiedNodeId === nodeId);
  const matchedAny = matchedOwn ?? allNodes.find((n) => n.qualifiedNodeId === nodeId);
  const istByoNode = Boolean(raw?.istByoNode) || Boolean(matchedOwn);

  return {
    nodeId,
    istByoNode,
    activeNodeLabel: matchedAny?.label ?? null,
    ...(scope.storageMode ? { storageMode: scope.storageMode } : {}),
    inheritedPoolSpaceId: raw?.geerbterPoolSpaceId ?? scope.inheritedPoolSpaceId ?? null,
    inheritedPoolSpaceName: scope.inheritedPoolSpaceName ?? null,
    quotaBytes: raw?.quotaBytes ?? null,
    usedBytes: Math.max(0, Number(raw?.usedBytes ?? 0)),
    softLimitPercent: Number(raw?.softLimitPercent ?? 90),
    auslastungProzent: raw?.auslastungProzent ?? null,
    softLimitErreicht: Boolean(raw?.softLimitErreicht),
    hardLimitErreicht: Boolean(raw?.hardLimitErreicht),
  };
}

function evaluateSwitchBackToSystem(
  storage: SelfServiceStorageStatusDTO,
  byoTrackedBytes = 0
): {
  canSwitchBackToSystem: boolean;
  switchBackBlockedReason: string | null;
} {
  if (!storage.istByoNode) {
    return { canSwitchBackToSystem: false, switchBackBlockedReason: null };
  }

  const effectiveIncomingBytes = Math.max(storage.usedBytes, byoTrackedBytes);

  if (
    effectiveIncomingBytes > 0 &&
    storage.quotaBytes !== null &&
    effectiveIncomingBytes > storage.quotaBytes
  ) {
    return {
      canSwitchBackToSystem: false,
      switchBackBlockedReason:
        storage.quotaBytes === 0
          ? 'Der System-Speicher ist derzeit auf 0 MB gesperrt. Bestehende Dateien können nicht in den System-Speicher zurückübertragen werden.'
          : 'Der aktuelle Speicherverbrauch übersteigt das System-Limit. Bitte reduziere zuerst den Verbrauch oder lass das System-Kontingent erhöhen.',
    };
  }

  return { canSwitchBackToSystem: true, switchBackBlockedReason: null };
}

/**
 * Erstellt die vollständige Multi-Pool-Übersicht für einen Scope:
 * - Übergeordneter (geerbter) Eltern-Pool (falls `storageMode === 'inherit_parent'`)
 * - System-Standard-Pool (bzw. aktiver System-Node)
 * - Alle eigenen BYO-Pools (`space:<id>` / `user:<uuid>`)
 * Jeweils angereichert um die tatsächliche Objekt- & Byte-Verteilung aus `storage_object_locations`.
 */
export async function buildScopePoolsSummary(params: {
  ownerScope: StorageOwnerScope;
  activeNodeId: string;
  storageMode?: SpaceStorageMode;
  inheritedPoolSpaceId?: string | null;
  inheritedPoolSpaceName?: string | null;
  allNodes: readonly StorageDriverNodeDescriptor[];
  db: PluginDbScope;
  router: StorageDriverRouter;
}): Promise<ScopePoolSummaryDTO[]> {
  const {
    ownerScope,
    activeNodeId,
    storageMode,
    inheritedPoolSpaceId,
    inheritedPoolSpaceName,
    allNodes,
    db,
    router,
  } = params;

  const statsByNode = await summarizeLocationsByNode(db, ownerScope);
  const pools: ScopePoolSummaryDTO[] = [];
  const seenQualifiedIds = new Set<string>();

  // Aktiven Standard-System-Node auflösen
  let resolvedDefaultSystem: StorageDriverNodeDescriptor | undefined;
  try {
    const resolved = await router.resolveDriverAndNode('default');
    resolvedDefaultSystem = allNodes.find((n) => n.qualifiedNodeId === resolved.qualifiedNodeId);
  } catch {
    resolvedDefaultSystem = allNodes.find(
      (n) => (!n.ownerScope || n.ownerScope === 'system') && n.status === 'ACTIVE'
    );
  }

  const normalizedActiveNodeId =
    activeNodeId === 'default' && resolvedDefaultSystem
      ? resolvedDefaultSystem.qualifiedNodeId
      : activeNodeId;

  // 1) Übergeordneter (geerbter) Pool oder System-Pool
  const systemNodes = allNodes.filter((n) => !n.ownerScope || n.ownerScope === 'system');
  const activeSystemDescriptor =
    systemNodes.find((n) => n.qualifiedNodeId === normalizedActiveNodeId) ?? resolvedDefaultSystem;

  if (activeSystemDescriptor) {
    const isInherited = storageMode === 'inherit_parent' && Boolean(inheritedPoolSpaceId);
    const stat = statsByNode.get(activeSystemDescriptor.qualifiedNodeId) ?? {
      objectsCount: 0,
      trackedBytes: 0,
    };
    seenQualifiedIds.add(activeSystemDescriptor.qualifiedNodeId);
    pools.push({
      poolId: isInherited ? `inherited:${activeSystemDescriptor.qualifiedNodeId}` : `system:${activeSystemDescriptor.qualifiedNodeId}`,
      poolKind: isInherited ? 'inherited' : 'system',
      qualifiedNodeId: activeSystemDescriptor.qualifiedNodeId,
      driverId: activeSystemDescriptor.driverId,
      nodeId: activeSystemDescriptor.nodeId,
      label: isInherited
        ? `${activeSystemDescriptor.label} (${inheritedPoolSpaceName ? `Pool von ${inheritedPoolSpaceName}` : 'Übergeordneter Pool'})`
        : activeSystemDescriptor.label,
      status: activeSystemDescriptor.status,
      ownerScope: 'system',
      isDefaultUploadTarget:
        activeNodeId === 'default' || normalizedActiveNodeId === activeSystemDescriptor.qualifiedNodeId,
      inheritedFromSpaceId: isInherited ? inheritedPoolSpaceId : null,
      inheritedFromSpaceName: isInherited ? inheritedPoolSpaceName : null,
      endpoint: activeSystemDescriptor.endpoint,
      region: activeSystemDescriptor.region,
      bucket: activeSystemDescriptor.bucket,
      objectsCount: stat.objectsCount,
      trackedBytes: stat.trackedBytes,
    });
  }

  // Weitere System-Nodes, auf denen dieser Scope eventuell noch Objekte liegen hat
  for (const sysNode of systemNodes) {
    if (seenQualifiedIds.has(sysNode.qualifiedNodeId)) continue;
    const stat = statsByNode.get(sysNode.qualifiedNodeId);
    if (!stat || stat.objectsCount === 0) continue;
    seenQualifiedIds.add(sysNode.qualifiedNodeId);
    pools.push({
      poolId: `system:${sysNode.qualifiedNodeId}`,
      poolKind: 'system',
      qualifiedNodeId: sysNode.qualifiedNodeId,
      driverId: sysNode.driverId,
      nodeId: sysNode.nodeId,
      label: sysNode.label,
      status: sysNode.status,
      ownerScope: 'system',
      isDefaultUploadTarget: normalizedActiveNodeId === sysNode.qualifiedNodeId,
      endpoint: sysNode.endpoint,
      region: sysNode.region,
      bucket: sysNode.bucket,
      objectsCount: stat.objectsCount,
      trackedBytes: stat.trackedBytes,
    });
  }

  // 2) Alle eigenen BYO-Pools dieses Scopes
  const ownNodes = allNodes.filter((n) => n.ownerScope === ownerScope);
  for (const ownNode of ownNodes) {
    const stat = statsByNode.get(ownNode.qualifiedNodeId) ?? {
      objectsCount: 0,
      trackedBytes: 0,
    };
    seenQualifiedIds.add(ownNode.qualifiedNodeId);
    pools.push({
      poolId: `byo:${ownNode.qualifiedNodeId}`,
      poolKind: 'byo',
      qualifiedNodeId: ownNode.qualifiedNodeId,
      driverId: ownNode.driverId,
      nodeId: ownNode.nodeId,
      label: ownNode.label,
      status: ownNode.status,
      ownerScope,
      isDefaultUploadTarget: normalizedActiveNodeId === ownNode.qualifiedNodeId,
      endpoint: ownNode.endpoint,
      region: ownNode.region,
      bucket: ownNode.bucket,
      objectsCount: stat.objectsCount,
      trackedBytes: stat.trackedBytes,
    });
  }

  return pools;
}

export async function buildSelfServiceOverview(params: {
  scope: ResolvedSelfServiceContext;
  db: PluginDbScope;
  router: StorageDriverRouter;
}): Promise<SelfServiceOverviewDTO> {
  const { scope, db, router } = params;

  const [ownRawStatus, allNodes] = await Promise.all([
    scope.selfServiceStorage.getOwnStorageStatus(),
    router.listAllNodes(),
  ]);

  const ownNodes = allNodes.filter((n) => n.ownerScope === scope.ownerScope);
  const registeredDrivers = router.listDrivers();
  const selfServiceDrivers: SelfServiceDriverDTO[] = [];

  for (const info of registeredDrivers) {
    const adapter = router.getDriver(info.driverId);
    const supports = Boolean(adapter?.supportsSelfService ?? info.supportsSelfService);
    const schema = adapter?.configSchema ?? info.configSchema;
    if (supports && Array.isArray(schema) && schema.length > 0) {
      selfServiceDrivers.push({
        pluginId: info.pluginId,
        driverId: info.driverId,
        label: info.label,
        capabilities: info.capabilities,
        configSchema: schema,
      });
    }
  }

  const storage = toSelfServiceStatusDTO(ownRawStatus, ownNodes, allNodes, scope);
  const pools = await buildScopePoolsSummary({
    ownerScope: scope.ownerScope,
    activeNodeId: storage.nodeId,
    storageMode: scope.storageMode,
    inheritedPoolSpaceId: storage.inheritedPoolSpaceId,
    inheritedPoolSpaceName: storage.inheritedPoolSpaceName,
    allNodes,
    db,
    router,
  });

  const activePoolTrackedBytes =
    pools.find((p) => p.isDefaultUploadTarget && p.poolKind === 'byo')?.trackedBytes ?? 0;
  const switchBack = evaluateSwitchBackToSystem(storage, activePoolTrackedBytes);

  return {
    scopeType: scope.scopeType,
    ownerScope: scope.ownerScope,
    ...(scope.spaceStatus ? { spaceStatus: scope.spaceStatus } : {}),
    isReadOnly: scope.isReadOnly,
    lockInfo: scope.lockInfo,
    storage,
    pools,
    ownNodes,
    selfServiceDrivers,
    canSwitchBackToSystem: switchBack.canSwitchBackToSystem,
    switchBackBlockedReason: switchBack.switchBackBlockedReason,
  };
}

export async function listSelfServiceLocations(params: {
  scope: ResolvedSelfServiceContext;
  db: PluginDbScope;
  router: StorageDriverRouter;
  qualifiedNodeId?: string;
  pluginId?: string;
  entityUri?: string;
  prefix?: string;
  search?: string;
  limit?: number;
}): Promise<LocationsListResponseDTO> {
  const { scope, db, router } = params;
  const [ownRawStatus, allNodes] = await Promise.all([
    scope.selfServiceStorage.getOwnStorageStatus(),
    router.listAllNodes(),
  ]);
  const labelMap = new Map(allNodes.map((n) => [n.qualifiedNodeId, n.label]));

  const [locations, pools] = await Promise.all([
    listObjectLocations(
      db,
      {
        ownerScope: scope.ownerScope,
        qualifiedNodeId: params.qualifiedNodeId,
        pluginId: params.pluginId,
        entityUri: params.entityUri,
        prefix: params.prefix,
        search: params.search,
        limit: params.limit,
      },
      labelMap
    ),
    buildScopePoolsSummary({
      ownerScope: scope.ownerScope,
      activeNodeId: ownRawStatus?.nodeId ?? 'default',
      storageMode: scope.storageMode,
      inheritedPoolSpaceId: ownRawStatus?.geerbterPoolSpaceId ?? scope.inheritedPoolSpaceId,
      inheritedPoolSpaceName: scope.inheritedPoolSpaceName,
      allNodes,
      db,
      router,
    }),
  ]);

  const totalBytes = locations.reduce((acc, item) => acc + item.sizeBytes, 0);

  return {
    ownerScope: scope.ownerScope,
    locations,
    pools,
    totalObjects: locations.length,
    totalBytes,
  };
}

export async function migrateSelfServiceObjects(params: {
  scope: ResolvedSelfServiceContext;
  objectKeys?: string[];
  prefix?: string;
  entityUri?: string;
  targetNodeId: unknown;
  cleanupDelayMinutes: number;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin?: PluginCoreAdminScope;
}): Promise<MigrateScopeObjectsResult> {
  assertSelfServiceWritable(params.scope);
  const targetQualifiedNodeId = validateQualifiedNodeId(params.targetNodeId);

  return migrateScopeObjects({
    scopeType: params.scope.scopeType,
    targetId: params.scope.targetId,
    objectKeys: params.objectKeys,
    prefix: params.prefix,
    entityUri: params.entityUri,
    targetQualifiedNodeId,
    cleanupDelayMinutes: params.cleanupDelayMinutes,
    db: params.db,
    router: params.router,
    coreAdmin: params.coreAdmin,
    selfServiceStorage: params.scope.selfServiceStorage,
  });
}

export async function testSelfServiceNodeConfig(params: {
  scope: ResolvedSelfServiceContext;
  driverId: unknown;
  config: Record<string, unknown>;
  router: StorageDriverRouter;
}): Promise<SelfServiceTestResultDTO> {
  const { scope, config, router } = params;
  const { driverId, driver } = requireSelfServiceDriver(router, params.driverId);

  if (typeof driver.testScopedNodeConfig !== 'function') {
    throw new StorageValidationError(
      `Storage-Driver '${driverId}' stellt keinen Self-Service-Verbindungstest bereit.`,
      'SELF_SERVICE_UNSUPPORTED',
      501
    );
  }

  const secrets = collectSecretValues(config, driver.configSchema);
  try {
    const res = await driver.testScopedNodeConfig({
      ownerScope: scope.ownerScope,
      config,
    });
    return {
      ok: Boolean(res.ok),
      nachricht: redactSecretsInText(res.nachricht ?? '', secrets),
      ...(res.latencyMs !== undefined ? { latencyMs: res.latencyMs } : {}),
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Verbindungstest fehlgeschlagen.';
    return {
      ok: false,
      nachricht: redactSecretsInText(rawMsg, secrets),
    };
  }
}

export async function upsertSelfServiceNode(params: {
  scope: ResolvedSelfServiceContext;
  driverId: unknown;
  nodeId?: unknown;
  label: unknown;
  config: Record<string, unknown>;
  router: StorageDriverRouter;
}): Promise<StorageDriverNodeDescriptor> {
  assertSelfServiceWritable(params.scope);
  const { scope, config, router } = params;
  const { driverId, driver } = requireSelfServiceDriver(router, params.driverId);

  if (typeof driver.upsertScopedNode !== 'function') {
    throw new StorageValidationError(
      `Storage-Driver '${driverId}' unterstützt das Anlegen eigener Nodes nicht.`,
      'SELF_SERVICE_UNSUPPORTED',
      501
    );
  }

  const label = validateByoNodeLabel(params.label);
  const optionalNodeId =
    typeof params.nodeId === 'string' && params.nodeId.trim().length > 0
      ? validateNodeIdSegment(params.nodeId)
      : undefined;

  if (optionalNodeId) {
    const driverNodes = await driver.listNodes();
    const existing = driverNodes.find((n) => n.nodeId === optionalNodeId);
    if (existing && existing.ownerScope !== scope.ownerScope) {
      throw new StorageValidationError(
        'Kein Zugriff auf Speicher-Nodes eines anderen Bereichs.',
        'STORAGE_NODE_SCOPE_MISMATCH',
        403
      );
    }
  }

  const secrets = collectSecretValues(config, driver.configSchema);
  try {
    return await driver.upsertScopedNode({
      ownerScope: scope.ownerScope,
      ...(optionalNodeId ? { nodeId: optionalNodeId } : {}),
      label,
      config,
    });
  } catch (err) {
    const rawMsg =
      err instanceof Error ? err.message : 'Speicher-Node konnte nicht gespeichert werden.';
    const statusCode =
      err instanceof StorageValidationError
        ? err.statusCode
        : err &&
            typeof err === 'object' &&
            'statusCode' in err &&
            typeof (err as { statusCode?: unknown }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 400;
    const code = err instanceof StorageValidationError ? err.code : 'BYO_NODE_UPSERT_FAILED';
    throw new StorageValidationError(redactSecretsInText(rawMsg, secrets), code, statusCode);
  }
}

export async function deleteSelfServiceNode(params: {
  scope: ResolvedSelfServiceContext;
  qualifiedNodeId: unknown;
  db: PluginDbScope;
  router: StorageDriverRouter;
}): Promise<{ deleted: true; qualifiedNodeId: string }> {
  assertSelfServiceWritable(params.scope);
  const { scope, db, router } = params;
  const qualified = validateQualifiedNodeId(params.qualifiedNodeId);
  const parsed = parseQualifiedNodeId(qualified);

  if (!parsed.driverId) {
    throw new StorageValidationError(
      'Bitte gib eine qualifizierte Node-ID im Format "<driverId>:<nodeId>" an.',
      'INVALID_QUALIFIED_NODE_ID',
      400
    );
  }

  const { driverId, driver } = requireSelfServiceDriver(router, parsed.driverId);
  if (typeof driver.deleteScopedNode !== 'function') {
    throw new StorageValidationError(
      `Storage-Driver '${driverId}' unterstützt das Entfernen eigener Nodes nicht.`,
      'SELF_SERVICE_UNSUPPORTED',
      501
    );
  }

  const [driverNodes, ownStatus, statsByNode] = await Promise.all([
    driver.listNodes(),
    scope.selfServiceStorage.getOwnStorageStatus(),
    summarizeLocationsByNode(db, scope.ownerScope),
  ]);

  const targetNode = driverNodes.find(
    (n) => n.nodeId === parsed.nodeId || n.qualifiedNodeId === qualified
  );
  if (!targetNode) {
    throw new StorageValidationError(
      `Speicher-Node '${qualified}' wurde nicht gefunden.`,
      'NODE_NOT_FOUND',
      404
    );
  }
  if (targetNode.ownerScope !== scope.ownerScope) {
    throw new StorageValidationError(
      'Kein Zugriff auf Speicher-Nodes eines anderen Bereichs.',
      'STORAGE_NODE_SCOPE_MISMATCH',
      403
    );
  }

  if (ownStatus?.nodeId === targetNode.qualifiedNodeId) {
    throw new StorageValidationError(
      'Der aktuell als Standard-Upload-Ziel aktive Speicher-Node kann nicht gelöscht werden. Wechsle zuerst auf einen anderen Pool.',
      'NODE_IN_USE',
      409
    );
  }

  const trackedOnNode = statsByNode.get(targetNode.qualifiedNodeId);
  if (trackedOnNode && trackedOnNode.objectsCount > 0) {
    throw new StorageValidationError(
      `Auf diesem Pool liegen noch ${trackedOnNode.objectsCount} gespeicherte Objekte. Bitte migriere diese zuerst auf einen anderen Pool.`,
      'NODE_HAS_OBJECTS',
      409
    );
  }

  await driver.deleteScopedNode({
    ownerScope: scope.ownerScope,
    nodeId: targetNode.nodeId,
  });

  return { deleted: true, qualifiedNodeId: targetNode.qualifiedNodeId };
}

export async function activateSelfServiceNode(params: {
  scope: ResolvedSelfServiceContext;
  targetQualifiedNodeId: unknown;
  migrateExisting: boolean;
  cleanupDelayMinutes: number;
  isSysadmin: boolean;
  db: PluginDbScope;
  router: StorageDriverRouter;
  coreAdmin?: PluginCoreAdminScope;
}): Promise<SelfServiceActivateResultDTO> {
  assertSelfServiceWritable(params.scope);
  const { scope, migrateExisting, cleanupDelayMinutes, isSysadmin, db, router, coreAdmin } = params;
  const validatedTarget = validateQualifiedNodeId(params.targetQualifiedNodeId);
  const isSwitchToSystem = validatedTarget.toLowerCase() === 'default';

  const [allNodes, currentRaw, statsByNode] = await Promise.all([
    router.listAllNodes(),
    scope.selfServiceStorage.getOwnStorageStatus(),
    summarizeLocationsByNode(db, scope.ownerScope),
  ]);
  const ownNodes = allNodes.filter((n) => n.ownerScope === scope.ownerScope);
  const currentStatus = toSelfServiceStatusDTO(currentRaw, ownNodes, allNodes, scope);

  let assignNodeArg = 'default';
  let migrationTargetId = 'default';

  if (isSwitchToSystem) {
    const activeByoBytes = statsByNode.get(currentStatus.nodeId)?.trackedBytes ?? 0;
    const switchCheck = evaluateSwitchBackToSystem(currentStatus, activeByoBytes);
    if (currentStatus.istByoNode && !switchCheck.canSwitchBackToSystem) {
      throw new StorageValidationError(
        switchCheck.switchBackBlockedReason ??
          'Rückwechsel auf den System-Speicher ist wegen des aktuellen Kontingents nicht möglich.',
        'SYSTEM_QUOTA_INSUFFICIENT',
        409
      );
    }
    assignNodeArg = 'default';
    migrationTargetId = 'default';
  } else {
    const targetDescriptor = allNodes.find((n) => n.qualifiedNodeId === validatedTarget);
    if (!targetDescriptor) {
      throw new StorageValidationError(
        `Ziel-Node '${validatedTarget}' wurde nicht gefunden.`,
        'TARGET_NODE_NOT_FOUND',
        404
      );
    }
    if (targetDescriptor.ownerScope !== scope.ownerScope) {
      throw new StorageValidationError(
        'Du darfst ausschließlich deine eigenen BYO-Speicher-Nodes oder den System-Speicher aktivieren.',
        'STORAGE_NODE_SCOPE_MISMATCH',
        403
      );
    }
    if (targetDescriptor.status !== 'ACTIVE') {
      throw new StorageValidationError(
        `Ziel-Node '${targetDescriptor.qualifiedNodeId}' ist nicht aktiv (Status: ${targetDescriptor.status}).`,
        'TARGET_NODE_NOT_ACTIVE',
        409
      );
    }
    assignNodeArg = targetDescriptor.qualifiedNodeId;
    migrationTargetId = targetDescriptor.qualifiedNodeId;
  }

  let migrationResult = null;
  let updatedRaw: SpeicherStatus | null = null;

  if (migrateExisting) {
    migrationResult = await migrateScopeBetweenNodes({
      scopeType: scope.scopeType,
      targetId: scope.targetId,
      targetQualifiedNodeId: migrationTargetId,
      targetNodeIdToAssign: assignNodeArg,
      cleanupDelayMinutes,
      db,
      router,
      coreAdmin,
      selfServiceStorage: scope.selfServiceStorage,
      skipCoreReconcile: !isSysadmin,
    });
    updatedRaw = await scope.selfServiceStorage.getOwnStorageStatus();
  } else {
    updatedRaw = await scope.selfServiceStorage.assignOwnNode(assignNodeArg);
  }

  const finalStatus = toSelfServiceStatusDTO(updatedRaw, ownNodes, allNodes, scope);

  return {
    ownerScope: scope.ownerScope,
    targetQualifiedNodeId: assignNodeArg,
    migrated: Boolean(migrationResult),
    migration: migrationResult,
    storage: finalStatus,
  };
}
