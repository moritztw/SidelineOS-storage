import type {
  BenutzerSpeicherStatus,
  SpaceDepth,
  SpaceKind,
  SpaceSpeicherStatus,
  SpaceStatus,
  SpaceStorageMode,
  StorageDriverNodeDescriptor,
} from '@sidelineos/plugin-sdk';
import type {
  ApplyDefaultQuotaResult,
  ChildSpaceStorageOverviewDTO,
  CleanupProcessResult,
  CleanupQueueEntryDTO,
  DriverNodeHealthDTO,
  DriversOverviewResponseDTO,
  LocationsListResponseDTO,
  MigrateScopeObjectsInput,
  MigrateScopeObjectsResult,
  MigrateSpaceNodeResult,
  MigrateUserNodeResult,
  PluginStatusDTO,
  QuotaPolicyUpdateInput,
  QuotaUpdateInput,
  ReconcileSpaceUsageResult,
  ReconcileUserUsageResult,
  SelfServiceActivateResultDTO,
  SelfServiceOverviewDTO,
  SelfServiceTestResultDTO,
  SpaceStorageOverviewDTO,
  StorageJobRunDTO,
  StorageQuotaPolicyDTO,
  UserStorageOverviewDTO,
} from '../types/storage';

export type ApiFetchFn = (subPfad: string, init?: RequestInit) => Promise<Response>;

export class StorageApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly lockOwnerNode?: string | null;
  readonly lockExpiresAt?: string | null;

  constructor(
    status: number,
    message: string,
    code?: string,
    extra?: { lockOwnerNode?: string | null; lockExpiresAt?: string | null }
  ) {
    super(message);
    this.name = 'StorageApiError';
    this.status = status;
    this.code = code;
    this.lockOwnerNode = extra?.lockOwnerNode ?? null;
    this.lockExpiresAt = extra?.lockExpiresAt ?? null;
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { fehler: text };
    }
  }
  if (!res.ok) {
    const msg =
      typeof data.fehler === 'string'
        ? data.fehler
        : typeof data.error === 'string'
          ? data.error
          : `Anfrage fehlgeschlagen (HTTP ${res.status})`;
    const code = typeof data.code === 'string' ? data.code : undefined;
    throw new StorageApiError(res.status, msg, code, {
      lockOwnerNode: typeof data.lockOwnerNode === 'string' ? data.lockOwnerNode : null,
      lockExpiresAt: typeof data.lockExpiresAt === 'string' ? data.lockExpiresAt : null,
    });
  }
  return data as T;
}

interface RawStorageStatusFields {
  nodeId?: unknown;
  istByoNode?: unknown;
  geerbterPoolSpaceId?: unknown;
  inheritedPoolSpaceId?: unknown;
  quotaBytes?: unknown;
  usedBytes?: unknown;
  softLimitPercent?: unknown;
  auslastungProzent?: unknown;
  softLimitErreicht?: unknown;
  hardLimitErreicht?: unknown;
  explicitUnlimited?: unknown;
  speicher?: Partial<SpaceSpeicherStatus> & Record<string, unknown>;
}

interface RawSpaceStorageItem extends RawStorageStatusFields {
  id?: unknown;
  spaceId?: unknown;
  parentSpaceId?: unknown;
  rootSpaceId?: unknown;
  depth?: unknown;
  slug?: unknown;
  name?: unknown;
  kind?: unknown;
  status?: unknown;
  storageMode?: unknown;
}

interface RawUserStorageItem extends RawStorageStatusFields {
  uuid?: unknown;
  benutzername?: unknown;
  vollerName?: unknown;
}

function toFiniteOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeStatusFields(raw: RawStorageStatusFields) {
  const speicher =
    raw.speicher && typeof raw.speicher === 'object' ? raw.speicher : undefined;

  const nodeIdRaw = speicher?.nodeId ?? raw.nodeId;
  const nodeId = typeof nodeIdRaw === 'string' && nodeIdRaw.trim().length > 0 ? nodeIdRaw : 'default';

  const istByoNode = Boolean(speicher?.istByoNode ?? raw.istByoNode);
  const inheritedPoolSpaceId =
    typeof speicher?.geerbterPoolSpaceId === 'string'
      ? speicher.geerbterPoolSpaceId
      : typeof raw.inheritedPoolSpaceId === 'string'
        ? raw.inheritedPoolSpaceId
        : typeof raw.geerbterPoolSpaceId === 'string'
          ? raw.geerbterPoolSpaceId
          : null;

  const quotaBytes = toFiniteOrNull(
    speicher && 'quotaBytes' in speicher ? speicher.quotaBytes : raw.quotaBytes
  );
  const usedBytes = Math.max(
    0,
    toFiniteOrNull(speicher && 'usedBytes' in speicher ? speicher.usedBytes : raw.usedBytes) ?? 0
  );
  const softLimitPercent =
    toFiniteOrNull(
      speicher && 'softLimitPercent' in speicher
        ? speicher.softLimitPercent
        : raw.softLimitPercent
    ) ?? 90;

  const rawPct = toFiniteOrNull(
    speicher && 'auslastungProzent' in speicher
      ? speicher.auslastungProzent
      : raw.auslastungProzent
  );
  const auslastungProzent =
    rawPct !== null
      ? rawPct
      : quotaBytes !== null && quotaBytes > 0
        ? Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10)
        : null;

  const softLimitErreicht = Boolean(
    speicher && 'softLimitErreicht' in speicher
      ? speicher.softLimitErreicht
      : raw.softLimitErreicht !== undefined
        ? raw.softLimitErreicht
        : auslastungProzent !== null && auslastungProzent >= softLimitPercent
  );
  const hardLimitErreicht = Boolean(
    speicher && 'hardLimitErreicht' in speicher
      ? speicher.hardLimitErreicht
      : raw.hardLimitErreicht !== undefined
        ? raw.hardLimitErreicht
        : quotaBytes !== null && usedBytes >= quotaBytes
  );

  return {
    nodeId,
    istByoNode,
    inheritedPoolSpaceId,
    quotaBytes,
    usedBytes,
    softLimitPercent,
    auslastungProzent,
    softLimitErreicht,
    hardLimitErreicht,
  };
}

export function normalizeSpaceStorageItem(
  raw: RawSpaceStorageItem,
  explicitUnlimitedIds: ReadonlySet<string> = new Set()
): SpaceStorageOverviewDTO {
  const id = String(raw.id ?? raw.spaceId ?? '');
  const slug = String(raw.slug ?? id);
  const name = String(raw.name ?? (slug || id));
  const parentSpaceId = typeof raw.parentSpaceId === 'string' ? raw.parentSpaceId : null;
  const rootSpaceId = typeof raw.rootSpaceId === 'string' ? raw.rootSpaceId : id;
  const depthNum = Number(raw.depth ?? 0);
  const depth = (depthNum >= 0 && depthNum <= 3 ? depthNum : 0) as SpaceDepth;
  const kind = (typeof raw.kind === 'string' ? raw.kind : 'group') as SpaceKind;
  const status = (typeof raw.status === 'string' ? raw.status : 'ACTIVE') as SpaceStatus;
  const storageMode = (
    raw.storageMode === 'own' || raw.storageMode === 'inherit_parent'
      ? raw.storageMode
      : parentSpaceId === null
        ? 'own'
        : 'inherit_parent'
  ) as SpaceStorageMode;

  const fields = normalizeStatusFields(raw);
  const explicitUnlimited =
    fields.quotaBytes === null &&
    (raw.explicitUnlimited === true || explicitUnlimitedIds.has(id));

  return {
    id,
    parentSpaceId,
    rootSpaceId,
    depth,
    slug,
    name,
    kind,
    status,
    storageMode,
    ...fields,
    explicitUnlimited,
  };
}

export function normalizeUserStorageItem(
  raw: RawUserStorageItem,
  explicitUnlimitedUuids: ReadonlySet<string> = new Set()
): UserStorageOverviewDTO {
  const uuid = String(raw.uuid ?? '');
  const benutzername = String(raw.benutzername ?? uuid);
  const vollerName = String(raw.vollerName ?? benutzername);
  const fields = normalizeStatusFields(raw);
  const explicitUnlimited =
    fields.quotaBytes === null &&
    (raw.explicitUnlimited === true || explicitUnlimitedUuids.has(uuid));

  return {
    uuid,
    benutzername,
    vollerName,
    nodeId: fields.nodeId,
    istByoNode: fields.istByoNode,
    quotaBytes: fields.quotaBytes,
    usedBytes: fields.usedBytes,
    softLimitPercent: fields.softLimitPercent,
    auslastungProzent: fields.auslastungProzent,
    softLimitErreicht: fields.softLimitErreicht,
    hardLimitErreicht: fields.hardLimitErreicht,
    explicitUnlimited,
  };
}

