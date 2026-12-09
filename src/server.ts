import type {
  PluginBackendAnfrage,
  PluginBackendAntwort,
  PluginBackendKontext,
  PrivilegiertePluginPermission,
  SidelineBackendPlugin,
  StorageDriverNodeDescriptor,
} from '@sidelineos/plugin-sdk';
import sql001 from '../migrations/001_storage_schema.sql';
import sql002 from '../migrations/002_scope_quotas.sql';
import { manifest } from './manifest';
import { formatQualifiedNodeId, StorageRouterError } from './services/driverContract';
import { StorageDriverRouter, type StorageDriverRouterOptions } from './services/driverRouter';
import {
  applyDefaultQuotaToClubs,
  countCleanupQueue,
  getExplicitUnlimitedClubIds,
  getExplicitUnlimitedUserUuids,
  getQuotaPolicy,
  getUserQuotaPolicy,
  listCleanupQueue,
  listRecentJobRuns,
  migrateClubBetweenNodes,
  migrateUserBetweenNodes,
  processCleanupQueue,
  reconcileClubStorageUsage,
  reconcileUserStorageUsage,
  removeCleanupQueueEntry,
  setClubQuotaWithOverride,
  setUserQuotaWithOverride,
  updateQuotaPolicy,
  updateUserQuotaPolicy,
} from './services/storageOperations';
import {
  DEFAULT_QUOTA_BYTES,
  StorageValidationError,
  validateCleanupDelayMinutes,
  validateClubId,
  validateClubQuotaParams,
  validateDriverId,
  validateNodeIdSegment,
  validateQualifiedNodeId,
  validateQuotaPolicyParams,
  validateUserQuotaParams,
  validateUserQuotaPolicyParams,
  validateUserUuid,
} from './services/validation';
import type {
  ClubStorageOverviewDTO,
  DriverNodeHealthDTO,
  DriverOverviewDTO,
  DriversOverviewResponseDTO,
  PluginStatusDTO,
  UserStorageOverviewDTO,
} from './types/storage';

const TRACKED_CAPABILITIES: readonly PrivilegiertePluginPermission[] = [
  'storage:provider',
  'core:storage-quota-manage',
  'core:storage-nodes-manage',
];

