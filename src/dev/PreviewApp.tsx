import type {
  BenutzerKonto,
  CoreStorageDefaultQuota,
  PluginBackendKontext,
  PluginCoreAdminScope,
  PluginDbScope,
  PluginSelfServiceStorageScope,
  PrivilegiertePluginPermission,
  RegisteredStorageDriverInfo,
  SpaceDepth,
  SpaceKind,
  SpaceKontext,
  SpaceLockInfo,
  SpaceSpeicherStatus,
  SpaceStatus,
  SpaceStorageMode,
  StorageDriverAdapter,
  StorageDriverConfigField,
  StorageDriverNodeDescriptor,
  StorageNodeOwnerScope,
  UnterstuetzteSprache,
  UserSpeicherUebersichtEintrag,
} from '@sidelineos/plugin-sdk';
import {
  Building2,
  Database,
  FolderTree,
  Gauge,
  HardDrive,
  Lock,
  Moon,
  PlugZap,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { StorageSettingsPanels } from '../components/StorageSettingsPanels';
import { manifest } from '../manifest';
import { createStorageBackendPlugin } from '../server';
import { BYTES_PER_GIB, BYTES_PER_MIB } from '../services/validation';
import type { StorageJobType, StoragePoolKind } from '../types/storage';

interface StoredObject {
  key: string;
  body: Uint8Array;
  contentType: string;
  etag: string;
  lastModified: string;
}

interface PreviewLocationRow {
  object_key: string;
  owner_scope: string;
  qualified_node_id: string;
  pool_kind: StoragePoolKind;
  plugin_id: string | null;
  entity_uri: string | null;
  size_bytes: number;
  etag: string | null;
  updated_at: string;
}

interface PreviewDbState {
  policies: Map<
    string,
    {
      id: number;
      scope_type: 'space' | 'user';
      default_quota_bytes: number | null;
      default_soft_limit_percent: number;
      default_qualified_node_id: string | null;
      updated_at: string;
    }
  >;
  overrides: Map<string, { owner_scope: string; explicit_unlimited: boolean; updated_at: string }>;
  locations: Map<string, PreviewLocationRow>;
  cleanupQueue: Array<{
    id: number;
    driver_id: string;
    node_id: string;
    object_key: string;
    attempts: number;
    last_error: string | null;
    next_retry_at: string;
    created_at: string;
  }>;
  jobs: Array<{
    id: number;
    job_type: StorageJobType;
    owner_scope: string | null;
    space_id: string | null;
    source_qualified_node_id: string | null;
    target_qualified_node_id: string | null;
    status: 'SUCCEEDED' | 'FAILED';
    objects_processed: number;
    bytes_processed: number;
    summary: string;
    created_at: string;
  }>;
  nextCleanupId: number;
  nextJobId: number;
}

function makeFakeBytes(size: number, seed: number): Uint8Array {
  const buf = new Uint8Array(Math.max(1, size));
  buf.fill(seed & 0xff);
  return buf;
}

function computeSimpleEtag(body: Uint8Array): string {
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(body.byteLength / 64));
  for (let i = 0; i < body.byteLength; i += step) {
    hash ^= body[i];
    hash = Math.imul(hash, 16777619);
  }
  return `"${(hash >>> 0).toString(16).padStart(8, '0')}${body.byteLength.toString(16).padStart(8, '0')}"`;
}

