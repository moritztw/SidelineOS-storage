import type {
  PluginCoreAdminScope,
  PluginCoreStorageDriversScope,
  PluginDbScope,
  RegisteredStorageDriverInfo,
  StorageDriverAdapter,
  StorageDriverNodeDescriptor,
  StorageMultipartPartRef,
  StorageProviderAdapter,
} from '@sidelineos/plugin-sdk';
import type { StorageOwnerScope } from '../types/storage';
import {
  formatQualifiedNodeId,
  parseQualifiedNodeId,
  StorageRouterError,
} from './driverContract';
import {
  deleteObjectLocation,
  deriveScopeAndPluginFromKey,
  getObjectLocation,
  inferPoolKindForNode,
  listObjectLocations,
  upsertObjectLocation,
} from './objectLocations';
import { parseOwnerScope } from './validation';

export interface ResolvedDriverTarget {
  driver: StorageDriverAdapter;
  driverId: string;
  nodeId: string;
  qualifiedNodeId: string;
}

export interface StorageDriverRouterOptions {
  db?: PluginDbScope | null;
  storageDrivers?: PluginCoreStorageDriversScope | null;
  onMigrateObjects?: (params: {
    ownerScope: StorageOwnerScope;
    objectKeys?: string[];
    prefix?: string;
    entityUri?: string;
    targetNodeId: string;
    cleanupDelayMinutes?: number;
    coreAdmin?: PluginCoreAdminScope;
  }) => Promise<{
    ownerScope: StorageOwnerScope;
    targetQualifiedNodeId: string;
    objectsMigrated: number;
    objectsSkipped: number;
    bytesMigrated: number;
    systemQuotaDeltaBytes: number;
    cleanupScheduledCount: number;
  }>;
  onCopyObjectsAcrossScopes?: (params: {
    sourceOwnerScope: StorageOwnerScope;
    targetOwnerScope: StorageOwnerScope;
    items: Array<{
      sourceKey: string;
      targetKey: string;
      pluginId?: string | null;
      entityUri?: string | null;
    }>;
    targetNodeId?: string;
    coreAdmin?: PluginCoreAdminScope;
  }) => Promise<{
    sourceOwnerScope: StorageOwnerScope;
    targetOwnerScope: StorageOwnerScope;
    targetQualifiedNodeId: string;
    objectsCopied: number;
    bytesCopied: number;
    targetSystemQuotaDeltaBytes: number;
  }>;
}

interface QuotaPolicyDefaultNodeRow {
  default_qualified_node_id: string | null;
}

/**
 * Zentrale Adressierungs-, Standort-Routing- und `StorageProviderAdapter`-Bridge von `SidelineOS-storage`.
 *
 * - Löst qualifizierte (`<driverId>:<nodeId>`) sowie Standard-Node-IDs (`default`) auf registrierte
 *   `StorageDriverAdapter` auf.
 * - Verfolgt physische Objekt-Standorte zentral in `storage_object_locations` und routet Downloads
 *   und Löschungen transparent auf den tatsächlichen Node (auch wenn einzelne Objekte per Tiering
 *   auf einen anderen Pool verschoben wurden).
 */
export class StorageDriverRouter {
  private boundDb: PluginDbScope | null;
  private boundDrivers: PluginCoreStorageDriversScope | null;
  private migrateHandler: StorageDriverRouterOptions['onMigrateObjects'];
  private copyHandler: StorageDriverRouterOptions['onCopyObjectsAcrossScopes'];

  constructor(options: StorageDriverRouterOptions = {}) {
    this.boundDb = options.db ?? null;
    this.boundDrivers = options.storageDrivers ?? null;
    this.migrateHandler = options.onMigrateObjects;
    this.copyHandler = options.onCopyObjectsAcrossScopes;
  }

  setMigrationHooks(hooks: {
    onMigrateObjects?: StorageDriverRouterOptions['onMigrateObjects'];
    onCopyObjectsAcrossScopes?: StorageDriverRouterOptions['onCopyObjectsAcrossScopes'];
  }): void {
    if (hooks.onMigrateObjects) this.migrateHandler = hooks.onMigrateObjects;
    if (hooks.onCopyObjectsAcrossScopes) this.copyHandler = hooks.onCopyObjectsAcrossScopes;
  }

  bindContext(context: {
    db?: PluginDbScope | null;
    storageDrivers?: PluginCoreStorageDriversScope | null;
  }): void {
    if (context.db !== undefined) {
      this.boundDb = context.db;
    }
    if (context.storageDrivers !== undefined) {
      this.boundDrivers = context.storageDrivers;
    }
  }

