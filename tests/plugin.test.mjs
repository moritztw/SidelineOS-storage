import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const SERVER_BUNDLE_URL = new URL('../dist/server.js', import.meta.url).href;

const BYTES_PER_MIB = 1024 * 1024;
const BYTES_PER_GIB = 1024 * 1024 * 1024;

function computeMd5Etag(buf) {
  return `"${crypto.createHash('md5').update(buf).digest('hex')}"`;
}

function createTestDb() {
  const now = new Date().toISOString();
  const state = {
    policies: new Map([
      [
        'club',
        {
          id: 1,
          scope_type: 'club',
          default_quota_bytes: 25 * BYTES_PER_GIB,
          default_soft_limit_percent: 90,
          default_qualified_node_id: null,
          updated_at: now,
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
          updated_at: now,
        },
      ],
    ]),
    overrides: new Map(),
    cleanupQueue: [],
    jobs: [],
    nextCleanupId: 1,
    nextJobId: 1,
  };

  const db = {
    schemaName: 'plugin_storage',
    state,
    async query(sql, params = []) {
      const norm = sql.replace(/\s+/g, ' ').trim().toUpperCase();

      if (norm.startsWith('SELECT DEFAULT_QUALIFIED_NODE_ID FROM STORAGE_QUOTA_POLICIES')) {
        const clubPolicy = state.policies.get('club');
        return {
          rows: [{ default_qualified_node_id: clubPolicy?.default_qualified_node_id ?? null }],
          rowCount: 1,
        };
      }

      if (norm.startsWith('SELECT ID, SCOPE_TYPE, DEFAULT_QUOTA_BYTES')) {
        const scopeType = String(params[0] ?? 'club');
        const policy = state.policies.get(scopeType);
        return policy ? { rows: [{ ...policy }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }

      if (norm.startsWith('INSERT INTO STORAGE_QUOTA_POLICIES')) {
        const id = Number(params[0]);
        const scopeType = String(params[1]);
        const defaultQuotaBytes =
          params[2] === null || params[2] === undefined ? null : Number(params[2]);
        const policy = {
          id,
          scope_type: scopeType,
          default_quota_bytes: defaultQuotaBytes,
          default_soft_limit_percent: Number(params[3]),
          default_qualified_node_id: params[4] ?? null,
          updated_at: String(params[5] ?? new Date().toISOString()),
        };
        state.policies.set(scopeType, policy);
        return { rows: [], rowCount: 1 };
      }

      if (norm.startsWith('SELECT OWNER_SCOPE, EXPLICIT_UNLIMITED FROM SCOPE_QUOTA_OVERRIDES')) {
        const likePattern = params[0] ? String(params[0]) : null;
        const prefix = likePattern && likePattern.endsWith('%') ? likePattern.slice(0, -1) : null;
        const rows = Array.from(state.overrides.values())
          .filter((r) => r.explicit_unlimited && (!prefix || r.owner_scope.startsWith(prefix)))
          .sort((a, b) => a.owner_scope.localeCompare(b.owner_scope));
        return { rows, rowCount: rows.length };
      }

      if (norm.startsWith('INSERT INTO SCOPE_QUOTA_OVERRIDES')) {
        const ownerScope = String(params[0]);
        state.overrides.set(ownerScope, {
          owner_scope: ownerScope,
          explicit_unlimited: Boolean(params[1]),
          updated_at: String(params[2] ?? new Date().toISOString()),
        });
        return { rows: [], rowCount: 1 };
      }

      if (norm.startsWith('SELECT COUNT(*) AS COUNT FROM CLEANUP_QUEUE WHERE NEXT_RETRY_AT')) {
        const cutoff = new Date(String(params[0])).getTime();
        const count = state.cleanupQueue.filter(
          (r) => new Date(r.next_retry_at).getTime() <= cutoff
        ).length;
        return { rows: [{ count }], rowCount: 1 };
      }

      if (norm.startsWith('SELECT COUNT(*) AS COUNT FROM CLEANUP_QUEUE')) {
        return { rows: [{ count: state.cleanupQueue.length }], rowCount: 1 };
      }

      if (norm.startsWith('SELECT ID, DRIVER_ID, NODE_ID, OBJECT_KEY, ATTEMPTS')) {
        const hasCutoff = norm.includes('WHERE NEXT_RETRY_AT <=');
        const cutoff = hasCutoff ? new Date(String(params[0])).getTime() : Infinity;
        const limit = Number(hasCutoff ? params[1] : params[0]) || 100;
        const rows = state.cleanupQueue
          .filter((r) => new Date(r.next_retry_at).getTime() <= cutoff)
          .sort(
            (a, b) =>
              new Date(a.next_retry_at).getTime() - new Date(b.next_retry_at).getTime() ||
              a.id - b.id
          )
          .slice(0, limit)
          .map((r) => ({ ...r }));
        return { rows, rowCount: rows.length };
      }

      if (norm.startsWith('INSERT INTO CLEANUP_QUEUE')) {
        const isAttemptOne = norm.includes('VALUES ($1, $2, $3, 1, $4, $5)');
        const isAttemptZero = norm.includes('VALUES ($1, $2, $3, 0, NULL, $4)');
        const row = isAttemptOne
          ? {
              id: state.nextCleanupId++,
              driver_id: String(params[0]),
              node_id: String(params[1]),
              object_key: String(params[2]),
              attempts: 1,
              last_error: String(params[3] ?? ''),
              next_retry_at: String(params[4]),
              created_at: new Date().toISOString(),
            }
          : isAttemptZero
            ? {
                id: state.nextCleanupId++,
                driver_id: String(params[0]),
                node_id: String(params[1]),
                object_key: String(params[2]),
                attempts: 0,
                last_error: null,
                next_retry_at: String(params[3]),
                created_at: new Date().toISOString(),
              }
            : {
                id: state.nextCleanupId++,
                driver_id: String(params[0]),
                node_id: String(params[1]),
                object_key: String(params[2]),
                attempts: Number(params[3] ?? 0),
                last_error: params[4] ?? null,
                next_retry_at: String(params[5] ?? new Date().toISOString()),
                created_at: new Date().toISOString(),
              };
        state.cleanupQueue.push(row);
        return { rows: [{ ...row }], rowCount: 1 };
      }

      if (norm.startsWith('DELETE FROM CLEANUP_QUEUE WHERE ID = $1')) {
        const id = Number(params[0]);
        const before = state.cleanupQueue.length;
        state.cleanupQueue = state.cleanupQueue.filter((r) => r.id !== id);
        return { rows: [], rowCount: before - state.cleanupQueue.length };
      }

      if (norm.startsWith('UPDATE CLEANUP_QUEUE')) {
        const id = Number(params[3]);
        const row = state.cleanupQueue.find((r) => r.id === id);
        if (row) {
          row.attempts = Number(params[0]);
          row.last_error = String(params[1] ?? '');
          row.next_retry_at = String(params[2]);
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (norm.startsWith('INSERT INTO STORAGE_JOB_RUNS')) {
        const job = {
          id: state.nextJobId++,
          job_type: params[0],
          owner_scope: params[1] ?? null,
          club_id: params[2] ?? null,
          source_qualified_node_id: params[3] ?? null,
          target_qualified_node_id: params[4] ?? null,
          status: params[5],
          objects_processed: Number(params[6] ?? 0),
          bytes_processed: Number(params[7] ?? 0),
          summary: String(params[8] ?? ''),
          created_at: new Date().toISOString(),
        };
        state.jobs.unshift(job);
        return { rows: [{ ...job }], rowCount: 1 };
      }

      if (norm.startsWith('SELECT ID, JOB_TYPE')) {
        const limit = Number(params[0]) || 25;
        return { rows: state.jobs.slice(0, limit), rowCount: Math.min(limit, state.jobs.length) };
      }

      throw new Error(`Unbehandeltes SQL in Test-DB: ${sql}`);
    },
  };

  return db;
}

function createMockDriver({
  driverId,
  label = `Driver ${driverId}`,
  capabilities = { directPresignedUrls: true, multipartUpload: true },
  nodes = [],
  pageSize = 1000,
  failDeletes = false,
}) {
  const buckets = new Map();
  for (const node of nodes) {
    buckets.set(node.nodeId, new Map());
  }

  let shouldFailDelete = failDeletes;

  const adapter = {
    driverId,
    label,
    capabilities,
    buckets,
    setFailDeletes(val) {
      shouldFailDelete = val;
    },
    putRaw(nodeId, key, content, contentType = 'application/octet-stream') {
      const body = typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content);
      const etag = computeMd5Etag(body);
      if (!buckets.has(nodeId)) buckets.set(nodeId, new Map());
      buckets.get(nodeId).set(key, {
        key,
        body: new Uint8Array(body),
        contentType,
        etag,
        lastModified: new Date().toISOString(),
      });
    },
    async listNodes() {
      return nodes.map((n) => ({ ...n }));
    },
    async healthCheck(nodeId) {
      return {
        ok: true,
        nachricht: nodeId ? `Node ${nodeId} OK` : `Driver ${driverId} OK`,
        latencyMs: 5,
      };
    },
    async statObject({ nodeId, key }) {
      const obj = buckets.get(nodeId)?.get(key);
      if (!obj) return null;
      return {
        key: obj.key,
        size: obj.body.byteLength,
        etag: obj.etag,
        contentType: obj.contentType,
        lastModified: obj.lastModified,
      };
    },
    async listObjects({ nodeId, prefix, cursor, limit }) {
      const store = buckets.get(nodeId);
      if (!store) return { objects: [], isTruncated: false };
      const effectiveLimit = Math.min(limit ?? pageSize, pageSize);
      const matching = Array.from(store.values())
        .filter((o) => o.key.startsWith(prefix))
        .sort((a, b) => a.key.localeCompare(b.key));
      const start = cursor ? Number(cursor) : 0;
      const slice = matching.slice(start, start + effectiveLimit);
      const next = start + slice.length;
      const isTruncated = next < matching.length;
      return {
        objects: slice.map((o) => ({
          key: o.key,
          size: o.body.byteLength,
          etag: o.etag,
          contentType: o.contentType,
          lastModified: o.lastModified,
        })),
        nextCursor: isTruncated ? String(next) : undefined,
        isTruncated,
      };
    },
    async readObjectStream({ nodeId, key }) {
      const obj = buckets.get(nodeId)?.get(key);
      if (!obj) throw new Error(`Objekt nicht gefunden: ${driverId}:${nodeId}/${key}`);
      return {
        body: new Uint8Array(obj.body),
        contentType: obj.contentType,
        size: obj.body.byteLength,
        etag: obj.etag,
      };
    },
    async writeObjectStream({ nodeId, key, body, contentType }) {
      if (!buckets.has(nodeId)) buckets.set(nodeId, new Map());
      const copy = new Uint8Array(body);
      const etag = computeMd5Etag(Buffer.from(copy));
      buckets.get(nodeId).set(key, {
        key,
        body: copy,
        contentType: contentType ?? 'application/octet-stream',
        etag,
        lastModified: new Date().toISOString(),
      });
      return { key, size: copy.byteLength, etag };
    },
    async deleteObject({ nodeId, key }) {
      if (shouldFailDelete) {
        throw new Error(`Transient delete error on ${driverId}:${nodeId}`);
      }
      buckets.get(nodeId)?.delete(key);
    },
  };

  if (capabilities.directPresignedUrls) {
    adapter.presignUpload = async ({ nodeId, key, expiresInSeconds }) => ({
      url: `https://${driverId}.example/${nodeId}/${key}?op=put`,
      key,
      expiresIn: expiresInSeconds,
    });
    adapter.presignDownload = async ({ nodeId, key, expiresInSeconds }) => ({
      url: `https://${driverId}.example/${nodeId}/${key}?op=get`,
      key,
      expiresIn: expiresInSeconds,
    });
  }

  return adapter;
}

function createCoreAdminMock(initialClubs = [], drivers = [], initialUsers = []) {
  const clubMap = new Map();
  for (const club of initialClubs) {
    clubMap.set(club.id, { ...club, speicher: { ...club.speicher } });
  }

  const userMap = new Map();
  for (const user of initialUsers) {
    const key = user.uuid ?? user.userUuid;
    userMap.set(key, { ...user, uuid: key, speicher: { ...user.speicher } });
  }

  let defaultQuota = {
    defaultQuotaBytes: 25 * BYTES_PER_GIB,
    defaultSoftLimitPercent: 90,
    defaultNodeId: 'default',
  };
  let defaultUserQuota = {
    defaultQuotaBytes: 0,
    defaultSoftLimitPercent: 90,
    defaultNodeId: 'default',
  };
  const setDefaultCalls = [];
  const setDefaultUserCalls = [];
  const assignNodeCalls = [];
  const assignUserNodeCalls = [];
  const reconcileCalls = [];
  const reconcileUserCalls = [];

  const recalc = (speicher) => {
    const auslastungProzent =
      speicher.quotaBytes !== null && speicher.quotaBytes > 0
        ? Number(((speicher.usedBytes / speicher.quotaBytes) * 100).toFixed(2))
        : null;
    const isZeroDisabled = speicher.quotaBytes === 0;
    return {
      ...speicher,
      auslastungProzent,
      softLimitErreicht:
        isZeroDisabled || (auslastungProzent !== null && auslastungProzent >= speicher.softLimitPercent),
      hardLimitErreicht:
        isZeroDisabled || (auslastungProzent !== null && auslastungProzent >= 100),
    };
  };

  const driverInfos = drivers.map((d) => ({
    pluginId: `storage-${d.driverId}`,
    driverId: d.driverId,
    label: d.label,
    capabilities: d.capabilities,
  }));

  const coreAdmin = {
    org: {
      async listClubs() {
        return Array.from(clubMap.values()).map((c) => ({ ...c, speicher: { ...c.speicher } }));
      },
    },
    storageQuota: {
      async getClubStorage(clubId) {
        const c = clubMap.get(clubId);
        return c ? { ...c.speicher } : null;
      },
      async setClubQuota(clubId, { quotaBytes, softLimitPercent }) {
        const c = clubMap.get(clubId);
        if (!c) return null;
        c.speicher = recalc({
          ...c.speicher,
          quotaBytes,
          softLimitPercent: softLimitPercent ?? c.speicher.softLimitPercent,
        });
        return { ...c.speicher };
      },
      async reconcileClubUsage(clubId, exactUsedBytes) {
        reconcileCalls.push({ clubId, exactUsedBytes });
        const c = clubMap.get(clubId);
        if (!c) return null;
        c.speicher = recalc({ ...c.speicher, usedBytes: exactUsedBytes });
        return { ...c.speicher };
      },
      async getDefaultQuota() {
        return { ...defaultQuota };
      },
      async setDefaultQuota(params) {
        setDefaultCalls.push({ ...params });
        defaultQuota = { ...params };
        return { ...defaultQuota };
      },
      async listUserStorages() {
        return Array.from(userMap.values()).map((u) => ({
          ...u,
          speicher: { ...recalc(u.speicher) },
        }));
      },
      async getUserStorage(userUuid) {
        const u = userMap.get(userUuid);
        return u ? { ...recalc(u.speicher) } : null;
      },
      async setUserQuota(userUuid, { quotaBytes, softLimitPercent }) {
        const u = userMap.get(userUuid);
        if (!u) return null;
        u.speicher = recalc({
          ...u.speicher,
          quotaBytes,
          softLimitPercent: softLimitPercent ?? u.speicher.softLimitPercent,
        });
        return { ...u.speicher };
      },
      async reconcileUserUsage(userUuid, exactUsedBytes) {
        reconcileUserCalls.push({ userUuid, exactUsedBytes });
        const u = userMap.get(userUuid);
        if (!u) return null;
        u.speicher = recalc({ ...u.speicher, usedBytes: exactUsedBytes });
        return { ...u.speicher };
      },
      async getDefaultUserQuota() {
        return { ...defaultUserQuota };
      },
      async setDefaultUserQuota(params) {
        setDefaultUserCalls.push({ ...params });
        defaultUserQuota = { ...params };
        return { ...defaultUserQuota };
      },
    },
    storageNodes: {
      async getClubNode(clubId) {
        return clubMap.get(clubId)?.speicher.nodeId ?? null;
      },
      async assignClubNode(clubId, nodeId) {
        assignNodeCalls.push({ clubId, nodeId });
        const c = clubMap.get(clubId);
        if (!c) return null;
        c.speicher = recalc({ ...c.speicher, nodeId });
        return { ...c.speicher };
      },
      async getUserNode(userUuid) {
        return userMap.get(userUuid)?.speicher.nodeId ?? null;
      },
      async assignUserNode(userUuid, nodeId) {
        assignUserNodeCalls.push({ userUuid, nodeId });
        const u = userMap.get(userUuid);
        if (!u) return null;
        u.speicher = recalc({ ...u.speicher, nodeId });
        return { ...u.speicher };
      },
    },
    storageDrivers: {
      listDrivers() {
        return driverInfos;
      },
      getDriver(driverId) {
        return drivers.find((d) => d.driverId === driverId) ?? null;
      },
      async listAllNodes() {
        const lists = await Promise.all(drivers.map((d) => d.listNodes()));
        return lists.flat();
      },
    },
  };

  return {
    coreAdmin,
    clubMap,
    userMap,
    setDefaultCalls,
    setDefaultUserCalls,
    assignNodeCalls,
    assignUserNodeCalls,
    reconcileCalls,
    reconcileUserCalls,
  };
}

function createCtx({
  db,
  coreAdmin,
  manifest,
  istSysadmin = true,
  approvedCapabilities = [
    'storage:provider',
    'core:storage-quota-manage',
    'core:storage-nodes-manage',
  ],
}) {
  const capSet = new Set(approvedCapabilities);
  return {
    pluginId: manifest.id,
    manifest,
    db,
    coreAdmin,
    user: {
      uuid: 'u-1',
      benutzername: istSysadmin ? 'sysadmin' : 'member',
      vollerName: istSysadmin ? 'Sys Admin' : 'Club Member',
      email: 'test@sidelineos.local',
      istSysadmin,
      preferredLocale: 'de',
      metadata: {},
      erstelltAm: '2026-01-01T00:00:00.000Z',
    },
    locale: 'de',
    club: null,
    team: null,
    isReadOnly: false,
    clubRolle: null,
    effektiveTeamRolle: null,
    userGroups: [],
    hasPermission: (p) => manifest.permissions.includes(p),
    hasApprovedCapability: (c) => capSet.has(c),
  };
}

function parseUstarEntries(tarGzBuffer) {
  const raw = zlib.gunzipSync(tarGzBuffer);
  const entries = {};
  let offset = 0;
  while (offset + 512 <= raw.length) {
    const header = raw.subarray(offset, offset + 512);
    const isZeroBlock = header.every((b) => b === 0);
    if (isZeroBlock) break;
    const nameEnd = header.indexOf(0, 0);
    const name = header.subarray(0, nameEnd > 0 && nameEnd < 100 ? nameEnd : 100).toString('utf8');
    const sizeOctal = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeOctal, 8) || 0;
    const contentStart = offset + 512;
    entries[name] = raw.subarray(contentStart, contentStart + size);
    const blocks = Math.ceil(size / 512);
    offset = contentStart + blocks * 512;
  }
  return entries;
}

describe('SidelineOS-storage Plugin Testsuite', () => {
  it('1. validiert Manifest, SQL-Migrationen (001 + 002) und gebaute Bundles', async () => {
    const manifestRaw = await fs.readFile(path.join(ROOT_DIR, 'plugin.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw);

    assert.equal(manifest.id, 'storage');
    assert.equal(manifest.sdkVersion, '2.0');
    assert.equal(manifest.minCoreVersion, '0.2.0');
    assert.equal(manifest.license, 'AGPL-3.0');
    assert.equal(manifest.icon, 'hard-drive');
    assert.ok(manifest.kurzbeschreibung && manifest.kurzbeschreibung.length > 10);
    assert.deepEqual(manifest.permissions, [
      'db:plugin-schema',
      'ui:system-panel',
      'storage:provider',
      'core:storage-quota-manage',
      'core:storage-nodes-manage',
    ]);
    assert.equal(manifest.navigation.settingsPanels.length, 2);
    assert.equal(manifest.navigation.settingsPanels[0].id, 'storage-overview');
    assert.equal(manifest.navigation.settingsPanels[0].target, 'system');
    assert.equal(manifest.navigation.settingsPanels[0].group, 'Infrastruktur');
    assert.equal(manifest.navigation.settingsPanels[0].routeSegment, 'storage-overview');
    assert.equal(manifest.navigation.settingsPanels[1].id, 'storage-quotas');
    assert.equal(manifest.navigation.settingsPanels[1].target, 'system');
    assert.equal(manifest.navigation.settingsPanels[1].group, 'Infrastruktur');
    assert.equal(manifest.navigation.settingsPanels[1].routeSegment, 'storage-quotas');

    const [sql001, sql002] = await Promise.all([
      fs.readFile(path.join(ROOT_DIR, 'migrations/001_storage_schema.sql'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'migrations/002_scope_quotas.sql'), 'utf8'),
    ]);
    assert.match(sql001, /CREATE TABLE IF NOT EXISTS storage_quota_policies/);
    assert.match(sql001, /CREATE TABLE IF NOT EXISTS club_quota_overrides/);
    assert.match(sql001, /CREATE TABLE IF NOT EXISTS cleanup_queue/);
    assert.match(sql001, /CREATE TABLE IF NOT EXISTS storage_job_runs/);
    assert.match(sql002, /CREATE TABLE IF NOT EXISTS scope_quota_overrides/);
    assert.match(sql002, /ADD COLUMN IF NOT EXISTS scope_type/);
    assert.match(sql002, /ADD COLUMN IF NOT EXISTS owner_scope/);

    const [serverJs, clientJs, clientCss] = await Promise.all([
      fs.readFile(path.join(ROOT_DIR, 'dist/server.js'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'dist/client.js'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'dist/client.css'), 'utf8'),
    ]);

    assert.ok(serverJs.length > 500);
    assert.ok(clientJs.length > 500);
    assert.match(clientCss, /\[data-sl-plugin="?storage"?\]/);
    assert.doesNotMatch(clientCss, /@layer\s+base\s*\{/);
    assert.doesNotMatch(serverJs, /@aws-sdk/);
  });

  it('2. erzwingt Sysadmin- & Capability-Schutz (403 ohne Sysadmin oder fehlende Capabilities)', async () => {
    const { createStorageBackendPlugin } = await import(SERVER_BUNDLE_URL);
    const plugin = createStorageBackendPlugin();
    const db = createTestDb();
    const { coreAdmin } = createCoreAdminMock();

    // Kein Sysadmin -> 403
    const nonSysadminRes = await plugin.handleRequest(
      { method: 'GET', path: '/status', scope: 'system', params: {}, query: {}, body: null },
      createCtx({ db, coreAdmin, manifest: plugin.manifest, istSysadmin: false })
    );
    assert.equal(nonSysadminRes.status, 403);
    assert.equal(nonSysadminRes.body.code, 'SYSADMIN_REQUIRED');

    // Falscher Scope (club statt system) -> 403
    const wrongScopeRes = await plugin.handleRequest(
      { method: 'GET', path: '/status', scope: 'club', params: {}, query: {}, body: null },
      createCtx({ db, coreAdmin, manifest: plugin.manifest, istSysadmin: true })
    );
    assert.equal(wrongScopeRes.status, 403);

    // Ohne core:storage-quota-manage -> 403 auf PUT /quota-policy & PUT /clubs/:id/quota
    const noQuotaCapCtx = createCtx({
      db,
      coreAdmin,
      manifest: plugin.manifest,
      approvedCapabilities: ['storage:provider', 'core:storage-nodes-manage'],
    });
    const policyDenied = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/quota-policy',
        scope: 'system',
        params: {},
        query: {},
        body: { defaultQuotaGiB: 10 },
      },
      noQuotaCapCtx
    );
    assert.equal(policyDenied.status, 403);
    assert.equal(policyDenied.body.code, 'CAPABILITY_REQUIRED');

    // Ohne core:storage-nodes-manage -> 403 auf PUT /clubs/:id/node & POST /clubs/:id/migrate
    const noNodesCapCtx = createCtx({
      db,
      coreAdmin,
      manifest: plugin.manifest,
      approvedCapabilities: ['storage:provider', 'core:storage-quota-manage'],
    });
    const nodeDenied = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/clubs/club-1/node',
        scope: 'system',
        params: {},
        query: {},
        body: { qualifiedNodeId: 's3:garage-eu-1' },
      },
      noNodesCapCtx
    );
    assert.equal(nodeDenied.status, 403);
    assert.equal(nodeDenied.body.code, 'CAPABILITY_REQUIRED');

    const migrateDenied = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/clubs/club-1/migrate',
        scope: 'system',
        params: {},
        query: {},
        body: { targetQualifiedNodeId: 's3:garage-eu-1' },
      },
      noNodesCapCtx
    );
    assert.equal(migrateDenied.status, 403);
  });

  it('3. verwaltet globale Standard-Quota-Policy, Core-Sync & apply-defaults ohne Überschreiben von explicitUnlimited oder begrenzten Vereinen', async () => {
    const { createStorageBackendPlugin } = await import(SERVER_BUNDLE_URL);
    const plugin = createStorageBackendPlugin();
    const db = createTestDb();

    // club-unlimited als explicitUnlimited markieren (generischer owner_scope)
    db.state.overrides.set('club:club-unlimited', {
      owner_scope: 'club:club-unlimited',
      explicit_unlimited: true,
      updated_at: new Date().toISOString(),
    });

    const { coreAdmin, clubMap, setDefaultCalls } = createCoreAdminMock([
      {
        id: 'club-null-1',
        slug: 'null-1',
        name: 'Null Verein 1',
        speicher: { nodeId: 's3:n1', quotaBytes: null, usedBytes: 1000, softLimitPercent: 90 },
      },
      {
        id: 'club-limited',
        slug: 'limited',
        name: 'Begrenzter Verein',
        speicher: {
          nodeId: 's3:n1',
          quotaBytes: 5 * BYTES_PER_GIB,
          usedBytes: 2000,
          softLimitPercent: 85,
        },
      },
      {
        id: 'club-unlimited',
        slug: 'unlimited',
        name: 'Bewusst Unbegrenzt',
        speicher: { nodeId: 's3:n1', quotaBytes: null, usedBytes: 3000, softLimitPercent: 90 },
      },
    ]);

    const ctx = createCtx({ db, coreAdmin, manifest: plugin.manifest });

    // PUT /quota-policy mit defaultQuotaGiB + Sync an Core setDefaultQuota
    const putRes = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/quota-policy',
        scope: 'system',
        params: {},
        query: {},
        body: {
          defaultQuotaGiB: 40,
          defaultSoftLimitPercent: 85,
          defaultQualifiedNodeId: 's3:garage-eu-1',
        },
      },
      ctx
    );
    assert.equal(putRes.status, 200);
    assert.equal(putRes.body.defaultQuotaBytes, 40 * BYTES_PER_GIB);
    assert.equal(putRes.body.defaultSoftLimitPercent, 85);
    assert.equal(putRes.body.defaultQualifiedNodeId, 's3:garage-eu-1');
    assert.equal(putRes.body.coreSynced, true);
    assert.equal(setDefaultCalls.length, 1);
    assert.equal(setDefaultCalls[0].defaultQuotaBytes, 40 * BYTES_PER_GIB);
    assert.equal(setDefaultCalls[0].defaultNodeId, 's3:garage-eu-1');

    // GET /quota-policy spiegelt Policy + explicitUnlimitedClubIds
    const getRes = await plugin.handleRequest(
      { method: 'GET', path: '/quota-policy', scope: 'system', params: {}, query: {}, body: null },
      ctx
    );
    assert.equal(getRes.status, 200);
    assert.deepEqual(getRes.body.explicitUnlimitedClubIds, ['club-unlimited']);

    // POST /quota-policy/apply-defaults darf NUR club-null-1 setzen
    const applyRes = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/quota-policy/apply-defaults',
        scope: 'system',
        params: {},
        query: {},
        body: { clubIds: ['club-null-1', 'club-limited', 'club-unlimited'] },
      },
      ctx
    );
    assert.equal(applyRes.status, 200);
    assert.deepEqual(applyRes.body.appliedClubIds, ['club-null-1']);
    assert.deepEqual(applyRes.body.skippedAlreadyConfigured, ['club-limited']);
    assert.deepEqual(applyRes.body.skippedExplicitUnlimited, ['club-unlimited']);
    assert.equal(clubMap.get('club-null-1').speicher.quotaBytes, 40 * BYTES_PER_GIB);
    assert.equal(clubMap.get('club-limited').speicher.quotaBytes, 5 * BYTES_PER_GIB);
    assert.equal(clubMap.get('club-unlimited').speicher.quotaBytes, null);
  });

  it('4. verarbeitet PUT /clubs/:clubId/quota mit quotaMiB, quotaGiB, quotaBytes und explicitUnlimited', async () => {
    const { createStorageBackendPlugin } = await import(SERVER_BUNDLE_URL);
    const plugin = createStorageBackendPlugin();
    const db = createTestDb();
    const { coreAdmin, clubMap } = createCoreAdminMock([
      {
        id: 'club-alpha',
        slug: 'alpha',
        name: 'SV Alpha',
        speicher: { nodeId: 's3:n1', quotaBytes: null, usedBytes: 100 * BYTES_PER_MIB, softLimitPercent: 90 },
      },
    ]);
    const ctx = createCtx({ db, coreAdmin, manifest: plugin.manifest });

    // quotaMiB
    let res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/clubs/club-alpha/quota',
        scope: 'system',
        params: {},
        query: {},
        body: { quotaMiB: 500, softLimitPercent: 80 },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(clubMap.get('club-alpha').speicher.quotaBytes, 500 * BYTES_PER_MIB);
    assert.equal(clubMap.get('club-alpha').speicher.softLimitPercent, 80);

    // quotaGiB
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/clubs/club-alpha/quota',
        scope: 'system',
        params: {},
        query: {},
        body: { quotaGiB: 15, softLimitPercent: 90 },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(clubMap.get('club-alpha').speicher.quotaBytes, 15 * BYTES_PER_GIB);

    // quotaBytes
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/clubs/club-alpha/quota',
        scope: 'system',
        params: {},
        query: {},
        body: { quotaBytes: 2 * BYTES_PER_GIB, softLimitPercent: 88 },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(clubMap.get('club-alpha').speicher.quotaBytes, 2 * BYTES_PER_GIB);

    // explicitUnlimited
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/clubs/club-alpha/quota',
        scope: 'system',
        params: {},
        query: {},
        body: { quotaBytes: null, softLimitPercent: 90, explicitUnlimited: true },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.explicitUnlimited, true);
    assert.equal(clubMap.get('club-alpha').speicher.quotaBytes, null);
    assert.equal(db.state.overrides.get('club:club-alpha').explicit_unlimited, true);
  });

  it('5. routet StorageProviderAdapter auf registrierte StorageDriverAdapter inkl. Cleanup-Fallback & processCleanupQueue', async () => {
    const { createStorageBackendPlugin } = await import(SERVER_BUNDLE_URL);
    const s3Driver = createMockDriver({
      driverId: 's3',
      capabilities: { directPresignedUrls: true, multipartUpload: true },
      nodes: [
        {
          driverId: 's3',
          nodeId: 'garage-eu-1',
          qualifiedNodeId: 's3:garage-eu-1',
          label: 'Garage EU 1',
          status: 'ACTIVE',
          isDefault: true,
        },
      ],
    });
    const localMockDriver = createMockDriver({
      driverId: 'local-fs',
      capabilities: { directPresignedUrls: false, multipartUpload: false },
      nodes: [
        {
          driverId: 'local-fs',
          nodeId: 'disk-1',
          qualifiedNodeId: 'local-fs:disk-1',
          label: 'Local Disk',
          status: 'ACTIVE',
          isDefault: false,
        },
      ],
    });

    s3Driver.putRaw('garage-eu-1', 'clubs/c1/test.mp4', 'video-data');

    const db = createTestDb();
    const { coreAdmin } = createCoreAdminMock([], [s3Driver, localMockDriver]);
    const plugin = createStorageBackendPlugin();
    assert.equal(typeof plugin.storageProvider.attachStorageDrivers, 'function');
    plugin.storageProvider.attachStorageDrivers(coreAdmin.storageDrivers, db);

    // Qualifiziertes Routing: s3:garage-eu-1
    const upload = await plugin.storageProvider.presignUpload({
      nodeId: 's3:garage-eu-1',
      key: 'clubs/c1/new.mp4',
      contentType: 'video/mp4',
      expiresInSeconds: 300,
    });
    assert.match(upload.url, /^https:\/\/s3\.example\/garage-eu-1\/clubs\/c1\/new\.mp4/);

    // Nicht-Presign-Driver wirft typisierten Fehler DIRECT_PRESIGN_UNSUPPORTED
    await assert.rejects(
      () =>
        plugin.storageProvider.presignUpload({
          nodeId: 'local-fs:disk-1',
          key: 'clubs/c1/local.mp4',
          expiresInSeconds: 300,
        }),
      (err) => err.code === 'DIRECT_PRESIGN_UNSUPPORTED'
    );

    // deleteObject bei transientem Fehler -> Fallback in cleanup_queue
    s3Driver.setFailDeletes(true);
    await plugin.storageProvider.deleteObject({
      nodeId: 's3:garage-eu-1',
      key: 'clubs/c1/test.mp4',
    });
    assert.equal(db.state.cleanupQueue.length, 1);
    assert.equal(db.state.cleanupQueue[0].driver_id, 's3');
    assert.equal(db.state.cleanupQueue[0].node_id, 'garage-eu-1');
    assert.equal(db.state.cleanupQueue[0].object_key, 'clubs/c1/test.mp4');

    // Fällig setzen & via POST /cleanup-queue/process abarbeiten
    db.state.cleanupQueue[0].next_retry_at = new Date(Date.now() - 10_000).toISOString();
    s3Driver.setFailDeletes(false);

    const ctx = createCtx({ db, coreAdmin, manifest: plugin.manifest });
    const procRes = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/cleanup-queue/process',
        scope: 'system',
        params: {},
        query: {},
        body: {},
      },
      ctx
    );
    assert.equal(procRes.status, 200);
    assert.equal(procRes.body.deleted, 1);
    assert.equal(db.state.cleanupQueue.length, 0);
    assert.equal(s3Driver.buckets.get('garage-eu-1').has('clubs/c1/test.mp4'), false);

    // Aggregierter Health-Check über alle Driver
    const health = await plugin.storageProvider.healthCheck();
    assert.equal(health.ok, true);
    assert.match(health.nachricht, /2 Storage-Driver/);
  });

  it('6. führt exakten paginierten Verbrauchsabgleich über driver.listObjects(...) durch', async () => {
    const { createStorageBackendPlugin } = await import(SERVER_BUNDLE_URL);
    const s3Driver = createMockDriver({
      driverId: 's3',
      pageSize: 2, // Erzwingt 3 Seiten für 5 Objekte
      nodes: [
        {
          driverId: 's3',
          nodeId: 'garage-eu-1',
          qualifiedNodeId: 's3:garage-eu-1',
          label: 'Garage EU 1',
          status: 'ACTIVE',
          isDefault: true,
        },
      ],
    });

    const sizes = [1024, 2048, 4096, 512, 333];
    sizes.forEach((size, idx) => {
      s3Driver.putRaw('garage-eu-1', `clubs/club-pag/file-${idx}.bin`, Buffer.alloc(size, idx + 1));
    });
    // Fremdes Club-Objekt darf nicht mitgezählt werden
    s3Driver.putRaw('garage-eu-1', 'clubs/other-club/ignore.bin', Buffer.alloc(99999, 9));

    const db = createTestDb();
    const { coreAdmin, clubMap, reconcileCalls } = createCoreAdminMock(
      [
        {
          id: 'club-pag',
          slug: 'club-pag',
          name: 'Paginierung FC',
          speicher: {
            nodeId: 's3:garage-eu-1',
            quotaBytes: 10 * BYTES_PER_GIB,
            usedBytes: 0,
            softLimitPercent: 90,
          },
        },
      ],
      [s3Driver]
    );
    const plugin = createStorageBackendPlugin();
    const ctx = createCtx({ db, coreAdmin, manifest: plugin.manifest });

    const res = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/clubs/club-pag/reconcile',
        scope: 'system',
        params: {},
        query: {},
        body: {},
      },
      ctx
    );

    const expectedSum = sizes.reduce((acc, s) => acc + s, 0);
    assert.equal(res.status, 200);
    assert.equal(res.body.objectsCounted, 5);
    assert.equal(res.body.exactUsedBytes, expectedSum);
    assert.equal(reconcileCalls.length, 1);
    assert.equal(reconcileCalls[0].exactUsedBytes, expectedSum);
    assert.equal(clubMap.get('club-pag').speicher.usedBytes, expectedSum);
    assert.equal(db.state.jobs[0].job_type, 'RECONCILE');
    assert.equal(db.state.jobs[0].status, 'SUCCEEDED');
  });

  it('7. führt verifizierte Cross-Driver-Migration (driver-a:node-1 -> driver-b:node-2) durch', async () => {
    const { createStorageBackendPlugin } = await import(SERVER_BUNDLE_URL);
    const driverA = createMockDriver({
      driverId: 'driver-a',
      nodes: [
        {
          driverId: 'driver-a',
          nodeId: 'node-1',
          qualifiedNodeId: 'driver-a:node-1',
          label: 'Driver A Node 1',
          status: 'ACTIVE',
          isDefault: true,
        },
      ],
    });
    const driverB = createMockDriver({
      driverId: 'driver-b',
      capabilities: { directPresignedUrls: false, multipartUpload: false },
      nodes: [
        {
          driverId: 'driver-b',
          nodeId: 'node-2',
          qualifiedNodeId: 'driver-b:node-2',
          label: 'Driver B Node 2',
          status: 'ACTIVE',
          isDefault: false,
        },
        {
          driverId: 'driver-b',
          nodeId: 'node-ro',
          qualifiedNodeId: 'driver-b:node-ro',
          label: 'Driver B Readonly',
          status: 'READONLY',
          isDefault: false,
        },
      ],
    });

    driverA.putRaw('node-1', 'clubs/club-mig/videos/a.mp4', 'payload-video-alpha-12345', 'video/mp4');
    driverA.putRaw('node-1', 'clubs/club-mig/playbooks/b.pdf', 'payload-pdf-beta-67890', 'application/pdf');

    const db = createTestDb();
    const { coreAdmin, clubMap, assignNodeCalls, reconcileCalls } = createCoreAdminMock(
      [
        {
          id: 'club-mig',
          slug: 'club-mig',
          name: 'Migration SV',
          speicher: {
            nodeId: 'driver-a:node-1',
            quotaBytes: 25 * BYTES_PER_GIB,
            usedBytes: 0,
            softLimitPercent: 90,
          },
        },
      ],
      [driverA, driverB]
    );

    const plugin = createStorageBackendPlugin();
    const ctx = createCtx({ db, coreAdmin, manifest: plugin.manifest });

    // Migration auf READONLY-Node muss mit 409 abgelehnt werden
    const readonlyRes = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/clubs/club-mig/migrate',
        scope: 'system',
        params: {},
        query: {},
        body: { targetQualifiedNodeId: 'driver-b:node-ro', cleanupDelayMinutes: 30 },
      },
      ctx
    );
    assert.equal(readonlyRes.status, 409);

    // Cross-Driver-Migration auf ACTIVE target node
    const migRes = await plugin.handleRequest(
      {
        method: 'POST',
        path: '/clubs/club-mig/migrate',
        scope: 'system',
        params: {},
        query: {},
        body: { targetQualifiedNodeId: 'driver-b:node-2', cleanupDelayMinutes: 45 },
      },
      ctx
    );

    assert.equal(migRes.status, 200);
    assert.equal(migRes.body.crossDriver, true);
    assert.equal(migRes.body.sourceQualifiedNodeId, 'driver-a:node-1');
    assert.equal(migRes.body.targetQualifiedNodeId, 'driver-b:node-2');
    assert.equal(migRes.body.objectsMigrated, 2);

    const expectedBytes =
      Buffer.byteLength('payload-video-alpha-12345', 'utf8') +
      Buffer.byteLength('payload-pdf-beta-67890', 'utf8');
    assert.equal(migRes.body.bytesMigrated, expectedBytes);

    // Ziel-Driver besitzt beide Objekte mit identischem Inhalt
    const targetA = await driverB.statObject({ nodeId: 'node-2', key: 'clubs/club-mig/videos/a.mp4' });
    const targetB = await driverB.statObject({ nodeId: 'node-2', key: 'clubs/club-mig/playbooks/b.pdf' });
    assert.ok(targetA && targetB);
    assert.equal(targetA.size + targetB.size, expectedBytes);

    // Atomares assignClubNode + reconcileClubUsage
    assert.equal(assignNodeCalls.length, 1);
    assert.equal(assignNodeCalls[0].nodeId, 'driver-b:node-2');
    assert.equal(clubMap.get('club-mig').speicher.nodeId, 'driver-b:node-2');
    assert.equal(reconcileCalls.length, 1);
    assert.equal(reconcileCalls[0].exactUsedBytes, expectedBytes);

    // Cleanup-Queue-Einträge zeigen korrekt auf Quell-Driver `driver-a` & `node-1`
    assert.equal(db.state.cleanupQueue.length, 2);
    for (const item of db.state.cleanupQueue) {
      assert.equal(item.driver_id, 'driver-a');
      assert.equal(item.node_id, 'node-1');
    }

    // Job-Log erfasst MIGRATE SUCCEEDED
    assert.equal(db.state.jobs[0].job_type, 'MIGRATE');
    assert.equal(db.state.jobs[0].status, 'SUCCEEDED');
    assert.equal(db.state.jobs[0].source_qualified_node_id, 'driver-a:node-1');
    assert.equal(db.state.jobs[0].target_qualified_node_id, 'driver-b:node-2');
  });

  it('8. pack.mjs erzeugt valides USTAR-Archiv storage.tar.gz inkl. .sha256, Assets und Migrationen', async () => {
    const { packPlugin } = await import(new URL('../scripts/pack.mjs', import.meta.url).href);
    const result = await packPlugin();

    assert.equal(result.bundleName, 'storage.tar.gz');
    assert.match(result.sha256, /^[a-f0-9]{64}$/);

    const releaseDir = path.join(ROOT_DIR, 'build-release');
    const [tarGz, shaFile, copiedManifest] = await Promise.all([
      fs.readFile(path.join(releaseDir, 'storage.tar.gz')),
      fs.readFile(path.join(releaseDir, 'storage.tar.gz.sha256'), 'utf8'),
      fs.readFile(path.join(releaseDir, 'plugin.json'), 'utf8'),
    ]);

    const actualHash = crypto.createHash('sha256').update(tarGz).digest('hex');
    assert.equal(actualHash, result.sha256);
    assert.equal(shaFile.trim(), `${actualHash}  storage.tar.gz`);
    assert.equal(JSON.parse(copiedManifest).id, 'storage');

    const entries = parseUstarEntries(tarGz);
    assert.ok(entries['plugin.json'], 'plugin.json fehlt im Archiv');
    assert.ok(entries['dist/client.js'], 'dist/client.js fehlt im Archiv');
    assert.ok(entries['dist/client.css'], 'dist/client.css fehlt im Archiv');
    assert.ok(entries['dist/server.js'], 'dist/server.js fehlt im Archiv');
    assert.ok(
      entries['migrations/001_storage_schema.sql'],
      'migrations/001_storage_schema.sql fehlt im Archiv'
    );
    assert.ok(
      entries['migrations/002_scope_quotas.sql'],
      'migrations/002_scope_quotas.sql fehlt im Archiv'
    );
  });

  it('9. normalisiert verschachtelte Core-Antworten (/api/v2/admin/system/clubs-storage mit speicher-Objekt)', async () => {
    const { build } = await import('esbuild');
    const bundled = await build({
      entryPoints: [path.join(ROOT_DIR, 'src/services/apiClient.ts')],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      target: ['node22'],
    });
    const code = bundled.outputFiles[0].text;
    const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      assert.equal(url, '/api/v2/admin/system/clubs-storage');
      return new Response(
        JSON.stringify({
          defaultQuota: { defaultQuotaBytes: 25 * BYTES_PER_GIB, defaultSoftLimitPercent: 90 },
          clubs: [
            {
              id: 'club-moritz',
              slug: 'moritz-vereine',
              name: 'Moritz Vereine',
              speicher: {
                nodeId: 's3:r2-archive',
                quotaBytes: 25 * BYTES_PER_GIB,
                usedBytes: 13_002_342,
                softLimitPercent: 90,
                auslastungProzent: 0.05,
                softLimitErreicht: false,
                hardLimitErreicht: false,
              },
            },
            {
              id: 'club-null',
              slug: 'kein-limit',
              name: 'Ohne Limit',
              speicher: {
                nodeId: 's3:r2-archive',
                quotaBytes: null,
                usedBytes: 0,
                softLimitPercent: 90,
                auslastungProzent: null,
                softLimitErreicht: false,
                hardLimitErreicht: false,
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const api = mod.createStorageApiClient(async () => new Response('{}', { status: 404 }));
      const clubs = await api.listClubsStorage();

      assert.equal(clubs.length, 2);
      assert.equal(clubs[0].nodeId, 's3:r2-archive');
      assert.equal(clubs[0].quotaBytes, 25 * BYTES_PER_GIB);
      assert.equal(clubs[0].usedBytes, 13_002_342);
      assert.equal(clubs[0].softLimitPercent, 90);
      assert.equal(clubs[0].auslastungProzent, 0.05);
      assert.equal(clubs[0].softLimitErreicht, false);
      assert.equal(clubs[0].hardLimitErreicht, false);

      assert.equal(clubs[1].quotaBytes, null);
      assert.equal(clubs[1].auslastungProzent, null);
      assert.equal(clubs[1].nodeId, 's3:r2-archive');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
  it('10. erzwingt Tailwind CSS v4 Plugin-Scoping ([data-sl-plugin="storage"]) ohne Core-Token-Leaks', async () => {
    const clientCss = await fs.readFile(path.join(ROOT_DIR, 'dist/client.css'), 'utf8');

    assert.match(clientCss, /\[data-sl-plugin="?storage"?\]/);
    assert.doesNotMatch(clientCss, /@layer\s+base\s*\{/);
    assert.doesNotMatch(clientCss, /:root\s*\{[^}]*--sl-/);
    assert.match(clientCss, /var\(--sl-bg-surface\)/);
    assert.match(clientCss, /var\(--sl-accent\)/);
  });

  it('11. verwaltet globale Benutzer-Standard-Quota-Policy (0 MB Standard -> 500 MiB -> Unbegrenzt -> 0 MB)', async () => {
    const { createStorageBackendPlugin } = await import(SERVER_BUNDLE_URL);
    const plugin = createStorageBackendPlugin();
    const db = createTestDb();
    const { coreAdmin, setDefaultUserCalls } = createCoreAdminMock();
    const ctx = createCtx({ db, coreAdmin, manifest: plugin.manifest });

    // Initialwert laut Migration 002: 0 Bytes (deaktiviert)
    let res = await plugin.handleRequest(
      { method: 'GET', path: '/user-quota-policy', scope: 'system', params: {}, query: {}, body: null },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.defaultQuotaBytes, 0);
    assert.equal(res.body.defaultSoftLimitPercent, 90);

    // Auf 500 MiB anheben
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/user-quota-policy',
        scope: 'system',
        params: {},
        query: {},
        body: { defaultQuotaMiB: 500, defaultSoftLimitPercent: 85, defaultQualifiedNodeId: 's3:garage-eu-1' },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.defaultQuotaBytes, 500 * BYTES_PER_MIB);
    assert.equal(res.body.defaultSoftLimitPercent, 85);
    assert.equal(res.body.coreSynced, true);
    assert.equal(setDefaultUserCalls.length, 1);
    assert.equal(setDefaultUserCalls[0].defaultQuotaBytes, 500 * BYTES_PER_MIB);

    // Auf bewusst unbegrenzt (null) setzen
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/user-quota-policy',
        scope: 'system',
        params: {},
        query: {},
        body: { defaultQuotaBytes: null, defaultSoftLimitPercent: 90 },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.defaultQuotaBytes, null);
    assert.equal(setDefaultUserCalls[1].defaultQuotaBytes, null);

    // Wieder auf 0 Bytes (gesperrt) setzen
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: '/user-quota-policy',
        scope: 'system',
        params: {},
        query: {},
        body: { defaultQuotaBytes: 0, defaultSoftLimitPercent: 90 },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.defaultQuotaBytes, 0);
    assert.equal(setDefaultUserCalls[2].defaultQuotaBytes, 0);
  });

  it('12. verwaltet Benutzer-Speicherpools (Liste, UUID-Validierung, 0/MiB/Unbegrenzt, Node-Zuweisung & paginiertes Reconcile)', async () => {
    const { createStorageBackendPlugin } = await import(SERVER_BUNDLE_URL);
    const userUuid = '11111111-1111-4111-8111-111111111111';
    const otherUuid = '22222222-2222-4222-8222-222222222222';

    const s3Driver = createMockDriver({
      driverId: 's3',
      pageSize: 2,
      nodes: [
        {
          driverId: 's3',
          nodeId: 'garage-eu-1',
          qualifiedNodeId: 's3:garage-eu-1',
          label: 'Garage EU 1',
          status: 'ACTIVE',
          isDefault: true,
        },
        {
          driverId: 's3',
          nodeId: 'r2-archive',
          qualifiedNodeId: 's3:r2-archive',
          label: 'R2 Archive',
          status: 'ACTIVE',
          isDefault: false,
        },
      ],
    });

    const userSizes = [1000, 2500, 500];
    userSizes.forEach((size, idx) => {
      s3Driver.putRaw('garage-eu-1', `users/${userUuid}/clip-${idx}.mp4`, Buffer.alloc(size, idx + 1));
    });
    // Fremde Scopes dürfen nicht mitgezählt werden
    s3Driver.putRaw('garage-eu-1', `users/${otherUuid}/other.mp4`, Buffer.alloc(99999, 7));
    s3Driver.putRaw('garage-eu-1', 'clubs/club-1/team.mp4', Buffer.alloc(88888, 8));

    const db = createTestDb();
    const { coreAdmin, userMap, assignUserNodeCalls, reconcileUserCalls } = createCoreAdminMock(
      [],
      [s3Driver],
      [
        {
          uuid: userUuid,
          benutzername: 'coach.anna',
          vollerName: 'Anna Trainerin',
          email: 'anna@example.org',
          speicher: { nodeId: 's3:garage-eu-1', quotaBytes: 0, usedBytes: 0, softLimitPercent: 90 },
        },
      ]
    );

    const plugin = createStorageBackendPlugin();
    const ctx = createCtx({ db, coreAdmin, manifest: plugin.manifest });

    // Ungültige UUID wird mit 400 INVALID_USER_UUID abgewiesen
    const badUuidRes = await plugin.handleRequest(
      {
        method: 'GET',
        path: '/users/not-a-uuid/storage',
        scope: 'system',
        params: {},
        query: {},
        body: null,
      },
      ctx
    );
    assert.equal(badUuidRes.status, 400);
    assert.equal(badUuidRes.body.code, 'INVALID_USER_UUID');

    // GET /users liefert Benutzerliste + explicitUnlimited-Markierung
    let res = await plugin.handleRequest(
      { method: 'GET', path: '/users', scope: 'system', params: {}, query: {}, body: null },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.users.length, 1);
    assert.equal(res.body.users[0].uuid, userUuid);
    assert.equal(res.body.users[0].quotaBytes, 0);

    // PUT /users/:uuid/quota auf 250 MiB
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: `/users/${userUuid}/quota`,
        scope: 'system',
        params: {},
        query: {},
        body: { quotaMiB: 250, softLimitPercent: 85 },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(userMap.get(userUuid).speicher.quotaBytes, 250 * BYTES_PER_MIB);

    // PUT /users/:uuid/quota auf explicitUnlimited
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: `/users/${userUuid}/quota`,
        scope: 'system',
        params: {},
        query: {},
        body: { quotaBytes: null, softLimitPercent: 90, explicitUnlimited: true },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.explicitUnlimited, true);
    assert.equal(db.state.overrides.get(`user:${userUuid}`).explicit_unlimited, true);

    // PUT /users/:uuid/quota wieder auf 0 (gesperrt) setzt explicitUnlimited zurück
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: `/users/${userUuid}/quota`,
        scope: 'system',
        params: {},
        query: {},
        body: { quotaBytes: 0, softLimitPercent: 90 },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(userMap.get(userUuid).speicher.quotaBytes, 0);
    assert.equal(db.state.overrides.get(`user:${userUuid}`).explicit_unlimited, false);

    // POST /users/:uuid/reconcile zählt exakt 3 Objekte unter users/<uuid>/
    res = await plugin.handleRequest(
      {
        method: 'POST',
        path: `/users/${userUuid}/reconcile`,
        scope: 'system',
        params: {},
        query: {},
        body: {},
      },
      ctx
    );
    const expectedBytes = userSizes.reduce((a, b) => a + b, 0);
    assert.equal(res.status, 200);
    assert.equal(res.body.ownerScope, `user:${userUuid}`);
    assert.equal(res.body.objectsCounted, 3);
    assert.equal(res.body.exactUsedBytes, expectedBytes);
    assert.equal(reconcileUserCalls.length, 1);
    assert.equal(reconcileUserCalls[0].exactUsedBytes, expectedBytes);
    assert.equal(db.state.jobs[0].job_type, 'RECONCILE');
    assert.equal(db.state.jobs[0].owner_scope, `user:${userUuid}`);
    assert.equal(db.state.jobs[0].club_id, null);

    // PUT /users/:uuid/node weist Ziel-Node direkt zu
    res = await plugin.handleRequest(
      {
        method: 'PUT',
        path: `/users/${userUuid}/node`,
        scope: 'system',
        params: {},
        query: {},
        body: { qualifiedNodeId: 's3:r2-archive' },
      },
      ctx
    );
    assert.equal(res.status, 200);
    assert.equal(assignUserNodeCalls.length, 1);
    assert.equal(assignUserNodeCalls[0].nodeId, 's3:r2-archive');
    assert.equal(userMap.get(userUuid).speicher.nodeId, 's3:r2-archive');
  });

  it('13. führt verifizierte Cross-Driver-Migration für Benutzer-Speicherpools durch', async () => {
    const { createStorageBackendPlugin } = await import(SERVER_BUNDLE_URL);
    const userUuid = '33333333-3333-4333-8333-333333333333';

    const driverA = createMockDriver({
      driverId: 'driver-a',
      nodes: [
        {
          driverId: 'driver-a',
          nodeId: 'node-1',
          qualifiedNodeId: 'driver-a:node-1',
          label: 'Driver A Node 1',
          status: 'ACTIVE',
          isDefault: true,
        },
      ],
    });
    const driverB = createMockDriver({
      driverId: 'driver-b',
      nodes: [
        {
          driverId: 'driver-b',
          nodeId: 'node-2',
          qualifiedNodeId: 'driver-b:node-2',
          label: 'Driver B Node 2',
          status: 'ACTIVE',
          isDefault: false,
        },
      ],
    });

    driverA.putRaw('node-1', `users/${userUuid}/notes/drill.pdf`, 'user-drill-payload-123', 'application/pdf');
    driverA.putRaw('node-1', `users/${userUuid}/clips/cut.mp4`, 'user-video-payload-456789', 'video/mp4');

    const db = createTestDb();
    const { coreAdmin, userMap, assignUserNodeCalls, reconcileUserCalls } = createCoreAdminMock(
      [],
      [driverA, driverB],
      [
        {
          uuid: userUuid,
          benutzername: 'scout.max',
          vollerName: 'Max Scout',
          email: 'max@example.org',
          speicher: {
            nodeId: 'driver-a:node-1',
            quotaBytes: 5 * BYTES_PER_GIB,
            usedBytes: 0,
            softLimitPercent: 90,
          },
        },
      ]
    );

    const plugin = createStorageBackendPlugin();
    const ctx = createCtx({ db, coreAdmin, manifest: plugin.manifest });

    const migRes = await plugin.handleRequest(
      {
        method: 'POST',
        path: `/users/${userUuid}/migrate`,
        scope: 'system',
        params: {},
        query: {},
        body: { targetQualifiedNodeId: 'driver-b:node-2', cleanupDelayMinutes: 30 },
      },
      ctx
    );

    const expectedBytes =
      Buffer.byteLength('user-drill-payload-123', 'utf8') +
      Buffer.byteLength('user-video-payload-456789', 'utf8');

    assert.equal(migRes.status, 200);
    assert.equal(migRes.body.ownerScope, `user:${userUuid}`);
    assert.equal(migRes.body.userUuid, userUuid);
    assert.equal(migRes.body.crossDriver, true);
    assert.equal(migRes.body.objectsMigrated, 2);
    assert.equal(migRes.body.bytesMigrated, expectedBytes);

    const targetPdf = await driverB.statObject({ nodeId: 'node-2', key: `users/${userUuid}/notes/drill.pdf` });
    const targetMp4 = await driverB.statObject({ nodeId: 'node-2', key: `users/${userUuid}/clips/cut.mp4` });
    assert.ok(targetPdf && targetMp4);
    assert.equal(targetPdf.size + targetMp4.size, expectedBytes);

    assert.equal(assignUserNodeCalls.length, 1);
    assert.equal(assignUserNodeCalls[0].nodeId, 'driver-b:node-2');
    assert.equal(userMap.get(userUuid).speicher.nodeId, 'driver-b:node-2');
    assert.equal(reconcileUserCalls.length, 1);
    assert.equal(reconcileUserCalls[0].exactUsedBytes, expectedBytes);

    assert.equal(db.state.cleanupQueue.length, 2);
    for (const item of db.state.cleanupQueue) {
      assert.equal(item.driver_id, 'driver-a');
      assert.equal(item.node_id, 'node-1');
      assert.match(item.object_key, new RegExp(`^users/${userUuid}/`));
    }

    assert.equal(db.state.jobs[0].job_type, 'MIGRATE');
    assert.equal(db.state.jobs[0].owner_scope, `user:${userUuid}`);
    assert.equal(db.state.jobs[0].club_id, null);
    assert.equal(db.state.jobs[0].status, 'SUCCEEDED');
  });
});