function createInMemoryPluginDb(initialLocations: PreviewLocationRow[]): PluginDbScope {
  const nowIso = new Date().toISOString();
  const state: PreviewDbState = {
    policies: new Map([
      [
        'space',
        {
          id: 1,
          scope_type: 'space',
          default_quota_bytes: 25 * BYTES_PER_GIB,
          default_soft_limit_percent: 90,
          default_qualified_node_id: 's3:garage-eu-1',
          updated_at: nowIso,
        },
      ],
      [
        'user',
        {
          id: 2,
          scope_type: 'user',
          default_quota_bytes: 0,
          default_soft_limit_percent: 90,
          default_qualified_node_id: 's3:garage-eu-1',
          updated_at: nowIso,
        },
      ],
    ]),
    overrides: new Map([
      [
        'space:space-eintracht-akademie',
        {
          owner_scope: 'space:space-eintracht-akademie',
          explicit_unlimited: true,
          updated_at: nowIso,
        },
      ],
      [
        'user:55555555-5555-4555-8555-555555555555',
        {
          owner_scope: 'user:55555555-5555-4555-8555-555555555555',
          explicit_unlimited: true,
          updated_at: nowIso,
        },
      ],
    ]),
    locations: new Map(initialLocations.map((row) => [row.object_key, row])),
    cleanupQueue: [
      {
        id: 1,
        driver_id: 's3',
        node_id: 'garage-eu-1',
        object_key: 'spaces/space-tsv-bergkirchen/video/spiel-04-raw.mp4',
        attempts: 1,
        last_error: 'Transient 503 SlowDown beim S3-Endpoint',
        next_retry_at: new Date(Date.now() - 120_000).toISOString(),
        created_at: new Date(Date.now() - 900_000).toISOString(),
      },
      {
        id: 2,
        driver_id: 'vault',
        node_id: 'archive-de-1',
        object_key: 'spaces/space-fc-isartal/video/saison-2024-cut.mp4',
        attempts: 0,
        last_error: null,
        next_retry_at: new Date(Date.now() + 45 * 60_000).toISOString(),
        created_at: new Date(Date.now() - 300_000).toISOString(),
      },
    ],
    jobs: [
      {
        id: 1,
        job_type: 'RECONCILE',
        owner_scope: 'space:space-tsv-bergkirchen',
        space_id: 'space-tsv-bergkirchen',
        source_qualified_node_id: 's3:garage-eu-1',
        target_qualified_node_id: null,
        status: 'SUCCEEDED',
        objects_processed: 5,
        bytes_processed: 1_965_000,
        summary: 'Multi-Pool-Abgleich: 3 System-Objekte, 2 BYO-Objekte verifiziert.',
        created_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
      },
      {
        id: 2,
        job_type: 'MIGRATE_OBJECTS',
        owner_scope: 'space:space-tsv-bergkirchen',
        space_id: 'space-tsv-bergkirchen',
        source_qualified_node_id: 's3:garage-eu-1',
        target_qualified_node_id: 's3:byo-tsv-archive',
        status: 'SUCCEEDED',
        objects_processed: 1,
        bytes_processed: 540_000,
        summary: 'Spieltag 01 ins Vereins-Archiv (BYO) ausgelagert (-540 KB System-Quota).',
        created_at: new Date(Date.now() - 55 * 60_000).toISOString(),
      },
    ],
    nextCleanupId: 3,
    nextJobId: 3,
  };

  return {
    schemaName: 'plugin_storage',
    async query<T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<{ rows: T[]; rowCount: number }> {
      const normalized = sql.replace(/\s+/g, ' ').trim().toUpperCase();

      // ---- Policies ----
      if (normalized.startsWith('SELECT DEFAULT_QUALIFIED_NODE_ID FROM STORAGE_QUOTA_POLICIES')) {
        const spacePolicy = state.policies.get('space');
        return {
          rows: [{ default_qualified_node_id: spacePolicy?.default_qualified_node_id ?? null }] as T[],
          rowCount: 1,
        };
      }

      if (normalized.startsWith('SELECT ID, SCOPE_TYPE, DEFAULT_QUOTA_BYTES')) {
        const scopeType = String(params[0] ?? 'space');
        const row = state.policies.get(scopeType);
        return { rows: row ? ([{ ...row }] as T[]) : [], rowCount: row ? 1 : 0 };
      }

      if (normalized.startsWith('INSERT INTO STORAGE_QUOTA_POLICIES')) {
        const scopeType = (params[1] === 'user' ? 'user' : 'space') as 'space' | 'user';
        state.policies.set(scopeType, {
          id: Number(params[0]),
          scope_type: scopeType,
          default_quota_bytes:
            params[2] === null || params[2] === undefined ? null : Number(params[2]),
          default_soft_limit_percent: Number(params[3]),
          default_qualified_node_id: (params[4] as string | null) ?? null,
          updated_at: String(params[5] ?? new Date().toISOString()),
        });
        return { rows: [], rowCount: 1 };
      }

      // ---- Overrides ----
      if (normalized.startsWith('SELECT OWNER_SCOPE, EXPLICIT_UNLIMITED FROM SCOPE_QUOTA_OVERRIDES')) {
        const likePattern = typeof params[0] === 'string' ? params[0] : null;
        const prefix = likePattern?.endsWith('%') ? likePattern.slice(0, -1) : null;
        const rows = Array.from(state.overrides.values())
          .filter((r) => r.explicit_unlimited && (!prefix || r.owner_scope.startsWith(prefix)))
          .sort((a, b) => a.owner_scope.localeCompare(b.owner_scope));
        return { rows: rows as T[], rowCount: rows.length };
      }

      if (normalized.startsWith('INSERT INTO SCOPE_QUOTA_OVERRIDES')) {
        const ownerScope = String(params[0]);
        state.overrides.set(ownerScope, {
          owner_scope: ownerScope,
          explicit_unlimited: Boolean(params[1]),
          updated_at: String(params[2] ?? new Date().toISOString()),
        });
        return { rows: [], rowCount: 1 };
      }

      // ---- Object Locations ----
      if (normalized.startsWith('INSERT INTO STORAGE_OBJECT_LOCATIONS')) {
        const row: PreviewLocationRow = {
          object_key: String(params[0]),
          owner_scope: String(params[1]),
          qualified_node_id: String(params[2]),
          pool_kind: String(params[3]) as StoragePoolKind,
          plugin_id: (params[4] as string | null) ?? null,
          entity_uri: (params[5] as string | null) ?? null,
          size_bytes: Number(params[6] ?? 0),
          etag: (params[7] as string | null) ?? null,
          updated_at: String(params[8] ?? new Date().toISOString()),
        };
        const prev = state.locations.get(row.object_key);
        state.locations.set(row.object_key, {
          ...row,
          plugin_id: row.plugin_id ?? prev?.plugin_id ?? null,
          entity_uri: row.entity_uri ?? prev?.entity_uri ?? null,
          etag: row.etag ?? prev?.etag ?? null,
        });
        return { rows: [], rowCount: 1 };
      }

      if (normalized.startsWith('DELETE FROM STORAGE_OBJECT_LOCATIONS WHERE OBJECT_KEY = $1')) {
        const key = String(params[0]);
        const existed = state.locations.delete(key);
        return { rows: [], rowCount: existed ? 1 : 0 };
      }

      if (normalized.startsWith('DELETE FROM STORAGE_OBJECT_LOCATIONS WHERE OWNER_SCOPE = $1')) {
        const ownerScope = String(params[0]);
        const nodeId = normalized.includes('QUALIFIED_NODE_ID = $2') ? String(params[1]) : null;
        let removed = 0;
        for (const [key, row] of state.locations.entries()) {
          if (row.owner_scope === ownerScope && (!nodeId || row.qualified_node_id === nodeId)) {
            state.locations.delete(key);
            removed += 1;
          }
        }
        return { rows: [], rowCount: removed };
      }

      if (normalized.startsWith('SELECT COUNT(*) AS COUNT FROM STORAGE_OBJECT_LOCATIONS')) {
        const ownerScope = String(params[0]);
        const nodeId = String(params[1]);
        const count = Array.from(state.locations.values()).filter(
          (r) => r.owner_scope === ownerScope && r.qualified_node_id === nodeId
        ).length;
        return { rows: [{ count }] as T[], rowCount: 1 };
      }

      if (
        normalized.startsWith(
          'SELECT QUALIFIED_NODE_ID, POOL_KIND, COUNT(*) AS OBJECTS_COUNT'
        )
      ) {
        const ownerScope = String(params[0]);
        const grouped = new Map<
          string,
          { qualified_node_id: string; pool_kind: StoragePoolKind; objects_count: number; tracked_bytes: number }
        >();
        for (const row of state.locations.values()) {
          if (row.owner_scope !== ownerScope) continue;
          const mapKey = `${row.qualified_node_id}|${row.pool_kind}`;
          const existing = grouped.get(mapKey) ?? {
            qualified_node_id: row.qualified_node_id,
            pool_kind: row.pool_kind,
            objects_count: 0,
            tracked_bytes: 0,
          };
          existing.objects_count += 1;
          existing.tracked_bytes += row.size_bytes;
          grouped.set(mapKey, existing);
        }
        const rows = Array.from(grouped.values());
        return { rows: rows as T[], rowCount: rows.length };
      }

      if (normalized.startsWith('SELECT OBJECT_KEY, OWNER_SCOPE, QUALIFIED_NODE_ID')) {
        if (normalized.includes('WHERE OBJECT_KEY = $1')) {
          const row = state.locations.get(String(params[0]));
          return { rows: row ? ([{ ...row }] as T[]) : [], rowCount: row ? 1 : 0 };
        }
        if (normalized.includes('WHERE OBJECT_KEY = ANY($1)')) {
          const keys = new Set(Array.isArray(params[0]) ? params[0].map(String) : []);
          const rows = Array.from(state.locations.values()).filter((r) => keys.has(r.object_key));
          return { rows: rows as T[], rowCount: rows.length };
        }

        // Dynamische WHERE-Filter für listObjectLocations
        let rows = Array.from(state.locations.values());
        const ownerScope = String(params[0]);
        rows = rows.filter((r) => r.owner_scope === ownerScope);

        let pIdx = 1;
        if (normalized.includes('QUALIFIED_NODE_ID = $')) {
          const v = String(params[pIdx++]);
          rows = rows.filter((r) => r.qualified_node_id === v);
        }
        if (normalized.includes('PLUGIN_ID = $')) {
          const v = String(params[pIdx++]);
          rows = rows.filter((r) => r.plugin_id === v);
        }
        if (normalized.includes('ENTITY_URI = $')) {
          const v = String(params[pIdx++]);
          rows = rows.filter((r) => r.entity_uri === v);
        }
        if (normalized.includes('OBJECT_KEY LIKE $')) {
          const pattern = String(params[pIdx++]);
          const prefix = pattern.endsWith('%') ? pattern.slice(0, -1) : pattern;
          rows = rows.filter((r) => r.object_key.startsWith(prefix));
        }
        if (normalized.includes('LOWER(OBJECT_KEY) LIKE $')) {
          const pattern = String(params[pIdx++]).replace(/^%|%$/g, '').toLowerCase();
          rows = rows.filter(
            (r) =>
              r.object_key.toLowerCase().includes(pattern) ||
              (r.plugin_id ?? '').toLowerCase().includes(pattern) ||
              (r.entity_uri ?? '').toLowerCase().includes(pattern)
          );
        }
        const limit = Number(params[pIdx] ?? 500) || 500;
        rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.object_key.localeCompare(b.object_key));
        const sliced = rows.slice(0, limit);
        return { rows: sliced as T[], rowCount: sliced.length };
      }

      // ---- Cleanup Queue ----
      if (normalized.startsWith('SELECT COUNT(*) AS COUNT FROM CLEANUP_QUEUE WHERE NEXT_RETRY_AT')) {
        const cutoff = new Date(String(params[0])).getTime();
        const count = state.cleanupQueue.filter(
          (row) => new Date(row.next_retry_at).getTime() <= cutoff
        ).length;
        return { rows: [{ count }] as T[], rowCount: 1 };
      }

      if (normalized.startsWith('SELECT COUNT(*) AS COUNT FROM CLEANUP_QUEUE')) {
        return { rows: [{ count: state.cleanupQueue.length }] as T[], rowCount: 1 };
      }

      if (
        normalized.startsWith('SELECT ID, DRIVER_ID, NODE_ID, OBJECT_KEY FROM CLEANUP_QUEUE') ||
        normalized.startsWith('SELECT ID, DRIVER_ID, NODE_ID, OBJECT_KEY, ATTEMPTS')
      ) {
        const hasCutoff = normalized.includes('WHERE NEXT_RETRY_AT <=');
        const cutoff = hasCutoff ? new Date(String(params[0])).getTime() : Infinity;
        const limit = Number(hasCutoff ? params[1] : params[0]) || 100;
        const filtered = state.cleanupQueue
          .filter((r) => new Date(r.next_retry_at).getTime() <= cutoff)
          .sort(
            (a, b) =>
              new Date(a.next_retry_at).getTime() - new Date(b.next_retry_at).getTime() ||
              a.id - b.id
          )
          .slice(0, limit);
        return { rows: filtered as T[], rowCount: filtered.length };
      }

      if (normalized.startsWith('INSERT INTO CLEANUP_QUEUE')) {
        const hasAttemptLiteral = normalized.includes('VALUES ($1, $2, $3, 1, $4, $5)');
        const hasZeroLiteral = normalized.includes('VALUES ($1, $2, $3, 0, NULL, $4)');
        const entry = hasAttemptLiteral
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
          : hasZeroLiteral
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
                last_error: (params[4] as string | null) ?? null,
                next_retry_at: String(params[5] ?? new Date().toISOString()),
                created_at: new Date().toISOString(),
              };
        state.cleanupQueue.push(entry);
        return { rows: [entry] as T[], rowCount: 1 };
      }

      if (normalized.startsWith('DELETE FROM CLEANUP_QUEUE WHERE ID = $1')) {
        const id = Number(params[0]);
        const before = state.cleanupQueue.length;
        state.cleanupQueue = state.cleanupQueue.filter((r) => r.id !== id);
        return { rows: [], rowCount: before - state.cleanupQueue.length };
      }

      if (normalized.startsWith('UPDATE CLEANUP_QUEUE')) {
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

      // ---- Jobs ----
      if (normalized.startsWith('INSERT INTO STORAGE_JOB_RUNS')) {
        const job = {
          id: state.nextJobId++,
          job_type: params[0] as StorageJobType,
          owner_scope: (params[1] as string | null) ?? null,
          space_id: (params[2] as string | null) ?? null,
          source_qualified_node_id: (params[3] as string | null) ?? null,
          target_qualified_node_id: (params[4] as string | null) ?? null,
          status: params[5] as 'SUCCEEDED' | 'FAILED',
          objects_processed: Number(params[6] ?? 0),
          bytes_processed: Number(params[7] ?? 0),
          summary: String(params[8] ?? ''),
          created_at: new Date().toISOString(),
        };
        state.jobs.unshift(job);
        return { rows: [job] as T[], rowCount: 1 };
      }

      if (normalized.startsWith('SELECT ID, JOB_TYPE')) {
        const limit = Number(params[0]) || 25;
        const rows = state.jobs.slice(0, limit);
        return { rows: rows as T[], rowCount: rows.length };
      }

      return { rows: [], rowCount: 0 };
    },
  };
}

