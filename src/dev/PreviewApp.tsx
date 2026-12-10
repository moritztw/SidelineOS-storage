import type {
  BenutzerKonto,
  ClubKontext,
  ClubSpeicherStatus,
  CoreStorageDefaultQuota,
  PluginBackendKontext,
  PluginCoreAdminScope,
  PluginDbScope,
  PluginSelfServiceStorageScope,
  PrivilegiertePluginPermission,
  RegisteredStorageDriverInfo,
  StorageDriverAdapter,
  StorageDriverConfigField,
  StorageDriverNodeDescriptor,
  StorageNodeOwnerScope,
  TeamSpeicherStatus,
  TeamSpeicherUebersichtEintrag,
  UnterstuetzteSprache,
  UserSpeicherUebersichtEintrag,
} from '@sidelineos/plugin-sdk';
import {
  Building2,
  Database,
  Gauge,
  HardDrive,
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

interface StoredObject {
  key: string;
  body: Uint8Array;
  contentType: string;
  etag: string;
  lastModified: string;
}

interface PreviewDbState {
  policies: Map<
    string,
    {
      id: number;
      scope_type: 'club' | 'user';
      default_quota_bytes: number | null;
      default_soft_limit_percent: number;
      default_qualified_node_id: string | null;
      updated_at: string;
    }
  >;
  overrides: Map<string, { owner_scope: string; explicit_unlimited: boolean; updated_at: string }>;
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
    job_type: 'RECONCILE' | 'MIGRATE' | 'CLEANUP';
    owner_scope: string | null;
    club_id: string | null;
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
  // Für die Preview nutzen wir kompakte Payload-Repräsentationen bei kleiner Objektgröße
  // und realistische Metadaten-Bytewerte für die Quotas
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

function createInMemoryPluginDb(): PluginDbScope {
  const nowIso = new Date().toISOString();
  const state: PreviewDbState = {
    policies: new Map([
      [
        'club',
        {
          id: 1,
          scope_type: 'club',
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
        'club:club-eintracht-akademie',
        {
          owner_scope: 'club:club-eintracht-akademie',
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
    cleanupQueue: [
      {
        id: 1,
        driver_id: 's3',
        node_id: 'garage-eu-1',
        object_key: 'clubs/club-tsv-bergkirchen/videos/spiel-04-raw.mp4',
        attempts: 1,
        last_error: 'Transient 503 SlowDown beim S3-Endpoint',
        next_retry_at: new Date(Date.now() - 120_000).toISOString(),
        created_at: new Date(Date.now() - 900_000).toISOString(),
      },
      {
        id: 2,
        driver_id: 'vault',
        node_id: 'archive-de-1',
        object_key: 'clubs/club-fc-isartal/archive/saison-2024-cut.mp4',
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
        owner_scope: 'club:club-tsv-bergkirchen',
        club_id: 'club-tsv-bergkirchen',
        source_qualified_node_id: 's3:garage-eu-1',
        target_qualified_node_id: null,
        status: 'SUCCEEDED',
        objects_processed: 4,
        bytes_processed: Math.round(11.4 * BYTES_PER_GIB),
        summary: 'Initialer Verbrauchsabgleich: 4 Objekte auf s3:garage-eu-1 verifiziert.',
        created_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
      },
    ],
    nextCleanupId: 3,
    nextJobId: 2,
  };

  return {
    schemaName: 'plugin_storage',
    async query<T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<{ rows: T[]; rowCount: number }> {
      const normalized = sql.replace(/\s+/g, ' ').trim().toUpperCase();

      if (normalized.startsWith('SELECT DEFAULT_QUALIFIED_NODE_ID FROM STORAGE_QUOTA_POLICIES')) {
        const clubPolicy = state.policies.get('club');
        return {
          rows: [{ default_qualified_node_id: clubPolicy?.default_qualified_node_id ?? null }] as T[],
          rowCount: 1,
        };
      }

      if (normalized.startsWith('SELECT ID, SCOPE_TYPE, DEFAULT_QUOTA_BYTES')) {
        const scopeType = String(params[0] ?? 'club');
        const row = state.policies.get(scopeType);
        return { rows: row ? ([{ ...row }] as T[]) : [], rowCount: row ? 1 : 0 };
      }

      if (normalized.startsWith('INSERT INTO STORAGE_QUOTA_POLICIES')) {
        const scopeType = (params[1] === 'user' ? 'user' : 'club') as 'club' | 'user';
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

      if (normalized.startsWith('SELECT ID, DRIVER_ID, NODE_ID, OBJECT_KEY FROM CLEANUP_QUEUE') ||
          normalized.startsWith('SELECT ID, DRIVER_ID, NODE_ID, OBJECT_KEY, ATTEMPTS')) {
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

      if (normalized.startsWith('INSERT INTO STORAGE_JOB_RUNS')) {
        const job = {
          id: state.nextJobId++,
          job_type: params[0] as 'RECONCILE' | 'MIGRATE' | 'CLEANUP',
          owner_scope: (params[1] as string | null) ?? null,
          club_id: (params[2] as string | null) ?? null,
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

function buildClubStorage(
  nodeId: string,
  quotaBytes: number | null,
  usedBytes: number,
  softLimitPercent: number
): ClubSpeicherStatus {
  const auslastungProzent =
    quotaBytes !== null && quotaBytes > 0 ? Number(((usedBytes / quotaBytes) * 100).toFixed(2)) : null;
  const softLimitErreicht = auslastungProzent !== null && auslastungProzent >= softLimitPercent;
  const hardLimitErreicht = auslastungProzent !== null && auslastungProzent >= 100;
  return {
    nodeId,
    quotaBytes,
    usedBytes,
    softLimitPercent,
    auslastungProzent,
    softLimitErreicht,
    hardLimitErreicht,
  };
}

function createMockWorkbenchRuntime() {
  const db = createInMemoryPluginDb();
  const plugin = createStorageBackendPlugin();
  let driversEnabled = true;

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
        endpoint: 'https://s3.eu-central.sideline.local',
        region: 'eu-central-1',
        bucket: 'sideline-clubs-eu',
      },
      {
        driverId: 's3',
        nodeId: 'r2-eu-west',
        qualifiedNodeId: 's3:r2-eu-west',
        label: 'Cloudflare R2 Europa West',
        status: 'ACTIVE',
        isDefault: false,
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
        endpoint: 'https://minio-old.sideline.local',
        region: 'eu-central-1',
        bucket: 'sideline-legacy',
      },
    ],
    initialObjects: {
      'garage-eu-1': [
        {
          key: 'clubs/club-tsv-bergkirchen/videos/spieltag-12.mp4',
          body: makeFakeBytes(420_000, 11),
          contentType: 'video/mp4',
          etag: computeSimpleEtag(makeFakeBytes(420_000, 11)),
          lastModified: new Date().toISOString(),
        },
        {
          key: 'clubs/club-tsv-bergkirchen/playbooks/offense-2026.pdf',
          body: makeFakeBytes(145_000, 12),
          contentType: 'application/pdf',
          etag: computeSimpleEtag(makeFakeBytes(145_000, 12)),
          lastModified: new Date().toISOString(),
        },
        {
          key: 'clubs/club-fc-isartal/videos/derby-cut.mp4',
          body: makeFakeBytes(610_000, 21),
          contentType: 'video/mp4',
          etag: computeSimpleEtag(makeFakeBytes(610_000, 21)),
          lastModified: new Date().toISOString(),
        },
        {
          key: 'clubs/club-sg-viktoria/videos/training-a.mp4',
          body: makeFakeBytes(350_000, 31),
          contentType: 'video/mp4',
          etag: computeSimpleEtag(makeFakeBytes(350_000, 31)),
          lastModified: new Date().toISOString(),
        },
        {
          key: 'clubs/club-sv-altona/videos/spiel-u19.mp4',
          body: makeFakeBytes(280_000, 41),
          contentType: 'video/mp4',
          etag: computeSimpleEtag(makeFakeBytes(280_000, 41)),
          lastModified: new Date().toISOString(),
        },
        {
          key: 'users/22222222-2222-4222-8222-222222222222/clips/analyse-01.mp4',
          body: makeFakeBytes(310_000, 71),
          contentType: 'video/mp4',
          etag: computeSimpleEtag(makeFakeBytes(310_000, 71)),
          lastModified: new Date().toISOString(),
        },
        {
          key: 'users/33333333-3333-4333-8333-333333333333/clips/scouting-final.mp4',
          body: makeFakeBytes(490_000, 72),
          contentType: 'video/mp4',
          etag: computeSimpleEtag(makeFakeBytes(490_000, 72)),
          lastModified: new Date().toISOString(),
        },
      ],
      'r2-eu-west': [
        {
          key: 'clubs/club-eintracht-akademie/videos/master-feed-4k.mp4',
          body: makeFakeBytes(512_000, 51),
          contentType: 'video/mp4',
          etag: computeSimpleEtag(makeFakeBytes(512_000, 51)),
          lastModified: new Date().toISOString(),
        },
        {
          key: 'clubs/club-sc-rhein-main/videos/jugend-cup.mp4',
          body: makeFakeBytes(190_000, 61),
          contentType: 'video/mp4',
          etag: computeSimpleEtag(makeFakeBytes(190_000, 61)),
          lastModified: new Date().toISOString(),
        },
        {
          key: 'users/55555555-5555-4555-8555-555555555555/raw/highlight-reel.mp4',
          body: makeFakeBytes(620_000, 75),
          contentType: 'video/mp4',
          etag: computeSimpleEtag(makeFakeBytes(620_000, 75)),
          lastModified: new Date().toISOString(),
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
        endpoint: 'sftp://vault-de-1.sideline.local',
        region: 'fsn1',
      },
    ],
    initialObjects: {
      'archive-de-1': [],
    },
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

  const clubs = new Map<string, ClubKontext>([
    [
      'club-tsv-bergkirchen',
      {
        id: 'club-tsv-bergkirchen',
        slug: 'tsv-bergkirchen',
        name: 'TSV Bergkirchen',
        speicher: buildClubStorage(
          's3:garage-eu-1',
          25 * BYTES_PER_GIB,
          Math.round(11.4 * BYTES_PER_GIB),
          90
        ),
        metadata: {},
        erstelltAm: '2025-08-14T10:00:00.000Z',
      },
    ],
    [
      'club-fc-isartal',
      {
        id: 'club-fc-isartal',
        slug: 'fc-isartal-1924',
        name: 'FC Isartal 1924',
        speicher: buildClubStorage(
          's3:garage-eu-1',
          50 * BYTES_PER_GIB,
          Math.round(46.8 * BYTES_PER_GIB),
          90
        ),
        metadata: {},
        erstelltAm: '2025-09-02T12:00:00.000Z',
      },
    ],
    [
      'club-sg-viktoria',
      {
        id: 'club-sg-viktoria',
        slug: 'sg-viktoria-nord',
        name: 'SG Viktoria Nord',
        speicher: buildClubStorage(
          's3:garage-eu-1',
          10 * BYTES_PER_GIB,
          Math.round(10.2 * BYTES_PER_GIB),
          90
        ),
        metadata: {},
        erstelltAm: '2025-10-19T08:30:00.000Z',
      },
    ],
    [
      'club-sv-altona',
      {
        id: 'club-sv-altona',
        slug: 'sv-blau-weiss-altona',
        name: 'SV Blau-Weiß Altona',
        speicher: buildClubStorage(
          's3:garage-eu-1',
          null,
          Math.round(6.3 * BYTES_PER_GIB),
          90
        ),
        metadata: {},
        erstelltAm: '2025-05-01T14:20:00.000Z',
      },
    ],
    [
      'club-sc-rhein-main',
      {
        id: 'club-sc-rhein-main',
        slug: 'sc-rhein-main-jugend',
        name: 'SC Rhein-Main Jugend',
        speicher: buildClubStorage(
          's3:r2-eu-west',
          null,
          Math.round(840 * BYTES_PER_MIB),
          90
        ),
        metadata: {},
        erstelltAm: '2025-06-11T16:45:00.000Z',
      },
    ],
    [
      'club-eintracht-akademie',
      {
        id: 'club-eintracht-akademie',
        slug: 'eintracht-medienakademie',
        name: 'Eintracht Medienakademie',
        speicher: buildClubStorage(
          's3:r2-eu-west',
          null,
          Math.round(142.5 * BYTES_PER_GIB),
          90
        ),
        metadata: {},
        erstelltAm: '2025-03-22T09:15:00.000Z',
      },
    ],
  ]);

  const users = new Map<string, UserSpeicherUebersichtEintrag>([
    [
      '11111111-1111-4111-8111-111111111111',
      {
        uuid: '11111111-1111-4111-8111-111111111111',
        benutzername: 'anna.coach',
        vollerName: 'Anna Weber',
        speicher: buildClubStorage('s3:garage-eu-1', 0, 0, 90),
      },
    ],
    [
      '22222222-2222-4222-8222-222222222222',
      {
        uuid: '22222222-2222-4222-8222-222222222222',
        benutzername: 'lukas.video',
        vollerName: 'Lukas Meyer',
        speicher: buildClubStorage(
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
        speicher: buildClubStorage(
          's3:garage-eu-1',
          1 * BYTES_PER_GIB,
          940 * BYTES_PER_MIB,
          90
        ),
      },
    ],
    [
      '44444444-4444-4444-8444-444444444444',
      {
        uuid: '44444444-4444-4444-8444-444444444444',
        benutzername: 'tom.analyst',
        vollerName: 'Tom Berger',
        speicher: buildClubStorage(
          's3:garage-eu-1',
          500 * BYTES_PER_MIB,
          512 * BYTES_PER_MIB,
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
        speicher: buildClubStorage('s3:r2-eu-west', null, 4 * BYTES_PER_GIB, 90),
      },
    ],
  ]);

  const buildTeamStorage = (
    quotaBytes: number | null,
    usedBytes: number,
    softLimitPercent: number
  ): TeamSpeicherStatus => {
    const auslastungProzent =
      quotaBytes !== null && quotaBytes > 0
        ? Number(((usedBytes / quotaBytes) * 100).toFixed(2))
        : null;
    const isZero = quotaBytes === 0;
    return {
      quotaBytes,
      usedBytes,
      softLimitPercent,
      auslastungProzent,
      softLimitErreicht: isZero || (auslastungProzent !== null && auslastungProzent >= softLimitPercent),
      hardLimitErreicht: isZero || (auslastungProzent !== null && auslastungProzent >= 100),
    };
  };

  const teams = new Map<string, TeamSpeicherUebersichtEintrag>([
    [
      'team-herren-1',
      {
        teamId: 'team-herren-1',
        clubId: 'club-tsv-bergkirchen',
        slug: 'herren-1',
        name: '1. Herren',
        status: 'ACTIVE',
        speicher: buildTeamStorage(10 * BYTES_PER_GIB, Math.round(7.4 * BYTES_PER_GIB), 90),
      },
    ],
    [
      'team-u19',
      {
        teamId: 'team-u19',
        clubId: 'club-tsv-bergkirchen',
        slug: 'u19-junioren',
        name: 'U19 Junioren',
        status: 'ACTIVE',
        speicher: buildTeamStorage(null, Math.round(3.1 * BYTES_PER_GIB), 90),
      },
    ],
    [
      'team-damen-1',
      {
        teamId: 'team-damen-1',
        clubId: 'club-tsv-bergkirchen',
        slug: 'damen-1',
        name: '1. Damen',
        status: 'ACTIVE',
        speicher: buildTeamStorage(5 * BYTES_PER_GIB, Math.round(4.6 * BYTES_PER_GIB), 85),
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

  const coreAdmin: PluginCoreAdminScope = {
    org: {
      async listClubs() {
        return Array.from(clubs.values()).map((c) => ({
          ...c,
          speicher: { ...c.speicher },
        }));
      },
    },
    storageQuota: {
      async getClubStorage(clubId) {
        const club = clubs.get(clubId);
        return club ? { ...club.speicher } : null;
      },
      async setClubQuota(clubId, { quotaBytes, softLimitPercent }) {
        const club = clubs.get(clubId);
        if (!club) return null;
        club.speicher = buildClubStorage(
          club.speicher.nodeId,
          quotaBytes,
          club.speicher.usedBytes,
          softLimitPercent ?? club.speicher.softLimitPercent
        );
        return { ...club.speicher };
      },
      async reconcileClubUsage(clubId, exactUsedBytes) {
        const club = clubs.get(clubId);
        if (!club) return null;
        club.speicher = buildClubStorage(
          club.speicher.nodeId,
          club.speicher.quotaBytes,
          exactUsedBytes,
          club.speicher.softLimitPercent
        );
        return { ...club.speicher };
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
        const user = users.get(userUuid);
        return user ? { ...user.speicher } : null;
      },
      async setUserQuota(userUuid, { quotaBytes, softLimitPercent }) {
        const user = users.get(userUuid);
        if (!user) return null;
        user.speicher = buildClubStorage(
          user.speicher.nodeId,
          quotaBytes,
          user.speicher.usedBytes,
          softLimitPercent ?? user.speicher.softLimitPercent
        );
        return { ...user.speicher };
      },
      async reconcileUserUsage(userUuid, exactUsedBytes) {
        const user = users.get(userUuid);
        if (!user) return null;
        user.speicher = buildClubStorage(
          user.speicher.nodeId,
          user.speicher.quotaBytes,
          exactUsedBytes,
          user.speicher.softLimitPercent
        );
        return { ...user.speicher };
      },
      async getDefaultUserQuota() {
        return { ...coreDefaultUserQuota };
      },
      async setDefaultUserQuota(params) {
        coreDefaultUserQuota = { ...params };
        return { ...coreDefaultUserQuota };
      },
      async listTeamStorages(clubId) {
        return Array.from(teams.values())
          .filter((t) => t.clubId === clubId)
          .map((t) => ({ ...t, speicher: { ...t.speicher } }));
      },
      async getTeamStorage(teamId) {
        const team = teams.get(teamId);
        return team ? { ...team.speicher } : null;
      },
      async setTeamQuota(teamId, { quotaBytes, softLimitPercent }) {
        const team = teams.get(teamId);
        if (!team) return null;
        team.speicher = buildTeamStorage(
          quotaBytes,
          team.speicher.usedBytes,
          softLimitPercent ?? team.speicher.softLimitPercent
        );
        return { ...team.speicher };
      },
      async reconcileTeamUsage(teamId, exactUsedBytes) {
        const team = teams.get(teamId);
        if (!team) return null;
        team.speicher = buildTeamStorage(
          team.speicher.quotaBytes,
          exactUsedBytes,
          team.speicher.softLimitPercent
        );
        return { ...team.speicher };
      },
    },
    storageNodes: {
      async getClubNode(clubId) {
        return clubs.get(clubId)?.speicher.nodeId ?? null;
      },
      async assignClubNode(clubId, nodeId) {
        const club = clubs.get(clubId);
        if (!club) return null;
        club.speicher = buildClubStorage(
          nodeId,
          club.speicher.quotaBytes,
          club.speicher.usedBytes,
          club.speicher.softLimitPercent
        );
        return { ...club.speicher };
      },
      async getUserNode(userUuid) {
        return users.get(userUuid)?.speicher.nodeId ?? null;
      },
      async assignUserNode(userUuid, nodeId) {
        const user = users.get(userUuid);
        if (!user) return null;
        user.speicher = buildClubStorage(
          nodeId,
          user.speicher.quotaBytes,
          user.speicher.usedBytes,
          user.speicher.softLimitPercent
        );
        return { ...user.speicher };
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

  const previewClubId = 'club-tsv-bergkirchen';

  const approvedCaps = new Set<PrivilegiertePluginPermission>([
    'storage:provider',
    'core:storage-quota-manage',
    'core:storage-nodes-manage',
  ]);

  const computeIsByoNode = async (nodeId: string, ownerScope: StorageNodeOwnerScope) => {
    if (!nodeId || nodeId === 'default') return false;
    const allNodes = await coreAdmin.storageDrivers!.listAllNodes();
    const found = allNodes.find((n) => n.qualifiedNodeId === nodeId);
    return Boolean(found && found.ownerScope === ownerScope);
  };

  const createSelfServiceScopeFor = (
    ownerScope: `user:${string}` | `club:${string}`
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
      const cid = ownerScope.slice('club:'.length);
      const c = clubs.get(cid);
      if (!c) return null;
      const istByoNode = await computeIsByoNode(c.speicher.nodeId, ownerScope);
      return { ...c.speicher, istByoNode };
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
        u.speicher = buildClubStorage(
          resolvedNodeId,
          u.speicher.quotaBytes,
          u.speicher.usedBytes,
          u.speicher.softLimitPercent
        );
        const istByoNode = await computeIsByoNode(u.speicher.nodeId, ownerScope);
        return { ...u.speicher, istByoNode };
      }
      const cid = ownerScope.slice('club:'.length);
      const c = clubs.get(cid);
      if (!c) return null;
      c.speicher = buildClubStorage(
        resolvedNodeId,
        c.speicher.quotaBytes,
        c.speicher.usedBytes,
        c.speicher.softLimitPercent
      );
      const istByoNode = await computeIsByoNode(c.speicher.nodeId, ownerScope);
      return { ...c.speicher, istByoNode };
    },
  });

  const makeApiFetch =
    (mode: 'system' | 'account' | 'club') =>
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

      const activeClub = mode === 'club' ? (clubs.get(previewClubId) ?? null) : null;
      const ctx: PluginBackendKontext = {
        pluginId: manifest.id,
        manifest,
        db,
        coreAdmin,
        selfServiceStorage:
          mode === 'account'
            ? createSelfServiceScopeFor(`user:${previewAccountUser.uuid}`)
            : mode === 'club'
              ? createSelfServiceScopeFor(`club:${previewClubId}`)
              : undefined,
        user: mode === 'system' ? sysadminUser : previewAccountUser,
        locale: 'de',
        club: activeClub ? { ...activeClub, speicher: { ...activeClub.speicher } } : null,
        team: null,
        isReadOnly: false,
        clubRolle: mode === 'club' ? 'CLUB_ADMIN' : null,
        effektiveTeamRolle: null,
        userGroups: [],
        hasPermission: (p) => manifest.permissions.includes(p),
        hasApprovedCapability: (c) => approvedCaps.has(c),
      };

      const res = await plugin.handleRequest!(
        {
          method: (init?.method ?? 'GET').toUpperCase(),
          path: url.pathname,
          scope: mode === 'account' ? 'user' : mode === 'club' ? 'club' : 'system',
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
    getPreviewClub: () => clubs.get(previewClubId) ?? null,
    apiFetchSystem: makeApiFetch('system'),
    apiFetchAccount: makeApiFetch('account'),
    apiFetchClub: makeApiFetch('club'),
    setDriversEnabled(enabled: boolean) {
      driversEnabled = enabled;
    },
    getCoreDefaultQuota: () => coreDefaultQuota,
  };
}

type PreviewPanelId = 'account-storage' | 'club-storage' | 'storage-overview' | 'storage-quotas';

export function PreviewApp() {
  const runtimeRef = useRef<ReturnType<typeof createMockWorkbenchRuntime> | null>(null);
  if (!runtimeRef.current) {
    runtimeRef.current = createMockWorkbenchRuntime();
  }
  const runtime = runtimeRef.current;

  const [activePanel, setActivePanel] = useState<PreviewPanelId>('account-storage');
  const [locale, setLocale] = useState<UnterstuetzteSprache>('de');
  const [themeMode, setThemeMode] = useState<'dark' | 'light'>('dark');
  const [driversActive, setDriversActive] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  const handleToggleDrivers = useCallback(() => {
    const next = !driversActive;
    runtime.setDriversEnabled(next);
    setDriversActive(next);
    setRefreshTick((n) => n + 1);
  }, [driversActive, runtime]);

  const panelMeta = useMemo(() => {
    switch (activePanel) {
      case 'account-storage':
        return {
          section: locale === 'en' ? 'Account Settings' : 'Konto-Einstellungen',
          label: locale === 'en' ? 'My Storage' : 'Mein Speicher',
          path: '/settings/account/my-storage',
          target: 'account' as const,
          roleLabel: 'User (lukas.video)',
          apiFetch: runtime.apiFetchAccount,
          user: runtime.previewAccountUser,
          club: null,
        };
      case 'club-storage':
        return {
          section: locale === 'en' ? 'Club Settings' : 'Vereins-Einstellungen',
          label: locale === 'en' ? 'Club Storage' : 'Vereins-Speicher',
          path: '/admin/club/club-storage',
          target: 'club' as const,
          roleLabel: 'CLUB_ADMIN (TSV Bergkirchen)',
          apiFetch: runtime.apiFetchClub,
          user: runtime.previewAccountUser,
          club: runtime.getPreviewClub(),
        };
      case 'storage-overview':
        return {
          section: 'System Admin',
          label: locale === 'en' ? 'Storage Overview & Drivers' : 'Speicher-Übersicht & Driver',
          path: '/admin/system/storage-overview',
          target: 'system' as const,
          roleLabel: 'Sysadmin',
          apiFetch: runtime.apiFetchSystem,
          user: runtime.sysadminUser,
          club: null,
        };
      default:
        return {
          section: 'System Admin',
          label: locale === 'en' ? 'Storage Quotas' : 'Speicher-Quotas',
          path: '/admin/system/storage-quotas',
          target: 'system' as const,
          roleLabel: 'Sysadmin',
          apiFetch: runtime.apiFetchSystem,
          user: runtime.sysadminUser,
          club: null,
        };
    }
  }, [activePanel, locale, runtime]);

  return (
    <div
      data-preview-theme={themeMode}
      className="min-h-screen bg-sl-canvas text-sl-primary"
    >
      {/* Top Bar Contract: 1-line Brand — Breadcrumb Nav — 1 Primary Action */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-8 border-b border-sl-border bg-sl-topbar px-6">
        <span className="font-display text-base font-bold tracking-tight text-sl-heading whitespace-nowrap shrink-0">
          SidelineOS
        </span>

        <nav
          aria-label="Breadcrumb"
          className="hidden items-center gap-2 text-xs text-sl-muted md:flex"
        >
          <span className="whitespace-nowrap">{panelMeta.section}</span>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-sl-heading whitespace-nowrap">{panelMeta.label}</span>
        </nav>

        <button
          type="button"
          onClick={() => setLocale((prev) => (prev === 'de' ? 'en' : 'de'))}
          className="rounded-lg border border-sl-border bg-sl-elevated px-3 py-1.5 font-mono text-xs font-medium text-sl-heading whitespace-nowrap shrink-0 transition-colors hover:border-sl-accent"
        >
          {locale === 'de' ? 'Deutsch / EN' : 'English / DE'}
        </button>
      </header>

      <div className="mx-auto flex max-w-[1440px]">
        {/* Sidebar Navigation (256px) */}
        <aside className="hidden w-64 shrink-0 border-r border-sl-border bg-sl-topbar/50 px-4 py-6 lg:block">
          <div className="mb-2 px-3 text-xs font-medium text-sl-subtle">
            {locale === 'en' ? 'Self-Service (BYO)' : 'Self-Service (BYO)'}
          </div>
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => setActivePanel('account-storage')}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                activePanel === 'account-storage'
                  ? 'bg-sl-elevated text-sl-heading'
                  : 'text-sl-muted hover:bg-sl-surface hover:text-sl-heading'
              }`}
            >
              <HardDrive className="h-4 w-4 shrink-0 text-sl-accent" />
              <span className="truncate">
                {locale === 'en' ? 'My Storage' : 'Mein Speicher'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActivePanel('club-storage')}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                activePanel === 'club-storage'
                  ? 'bg-sl-elevated text-sl-heading'
                  : 'text-sl-muted hover:bg-sl-surface hover:text-sl-heading'
              }`}
            >
              <Building2 className="h-4 w-4 shrink-0 text-sl-accent" />
              <span className="truncate">
                {locale === 'en' ? 'Club Storage' : 'Vereins-Speicher'}
              </span>
            </button>
          </nav>

          <div className="mt-6 mb-2 px-3 text-xs font-medium text-sl-subtle">System Settings</div>
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => setActivePanel('storage-overview')}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                activePanel === 'storage-overview'
                  ? 'bg-sl-elevated text-sl-heading'
                  : 'text-sl-muted hover:bg-sl-surface hover:text-sl-heading'
              }`}
            >
              <Database className="h-4 w-4 shrink-0 text-sl-accent" />
              <span className="truncate">
                {locale === 'en' ? 'Storage & Drivers' : 'Speicher & Driver'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActivePanel('storage-quotas')}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                activePanel === 'storage-quotas'
                  ? 'bg-sl-elevated text-sl-heading'
                  : 'text-sl-muted hover:bg-sl-surface hover:text-sl-heading'
              }`}
            >
              <Gauge className="h-4 w-4 shrink-0 text-sl-accent" />
              <span className="truncate">
                {locale === 'en' ? 'Storage Quotas' : 'Speicher-Quotas'}
              </span>
            </button>
          </nav>

          {/* Workbench Simulation Controls */}
          <div className="mt-8 border-t border-sl-border pt-6">
            <div className="mb-2 px-3 text-xs font-medium text-sl-subtle">
              Preview Workbench
            </div>
            <div className="space-y-2 px-3 text-xs text-sl-muted">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-sl-success-text" />
                <span className="truncate">
                  {panelMeta.roleLabel} · SDK {manifest.sdkVersion}
                </span>
              </div>
              <div className="font-mono text-[11px] text-sl-subtle">{panelMeta.path}</div>
              <button
                type="button"
                onClick={handleToggleDrivers}
                className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-sl-border bg-sl-surface px-3 py-2 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading"
              >
                <PlugZap className="h-3.5 w-3.5" />
                <span>
                  {driversActive
                    ? locale === 'en'
                      ? 'Simulate No Drivers'
                      : 'Ohne Driver simulieren'
                    : locale === 'en'
                      ? 'Restore Mock Drivers'
                      : 'Mock-Driver aktivieren'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-sl-border bg-sl-surface px-3 py-2 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading"
              >
                {themeMode === 'dark' ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : (
                  <Moon className="h-3.5 w-3.5" />
                )}
                <span>{themeMode === 'dark' ? 'Light Theme testen' : 'Dark Theme testen'}</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="min-w-0 flex-1 px-5 py-6 sm:px-8 lg:px-10">
          {/* Mobile Panel Switcher */}
          <div className="mb-6 flex flex-wrap items-center gap-2 lg:hidden">
            {(
              [
                { id: 'account-storage', label: locale === 'en' ? 'My Storage' : 'Mein Speicher' },
                { id: 'club-storage', label: locale === 'en' ? 'Club Storage' : 'Verein' },
                { id: 'storage-overview', label: locale === 'en' ? 'Drivers' : 'Driver' },
                { id: 'storage-quotas', label: locale === 'en' ? 'Quotas' : 'Quotas' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePanel(item.id)}
                className={`rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap ${
                  activePanel === item.id
                    ? 'bg-sl-elevated text-sl-heading'
                    : 'border border-sl-border text-sl-muted'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <StorageSettingsPanels
            key={`${activePanel}-${refreshTick}`}
            panelId={activePanel}
            target={panelMeta.target}
            club={panelMeta.club}
            team={null}
            user={panelMeta.user}
            locale={locale}
            apiFetch={panelMeta.apiFetch}
            onContextRefresh={async () => {
              // Core-Kontext-Refresh im Preview bereits über gemeinsamen State aktuell
            }}
          />
        </main>
      </div>
    </div>
  );
}