function normalizePath(rawPath: string): string {
  const trimmed = (rawPath || '/').trim().replace(/\/+$/, '');
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function parseOptionalInt(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

function asBodyObject(body: unknown): Record<string, unknown> {
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

function errorResponse(err: unknown): PluginBackendAntwort {
  if (err instanceof StorageValidationError) {
    return {
      status: err.statusCode,
      body: { fehler: err.message, code: err.code },
    };
  }
  if (err instanceof StorageRouterError) {
    return {
      status: err.statusCode,
      body: {
        fehler: err.message,
        code: err.code,
        driverId: err.driverId,
        nodeId: err.nodeId,
      },
    };
  }
  const message =
    err instanceof Error ? err.message : 'Unerwarteter Fehler im SidelineOS-Storage-Plugin.';
  return {
    status: 500,
    body: { fehler: message, code: 'STORAGE_PLUGIN_ERROR' },
  };
}

function requireCapability(
  ctx: PluginBackendKontext,
  capability: PrivilegiertePluginPermission
): PluginBackendAntwort | null {
  if (!ctx.hasApprovedCapability(capability)) {
    return {
      status: 403,
      body: {
        fehler: `Privilegierte Capability '${capability}' ist für dieses Plugin noch nicht im Notfall-Admin freigegeben.`,
        code: 'CAPABILITY_REQUIRED',
        capability,
      },
    };
  }
  return null;
}

/**
 * Factory für das `storage` Backend-Plugin (erleichtert isolierte Tests und
 * direkte Bindung an Driver-Scopes).
 */
export function createStorageBackendPlugin(
  options: StorageDriverRouterOptions = {}
): SidelineBackendPlugin & { router: StorageDriverRouter } {
  const router = new StorageDriverRouter(options);
  const storageProvider = router.createProviderAdapter();

  const handleRequest = async (
    req: PluginBackendAnfrage,
    ctx: PluginBackendKontext
  ): Promise<PluginBackendAntwort> => {
    // 1) Strikte System-Scope- & Sysadmin-Prüfung auf allen Endpunkten
    if (req.scope !== 'system' || !ctx.user?.istSysadmin) {
      return {
        status: 403,
        body: {
          fehler: 'Zugriff verweigert: Nur Sysadmins im System-Scope dürfen Storage-Verwaltungsrouten aufrufen.',
          code: 'SYSADMIN_REQUIRED',
        },
      };
    }

    // Kontext für StorageProviderAdapter-Delegation aktuell halten
    router.bindContext({
      db: ctx.db,
      storageDrivers: ctx.coreAdmin?.storageDrivers ?? router.getDriversScope(),
    });

    const method = (req.method || 'GET').toUpperCase();
    const path = normalizePath(req.path);

    try {
      // ---- GET /status ----
      if (method === 'GET' && path === '/status') {
        const [drivers, allNodes, cleanupCounts, policy] = await Promise.all([
          Promise.resolve(router.listDrivers()),
          router.listAllNodes(),
          countCleanupQueue(ctx.db),
          getQuotaPolicy(ctx.db, ctx.coreAdmin),
        ]);

        const status: PluginStatusDTO = {
          pluginId: manifest.id,
          version: manifest.version,
          providerId: storageProvider.providerId,
          capabilities: TRACKED_CAPABILITIES.map((capability) => ({
            capability,
            approved: ctx.hasApprovedCapability(capability),
          })),
          registeredDriverCount: drivers.length,
          registeredNodeCount: allNodes.length,
          activeNodeCount: allNodes.filter((n) => n.status === 'ACTIVE').length,
          dueCleanupCount: cleanupCounts.dueCount,
          totalCleanupCount: cleanupCounts.totalCount,
          defaultQualifiedNodeId: policy.defaultQualifiedNodeId,
          defaultQuotaBytes: policy.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES,
          defaultSoftLimitPercent: policy.defaultSoftLimitPercent,
        };

        return { status: 200, body: status };
      }

      // ---- GET /drivers ----
      if (method === 'GET' && path === '/drivers') {
        const registeredDrivers = router.listDrivers();
        const policy = await getQuotaPolicy(ctx.db, ctx.coreAdmin);

        const driversOverview: DriverOverviewDTO[] = await Promise.all(
          registeredDrivers.map(async (info) => {
            const adapter = router.getDriver(info.driverId);
            if (!adapter) {
              return {
                ...info,
                nodes: [],
                error: 'Driver-Instanz derzeit nicht gebunden.',
              };
            }
            try {
              const nodes = await adapter.listNodes();
              return {
                ...info,
                nodes,
              };
            } catch (err) {
              return {
                ...info,
                nodes: [],
                error: err instanceof Error ? err.message : 'Fehler beim Abrufen der Nodes.',
              };
            }
          })
        );

        const aggregatedNodes: StorageDriverNodeDescriptor[] = driversOverview.flatMap(
          (d) => d.nodes
        );

        const payload: DriversOverviewResponseDTO = {
          drivers: driversOverview,
          nodes: aggregatedNodes,
          defaultQualifiedNodeId: policy.defaultQualifiedNodeId,
        };

        return { status: 200, body: payload };
      }

      // ---- POST /drivers/:driverId/nodes/:nodeId/health ----
      const driverHealthMatch = path.match(/^\/drivers\/([^/]+)\/nodes\/([^/]+)\/health$/);
      if (method === 'POST' && driverHealthMatch) {
        const driverId = validateDriverId(decodeURIComponent(driverHealthMatch[1]));
        const nodeId = validateNodeIdSegment(decodeURIComponent(driverHealthMatch[2]));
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

        const startedAt = Date.now();
        try {
          const check = await driver.healthCheck(nodeId);
          const result: DriverNodeHealthDTO = {
            driverId,
            nodeId,
            qualifiedNodeId: formatQualifiedNodeId(driverId, nodeId),
            ok: check.ok,
            nachricht: check.nachricht,
            latencyMs: check.latencyMs ?? Math.max(1, Date.now() - startedAt),
            checkedAt: new Date().toISOString(),
          };
          return { status: 200, body: result };
        } catch (err) {
          const result: DriverNodeHealthDTO = {
            driverId,
            nodeId,
            qualifiedNodeId: formatQualifiedNodeId(driverId, nodeId),
            ok: false,
            nachricht: err instanceof Error ? err.message : 'Health-Check fehlgeschlagen.',
            latencyMs: Math.max(1, Date.now() - startedAt),
            checkedAt: new Date().toISOString(),
          };
          return { status: 200, body: result };
        }
      }

      // ---- GET /quota-policy (Vereine) ----
      if (method === 'GET' && path === '/quota-policy') {
        const policy = await getQuotaPolicy(ctx.db, ctx.coreAdmin);
        return { status: 200, body: policy };
      }

      // ---- PUT /quota-policy (Vereine) ----
      if (method === 'PUT' && path === '/quota-policy') {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;

        const body = asBodyObject(req.body);
        const validated = validateQuotaPolicyParams(body);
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
        const rawClubIds = Array.isArray(body.clubIds)
          ? body.clubIds.map((id) => validateClubId(id))
          : undefined;
        const result = await applyDefaultQuotaToClubs(ctx.db, rawClubIds, ctx.coreAdmin);
        return { status: 200, body: result };
      }

      // ---- GET /clubs ----
      if (method === 'GET' && path === '/clubs') {
        if (!ctx.coreAdmin?.org?.listClubs) {
          return {
            status: 404,
            body: {
              fehler: 'Vereinsliste ist über /api/v2/admin/system/clubs-storage abrufbar.',
              code: 'ORG_SCOPE_UNAVAILABLE',
            },
          };
        }
        const [clubs, explicitIds] = await Promise.all([
          ctx.coreAdmin.org.listClubs(),
          getExplicitUnlimitedClubIds(ctx.db),
        ]);
        const explicitSet = new Set(explicitIds);
        const overview: ClubStorageOverviewDTO[] = clubs.map((club) => ({
          id: club.id,
          slug: club.slug,
          name: club.name,
          nodeId: club.speicher.nodeId,
          quotaBytes: club.speicher.quotaBytes,
          usedBytes: club.speicher.usedBytes,
          softLimitPercent: club.speicher.softLimitPercent,
          auslastungProzent: club.speicher.auslastungProzent,
          softLimitErreicht: club.speicher.softLimitErreicht,
          hardLimitErreicht: club.speicher.hardLimitErreicht,
          explicitUnlimited: club.speicher.quotaBytes === null && explicitSet.has(club.id),
        }));
        return { status: 200, body: { clubs: overview } };
      }

      // ---- PUT /clubs/:clubId/quota ----
      const clubQuotaMatch = path.match(/^\/clubs\/([^/]+)\/quota$/);
      if (method === 'PUT' && clubQuotaMatch) {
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

        const clubId = validateClubId(decodeURIComponent(clubQuotaMatch[1]));
        const validated = validateClubQuotaParams(asBodyObject(req.body));
        const result = await setClubQuotaWithOverride(ctx.db, clubId, validated, ctx.coreAdmin);
        return { status: 200, body: result };
      }

      // ---- POST /clubs/:clubId/reconcile ----
      const clubReconcileMatch = path.match(/^\/clubs\/([^/]+)\/reconcile$/);
      if (method === 'POST' && clubReconcileMatch) {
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

        const clubId = validateClubId(decodeURIComponent(clubReconcileMatch[1]));
        const body = asBodyObject(req.body);
        const nodeIdOverride =
          typeof body.nodeId === 'string' && body.nodeId.trim().length > 0
            ? validateQualifiedNodeId(body.nodeId)
            : undefined;

        const result = await reconcileClubStorageUsage({
          clubId,
          nodeIdOverride,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ---- PUT /clubs/:clubId/node ----
      const clubNodeMatch = path.match(/^\/clubs\/([^/]+)\/node$/);
      if (method === 'PUT' && clubNodeMatch) {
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

        const clubId = validateClubId(decodeURIComponent(clubNodeMatch[1]));
        const body = asBodyObject(req.body);
        const rawTarget = body.qualifiedNodeId ?? body.nodeId;
        const qualifiedNodeId = validateQualifiedNodeId(rawTarget);

        const resolved = await router.resolveDriverAndNode(qualifiedNodeId);
        const speicher = await ctx.coreAdmin.storageNodes.assignClubNode(
          clubId,
          resolved.qualifiedNodeId
        );
        if (!speicher) {
          return {
            status: 404,
            body: { fehler: `Verein '${clubId}' wurde nicht gefunden.`, code: 'CLUB_NOT_FOUND' },
          };
        }
        return {
          status: 200,
          body: {
            clubId,
            qualifiedNodeId: resolved.qualifiedNodeId,
            speicher,
          },
        };
      }

      // ---- POST /clubs/:clubId/migrate ----
      const clubMigrateMatch = path.match(/^\/clubs\/([^/]+)\/migrate$/);
      if (method === 'POST' && clubMigrateMatch) {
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

        const clubId = validateClubId(decodeURIComponent(clubMigrateMatch[1]));
        const body = asBodyObject(req.body);
        const targetQualifiedNodeId = validateQualifiedNodeId(
          body.targetQualifiedNodeId ?? body.targetNodeId
        );
        const cleanupDelayMinutes = validateCleanupDelayMinutes(body.cleanupDelayMinutes, 60);

        const result = await migrateClubBetweenNodes({
          clubId,
          targetQualifiedNodeId,
          cleanupDelayMinutes,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ---- GET /users (Persoenliche Benutzer-Speicherpools) ----
      if (method === 'GET' && path === '/users') {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;
        if (!ctx.coreAdmin?.storageQuota?.listUserStorages) {
          return {
            status: 501,
            body: {
              fehler:
                'Die laufende SidelineOS-Core-Version unterstützt `storageQuota.listUserStorages` noch nicht.',
              code: 'CORE_FEATURE_UNAVAILABLE',
            },
          };
        }

        const [rawUsers, explicitUuids, defaultUserPolicy] = await Promise.all([
          ctx.coreAdmin.storageQuota.listUserStorages(),
          getExplicitUnlimitedUserUuids(ctx.db),
          getUserQuotaPolicy(ctx.db, ctx.coreAdmin),
        ]);
        const explicitSet = new Set(explicitUuids);
        const users: UserStorageOverviewDTO[] = rawUsers.map((entry) => ({
          uuid: entry.uuid,
          benutzername: entry.benutzername,
          vollerName: entry.vollerName,
          nodeId: entry.speicher.nodeId,
          quotaBytes: entry.speicher.quotaBytes,
          usedBytes: entry.speicher.usedBytes,
          softLimitPercent: entry.speicher.softLimitPercent,
          auslastungProzent: entry.speicher.auslastungProzent,
          softLimitErreicht: entry.speicher.softLimitErreicht,
          hardLimitErreicht: entry.speicher.hardLimitErreicht,
          explicitUnlimited: entry.speicher.quotaBytes === null && explicitSet.has(entry.uuid),
        }));

        return {
          status: 200,
          body: {
            users,
            defaultUserQuota: defaultUserPolicy,
          },
        };
      }

      // ---- GET /users/:userUuid/storage ----
      const userStorageMatch = path.match(/^\/users\/([^/]+)\/storage$/);
      if (method === 'GET' && userStorageMatch) {
        const capErr = requireCapability(ctx, 'core:storage-quota-manage');
        if (capErr) return capErr;
        if (!ctx.coreAdmin?.storageQuota?.getUserStorage) {
          return {
            status: 501,
            body: {
              fehler:
                'Die laufende SidelineOS-Core-Version unterstützt `storageQuota.getUserStorage` noch nicht.',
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
              fehler:
                'Die laufende SidelineOS-Core-Version unterstützt `storageNodes.assignUserNode` noch nicht.',
              code: 'CORE_FEATURE_UNAVAILABLE',
            },
          };
        }

        const userUuid = validateUserUuid(decodeURIComponent(userNodeMatch[1]));
        const body = asBodyObject(req.body);
        const rawTarget = body.qualifiedNodeId ?? body.nodeId;
        const qualifiedNodeId = validateQualifiedNodeId(rawTarget);

        const resolved = await router.resolveDriverAndNode(qualifiedNodeId);
        const speicher = await ctx.coreAdmin.storageNodes.assignUserNode(
          userUuid,
          resolved.qualifiedNodeId
        );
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
            qualifiedNodeId: resolved.qualifiedNodeId,
            speicher,
          },
        };
      }

      // ---- POST /users/:userUuid/migrate ----
      const userMigrateMatch = path.match(/^\/users\/([^/]+)\/migrate$/);
      if (method === 'POST' && userMigrateMatch) {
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

        const userUuid = validateUserUuid(decodeURIComponent(userMigrateMatch[1]));
        const body = asBodyObject(req.body);
        const targetQualifiedNodeId = validateQualifiedNodeId(
          body.targetQualifiedNodeId ?? body.targetNodeId
        );
        const cleanupDelayMinutes = validateCleanupDelayMinutes(body.cleanupDelayMinutes, 60);

        const result = await migrateUserBetweenNodes({
          userUuid,
          targetQualifiedNodeId,
          cleanupDelayMinutes,
          db: ctx.db,
          router,
          coreAdmin: ctx.coreAdmin,
        });
        return { status: 200, body: result };
      }

      // ---- GET /cleanup-queue ----
      if (method === 'GET' && path === '/cleanup-queue') {
        const limit = parseOptionalInt(req.query?.limit, 100);
        const [entries, counts] = await Promise.all([
          listCleanupQueue(ctx.db, limit),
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
        const body = asBodyObject(req.body);
        const limit = parseOptionalInt(body.limit, 100);
        const includeScheduled = body.includeScheduled === true;
        const result = await processCleanupQueue(ctx.db, router, { limit, includeScheduled });
        return { status: 200, body: result };
      }

      // ---- DELETE /cleanup-queue/:id ----
      const cleanupDeleteMatch = path.match(/^\/cleanup-queue\/([^/]+)$/);
      if (method === 'DELETE' && cleanupDeleteMatch) {
        const id = Number(decodeURIComponent(cleanupDeleteMatch[1]));
        if (!Number.isInteger(id) || id <= 0) {
          return {
            status: 400,
            body: { fehler: 'Ungültige Cleanup-Queue-ID.', code: 'INVALID_CLEANUP_ID' },
          };
        }
        const removed = await removeCleanupQueueEntry(ctx.db, id);
        if (!removed) {
          return {
            status: 404,
            body: { fehler: 'Cleanup-Eintrag wurde nicht gefunden.', code: 'NOT_FOUND' },
          };
        }
        return { status: 200, body: { removed: true, id } };
      }

      // ---- GET /jobs ----
      if (method === 'GET' && path === '/jobs') {
        const limit = parseOptionalInt(req.query?.limit, 25);
        const jobs = await listRecentJobRuns(ctx.db, limit);
        return { status: 200, body: { jobs } };
      }

      return {
        status: 404,
        body: { fehler: `Unbekannter Endpunkt: ${method} ${path}`, code: 'NOT_FOUND' },
      };
    } catch (err) {
      return errorResponse(err);
    }
  };

  return {
    manifest,
    migrations: [
      {
        name: '001_storage_schema.sql',
        sql: sql001,
      },
      {
        name: '002_scope_quotas.sql',
        sql: sql002,
      },
    ],
    storageProvider,
    handleRequest,
    router,
  };
}

export const backendPlugin: SidelineBackendPlugin = createStorageBackendPlugin();
export default backendPlugin;