function buildLocationsQueryString(params?: {
  nodeId?: string;
  pluginId?: string;
  entityUri?: string;
  prefix?: string;
  search?: string;
  limit?: number;
}): string {
  if (!params) return '';
  const search = new URLSearchParams();
  if (params.nodeId) search.set('nodeId', params.nodeId);
  if (params.pluginId) search.set('pluginId', params.pluginId);
  if (params.entityUri) search.set('entityUri', params.entityUri);
  if (params.prefix) search.set('prefix', params.prefix);
  if (params.search) search.set('search', params.search);
  if (params.limit) search.set('limit', String(params.limit));
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function createStorageApiClient(apiFetch: ApiFetchFn) {
  return {
    async getStatus(): Promise<PluginStatusDTO> {
      const res = await apiFetch('/status');
      return parseResponse<PluginStatusDTO>(res);
    },

    async getDrivers(): Promise<DriversOverviewResponseDTO> {
      const res = await apiFetch('/drivers');
      return parseResponse<DriversOverviewResponseDTO>(res);
    },

    async checkNodeHealth(driverId: string, nodeId: string): Promise<DriverNodeHealthDTO> {
      const res = await apiFetch(
        `/drivers/${encodeURIComponent(driverId)}/nodes/${encodeURIComponent(nodeId)}/health`
      );
      return parseResponse<DriverNodeHealthDTO>(res);
    },

    async getQuotaPolicy(): Promise<StorageQuotaPolicyDTO> {
      const res = await apiFetch('/quota-policy');
      return parseResponse<StorageQuotaPolicyDTO>(res);
    },

    async updateQuotaPolicy(input: QuotaPolicyUpdateInput): Promise<StorageQuotaPolicyDTO> {
      const res = await apiFetch('/quota-policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      return parseResponse<StorageQuotaPolicyDTO>(res);
    },

    async getUserQuotaPolicy(): Promise<StorageQuotaPolicyDTO> {
      const res = await apiFetch('/user-quota-policy');
      return parseResponse<StorageQuotaPolicyDTO>(res);
    },

    async updateUserQuotaPolicy(input: QuotaPolicyUpdateInput): Promise<StorageQuotaPolicyDTO> {
      const res = await apiFetch('/user-quota-policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      return parseResponse<StorageQuotaPolicyDTO>(res);
    },

    async applyDefaultQuota(spaceIds?: string[]): Promise<ApplyDefaultQuotaResult> {
      const res = await apiFetch('/quota-policy/apply-defaults', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(spaceIds ? { spaceIds } : {}),
      });
      return parseResponse<ApplyDefaultQuotaResult>(res);
    },

    /**
     * Lädt die Space-Speicherübersicht primär über den Plugin-Endpunkt `GET /spaces`,
     * fällt bei fehlendem `core:org-manage` auf Core-`GET /api/v3/admin/system/spaces-storage` zurück.
     */
    async listSpaces(explicitUnlimitedIds: string[] = []): Promise<SpaceStorageOverviewDTO[]> {
      const explicitSet = new Set(explicitUnlimitedIds);
      const res = await apiFetch('/spaces');
      if (res.ok) {
        const data = await parseResponse<{ spaces?: RawSpaceStorageItem[] }>(res);
        return (data.spaces ?? []).map((item) => normalizeSpaceStorageItem(item, explicitSet));
      }

      if (res.status === 404 && typeof window !== 'undefined') {
        const coreRes = await fetch('/api/v3/admin/system/spaces-storage', {
          credentials: 'include',
        });
        if (coreRes.ok) {
          const data = (await coreRes.json()) as {
            spaces?: RawSpaceStorageItem[];
          };
          const rawSpaces = Array.isArray(data.spaces) ? data.spaces : [];
          return rawSpaces.map((item) => normalizeSpaceStorageItem(item, explicitSet));
        }
      }

      return parseResponse<{ spaces: SpaceStorageOverviewDTO[] }>(res).then((d) => d.spaces ?? []);
    },

    async setSpaceQuota(
      spaceId: string,
      input: QuotaUpdateInput
    ): Promise<{ speicher: SpaceSpeicherStatus; explicitUnlimited: boolean }> {
      const res = await apiFetch(`/spaces/${encodeURIComponent(spaceId)}/quota`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      return parseResponse<{ speicher: SpaceSpeicherStatus; explicitUnlimited: boolean }>(res);
    },

    async reconcileSpace(spaceId: string, nodeId?: string): Promise<ReconcileSpaceUsageResult> {
      const res = await apiFetch(`/spaces/${encodeURIComponent(spaceId)}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nodeId ? { nodeId } : {}),
      });
      return parseResponse<ReconcileSpaceUsageResult>(res);
    },

    async assignSpaceNode(
      spaceId: string,
      nodeId: string
    ): Promise<{ speicher: SpaceSpeicherStatus; qualifiedNodeId: string }> {
      const res = await apiFetch(`/spaces/${encodeURIComponent(spaceId)}/node`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeId }),
      });
      return parseResponse<{ speicher: SpaceSpeicherStatus; qualifiedNodeId: string }>(res);
    },

    async migrateSpaceNode(
      spaceId: string,
      targetQualifiedNodeId: string,
      cleanupDelayMinutes = 60
    ): Promise<MigrateSpaceNodeResult> {
      const res = await apiFetch(`/spaces/${encodeURIComponent(spaceId)}/migrate-node`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetQualifiedNodeId, cleanupDelayMinutes }),
      });
      return parseResponse<MigrateSpaceNodeResult>(res);
    },

    async listSpaceLocations(
      spaceId: string,
      params?: { nodeId?: string; pluginId?: string; entityUri?: string; search?: string; limit?: number }
    ): Promise<LocationsListResponseDTO> {
      const res = await apiFetch(
        `/spaces/${encodeURIComponent(spaceId)}/locations${buildLocationsQueryString(params)}`
      );
      return parseResponse<LocationsListResponseDTO>(res);
    },

    async migrateSpaceObjects(
      spaceId: string,
      input: MigrateScopeObjectsInput
    ): Promise<MigrateScopeObjectsResult> {
      const res = await apiFetch(`/spaces/${encodeURIComponent(spaceId)}/migrate-objects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      return parseResponse<MigrateScopeObjectsResult>(res);
    },

    // ---- Benutzer-Speicherpools ----

    async listUsers(explicitUnlimitedUuids: string[] = []): Promise<UserStorageOverviewDTO[]> {
      const explicitSet = new Set(explicitUnlimitedUuids);
      const res = await apiFetch('/users');
      const data = await parseResponse<{ users?: RawUserStorageItem[] }>(res);
      return (data.users ?? []).map((item) => normalizeUserStorageItem(item, explicitSet));
    },

    async setUserQuota(
      userUuid: string,
      input: QuotaUpdateInput
    ): Promise<{ speicher: BenutzerSpeicherStatus; explicitUnlimited: boolean }> {
      const res = await apiFetch(`/users/${encodeURIComponent(userUuid)}/quota`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      return parseResponse<{ speicher: BenutzerSpeicherStatus; explicitUnlimited: boolean }>(res);
    },

    async reconcileUser(userUuid: string, nodeId?: string): Promise<ReconcileUserUsageResult> {
      const res = await apiFetch(`/users/${encodeURIComponent(userUuid)}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nodeId ? { nodeId } : {}),
      });
      return parseResponse<ReconcileUserUsageResult>(res);
    },

    async assignUserNode(
      userUuid: string,
      nodeId: string
    ): Promise<{ speicher: BenutzerSpeicherStatus; qualifiedNodeId: string }> {
      const res = await apiFetch(`/users/${encodeURIComponent(userUuid)}/node`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeId }),
      });
      return parseResponse<{ speicher: BenutzerSpeicherStatus; qualifiedNodeId: string }>(res);
    },

    async migrateUserNode(
      userUuid: string,
      targetQualifiedNodeId: string,
      cleanupDelayMinutes = 60
    ): Promise<MigrateUserNodeResult> {
      const res = await apiFetch(`/users/${encodeURIComponent(userUuid)}/migrate-node`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetQualifiedNodeId, cleanupDelayMinutes }),
      });
      return parseResponse<MigrateUserNodeResult>(res);
    },

    async listUserLocations(
      userUuid: string,
      params?: { nodeId?: string; pluginId?: string; entityUri?: string; search?: string; limit?: number }
    ): Promise<LocationsListResponseDTO> {
      const res = await apiFetch(
        `/users/${encodeURIComponent(userUuid)}/locations${buildLocationsQueryString(params)}`
      );
      return parseResponse<LocationsListResponseDTO>(res);
    },

    async migrateUserObjects(
      userUuid: string,
      input: MigrateScopeObjectsInput
    ): Promise<MigrateScopeObjectsResult> {
      const res = await apiFetch(`/users/${encodeURIComponent(userUuid)}/migrate-objects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      return parseResponse<MigrateScopeObjectsResult>(res);
    },

    // ---- Self-Service (Account & Space) ----

    async getSelfServiceOverview(): Promise<SelfServiceOverviewDTO> {
      const res = await apiFetch('/self-service/overview');
      return parseResponse<SelfServiceOverviewDTO>(res);
    },

    async listSelfServiceLocations(params?: {
      nodeId?: string;
      pluginId?: string;
      entityUri?: string;
      prefix?: string;
      search?: string;
      limit?: number;
    }): Promise<LocationsListResponseDTO> {
      const res = await apiFetch(`/self-service/locations${buildLocationsQueryString(params)}`);
      return parseResponse<LocationsListResponseDTO>(res);
    },

    async migrateSelfServiceObjects(
      input: MigrateScopeObjectsInput
    ): Promise<MigrateScopeObjectsResult> {
      const res = await apiFetch('/self-service/migrate-objects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      return parseResponse<MigrateScopeObjectsResult>(res);
    },

    async testSelfServiceNodeConfig(
      driverId: string,
      config: Record<string, unknown>
    ): Promise<SelfServiceTestResultDTO> {
      const res = await apiFetch('/self-service/nodes/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driverId, config }),
      });
      return parseResponse<SelfServiceTestResultDTO>(res);
    },

    async createSelfServiceNode(input: {
      driverId: string;
      label: string;
      config: Record<string, unknown>;
    }): Promise<{ node: StorageDriverNodeDescriptor }> {
      const res = await apiFetch('/self-service/nodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      return parseResponse<{ node: StorageDriverNodeDescriptor }>(res);
    },

    async updateSelfServiceNode(
      driverId: string,
      nodeId: string,
      input: { label: string; config: Record<string, unknown> }
    ): Promise<{ node: StorageDriverNodeDescriptor }> {
      const res = await apiFetch(
        `/self-service/nodes/${encodeURIComponent(driverId)}/${encodeURIComponent(nodeId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        }
      );
      return parseResponse<{ node: StorageDriverNodeDescriptor }>(res);
    },

    async deleteSelfServiceNode(
      driverId: string,
      nodeId: string
    ): Promise<{ deleted: true; qualifiedNodeId: string }> {
      const res = await apiFetch(
        `/self-service/nodes/${encodeURIComponent(driverId)}/${encodeURIComponent(nodeId)}`,
        { method: 'DELETE' }
      );
      return parseResponse<{ deleted: true; qualifiedNodeId: string }>(res);
    },

    async activateSelfServiceNode(input: {
      targetNodeId: string;
      migrateExisting: boolean;
      cleanupDelayMinutes?: number;
    }): Promise<SelfServiceActivateResultDTO> {
      const res = await apiFetch('/self-service/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      return parseResponse<SelfServiceActivateResultDTO>(res);
    },

    async listSelfServiceChildSpaces(): Promise<{
      childSpaces: ChildSpaceStorageOverviewDTO[];
      supported: boolean;
    }> {
      const res = await apiFetch('/self-service/child-spaces');
      return parseResponse<{ childSpaces: ChildSpaceStorageOverviewDTO[]; supported: boolean }>(res);
    },

    async setSelfServiceChildSpaceQuota(
      childSpaceId: string,
      input: QuotaUpdateInput
    ): Promise<{ speicher: SpaceSpeicherStatus }> {
      const res = await apiFetch(
        `/self-service/child-spaces/${encodeURIComponent(childSpaceId)}/quota`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        }
      );
      return parseResponse<{ speicher: SpaceSpeicherStatus }>(res);
    },

    // ---- Cleanup & Jobs ----

    async listCleanupQueue(
      limit = 100
    ): Promise<{ entries: CleanupQueueEntryDTO[]; dueCount: number; totalCount: number }> {
      const res = await apiFetch(`/cleanup-queue?limit=${limit}`);
      return parseResponse<{
        entries: CleanupQueueEntryDTO[];
        dueCount: number;
        totalCount: number;
      }>(res);
    },

    async processCleanupQueue(includeScheduled = false): Promise<CleanupProcessResult> {
      const res = await apiFetch('/cleanup-queue/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ includeScheduled }),
      });
      return parseResponse<CleanupProcessResult>(res);
    },

    async removeCleanupEntry(id: number): Promise<{ deleted: true; id: number }> {
      const res = await apiFetch(`/cleanup-queue/${id}`, { method: 'DELETE' });
      return parseResponse<{ deleted: true; id: number }>(res);
    },

    async listJobs(limit = 25): Promise<StorageJobRunDTO[]> {
      const res = await apiFetch(`/jobs?limit=${limit}`);
      const data = await parseResponse<{ jobs: StorageJobRunDTO[] }>(res);
      return data.jobs ?? [];
    },
  };
}

export type StorageApiClient = ReturnType<typeof createStorageApiClient>;