const PREVIEW_S3_BYO_SCHEMA: readonly StorageDriverConfigField[] = [
  {
    key: 'endpoint',
    label: 'S3 Endpoint URL',
    labelEn: 'S3 Endpoint URL',
    type: 'url',
    required: true,
    placeholder: 'https://s3.eu-central-1.amazonaws.com',
  },
  {
    key: 'region',
    label: 'Region',
    labelEn: 'Region',
    type: 'text',
    required: false,
    placeholder: 'eu-central-1 oder auto',
  },
  {
    key: 'bucket',
    label: 'Bucket-Name',
    labelEn: 'Bucket Name',
    type: 'text',
    required: true,
    placeholder: 'mein-sideline-bucket',
  },
  {
    key: 'accessKeyId',
    label: 'Access Key ID',
    labelEn: 'Access Key ID',
    type: 'text',
    required: true,
    placeholder: 'AKIA…',
  },
  {
    key: 'secretAccessKey',
    label: 'Secret Access Key',
    labelEn: 'Secret Access Key',
    type: 'password',
    required: true,
    secret: true,
    placeholder: '••••••••••••••••',
  },
  {
    key: 'forcePathStyle',
    label: 'Path-Style URLs erzwingen (für MinIO / Garage)',
    labelEn: 'Force Path-Style URLs (for MinIO / Garage)',
    type: 'boolean',
    required: false,
  },
];

function createMockDriver(params: {
  driverId: string;
  label: string;
  capabilities: { directPresignedUrls: boolean; multipartUpload: boolean };
  supportsSelfService?: boolean;
  configSchema?: readonly StorageDriverConfigField[];
  nodes: StorageDriverNodeDescriptor[];
  initialObjects: Record<string, StoredObject[]>;
  latencyBaseMs: number;
}): StorageDriverAdapter {
  const nodeList: StorageDriverNodeDescriptor[] = params.nodes.map((n) => ({
    ownerScope: 'system',
    ...n,
  }));
  const buckets = new Map<string, Map<string, StoredObject>>();
  for (const node of nodeList) {
    const map = new Map<string, StoredObject>();
    for (const obj of params.initialObjects[node.nodeId] ?? []) {
      map.set(obj.key, obj);
    }
    buckets.set(node.nodeId, map);
  }

  return {
    driverId: params.driverId,
    label: params.label,
    capabilities: params.capabilities,
    ...(params.supportsSelfService
      ? {
          supportsSelfService: true,
          configSchema: params.configSchema ?? [],
          async testScopedNodeConfig({ config }) {
            const endpoint = typeof config.endpoint === 'string' ? config.endpoint.trim() : '';
            const bucket = typeof config.bucket === 'string' ? config.bucket.trim() : '';
            if (!endpoint.startsWith('https://')) {
              return {
                ok: false,
                nachricht: 'Endpoint muss eine gültige HTTPS-URL sein.',
                latencyMs: 6,
              };
            }
            if (!bucket) {
              return { ok: false, nachricht: 'Bucket-Name fehlt.', latencyMs: 6 };
            }
            return {
              ok: true,
              nachricht: `Bucket '${bucket}' unter ${endpoint} erfolgreich geprüft.`,
              latencyMs: params.latencyBaseMs + 11,
            };
          },
          async upsertScopedNode({ ownerScope, nodeId, label, config }) {
            const resolvedNodeId =
              nodeId?.trim() ||
              `byo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            const qualifiedNodeId = `${params.driverId}:${resolvedNodeId}`;
            const existingIdx = nodeList.findIndex((n) => n.nodeId === resolvedNodeId);
            if (existingIdx >= 0 && nodeList[existingIdx].ownerScope !== ownerScope) {
              throw new Error('Node gehört zu einem fremden Scope.');
            }
            const descriptor: StorageDriverNodeDescriptor = {
              driverId: params.driverId,
              nodeId: resolvedNodeId,
              qualifiedNodeId,
              label,
              status: 'ACTIVE',
              isDefault: false,
              ownerScope,
              endpoint: typeof config.endpoint === 'string' ? config.endpoint : undefined,
              region: typeof config.region === 'string' ? config.region : undefined,
              bucket: typeof config.bucket === 'string' ? config.bucket : undefined,
            };
            if (existingIdx >= 0) {
              nodeList[existingIdx] = descriptor;
            } else {
              nodeList.push(descriptor);
            }
            if (!buckets.has(resolvedNodeId)) {
              buckets.set(resolvedNodeId, new Map());
            }
            return { ...descriptor };
          },
          async deleteScopedNode({ ownerScope, nodeId }) {
            const idx = nodeList.findIndex(
              (n) => n.nodeId === nodeId && n.ownerScope === ownerScope
            );
            if (idx < 0) return;
            nodeList.splice(idx, 1);
            buckets.delete(nodeId);
          },
        }
      : {}),
    async listNodes() {
      return nodeList.map((n) => ({ ...n }));
    },
    async healthCheck(nodeId?: string) {
      const target = nodeId ? nodeList.find((n) => n.nodeId === nodeId) : nodeList[0];
      if (!target) {
        return { ok: false, nachricht: `Node '${nodeId}' nicht gefunden`, latencyMs: 8 };
      }
      if (target.status === 'DRAINING') {
        return {
          ok: true,
          nachricht: `Node '${target.label}' erreichbar (DRAINING — keine neuen Migrationen)`,
          latencyMs: params.latencyBaseMs + 14,
        };
      }
      return {
        ok: true,
        nachricht: `Verbindung zu ${target.label} erfolgreich geprüft`,
        latencyMs: params.latencyBaseMs + Math.floor(Math.random() * 9),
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
    async listObjects({ nodeId, prefix, cursor, limit = 100 }) {
      const store = buckets.get(nodeId);
      if (!store) return { objects: [], isTruncated: false };
      const all = Array.from(store.values())
        .filter((o) => o.key.startsWith(prefix))
        .sort((a, b) => a.key.localeCompare(b.key));
      const start = cursor ? Number(cursor) : 0;
      const slice = all.slice(start, start + limit);
      const nextIdx = start + slice.length;
      const isTruncated = nextIdx < all.length;
      return {
        objects: slice.map((o) => ({
          key: o.key,
          size: o.body.byteLength,
          etag: o.etag,
          contentType: o.contentType,
          lastModified: o.lastModified,
        })),
        nextCursor: isTruncated ? String(nextIdx) : undefined,
        isTruncated,
      };
    },
    async readObjectStream({ nodeId, key }) {
      const obj = buckets.get(nodeId)?.get(key);
      if (!obj) {
        throw new Error(`Objekt '${key}' auf ${params.driverId}:${nodeId} nicht gefunden.`);
      }
      return {
        body: new Uint8Array(obj.body),
        contentType: obj.contentType,
        size: obj.body.byteLength,
        etag: obj.etag,
      };
    },
    async writeObjectStream({ nodeId, key, body, contentType }) {
      let store = buckets.get(nodeId);
      if (!store) {
        store = new Map();
        buckets.set(nodeId, store);
      }
      const copy = new Uint8Array(body);
      const etag = computeSimpleEtag(copy);
      store.set(key, {
        key,
        body: copy,
        contentType: contentType ?? 'application/octet-stream',
        etag,
        lastModified: new Date().toISOString(),
      });
      return { key, size: copy.byteLength, etag };
    },
    async deleteObject({ nodeId, key }) {
      buckets.get(nodeId)?.delete(key);
    },
    ...(params.capabilities.directPresignedUrls
      ? {
          async presignUpload({ nodeId, key, expiresInSeconds }) {
            return {
              url: `https://${params.driverId}.preview.local/${nodeId}/${encodeURIComponent(key)}?sig=upload`,
              key,
              expiresIn: expiresInSeconds,
            };
          },
          async presignDownload({ nodeId, key, expiresInSeconds }) {
            return {
              url: `https://${params.driverId}.preview.local/${nodeId}/${encodeURIComponent(key)}?sig=download`,
              key,
              expiresIn: expiresInSeconds,
            };
          },
        }
      : {}),
  };
}

