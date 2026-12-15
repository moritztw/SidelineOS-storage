import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Externes `@sidelineos/plugin-sdk` wird zur Laufzeit vom Host bereitgestellt; fuer isolierte Node-Tests aufloesen.
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, nextResolve) {
      if (specifier === '@sidelineos/plugin-sdk') {
        return {
          shortCircuit: true,
          url: 'data:text/javascript,' + encodeURIComponent('export const definiereBackendPlugin = (p) => p; export const definiereFrontendPlugin = (p) => p;'),
        };
      }
      return nextResolve(specifier, context);
    }
  `)}`
);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const UUID_ALICE = '550e8400-e29b-41d4-a716-446655440000';
const UUID_BOB = '660e8400-e29b-41d4-a716-446655440111';
const SPACE_CLUB = 'space-club-1';
const SPACE_TEAM = 'space-team-u19';
const SPACE_SUB = 'space-u19-offense';
const SPACE_CLUB_2 = 'space-club-2';

/**
 * In-Memory-Mock fuer `ctx.db` (`PluginDbScope`) fuer alle Tabellen aus Migration 001–003:
 * `storage_quota_policies`, `scope_quota_overrides`, `storage_object_locations`,
 * `cleanup_queue`, `storage_job_runs`.
 */
function createTestDb() {
  const policies = new Map([
    [
      'space',
      {
        id: 1,
        scope_type: 'space',
        default_quota_bytes: 5 * 1024 * 1024 * 1024,
        default_soft_limit_percent: 90,
        default_qualified_node_id: null,
        updated_at: '2026-06-01T10:00:00.000Z',
      },
    ],
    [
      'user',
      {
        id: 2,
        scope_type: 'user',
        default_quota_bytes: 0,
        default_soft_limit_percent: 90,
        default_qualified_node_id: null,
        updated_at: '2026-06-01T10:00:00.000Z',
      },
    ],
  ]);

  const overrides = new Map();
  const locations = new Map();
  const cleanupQueue = [];
  const jobRuns = [];
  let nextCleanupId = 1;
  let nextJobId = 1;

  return {
    _state: { policies, overrides, locations, cleanupQueue, jobRuns },
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();

      // ---- storage_quota_policies ----
      if (/^SELECT default_qualified_node_id FROM storage_quota_policies/i.test(s)) {
        const p = policies.get('space');
        return { rows: p ? [{ default_qualified_node_id: p.default_qualified_node_id }] : [], rowCount: p ? 1 : 0 };
      }
      if (/^SELECT .* FROM storage_quota_policies WHERE scope_type = \$1/i.test(s)) {
        const row = policies.get(String(params[0]));
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (/^INSERT INTO storage_quota_policies/i.test(s)) {
        const [id, scopeType, bytes, soft, nodeId, updatedAt] = params;
        policies.set(String(scopeType), {
          id: Number(id),
          scope_type: String(scopeType),
          default_quota_bytes: bytes === null || bytes === undefined ? null : Number(bytes),
          default_soft_limit_percent: Number(soft),
          default_qualified_node_id: nodeId ? String(nodeId) : null,
          updated_at: String(updatedAt),
        });
        return { rows: [], rowCount: 1 };
      }

      // ---- scope_quota_overrides ----
      if (/^SELECT owner_scope, explicit_unlimited FROM scope_quota_overrides/i.test(s)) {
        const likePattern = params[0] ? String(params[0]) : null;
        const prefix = likePattern ? likePattern.replace(/%$/, '') : null;
        const rows = Array.from(overrides.values())
          .filter((r) => r.explicit_unlimited === true && (!prefix || r.owner_scope.startsWith(prefix)))
          .sort((a, b) => a.owner_scope.localeCompare(b.owner_scope));
        return { rows, rowCount: rows.length };
      }
      if (/^INSERT INTO scope_quota_overrides/i.test(s)) {
        const [ownerScope, explicitUnlimited, updatedAt] = params;
        overrides.set(String(ownerScope), {
          owner_scope: String(ownerScope),
          explicit_unlimited: Boolean(explicitUnlimited),
          updated_at: String(updatedAt),
        });
        return { rows: [], rowCount: 1 };
      }

      // ---- storage_object_locations ----
      if (/^INSERT INTO storage_object_locations/i.test(s)) {
        const [
          objectKey,
          ownerScope,
          qualifiedNodeId,
          driverId,
          nodeId,
          poolKind,
          pluginId,
          entityUri,
          sizeBytes,
          etag,
          updatedAt,
        ] = params;
        const key = String(objectKey);
        const existing = locations.get(key);
        const incomingSize = Number(sizeBytes ?? 0);
        locations.set(key, {
          object_key: key,
          owner_scope: String(ownerScope),
          qualified_node_id: String(qualifiedNodeId),
          driver_id: String(driverId),
          node_id: String(nodeId),
          pool_kind: String(poolKind),
          plugin_id: pluginId ?? existing?.plugin_id ?? null,
          entity_uri: entityUri ?? existing?.entity_uri ?? null,
          size_bytes: incomingSize > 0 ? incomingSize : (existing?.size_bytes ?? 0),
          etag: etag ?? existing?.etag ?? null,
          updated_at: String(updatedAt),
        });
        return { rows: [], rowCount: 1 };
      }
      if (/^SELECT .* FROM storage_object_locations WHERE object_key = \$1/i.test(s)) {
        const row = locations.get(String(params[0]));
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (/^SELECT qualified_node_id, size_bytes FROM storage_object_locations WHERE owner_scope = \$1/i.test(s)) {
        const ownerScope = String(params[0]);
        const rows = Array.from(locations.values())
          .filter((r) => r.owner_scope === ownerScope)
          .map((r) => ({ qualified_node_id: r.qualified_node_id, size_bytes: r.size_bytes }));
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT .* FROM storage_object_locations WHERE owner_scope = \$1/i.test(s)) {
        const ownerScope = String(params[0]);
        const rows = Array.from(locations.values())
          .filter((r) => r.owner_scope === ownerScope)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.object_key.localeCompare(b.object_key))
          .map((r) => ({ ...r }));
        return { rows, rowCount: rows.length };
      }
      if (/^DELETE FROM storage_object_locations WHERE object_key = \$1/i.test(s)) {
        const existed = locations.delete(String(params[0]));
        return { rows: [], rowCount: existed ? 1 : 0 };
      }

      // ---- cleanup_queue ----
      if (/^INSERT INTO cleanup_queue/i.test(s)) {
        const hasAttemptsParam = params.length === 5;
        const entry = hasAttemptsParam
          ? {
              id: nextCleanupId++,
              driver_id: String(params[0]),
              node_id: String(params[1]),
              object_key: String(params[2]),
              attempts: 1,
              last_error: params[3] ? String(params[3]) : null,
              next_retry_at: String(params[4]),
              created_at: new Date().toISOString(),
            }
          : {
              id: nextCleanupId++,
              driver_id: String(params[0]),
              node_id: String(params[1]),
              object_key: String(params[2]),
              attempts: 0,
              last_error: null,
              next_retry_at: String(params[3]),
              created_at: new Date().toISOString(),
            };
        cleanupQueue.push(entry);
        return { rows: [], rowCount: 1 };
      }
      if (/^SELECT COUNT\(\*\) AS count FROM cleanup_queue WHERE next_retry_at <= \$1/i.test(s)) {
        const now = String(params[0]);
        const count = cleanupQueue.filter((e) => e.next_retry_at <= now).length;
        return { rows: [{ count }], rowCount: 1 };
      }
      if (/^SELECT COUNT\(\*\) AS count FROM cleanup_queue$/i.test(s)) {
        return { rows: [{ count: cleanupQueue.length }], rowCount: 1 };
      }
      if (/^SELECT .* FROM cleanup_queue WHERE next_retry_at <= \$1/i.test(s)) {
        const now = String(params[0]);
        const limit = Number(params[1] ?? 100);
        const rows = cleanupQueue
          .filter((e) => e.next_retry_at <= now)
          .sort((a, b) => a.next_retry_at.localeCompare(b.next_retry_at) || a.id - b.id)
          .slice(0, limit)
          .map((e) => ({ ...e }));
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT .* FROM cleanup_queue ORDER BY/i.test(s)) {
        const limit = Number(params[0] ?? 100);
        const rows = [...cleanupQueue]
          .sort((a, b) => a.next_retry_at.localeCompare(b.next_retry_at) || a.id - b.id)
          .slice(0, limit)
          .map((e) => ({ ...e }));
        return { rows, rowCount: rows.length };
      }
      if (/^UPDATE cleanup_queue SET attempts = \$1, last_error = \$2, next_retry_at = \$3 WHERE id = \$4/i.test(s)) {
        const [attempts, lastError, nextRetryAt, id] = params;
        const entry = cleanupQueue.find((e) => e.id === Number(id));
        if (entry) {
          entry.attempts = Number(attempts);
          entry.last_error = lastError ? String(lastError) : null;
          entry.next_retry_at = String(nextRetryAt);
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      if (/^DELETE FROM cleanup_queue WHERE id = \$1/i.test(s)) {
        const idx = cleanupQueue.findIndex((e) => e.id === Number(params[0]));
        if (idx >= 0) {
          cleanupQueue.splice(idx, 1);
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      // ---- storage_job_runs ----
      if (/^INSERT INTO storage_job_runs/i.test(s)) {
        const [
          jobType,
          ownerScope,
          spaceId,
          sourceQualifiedNodeId,
          targetQualifiedNodeId,
          status,
          objectsProcessed,
          bytesProcessed,
          summary,
        ] = params;
        jobRuns.push({
          id: nextJobId++,
          job_type: String(jobType),
          owner_scope: ownerScope ? String(ownerScope) : null,
          space_id: spaceId ? String(spaceId) : null,
          club_id: null,
          source_qualified_node_id: sourceQualifiedNodeId ? String(sourceQualifiedNodeId) : null,
          target_qualified_node_id: targetQualifiedNodeId ? String(targetQualifiedNodeId) : null,
          status: String(status),
          objects_processed: Number(objectsProcessed ?? 0),
          bytes_processed: Number(bytesProcessed ?? 0),
          summary: String(summary ?? ''),
          created_at: new Date().toISOString(),
        });
        return { rows: [], rowCount: 1 };
      }
      if (/^SELECT .* FROM storage_job_runs ORDER BY/i.test(s)) {
        const limit = Number(params[0] ?? 25);
        const rows = [...jobRuns]
          .sort((a, b) => b.id - a.id)
          .slice(0, limit)
          .map((r) => ({ ...r }));
        return { rows, rowCount: rows.length };
      }

      throw new Error(`Unbehandeltes SQL im Test-Mock: ${s}`);
    },
  };
}

/**
 * In-Memory-Storage-Driver-Mock (unterstuetzt Multi-Node, Pagination, ETag-Verifikation,
 * Self-Service BYO-Nodes und gezielte Delete-Fehler fuer Cleanup-Queue-Tests).
 */
function createMemoryDriver({
  driverId,
  label,
  supportsSelfService = true,
  initialNodes = [],
  pageSize = 2,
}) {
  const nodes = new Map();
  const buckets = new Map(); // nodeId -> Map<key, { body: Uint8Array, contentType, etag }>
  const failDeleteKeys = new Set();
  const calls = { presignDownload: [], deleteObject: [] };

  const configSchema = [
    { key: 'endpoint', label: 'Endpunkt', type: 'url', required: true },
    { key: 'bucket', label: 'Bucket', type: 'text', required: true },
    { key: 'accessKeyId', label: 'Access Key', type: 'text', required: true },
    { key: 'secretAccessKey', label: 'Secret Key', type: 'password', required: true, secret: true },
  ];

  function md5(buf) {
    return crypto.createHash('md5').update(buf).digest('hex');
  }

  for (const n of initialNodes) {
    const desc = {
      driverId,
      nodeId: n.nodeId,
      qualifiedNodeId: `${driverId}:${n.nodeId}`,
      label: n.label,
      status: n.status ?? 'ACTIVE',
      isDefault: Boolean(n.isDefault),
      ownerScope: n.ownerScope ?? 'system',
      endpoint: n.endpoint ?? `https://${driverId}.local`,
      region: n.region ?? 'eu-central-1',
      bucket: n.bucket ?? `${n.nodeId}-bucket`,
    };
    nodes.set(desc.nodeId, desc);
    buckets.set(desc.nodeId, new Map());
  }

  function putObject(nodeId, key, content, contentType = 'application/octet-stream') {
    const map = buckets.get(nodeId);
    if (!map) throw new Error(`Node '${nodeId}' existiert im Driver '${driverId}' nicht.`);
    const body = typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content);
    const etag = md5(body);
    map.set(key, { body, contentType, etag });
    return { size: body.byteLength, etag };
  }

  function hasObject(nodeId, key) {
    return Boolean(buckets.get(nodeId)?.has(key));
  }

  const adapter = {
    driverId,
    label,
    capabilities: {
      directPresignedUrls: true,
      multipartUpload: true,
      serverSideCopyWithinNode: true,
      serverSideCopyCrossNode: false,
      exactPrefixListing: true,
      supportsReadOnlyMode: true,
    },
    supportsSelfService,
    configSchema,

    async listNodes() {
      return Array.from(nodes.values()).map((n) => ({ ...n }));
    },

    async healthCheck(nodeId) {
      if (nodeId && !nodes.has(nodeId)) {
        return { ok: false, nachricht: `Node '${nodeId}' unbekannt.` };
      }
      return { ok: true, nachricht: `Driver ${driverId} erreichbar.`, latencyMs: 12 };
    },

    async presignUpload({ nodeId, key }) {
      return {
        uploadUrl: `https://${driverId}.local/${nodeId}/put/${encodeURIComponent(key)}`,
        method: 'PUT',
        expiresInSeconds: 900,
      };
    },

    async presignDownload({ nodeId, key }) {
      calls.presignDownload.push({ driverId, nodeId, key });
      return {
        downloadUrl: `https://${driverId}.local/${nodeId}/get/${encodeURIComponent(key)}`,
        expiresInSeconds: 900,
      };
    },

    async listObjects({ nodeId, prefix, cursor, limit = 1000 }) {
      const map = buckets.get(nodeId);
      if (!map) return { objects: [], isTruncated: false };
      const all = Array.from(map.entries())
        .filter(([k]) => !prefix || k.startsWith(prefix))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, obj]) => ({
          key,
          size: obj.body.byteLength,
          etag: obj.etag,
          contentType: obj.contentType,
        }));
      const start = cursor ? Number(cursor) : 0;
      const effLimit = Math.min(limit, pageSize);
      const slice = all.slice(start, start + effLimit);
      const nextIndex = start + slice.length;
      const isTruncated = nextIndex < all.length;
      return {
        objects: slice,
        isTruncated,
        nextCursor: isTruncated ? String(nextIndex) : undefined,
      };
    },

    async statObject({ nodeId, key }) {
      const obj = buckets.get(nodeId)?.get(key);
      if (!obj) return null;
      return {
        key,
        size: obj.body.byteLength,
        etag: obj.etag,
        contentType: obj.contentType,
      };
    },

    async readObjectStream({ nodeId, key }) {
      const obj = buckets.get(nodeId)?.get(key);
      if (!obj) throw new Error(`Objekt '${key}' auf '${driverId}:${nodeId}' nicht gefunden.`);
      return {
        body: new Uint8Array(obj.body),
        size: obj.body.byteLength,
        contentType: obj.contentType,
        etag: obj.etag,
      };
    },

    async writeObjectStream({ nodeId, key, body, contentType }) {
      const res = putObject(nodeId, key, body, contentType ?? 'application/octet-stream');
      return { etag: res.etag, size: res.size };
    },

    async deleteObject({ nodeId, key }) {
      calls.deleteObject.push({ driverId, nodeId, key });
      if (failDeleteKeys.has(`${nodeId}|${key}`)) {
        throw new Error(`Transiente Loesch-Stoerung fuer ${key}`);
      }
      buckets.get(nodeId)?.delete(key);
    },

    async testScopedNodeConfig({ config }) {
      if (String(config.endpoint || '').includes('fail')) {
        throw new Error(
          `Verbindung mit Secret ${config.secretAccessKey} zu ${config.endpoint} fehlgeschlagen`
        );
      }
      return { ok: true, nachricht: 'Verbindung erfolgreich', latencyMs: 24 };
    },

    async upsertScopedNode({ ownerScope, nodeId, label: nodeLabel, config }) {
      const finalNodeId = nodeId || `byo-${nodes.size + 1}`;
      const existing = nodes.get(finalNodeId);
      if (existing && existing.ownerScope !== ownerScope) {
        const err = new Error('Fremder Scope');
        err.statusCode = 403;
        throw err;
      }
      const desc = {
        driverId,
        nodeId: finalNodeId,
        qualifiedNodeId: `${driverId}:${finalNodeId}`,
        label: nodeLabel,
        status: 'ACTIVE',
        isDefault: false,
        ownerScope,
        endpoint: String(config.endpoint || ''),
        bucket: String(config.bucket || ''),
      };
      nodes.set(finalNodeId, desc);
      if (!buckets.has(finalNodeId)) buckets.set(finalNodeId, new Map());
      return { ...desc };
    },

    async deleteScopedNode({ ownerScope, nodeId }) {
      const existing = nodes.get(nodeId);
      if (!existing || existing.ownerScope !== ownerScope) {
        throw new Error('Node gehoert nicht zu diesem Scope');
      }
      nodes.delete(nodeId);
      buckets.delete(nodeId);
    },
  };

  return { adapter, putObject, hasObject, failDeleteKeys, calls, nodes, buckets };
}

