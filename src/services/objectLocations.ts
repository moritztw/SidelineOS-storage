import type { PluginDbScope, StorageDriverNodeDescriptor } from '@sidelineos/plugin-sdk';
import type {
  ObjectLocationDTO,
  StorageOwnerScope,
  StorageOwnerScopeType,
  StoragePoolKind,
} from '../types/storage';
import { formatOwnerScope } from './validation';

interface ObjectLocationRow {
  object_key: string;
  owner_scope: StorageOwnerScope;
  qualified_node_id: string;
  driver_id: string;
  node_id: string;
  pool_kind: StoragePoolKind;
  plugin_id: string | null;
  entity_uri: string | null;
  size_bytes: string | number;
  etag: string | null;
  updated_at: string | Date;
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

/**
 * Extrahiert Scope (`space:<id>` / `user:<uuid>`) und optional die Plugin-ID
 * aus kanonischen Objekt-Keys (`spaces/<id>/plugins/<pluginId>/...` oder `users/<uuid>/plugins/<pluginId>/...`).
 */
export function deriveScopeAndPluginFromKey(objectKey: string): {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  ownerScope: StorageOwnerScope;
  pluginId: string | null;
} | null {
  const clean = objectKey.trim().replace(/^\/+/, '');
  const parts = clean.split('/');
  if (parts.length < 2) return null;

  let scopeType: StorageOwnerScopeType | null = null;
  let targetId = '';
  let remainderStart = 2;

  if (parts[0] === 'spaces' && parts[1]) {
    scopeType = 'space';
    targetId = parts[1];
  } else if (parts[0] === 'users' && parts[1]) {
    scopeType = 'user';
    targetId = parts[1];
  }

  if (!scopeType || !targetId) return null;

  let pluginId: string | null = null;
  if (parts[remainderStart] === 'plugins' && parts[remainderStart + 1]) {
    pluginId = parts[remainderStart + 1];
  } else if (parts[remainderStart] && parts[remainderStart] !== '') {
    // Viele Plugins nutzen ein eigenes storagePrefix (z. B. `video/...` oder `playbook/...`)
    const candidate = parts[remainderStart].trim().toLowerCase();
    if (/^[a-z0-9][a-z0-9-]{1,47}$/.test(candidate)) {
      pluginId = candidate;
    }
  }

  return {
    scopeType,
    targetId,
    ownerScope: formatOwnerScope(scopeType, targetId),
    pluginId,
  };
}

export function inferPoolKindForNode(
  descriptor: Pick<StorageDriverNodeDescriptor, 'ownerScope'> | null | undefined,
  ownerScope: StorageOwnerScope,
  options?: { inheritedFromParent?: boolean }
): StoragePoolKind {
  if (descriptor?.ownerScope && descriptor.ownerScope !== 'system') {
    return descriptor.ownerScope === ownerScope ? 'byo' : 'inherited';
  }
  if (options?.inheritedFromParent) {
    return 'inherited';
  }
  return 'system';
}

export async function upsertObjectLocation(
  db: PluginDbScope,
  entry: {
    objectKey: string;
    ownerScope: StorageOwnerScope;
    qualifiedNodeId: string;
    driverId: string;
    nodeId: string;
    poolKind: StoragePoolKind;
    pluginId?: string | null;
    entityUri?: string | null;
    sizeBytes?: number;
    etag?: string | null;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const safeSize = Math.max(0, Math.trunc(entry.sizeBytes ?? 0));
  const derived = deriveScopeAndPluginFromKey(entry.objectKey);
  const pluginId = entry.pluginId !== undefined ? entry.pluginId : (derived?.pluginId ?? null);

  await db.query(
    `INSERT INTO storage_object_locations (
       object_key,
       owner_scope,
       qualified_node_id,
       driver_id,
       node_id,
       pool_kind,
       plugin_id,
       entity_uri,
       size_bytes,
       etag,
       updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (object_key) DO UPDATE SET
       owner_scope = EXCLUDED.owner_scope,
       qualified_node_id = EXCLUDED.qualified_node_id,
       driver_id = EXCLUDED.driver_id,
       node_id = EXCLUDED.node_id,
       pool_kind = EXCLUDED.pool_kind,
       plugin_id = COALESCE(EXCLUDED.plugin_id, storage_object_locations.plugin_id),
       entity_uri = COALESCE(EXCLUDED.entity_uri, storage_object_locations.entity_uri),
       size_bytes = CASE WHEN EXCLUDED.size_bytes > 0 THEN EXCLUDED.size_bytes ELSE storage_object_locations.size_bytes END,
       etag = COALESCE(EXCLUDED.etag, storage_object_locations.etag),
       updated_at = EXCLUDED.updated_at`,
    [
      entry.objectKey,
      entry.ownerScope,
      entry.qualifiedNodeId,
      entry.driverId,
      entry.nodeId,
      entry.poolKind,
      pluginId,
      entry.entityUri ?? null,
      safeSize,
      entry.etag ?? null,
      nowIso,
    ]
  );
}

export async function getObjectLocation(
  db: PluginDbScope,
  objectKey: string,
  nodeLabelMap?: ReadonlyMap<string, string>
): Promise<ObjectLocationDTO | null> {
  const res = await db.query<ObjectLocationRow>(
    `SELECT object_key, owner_scope, qualified_node_id, driver_id, node_id,
            pool_kind, plugin_id, entity_uri, size_bytes, etag, updated_at
     FROM storage_object_locations
     WHERE object_key = $1`,
    [objectKey]
  );
  const row = res.rows[0];
  if (!row) return null;

  return {
    objectKey: row.object_key,
    ownerScope: row.owner_scope,
    qualifiedNodeId: row.qualified_node_id,
    driverId: row.driver_id,
    nodeId: row.node_id,
    poolKind: row.pool_kind,
    nodeLabel: nodeLabelMap?.get(row.qualified_node_id) ?? null,
    pluginId: row.plugin_id ?? null,
    entityUri: row.entity_uri ?? null,
    sizeBytes: toSafeNumber(row.size_bytes),
    etag: row.etag ?? null,
    updatedAt: toIsoString(row.updated_at),
  };
}

export async function deleteObjectLocation(db: PluginDbScope, objectKey: string): Promise<void> {
  await db.query('DELETE FROM storage_object_locations WHERE object_key = $1', [objectKey]);
}

export async function listObjectLocations(
  db: PluginDbScope,
  params: {
    ownerScope: StorageOwnerScope;
    qualifiedNodeId?: string;
    pluginId?: string;
    entityUri?: string;
    prefix?: string;
    objectKeys?: string[];
    search?: string;
    limit?: number;
  },
  nodeLabelMap?: ReadonlyMap<string, string>
): Promise<ObjectLocationDTO[]> {
  const limit = Math.max(1, Math.min(1000, Math.floor(params.limit ?? 250)));

  const res = await db.query<ObjectLocationRow>(
    `SELECT object_key, owner_scope, qualified_node_id, driver_id, node_id,
            pool_kind, plugin_id, entity_uri, size_bytes, etag, updated_at
     FROM storage_object_locations
     WHERE owner_scope = $1
     ORDER BY updated_at DESC, object_key ASC`,
    [params.ownerScope]
  );

  const keySet =
    params.objectKeys && params.objectKeys.length > 0 ? new Set(params.objectKeys) : null;
  const searchLower = params.search?.trim().toLowerCase() || '';

  const filtered = res.rows.filter((row) => {
    if (keySet && !keySet.has(row.object_key)) return false;
    if (params.qualifiedNodeId && row.qualified_node_id !== params.qualifiedNodeId) return false;
    if (params.pluginId && row.plugin_id !== params.pluginId) return false;
    if (params.entityUri && row.entity_uri !== params.entityUri) return false;
    if (params.prefix && !row.object_key.startsWith(params.prefix)) return false;
    if (searchLower) {
      const hay = `${row.object_key} ${row.plugin_id ?? ''} ${row.entity_uri ?? ''} ${row.qualified_node_id}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  return filtered.slice(0, limit).map((row) => ({
    objectKey: row.object_key,
    ownerScope: row.owner_scope,
    qualifiedNodeId: row.qualified_node_id,
    driverId: row.driver_id,
    nodeId: row.node_id,
    poolKind: row.pool_kind,
    nodeLabel: nodeLabelMap?.get(row.qualified_node_id) ?? null,
    pluginId: row.plugin_id ?? null,
    entityUri: row.entity_uri ?? null,
    sizeBytes: toSafeNumber(row.size_bytes),
    etag: row.etag ?? null,
    updatedAt: toIsoString(row.updated_at),
  }));
}

export async function summarizeLocationsByNode(
  db: PluginDbScope,
  ownerScope: StorageOwnerScope
): Promise<Map<string, { objectsCount: number; trackedBytes: number }>> {
  const res = await db.query<{
    qualified_node_id: string;
    size_bytes: string | number;
  }>(
    `SELECT qualified_node_id, size_bytes
     FROM storage_object_locations
     WHERE owner_scope = $1`,
    [ownerScope]
  );

  const summary = new Map<string, { objectsCount: number; trackedBytes: number }>();
  for (const row of res.rows) {
    const current = summary.get(row.qualified_node_id) ?? { objectsCount: 0, trackedBytes: 0 };
    current.objectsCount += 1;
    current.trackedBytes += toSafeNumber(row.size_bytes);
    summary.set(row.qualified_node_id, current);
  }
  return summary;
}
