import type {
  BenutzerSpeicherStatus,
  ClubSpeicherStatus,
  StorageDriverNodeDescriptor,
  TeamSpeicherStatus,
} from '@sidelineos/plugin-sdk';
import type {
  ApplyDefaultQuotaResult,
  CleanupProcessResult,
  CleanupQueueEntryDTO,
  ClubStorageOverviewDTO,
  DriverNodeHealthDTO,
  DriversOverviewResponseDTO,
  MigrateClubNodeResult,
  MigrateUserNodeResult,
  PluginStatusDTO,
  QuotaPolicyUpdateInput,
  QuotaUpdateInput,
  ReconcileClubUsageResult,
  ReconcileTeamUsageResult,
  ReconcileUserUsageResult,
  SelfServiceActivateResultDTO,
  SelfServiceOverviewDTO,
  SelfServiceTestResultDTO,
  StorageJobRunDTO,
  StorageQuotaPolicyDTO,
  TeamStorageOverviewDTO,
  UserStorageOverviewDTO,
} from '../types/storage';

export type ApiFetchFn = (subPfad: string, init?: RequestInit) => Promise<Response>;

export class StorageApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'StorageApiError';
    this.status = status;
    this.code = code;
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
    throw new StorageApiError(res.status, msg, code);
  }
  return data as T;
}

interface RawStorageStatusFields {
  nodeId?: unknown;
  quotaBytes?: unknown;
  usedBytes?: unknown;
  softLimitPercent?: unknown;
  auslastungProzent?: unknown;
  softLimitErreicht?: unknown;
  hardLimitErreicht?: unknown;
  explicitUnlimited?: unknown;
  speicher?: Partial<ClubSpeicherStatus> & Record<string, unknown>;
}

interface RawClubStorageItem extends RawStorageStatusFields {
  id?: unknown;
  slug?: unknown;
  name?: unknown;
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
        ? Number(((usedBytes / quotaBytes) * 100).toFixed(2))
        : null;

  const rawSoft =
    speicher && typeof speicher.softLimitErreicht === 'boolean'
      ? speicher.softLimitErreicht
      : typeof raw.softLimitErreicht === 'boolean'
        ? raw.softLimitErreicht
        : undefined;
  const rawHard =
    speicher && typeof speicher.hardLimitErreicht === 'boolean'
      ? speicher.hardLimitErreicht
      : typeof raw.hardLimitErreicht === 'boolean'
        ? raw.hardLimitErreicht
        : undefined;

  const softLimitErreicht =
    rawSoft ?? (auslastungProzent !== null && auslastungProzent >= softLimitPercent);
  const hardLimitErreicht =
    rawHard ?? (auslastungProzent !== null && auslastungProzent >= 100);

  return {
    nodeId,
    quotaBytes,
    usedBytes,
    softLimitPercent,
    auslastungProzent,
    softLimitErreicht,
    hardLimitErreicht,
    explicitUnlimited: raw.explicitUnlimited === true,
  };
}

/**
 * Normalisiert sowohl die verschachtelte Core-Antwort aus
 * `GET /api/v2/admin/system/clubs-storage` (`{ id, slug, name, speicher: { ... } }`)
 * als auch flache DTOs (z. B. aus `/clubs` in der Preview-Workbench).
 */
export function normalizeClubStorageOverview(raw: RawClubStorageItem): ClubStorageOverviewDTO {
  return {
    id: String(raw.id ?? ''),
    slug: String(raw.slug ?? ''),
    name: String(raw.name ?? ''),
    ...normalizeStatusFields(raw),
  };
}

export function normalizeUserStorageOverview(raw: RawUserStorageItem): UserStorageOverviewDTO {
  return {
    uuid: String(raw.uuid ?? ''),
    benutzername: String(raw.benutzername ?? ''),
    vollerName: String(raw.vollerName ?? raw.benutzername ?? ''),
    ...normalizeStatusFields(raw),
  };
}

