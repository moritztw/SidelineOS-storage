import {
  definiereBackendPlugin,
  type PluginBackendAnfrage,
  type PluginBackendAntwort,
  type PluginBackendKontext,
  type PluginSqlMigration,
  type PrivilegiertePluginPermission,
  type SidelineBackendPlugin,
  type StorageDriverNodeDescriptor,
} from '@sidelineos/plugin-sdk';
import migration001Sql from '../migrations/001_storage_schema.sql';
import migration002Sql from '../migrations/002_scope_quotas.sql';
import migration003Sql from '../migrations/003_unified_spaces_and_locations.sql';
import { manifest } from './manifest';
import { formatQualifiedNodeId, StorageRouterError } from './services/driverContract';
import { StorageDriverRouter } from './services/driverRouter';
import { listObjectLocations } from './services/objectLocations';
import {
  activateSelfServiceNode,
  assertSelfServiceWritable,
  buildScopePoolsSummary,
  buildSelfServiceOverview,
  deleteSelfServiceNode,
  listSelfServiceLocations,
  migrateSelfServiceObjects,
  resolveSelfServiceContext,
  SpaceLockedError,
  testSelfServiceNodeConfig,
  upsertSelfServiceNode,
} from './services/selfServiceOperations';
import {
  applyDefaultQuotaToSpaces,
  copyObjectsAcrossScopes,
  countCleanupQueue,
  getExplicitUnlimitedSpaceIds,
  getExplicitUnlimitedUserUuids,
  getQuotaPolicy,
  getUserQuotaPolicy,
  listCleanupQueue,
  listRecentJobRuns,
  migrateScopeObjects,
  migrateSpaceBetweenNodes,
  migrateUserBetweenNodes,
  processCleanupQueue,
  reconcileSpaceStorageUsage,
  reconcileUserStorageUsage,
  removeCleanupQueueEntry,
  setSpaceQuotaWithOverride,
  setUserQuotaWithOverride,
  updateQuotaPolicy,
  updateUserQuotaPolicy,
} from './services/storageOperations';
import {
  DEFAULT_QUOTA_BYTES,
  formatOwnerScope,
  parseOwnerScope,
  StorageValidationError,
  validateCleanupDelayMinutes,
  validateDriverId,
  validateNodeIdSegment,
  validateQualifiedNodeId,
  validateQuotaPolicyParams,
  validateSpaceId,
  validateSpaceQuotaParams,
  validateUserQuotaParams,
  validateUserQuotaPolicyParams,
  validateUserUuid,
} from './services/validation';
import type {
  CapabilityStatusDTO,
  ChildSpaceStorageOverviewDTO,
  DriverOverviewDTO,
  PluginStatusDTO,
  SpaceStorageOverviewDTO,
  UserStorageOverviewDTO,
} from './types/storage';

export const STORAGE_MIGRATIONS: readonly PluginSqlMigration[] = [
  {
    name: '001_storage_schema.sql',
    sql: migration001Sql,
  },
  {
    name: '002_scope_quotas.sql',
    sql: migration002Sql,
  },
  {
    name: '003_unified_spaces_and_locations.sql',
    sql: migration003Sql,
  },
];

const RELEVANT_CAPABILITIES: readonly PrivilegiertePluginPermission[] = [
  'storage:provider',
  'core:storage-quota-manage',
  'core:storage-nodes-manage',
];

