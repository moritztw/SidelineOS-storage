import type {
  BenutzerSpeicherStatus,
  ClubSpeicherStatus,
  PluginBackendAnfrage,
  PluginBackendKontext,
  PluginCoreAdminScope,
  PluginDbScope,
  PluginSelfServiceStorageScope,
  StorageDriverAdapter,
  StorageDriverConfigField,
  StorageDriverNodeDescriptor,
} from '@sidelineos/plugin-sdk';
import type {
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
import { migrateScopeBetweenNodes } from './storageOperations';
import {
  formatOwnerScope,
  redactSecretsInText,
  StorageValidationError,
  validateByoNodeLabel,
  validateClubId,
  validateDriverId,
  validateNodeIdSegment,
  validateQualifiedNodeId,
  validateUserUuid,
} from './validation';

export interface ResolvedSelfServiceContext {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  ownerScope: StorageOwnerScope;
  selfServiceStorage: PluginSelfServiceStorageScope;
}

/**
 * Erzwingt strikte Scope- & Eigentümer-Prüfung für alle Self-Service-Endpunkte:
 * - `user`-Scope: jeder eingeloggte Benutzer ausschließlich für `user:<ctx.user.uuid>`
 * - `club`-Scope: ausschließlich `CLUB_ADMIN` dieses Vereins (oder Sysadmin) für `club:<ctx.club.id>`
 * - `team`/`system`: abgelehnt (403)
 */
export function resolveSelfServiceContext(
  req: PluginBackendAnfrage,
  ctx: PluginBackendKontext
): ResolvedSelfServiceContext {
  if (req.scope === 'user') {
    if (!ctx.user?.uuid) {
      throw new StorageValidationError(
        'Authentifizierung erforderlich.',
        'AUTH_REQUIRED',
        401
      );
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
    };
  }

  if (req.scope === 'club') {
    if (!ctx.club?.id) {
      throw new StorageValidationError(
        'Kein aktiver Vereinskontext vorhanden.',
        'CLUB_CONTEXT_REQUIRED',
        400
      );
    }
    if (ctx.clubRolle !== 'CLUB_ADMIN' && !ctx.user?.istSysadmin) {
      throw new StorageValidationError(
        'Nur Vereinsadministratoren (CLUB_ADMIN) dürfen den Vereins-Speicher verwalten.',
        'CLUB_ADMIN_REQUIRED',
        403
      );
    }
    const clubId = validateClubId(ctx.club.id);
    const ownerScope = formatOwnerScope('club', clubId);
    if (!ctx.selfServiceStorage) {
      throw new StorageValidationError(
        'Self-Service-Storage ist in dieser SidelineOS-Core-Version oder ohne freigegebene Capability `storage:provider` nicht verfügbar.',
        'SELF_SERVICE_UNAVAILABLE',
        501
      );
    }
    if (ctx.selfServiceStorage.ownerScope !== ownerScope) {
      throw new StorageValidationError(
        'Ungültige Scope-Zuordnung für Vereins-Self-Service-Storage.',
        'STORAGE_NODE_SCOPE_MISMATCH',
        403
      );
    }
    return {
      scopeType: 'club',
      targetId: clubId,
      ownerScope,
      selfServiceStorage: ctx.selfServiceStorage,
    };
  }

  throw new StorageValidationError(
    'Self-Service-Storage ist nur im persönlichen Benutzer- oder Vereinskontext verfügbar.',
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
  raw: BenutzerSpeicherStatus | ClubSpeicherStatus | null,
  ownNodes: readonly StorageDriverNodeDescriptor[],
  allNodes: readonly StorageDriverNodeDescriptor[]
): SelfServiceStorageStatusDTO {
  const nodeId = raw?.nodeId ?? 'default';
  const matchedOwn = ownNodes.find((n) => n.qualifiedNodeId === nodeId);
  const matchedAny = matchedOwn ?? allNodes.find((n) => n.qualifiedNodeId === nodeId);
  const istByoNode = Boolean(raw?.istByoNode) || Boolean(matchedOwn);

  return {
    nodeId,
    istByoNode,
    activeNodeLabel: matchedAny?.label ?? null,
    quotaBytes: raw?.quotaBytes ?? null,
    usedBytes: Math.max(0, Number(raw?.usedBytes ?? 0)),
    softLimitPercent: Number(raw?.softLimitPercent ?? 90),
    auslastungProzent: raw?.auslastungProzent ?? null,
    softLimitErreicht: Boolean(raw?.softLimitErreicht),
    hardLimitErreicht: Boolean(raw?.hardLimitErreicht),
  };
}

function evaluateSwitchBackToSystem(storage: SelfServiceStorageStatusDTO): {
  canSwitchBackToSystem: boolean;
  switchBackBlockedReason: string | null;
} {
  if (!storage.istByoNode) {
    return { canSwitchBackToSystem: false, switchBackBlockedReason: null };
  }

  if (
    storage.usedBytes > 0 &&
    storage.quotaBytes !== null &&
    storage.usedBytes > storage.quotaBytes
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

export async function buildSelfServiceOverview(params: {
  scope: ResolvedSelfServiceContext;
  router: StorageDriverRouter;
}): Promise<SelfServiceOverviewDTO> {
  const { scope, router } = params;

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

  const storage = toSelfServiceStatusDTO(ownRawStatus, ownNodes, allNodes);
  const switchBack = evaluateSwitchBackToSystem(storage);

  return {
    scopeType: scope.scopeType,
    ownerScope: scope.ownerScope,
    storage,
    ownNodes,
    selfServiceDrivers,
    canSwitchBackToSystem: switchBack.canSwitchBackToSystem,
    switchBackBlockedReason: switchBack.switchBackBlockedReason,
  };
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
        : err && typeof err === 'object' && 'statusCode' in err && typeof (err as { statusCode?: unknown }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 400;
    const code =
      err instanceof StorageValidationError
        ? err.code
        : 'BYO_NODE_UPSERT_FAILED';
    throw new StorageValidationError(redactSecretsInText(rawMsg, secrets), code, statusCode);
  }
}

export async function deleteSelfServiceNode(params: {
  scope: ResolvedSelfServiceContext;
  qualifiedNodeId: unknown;
  router: StorageDriverRouter;
}): Promise<{ deleted: true; qualifiedNodeId: string }> {
  const { scope, router } = params;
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

  const [driverNodes, ownStatus] = await Promise.all([
    driver.listNodes(),
    scope.selfServiceStorage.getOwnStorageStatus(),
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
      'Der aktuell aktive Speicher-Node kann nicht gelöscht werden. Wechsle zuerst auf einen anderen Node oder auf den System-Speicher.',
      'NODE_IN_USE',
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
  const { scope, migrateExisting, cleanupDelayMinutes, isSysadmin, db, router, coreAdmin } = params;
  const validatedTarget = validateQualifiedNodeId(params.targetQualifiedNodeId);
  const isSwitchToSystem = validatedTarget.toLowerCase() === 'default';

  const [allNodes, currentRaw] = await Promise.all([
    router.listAllNodes(),
    scope.selfServiceStorage.getOwnStorageStatus(),
  ]);
  const ownNodes = allNodes.filter((n) => n.ownerScope === scope.ownerScope);
  const currentStatus = toSelfServiceStatusDTO(currentRaw, ownNodes, allNodes);

  let assignNodeArg = 'default';
  let migrationTargetId = 'default';

  if (isSwitchToSystem) {
    const switchCheck = evaluateSwitchBackToSystem(currentStatus);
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
  let updatedRaw: BenutzerSpeicherStatus | ClubSpeicherStatus | null = null;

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

  const finalStatus = toSelfServiceStatusDTO(updatedRaw, ownNodes, allNodes);

  return {
    ownerScope: scope.ownerScope,
    targetQualifiedNodeId: assignNodeArg,
    migrated: Boolean(migrationResult),
    migration: migrationResult,
    storage: finalStatus,
  };
}