  getDb(): PluginDbScope | null {
    return this.boundDb;
  }

  getDriversScope(): PluginCoreStorageDriversScope | null {
    return this.boundDrivers;
  }

  listDrivers(): RegisteredStorageDriverInfo[] {
    return this.boundDrivers ? this.boundDrivers.listDrivers() : [];
  }

  getDriver(driverId: string): StorageDriverAdapter | null {
    return this.boundDrivers ? this.boundDrivers.getDriver(driverId) : null;
  }

  async listAllNodes(): Promise<StorageDriverNodeDescriptor[]> {
    if (!this.boundDrivers) return [];
    return this.boundDrivers.listAllNodes();
  }

  private async readConfiguredDefaultQualifiedNodeId(): Promise<string | null> {
    if (!this.boundDb) return null;
    try {
      const res = await this.boundDb.query<QuotaPolicyDefaultNodeRow>(
        'SELECT default_qualified_node_id FROM storage_quota_policies WHERE id = 1'
      );
      const val = res.rows[0]?.default_qualified_node_id;
      return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
    } catch {
      return null;
    }
  }

  async resolveDriverAndNode(
    rawNodeId: string | null | undefined,
    depth = 0
  ): Promise<ResolvedDriverTarget> {
    if (!this.boundDrivers) {
      throw new StorageRouterError(
        'Es ist kein Storage-Driver-Scope verfügbar. Bitte prüfe die Capability-Freigabe `storage:provider`.',
        'NO_DRIVERS_REGISTERED',
        503
      );
    }

    const registered = this.boundDrivers.listDrivers();
    if (registered.length === 0) {
      throw new StorageRouterError(
        'Es ist noch kein Storage-Driver-Plugin installiert oder freigegeben (z. B. SidelineOS-storage-s3).',
        'NO_DRIVERS_REGISTERED',
        503
      );
    }

    const parsed = parseQualifiedNodeId(rawNodeId);

    // 1) Qualifizierte Node-ID: `<driverId>:<nodeId>`
    if (parsed.driverId) {
      const driver = this.boundDrivers.getDriver(parsed.driverId);
      if (!driver) {
        throw new StorageRouterError(
          `Storage-Driver '${parsed.driverId}' ist nicht registriert oder nicht freigegeben.`,
          'DRIVER_NOT_FOUND',
          404,
          { driverId: parsed.driverId, nodeId: parsed.nodeId }
        );
      }
      return {
        driver,
        driverId: parsed.driverId,
        nodeId: parsed.nodeId,
        qualifiedNodeId: formatQualifiedNodeId(parsed.driverId, parsed.nodeId),
      };
    }

    // 2) Alias `default` oder leer: konfigurierter Standard-Node -> isDefault-Node -> erster aktiver System-Node
    if (parsed.isDefaultAlias) {
      if (depth === 0) {
        const configuredDefault = await this.readConfiguredDefaultQualifiedNodeId();
        if (configuredDefault && configuredDefault.toLowerCase() !== 'default') {
          try {
            return await this.resolveDriverAndNode(configuredDefault, depth + 1);
          } catch {
            // Fallback auf aktive Driver-Nodes, falls der konfigurierte Node entfernt wurde
          }
        }
      }

      const allNodes = await this.boundDrivers.listAllNodes();
      const systemNodes = allNodes.filter((n) => !n.ownerScope || n.ownerScope === 'system');
      const chosen =
        systemNodes.find((n) => n.isDefault && n.status === 'ACTIVE') ??
        systemNodes.find((n) => n.isDefault) ??
        systemNodes.find((n) => n.status === 'ACTIVE') ??
        systemNodes[0];

      if (!chosen) {
        throw new StorageRouterError(
          'Kein Standard-Storage-Node über die registrierten Driver verfügbar.',
          'NODE_NOT_FOUND',
          404
        );
      }

      const driver = this.boundDrivers.getDriver(chosen.driverId);
      if (!driver) {
        throw new StorageRouterError(
          `Storage-Driver '${chosen.driverId}' ist nicht verfügbar.`,
          'DRIVER_NOT_FOUND',
          404,
          { driverId: chosen.driverId, nodeId: chosen.nodeId }
        );
      }

      return {
        driver,
        driverId: chosen.driverId,
        nodeId: chosen.nodeId,
        qualifiedNodeId: chosen.qualifiedNodeId || formatQualifiedNodeId(chosen.driverId, chosen.nodeId),
      };
    }

    // 3) Unqualifizierte `nodeId` (z. B. `garage-eu-1`): eindeutigen Treffer in `listAllNodes()` suchen
    const allNodes = await this.boundDrivers.listAllNodes();
    const matches = allNodes.filter((n) => n.nodeId === parsed.nodeId);

    if (matches.length === 0) {
      throw new StorageRouterError(
        `Storage-Node '${parsed.nodeId}' wurde bei keinem registrierten Driver gefunden.`,
        'NODE_NOT_FOUND',
        404,
        { nodeId: parsed.nodeId }
      );
    }

    if (matches.length > 1) {
      const candidates = matches.map((m) => m.qualifiedNodeId).join(', ');
      throw new StorageRouterError(
        `Unqualifizierte Node-ID '${parsed.nodeId}' ist mehrdeutig (${candidates}). Bitte qualifiziertes Format '<driverId>:<nodeId>' verwenden.`,
        'AMBIGUOUS_NODE_ID',
        409,
        { nodeId: parsed.nodeId }
      );
    }

    const match = matches[0];
    const driver = this.boundDrivers.getDriver(match.driverId);
    if (!driver) {
      throw new StorageRouterError(
        `Storage-Driver '${match.driverId}' ist nicht verfügbar.`,
        'DRIVER_NOT_FOUND',
        404,
        { driverId: match.driverId, nodeId: match.nodeId }
      );
    }

    return {
      driver,
      driverId: match.driverId,
      nodeId: match.nodeId,
      qualifiedNodeId: match.qualifiedNodeId || formatQualifiedNodeId(match.driverId, match.nodeId),
    };
  }