function buildSpaceStorage(
  nodeId: string,
  quotaBytes: number | null,
  usedBytes: number,
  softLimitPercent: number,
  extra?: { istByoNode?: boolean; geerbterPoolSpaceId?: string | null }
): SpaceSpeicherStatus {
  const auslastungProzent =
    quotaBytes !== null && quotaBytes > 0 ? Number(((usedBytes / quotaBytes) * 100).toFixed(2)) : null;
  const isZero = quotaBytes === 0;
  const softLimitErreicht = isZero || (auslastungProzent !== null && auslastungProzent >= softLimitPercent);
  const hardLimitErreicht = isZero || (auslastungProzent !== null && auslastungProzent >= 100);
  return {
    nodeId,
    istByoNode: extra?.istByoNode ?? false,
    geerbterPoolSpaceId: extra?.geerbterPoolSpaceId ?? null,
    quotaBytes,
    usedBytes,
    softLimitPercent,
    auslastungProzent,
    softLimitErreicht,
    hardLimitErreicht,
  };
}

function makeSpace(input: {
  id: string;
  parentSpaceId: string | null;
  rootSpaceId: string;
  depth: SpaceDepth;
  slug: string;
  name: string;
  kind: SpaceKind;
  status?: SpaceStatus;
  storageMode: SpaceStorageMode;
  nodeId: string;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent?: number;
  geerbterPoolSpaceId?: string | null;
}): SpaceKontext {
  return {
    id: input.id,
    parentSpaceId: input.parentSpaceId,
    rootSpaceId: input.rootSpaceId,
    depth: input.depth,
    slug: input.slug,
    name: input.name,
    kind: input.kind,
    description: '',
    accentColor: '#3b82f6',
    visibility: 'org',
    joinPolicy: 'invite_only',
    memberListVisibility: 'members',
    status: input.status ?? 'ACTIVE',
    inheritParentAdmins: true,
    storageMode: input.storageMode,
    speicher: buildSpaceStorage(
      input.nodeId,
      input.quotaBytes,
      input.usedBytes,
      input.softLimitPercent ?? 90,
      { geerbterPoolSpaceId: input.geerbterPoolSpaceId ?? null }
    ),
    metadata: {},
    createdAt: '2025-08-14T10:00:00.000Z',
  };
}

