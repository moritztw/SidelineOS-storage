import type { ClubSpeicherStatus } from '@sidelineos/plugin-sdk';
import type {
  ApplyDefaultQuotaResult,
  CleanupProcessResult,
  CleanupQueueEntryDTO,
  ClubStorageOverviewDTO,
  DriverNodeHealthDTO,
  DriversOverviewResponseDTO,
  MigrateClubNodeResult,
  PluginStatusDTO,
  QuotaPolicyUpdateInput,
  QuotaUpdateInput,
  ReconcileClubUsageResult,
  StorageJobRunDTO,
  StorageQuotaPolicyDTO,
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
          const payload = (await pluginRes.json()) as { clubs?: ClubStorageOverviewDTO[] };
          if (Array.isArray(payload.clubs)) {
            return payload.clubs;
          }
        }
      } catch {
        // Fallback auf Core-System-Route
      }
      const coreRes = await fetch('/api/v2/admin/system/clubs-storage', {
        credentials: 'include',
      });
      const data = await parseResponse<{ clubs: ClubStorageOverviewDTO[] }>(coreRes);
      return data.clubs ?? [];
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
  };
}

export type StorageApiClient = ReturnType<typeof createStorageApiClient>;
