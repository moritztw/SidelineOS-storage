import type {
  PluginCoreStorageDriversScope,
  PluginDbScope,
  RegisteredStorageDriverInfo,
  StorageDriverAdapter,
  StorageDriverNodeDescriptor,
  StorageMultipartPartRef,
  StorageProviderAdapter,
} from '@sidelineos/plugin-sdk';
import {
  formatQualifiedNodeId,
  parseQualifiedNodeId,
  StorageRouterError,
} from './driverContract';

export interface ResolvedDriverTarget {
  driver: StorageDriverAdapter;
  driverId: string;
  nodeId: string;
  qualifiedNodeId: string;
}

export interface StorageDriverRouterOptions {
  db?: PluginDbScope | null;
  storageDrivers?: PluginCoreStorageDriversScope | null;
}

interface QuotaPolicyDefaultNodeRow {
  default_qualified_node_id: string | null;
}

/**
 * Zentrale Adressierungs- und `StorageProviderAdapter`-Bridge von `SidelineOS-storage`.
 * Löst qualifizierte (`<driverId>:<nodeId>`) sowie Legacy-Node-IDs (`default`, `garage-eu-1`)
 * auf die registrierten `StorageDriverAdapter` aus `ctx.coreAdmin.storageDrivers` auf.
 */
export class StorageDriverRouter {
  private boundDb: PluginDbScope | null;
  private boundDrivers: PluginCoreStorageDriversScope | null;

  constructor(options: StorageDriverRouterOptions = {}) {
    this.boundDb = options.db ?? null;
    this.boundDrivers = options.storageDrivers ?? null;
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

    // 2) Alias `default` oder leer: konfigurierter Standard-Node -> isDefault-Node -> erster aktiver Node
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

    // 3) Legacy unqualifizierte `nodeId` (z. B. `garage-eu-1`): eindeutigen Treffer in `listAllNodes()` suchen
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
   * für `SidelineOS-core`.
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

      presignUpload: async ({ nodeId, key, contentType, expiresInSeconds }) => {
        const target = await this.resolveDriverAndNode(nodeId);
        if (!target.driver.capabilities.directPresignedUrls || !target.driver.presignUpload) {
          throw new StorageRouterError(
            `Driver '${target.driverId}' unterstützt keine direkten signierten Upload-URLs (directPresignedUrls = false). Proxy-Transfer erforderlich.`,
            'DIRECT_PRESIGN_UNSUPPORTED',
            501,
            { driverId: target.driverId, nodeId: target.nodeId }
          );
        }
        return target.driver.presignUpload({
          nodeId: target.nodeId,
          key,
          contentType,
          expiresInSeconds,
        });
      },

      presignDownload: async ({ nodeId, key, expiresInSeconds }) => {
        const target = await this.resolveDriverAndNode(nodeId);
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

      initiateMultipartUpload: async ({ nodeId, key, contentType }) => {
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
        return target.driver.initiateMultipartUpload({
          nodeId: target.nodeId,
          key,
          contentType,
        });
      },

      presignMultipartPart: async ({ nodeId, key, uploadId, partNumber, expiresInSeconds }) => {
        const target = await this.resolveDriverAndNode(nodeId);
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
        const target = await this.resolveDriverAndNode(nodeId);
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
        return target.driver.completeMultipartUpload({
          nodeId: target.nodeId,
          key,
          uploadId,
          parts,
        });
      },

      abortMultipartUpload: async ({ nodeId, key, uploadId }) => {
        const target = await this.resolveDriverAndNode(nodeId);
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
        return target.driver.abortMultipartUpload({
          nodeId: target.nodeId,
          key,
          uploadId,
        });
      },

      deleteObject: async ({ nodeId, key }) => {
        const target = await this.resolveDriverAndNode(nodeId);
        try {
          await target.driver.deleteObject({ nodeId: target.nodeId, key });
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
