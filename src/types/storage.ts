import type {
  PrivilegiertePluginPermission,
  StorageDriverCapabilities,
  StorageDriverConfigField,
  StorageDriverNodeDescriptor,
  StorageDriverNodeStatus,
  StorageNodeOwnerScope,
  TeamSpeicherStatus,
  TeamStatus,
} from '@sidelineos/plugin-sdk';

export type {
  StorageDriverCapabilities,
  StorageDriverConfigField,
  StorageDriverNodeDescriptor,
  StorageDriverNodeStatus,
  StorageNodeOwnerScope,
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
  supportsSelfService?: boolean;
  configSchema?: readonly StorageDriverConfigField[];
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

export type StorageOwnerScopeType = 'club' | 'user';
export type StorageOwnerScope = `club:${string}` | `user:${string}`;

export interface StorageQuotaPolicyDTO {
  scopeType?: StorageOwnerScopeType;
  defaultQuotaBytes: number | null;
  defaultSoftLimitPercent: number;
  defaultQualifiedNodeId: string | null;
  updatedAt: string;
  explicitUnlimitedClubIds: string[];
  explicitUnlimitedScopes?: string[];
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

export interface UserStorageOverviewDTO {
  uuid: string;
  benutzername: string;
  vollerName: string;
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
  ownerScope: string | null;
  clubId: string | null;
  sourceQualifiedNodeId: string | null;
  targetQualifiedNodeId: string | null;
  status: StorageJobStatus;
  objectsProcessed: number;
  bytesProcessed: number;
  summary: string;
  createdAt: string;
}

export interface StorageStatusSnapshotDTO {
  nodeId: string;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  auslastungProzent: number | null;
  softLimitErreicht: boolean;
  hardLimitErreicht: boolean;
}

export interface ReconcileScopeUsageResult {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  ownerScope: StorageOwnerScope;
  clubId?: string;
  userUuid?: string;
  qualifiedNodeId: string;
  driverId: string;
  nodeId: string;
  objectsCounted: number;
  exactUsedBytes: number;
  previousUsedBytes: number | null;
  storage: StorageStatusSnapshotDTO | null;
}

export type ReconcileClubUsageResult = ReconcileScopeUsageResult & { clubId: string };
export type ReconcileUserUsageResult = ReconcileScopeUsageResult & { userUuid: string };

export interface MigrateScopeNodeResult {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  ownerScope: StorageOwnerScope;
  clubId?: string;
  userUuid?: string;
  sourceQualifiedNodeId: string;
  targetQualifiedNodeId: string;
  sourceDriverId: string;
  targetDriverId: string;
  crossDriver: boolean;
  objectsMigrated: number;
  bytesMigrated: number;
  cleanupScheduledCount: number;
  cleanupDelayMinutes: number;
  storage: StorageStatusSnapshotDTO | null;
}

export type MigrateClubNodeResult = MigrateScopeNodeResult & { clubId: string };
export type MigrateUserNodeResult = MigrateScopeNodeResult & { userUuid: string };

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
  defaultQuotaBytes?: number | null;
  defaultSoftLimitPercent?: number;
  defaultQualifiedNodeId?: string | null;
  explicitUnlimited?: boolean;
}

export interface SelfServiceDriverDTO {
  pluginId: string;
  driverId: string;
  label: string;
  capabilities: StorageDriverCapabilities;
  configSchema: readonly StorageDriverConfigField[];
}

export interface SelfServiceStorageStatusDTO {
  nodeId: string;
  istByoNode: boolean;
  activeNodeLabel: string | null;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  auslastungProzent: number | null;
  softLimitErreicht: boolean;
  hardLimitErreicht: boolean;
}

export interface SelfServiceOverviewDTO {
  scopeType: StorageOwnerScopeType;
  ownerScope: StorageOwnerScope;
  storage: SelfServiceStorageStatusDTO;
  ownNodes: StorageDriverNodeDescriptor[];
  selfServiceDrivers: SelfServiceDriverDTO[];
  canSwitchBackToSystem: boolean;
  switchBackBlockedReason: string | null;
}

export interface SelfServiceTestResultDTO {
  ok: boolean;
  nachricht: string;
  latencyMs?: number;
}

export interface SelfServiceActivateResultDTO {
  ownerScope: StorageOwnerScope;
  targetQualifiedNodeId: string;
  migrated: boolean;
  migration: MigrateScopeNodeResult | null;
  storage: SelfServiceStorageStatusDTO;
}

export interface TeamStorageOverviewDTO {
  teamId: string;
  clubId: string;
  slug: string;
  name: string;
  status: TeamStatus;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  auslastungProzent: number | null;
  softLimitErreicht: boolean;
  hardLimitErreicht: boolean;
}

export interface ReconcileTeamUsageResult {
  teamId: string;
  clubId: string;
  ownerScope: `team:${string}`;
  qualifiedNodeId: string;
  driverId: string;
  nodeId: string;
  objectsCounted: number;
  exactUsedBytes: number;
  previousUsedBytes: number | null;
  storage: TeamSpeicherStatus | null;
}