function createMockWorkbenchRuntime() {
  const nowIso = new Date().toISOString();

  // Seeded Binary-Objekte für Live-Migrationen
  const tsvVideo12 = makeFakeBytes(420_000, 11);
  const tsvVideo12Thumb = makeFakeBytes(65_000, 12);
  const tsvPlaybook = makeFakeBytes(145_000, 13);
  const tsvVideo01Archive = makeFakeBytes(540_000, 14);
  const tsvHighlightR2 = makeFakeBytes(310_000, 15);
  const herrenDrill = makeFakeBytes(260_000, 16);
  const herrenArchiveClip = makeFakeBytes(380_000, 17);
  const isartalDerby = makeFakeBytes(610_000, 21);
  const lukasClip = makeFakeBytes(310_000, 71);
  const lukasByoClip = makeFakeBytes(480_000, 72);

  const initialLocations: PreviewLocationRow[] = [
    {
      object_key: 'spaces/space-tsv-bergkirchen/video/spieltag-12/master.mp4',
      owner_scope: 'space:space-tsv-bergkirchen',
      qualified_node_id: 's3:garage-eu-1',
      pool_kind: 'system',
      plugin_id: 'video',
      entity_uri: 'sideline://video/video/vid-101',
      size_bytes: tsvVideo12.byteLength,
      etag: computeSimpleEtag(tsvVideo12),
      updated_at: nowIso,
    },
    {
      object_key: 'spaces/space-tsv-bergkirchen/video/spieltag-12/thumb.jpg',
      owner_scope: 'space:space-tsv-bergkirchen',
      qualified_node_id: 's3:garage-eu-1',
      pool_kind: 'system',
      plugin_id: 'video',
      entity_uri: 'sideline://video/video/vid-101',
      size_bytes: tsvVideo12Thumb.byteLength,
      etag: computeSimpleEtag(tsvVideo12Thumb),
      updated_at: nowIso,
    },
    {
      object_key: 'spaces/space-tsv-bergkirchen/playbook/offense-2026.pdf',
      owner_scope: 'space:space-tsv-bergkirchen',
      qualified_node_id: 's3:garage-eu-1',
      pool_kind: 'system',
      plugin_id: 'playbook',
      entity_uri: 'sideline://playbook/book/pb-2026',
      size_bytes: tsvPlaybook.byteLength,
      etag: computeSimpleEtag(tsvPlaybook),
      updated_at: nowIso,
    },
    {
      object_key: 'spaces/space-tsv-bergkirchen/video/spieltag-01/archive.mp4',
      owner_scope: 'space:space-tsv-bergkirchen',
      qualified_node_id: 's3:byo-tsv-archive',
      pool_kind: 'byo',
      plugin_id: 'video',
      entity_uri: 'sideline://video/video/vid-001',
      size_bytes: tsvVideo01Archive.byteLength,
      etag: computeSimpleEtag(tsvVideo01Archive),
      updated_at: nowIso,
    },
    {
      object_key: 'spaces/space-tsv-bergkirchen/video/highlights/best-of-2026.mp4',
      owner_scope: 'space:space-tsv-bergkirchen',
      qualified_node_id: 's3:byo-tsv-r2',
      pool_kind: 'byo',
      plugin_id: 'video',
      entity_uri: 'sideline://video/video/vid-099',
      size_bytes: tsvHighlightR2.byteLength,
      etag: computeSimpleEtag(tsvHighlightR2),
      updated_at: nowIso,
    },
    {
      object_key: 'spaces/space-herren-1/video/training-u4/press-drill.mp4',
      owner_scope: 'space:space-herren-1',
      qualified_node_id: 's3:garage-eu-1',
      pool_kind: 'inherited',
      plugin_id: 'video',
      entity_uri: 'sideline://video/video/herren-04',
      size_bytes: herrenDrill.byteLength,
      etag: computeSimpleEtag(herrenDrill),
      updated_at: nowIso,
    },
    {
      object_key: 'spaces/space-herren-1/video/saison-2025/pokal-halbfinale.mp4',
      owner_scope: 'space:space-herren-1',
      qualified_node_id: 's3:byo-herren-archive',
      pool_kind: 'byo',
      plugin_id: 'video',
      entity_uri: 'sideline://video/video/herren-pokal',
      size_bytes: herrenArchiveClip.byteLength,
      etag: computeSimpleEtag(herrenArchiveClip),
      updated_at: nowIso,
    },
    {
      object_key: 'spaces/space-fc-isartal/video/derby-cut.mp4',
      owner_scope: 'space:space-fc-isartal',
      qualified_node_id: 's3:garage-eu-1',
      pool_kind: 'system',
      plugin_id: 'video',
      entity_uri: 'sideline://video/video/isartal-12',
      size_bytes: isartalDerby.byteLength,
      etag: computeSimpleEtag(isartalDerby),
      updated_at: nowIso,
    },
    {
      object_key: 'users/22222222-2222-4222-8222-222222222222/video/analyse-01.mp4',
      owner_scope: 'user:22222222-2222-4222-8222-222222222222',
      qualified_node_id: 's3:garage-eu-1',
      pool_kind: 'system',
      plugin_id: 'video',
      entity_uri: 'sideline://video/clip/c-11',
      size_bytes: lukasClip.byteLength,
      etag: computeSimpleEtag(lukasClip),
      updated_at: nowIso,
    },
    {
      object_key: 'users/22222222-2222-4222-8222-222222222222/video/scouting-archive.mp4',
      owner_scope: 'user:22222222-2222-4222-8222-222222222222',
      qualified_node_id: 's3:byo-lukas-b2',
      pool_kind: 'byo',
      plugin_id: 'video',
      entity_uri: 'sideline://video/clip/c-99',
      size_bytes: lukasByoClip.byteLength,
      etag: computeSimpleEtag(lukasByoClip),
      updated_at: nowIso,
    },
  ];

  const db = createInMemoryPluginDb(initialLocations);
  const plugin = createStorageBackendPlugin();
  let driversEnabled = true;
  let previewSpaceStatusOverride: SpaceStatus = 'ACTIVE';

  const s3Driver = createMockDriver({
    driverId: 's3',
    label: 'S3 / Garage / R2 Driver',
    capabilities: { directPresignedUrls: true, multipartUpload: true },
    supportsSelfService: true,
    configSchema: PREVIEW_S3_BYO_SCHEMA,
    latencyBaseMs: 18,
    nodes: [
      {
        driverId: 's3',
        nodeId: 'garage-eu-1',
        qualifiedNodeId: 's3:garage-eu-1',
        label: 'Garage Frankfurt Primary',
        status: 'ACTIVE',
        isDefault: true,
        ownerScope: 'system',
        endpoint: 'https://s3.eu-central.sideline.local',
        region: 'eu-central-1',
        bucket: 'sideline-spaces-eu',
      },
      {
        driverId: 's3',
        nodeId: 'r2-eu-west',
        qualifiedNodeId: 's3:r2-eu-west',
        label: 'Cloudflare R2 Europa West',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: 'system',
        endpoint: 'https://r2.eu-west.sideline.local',
        region: 'weur',
        bucket: 'sideline-r2-media',
      },
      {
        driverId: 's3',
        nodeId: 'minio-legacy',
        qualifiedNodeId: 's3:minio-legacy',
        label: 'MinIO Legacy Cluster',
        status: 'DRAINING',
        isDefault: false,
        ownerScope: 'system',
        endpoint: 'https://minio-old.sideline.local',
        region: 'eu-central-1',
        bucket: 'sideline-legacy',
      },
      // Mehrere BYO-Nodes für TSV Bergkirchen (Hot + Archiv)
      {
        driverId: 's3',
        nodeId: 'byo-tsv-r2',
        qualifiedNodeId: 's3:byo-tsv-r2',
        label: 'TSV Medien-CDN (Cloudflare R2)',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: 'space:space-tsv-bergkirchen',
        endpoint: 'https://tsv-media.r2.cloudflarestorage.com',
        region: 'weur',
        bucket: 'tsv-bergkirchen-hot',
      },
      {
        driverId: 's3',
        nodeId: 'byo-tsv-archive',
        qualifiedNodeId: 's3:byo-tsv-archive',
        label: 'TSV Langzeit-Archiv (Hetzner S3)',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: 'space:space-tsv-bergkirchen',
        endpoint: 'https://fsn1.your-objectstorage.com',
        region: 'fsn1',
        bucket: 'tsv-bergkirchen-archive',
      },
      // BYO-Node für Unter-Space 1. Herren (parallel zum geerbten Vereins-Pool!)
      {
        driverId: 's3',
        nodeId: 'byo-herren-archive',
        qualifiedNodeId: 's3:byo-herren-archive',
        label: '1. Herren Video-Archiv (Backblaze B2)',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: 'space:space-herren-1',
        endpoint: 'https://s3.eu-central-003.backblazeb2.com',
        region: 'eu-central-003',
        bucket: 'herren1-video-archive',
      },
      // BYO-Node für Benutzer Lukas
      {
        driverId: 's3',
        nodeId: 'byo-lukas-b2',
        qualifiedNodeId: 's3:byo-lukas-b2',
        label: 'Lukas Backblaze Archiv',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: 'user:22222222-2222-4222-8222-222222222222',
        endpoint: 'https://s3.eu-central-003.backblazeb2.com',
        region: 'eu-central-003',
        bucket: 'lukas-scouting-vault',
      },
    ],
    initialObjects: {
      'garage-eu-1': [
        {
          key: 'spaces/space-tsv-bergkirchen/video/spieltag-12/master.mp4',
          body: tsvVideo12,
          contentType: 'video/mp4',
          etag: computeSimpleEtag(tsvVideo12),
          lastModified: nowIso,
        },
        {
          key: 'spaces/space-tsv-bergkirchen/video/spieltag-12/thumb.jpg',
          body: tsvVideo12Thumb,
          contentType: 'image/jpeg',
          etag: computeSimpleEtag(tsvVideo12Thumb),
          lastModified: nowIso,
        },
        {
          key: 'spaces/space-tsv-bergkirchen/playbook/offense-2026.pdf',
          body: tsvPlaybook,
          contentType: 'application/pdf',
          etag: computeSimpleEtag(tsvPlaybook),
          lastModified: nowIso,
        },
        {
          key: 'spaces/space-herren-1/video/training-u4/press-drill.mp4',
          body: herrenDrill,
          contentType: 'video/mp4',
          etag: computeSimpleEtag(herrenDrill),
          lastModified: nowIso,
        },
        {
          key: 'spaces/space-fc-isartal/video/derby-cut.mp4',
          body: isartalDerby,
          contentType: 'video/mp4',
          etag: computeSimpleEtag(isartalDerby),
          lastModified: nowIso,
        },
        {
          key: 'users/22222222-2222-4222-8222-222222222222/video/analyse-01.mp4',
          body: lukasClip,
          contentType: 'video/mp4',
          etag: computeSimpleEtag(lukasClip),
          lastModified: nowIso,
        },
      ],
      'byo-tsv-r2': [
        {
          key: 'spaces/space-tsv-bergkirchen/video/highlights/best-of-2026.mp4',
          body: tsvHighlightR2,
          contentType: 'video/mp4',
          etag: computeSimpleEtag(tsvHighlightR2),
          lastModified: nowIso,
        },
      ],
      'byo-tsv-archive': [
        {
          key: 'spaces/space-tsv-bergkirchen/video/spieltag-01/archive.mp4',
          body: tsvVideo01Archive,
          contentType: 'video/mp4',
          etag: computeSimpleEtag(tsvVideo01Archive),
          lastModified: nowIso,
        },
      ],
      'byo-herren-archive': [
        {
          key: 'spaces/space-herren-1/video/saison-2025/pokal-halbfinale.mp4',
          body: herrenArchiveClip,
          contentType: 'video/mp4',
          etag: computeSimpleEtag(herrenArchiveClip),
          lastModified: nowIso,
        },
      ],
      'byo-lukas-b2': [
        {
          key: 'users/22222222-2222-4222-8222-222222222222/video/scouting-archive.mp4',
          body: lukasByoClip,
          contentType: 'video/mp4',
          etag: computeSimpleEtag(lukasByoClip),
          lastModified: nowIso,
        },
      ],
    },
  });

  const vaultDriver = createMockDriver({
    driverId: 'vault',
    label: 'Archive Vault Driver (Mock)',
    capabilities: { directPresignedUrls: false, multipartUpload: false },
    latencyBaseMs: 31,
    nodes: [
      {
        driverId: 'vault',
        nodeId: 'archive-de-1',
        qualifiedNodeId: 'vault:archive-de-1',
        label: 'Hetzner Storage Box DE-1',
        status: 'ACTIVE',
        isDefault: false,
        ownerScope: 'system',
        endpoint: 'sftp://vault-de-1.sideline.local',
        region: 'fsn1',
      },
    ],
    initialObjects: { 'archive-de-1': [] },
  });

  const driverEntries: Array<{ info: RegisteredStorageDriverInfo; adapter: StorageDriverAdapter }> = [
    {
      info: {
        pluginId: 'storage-s3',
        driverId: s3Driver.driverId,
        label: s3Driver.label,
        capabilities: s3Driver.capabilities,
        supportsSelfService: true,
        configSchema: PREVIEW_S3_BYO_SCHEMA,
      },
      adapter: s3Driver,
    },
    {
      info: {
        pluginId: 'storage-vault',
        driverId: vaultDriver.driverId,
        label: vaultDriver.label,
        capabilities: vaultDriver.capabilities,
      },
      adapter: vaultDriver,
    },
  ];

  // 4-stufige Space-Hierarchie
  const spaces = new Map<string, SpaceKontext>([
    [
      'space-tsv-bergkirchen',
      makeSpace({
        id: 'space-tsv-bergkirchen',
        parentSpaceId: null,
        rootSpaceId: 'space-tsv-bergkirchen',
        depth: 0,
        slug: 'tsv-bergkirchen',
        name: 'TSV Bergkirchen',
        kind: 'club',
        storageMode: 'own',
        nodeId: 's3:garage-eu-1',
        quotaBytes: 25 * BYTES_PER_GIB,
        usedBytes: Math.round(11.4 * BYTES_PER_GIB),
      }),
    ],
    [
      'space-abt-fussball',
      makeSpace({
        id: 'space-abt-fussball',
        parentSpaceId: 'space-tsv-bergkirchen',
        rootSpaceId: 'space-tsv-bergkirchen',
        depth: 1,
        slug: 'fussball',
        name: 'Abteilung Fußball',
        kind: 'department',
        storageMode: 'inherit_parent',
        geerbterPoolSpaceId: 'space-tsv-bergkirchen',
        nodeId: 's3:garage-eu-1',
        quotaBytes: 18 * BYTES_PER_GIB,
        usedBytes: Math.round(8.9 * BYTES_PER_GIB),
      }),
    ],
    [
      'space-herren-1',
      makeSpace({
        id: 'space-herren-1',
        parentSpaceId: 'space-abt-fussball',
        rootSpaceId: 'space-tsv-bergkirchen',
        depth: 2,
        slug: 'herren-1',
        name: '1. Herren',
        kind: 'team',
        storageMode: 'inherit_parent',
        geerbterPoolSpaceId: 'space-tsv-bergkirchen',
        nodeId: 's3:garage-eu-1',
        quotaBytes: 10 * BYTES_PER_GIB,
        usedBytes: Math.round(6.2 * BYTES_PER_GIB),
      }),
    ],
    [
      'space-herren-tw-unit',
      makeSpace({
        id: 'space-herren-tw-unit',
        parentSpaceId: 'space-herren-1',
        rootSpaceId: 'space-tsv-bergkirchen',
        depth: 3,
        slug: 'torwart-unit',
        name: 'Torwart-Unit',
        kind: 'unit',
        storageMode: 'inherit_parent',
        geerbterPoolSpaceId: 'space-tsv-bergkirchen',
        nodeId: 's3:garage-eu-1',
        quotaBytes: 2 * BYTES_PER_GIB,
        usedBytes: Math.round(920 * BYTES_PER_MIB),
      }),
    ],
    [
      'space-u19',
      makeSpace({
        id: 'space-u19',
        parentSpaceId: 'space-abt-fussball',
        rootSpaceId: 'space-tsv-bergkirchen',
        depth: 2,
        slug: 'u19-junioren',
        name: 'U19 Junioren',
        kind: 'team',
        storageMode: 'inherit_parent',
        geerbterPoolSpaceId: 'space-tsv-bergkirchen',
        nodeId: 's3:garage-eu-1',
        quotaBytes: null,
        usedBytes: Math.round(2.7 * BYTES_PER_GIB),
      }),
    ],
    [
      'space-fc-isartal',
      makeSpace({
        id: 'space-fc-isartal',
        parentSpaceId: null,
        rootSpaceId: 'space-fc-isartal',
        depth: 0,
        slug: 'fc-isartal-1924',
        name: 'FC Isartal 1924',
        kind: 'club',
        storageMode: 'own',
        nodeId: 's3:garage-eu-1',
        quotaBytes: 50 * BYTES_PER_GIB,
        usedBytes: Math.round(46.8 * BYTES_PER_GIB),
      }),
    ],
    [
      'space-sg-viktoria',
      makeSpace({
        id: 'space-sg-viktoria',
        parentSpaceId: null,
        rootSpaceId: 'space-sg-viktoria',
        depth: 0,
        slug: 'sg-viktoria-nord',
        name: 'SG Viktoria Nord',
        kind: 'club',
        storageMode: 'own',
        nodeId: 's3:garage-eu-1',
        quotaBytes: 10 * BYTES_PER_GIB,
        usedBytes: Math.round(10.2 * BYTES_PER_GIB),
      }),
    ],
    [
      'space-sv-altona',
      makeSpace({
        id: 'space-sv-altona',
        parentSpaceId: null,
        rootSpaceId: 'space-sv-altona',
        depth: 0,
        slug: 'sv-blau-weiss-altona',
        name: 'SV Blau-Weiß Altona',
        kind: 'club',
        storageMode: 'own',
        nodeId: 's3:garage-eu-1',
        quotaBytes: null,
        usedBytes: Math.round(6.3 * BYTES_PER_GIB),
      }),
    ],
    [
      'space-eintracht-akademie',
      makeSpace({
        id: 'space-eintracht-akademie',
        parentSpaceId: null,
        rootSpaceId: 'space-eintracht-akademie',
        depth: 0,
        slug: 'eintracht-medienakademie',
        name: 'Eintracht Medienakademie',
        kind: 'project',
        storageMode: 'own',
        nodeId: 's3:r2-eu-west',
        quotaBytes: null,
        usedBytes: Math.round(142.5 * BYTES_PER_GIB),
      }),
    ],
  ]);

  const users = new Map<string, UserSpeicherUebersichtEintrag>([
    [
      '11111111-1111-4111-8111-111111111111',
      {
        uuid: '11111111-1111-4111-8111-111111111111',
        benutzername: 'anna.coach',
        vollerName: 'Anna Weber',
        speicher: buildSpaceStorage('s3:garage-eu-1', 0, 0, 90),
      },
    ],
    [
      '22222222-2222-4222-8222-222222222222',
      {
        uuid: '22222222-2222-4222-8222-222222222222',
        benutzername: 'lukas.video',
        vollerName: 'Lukas Meyer',
        speicher: buildSpaceStorage(
          's3:garage-eu-1',
          2 * BYTES_PER_GIB,
          740 * BYTES_PER_MIB,
          90
        ),
      },
    ],
    [
      '33333333-3333-4333-8333-333333333333',
      {
        uuid: '33333333-3333-4333-8333-333333333333',
        benutzername: 'sara.scout',
        vollerName: 'Sara Klein',
        speicher: buildSpaceStorage(
          's3:garage-eu-1',
          1 * BYTES_PER_GIB,
          940 * BYTES_PER_MIB,
          90
        ),
      },
    ],
    [
      '55555555-5555-4555-8555-555555555555',
      {
        uuid: '55555555-5555-4555-8555-555555555555',
        benutzername: 'chris.media',
        vollerName: 'Chris Hoffmann',
        speicher: buildSpaceStorage('s3:r2-eu-west', null, 4 * BYTES_PER_GIB, 90),
      },
    ],
  ]);

  let coreDefaultQuota: CoreStorageDefaultQuota = {
    defaultQuotaBytes: 25 * BYTES_PER_GIB,
    defaultSoftLimitPercent: 90,
    defaultNodeId: 's3:garage-eu-1',
  };

  let coreDefaultUserQuota: CoreStorageDefaultQuota = {
    defaultQuotaBytes: 0,
    defaultSoftLimitPercent: 90,
    defaultNodeId: 's3:garage-eu-1',
  };

  const computeIsByoNode = async (nodeId: string, ownerScope: StorageNodeOwnerScope) => {
    if (!nodeId || nodeId === 'default') return false;
    const allNodes = await coreAdmin.storageDrivers!.listAllNodes();
    const found = allNodes.find((n) => n.qualifiedNodeId === nodeId);
    return Boolean(found && found.ownerScope === ownerScope);
  };

  const coreAdmin: PluginCoreAdminScope = {
    org: {
      async listSpaces() {
        return Array.from(spaces.values()).map((s) => ({
          ...s,
          speicher: { ...s.speicher },
        }));
      },
      async getSpace(spaceId) {
        const s = spaces.get(spaceId);
        return s ? { ...s, speicher: { ...s.speicher } } : null;
      },
    },
    storageQuota: {
      async getSpaceStorage(spaceId) {
        const s = spaces.get(spaceId);
        return s ? { ...s.speicher } : null;
      },
      async setSpaceQuota(spaceId, { quotaBytes, softLimitPercent }) {
        const s = spaces.get(spaceId);
        if (!s) return null;
        s.speicher = buildSpaceStorage(
          s.speicher.nodeId,
          quotaBytes,
          s.speicher.usedBytes,
          softLimitPercent ?? s.speicher.softLimitPercent,
          {
            istByoNode: s.speicher.istByoNode,
            geerbterPoolSpaceId: s.speicher.geerbterPoolSpaceId,
          }
        );
        return { ...s.speicher };
      },
      async reconcileSpaceUsage(spaceId, exactUsedBytes) {
        const s = spaces.get(spaceId);
        if (!s) return null;
        s.speicher = buildSpaceStorage(
          s.speicher.nodeId,
          s.speicher.quotaBytes,
          exactUsedBytes,
          s.speicher.softLimitPercent,
          {
            istByoNode: s.speicher.istByoNode,
            geerbterPoolSpaceId: s.speicher.geerbterPoolSpaceId,
          }
        );
        return { ...s.speicher };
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
            speicher: { ...s.speicher },
          }));
      },
      async getDefaultQuota() {
        return { ...coreDefaultQuota };
      },
      async setDefaultQuota(params) {
        coreDefaultQuota = { ...params };
        return { ...coreDefaultQuota };
      },
      async listUserStorages() {
        return Array.from(users.values()).map((u) => ({
          ...u,
          speicher: { ...u.speicher },
        }));
      },
      async getUserStorage(userUuid) {
        const u = users.get(userUuid);
        return u ? { ...u.speicher } : null;
      },
      async setUserQuota(userUuid, { quotaBytes, softLimitPercent }) {
        const u = users.get(userUuid);
        if (!u) return null;
        u.speicher = buildSpaceStorage(
          u.speicher.nodeId,
          quotaBytes,
          u.speicher.usedBytes,
          softLimitPercent ?? u.speicher.softLimitPercent,
          { istByoNode: u.speicher.istByoNode }
        );
        return { ...u.speicher };
      },
      async reconcileUserUsage(userUuid, exactUsedBytes) {
        const u = users.get(userUuid);
        if (!u) return null;
        u.speicher = buildSpaceStorage(
          u.speicher.nodeId,
          u.speicher.quotaBytes,
          exactUsedBytes,
          u.speicher.softLimitPercent,
          { istByoNode: u.speicher.istByoNode }
        );
        return { ...u.speicher };
      },
      async getDefaultUserQuota() {
        return { ...coreDefaultUserQuota };
      },
      async setDefaultUserQuota(params) {
        coreDefaultUserQuota = { ...params };
        return { ...coreDefaultUserQuota };
      },
    },
    storageNodes: {
      async getSpaceNode(spaceId) {
        return spaces.get(spaceId)?.speicher.nodeId ?? null;
      },
      async assignSpaceNode(spaceId, nodeId) {
        const s = spaces.get(spaceId);
        if (!s) return null;
        const istByoNode = await computeIsByoNode(nodeId, `space:${spaceId}`);
        s.speicher = buildSpaceStorage(
          nodeId,
          s.speicher.quotaBytes,
          s.speicher.usedBytes,
          s.speicher.softLimitPercent,
          { istByoNode, geerbterPoolSpaceId: s.speicher.geerbterPoolSpaceId }
        );
        return { ...s.speicher };
      },
      async getUserNode(userUuid) {
        return users.get(userUuid)?.speicher.nodeId ?? null;
      },
      async assignUserNode(userUuid, nodeId) {
        const u = users.get(userUuid);
        if (!u) return null;
        const istByoNode = await computeIsByoNode(nodeId, `user:${userUuid}`);
        u.speicher = buildSpaceStorage(
          nodeId,
          u.speicher.quotaBytes,
          u.speicher.usedBytes,
          u.speicher.softLimitPercent,
          { istByoNode }
        );
        return { ...u.speicher };
      },
    },
    storageDrivers: {
      listDrivers() {
        return driversEnabled ? driverEntries.map((d) => d.info) : [];
      },
      getDriver(driverId) {
        if (!driversEnabled) return null;
        return driverEntries.find((d) => d.info.driverId === driverId)?.adapter ?? null;
      },
      async listAllNodes() {
        if (!driversEnabled) return [];
        const lists = await Promise.all(driverEntries.map((d) => d.adapter.listNodes()));
        return lists.flat();
      },
    },
  };

  const sysadminUser: BenutzerKonto = {
    uuid: '00000000-0000-4000-8000-000000000001',
    benutzername: 'sysadmin',
    vollerName: 'System Administrator',
    email: 'admin@sidelineos.local',
    istSysadmin: true,
    preferredLocale: 'de',
    metadata: {},
    erstelltAm: '2025-01-01T00:00:00.000Z',
  };

  const previewAccountUser: BenutzerKonto = {
    uuid: '22222222-2222-4222-8222-222222222222',
    benutzername: 'lukas.video',
    vollerName: 'Lukas Meyer',
    email: 'lukas@sidelineos.local',
    istSysadmin: false,
    preferredLocale: 'de',
    metadata: {},
    erstelltAm: '2025-07-01T00:00:00.000Z',
  };

  const approvedCaps = new Set<PrivilegiertePluginPermission>([
    'storage:provider',
    'core:storage-quota-manage',
    'core:storage-nodes-manage',
  ]);

  const createSelfServiceScopeFor = (
    ownerScope: `user:${string}` | `space:${string}`
  ): PluginSelfServiceStorageScope => ({
    ownerScope,
    async getOwnStorageStatus() {
      if (ownerScope.startsWith('user:')) {
        const uid = ownerScope.slice('user:'.length);
        const u = users.get(uid);
        if (!u) return null;
        const istByoNode = await computeIsByoNode(u.speicher.nodeId, ownerScope);
        return { ...u.speicher, istByoNode };
      }
      const sid = ownerScope.slice('space:'.length);
      const s = spaces.get(sid);
      if (!s) return null;
      const istByoNode = await computeIsByoNode(s.speicher.nodeId, ownerScope);
      return { ...s.speicher, istByoNode };
    },
    async assignOwnNode(nodeId: string) {
      if (nodeId !== 'default') {
        const allNodes = await coreAdmin.storageDrivers!.listAllNodes();
        const target = allNodes.find((n) => n.qualifiedNodeId === nodeId);
        if (!target || target.ownerScope !== ownerScope) {
          throw new Error(`Node '${nodeId}' gehört nicht zum Scope '${ownerScope}'.`);
        }
      }
      const resolvedNodeId =
        nodeId === 'default' ? (coreDefaultQuota.defaultNodeId ?? 'default') : nodeId;
      if (ownerScope.startsWith('user:')) {
        const uid = ownerScope.slice('user:'.length);
        const u = users.get(uid);
        if (!u) return null;
        const istByoNode = await computeIsByoNode(resolvedNodeId, ownerScope);
        u.speicher = buildSpaceStorage(
          resolvedNodeId,
          u.speicher.quotaBytes,
          u.speicher.usedBytes,
          u.speicher.softLimitPercent,
          { istByoNode }
        );
        return { ...u.speicher };
      }
      const sid = ownerScope.slice('space:'.length);
      const s = spaces.get(sid);
      if (!s) return null;
      const istByoNode = await computeIsByoNode(resolvedNodeId, ownerScope);
      s.speicher = buildSpaceStorage(
        resolvedNodeId,
        s.speicher.quotaBytes,
        s.speicher.usedBytes,
        s.speicher.softLimitPercent,
        { istByoNode, geerbterPoolSpaceId: s.speicher.geerbterPoolSpaceId }
      );
      return { ...s.speicher };
    },
  });

  const getSpaceWithPreviewStatus = (spaceId: string): SpaceKontext | null => {
    const raw = spaces.get(spaceId);
    if (!raw) return null;
    return {
      ...raw,
      status: previewSpaceStatusOverride,
      speicher: { ...raw.speicher },
    };
  };

  const makeApiFetch =
    (mode: 'system' | 'account' | 'space', spaceId = 'space-tsv-bergkirchen') =>
    async (subPfad: string, init?: RequestInit): Promise<Response> => {
      const url = new URL(subPfad.startsWith('/') ? subPfad : `/${subPfad}`, 'http://preview.local');
      const query: Record<string, string> = {};
      url.searchParams.forEach((v, k) => {
        query[k] = v;
      });

      let body: unknown = undefined;
      if (typeof init?.body === 'string' && init.body.length > 0) {
        try {
          body = JSON.parse(init.body);
        } catch {
          body = init.body;
        }
      }

      const activeSpace = mode === 'space' ? getSpaceWithPreviewStatus(spaceId) : null;
      const lockInfo: SpaceLockInfo | null =
        activeSpace && activeSpace.status === 'LOCKED'
          ? {
              ownerNode: 'core-worker-eu-1',
              expiresAt: new Date(Date.now() + 900_000).toISOString(),
            }
          : null;

      const breadcrumbs = (() => {
        if (!activeSpace) return [];
        const chain: Array<{ id: string; name: string; slug: string; kind: SpaceKind; depth: SpaceDepth }> = [];
        let cursor: SpaceKontext | undefined = activeSpace;
        while (cursor) {
          chain.unshift({
            id: cursor.id,
            name: cursor.name,
            slug: cursor.slug,
            kind: cursor.kind,
            depth: cursor.depth,
          });
          cursor = cursor.parentSpaceId ? spaces.get(cursor.parentSpaceId) : undefined;
        }
        return chain;
      })();

      const ctx: PluginBackendKontext = {
        pluginId: manifest.id,
        manifest,
        db,
        coreAdmin,
        selfServiceStorage:
          mode === 'account'
            ? createSelfServiceScopeFor(`user:${previewAccountUser.uuid}`)
            : mode === 'space'
              ? createSelfServiceScopeFor(`space:${spaceId}`)
              : undefined,
        user: mode === 'system' ? sysadminUser : previewAccountUser,
        locale: 'de',
        activeScope: mode === 'space' ? { type: 'space', spaceId } : { type: 'user' },
        space: activeSpace,
        spaceBreadcrumbs: breadcrumbs,
        effectiveRole: mode === 'space' ? 'SPACE_ADMIN' : null,
        isReadOnly: Boolean(activeSpace && activeSpace.status !== 'ACTIVE'),
        lockInfo,
        userTags: [],
        memberSpaces: [],
        hasPermission: (p) => manifest.permissions.includes(p),
        hasApprovedCapability: (c) => approvedCaps.has(c),
      };

      const res = await plugin.handleRequest!(
        {
          method: (init?.method ?? 'GET').toUpperCase(),
          path: url.pathname,
          scope: mode === 'account' ? 'user' : mode === 'space' ? 'space' : 'system',
          params: {},
          query,
          body,
        },
        ctx
      );

      return new Response(JSON.stringify(res.body), {
        status: res.status,
        headers: { 'Content-Type': 'application/json' },
      });
    };

  return {
    sysadminUser,
    previewAccountUser,
    getPreviewSpace: getSpaceWithPreviewStatus,
    apiFetchSystem: makeApiFetch('system'),
    apiFetchAccount: makeApiFetch('account'),
    apiFetchRootSpace: makeApiFetch('space', 'space-tsv-bergkirchen'),
    apiFetchChildSpace: makeApiFetch('space', 'space-herren-1'),
    setDriversEnabled(enabled: boolean) {
      driversEnabled = enabled;
    },
    setPreviewSpaceStatus(next: SpaceStatus) {
      previewSpaceStatusOverride = next;
    },
  };
}