export function createStorageApiClient(apiFetch: ApiFetchFn) {
  const request = async <T>(subPath: string, init?: RequestInit): Promise<T> => {
    const headers = new Headers(init?.headers ?? {});
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await apiFetch(subPath, { ...init, headers });
    return parseResponse<T>(res);
  };

  return {
    getStatus: () => request<PluginStatusDTO>('/status'),

    listDrivers: () => request<DriversOverviewResponseDTO>('/drivers'),

    checkDriverNodeHealth: (driverId: string, nodeId: string) =>
      request<DriverNodeHealthDTO>(
        `/drivers/${encodeURIComponent(driverId)}/nodes/${encodeURIComponent(nodeId)}/health`,
        { method: 'POST' }
      ),

    getQuotaPolicy: () => request<StorageQuotaPolicyDTO>('/quota-policy'),

    updateQuotaPolicy: (input: QuotaPolicyUpdateInput) =>
      request<StorageQuotaPolicyDTO>('/quota-policy', {
        method: 'PUT',
        body: JSON.stringify(input),
      }),

    getUserQuotaPolicy: () => request<StorageQuotaPolicyDTO>('/user-quota-policy'),

    updateUserQuotaPolicy: (input: QuotaPolicyUpdateInput) =>
      request<StorageQuotaPolicyDTO>('/user-quota-policy', {
        method: 'PUT',
        body: JSON.stringify(input),
      }),

    applyDefaultQuota: (clubIds?: string[]) =>
      request<ApplyDefaultQuotaResult>('/quota-policy/apply-defaults', {
        method: 'POST',
        body: JSON.stringify(clubIds ? { clubIds } : {}),
      }),

    /**
     * Lädt die Vereins-Speicherübersicht im Standalone-Preview über `/clubs`
     * und im Core-Betrieb über `/api/v2/admin/system/clubs-storage`.
     */
    listClubsStorage: async (): Promise<ClubStorageOverviewDTO[]> => {
      try {
        const pluginRes = await apiFetch('/clubs');
        if (pluginRes.ok) {
          const payload = (await pluginRes.json()) as { clubs?: RawClubStorageItem[] };
          if (Array.isArray(payload.clubs)) {
            return payload.clubs.map(normalizeClubStorageOverview);
          }
        }
      } catch {
        // Fallback auf Core-System-Route
      }
      const coreRes = await fetch('/api/v2/admin/system/clubs-storage', {
        credentials: 'include',
      });
      const data = await parseResponse<{ clubs?: RawClubStorageItem[] }>(coreRes);
      return Array.isArray(data.clubs) ? data.clubs.map(normalizeClubStorageOverview) : [];
    },

    setClubQuota: async (
      clubId: string,
      input: QuotaUpdateInput
    ): Promise<{ speicher: ClubSpeicherStatus; explicitUnlimited: boolean }> =>
      request<{ speicher: ClubSpeicherStatus; explicitUnlimited: boolean }>(
        `/clubs/${encodeURIComponent(clubId)}/quota`,
        {
          method: 'PUT',
          body: JSON.stringify(input),
        }
      ),

    reconcileClubUsage: (clubId: string, nodeId?: string) =>
      request<ReconcileClubUsageResult>(`/clubs/${encodeURIComponent(clubId)}/reconcile`, {
        method: 'POST',
        body: JSON.stringify(nodeId ? { nodeId } : {}),
      }),

    assignClubNode: (clubId: string, qualifiedNodeId: string) =>
      request<{ clubId: string; qualifiedNodeId: string; speicher: ClubSpeicherStatus }>(
        `/clubs/${encodeURIComponent(clubId)}/node`,
        {
          method: 'PUT',
          body: JSON.stringify({ qualifiedNodeId }),
        }
      ),

    migrateClub: (
      clubId: string,
      params: { targetQualifiedNodeId: string; cleanupDelayMinutes: number }
    ) =>
      request<MigrateClubNodeResult>(`/clubs/${encodeURIComponent(clubId)}/migrate`, {
        method: 'POST',
        body: JSON.stringify(params),
      }),

    listUsersStorage: async (): Promise<{
      users: UserStorageOverviewDTO[];
      defaultUserQuota: StorageQuotaPolicyDTO | null;
    }> => {
      const payload = await request<{
        users?: RawUserStorageItem[];
        defaultUserQuota?: StorageQuotaPolicyDTO;
      }>('/users');
      return {
        users: Array.isArray(payload.users) ? payload.users.map(normalizeUserStorageOverview) : [],
        defaultUserQuota: payload.defaultUserQuota ?? null,
      };
    },

    setUserQuota: async (
      userUuid: string,
      input: QuotaUpdateInput
    ): Promise<{ speicher: BenutzerSpeicherStatus; explicitUnlimited: boolean }> =>
      request<{ speicher: BenutzerSpeicherStatus; explicitUnlimited: boolean }>(
        `/users/${encodeURIComponent(userUuid)}/quota`,
        {
          method: 'PUT',
          body: JSON.stringify(input),
        }
      ),

    reconcileUserUsage: (userUuid: string, nodeId?: string) =>
      request<ReconcileUserUsageResult>(`/users/${encodeURIComponent(userUuid)}/reconcile`, {
        method: 'POST',
        body: JSON.stringify(nodeId ? { nodeId } : {}),
      }),

    assignUserNode: (userUuid: string, qualifiedNodeId: string) =>
      request<{ userUuid: string; qualifiedNodeId: string; speicher: BenutzerSpeicherStatus }>(
        `/users/${encodeURIComponent(userUuid)}/node`,
        {
          method: 'PUT',
          body: JSON.stringify({ qualifiedNodeId }),
        }
      ),

    migrateUser: (
      userUuid: string,
      params: { targetQualifiedNodeId: string; cleanupDelayMinutes: number }
    ) =>
      request<MigrateUserNodeResult>(`/users/${encodeURIComponent(userUuid)}/migrate`, {
        method: 'POST',
        body: JSON.stringify(params),
      }),

    listCleanupQueue: async (
      limit = 100
    ): Promise<{ entries: CleanupQueueEntryDTO[]; dueCount: number; totalCount: number }> =>
      request<{ entries: CleanupQueueEntryDTO[]; dueCount: number; totalCount: number }>(
        `/cleanup-queue?limit=${encodeURIComponent(String(limit))}`
      ),

    processCleanupQueue: (options?: { limit?: number; includeScheduled?: boolean }) =>
      request<CleanupProcessResult>('/cleanup-queue/process', {
        method: 'POST',
        body: JSON.stringify(options ?? {}),
      }),

    removeCleanupEntry: (id: number) =>
      request<{ removed: boolean; id: number }>(`/cleanup-queue/${encodeURIComponent(String(id))}`, {
        method: 'DELETE',
      }),

    listJobRuns: async (limit = 25): Promise<StorageJobRunDTO[]> => {
      const data = await request<{ jobs: StorageJobRunDTO[] }>(
        `/jobs?limit=${encodeURIComponent(String(limit))}`
      );
      return data.jobs ?? [];
    },

    // ---- Self-Service BYO Storage (Account & Club Scope) ----
    getSelfServiceOverview: () => request<SelfServiceOverviewDTO>('/self-service/overview'),

    testSelfServiceNode: (input: { driverId: string; config: Record<string, unknown> }) =>
      request<SelfServiceTestResultDTO>('/self-service/test', {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    upsertSelfServiceNode: (input: {
      driverId: string;
      nodeId?: string;
      label: string;
      config: Record<string, unknown>;
    }) =>
      request<{ node: StorageDriverNodeDescriptor }>('/self-service/nodes', {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    deleteSelfServiceNode: (qualifiedNodeId: string) =>
      request<{ deleted: boolean; qualifiedNodeId: string }>(
        `/self-service/nodes/${encodeURIComponent(qualifiedNodeId)}`,
        { method: 'DELETE' }
      ),

    activateSelfServiceNode: (input: {
      targetQualifiedNodeId: string;
      migrateExisting?: boolean;
      cleanupDelayMinutes?: number;
    }) =>
      request<SelfServiceActivateResultDTO>('/self-service/activate', {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    // ---- Club-Scope: Team-Unterkontingente ----
    listSelfServiceTeams: async (): Promise<TeamStorageOverviewDTO[]> => {
      const data = await request<{ teams?: TeamStorageOverviewDTO[] }>('/self-service/teams');
      return Array.isArray(data.teams) ? data.teams : [];
    },

    setSelfServiceTeamQuota: (teamId: string, input: QuotaUpdateInput) =>
      request<{ teamId: string; speicher: TeamSpeicherStatus }>(
        `/self-service/teams/${encodeURIComponent(teamId)}/quota`,
        {
          method: 'PUT',
          body: JSON.stringify(input),
        }
      ),

    // ---- Sysadmin: Team-Unterkontingente ----
    listClubTeams: async (clubId: string): Promise<TeamStorageOverviewDTO[]> => {
      const data = await request<{ teams?: TeamStorageOverviewDTO[] }>(
        `/clubs/${encodeURIComponent(clubId)}/teams`
      );
      return Array.isArray(data.teams) ? data.teams : [];
    },

    setTeamQuota: (teamId: string, input: QuotaUpdateInput) =>
      request<{ teamId: string; speicher: TeamSpeicherStatus }>(
        `/teams/${encodeURIComponent(teamId)}/quota`,
        {
          method: 'PUT',
          body: JSON.stringify(input),
        }
      ),

    reconcileTeamUsage: (clubId: string, teamId: string, nodeId?: string) =>
      request<ReconcileTeamUsageResult>(
        `/clubs/${encodeURIComponent(clubId)}/teams/${encodeURIComponent(teamId)}/reconcile`,
        {
          method: 'POST',
          body: JSON.stringify(nodeId ? { nodeId } : {}),
        }
      ),
  };
}

export type StorageApiClient = ReturnType<typeof createStorageApiClient>;