function createDriversScope(driverMap) {
  return {
    listDrivers() {
      return Array.from(driverMap.entries()).map(([driverId, d]) => ({
        pluginId: `storage-${driverId}`,
        driverId,
        label: d.adapter.label,
        capabilities: d.adapter.capabilities,
        supportsSelfService: d.adapter.supportsSelfService,
        configSchema: d.adapter.configSchema,
      }));
    },
    getDriver(driverId) {
      return driverMap.get(driverId)?.adapter ?? null;
    },
    async listAllNodes() {
      const result = [];
      for (const d of driverMap.values()) {
        const list = await d.adapter.listNodes();
        result.push(...list);
      }
      return result;
    },
  };
}

function buildSpeicherStatus(entry, isByoCheck) {
  const auslastungProzent =
    entry.quotaBytes !== null && entry.quotaBytes > 0
      ? Math.round((entry.usedBytes / entry.quotaBytes) * 1000) / 10
      : null;
  const softLimitErreicht =
    auslastungProzent !== null && auslastungProzent >= entry.softLimitPercent;
  const hardLimitErreicht =
    entry.quotaBytes !== null && (entry.quotaBytes === 0 || entry.usedBytes >= entry.quotaBytes);

  return {
    nodeId: entry.nodeId,
    istByoNode: isByoCheck(entry.nodeId, entry.ownerScope),
    geerbterPoolSpaceId: entry.inheritedPoolSpaceId ?? null,
    quotaBytes: entry.quotaBytes,
    usedBytes: entry.usedBytes,
    softLimitPercent: entry.softLimitPercent,
    auslastungProzent,
    softLimitErreicht,
    hardLimitErreicht,
  };
}