type PreviewPanelId =
  | 'space-root-storage'
  | 'space-child-storage'
  | 'account-storage'
  | 'storage-quotas'
  | 'storage-overview';

export function PreviewApp() {
  const runtimeRef = useRef<ReturnType<typeof createMockWorkbenchRuntime> | null>(null);
  if (!runtimeRef.current) {
    runtimeRef.current = createMockWorkbenchRuntime();
  }
  const runtime = runtimeRef.current;

  const [activePanel, setActivePanel] = useState<PreviewPanelId>('space-root-storage');
  const [locale, setLocale] = useState<UnterstuetzteSprache>('de');
  const [themeMode, setThemeMode] = useState<'dark' | 'light'>('dark');
  const [driversActive, setDriversActive] = useState(true);
  const [spaceStatus, setSpaceStatus] = useState<SpaceStatus>('ACTIVE');
  const [refreshTick, setRefreshTick] = useState(0);

  const handleToggleDrivers = useCallback(() => {
    const next = !driversActive;
    runtime.setDriversEnabled(next);
    setDriversActive(next);
    setRefreshTick((n) => n + 1);
  }, [driversActive, runtime]);

  const handleCycleSpaceStatus = useCallback(() => {
    const order: SpaceStatus[] = ['ACTIVE', 'ARCHIVED', 'LOCKED'];
    const next = order[(order.indexOf(spaceStatus) + 1) % order.length];
    runtime.setPreviewSpaceStatus(next);
    setSpaceStatus(next);
    setRefreshTick((n) => n + 1);
  }, [spaceStatus, runtime]);

  const panelMeta = useMemo(() => {
    switch (activePanel) {
      case 'account-storage':
        return {
          panelId: 'account-storage',
          section: locale === 'en' ? 'Account Settings' : 'Konto-Einstellungen',
          label: locale === 'en' ? 'My Storage' : 'Mein Speicher',
          path: '/settings/account/my-storage',
          target: 'account' as const,
          roleLabel: 'User (lukas.video)',
          apiFetch: runtime.apiFetchAccount,
          user: runtime.previewAccountUser,
          space: null,
        };
      case 'space-root-storage':
        return {
          panelId: 'space-storage',
          section: locale === 'en' ? 'Space Settings' : 'Space-Einstellungen',
          label: 'TSV Bergkirchen (Eigener Pool + 2× BYO)',
          path: '/spaces/tsv-bergkirchen/settings/space-storage',
          target: 'space' as const,
          roleLabel: 'SPACE_ADMIN · Club',
          apiFetch: runtime.apiFetchRootSpace,
          user: runtime.previewAccountUser,
          space: runtime.getPreviewSpace('space-tsv-bergkirchen'),
        };
      case 'space-child-storage':
        return {
          panelId: 'space-storage',
          section: locale === 'en' ? 'Space Settings' : 'Space-Einstellungen',
          label: '1. Herren (Geerbter Pool + BYO)',
          path: '/spaces/herren-1/settings/space-storage',
          target: 'space' as const,
          roleLabel: 'SPACE_ADMIN · Team (Depth 2)',
          apiFetch: runtime.apiFetchChildSpace,
          user: runtime.previewAccountUser,
          space: runtime.getPreviewSpace('space-herren-1'),
        };
      case 'storage-quotas':
        return {
          panelId: 'storage-quotas',
          section: 'System Admin',
          label: locale === 'en' ? 'Storage Quotas (Hierarchy)' : 'Speicher-Quotas (Hierarchie)',
          path: '/admin/system/storage-quotas',
          target: 'system' as const,
          roleLabel: 'Sysadmin',
          apiFetch: runtime.apiFetchSystem,
          user: runtime.sysadminUser,
          space: null,
        };
      case 'storage-overview':
      default:
        return {
          panelId: 'storage-overview',
          section: 'System Admin',
          label: locale === 'en' ? 'Storage Overview & Drivers' : 'Speicher-Übersicht & Driver',
          path: '/admin/system/storage-overview',
          target: 'system' as const,
          roleLabel: 'Sysadmin',
          apiFetch: runtime.apiFetchSystem,
          user: runtime.sysadminUser,
          space: null,
        };
    }
  }, [activePanel, locale, runtime, spaceStatus]);

  return (
    <div
      data-theme={themeMode}
      className="min-h-screen bg-sl-canvas text-sl-primary transition-colors"
    >
      {/* Top Preview Shell Header */}
      <header className="sticky top-0 z-30 border-b border-sl-border bg-sl-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-sl-md bg-sl-accent text-sl-accent-contrast">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-sl-heading">
                <span>SidelineOS-storage</span>
                <span className="font-mono text-xs font-normal text-sl-muted">
                  v{manifest.version} · SDK v{manifest.sdkVersion}
                </span>
              </div>
              <div className="font-mono text-[11px] text-sl-subtle">
                {panelMeta.section} · {panelMeta.path} · {panelMeta.roleLabel}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(activePanel === 'space-root-storage' || activePanel === 'space-child-storage') && (
              <button
                type="button"
                onClick={handleCycleSpaceStatus}
                className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border bg-sl-canvas px-3 py-1.5 font-mono text-xs text-sl-heading whitespace-nowrap hover:border-sl-accent"
              >
                <Lock className="h-3.5 w-3.5 text-sl-accent" />
                <span>Status: {spaceStatus}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleDrivers}
              className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border bg-sl-canvas px-3 py-1.5 text-xs text-sl-heading whitespace-nowrap hover:border-sl-accent"
            >
              <PlugZap className="h-3.5 w-3.5 text-sl-accent" />
              <span>Driver: {driversActive ? 'Aktiv' : 'Leer'}</span>
            </button>

            <button
              type="button"
              onClick={() => setLocale((l) => (l === 'de' ? 'en' : 'de'))}
              className="rounded-sl-md border border-sl-border bg-sl-canvas px-3 py-1.5 font-mono text-xs text-sl-heading whitespace-nowrap hover:border-sl-accent"
            >
              {locale.toUpperCase()}
            </button>

            <button
              type="button"
              onClick={() => setThemeMode((m) => (m === 'dark' ? 'light' : 'dark'))}
              aria-label="Theme wechseln"
              className="inline-flex h-8 w-8 items-center justify-center rounded-sl-md border border-sl-border bg-sl-canvas text-sl-heading hover:border-sl-accent"
            >
              {themeMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Panel Switcher Strip */}
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-1 border-t border-sl-border px-6 py-2">
          {(
            [
              { id: 'space-root-storage', icon: Building2, label: 'Space: TSV Bergkirchen' },
              { id: 'space-child-storage', icon: FolderTree, label: 'Unter-Space: 1. Herren' },
              { id: 'account-storage', icon: HardDrive, label: 'Account: Mein Speicher' },
              { id: 'storage-quotas', icon: Gauge, label: 'System: Quotas & Hierarchie' },
              { id: 'storage-overview', icon: ShieldCheck, label: 'System: Driver & Jobs' },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activePanel === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePanel(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-sl-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-sl-accent text-sl-accent-contrast'
                    : 'text-sl-muted hover:bg-sl-elevated hover:text-sl-heading'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-6 py-8">
        <StorageSettingsPanels
          key={`${activePanel}-${refreshTick}`}
          panelId={panelMeta.panelId}
          target={panelMeta.target}
          space={panelMeta.space}
          user={panelMeta.user}
          locale={locale}
          apiFetch={panelMeta.apiFetch}
          onContextRefresh={async () => {
            setRefreshTick((n) => n + 1);
          }}
        />
      </main>
    </div>
  );
}
