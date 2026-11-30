import type {
  PrivilegiertePluginPermission,
  StorageDriverCapabilities,
  StorageDriverNodeDescriptor,
  StorageDriverNodeStatus,
} from '@sidelineos/plugin-sdk';

export type {
  StorageDriverCapabilities,
  StorageDriverNodeDescriptor,
  StorageDriverNodeStatus,
};

export interface CapabilityStatusDTO {
  capability: PrivilegiertePluginPermission;
  approved: boolean;
}

export interface PluginStatusDTO {
  pluginId: string;
  version: string;
  providerId: string;
  capabilities: CapabilityStatusDTO[];
  registeredDriverCount: number;
  registeredNodeCount: number;
  activeNodeCount: number;
  dueCleanupCount: number;
  totalCleanupCount: number;
  defaultQualifiedNodeId: string | null;
  defaultQuotaBytes: number;
  defaultSoftLimitPercent: number;
}

export interface DriverOverviewDTO {
  pluginId: string;
  driverId: string;
  label: string;
  capabilities: StorageDriverCapabilities;
  nodes: StorageDriverNodeDescriptor[];
  error?: string;
}

export interface DriversOverviewResponseDTO {
  drivers: DriverOverviewDTO[];
  nodes: StorageDriverNodeDescriptor[];
  defaultQualifiedNodeId: string | null;
}

export interface DriverNodeHealthDTO {
  driverId: string;
  nodeId: string;
  qualifiedNodeId: string;
  ok: boolean;
  nachricht: string;
  latencyMs?: number;
  checkedAt: string;
}

export interface StorageQuotaPolicyDTO {
  defaultQuotaBytes: number;
  defaultSoftLimitPercent: number;
  defaultQualifiedNodeId: string | null;
  updatedAt: string;
  explicitUnlimitedClubIds: string[];
  coreSynced?: boolean;
}

export interface ClubStorageOverviewDTO {
  id: string;
  slug: string;
  name: string;
  nodeId: string;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  auslastungProzent: number | null;
  softLimitErreicht: boolean;
  hardLimitErreicht: boolean;
  explicitUnlimited?: boolean;
}

export interface CleanupQueueEntryDTO {
  id: number;
  driverId: string;
  nodeId: string;
  qualifiedNodeId: string;
  objectKey: string;
  attempts: number;
  lastError: string | null;
  nextRetryAt: string;
  createdAt: string;
}

export type StorageJobType = 'RECONCILE' | 'MIGRATE' | 'CLEANUP';
export type StorageJobStatus = 'SUCCEEDED' | 'FAILED';

export interface StorageJobRunDTO {
  id: number;
  jobType: StorageJobType;
  clubId: string | null;
  sourceQualifiedNodeId: string | null;
  targetQualifiedNodeId: string | null;
  status: StorageJobStatus;
  objectsProcessed: number;
  bytesProcessed: number;
  summary: string;
  createdAt: string;
}

export interface ReconcileClubUsageResult {
  clubId: string;
  qualifiedNodeId: string;
  driverId: string;
  nodeId: string;
  objectsCounted: number;
  exactUsedBytes: number;
  previousUsedBytes: number | null;
  storage: {
    nodeId: string;
    quotaBytes: number | null;
    usedBytes: number;
    softLimitPercent: number;
    auslastungProzent: number | null;
    softLimitErreicht: boolean;
    hardLimitErreicht: boolean;
  } | null;
}

export interface MigrateClubNodeResult {
  clubId: string;
  sourceQualifiedNodeId: string;
  targetQualifiedNodeId: string;
  sourceDriverId: string;
  targetDriverId: string;
  crossDriver: boolean;
  objectsMigrated: number;
  bytesMigrated: number;
  cleanupScheduledCount: number;
  cleanupDelayMinutes: number;
  storage: {
    nodeId: string;
    quotaBytes: number | null;
    usedBytes: number;
    softLimitPercent: number;
    auslastungProzent: number | null;
    softLimitErreicht: boolean;
    hardLimitErreicht: boolean;
  } | null;
}

export interface ApplyDefaultQuotaResult {
  appliedClubIds: string[];
  skippedAlreadyConfigured: string[];
  skippedExplicitUnlimited: string[];
  defaultQuotaBytes: number;
  defaultSoftLimitPercent: number;
}

export interface CleanupProcessResult {
  processed: number;
  deleted: number;
  rescheduled: number;
  errors: Array<{ id: number; driverId: string; nodeId: string; objectKey: string; error: string }>;
}

export interface QuotaUpdateInput {
  quotaMiB?: number;
  quotaGiB?: number;
  quotaBytes?: number | null;
  softLimitPercent?: number;
  explicitUnlimited?: boolean;
}

export interface QuotaPolicyUpdateInput {
  defaultQuotaMiB?: number;
  defaultQuotaGiB?: number;
  defaultQuotaBytes?: number;
  defaultSoftLimitPercent?: number;
  defaultQualifiedNodeId?: string | null;
}