function createCoreAdminMock(storageDrivers) {
  const spaceDefaultPolicy = {
    defaultQuotaBytes: 5 * 1024 * 1024 * 1024,
    defaultSoftLimitPercent: 90,
    defaultNodeId: 'default',
  };
  const userDefaultPolicy = {
    defaultQuotaBytes: 0,
    defaultSoftLimitPercent: 90,
    defaultNodeId: 'default',
  };

  const spaces = new Map([
    [
      SPACE_CLUB,
      {
        id: SPACE_CLUB,
        parentSpaceId: null,
        rootSpaceId: SPACE_CLUB,
        depth: 0,
        slug: 'fc-nord',
        name: 'FC Nord e.V.',
        kind: 'club',
        status: 'ACTIVE',
        storageMode: 'own',
        ownerScope: `space:${SPACE_CLUB}`,
        inheritedPoolSpaceId: null,
        nodeId: 's3:primary',
        quotaBytes: null,
        usedBytes: 0,
        softLimitPercent: 90,
      },
    ],
    [
      SPACE_TEAM,
      {
        id: SPACE_TEAM,
        parentSpaceId: SPACE_CLUB,
        rootSpaceId: SPACE_CLUB,
        depth: 1,
        slug: 'u19',
        name: 'U19 Junioren',
        kind: 'team',
        status: 'ACTIVE',
        storageMode: 'inherit_parent',
        ownerScope: `space:${SPACE_TEAM}`,
        inheritedPoolSpaceId: SPACE_CLUB,
        nodeId: 's3:primary',
        quotaBytes: null,
        usedBytes: 0,
        softLimitPercent: 90,
      },
    ],
    [
      SPACE_SUB,
      {
        id: SPACE_SUB,
        parentSpaceId: SPACE_TEAM,
        rootSpaceId: SPACE_CLUB,
        depth: 2,
        slug: 'offense',
        name: 'U19 Offense',
        kind: 'group',
        status: 'ACTIVE',
        storageMode: 'inherit_parent',
        ownerScope: `space:${SPACE_SUB}`,
        inheritedPoolSpaceId: SPACE_CLUB,
        nodeId: 's3:primary',
        quotaBytes: null,
        usedBytes: 0,
        softLimitPercent: 90,
      },
    ],
    [
      SPACE_CLUB_2,
      {
        id: SPACE_CLUB_2,
        parentSpaceId: null,
        rootSpaceId: SPACE_CLUB_2,
        depth: 0,
        slug: 'sv-sued',
        name: 'SV Sued',
        kind: 'club',
        status: 'ACTIVE',
        storageMode: 'own',
        ownerScope: `space:${SPACE_CLUB_2}`,
        inheritedPoolSpaceId: null,
        nodeId: 's3:primary',
        quotaBytes: 2 * 1024 * 1024 * 1024,
        usedBytes: 0,
        softLimitPercent: 85,
      },
    ],
  ]);

  const users = new Map([
    [
      UUID_ALICE,
      {
        uuid: UUID_ALICE,
        benutzername: 'alice',
        vollerName: 'Alice Coach',
        ownerScope: `user:${UUID_ALICE}`,
        nodeId: 'default',
        quotaBytes: 0,
        usedBytes: 0,
        softLimitPercent: 90,
      },
    ],
    [
      UUID_BOB,
      {
        uuid: UUID_BOB,
        benutzername: 'bob',
        vollerName: 'Bob Analyst',
        ownerScope: `user:${UUID_BOB}`,
        nodeId: 'default',
        quotaBytes: 50 * 1024 * 1024,
        usedBytes: 0,
        softLimitPercent: 90,
      },
    ],
  ]);

  function isByoNode(nodeId, ownerScope) {
    if (!nodeId || nodeId === 'default') return false;
    return nodeId.includes('byo') || nodeId.includes(ownerScope.slice(-6));
  }

  function makeSelfServiceScope(scopeType, targetId) {
    const ownerScope = `${scopeType}:${targetId}`;
    return {
      scopeType,
      targetId,
      ownerScope,
      async getOwnStorageStatus() {
        const entry = scopeType === 'user' ? users.get(targetId) : spaces.get(targetId);
        return entry ? buildSpeicherStatus(entry, isByoNode) : null;
      },
      async assignOwnNode(nodeId) {
        const entry = scopeType === 'user' ? users.get(targetId) : spaces.get(targetId);
        if (!entry) return null;
        entry.nodeId = nodeId;
        return buildSpeicherStatus(entry, isByoNode);
      },
    };
  }

  const coreAdmin = {
    storageDrivers,
    org: {
      async listSpaces() {
        return Array.from(spaces.values()).map((s) => ({
          id: s.id,
          parentSpaceId: s.parentSpaceId,
          rootSpaceId: s.rootSpaceId,
          depth: s.depth,
          slug: s.slug,
          name: s.name,
          kind: s.kind,
          status: s.status,
          storageMode: s.storageMode,
          speicher: buildSpeicherStatus(s, isByoNode),
        }));
      },
      async getSpace(spaceId) {
        const s = spaces.get(spaceId);
        if (!s) return null;
        return {
          id: s.id,
          parentSpaceId: s.parentSpaceId,
          rootSpaceId: s.rootSpaceId,
          depth: s.depth,
          slug: s.slug,
          name: s.name,
          kind: s.kind,
          status: s.status,
          storageMode: s.storageMode,
          speicher: buildSpeicherStatus(s, isByoNode),
        };
      },
    },
    storageQuota: {
      async getDefaultQuota() {
        return { ...spaceDefaultPolicy };
      },
      async setDefaultQuota(params) {
        if (params.defaultQuotaBytes !== undefined) spaceDefaultPolicy.defaultQuotaBytes = params.defaultQuotaBytes;
        if (params.defaultSoftLimitPercent !== undefined) spaceDefaultPolicy.defaultSoftLimitPercent = params.defaultSoftLimitPercent;
        if (params.defaultNodeId !== undefined) spaceDefaultPolicy.defaultNodeId = params.defaultNodeId;
        return { ...spaceDefaultPolicy };
      },
      async getDefaultUserQuota() {
        return { ...userDefaultPolicy };
      },
      async setDefaultUserQuota(params) {
        if (params.defaultQuotaBytes !== undefined) userDefaultPolicy.defaultQuotaBytes = params.defaultQuotaBytes;
        if (params.defaultSoftLimitPercent !== undefined) userDefaultPolicy.defaultSoftLimitPercent = params.defaultSoftLimitPercent;
        if (params.defaultNodeId !== undefined) userDefaultPolicy.defaultNodeId = params.defaultNodeId;
        return { ...userDefaultPolicy };
      },
      async getSpaceStorage(spaceId) {
        const s = spaces.get(spaceId);
        return s ? buildSpeicherStatus(s, isByoNode) : null;
      },
      async setSpaceQuota(spaceId, params) {
        const s = spaces.get(spaceId);
        if (!s) return null;
        s.quotaBytes = params.quotaBytes;
        if (params.softLimitPercent !== undefined) s.softLimitPercent = params.softLimitPercent;
        return buildSpeicherStatus(s, isByoNode);
      },
      async reconcileSpaceUsage(spaceId, usedBytes) {
        const s = spaces.get(spaceId);
        if (!s) return null;
        s.usedBytes = Math.max(0, usedBytes);
        return buildSpeicherStatus(s, isByoNode);
      },
      async listChildSpaceStorages(parentSpaceId) {
        return Array.from(spaces.values())
          .filter((s) => s.parentSpaceId === parentSpaceId)
          .map((s) => ({
            spaceId: s.id,
            parentSpaceId: s.parentSpaceId,
            rootSpaceId: s.rootSpaceId,
            depth: s.depth,
            slug: s.slug,
            name: s.name,
            kind: s.kind,
            status: s.status,
            storageMode: s.storageMode,
            speicher: buildSpeicherStatus(s, isByoNode),
          }));
      },
      async listUserStorages() {
        return Array.from(users.values()).map((u) => ({
          uuid: u.uuid,
          benutzername: u.benutzername,
          vollerName: u.vollerName,
          speicher: buildSpeicherStatus(u, isByoNode),
        }));
      },
      async getUserStorage(userUuid) {
        const u = users.get(userUuid);
        return u ? buildSpeicherStatus(u, isByoNode) : null;
      },
      async setUserQuota(userUuid, params) {
        const u = users.get(userUuid);
        if (!u) return null;
        u.quotaBytes = params.quotaBytes;
        if (params.softLimitPercent !== undefined) u.softLimitPercent = params.softLimitPercent;
        return buildSpeicherStatus(u, isByoNode);
      },
      async reconcileUserUsage(userUuid, usedBytes) {
        const u = users.get(userUuid);
        if (!u) return null;
        u.usedBytes = Math.max(0, usedBytes);
        return buildSpeicherStatus(u, isByoNode);
      },
    },
    storageNodes: {
      async getSpaceNode(spaceId) {
        return spaces.get(spaceId)?.nodeId ?? null;
      },
      async assignSpaceNode(spaceId, nodeId) {
        const s = spaces.get(spaceId);
        if (!s) return null;
        s.nodeId = nodeId;
        return buildSpeicherStatus(s, isByoNode);
      },
      async getUserNode(userUuid) {
        return users.get(userUuid)?.nodeId ?? null;
      },
      async assignUserNode(userUuid, nodeId) {
        const u = users.get(userUuid);
        if (!u) return null;
        u.nodeId = nodeId;
        return buildSpeicherStatus(u, isByoNode);
      },
    },
  };

  return {
    coreAdmin,
    spaces,
    users,
    spaceDefaultPolicy,
    userDefaultPolicy,
    makeSelfServiceScope,
  };
}