  /**
   * Löst den physischen Ziel-Node für Lese-/Löschzugriffe transparent über
   * `storage_object_locations` auf, bevor auf den Standard-Node des Scopes zurückgefallen wird.
   */
  private async resolveTargetForExistingObject(
    fallbackNodeId: string,
    key: string
  ): Promise<ResolvedDriverTarget> {
    if (this.boundDb) {
      try {
        const tracked = await getObjectLocation(this.boundDb, key);
        if (tracked?.qualifiedNodeId) {
          return await this.resolveDriverAndNode(tracked.qualifiedNodeId);
        }
      } catch {
        // Fallback auf übergebene Node-ID, falls Standort-Tabelle noch nicht migriert/verfügbar
      }
    }
    return this.resolveDriverAndNode(fallbackNodeId);
  }

  private async trackUploadedObjectBestEffort(params: {
    target: ResolvedDriverTarget;
    key: string;
    sizeBytes?: number;
    etag?: string | null;
    entityUri?: string | null;
  }): Promise<void> {
    if (!this.boundDb) return;
    const derived = deriveScopeAndPluginFromKey(params.key);
    if (!derived) return;

    try {
      const allNodes = await this.listAllNodes();
      const descriptor = allNodes.find(
        (n) =>
          n.qualifiedNodeId === params.target.qualifiedNodeId ||
          (n.driverId === params.target.driverId && n.nodeId === params.target.nodeId)
      );
      const poolKind = inferPoolKindForNode(descriptor, derived.ownerScope);

      await upsertObjectLocation(this.boundDb, {
        objectKey: params.key,
        ownerScope: derived.ownerScope,
        qualifiedNodeId: params.target.qualifiedNodeId,
        driverId: params.target.driverId,
        nodeId: params.target.nodeId,
        poolKind,
        pluginId: derived.pluginId,
        entityUri: params.entityUri ?? null,
        sizeBytes: params.sizeBytes ?? 0,
        etag: params.etag ?? null,
      });
    } catch {
      // Standort-Tracking darf den Upload-Pfad niemals blockieren
    }
  }

  private async enqueueFailedDeletion(params: {
    driverId: string;
    nodeId: string;
    objectKey: string;
    errorMessage: string;
  }): Promise<void> {
    if (!this.boundDb) return;
    const nextRetryAt = new Date(Date.now() + 60 * 1000).toISOString();
    await this.boundDb.query(
      `INSERT INTO cleanup_queue (driver_id, node_id, object_key, attempts, last_error, next_retry_at)
       VALUES ($1, $2, $3, 1, $4, $5)`,
      [params.driverId, params.nodeId, params.objectKey, params.errorMessage, nextRetryAt]
    );
  }