function asBodyObject(body: unknown): Record<string, unknown> {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

function normalizePath(rawPath: string): string {
  const trimmed = (rawPath || '/').trim();
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (withLeading.length > 1 && withLeading.endsWith('/')) {
    return withLeading.slice(0, -1);
  }
  return withLeading;
}

function requireSysadmin(ctx: PluginBackendKontext): PluginBackendAntwort | null {
  if (!ctx.user?.istSysadmin) {
    return {
      status: 403,
      body: {
        fehler: 'Nur Systemadministratoren dürfen Storage-Infrastruktur-Endpunkte aufrufen.',
        code: 'SYSADMIN_REQUIRED',
      },
    };
  }
  return null;
}

function requireCapability(
  ctx: PluginBackendKontext,
  capability: PrivilegiertePluginPermission
): PluginBackendAntwort | null {
  if (!ctx.hasApprovedCapability(capability)) {
    return {
      status: 403,
      body: {
        fehler: `Privilegierte Capability '${capability}' ist für Plugin 'storage' nicht freigegeben.`,
        code: 'CAPABILITY_REQUIRED',
        capability,
      },
    };
  }
  return null;
}

function toErrorResponse(err: unknown): PluginBackendAntwort {
  if (err instanceof SpaceLockedError) {
    return {
      status: 423,
      body: {
        fehler: err.message,
        code: err.code,
        lockOwnerNode: err.lockOwnerNode,
        lockExpiresAt: err.lockExpiresAt,
      },
    };
  }
  if (err instanceof StorageValidationError) {
    return {
      status: err.statusCode,
      body: {
        fehler: err.message,
        code: err.code,
      },
    };
  }
  if (err instanceof StorageRouterError) {
    return {
      status: err.statusCode,
      body: {
        fehler: err.message,
        code: err.code,
        ...(err.driverId ? { driverId: err.driverId } : {}),
        ...(err.nodeId ? { nodeId: err.nodeId } : {}),
      },
    };
  }

  const statusCode =
    err &&
    typeof err === 'object' &&
    'statusCode' in err &&
    typeof (err as { statusCode?: unknown }).statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : 500;
  const message =
    err instanceof Error ? err.message : 'Unerwarteter Fehler im Storage-Plugin.';

  return {
    status: statusCode,
    body: {
      fehler: message,
      code: 'INTERNAL_STORAGE_ERROR',
    },
  };
}

function queryStringParam(query: Record<string, unknown>, key: string): string | undefined {
  const raw = query?.[key];
  if (typeof raw === 'string' && raw.trim().length > 0) return raw.trim();
  return undefined;
}

async function buildDriversOverview(router: StorageDriverRouter): Promise<{
  drivers: DriverOverviewDTO[];
  nodes: StorageDriverNodeDescriptor[];
}> {
  const registered = router.listDrivers();
  const drivers: DriverOverviewDTO[] = [];
  const allNodes: StorageDriverNodeDescriptor[] = [];

  for (const info of registered) {
    const adapter = router.getDriver(info.driverId);
    if (!adapter) {
      drivers.push({
        pluginId: info.pluginId,
        driverId: info.driverId,
        label: info.label,
        capabilities: info.capabilities,
        supportsSelfService: info.supportsSelfService,
        configSchema: info.configSchema,
        nodes: [],
        error: 'Driver-Adapter derzeit nicht gebunden.',
      });
      continue;
    }

    try {
      const nodes = await adapter.listNodes();
      drivers.push({
        pluginId: info.pluginId,
        driverId: info.driverId,
        label: info.label,
        capabilities: info.capabilities,
        supportsSelfService: adapter.supportsSelfService ?? info.supportsSelfService,
        configSchema: adapter.configSchema ?? info.configSchema,
        nodes,
      });
      allNodes.push(...nodes);
    } catch (err) {
      drivers.push({
        pluginId: info.pluginId,
        driverId: info.driverId,
        label: info.label,
        capabilities: info.capabilities,
        supportsSelfService: adapter.supportsSelfService ?? info.supportsSelfService,
        configSchema: adapter.configSchema ?? info.configSchema,
        nodes: [],
        error: err instanceof Error ? err.message : 'Nodes konnten nicht abgefragt werden.',
      });
    }
  }

  return { drivers, nodes: allNodes };
}

export function createStorageBackendPlugin(): SidelineBackendPlugin {
  const router = new StorageDriverRouter();

  router.setMigrationHooks({
    onMigrateObjects: async (params) => {
      const db = router.getDb();
      if (!db) {
        throw new StorageRouterError(
          'Plugin-Datenbank ist nicht an StorageDriverRouter gebunden.',
          'DB_NOT_BOUND',
          503
        );
      }
      const parsed = parseOwnerScope(params.ownerScope);
      const result = await migrateScopeObjects({
        scopeType: parsed.scopeType,
        targetId: parsed.targetId,
        objectKeys: params.objectKeys,
        prefix: params.prefix,
        entityUri: params.entityUri,
        targetQualifiedNodeId: validateQualifiedNodeId(params.targetNodeId),
        cleanupDelayMinutes: params.cleanupDelayMinutes ?? 0,
        db,
        router,
        coreAdmin: params.coreAdmin,
      });
      return {
        ownerScope: result.ownerScope,
        targetQualifiedNodeId: result.targetQualifiedNodeId,
        objectsMigrated: result.objectsMigrated,
        objectsSkipped: result.objectsSkipped,
        bytesMigrated: result.bytesMigrated,
        systemQuotaDeltaBytes: result.systemQuotaDeltaBytes,
        cleanupScheduledCount: result.cleanupScheduledCount,
      };
    },
    onCopyObjectsAcrossScopes: async (params) => {
      const db = router.getDb();
      if (!db) {
        throw new StorageRouterError(
          'Plugin-Datenbank ist nicht an StorageDriverRouter gebunden.',
          'DB_NOT_BOUND',
          503
        );
      }
      const src = parseOwnerScope(params.sourceOwnerScope);
      const dst = parseOwnerScope(params.targetOwnerScope);
      const result = await copyObjectsAcrossScopes({
        sourceScopeType: src.scopeType,
        sourceTargetId: src.targetId,
        targetScopeType: dst.scopeType,
        targetTargetId: dst.targetId,
        items: params.items,
        targetNodeId: params.targetNodeId,
        db,
        router,
        coreAdmin: params.coreAdmin,
      });
      return {
        sourceOwnerScope: result.sourceOwnerScope,
        targetOwnerScope: result.targetOwnerScope,
        targetQualifiedNodeId: result.targetQualifiedNodeId,
        objectsCopied: result.objectsCopied,
        bytesCopied: result.bytesCopied,
        targetSystemQuotaDeltaBytes: result.targetSystemQuotaDeltaBytes,
      };
    },
  });

  const storageProvider = router.createProviderAdapter();

  async function handleRequest(
    req: PluginBackendAnfrage,
    ctx: PluginBackendKontext
  ): Promise<PluginBackendAntwort> {
    router.bindContext({
      db: ctx.db,
      storageDrivers: ctx.coreAdmin?.storageDrivers ?? router.getDriversScope(),
    });

    const method = (req.method || 'GET').toUpperCase();
    const path = normalizePath(req.path);

    try {
      // ======================================================================
      // Self-Service-Routen (`user`- und `space`-Scope, keine Sysadmin-Pflicht)
      // ======================================================================
      if (path === '/self-service' || path.startsWith('/self-service/')) {
        const selfScope = resolveSelfServiceContext(req, ctx);

        // ---- GET /self-service/overview ----
        if (method === 'GET' && path === '/self-service/overview') {
          const overview = await buildSelfServiceOverview({
            scope: selfScope,
            db: ctx.db,
            router,
          });
          return { status: 200, body: overview };
        }

        // ---- GET /self-service/locations ----
        if (method === 'GET' && path === '/self-service/locations') {
          const limitRaw = Number(req.query?.limit ?? 250);
          const locations = await listSelfServiceLocations({
            scope: selfScope,
            db: ctx.db,
            router,
            qualifiedNodeId: queryStringParam(req.query, 'nodeId'),
            pluginId: queryStringParam(req.query, 'pluginId'),
            entityUri: queryStringParam(req.query, 'entityUri'),
            prefix: queryStringParam(req.query, 'prefix'),
            search: queryStringParam(req.query, 'search'),
            limit: Number.isFinite(limitRaw) ? limitRaw : 250,
          });
          return { status: 200, body: locations };
        }

        // ---- POST /self-service/migrate-objects ----
        if (method === 'POST' && path === '/self-service/migrate-objects') {
          const body = asBodyObject(req.body);
          const objectKeys = Array.isArray(body.objectKeys)
            ? body.objectKeys.filter((k): k is string => typeof k === 'string')
            : undefined;
          const prefix = typeof body.prefix === 'string' ? body.prefix : undefined;
          const entityUri = typeof body.entityUri === 'string' ? body.entityUri : undefined;
          const cleanupDelayMinutes = validateCleanupDelayMinutes(body.cleanupDelayMinutes, 0);

          const result = await migrateSelfServiceObjects({
            scope: selfScope,
            objectKeys,
            prefix,
            entityUri,
            targetNodeId: body.targetNodeId ?? body.targetQualifiedNodeId,
            cleanupDelayMinutes,
            db: ctx.db,
            router,
            coreAdmin: ctx.coreAdmin,
          });
          return { status: 200, body: result };
        }

        // ---- POST /self-service/nodes/test ----
        if (method === 'POST' && path === '/self-service/nodes/test') {
          const body = asBodyObject(req.body);
          const config = asBodyObject(body.config);
          const result = await testSelfServiceNodeConfig({
            scope: selfScope,
            driverId: body.driverId,
            config,
            router,
          });
          return { status: 200, body: result };
        }

        // ---- POST /self-service/nodes ----
        if (method === 'POST' && path === '/self-service/nodes') {
          const body = asBodyObject(req.body);
          const config = asBodyObject(body.config);
          const node = await upsertSelfServiceNode({
            scope: selfScope,
            driverId: body.driverId,
            nodeId: body.nodeId,
            label: body.label,
            config,
            router,
          });
          return { status: 201, body: { node } };
        }

        // ---- PUT /self-service/nodes/:driverId/:nodeId ----
        const selfNodeMatch = path.match(/^\/self-service\/nodes\/([^/]+)\/([^/]+)$/);
        if (method === 'PUT' && selfNodeMatch) {
          const body = asBodyObject(req.body);
          const config = asBodyObject(body.config);
          const driverId = decodeURIComponent(selfNodeMatch[1]);
          const nodeId = decodeURIComponent(selfNodeMatch[2]);
          const node = await upsertSelfServiceNode({
            scope: selfScope,
            driverId,
            nodeId,
            label: body.label,
            config,
            router,
          });
          return { status: 200, body: { node } };
        }

        // ---- DELETE /self-service/nodes/:driverId/:nodeId ----
        if (method === 'DELETE' && selfNodeMatch) {
          const driverId = validateDriverId(decodeURIComponent(selfNodeMatch[1]));
          const nodeId = validateNodeIdSegment(decodeURIComponent(selfNodeMatch[2]));
          const result = await deleteSelfServiceNode({
            scope: selfScope,
            qualifiedNodeId: formatQualifiedNodeId(driverId, nodeId),
            db: ctx.db,
            router,
          });
          return { status: 200, body: result };
        }

        // ---- POST /self-service/activate ----
        if (method === 'POST' && path === '/self-service/activate') {
          const body = asBodyObject(req.body);
          const migrateExisting = body.migrateExisting !== false;
          const cleanupDelayMinutes = validateCleanupDelayMinutes(body.cleanupDelayMinutes, 60);
          const result = await activateSelfServiceNode({
            scope: selfScope,
            targetQualifiedNodeId: body.targetNodeId ?? body.targetQualifiedNodeId,
            migrateExisting,
            cleanupDelayMinutes,
            isSysadmin: Boolean(ctx.user?.istSysadmin),
            db: ctx.db,
            router,
            coreAdmin: ctx.coreAdmin,
          });
          return { status: 200, body: result };
        }

        // ---- GET /self-service/child-spaces (Space-Self-Service: direkte Unter-Spaces) ----
        if (method === 'GET' && path === '/self-service/child-spaces') {
          if (selfScope.scopeType !== 'space') {
            return {
              status: 403,
              body: {
                fehler: 'Unter-Space-Kontingente sind nur im Space-Kontext verfügbar.',
                code: 'SPACE_SCOPE_REQUIRED',
              },
            };
          }
          if (!ctx.coreAdmin?.storageQuota?.listChildSpaceStorages) {
            return { status: 200, body: { childSpaces: [], supported: false } };
          }
          const entries = await ctx.coreAdmin.storageQuota.listChildSpaceStorages(
            selfScope.targetId
          );
          const childSpaces: ChildSpaceStorageOverviewDTO[] = entries.map((entry) => ({
            spaceId: entry.spaceId,
            parentSpaceId: entry.parentSpaceId,
            rootSpaceId: entry.rootSpaceId,
            depth: entry.depth,
            slug: entry.slug,
            name: entry.name,
            kind: entry.kind,
            status: entry.status,
            storageMode: entry.storageMode,
            nodeId: entry.speicher.nodeId,
            quotaBytes: entry.speicher.quotaBytes,
            usedBytes: entry.speicher.usedBytes,
            softLimitPercent: entry.speicher.softLimitPercent,
            auslastungProzent: entry.speicher.auslastungProzent,
            softLimitErreicht: entry.speicher.softLimitErreicht,
            hardLimitErreicht: entry.speicher.hardLimitErreicht,
          }));
          return { status: 200, body: { childSpaces, supported: true } };
        }

        // ---- PUT /self-service/child-spaces/:childSpaceId/quota ----
        const selfChildQuotaMatch = path.match(/^\/self-service\/child-spaces\/([^/]+)\/quota$/);
        if (method === 'PUT' && selfChildQuotaMatch) {
          if (selfScope.scopeType !== 'space') {
            return {
              status: 403,
              body: {
                fehler: 'Unter-Space-Kontingente können nur im Space-Kontext geändert werden.',
                code: 'SPACE_SCOPE_REQUIRED',
              },
            };
          }
          assertSelfServiceWritable(selfScope);
          if (!ctx.coreAdmin?.storageQuota?.setSpaceQuota) {
            return {
              status: 501,
              body: {
                fehler:
                  'Core unterstützt `storageQuota.setSpaceQuota` nicht oder Capability fehlt.',
                code: 'CORE_FEATURE_UNAVAILABLE',
              },
            };
          }
          const childSpaceId = validateSpaceId(decodeURIComponent(selfChildQuotaMatch[1]));
          const childList = await ctx.coreAdmin.storageQuota.listChildSpaceStorages(
            selfScope.targetId
          );
          const belongsToParent = childList.some((c) => c.spaceId === childSpaceId);
          if (!belongsToParent) {
            return {
              status: 403,
              body: {
                fehler: 'Dieser Unter-Space gehört nicht direkt zum aktuellen Space.',
                code: 'CHILD_SPACE_MISMATCH',
              },
            };
          }

          const validated = validateSpaceQuotaParams(asBodyObject(req.body), { allowZero: true });
          const updated = await ctx.coreAdmin.storageQuota.setSpaceQuota(childSpaceId, {
            quotaBytes: validated.quotaBytes,
            softLimitPercent: validated.softLimitPercent,
          });
          if (!updated) {
            return {
              status: 404,
              body: { fehler: `Unter-Space '${childSpaceId}' wurde nicht gefunden.`, code: 'SPACE_NOT_FOUND' },
            };
          }
          return { status: 200, body: { speicher: updated } };
        }

        return {
          status: 404,
          body: {
            fehler: `Unbekannter Self-Service-Endpunkt: ${method} ${path}`,
            code: 'ROUTE_NOT_FOUND',
          },
        };
      }

      // ======================================================================
      // System-Admin-Routen (`system`-Scope, strikt Sysadmin)
      // ======================================================================
      const sysadminErr = requireSysadmin(ctx);
      if (sysadminErr) return sysadminErr;

      // ---- GET /status ----
      if (method === 'GET' && path === '/status') {
        const [{ drivers, nodes }, cleanupCounts, policy] = await Promise.all([
          buildDriversOverview(router),
          countCleanupQueue(ctx.db),
          getQuotaPolicy(ctx.db, ctx.coreAdmin),
        ]);

        const capabilities: CapabilityStatusDTO[] = RELEVANT_CAPABILITIES.map((cap) => ({
          capability: cap,
          approved: ctx.hasApprovedCapability(cap),
        }));

        const systemNodes = nodes.filter((n) => !n.ownerScope || n.ownerScope === 'system');
        const body: PluginStatusDTO = {
          pluginId: manifest.id,
          version: manifest.version,
          providerId: storageProvider.providerId,
          capabilities,
          registeredDriverCount: drivers.length,
          registeredNodeCount: systemNodes.length,
          activeNodeCount: systemNodes.filter((n) => n.status === 'ACTIVE').length,
          dueCleanupCount: cleanupCounts.dueCount,
          totalCleanupCount: cleanupCounts.totalCount,
          defaultQualifiedNodeId: policy.defaultQualifiedNodeId,
          defaultQuotaBytes: policy.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES,
          defaultSoftLimitPercent: policy.defaultSoftLimitPercent,
        };
        return { status: 200, body };
      }

      // ---- GET /drivers ----
      if (method === 'GET' && path === '/drivers') {
        const [{ drivers, nodes }, policy] = await Promise.all([
          buildDriversOverview(router),
          getQuotaPolicy(ctx.db, ctx.coreAdmin),
        ]);
        return {
          status: 200,
          body: {
            drivers,
            nodes,
            defaultQualifiedNodeId: policy.defaultQualifiedNodeId,
          },
        };
      }

      // ---- GET /drivers/:driverId/nodes/:nodeId/health ----
      const nodeHealthMatch = path.match(/^\/drivers\/([^/]+)\/nodes\/([^/]+)\/health$/);
      if (method === 'GET' && nodeHealthMatch) {
        const driverId = validateDriverId(decodeURIComponent(nodeHealthMatch[1]));
        const nodeId = validateNodeIdSegment(decodeURIComponent(nodeHealthMatch[2]));
        const qualifiedNodeId = formatQualifiedNodeId(driverId, nodeId);

        const driver = router.getDriver(driverId);
        if (!driver) {
          return {
            status: 404,
            body: {
              fehler: `Storage-Driver '${driverId}' ist nicht registriert.`,
              code: 'DRIVER_NOT_FOUND',
            },
          };
        }

        const check = await driver.healthCheck(nodeId);
        return {
          status: 200,
          body: {
            driverId,
            nodeId,
            qualifiedNodeId,
            ok: check.ok,
            nachricht: check.nachricht,
            latencyMs: check.latencyMs,
            checkedAt: new Date().toISOString(),
          },
        };
      }

      // ---- GET /quota-policy (Spaces) ----
      if (method === 'GET' && path === '/quota-policy') {
        const policy = await getQuotaPolicy(ctx.db, ctx.coreAdmin);
        return { status: 200, body: policy };
      }

      // ---- PUT /quota-policy (Spaces) ----
      if (method === 'PUT' && path === '/quota-policy') {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;

        const body = asBodyObject(req.body);
        const validated = validateQuotaPolicyParams(body);
        if (validated.hasDefaultQualifiedNodeId && validated.defaultQualifiedNodeId) {
          const allNodes = await router.listAllNodes();
          const matched = allNodes.find(
            (n) => n.qualifiedNodeId === validated.defaultQualifiedNodeId
          );
          if (matched && matched.ownerScope && matched.ownerScope !== 'system') {
            return {
              status: 400,
              body: {
                fehler: 'Ein BYO-Node darf nicht als globaler System-Standard-Node gesetzt werden.',
                code: 'INVALID_SYSTEM_NODE',
              },
            };
          }
        }
        const updated = await updateQuotaPolicy(ctx.db, validated, ctx.coreAdmin);
        return { status: 200, body: updated };
      }

      // ---- GET /user-quota-policy (Benutzer) ----
      if (method === 'GET' && path === '/user-quota-policy') {
        const policy = await getUserQuotaPolicy(ctx.db, ctx.coreAdmin);
        return { status: 200, body: policy };
      }

      // ---- PUT /user-quota-policy (Benutzer) ----
      if (method === 'PUT' && path === '/user-quota-policy') {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;

        const body = asBodyObject(req.body);
        const validated = validateUserQuotaPolicyParams(body);
        if (validated.hasDefaultQualifiedNodeId && validated.defaultQualifiedNodeId) {
          const allNodes = await router.listAllNodes();
          const matched = allNodes.find(
            (n) => n.qualifiedNodeId === validated.defaultQualifiedNodeId
          );
          if (matched && matched.ownerScope && matched.ownerScope !== 'system') {
            return {
              status: 400,
              body: {
                fehler: 'Ein BYO-Node darf nicht als globaler System-Standard-Node gesetzt werden.',
                code: 'INVALID_SYSTEM_NODE',
              },
            };
          }
        }
        const updated = await updateUserQuotaPolicy(ctx.db, validated, ctx.coreAdmin);
        return { status: 200, body: updated };
      }

      // ---- POST /quota-policy/apply-defaults ----
      if (method === 'POST' && path === '/quota-policy/apply-defaults') {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;
        if (!ctx.coreAdmin?.storageQuota) {
          return {
            status: 403,
            body: {
              fehler: 'Core-Admin-Scope `storageQuota` ist nicht verfügbar.',
              code: 'CAPABILITY_REQUIRED',
            },
          };
        }

        const body = asBodyObject(req.body);
        const rawSpaceIds = Array.isArray(body.spaceIds)
          ? body.spaceIds.map((id) => validateSpaceId(id))
          : undefined;
        const result = await applyDefaultQuotaToSpaces(ctx.db, rawSpaceIds, ctx.coreAdmin);
        return { status: 200, body: result };
      }

      // ---- GET /spaces ----
      if (method === 'GET' && path === '/spaces') {
        if (!ctx.coreAdmin?.org?.listSpaces) {
          return {
            status: 404,
            body: {
              fehler: 'Space-Liste ist über /api/v3/admin/system/spaces-storage abrufbar.',
              code: 'ORG_SCOPE_UNAVAILABLE',
            },
          };
        }
        const [spaces, explicitIds] = await Promise.all([
          ctx.coreAdmin.org.listSpaces({ includeArchived: true }),
          getExplicitUnlimitedSpaceIds(ctx.db),
        ]);
        const explicitSet = new Set(explicitIds);
        const overview: SpaceStorageOverviewDTO[] = spaces.map((space) => ({
          id: space.id,
          parentSpaceId: space.parentSpaceId,
          rootSpaceId: space.rootSpaceId,
          depth: space.depth,
          slug: space.slug,
          name: space.name,
          kind: space.kind,
          status: space.status,
          storageMode: space.storageMode,
          inheritedPoolSpaceId: space.speicher.geerbterPoolSpaceId ?? null,
          nodeId: space.speicher.nodeId,
          istByoNode: space.speicher.istByoNode,
          quotaBytes: space.speicher.quotaBytes,
          usedBytes: space.speicher.usedBytes,
          softLimitPercent: space.speicher.softLimitPercent,
          auslastungProzent: space.speicher.auslastungProzent,
          softLimitErreicht: space.speicher.softLimitErreicht,
          hardLimitErreicht: space.speicher.hardLimitErreicht,
          explicitUnlimited: space.speicher.quotaBytes === null && explicitSet.has(space.id),
        }));
        return { status: 200, body: { spaces: overview } };
      }

      // ---- GET /spaces/:spaceId/storage ----
      const spaceStorageMatch = path.match(/^\/spaces\/([^/]+)\/storage$/);
      if (method === 'GET' && spaceStorageMatch) {
        if (!ctx.coreAdmin?.storageQuota) {
          return {
            status: 403,
            body: {
              fehler: 'Core-Admin-Scope `storageQuota` ist nicht verfügbar.',
              code: 'CAPABILITY_REQUIRED',
            },
          };
        }
        const spaceId = validateSpaceId(decodeURIComponent(spaceStorageMatch[1]));
        const [speicher, explicitIds] = await Promise.all([
          ctx.coreAdmin.storageQuota.getSpaceStorage(spaceId),
          getExplicitUnlimitedSpaceIds(ctx.db),
        ]);
        if (!speicher) {
          return {
            status: 404,
            body: { fehler: `Space '${spaceId}' wurde nicht gefunden.`, code: 'SPACE_NOT_FOUND' },
          };
        }
        return {
          status: 200,
          body: {
            spaceId,
            speicher,
            explicitUnlimited: speicher.quotaBytes === null && explicitIds.includes(spaceId),
          },
        };
      }

      // ---- PUT /spaces/:spaceId/quota ----
      const spaceQuotaMatch = path.match(/^\/spaces\/([^/]+)\/quota$/);
      if (method === 'PUT' && spaceQuotaMatch) {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;
        if (!ctx.coreAdmin?.storageQuota) {
          return {
            status: 403,
            body: {
              fehler: 'Core-Admin-Scope `storageQuota` ist nicht verfügbar.',
              code: 'CAPABILITY_REQUIRED',
            },
          };
        }

        const spaceId = validateSpaceId(decodeURIComponent(spaceQuotaMatch[1]));
        const validated = validateSpaceQuotaParams(asBodyObject(req.body), { allowZero: true });
        const result = await setSpaceQuotaWithOverride(ctx.db, spaceId, validated, ctx.coreAdmin);
        return { status: 200, body: result };
      }

      // ---- POST /spaces/:spaceId/reconcile ----
      const spaceReconcileMatch = path.match(/^\/spaces\/([^/]+)\/reconcile$/);
      if (method === 'POST' && spaceReconcileMatch) {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;
        if (!ctx.coreAdmin?.storageQuota) {
          return {
            status: 403,
            body: {
              fehler: 'Core-Admin-Scope `storageQuota` ist nicht verfügbar.',
              code: 'CAPABILITY_REQUIRED',
            },
          };
        }

        const spaceId = validateSpaceId(decodeURIComponent(spaceReconcileMatch[1]));
        const body = asBodyObject(req.body);
        const nodeIdOverride =
          typeof body.nodeId === 'string' && body.nodeId.trim().length > 0
            ? validateQualifiedNodeId(body.nodeId)
            : undefined;

        const result = await reconcileSpaceStorageUsage({
          spaceId,
          nodeIdOverride,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ---- PUT /spaces/:spaceId/node ----
      const spaceNodeMatch = path.match(/^\/spaces\/([^/]+)\/node$/);
      if (method === 'PUT' && spaceNodeMatch) {
        const capErr = requireCapability(ctx, 'core:storage-nodes-manage');
        if (capErr) return capErr;
        if (!ctx.coreAdmin?.storageNodes) {
          return {
            status: 403,
            body: {
              fehler: 'Core-Admin-Scope `storageNodes` ist nicht verfügbar.',
              code: 'CAPABILITY_REQUIRED',
            },
          };
        }

        const spaceId = validateSpaceId(decodeURIComponent(spaceNodeMatch[1]));
        const ownerScope = formatOwnerScope('space', spaceId);
        const body = asBodyObject(req.body);
        const qualifiedNodeId = validateQualifiedNodeId(body.nodeId);

        const allNodes = await router.listAllNodes();
        const resolved = await router.resolveDriverAndNode(qualifiedNodeId);
        const descriptor = allNodes.find((n) => n.qualifiedNodeId === resolved.qualifiedNodeId);
        if (descriptor && descriptor.status !== 'ACTIVE') {
          return {
            status: 409,
            body: {
              fehler: `Node '${descriptor.qualifiedNodeId}' ist nicht aktiv (Status: ${descriptor.status}).`,
              code: 'TARGET_NODE_NOT_ACTIVE',
            },
          };
        }
        if (
          descriptor &&
          descriptor.ownerScope &&
          descriptor.ownerScope !== 'system' &&
          descriptor.ownerScope !== ownerScope
        ) {
          return {
            status: 403,
            body: {
              fehler: `Node '${descriptor.qualifiedNodeId}' gehört zum Scope '${descriptor.ownerScope}' und darf nicht '${ownerScope}' zugewiesen werden.`,
              code: 'STORAGE_NODE_SCOPE_MISMATCH',
            },
          };
        }

        const updated = await ctx.coreAdmin.storageNodes.assignSpaceNode(
          spaceId,
          resolved.qualifiedNodeId
        );
        if (!updated) {
          return {
            status: 404,
            body: { fehler: `Space '${spaceId}' wurde nicht gefunden.`, code: 'SPACE_NOT_FOUND' },
          };
        }
        return { status: 200, body: { speicher: updated, qualifiedNodeId: resolved.qualifiedNodeId } };
      }

      // ---- POST /spaces/:spaceId/migrate-node ----
      const spaceMigrateMatch = path.match(/^\/spaces\/([^/]+)\/migrate-node$/);
      if (method === 'POST' && spaceMigrateMatch) {
        const capNodesErr = requireCapability(ctx, 'core:storage-nodes-manage');
        if (capNodesErr) return capNodesErr;
        if (!ctx.coreAdmin?.storageNodes) {
          return {
            status: 403,
            body: {
              fehler: 'Core-Admin-Scope `storageNodes` ist nicht verfügbar.',
              code: 'CAPABILITY_REQUIRED',
            },
          };
        }

        const spaceId = validateSpaceId(decodeURIComponent(spaceMigrateMatch[1]));
        const body = asBodyObject(req.body);
        const targetNodeId = validateQualifiedNodeId(
          body.targetQualifiedNodeId ?? body.targetNodeId
        );
        const cleanupDelayMinutes = validateCleanupDelayMinutes(body.cleanupDelayMinutes, 60);

        const result = await migrateSpaceBetweenNodes({
          spaceId,
          targetQualifiedNodeId: targetNodeId,
          cleanupDelayMinutes,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ---- GET /spaces/:spaceId/locations ----
      const spaceLocationsMatch = path.match(/^\/spaces\/([^/]+)\/locations$/);
      if (method === 'GET' && spaceLocationsMatch) {
        const spaceId = validateSpaceId(decodeURIComponent(spaceLocationsMatch[1]));
        const ownerScope = formatOwnerScope('space', spaceId);
        const [allNodes, speicher] = await Promise.all([
          router.listAllNodes(),
          ctx.coreAdmin?.storageQuota?.getSpaceStorage(spaceId) ?? Promise.resolve(null),
        ]);
        const labelMap = new Map(allNodes.map((n) => [n.qualifiedNodeId, n.label]));
        const limitRaw = Number(req.query?.limit ?? 250);
        const [locations, pools] = await Promise.all([
          listObjectLocations(
            ctx.db,
            {
              ownerScope,
              qualifiedNodeId: queryStringParam(req.query, 'nodeId'),
              pluginId: queryStringParam(req.query, 'pluginId'),
              entityUri: queryStringParam(req.query, 'entityUri'),
              prefix: queryStringParam(req.query, 'prefix'),
              search: queryStringParam(req.query, 'search'),
              limit: Number.isFinite(limitRaw) ? limitRaw : 250,
            },
            labelMap
          ),
          buildScopePoolsSummary({
            ownerScope,
            activeNodeId: speicher?.nodeId ?? 'default',
            inheritedPoolSpaceId: speicher?.geerbterPoolSpaceId ?? null,
            allNodes,
            db: ctx.db,
            router,
          }),
        ]);
        return {
          status: 200,
          body: {
            ownerScope,
            locations,
            pools,
            totalObjects: locations.length,
            totalBytes: locations.reduce((acc, item) => acc + item.sizeBytes, 0),
          },
        };
      }

      // ---- POST /spaces/:spaceId/migrate-objects ----
      const spaceMigrateObjectsMatch = path.match(/^\/spaces\/([^/]+)\/migrate-objects$/);
      if (method === 'POST' && spaceMigrateObjectsMatch) {
        const capErr = requireCapability(ctx, 'core:storage-nodes-manage');
        if (capErr) return capErr;

        const spaceId = validateSpaceId(decodeURIComponent(spaceMigrateObjectsMatch[1]));
        const body = asBodyObject(req.body);
        const targetNodeId = validateQualifiedNodeId(
          body.targetQualifiedNodeId ?? body.targetNodeId
        );
        const cleanupDelayMinutes = validateCleanupDelayMinutes(body.cleanupDelayMinutes, 0);
        const objectKeys = Array.isArray(body.objectKeys)
          ? body.objectKeys.filter((k): k is string => typeof k === 'string')
          : undefined;

        const result = await migrateScopeObjects({
          scopeType: 'space',
          targetId: spaceId,
          objectKeys,
          prefix: typeof body.prefix === 'string' ? body.prefix : undefined,
          entityUri: typeof body.entityUri === 'string' ? body.entityUri : undefined,
          targetQualifiedNodeId: targetNodeId,
          cleanupDelayMinutes,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ======================================================================
      // Benutzer-Speicherpools (`/users`, `/users/:uuid/*`)
      // ======================================================================

      // ---- GET /users ----
      if (method === 'GET' && path === '/users') {
        if (!ctx.coreAdmin?.storageQuota?.listUserStorages) {
          return {
            status: 501,
            body: {
              fehler:
                'Benutzer-Speicherpools werden von dieser SidelineOS-Core-Version nicht unterstützt (`storageQuota.listUserStorages` fehlt).',
              code: 'CORE_FEATURE_UNAVAILABLE',
            },
          };
        }

        const [entries, explicitUserUuids] = await Promise.all([
          ctx.coreAdmin.storageQuota.listUserStorages(),
          getExplicitUnlimitedUserUuids(ctx.db),
        ]);
        const explicitSet = new Set(explicitUserUuids);
        const users: UserStorageOverviewDTO[] = entries.map((entry) => ({
          uuid: entry.uuid,
          benutzername: entry.benutzername,
          vollerName: entry.vollerName,
          nodeId: entry.speicher.nodeId,
          istByoNode: entry.speicher.istByoNode,
          quotaBytes: entry.speicher.quotaBytes,
          usedBytes: entry.speicher.usedBytes,
          softLimitPercent: entry.speicher.softLimitPercent,
          auslastungProzent: entry.speicher.auslastungProzent,
          softLimitErreicht: entry.speicher.softLimitErreicht,
          hardLimitErreicht: entry.speicher.hardLimitErreicht,
          explicitUnlimited: entry.speicher.quotaBytes === null && explicitSet.has(entry.uuid),
        }));
        return { status: 200, body: { users } };
      }

      // ---- GET /users/:userUuid/storage ----
      const userStorageMatch = path.match(/^\/users\/([^/]+)\/storage$/);
      if (method === 'GET' && userStorageMatch) {
        if (!ctx.coreAdmin?.storageQuota?.getUserStorage) {
          return {
            status: 501,
            body: {
              fehler: 'Core unterstützt `storageQuota.getUserStorage` nicht.',
              code: 'CORE_FEATURE_UNAVAILABLE',
            },
          };
        }

        const userUuid = validateUserUuid(decodeURIComponent(userStorageMatch[1]));
        const [speicher, explicitUuids] = await Promise.all([
          ctx.coreAdmin.storageQuota.getUserStorage(userUuid),
          getExplicitUnlimitedUserUuids(ctx.db),
        ]);
        if (!speicher) {
          return {
            status: 404,
            body: { fehler: `Benutzer '${userUuid}' wurde nicht gefunden.`, code: 'USER_NOT_FOUND' },
          };
        }
        return {
          status: 200,
          body: {
            userUuid,
            speicher,
            explicitUnlimited: speicher.quotaBytes === null && explicitUuids.includes(userUuid),
          },
        };
      }

      // ---- PUT /users/:userUuid/quota ----
      const userQuotaMatch = path.match(/^\/users\/([^/]+)\/quota$/);
      if (method === 'PUT' && userQuotaMatch) {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;
        if (!ctx.coreAdmin?.storageQuota) {
          return {
            status: 403,
            body: {
              fehler: 'Core-Admin-Scope `storageQuota` ist nicht verfügbar.',
              code: 'CAPABILITY_REQUIRED',
            },
          };
        }

        const userUuid = validateUserUuid(decodeURIComponent(userQuotaMatch[1]));
        const validated = validateUserQuotaParams(asBodyObject(req.body));
        const result = await setUserQuotaWithOverride(ctx.db, userUuid, validated, ctx.coreAdmin);
        return { status: 200, body: result };
      }

      // ---- POST /users/:userUuid/reconcile ----
      const userReconcileMatch = path.match(/^\/users\/([^/]+)\/reconcile$/);
      if (method === 'POST' && userReconcileMatch) {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;
        if (!ctx.coreAdmin?.storageQuota) {
          return {
            status: 403,
            body: {
              fehler: 'Core-Admin-Scope `storageQuota` ist nicht verfügbar.',
              code: 'CAPABILITY_REQUIRED',
            },
          };
        }

        const userUuid = validateUserUuid(decodeURIComponent(userReconcileMatch[1]));
        const body = asBodyObject(req.body);
        const nodeIdOverride =
          typeof body.nodeId === 'string' && body.nodeId.trim().length > 0
            ? validateQualifiedNodeId(body.nodeId)
            : undefined;

        const result = await reconcileUserStorageUsage({
          userUuid,
          nodeIdOverride,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ---- PUT /users/:userUuid/node ----
      const userNodeMatch = path.match(/^\/users\/([^/]+)\/node$/);
      if (method === 'PUT' && userNodeMatch) {
        const capErr = requireCapability(ctx, 'core:storage-nodes-manage');
        if (capErr) return capErr;
        if (!ctx.coreAdmin?.storageNodes?.assignUserNode) {
          return {
            status: 501,
            body: {
              fehler: 'Core unterstützt `storageNodes.assignUserNode` nicht.',
              code: 'CORE_FEATURE_UNAVAILABLE',
            },
          };
        }

        const userUuid = validateUserUuid(decodeURIComponent(userNodeMatch[1]));
        const ownerScope = formatOwnerScope('user', userUuid);
        const body = asBodyObject(req.body);
        const qualifiedNodeId = validateQualifiedNodeId(body.nodeId);

        const allNodes = await router.listAllNodes();
        const resolved = await router.resolveDriverAndNode(qualifiedNodeId);
        const descriptor = allNodes.find((n) => n.qualifiedNodeId === resolved.qualifiedNodeId);
        if (descriptor && descriptor.status !== 'ACTIVE') {
          return {
            status: 409,
            body: {
              fehler: `Node '${descriptor.qualifiedNodeId}' ist nicht aktiv (Status: ${descriptor.status}).`,
              code: 'TARGET_NODE_NOT_ACTIVE',
            },
          };
        }
        if (
          descriptor &&
          descriptor.ownerScope &&
          descriptor.ownerScope !== 'system' &&
          descriptor.ownerScope !== ownerScope
        ) {
          return {
            status: 403,
            body: {
              fehler: `Node '${descriptor.qualifiedNodeId}' gehört zum Scope '${descriptor.ownerScope}' und darf nicht '${ownerScope}' zugewiesen werden.`,
              code: 'STORAGE_NODE_SCOPE_MISMATCH',
            },
          };
        }

        const updated = await ctx.coreAdmin.storageNodes.assignUserNode(
          userUuid,
          resolved.qualifiedNodeId
        );
        if (!updated) {
          return {
            status: 404,
            body: { fehler: `Benutzer '${userUuid}' wurde nicht gefunden.`, code: 'USER_NOT_FOUND' },
          };
        }
        return { status: 200, body: { speicher: updated, qualifiedNodeId: resolved.qualifiedNodeId } };
      }

      // ---- POST /users/:userUuid/migrate-node ----
      const userMigrateMatch = path.match(/^\/users\/([^/]+)\/migrate-node$/);
      if (method === 'POST' && userMigrateMatch) {
        const capNodesErr = requireCapability(ctx, 'core:storage-nodes-manage');
        if (capNodesErr) return capNodesErr;
        if (!ctx.coreAdmin?.storageNodes) {
          return {
            status: 403,
            body: {
              fehler: 'Core-Admin-Scope `storageNodes` ist nicht verfügbar.',
              code: 'CAPABILITY_REQUIRED',
            },
          };
        }

        const userUuid = validateUserUuid(decodeURIComponent(userMigrateMatch[1]));
        const body = asBodyObject(req.body);
        const targetNodeId = validateQualifiedNodeId(
          body.targetQualifiedNodeId ?? body.targetNodeId
        );
        const cleanupDelayMinutes = validateCleanupDelayMinutes(body.cleanupDelayMinutes, 60);

        const result = await migrateUserBetweenNodes({
          userUuid,
          targetQualifiedNodeId: targetNodeId,
          cleanupDelayMinutes,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ---- GET /users/:userUuid/locations ----
      const userLocationsMatch = path.match(/^\/users\/([^/]+)\/locations$/);
      if (method === 'GET' && userLocationsMatch) {
        const userUuid = validateUserUuid(decodeURIComponent(userLocationsMatch[1]));
        const ownerScope = formatOwnerScope('user', userUuid);
        const [allNodes, speicher] = await Promise.all([
          router.listAllNodes(),
          ctx.coreAdmin?.storageQuota?.getUserStorage(userUuid) ?? Promise.resolve(null),
        ]);
        const labelMap = new Map(allNodes.map((n) => [n.qualifiedNodeId, n.label]));
        const limitRaw = Number(req.query?.limit ?? 250);
        const [locations, pools] = await Promise.all([
          listObjectLocations(
            ctx.db,
            {
              ownerScope,
              qualifiedNodeId: queryStringParam(req.query, 'nodeId'),
              pluginId: queryStringParam(req.query, 'pluginId'),
              entityUri: queryStringParam(req.query, 'entityUri'),
              prefix: queryStringParam(req.query, 'prefix'),
              search: queryStringParam(req.query, 'search'),
              limit: Number.isFinite(limitRaw) ? limitRaw : 250,
            },
            labelMap
          ),
          buildScopePoolsSummary({
            ownerScope,
            activeNodeId: speicher?.nodeId ?? 'default',
            allNodes,
            db: ctx.db,
            router,
          }),
        ]);
        return {
          status: 200,
          body: {
            ownerScope,
            locations,
            pools,
            totalObjects: locations.length,
            totalBytes: locations.reduce((acc, item) => acc + item.sizeBytes, 0),
          },
        };
      }

      // ---- POST /users/:userUuid/migrate-objects ----
      const userMigrateObjectsMatch = path.match(/^\/users\/([^/]+)\/migrate-objects$/);
      if (method === 'POST' && userMigrateObjectsMatch) {
        const capErr = requireCapability(ctx, 'core:storage-nodes-manage');
        if (capErr) return capErr;

        const userUuid = validateUserUuid(decodeURIComponent(userMigrateObjectsMatch[1]));
        const body = asBodyObject(req.body);
        const targetNodeId = validateQualifiedNodeId(
          body.targetQualifiedNodeId ?? body.targetNodeId
        );
        const cleanupDelayMinutes = validateCleanupDelayMinutes(body.cleanupDelayMinutes, 0);
        const objectKeys = Array.isArray(body.objectKeys)
          ? body.objectKeys.filter((k): k is string => typeof k === 'string')
          : undefined;

        const result = await migrateScopeObjects({
          scopeType: 'user',
          targetId: userUuid,
          objectKeys,
          prefix: typeof body.prefix === 'string' ? body.prefix : undefined,
          entityUri: typeof body.entityUri === 'string' ? body.entityUri : undefined,
          targetQualifiedNodeId: targetNodeId,
          cleanupDelayMinutes,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ---- POST /copy-objects (Ebene 2: verifizierte Cross-Scope-Kopie) ----
      if (method === 'POST' && path === '/copy-objects') {
        const capErr = requireCapability(ctx, 'core:storage-nodes-manage');
        if (capErr) return capErr;

        const body = asBodyObject(req.body);
        const src = parseOwnerScope(body.sourceOwnerScope);
        const dst = parseOwnerScope(body.targetOwnerScope);
        const rawItems = Array.isArray(body.items) ? body.items : [];
        const items = rawItems
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => ({
            sourceKey: String(item.sourceKey ?? ''),
            targetKey: String(item.targetKey ?? ''),
            pluginId: typeof item.pluginId === 'string' ? item.pluginId : undefined,
            entityUri: typeof item.entityUri === 'string' ? item.entityUri : undefined,
          }));
        const targetNodeId =
          typeof body.targetNodeId === 'string' && body.targetNodeId.trim().length > 0
            ? validateQualifiedNodeId(body.targetNodeId)
            : undefined;

        const result = await copyObjectsAcrossScopes({
          sourceScopeType: src.scopeType,
          sourceTargetId: src.targetId,
          targetScopeType: dst.scopeType,
          targetTargetId: dst.targetId,
          items,
          targetNodeId,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ---- GET /cleanup-queue ----
      if (method === 'GET' && path === '/cleanup-queue') {
        const limitRaw = Number(req.query?.limit ?? 100);
        const [entries, counts] = await Promise.all([
          listCleanupQueue(ctx.db, Number.isFinite(limitRaw) ? limitRaw : 100),
          countCleanupQueue(ctx.db),
        ]);
        return {
          status: 200,
          body: {
            entries,
            dueCount: counts.dueCount,
            totalCount: counts.totalCount,
          },
        };
      }

      // ---- POST /cleanup-queue/process ----
      if (method === 'POST' && path === '/cleanup-queue/process') {
        const capErr = requireCapability(ctx, 'storage:provider');
        if (capErr) return capErr;

        const body = asBodyObject(req.body);
        const limit = typeof body.limit === 'number' ? body.limit : 100;
        const includeScheduled = body.includeScheduled === true;

        const result = await processCleanupQueue(ctx.db, router, { limit, includeScheduled });
        return { status: 200, body: result };
      }

      // ---- DELETE /cleanup-queue/:id ----
      const cleanupDeleteMatch = path.match(/^\/cleanup-queue\/(\d+)$/);
      if (method === 'DELETE' && cleanupDeleteMatch) {
        const id = Number(cleanupDeleteMatch[1]);
        const removed = await removeCleanupQueueEntry(ctx.db, id);
        if (!removed) {
          return {
            status: 404,
            body: { fehler: `Cleanup-Eintrag #${id} nicht gefunden.`, code: 'CLEANUP_NOT_FOUND' },
          };
        }
        return { status: 200, body: { deleted: true, id } };
      }

      // ---- GET /jobs ----
      if (method === 'GET' && path === '/jobs') {
        const limitRaw = Number(req.query?.limit ?? 25);
        const jobs = await listRecentJobRuns(ctx.db, Number.isFinite(limitRaw) ? limitRaw : 25);
        return { status: 200, body: { jobs } };
      }

      return {
        status: 404,
        body: {
          fehler: `Unbekannter Storage-Endpunkt: ${method} ${path}`,
          code: 'ROUTE_NOT_FOUND',
        },
      };
    } catch (err) {
      return toErrorResponse(err);
    }
  }

  return definiereBackendPlugin({
    manifest,
    migrations: STORAGE_MIGRATIONS,
    storageProvider,
    handleRequest,
  });
}

const backendPlugin = createStorageBackendPlugin();

export { StorageDriverRouter, manifest };
export default backendPlugin;