function makeCtx({
  db,
  coreAdmin,
  istSysadmin = true,
  userUuid = UUID_ALICE,
  approvedCapabilities = ['storage:provider', 'core:storage-quota-manage', 'core:storage-nodes-manage'],
  selfServiceStorage,
  space,
  effectiveRole,
  spaceBreadcrumbs,
  isReadOnly,
  lockInfo,
}) {
  const capSet = new Set(approvedCapabilities);
  return {
    db,
    user: { uuid: userUuid, istSysadmin },
    hasApprovedCapability: (cap) => capSet.has(cap),
    coreAdmin,
    selfServiceStorage,
    space,
    effectiveRole,
    spaceBreadcrumbs,
    isReadOnly,
    lockInfo,
  };
}

async function setupHarness() {
  const { createStorageBackendPlugin } = await import('../dist/server.js');
  const db = createTestDb();

  const s3Driver = createMemoryDriver({
    driverId: 's3',
    label: 'S3 / Garage',
    supportsSelfService: true,
    initialNodes: [
      { nodeId: 'primary', label: 'System S3 Primär', status: 'ACTIVE', isDefault: true, ownerScope: 'system' },
      { nodeId: 'readonly-archive', label: 'Readonly Archiv', status: 'READONLY', isDefault: false, ownerScope: 'system' },
    ],
    pageSize: 2,
  });

  const localDriver = createMemoryDriver({
    driverId: 'local',
    label: 'Lokaler Dateispeicher',
    supportsSelfService: false,
    initialNodes: [
      { nodeId: 'fast-nvme', label: 'NVMe Lokal', status: 'ACTIVE', isDefault: false, ownerScope: 'system' },
    ],
    pageSize: 2,
  });

  const storageDrivers = createDriversScope(
    new Map([
      ['s3', s3Driver],
      ['local', localDriver],
    ])
  );
  const coreMock = createCoreAdminMock(storageDrivers);
  const plugin = createStorageBackendPlugin();
  plugin.storageProvider.attachStorageDrivers(storageDrivers, db);

  return { plugin, db, s3Driver, localDriver, storageDrivers, coreMock };
}

