import type {
  PrivilegiertePluginPermission,
  SpaceDepth,
  SpaceKind,
  SpaceLockInfo,
  SpaceStatus,
  SpaceStorageMode,
  StorageDriverCapabilities,
  StorageDriverConfigField,
  StorageDriverNodeDescriptor,
  StorageDriverNodeStatus,
  StorageNodeOwnerScope,
} from '@sidelineos/plugin-sdk';

export type {
  SpaceDepth,
  SpaceKind,
  SpaceLockInfo,
  SpaceStatus,
  SpaceStorageMode,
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

export type StorageOwnerScopeType = 'space' | 'user';
export type StorageOwnerScope = `space:${string}` | `user:${string}`;
export type StoragePoolKind = 'system' | 'inherited' | 'byo';

export interface StorageQuotaPolicyDTO {
  scopeType?: StorageOwnerScopeType;
  defaultQuotaBytes: number | null;
  defaultSoftLimitPercent: number;
  defaultQualifiedNodeId: string | null;
  updatedAt: string;
  explicitUnlimitedSpaceIds: string[];
  explicitUnlimitedScopes?: string[];
  coreSynced?: boolean;
}

export interface SpaceStorageOverviewDTO {
  id: string;
  parentSpaceId: string | null;
  rootSpaceId: string;
  depth: SpaceDepth;
  slug: string;
  name: string;
  kind: SpaceKind;
  status: SpaceStatus;
  storageMode: SpaceStorageMode;
  inheritedPoolSpaceId?: string | null;
  nodeId: string;
  istByoNode?: boolean;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  auslastungProzent: number | null;
  softLimitErreicht: boolean;
  hardLimitErreicht: boolean;
  explicitUnlimited?: boolean;
}

export interface ChildSpaceStorageOverviewDTO {
  spaceId: string;
  parentSpaceId: string | null;
  rootSpaceId: string;
  depth: SpaceDepth;
  slug: string;
  name: string;
  kind: SpaceKind;
  status: SpaceStatus;
  storageMode: SpaceStorageMode;
  nodeId: string;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  auslastungProzent: number | null;
  softLimitErreicht: boolean;
  hardLimitErreicht: boolean;
}

export interface UserStorageOverviewDTO {
  uuid: string;
  benutzername: string;
  vollerName: string;
  nodeId: string;
  istByoNode?: boolean;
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

export type StorageJobType =
  | 'RECONCILE'
  | 'MIGRATE'
  | 'MIGRATE_OBJECTS'
  | 'COPY_OBJECTS'
  | 'CLEANUP';
export type StorageJobStatus = 'SUCCEEDED' | 'FAILED';

export interface StorageJobRunDTO {
  id: number;
  jobType: StorageJobType;
  ownerScope: string | null;
  spaceId: string | null;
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
  istByoNode?: boolean;
  geerbterPoolSpaceId?: string | null;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  auslastungProzent: number | null;
  softLimitErreicht: boolean;
  hardLimitErreicht: boolean;
}

export interface ObjectLocationDTO {
  objectKey: string;
  ownerScope: StorageOwnerScope;
  qualifiedNodeId: string;
  driverId: string;
  nodeId: string;
  poolKind: StoragePoolKind;
  nodeLabel: string | null;
  pluginId: string | null;
  entityUri: string | null;
  sizeBytes: number;
  etag: string | null;
  updatedAt: string;
}

export interface ScopePoolSummaryDTO {
  poolId: string;
  poolKind: StoragePoolKind;
  qualifiedNodeId: string;
  driverId: string;
  nodeId: string;
  label: string;
  status: StorageDriverNodeStatus;
  ownerScope: StorageNodeOwnerScope;
  isDefaultUploadTarget: boolean;
  inheritedFromSpaceId?: string | null;
  inheritedFromSpaceName?: string | null;
  endpoint?: string;
  region?: string;
  bucket?: string;
  objectsCount: number;
  trackedBytes: number;
}

export interface ReconcileScopeUsageResult {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  ownerScope: StorageOwnerScope;
  spaceId?: string;
  userUuid?: string;
  qualifiedNodeId: string;
  driverId: string;
  nodeId: string;
  objectsCounted: number;
  exactUsedBytes: number;
  byoObjectsCounted: number;
  byoUsedBytes: number;
  previousUsedBytes: number | null;
  storage: StorageStatusSnapshotDTO | null;
}

export type ReconcileSpaceUsageResult = ReconcileScopeUsageResult & { spaceId: string };
export type ReconcileUserUsageResult = ReconcileScopeUsageResult & { userUuid: string };

export interface MigrateScopeNodeResult {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  ownerScope: StorageOwnerScope;
  spaceId?: string;
  userUuid?: string;
  sourceQualifiedNodeId: string;
  targetQualifiedNodeId: string;
  sourceDriverId: string;
  targetDriverId: string;
  crossDriver: boolean;
  objectsMigrated: number;
  bytesMigrated: number;
  systemQuotaDeltaBytes: number;
  cleanupScheduledCount: number;
  cleanupDelayMinutes: number;
  storage: StorageStatusSnapshotDTO | null;
}

export type MigrateSpaceNodeResult = MigrateScopeNodeResult & { spaceId: string };
export type MigrateUserNodeResult = MigrateScopeNodeResult & { userUuid: string };

export interface MigrateScopeObjectsInput {
  objectKeys?: string[];
  prefix?: string;
  entityUri?: string;
  targetNodeId: string;
  cleanupDelayMinutes?: number;
}

export interface MigrateScopeObjectsResult {
  scopeType: StorageOwnerScopeType;
  targetId: string;
  ownerScope: StorageOwnerScope;
  targetQualifiedNodeId: string;
  targetPoolKind: StoragePoolKind;
  objectsMigrated: number;
  objectsSkipped: number;
  bytesMigrated: number;
  systemQuotaDeltaBytes: number;
  cleanupScheduledCount: number;
  migratedKeys: string[];
  storage: StorageStatusSnapshotDTO | null;
}

export interface CopyScopeObjectItemInput {
  sourceKey: string;
  targetKey: string;
  pluginId?: string | null;
  entityUri?: string | null;
}

export interface CopyScopeObjectsResult {
  sourceOwnerScope: StorageOwnerScope;
  targetOwnerScope: StorageOwnerScope;
  targetQualifiedNodeId: string;
  targetPoolKind: StoragePoolKind;
  objectsCopied: number;
  bytesCopied: number;
  targetSystemQuotaDeltaBytes: number;
  copiedKeys: string[];
}

export interface ApplyDefaultQuotaResult {
  appliedSpaceIds: string[];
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
  storageMode?: SpaceStorageMode;
  inheritedPoolSpaceId?: string | null;
  inheritedPoolSpaceName?: string | null;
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
  spaceStatus?: SpaceStatus;
  isReadOnly?: boolean;
  lockInfo?: SpaceLockInfo | null;
  storage: SelfServiceStorageStatusDTO;
  pools: ScopePoolSummaryDTO[];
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

export interface LocationsListResponseDTO {
  ownerScope: StorageOwnerScope;
  locations: ObjectLocationDTO[];
  pools: ScopePoolSummaryDTO[];
  totalObjects: number;
  totalBytes: number;
}