  /**
   * Erzeugt den verbindlichen `StorageProviderAdapter` (`providerId: 'storage'`)
   * für `SidelineOS-core` (SDK v3.0).
   */
  createProviderAdapter(): StorageProviderAdapter {
    return {
      providerId: 'storage',
      label: 'SidelineOS Storage',

      attachStorageDrivers: (
        storageDrivers: PluginCoreStorageDriversScope,
        db?: PluginDbScope
      ) => {
        this.bindContext({
          storageDrivers,
          ...(db ? { db } : {}),
        });
      },

      presignUpload: async ({ nodeId, key, contentType, expiresInSeconds, sizeBytes, entityUri }) => {
        const target = await this.resolveDriverAndNode(nodeId);
        if (!target.driver.capabilities.directPresignedUrls || !target.driver.presignUpload) {
          throw new StorageRouterError(
            `Driver '${target.driverId}' unterstützt keine direkten signierten Upload-URLs (directPresignedUrls = false). Proxy-Transfer erforderlich.`,
            'DIRECT_PRESIGN_UNSUPPORTED',
            501,
            { driverId: target.driverId, nodeId: target.nodeId }
          );
        }
        const signed = await target.driver.presignUpload({
          nodeId: target.nodeId,
          key,
          contentType,
          expiresInSeconds,
        });
        await this.trackUploadedObjectBestEffort({
          target,
          key,
          sizeBytes,
          entityUri,
        });
        return signed;
      },

      presignDownload: async ({ nodeId, key, expiresInSeconds }) => {
        const target = await this.resolveTargetForExistingObject(nodeId, key);
        if (!target.driver.capabilities.directPresignedUrls || !target.driver.presignDownload) {
          throw new StorageRouterError(
            `Driver '${target.driverId}' unterstützt keine direkten signierten Download-URLs (directPresignedUrls = false). Proxy-Transfer erforderlich.`,
            'DIRECT_PRESIGN_UNSUPPORTED',
            501,
            { driverId: target.driverId, nodeId: target.nodeId }
          );
        }
        return target.driver.presignDownload({
          nodeId: target.nodeId,
          key,
          expiresInSeconds,
        });
      },

      initiateMultipartUpload: async ({ nodeId, key, contentType, sizeBytes, entityUri }) => {
        const target = await this.resolveDriverAndNode(nodeId);
        if (
          !target.driver.capabilities.multipartUpload ||
          !target.driver.initiateMultipartUpload
        ) {
          throw new StorageRouterError(
            `Driver '${target.driverId}' unterstützt keine Multipart-Uploads (multipartUpload = false).`,
            'MULTIPART_UNSUPPORTED',
            501,
            { driverId: target.driverId, nodeId: target.nodeId }
          );
        }
        const initiated = await target.driver.initiateMultipartUpload({
          nodeId: target.nodeId,
          key,
          contentType,
        });
        await this.trackUploadedObjectBestEffort({
          target,
          key,
          sizeBytes,
          entityUri,
        });
        return initiated;
      },

      presignMultipartPart: async ({ nodeId, key, uploadId, partNumber, expiresInSeconds }) => {
        const target = await this.resolveTargetForExistingObject(nodeId, key);
        if (
          !target.driver.capabilities.multipartUpload ||
          !target.driver.presignMultipartPart
        ) {
          throw new StorageRouterError(
            `Driver '${target.driverId}' unterstützt keine signierten Multipart-Parts.`,
            'MULTIPART_UNSUPPORTED',
            501,
            { driverId: target.driverId, nodeId: target.nodeId }
          );
        }
        return target.driver.presignMultipartPart({
          nodeId: target.nodeId,
          key,
          uploadId,
          partNumber,
          expiresInSeconds,
        });
      },

      completeMultipartUpload: async ({
        nodeId,
        key,
        uploadId,
        parts,
      }: {
        nodeId: string;
        key: string;
        uploadId: string;
        parts: StorageMultipartPartRef[];
      }) => {
        const target = await this.resolveTargetForExistingObject(nodeId, key);
        if (
          !target.driver.capabilities.multipartUpload ||
          !target.driver.completeMultipartUpload
        ) {
          throw new StorageRouterError(
            `Driver '${target.driverId}' unterstützt keinen Abschluss von Multipart-Uploads.`,
            'MULTIPART_UNSUPPORTED',
            501,
            { driverId: target.driverId, nodeId: target.nodeId }
          );
        }
        const completed = await target.driver.completeMultipartUpload({
          nodeId: target.nodeId,
          key,
          uploadId,
          parts,
        });
        await this.trackUploadedObjectBestEffort({
          target,
          key,
          etag: completed.etag ?? null,
        });
        return completed;
      },

      abortMultipartUpload: async ({ nodeId, key, uploadId }) => {
        const target = await this.resolveTargetForExistingObject(nodeId, key);
        if (
          !target.driver.capabilities.multipartUpload ||
          !target.driver.abortMultipartUpload
        ) {
          throw new StorageRouterError(
            `Driver '${target.driverId}' unterstützt keinen Abbruch von Multipart-Uploads.`,
            'MULTIPART_UNSUPPORTED',
            501,
            { driverId: target.driverId, nodeId: target.nodeId }
          );
        }
        await target.driver.abortMultipartUpload({
          nodeId: target.nodeId,
          key,
          uploadId,
        });
        if (this.boundDb) {
          await deleteObjectLocation(this.boundDb, key).catch(() => {});
        }
      },

      deleteObject: async ({ nodeId, key }) => {
        const target = await this.resolveTargetForExistingObject(nodeId, key);
        try {
          await target.driver.deleteObject({ nodeId: target.nodeId, key });
          if (this.boundDb) {
            await deleteObjectLocation(this.boundDb, key).catch(() => {});
          }
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Unbekannter Fehler beim Löschen des Objekts.';
          if (this.boundDb) {
            await this.enqueueFailedDeletion({
              driverId: target.driverId,
              nodeId: target.nodeId,
              objectKey: key,
              errorMessage: message,
            });
            return;
          }
          throw new StorageRouterError(message, 'DRIVER_OPERATION_FAILED', 502, {
            driverId: target.driverId,
            nodeId: target.nodeId,
          });
        }
      },

      resolveObjectLocations: async ({ ownerScope, objectKeys, prefix, entityUri }) => {
        if (!this.boundDb) return [];
        const parsed = parseOwnerScope(ownerScope);
        const allNodes = await this.listAllNodes();
        const labelMap = new Map(allNodes.map((n) => [n.qualifiedNodeId, n.label]));
        return listObjectLocations(
          this.boundDb,
          {
            ownerScope: parsed.ownerScope,
            objectKeys,
            prefix,
            entityUri,
            limit: 1000,
          },
          labelMap
        );
      },

      migrateObjects: async (params) => {
        if (!this.migrateHandler) {
          throw new StorageRouterError(
            'Migrations-Handler für Einzelobjekte ist nicht initialisiert.',
            'MIGRATION_HANDLER_UNAVAILABLE',
            501
          );
        }
        return this.migrateHandler(params);
      },

      copyObjectsAcrossScopes: async (params) => {
        if (!this.copyHandler) {
          throw new StorageRouterError(
            'Cross-Scope-Kopie-Handler ist nicht initialisiert.',
            'COPY_HANDLER_UNAVAILABLE',
            501
          );
        }
        return this.copyHandler(params);
      },

      healthCheck: async (nodeId?: string) => {
        if (nodeId && nodeId.trim().length > 0) {
          try {
            const target = await this.resolveDriverAndNode(nodeId);
            const res = await target.driver.healthCheck(target.nodeId);
            return {
              ok: res.ok,
              nachricht: `[${target.qualifiedNodeId}] ${res.nachricht}`,
              latencyMs: res.latencyMs,
            };
          } catch (err) {
            return {
              ok: false,
              nachricht:
                err instanceof Error ? err.message : 'Health-Check fehlgeschlagen.',
            };
          }
        }

        const drivers = this.listDrivers();
        if (drivers.length === 0) {
          return {
            ok: false,
            nachricht: 'Kein Storage-Driver registriert.',
          };
        }

        const results = await Promise.all(
          drivers.map(async (info) => {
            const driver = this.getDriver(info.driverId);
            if (!driver) {
              return { driverId: info.driverId, ok: false, nachricht: 'Driver nicht verfügbar' };
            }
            try {
              const check = await driver.healthCheck();
              return { driverId: info.driverId, ok: check.ok, nachricht: check.nachricht };
            } catch (err) {
              return {
                driverId: info.driverId,
                ok: false,
                nachricht: err instanceof Error ? err.message : 'Fehler bei Health-Check',
              };
            }
          })
        );

        const failed = results.filter((r) => !r.ok);
        if (failed.length === 0) {
          return {
            ok: true,
            nachricht: `Alle ${results.length} Storage-Driver erreichbar (${results.map((r) => r.driverId).join(', ')}).`,
          };
        }
        return {
          ok: false,
          nachricht: `${failed.length} von ${results.length} Drivern fehlerhaft: ${failed.map((f) => `${f.driverId}: ${f.nachricht}`).join('; ')}`,
        };
      },
    };
  }
}