// ============================================================================
// Test 1: Manifest, Migrationen, Build-Artefakte & Docs-as-Code Standard
// ============================================================================
test('1. Manifest (SDK v3.0 / v0.3.0), Migrationen 001–003, Build-Bundles & Docs-as-Code', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
  assert.equal(manifest.id, 'storage');
  assert.equal(manifest.version, '0.3.0');
  assert.equal(manifest.sdkVersion, '3.0');
  assert.equal(manifest.minCoreVersion, '0.3.0');
  assert.equal(manifest.catalogCategory, 'core');
  assert.deepEqual(manifest.navigation.scopes, ['user', 'space', 'global']);
  assert.ok(manifest.permissions.includes('ui:space-panel'));
  assert.ok(!manifest.permissions.includes('ui:club-panel'));

  const spacePanel = manifest.navigation.settingsPanels.find((p) => p.id === 'space-storage');
  assert.ok(spacePanel, 'space-storage Panel fehlt im Manifest');
  assert.equal(spacePanel.target, 'space');
  assert.deepEqual(spacePanel.requiredRoles, ['SPACE_ADMIN']);

  const mig001 = fs.readFileSync(path.join(ROOT, 'migrations/001_storage_schema.sql'), 'utf8');
  const mig002 = fs.readFileSync(path.join(ROOT, 'migrations/002_scope_quotas.sql'), 'utf8');
  const mig003 = fs.readFileSync(path.join(ROOT, 'migrations/003_unified_spaces_and_locations.sql'), 'utf8');
  assert.match(mig001, /CREATE TABLE IF NOT EXISTS storage_quota_policies/i);
  assert.match(mig002, /CREATE TABLE IF NOT EXISTS scope_quota_overrides/i);
  assert.match(mig003, /CREATE TABLE IF NOT EXISTS storage_object_locations/i);
  assert.match(mig003, /MIGRATE_OBJECTS/);
  assert.match(mig003, /COPY_OBJECTS/);

  const serverBundle = fs.readFileSync(path.join(ROOT, 'dist/server.js'), 'utf8');
  const clientBundle = fs.readFileSync(path.join(ROOT, 'dist/client.js'), 'utf8');
  const clientCss = fs.readFileSync(path.join(ROOT, 'dist/client.css'), 'utf8');
  assert.ok(serverBundle.length > 5000);
  assert.ok(clientBundle.length > 5000);
  assert.ok(!serverBundle.includes('@aws-sdk'), 'Server-Bundle darf kein @aws-sdk enthalten');
  assert.match(clientCss, /\[data-sl-plugin="?storage"?\]/, 'CSS muss unter [data-sl-plugin="storage"] gescoped sein');
  assert.ok(!/@layer\s+base\s*\{/.test(clientCss), 'CSS darf keinen globalen @layer base-Block enthalten');

  for (const rel of [
    'docs/01-ueberblick.md',
    'docs/02-nutzer-dokumentation.md',
    'docs/03-administration.md',
    'docs/04-entwicklung.md',
    'docs/assets/sidelineos-logo.svg',
    'docs/handshakes/sdk-v3-storage-ecosystem-handshake.md',
    '.github/workflows/sync-docs.yml',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Docs-as-Code Datei fehlt: ${rel}`);
  }
  const syncWorkflow = fs.readFileSync(path.join(ROOT, '.github/workflows/sync-docs.yml'), 'utf8');
  assert.match(syncWorkflow, /DOC_SLUG:\s*storage/);
});

// ============================================================================
// Test 2: Sysadmin- und Capability-Guards (`scope: 'global'`)
// ============================================================================
test('2. Sysadmin- & Capability-Guards schuetzen System-Admin-Endpunkte', async () => {
  const { plugin, db, coreMock } = await setupHarness();

  const nonAdminRes = await plugin.handleRequest(
    { method: 'GET', path: '/status', scope: 'global', query: {}, body: null },
    makeCtx({ db, coreAdmin: coreMock.coreAdmin, istSysadmin: false })
  );
  assert.equal(nonAdminRes.status, 403);
  assert.equal(nonAdminRes.body.code, 'SYSADMIN_REQUIRED');

  const noCapRes = await plugin.handleRequest(
    { method: 'PUT', path: '/quota-policy', scope: 'global', query: {}, body: { defaultQuotaGiB: 10 } },
    makeCtx({ db, coreAdmin: coreMock.coreAdmin, istSysadmin: true, approvedCapabilities: ['storage:provider'] })
  );
  assert.equal(noCapRes.status, 403);
  assert.equal(noCapRes.body.code, 'CAPABILITY_REQUIRED');
});

// ============================================================================
// Test 3: Globale Space- & Benutzer-Quota-Policies + apply-defaults fuer `own` Spaces
// ============================================================================
test('3. Globale Space- & User-Policies syncen zum Core und apply-defaults überspringt inherit_parent', async () => {
  const { plugin, db, coreMock } = await setupHarness();
  const ctx = makeCtx({ db, coreAdmin: coreMock.coreAdmin });

  const updSpace = await plugin.handleRequest(
    {
      method: 'PUT',
      path: '/quota-policy',
      scope: 'global',
      query: {},
      body: { defaultQuotaGiB: 8, defaultSoftLimitPercent: 85, defaultQualifiedNodeId: 's3:primary' },
    },
    ctx
  );
  assert.equal(updSpace.status, 200);
  assert.equal(updSpace.body.coreSynced, true);
  assert.equal(coreMock.spaceDefaultPolicy.defaultQuotaBytes, 8 * 1024 ** 3);
  assert.equal(coreMock.spaceDefaultPolicy.defaultNodeId, 's3:primary');

  const updUser = await plugin.handleRequest(
    {
      method: 'PUT',
      path: '/user-quota-policy',
      scope: 'global',
      query: {},
      body: { defaultQuotaMiB: 256, defaultSoftLimitPercent: 80 },
    },
    ctx
  );
  assert.equal(updUser.status, 200);
  assert.equal(coreMock.userDefaultPolicy.defaultQuotaBytes, 256 * 1024 ** 2);

  // apply-defaults darf nur SPACE_CLUB (storageMode === 'own', quotaBytes === null) begrenzen;
  // SPACE_TEAM & SPACE_SUB haben inherit_parent und werden ignoriert; SPACE_CLUB_2 ist bereits konfiguriert.
  const applyRes = await plugin.handleRequest(
    { method: 'POST', path: '/quota-policy/apply-defaults', scope: 'global', query: {}, body: {} },
    ctx
  );
  assert.equal(applyRes.status, 200);
  assert.deepEqual(applyRes.body.appliedSpaceIds, [SPACE_CLUB]);
  assert.deepEqual(applyRes.body.skippedAlreadyConfigured, [SPACE_CLUB_2]);
  assert.equal(coreMock.spaces.get(SPACE_CLUB).quotaBytes, 8 * 1024 ** 3);
  assert.equal(coreMock.spaces.get(SPACE_TEAM).quotaBytes, null);
});

// ============================================================================
// Test 4: Space- & Benutzer-Quotas (inkl. explicitUnlimited & 0 MB)
// ============================================================================
test('4. Space-Quotas (explicitUnlimited) und Benutzer-Quotas (0 MB gesperrt)', async () => {
  const { plugin, db, coreMock } = await setupHarness();
  const ctx = makeCtx({ db, coreAdmin: coreMock.coreAdmin });

  const setSpaceRes = await plugin.handleRequest(
    {
      method: 'PUT',
      path: `/spaces/${SPACE_CLUB}/quota`,
      scope: 'global',
      query: {},
      body: { quotaBytes: null, explicitUnlimited: true, softLimitPercent: 92 },
    },
    ctx
  );
  assert.equal(setSpaceRes.status, 200);
  assert.equal(setSpaceRes.body.explicitUnlimited, true);
  assert.equal(setSpaceRes.body.speicher.quotaBytes, null);

  // apply-defaults respektiert explicitUnlimited
  const applyRes = await plugin.handleRequest(
    { method: 'POST', path: '/quota-policy/apply-defaults', scope: 'global', query: {}, body: {} },
    ctx
  );
  assert.deepEqual(applyRes.body.skippedExplicitUnlimited, [SPACE_CLUB]);

  // Benutzer-Quota auf 0 MB (deaktiviert) & anschließend auf 512 MiB
  const disableUser = await plugin.handleRequest(
    { method: 'PUT', path: `/users/${UUID_ALICE}/quota`, scope: 'global', query: {}, body: { quotaMiB: 0 } },
    ctx
  );
  assert.equal(disableUser.status, 200);
  assert.equal(disableUser.body.speicher.quotaBytes, 0);
  assert.equal(disableUser.body.speicher.hardLimitErreicht, true);

  const enableUser = await plugin.handleRequest(
    { method: 'PUT', path: `/users/${UUID_ALICE}/quota`, scope: 'global', query: {}, body: { quotaMiB: 512 } },
    ctx
  );
  assert.equal(enableUser.status, 200);
  assert.equal(enableUser.body.speicher.quotaBytes, 512 * 1024 ** 2);
});

// ============================================================================
// Test 5: Transparentes Location-Routing im StorageProviderAdapter + Cleanup-Queue
// ============================================================================
test('5. StorageProviderAdapter trackt Standorte, routet Downloads/Deletes transparent & nutzt Cleanup-Queue', async () => {
  const { plugin, db, s3Driver, localDriver, coreMock } = await setupHarness();
  const key = `spaces/${SPACE_CLUB}/plugins/video/match-1.mp4`;

  // Upload auf Standard-Node (s3:primary) trackt Standort automatisch
  const up = await plugin.storageProvider.presignUpload({
    nodeId: 'default',
    key,
    contentType: 'video/mp4',
    sizeBytes: 1200,
    entityUri: 'sideline://video/video/match-1',
  });
  assert.match(up.uploadUrl, /s3\.local\/primary/);
  s3Driver.putObject('primary', key, 'video-payload-1234', 'video/mp4');

  const locsBefore = await plugin.storageProvider.resolveObjectLocations({
    ownerScope: `space:${SPACE_CLUB}`,
    entityUri: 'sideline://video/video/match-1',
  });
  assert.equal(locsBefore.length, 1);
  assert.equal(locsBefore[0].qualifiedNodeId, 's3:primary');
  assert.equal(locsBefore[0].pluginId, 'video');

  // Einzelobjekt per SDK-Hook auf local:fast-nvme verschieben
  const mig = await plugin.storageProvider.migrateObjects({
    ownerScope: `space:${SPACE_CLUB}`,
    entityUri: 'sideline://video/video/match-1',
    targetNodeId: 'local:fast-nvme',
    coreAdmin: coreMock.coreAdmin,
  });
  assert.equal(mig.objectsMigrated, 1);
  assert.equal(mig.targetQualifiedNodeId, 'local:fast-nvme');
  assert.equal(localDriver.hasObject('fast-nvme', key), true);
  assert.equal(s3Driver.hasObject('primary', key), false);

  // Download mit altem Fallback-Node (`s3:primary`) wird transparent nach `local:fast-nvme` geroutet!
  const dl = await plugin.storageProvider.presignDownload({
    nodeId: 's3:primary',
    key,
  });
  assert.match(dl.downloadUrl, /local\.local\/fast-nvme/);

  // Transienten Delete-Fehler provozieren -> landet in cleanup_queue und wird danach aufgeraeumt
  localDriver.failDeleteKeys.add(`fast-nvme|${key}`);
  await plugin.storageProvider.deleteObject({ nodeId: 's3:primary', key });
  assert.equal(db._state.cleanupQueue.length, 1);
  assert.equal(db._state.cleanupQueue[0].driver_id, 'local');
  assert.equal(db._state.cleanupQueue[0].node_id, 'fast-nvme');

  // Fehler beheben und Cleanup-Queue verarbeiten
  localDriver.failDeleteKeys.delete(`fast-nvme|${key}`);
  const cleanupRes = await plugin.handleRequest(
    {
      method: 'POST',
      path: '/cleanup-queue/process',
      scope: 'global',
      query: {},
      body: { includeScheduled: true },
    },
    makeCtx({ db, coreAdmin: coreMock.coreAdmin })
  );
  assert.equal(cleanupRes.status, 200);
  assert.equal(cleanupRes.body.deleted, 1);
  assert.equal(localDriver.hasObject('fast-nvme', key), false);
});

// ============================================================================
// Test 6: Multi-Pool Reconcile (System vs. BYO) auf `spaces/` und `users/`
// ============================================================================
test('6. Paginierter Multi-Pool-Reconcile trennt System-Bytes von BYO-Bytes (nur spaces/ & users/)', async () => {
  const { plugin, db, s3Driver, coreMock } = await setupHarness();
  const ctx = makeCtx({ db, coreAdmin: coreMock.coreAdmin });

  // Eigenen BYO-Node fuer SPACE_CLUB anlegen
  await s3Driver.adapter.upsertScopedNode({
    ownerScope: `space:${SPACE_CLUB}`,
    nodeId: 'byo-club-archive',
    label: 'Vereins-Archiv',
    config: { endpoint: 'https://byo.club', bucket: 'club-arch' },
  });

  // 3 Objekte auf System-Node (testet Pagination mit pageSize=2) + 1 Objekt auf BYO-Node
  s3Driver.putObject('primary', `spaces/${SPACE_CLUB}/plugins/docs/a.pdf`, 'aaaaaaaaaa'); // 10 B
  s3Driver.putObject('primary', `spaces/${SPACE_CLUB}/plugins/docs/b.pdf`, 'bbbbbbbbbbbbbbbbbbbb'); // 20 B
  s3Driver.putObject('primary', `spaces/${SPACE_CLUB}/plugins/docs/c.pdf`, 'ccccc'); // 5 B
  s3Driver.putObject('byo-club-archive', `spaces/${SPACE_CLUB}/plugins/video/v1.mp4`, '123456789012345678901234567890'); // 30 B
  // Fremdes Legacy-Prefix `clubs/` wird bewusst NICHT mitgezaehlt (Clean Cut!)
  s3Driver.putObject('primary', `clubs/${SPACE_CLUB}/old.bin`, 'ignored-legacy-bytes');

  const recRes = await plugin.handleRequest(
    { method: 'POST', path: `/spaces/${SPACE_CLUB}/reconcile`, scope: 'global', query: {}, body: {} },
    ctx
  );
  assert.equal(recRes.status, 200);
  assert.equal(recRes.body.objectsCounted, 3);
  assert.equal(recRes.body.exactUsedBytes, 35);
  assert.equal(recRes.body.byoObjectsCounted, 1);
  assert.equal(recRes.body.byoUsedBytes, 30);
  assert.equal(coreMock.spaces.get(SPACE_CLUB).usedBytes, 35);
});

// ============================================================================
// Test 7: Verifizierte Cross-Driver-Gesamtmigration + READONLY-Schutz
// ============================================================================
test('7. Cross-Driver-Migration lehnt READONLY-Ziel ab (409) und migriert sonst verifiziert inkl. Cleanup-Delay', async () => {
  const { plugin, db, s3Driver, localDriver, coreMock } = await setupHarness();
  const ctx = makeCtx({ db, coreAdmin: coreMock.coreAdmin });

  const key1 = `spaces/${SPACE_CLUB}/plugins/docs/k1.txt`;
  const key2 = `spaces/${SPACE_CLUB}/plugins/docs/k2.txt`;
  s3Driver.putObject('primary', key1, 'inhalt-eins');
  s3Driver.putObject('primary', key2, 'inhalt-zwei-laenger');

  // READONLY-Node ablehnen
  const readonlyRes = await plugin.handleRequest(
    {
      method: 'POST',
      path: `/spaces/${SPACE_CLUB}/migrate-node`,
      scope: 'global',
      query: {},
      body: { targetNodeId: 's3:readonly-archive' },
    },
    ctx
  );
  assert.equal(readonlyRes.status, 409);
  assert.equal(readonlyRes.body.code, 'TARGET_NODE_NOT_ACTIVE');

  // Verifizierte Cross-Driver-Migration s3:primary -> local:fast-nvme
  const migRes = await plugin.handleRequest(
    {
      method: 'POST',
      path: `/spaces/${SPACE_CLUB}/migrate-node`,
      scope: 'global',
      query: {},
      body: { targetNodeId: 'local:fast-nvme', cleanupDelayMinutes: 30 },
    },
    ctx
  );
  assert.equal(migRes.status, 200);
  assert.equal(migRes.body.crossDriver, true);
  assert.equal(migRes.body.objectsMigrated, 2);
  assert.equal(migRes.body.cleanupScheduledCount, 2);
  assert.equal(coreMock.spaces.get(SPACE_CLUB).nodeId, 'local:fast-nvme');
  assert.equal(localDriver.hasObject('fast-nvme', key1), true);
  assert.equal(localDriver.hasObject('fast-nvme', key2), true);
  assert.equal(db._state.locations.get(key1).qualified_node_id, 'local:fast-nvme');
});

// ============================================================================
// Test 8: Ebene-1 Einzel-/Datensatz-Migration mit System <-> BYO Quota-Delta & 413
// ============================================================================
test('8. Ebene-1 Einzel-Migration korrigiert System-Quota bei System<->BYO und blockt mit 413 bei Ueberlauf', async () => {
  const { plugin, db, s3Driver, coreMock } = await setupHarness();
  const ctx = makeCtx({ db, coreAdmin: coreMock.coreAdmin });

  await s3Driver.adapter.upsertScopedNode({
    ownerScope: `space:${SPACE_CLUB}`,
    nodeId: 'byo-cold',
    label: 'Kaltarchiv BYO',
    config: { endpoint: 'https://cold.byo', bucket: 'cold' },
  });

  // System-Quota knapp bemessen (100 Bytes), 2 Videos liegen im System-Pool (je 40 B = 80 B)
  coreMock.spaces.get(SPACE_CLUB).quotaBytes = 100;
  coreMock.spaces.get(SPACE_CLUB).usedBytes = 80;

  const kRaw = `spaces/${SPACE_CLUB}/plugins/video/vid-99/raw.mp4`;
  const kThumb = `spaces/${SPACE_CLUB}/plugins/video/vid-99/thumb.jpg`;
  const payload40 = 'x'.repeat(40);
  s3Driver.putObject('primary', kRaw, payload40);
  s3Driver.putObject('primary', kThumb, payload40);

  await plugin.storageProvider.presignUpload({
    nodeId: 's3:primary',
    key: kRaw,
    sizeBytes: 40,
    entityUri: 'sideline://video/video/vid-99',
  });
  await plugin.storageProvider.presignUpload({
    nodeId: 's3:primary',
    key: kThumb,
    sizeBytes: 40,
    entityUri: 'sideline://video/video/vid-99',
  });

  // 1) System -> BYO per entityUri: System-Verbrauch sinkt von 80 auf 0 Bytes!
  const toByo = await plugin.handleRequest(
    {
      method: 'POST',
      path: `/spaces/${SPACE_CLUB}/migrate-objects`,
      scope: 'global',
      query: {},
      body: { entityUri: 'sideline://video/video/vid-99', targetNodeId: 's3:byo-cold' },
    },
    ctx
  );
  assert.equal(toByo.status, 200);
  assert.equal(toByo.body.objectsMigrated, 2);
  assert.equal(toByo.body.systemQuotaDeltaBytes, -80);
  assert.equal(coreMock.spaces.get(SPACE_CLUB).usedBytes, 0);
  assert.equal(s3Driver.hasObject('byo-cold', kRaw), true);
  assert.equal(s3Driver.hasObject('primary', kRaw), false);

  // 2) System-Quota auf 50 Bytes absenken -> Rueckmigration beider Dateien (80 B) muss 413 liefern!
  coreMock.spaces.get(SPACE_CLUB).quotaBytes = 50;
  const blocked = await plugin.handleRequest(
    {
      method: 'POST',
      path: `/spaces/${SPACE_CLUB}/migrate-objects`,
      scope: 'global',
      query: {},
      body: { entityUri: 'sideline://video/video/vid-99', targetNodeId: 's3:primary' },
    },
    ctx
  );
  assert.equal(blocked.status, 413);
  assert.equal(blocked.body.code, 'STORAGE_QUOTA_EXCEEDED');

  // 3) Einzeldatei (40 B) passt in 50 B -> erfolgreich, System-Quota steigt auf 40 B!
  const oneBack = await plugin.handleRequest(
    {
      method: 'POST',
      path: `/spaces/${SPACE_CLUB}/migrate-objects`,
      scope: 'global',
      query: {},
      body: { objectKeys: [kThumb], targetNodeId: 's3:primary' },
    },
    ctx
  );
  assert.equal(oneBack.status, 200);
  assert.equal(oneBack.body.objectsMigrated, 1);
  assert.equal(oneBack.body.systemQuotaDeltaBytes, 40);
  assert.equal(coreMock.spaces.get(SPACE_CLUB).usedBytes, 40);
});

// ============================================================================
// Test 9: Ebene-2 Cross-Scope-Kopie (`POST /copy-objects`) inkl. Quell-Erhalt & Quota-Pruefung
// ============================================================================
test('9. Ebene-2 Cross-Scope-Kopie kopiert verifiziert Space -> User ohne Quelle zu loeschen', async () => {
  const { plugin, db, s3Driver, coreMock } = await setupHarness();
  const ctx = makeCtx({ db, coreAdmin: coreMock.coreAdmin });

  const srcKey = `spaces/${SPACE_CLUB}/plugins/video/clip-1.mp4`;
  const dstKey = `users/${UUID_BOB}/plugins/video/clip-1-copy.mp4`;
  s3Driver.putObject('primary', srcKey, 'clip-inhalt-50-bytes-xxxxxxxxxxxxxxxxxxxxxxxxxxxxx'); // 50 B

  // Quota-Limit bei Bob auf 30 B setzen -> muss 413 werfen
  coreMock.users.get(UUID_BOB).quotaBytes = 30;
  const tooSmall = await plugin.handleRequest(
    {
      method: 'POST',
      path: '/copy-objects',
      scope: 'global',
      query: {},
      body: {
        sourceOwnerScope: `space:${SPACE_CLUB}`,
        targetOwnerScope: `user:${UUID_BOB}`,
        items: [{ sourceKey: srcKey, targetKey: dstKey, entityUri: 'sideline://video/video/bob-clip-1' }],
      },
    },
    ctx
  );
  assert.equal(tooSmall.status, 413);
  assert.equal(tooSmall.body.code, 'STORAGE_QUOTA_EXCEEDED');

  // Quota auf 1000 B erhoehen -> Kopie gelingt, Quelle bleibt intakt, Ziel-Standort registriert
  coreMock.users.get(UUID_BOB).quotaBytes = 1000;
  const okCopy = await plugin.handleRequest(
    {
      method: 'POST',
      path: '/copy-objects',
      scope: 'global',
      query: {},
      body: {
        sourceOwnerScope: `space:${SPACE_CLUB}`,
        targetOwnerScope: `user:${UUID_BOB}`,
        items: [{ sourceKey: srcKey, targetKey: dstKey, entityUri: 'sideline://video/video/bob-clip-1' }],
      },
    },
    ctx
  );
  assert.equal(okCopy.status, 200);
  assert.equal(okCopy.body.objectsCopied, 1);
  assert.equal(okCopy.body.bytesCopied, 50);
  assert.equal(okCopy.body.targetSystemQuotaDeltaBytes, 50);
  assert.equal(s3Driver.hasObject('primary', srcKey), true, 'Quelle darf bei Kopie nicht geloescht werden');
  assert.equal(s3Driver.hasObject('primary', dstKey), true);
  assert.equal(coreMock.users.get(UUID_BOB).usedBytes, 50);

  const dstLoc = db._state.locations.get(dstKey);
  assert.equal(dstLoc.owner_scope, `user:${UUID_BOB}`);
  assert.equal(dstLoc.entity_uri, 'sideline://video/video/bob-clip-1');
});

// ============================================================================
// Test 10: Self-Service Multi-Pool, BYO-Isolation, Secret-Redaction, ARCHIVED/LOCKED & Child-Spaces
// ============================================================================
test('10. Self-Service: Multi-Pool-Inventar, Secret-Redaction, NODE_HAS_OBJECTS, ARCHIVED/LOCKED & Child-Spaces', async () => {
  const { plugin, db, s3Driver, coreMock } = await setupHarness();

  const teamSpace = coreMock.spaces.get(SPACE_TEAM);
  const spaceCtx = (overrides = {}) =>
    makeCtx({
      db,
      coreAdmin: coreMock.coreAdmin,
      istSysadmin: false,
      userUuid: UUID_ALICE,
      effectiveRole: 'SPACE_ADMIN',
      selfServiceStorage: coreMock.makeSelfServiceScope('space', SPACE_TEAM),
      space: {
        id: teamSpace.id,
        parentSpaceId: teamSpace.parentSpaceId,
        rootSpaceId: teamSpace.rootSpaceId,
        depth: teamSpace.depth,
        slug: teamSpace.slug,
        name: teamSpace.name,
        kind: teamSpace.kind,
        status: teamSpace.status,
        storageMode: teamSpace.storageMode,
        speicher: { nodeId: teamSpace.nodeId, geerbterPoolSpaceId: SPACE_CLUB },
      },
      spaceBreadcrumbs: [
        { id: SPACE_CLUB, name: 'FC Nord e.V.' },
        { id: SPACE_TEAM, name: 'U19 Junioren' },
      ],
      ...overrides,
    });

  // Secret-Redaction beim fehlgeschlagenen Verbindungstest
  const testFail = await plugin.handleRequest(
    {
      method: 'POST',
      path: '/self-service/nodes/test',
      scope: 'space',
      query: {},
      body: {
        driverId: 's3',
        config: {
          endpoint: 'https://fail.example.test',
          bucket: 'b1',
          accessKeyId: 'AKIA123',
          secretAccessKey: 'TOP_SECRET_KEY_999',
        },
      },
    },
    spaceCtx()
  );
  assert.equal(testFail.status, 200);
  assert.equal(testFail.body.ok, false);
  assert.ok(!testFail.body.nachricht.includes('TOP_SECRET_KEY_999'), 'Secret muss redigiert werden');

  // Zwei eigene BYO-Pools gleichzeitig fuer SPACE_TEAM anlegen (Multi-Pool!)
  const byo1 = await plugin.handleRequest(
    {
      method: 'POST',
      path: '/self-service/nodes',
      scope: 'space',
      query: {},
      body: {
        driverId: 's3',
        nodeId: 'byo-fast',
        label: 'Team S3 Schnell',
        config: { endpoint: 'https://fast.s3', bucket: 'team-fast', accessKeyId: 'a', secretAccessKey: 's' },
      },
    },
    spaceCtx()
  );
  assert.equal(byo1.status, 201);

  const byo2 = await plugin.handleRequest(
    {
      method: 'POST',
      path: '/self-service/nodes',
      scope: 'space',
      query: {},
      body: {
        driverId: 's3',
        nodeId: 'byo-archive',
        label: 'Team S3 Archiv',
        config: { endpoint: 'https://arch.s3', bucket: 'team-arch', accessKeyId: 'a', secretAccessKey: 's' },
      },
    },
    spaceCtx()
  );
  assert.equal(byo2.status, 201);

  // Objekt auf byo-archive ablegen -> Loeschschutz NODE_HAS_OBJECTS (409) muss greifen
  const archKey = `spaces/${SPACE_TEAM}/plugins/video/old.mp4`;
  s3Driver.putObject('byo-archive', archKey, 'archiv-daten');
  await plugin.storageProvider.presignUpload({
    nodeId: 's3:byo-archive',
    key: archKey,
    sizeBytes: 12,
  });

  const delWithObjects = await plugin.handleRequest(
    { method: 'DELETE', path: '/self-service/nodes/s3/byo-archive', scope: 'space', query: {}, body: null },
    spaceCtx()
  );
  assert.equal(delWithObjects.status, 409);
  assert.equal(delWithObjects.body.code, 'NODE_HAS_OBJECTS');

  // Overview zeigt geerbten Eltern-Pool + beide BYO-Pools (insgesamt 3 Pools)
  const overview = await plugin.handleRequest(
    { method: 'GET', path: '/self-service/overview', scope: 'space', query: {}, body: null },
    spaceCtx()
  );
  assert.equal(overview.status, 200);
  assert.equal(overview.body.pools.length, 3);
  assert.ok(overview.body.pools.some((p) => p.poolKind === 'inherited' && p.inheritedFromSpaceId === SPACE_CLUB));
  assert.equal(overview.body.pools.filter((p) => p.poolKind === 'byo').length, 2);

  // Child-Spaces von SPACE_TEAM (SPACE_SUB) abfragen & Unter-Kontingent setzen
  const childList = await plugin.handleRequest(
    { method: 'GET', path: '/self-service/child-spaces', scope: 'space', query: {}, body: null },
    spaceCtx()
  );
  assert.equal(childList.status, 200);
  assert.equal(childList.body.childSpaces.length, 1);
  assert.equal(childList.body.childSpaces[0].spaceId, SPACE_SUB);

  const setChildQuota = await plugin.handleRequest(
    {
      method: 'PUT',
      path: `/self-service/child-spaces/${SPACE_SUB}/quota`,
      scope: 'space',
      query: {},
      body: { quotaMiB: 500, softLimitPercent: 85 },
    },
    spaceCtx()
  );
  assert.equal(setChildQuota.status, 200);
  assert.equal(coreMock.spaces.get(SPACE_SUB).quotaBytes, 500 * 1024 ** 2);

  // Fremder Space darf nicht als Child-Space manipuliert werden (403 CHILD_SPACE_MISMATCH)
  const foreignChild = await plugin.handleRequest(
    {
      method: 'PUT',
      path: `/self-service/child-spaces/${SPACE_CLUB_2}/quota`,
      scope: 'space',
      query: {},
      body: { quotaMiB: 100 },
    },
    spaceCtx()
  );
  assert.equal(foreignChild.status, 403);
  assert.equal(foreignChild.body.code, 'CHILD_SPACE_MISMATCH');

  // ARCHIVED-Guard (409) & LOCKED-Guard (423)
  teamSpace.status = 'ARCHIVED';
  const archivedWrite = await plugin.handleRequest(
    {
      method: 'POST',
      path: '/self-service/activate',
      scope: 'space',
      query: {},
      body: { targetNodeId: 's3:byo-fast', migrateExisting: false },
    },
    spaceCtx()
  );
  assert.equal(archivedWrite.status, 409);
  assert.equal(archivedWrite.body.code, 'SPACE_ARCHIVED');

  teamSpace.status = 'LOCKED';
  const lockedWrite = await plugin.handleRequest(
    {
      method: 'POST',
      path: '/self-service/activate',
      scope: 'space',
      query: {},
      body: { targetNodeId: 's3:byo-fast', migrateExisting: false },
    },
    spaceCtx({ lockInfo: { ownerNode: 'edge-bus-1', expiresAt: '2026-12-31T00:00:00Z' } })
  );
  assert.equal(lockedWrite.status, 423);
  assert.equal(lockedWrite.body.code, 'SPACE_LOCKED');
  assert.equal(lockedWrite.body.lockOwnerNode, 'edge-bus-1');
});

// ============================================================================
// Test 11: Release-Archiv (`scripts/pack.mjs`)
// ============================================================================
test('11. Release-Archiv build-release/storage.tar.gz enthaelt plugin.json (0.3.0), dist/* & Migrationen 001–003', () => {
  execFileSync('node', ['scripts/pack.mjs'], { cwd: ROOT, stdio: 'pipe' });
  const archivePath = path.join(ROOT, 'build-release', 'storage.tar.gz');
  assert.ok(fs.existsSync(archivePath), 'Release-Archiv wurde nicht erzeugt');

  const tarList = execFileSync('tar', ['-tzf', archivePath], { encoding: 'utf8' });
  for (const required of [
    'plugin.json',
    'dist/server.js',
    'dist/client.js',
    'dist/client.css',
    'migrations/001_storage_schema.sql',
    'migrations/002_scope_quotas.sql',
    'migrations/003_unified_spaces_and_locations.sql',
  ]) {
    assert.ok(tarList.includes(required), `Eintrag '${required}' fehlt im Release-Archiv`);
  }
});
