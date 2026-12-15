declare module '*.sql' {
  const content: string;
  export default content;
}

declare module '@sidelineos/plugin-sdk' {
  import type { ComponentType } from 'react';

  export type UnterstuetzteSprache = 'de' | 'en';
  export type PluginId = string;
  export type SpaceDepth = 0 | 1 | 2 | 3;
  export type SpaceKind =
    | 'club'
    | 'department'
    | 'team'
    | 'unit'
    | 'event'
    | 'group'
    | 'project';
  export type SpaceRolle = 'SPACE_ADMIN' | 'STAFF' | 'MEMBER' | 'GUEST';
  export type SpaceStatus = 'ACTIVE' | 'ARCHIVED' | 'LOCKED';
  export type SpaceVisibility = 'private' | 'org' | 'public';
  export type SpaceJoinPolicy = 'invite_only' | 'approval' | 'open';
  export type SpaceMemberListVisibility = 'members' | 'admins_only';
  export type SpaceStorageMode = 'own' | 'inherit_parent';
  export type MitgliedschaftStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED';
  export type ScopeTyp = 'user' | 'space';
  export type PluginScopeEbene = 'user' | 'space' | 'global';
  export type PluginSurfaceTyp = 'app' | 'headless' | 'system';
  export type SettingsPanelZiel = 'account' | 'space' | 'system';
  export type NotificationPrioritaet = 'info' | 'warning' | 'urgent';

  export type PluginCatalogCategory =
    | 'core'
    | 'dev'
    | 'tactics'
    | 'creation'
    | 'organisation'
    | 'community'
    | 'data';

  export type PluginNavigationSection =
    | 'overview'
    | 'organisation'
    | 'tactics'
    | 'creation'
    | 'members'
    | 'community'
    | 'tools';

  export const SIDELINE_SDK_VERSION: '3.0';
  export type PluginSdkVersion = typeof SIDELINE_SDK_VERSION;

  export type PluginIconName =
    | 'film'
    | 'book-open'
    | 'clipboard-check'
    | 'layers'
    | 'puzzle'
    | 'users'
    | 'hard-drive'
    | 'database'
    | 'gauge'
    | 'mail'
    | 'store'
    | 'git-branch'
    | 'shield'
    | 'calendar'
    | 'bar-chart-3'
    | 'activity'
    | 'share-2'
    | 'clock'
    | 'file-text'
    | 'globe';

  export type StandardPluginPermission =
    | 'db:plugin-schema'
    | 'storage:user-rw'
    | 'storage:space-rw'
    | 'notifications:send'
    | 'notifications:channel'
    | 'share:public-links'
    | 'grants:manage'
    | 'metrics:emit'
    | 'theme:presets'
    | 'ui:home-widget'
    | 'ui:profile-tab'
    | 'ui:entity-slot'
    | 'ui:account-panel'
    | 'ui:space-panel'
    | 'ui:system-panel';

  export type PrivilegiertePluginPermission =
    | 'storage:provider'
    | 'storage:driver'
    | 'core:org-manage'
    | 'core:users-manage'
    | 'core:plugins-manage'
    | 'core:storage-quota-manage'
    | 'core:storage-nodes-manage'
    | 'core:analytics-read'
    | 'core:space-lock'
    | 'public:routes'
    | 'notifications:channel'
    | 'dev:git-install';

  export type PluginPermission = StandardPluginPermission | PrivilegiertePluginPermission;

  export const PRIVILEGIERTE_CAPABILITIES: readonly PrivilegiertePluginPermission[];

  export function istPrivilegierteCapability(
    permission: PluginPermission
  ): permission is PrivilegiertePluginPermission;

  export interface SpeicherStatus {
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

  export type BenutzerSpeicherStatus = SpeicherStatus;
  export type SpaceSpeicherStatus = SpeicherStatus;

  export interface BenutzerKonto {
    uuid: string;
    benutzername: string;
    vollerName: string;
    email: string;
    istSysadmin: boolean;
    speicher?: BenutzerSpeicherStatus;
    preferredLocale: UnterstuetzteSprache;
    preferredTheme?: string;
    actorUri?: string | null;
    homeInstance?: string | null;
    metadata: Record<string, unknown>;
    erstelltAm: string;
  }

  export interface SpaceLockInfo {
    ownerNode: string;
    expiresAt: string | null;
  }

  export interface SpaceKontext {
    id: string;
    parentSpaceId: string | null;
    rootSpaceId: string;
    depth: SpaceDepth;
    slug: string;
    name: string;
    kind: SpaceKind;
    description: string;
    accentColor: string;
    visibility: SpaceVisibility;
    joinPolicy: SpaceJoinPolicy;
    memberListVisibility: SpaceMemberListVisibility;
    status: SpaceStatus;
    lockOwnerNode?: string | null;
    lockExpiresAt?: string | null;
    inheritParentAdmins: boolean;
    storageMode: SpaceStorageMode;
    speicher: SpaceSpeicherStatus;
    actorUri?: string | null;
    homeInstance?: string | null;
    metadata: Record<string, unknown>;
    createdBy?: string | null;
    createdAt: string;
  }

  export interface SpaceBreadcrumbEintrag {
    id: string;
    name: string;
    slug: string;
    kind: SpaceKind;
    depth: SpaceDepth;
  }

  export interface MemberSpaceSummary {
    spaceId: string;
    parentSpaceId: string | null;
    rootSpaceId: string;
    depth: SpaceDepth;
    slug: string;
    name: string;
    kind: SpaceKind;
    accentColor: string;
    status: SpaceStatus;
    effectiveRole: SpaceRolle;
    tags: string[];
  }

  export interface ActiveScope {
    type: ScopeTyp;
    spaceId?: string;
  }

  export interface UserSpeicherUebersichtEintrag {
    uuid: string;
    benutzername: string;
    vollerName: string;
    speicher: BenutzerSpeicherStatus;
  }

  export interface SpaceSpeicherUebersichtEintrag {
    spaceId: string;
    parentSpaceId: string | null;
    rootSpaceId: string;
    depth: SpaceDepth;
    slug: string;
    name: string;
    kind: SpaceKind;
    status: SpaceStatus;
    storageMode: SpaceStorageMode;
    speicher: SpaceSpeicherStatus;
  }

  export interface PluginSettingsPanelManifest {
    id: string;
    target: SettingsPanelZiel;
    group: string;
    label: string;
    labelEn?: string;
    routeSegment: string;
    requiredRoles?: SpaceRolle[];
  }

  export interface PluginNavigationManifest {
    surface: PluginSurfaceTyp;
    scopes: PluginScopeEbene[];
    section?: PluginNavigationSection;
    order?: number;
    settingsPanels?: PluginSettingsPanelManifest[];
    defaultSidebarCollapsed?: boolean;
  }

  export interface PluginThemePreset {
    id: string;
    name: string;
    beschreibung?: string;
    tokens: Record<string, string>;
  }

  export interface PluginManifest {
    id: PluginId;
    name: string;
    description?: string;
    kurzbeschreibung: string;
    version: string;
    sdkVersion: PluginSdkVersion;
    minCoreVersion: string;
    catalogCategory: PluginCatalogCategory;
    license?: string;
    icon: PluginIconName;
    permissions: PluginPermission[];
    navigation: PluginNavigationManifest;
    storagePrefix?: string;
    repositoryUrl?: string;
    author?: string;
    themes?: PluginThemePreset[];
    assets?: {
      client?: string;
      css?: string;
      server?: string;
    };
  }

  export interface StorageMultipartPartRef {
    partNumber: number;
    etag: string;
  }

  export type StorageDriverNodeStatus = 'ACTIVE' | 'DRAINING' | 'READONLY';

  export interface StorageDriverCapabilities {
    directPresignedUrls: boolean;
    multipartUpload: boolean;
  }

  export type StorageNodeOwnerScope = 'system' | `space:${string}` | `user:${string}`;

  export interface StorageDriverConfigField {
    key: string;
    label: string;
    labelEn?: string;
    type: 'text' | 'url' | 'password' | 'boolean' | 'select';
    required: boolean;
    placeholder?: string;
    secret?: boolean;
    options?: Array<{ value: string; label: string }>;
  }

  export interface StorageDriverNodeDescriptor {
    driverId: string;
    nodeId: string;
    qualifiedNodeId: string;
    label: string;
    status: StorageDriverNodeStatus;
    isDefault: boolean;
    ownerScope?: StorageNodeOwnerScope;
    endpoint?: string;
    region?: string;
    bucket?: string;
  }

  export interface StorageDriverObjectMeta {
    key: string;
    size: number;
    etag?: string;
    contentType?: string;
    lastModified?: string;
  }

  export interface StorageDriverListObjectsResult {
    objects: StorageDriverObjectMeta[];
    nextCursor?: string;
    isTruncated: boolean;
  }

  export interface StorageDriverAdapter {
    readonly driverId: string;
    readonly label: string;
    readonly capabilities: StorageDriverCapabilities;
    readonly supportsSelfService?: boolean;
    readonly configSchema?: readonly StorageDriverConfigField[];

    listNodes(): Promise<StorageDriverNodeDescriptor[]>;
    healthCheck(nodeId?: string): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;
    statObject(params: { nodeId: string; key: string }): Promise<StorageDriverObjectMeta | null>;
    listObjects(params: {
      nodeId: string;
      prefix: string;
      cursor?: string;
      limit?: number;
    }): Promise<StorageDriverListObjectsResult>;
    readObjectStream(params: {
      nodeId: string;
      key: string;
    }): Promise<{ body: Uint8Array; contentType?: string; size: number; etag?: string }>;
    writeObjectStream(params: {
      nodeId: string;
      key: string;
      body: Uint8Array;
      contentType?: string;
    }): Promise<{ key: string; size: number; etag?: string }>;
    deleteObject(params: { nodeId: string; key: string }): Promise<void>;

    testScopedNodeConfig?(params: {
      ownerScope: `space:${string}` | `user:${string}`;
      config: Record<string, unknown>;
    }): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;
    upsertScopedNode?(params: {
      ownerScope: `space:${string}` | `user:${string}`;
      nodeId?: string;
      label: string;
      config: Record<string, unknown>;
    }): Promise<StorageDriverNodeDescriptor>;
    deleteScopedNode?(params: {
      ownerScope: `space:${string}` | `user:${string}`;
      nodeId: string;
    }): Promise<void>;

    presignUpload?(params: {
      nodeId: string;
      key: string;
      contentType?: string;
      expiresInSeconds: number;
    }): Promise<{ url: string; key: string; expiresIn: number }>;
    presignDownload?(params: {
      nodeId: string;
      key: string;
      expiresInSeconds: number;
    }): Promise<{ url: string; key: string; expiresIn: number }>;
    initiateMultipartUpload?(params: {
      nodeId: string;
      key: string;
      contentType?: string;
    }): Promise<{ uploadId: string; key: string }>;
    presignMultipartPart?(params: {
      nodeId: string;
      key: string;
      uploadId: string;
      partNumber: number;
      expiresInSeconds: number;
    }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
    completeMultipartUpload?(params: {
      nodeId: string;
      key: string;
      uploadId: string;
      parts: StorageMultipartPartRef[];
    }): Promise<{ key: string; etag?: string; location?: string }>;
    abortMultipartUpload?(params: {
      nodeId: string;
      key: string;
      uploadId: string;
    }): Promise<void>;
  }

  export interface StorageProviderObjectLocation {
    objectKey: string;
    ownerScope: `space:${string}` | `user:${string}`;
    qualifiedNodeId: string;
    driverId: string;
    nodeId: string;
    poolKind: 'system' | 'inherited' | 'byo';
    nodeLabel: string | null;
    pluginId: string | null;
    entityUri: string | null;
    sizeBytes: number;
    etag: string | null;
    updatedAt: string;
  }

  export interface StorageProviderAdapter {
    readonly providerId: string;
    readonly label: string;
    attachStorageDrivers?(storageDrivers: PluginCoreStorageDriversScope, db?: PluginDbScope): void;
    presignUpload(params: {
      nodeId: string;
      key: string;
      contentType?: string;
      expiresInSeconds: number;
      sizeBytes?: number;
      entityUri?: string;
    }): Promise<{ url: string; key: string; expiresIn: number }>;
    presignDownload(params: {
      nodeId: string;
      key: string;
      expiresInSeconds: number;
    }): Promise<{ url: string; key: string; expiresIn: number }>;
    initiateMultipartUpload(params: {
      nodeId: string;
      key: string;
      contentType?: string;
      sizeBytes?: number;
      entityUri?: string;
    }): Promise<{ uploadId: string; key: string }>;
    presignMultipartPart(params: {
      nodeId: string;
      key: string;
      uploadId: string;
      partNumber: number;
      expiresInSeconds: number;
    }): Promise<{ url: string; key: string; partNumber: number; expiresIn: number }>;
    completeMultipartUpload(params: {
      nodeId: string;
      key: string;
      uploadId: string;
      parts: StorageMultipartPartRef[];
    }): Promise<{ key: string; etag?: string; location?: string }>;
    abortMultipartUpload(params: {
      nodeId: string;
      key: string;
      uploadId: string;
    }): Promise<void>;
    deleteObject(params: { nodeId: string; key: string }): Promise<void>;
    healthCheck?(nodeId?: string): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;
    resolveObjectLocations?(params: {
      ownerScope: `space:${string}` | `user:${string}`;
      objectKeys?: string[];
      prefix?: string;
      entityUri?: string;
    }): Promise<StorageProviderObjectLocation[]>;
    migrateObjects?(params: {
      ownerScope: `space:${string}` | `user:${string}`;
      objectKeys?: string[];
      prefix?: string;
      entityUri?: string;
      targetNodeId: string;
      cleanupDelayMinutes?: number;
      coreAdmin?: PluginCoreAdminScope;
    }): Promise<{
      ownerScope: `space:${string}` | `user:${string}`;
      targetQualifiedNodeId: string;
      objectsMigrated: number;
      objectsSkipped: number;
      bytesMigrated: number;
      systemQuotaDeltaBytes: number;
      cleanupScheduledCount: number;
    }>;
    copyObjectsAcrossScopes?(params: {
      sourceOwnerScope: `space:${string}` | `user:${string}`;
      targetOwnerScope: `space:${string}` | `user:${string}`;
      items: Array<{
        sourceKey: string;
        targetKey: string;
        pluginId?: string | null;
        entityUri?: string | null;
      }>;
      targetNodeId?: string;
      coreAdmin?: PluginCoreAdminScope;
    }): Promise<{
      sourceOwnerScope: `space:${string}` | `user:${string}`;
      targetOwnerScope: `space:${string}` | `user:${string}`;
      targetQualifiedNodeId: string;
      objectsCopied: number;
      bytesCopied: number;
      targetSystemQuotaDeltaBytes: number;
    }>;
  }

  export interface CoreStorageDefaultQuota {
    defaultQuotaBytes: number | null;
    defaultSoftLimitPercent: number;
    defaultNodeId?: string;
  }

  export interface RegisteredStorageDriverInfo {
    pluginId: string;
    driverId: string;
    label: string;
    capabilities: StorageDriverCapabilities;
    supportsSelfService?: boolean;
    configSchema?: readonly StorageDriverConfigField[];
  }

  export interface PluginSelfServiceStorageScope {
    readonly ownerScope: `user:${string}` | `space:${string}`;
    getOwnStorageStatus(): Promise<SpeicherStatus | null>;
    assignOwnNode(nodeId: string): Promise<SpeicherStatus | null>;
  }

  export interface PluginCoreStorageDriversScope {
    listDrivers(): RegisteredStorageDriverInfo[];
    getDriver(driverId: string): StorageDriverAdapter | null;
    listAllNodes(): Promise<StorageDriverNodeDescriptor[]>;
  }

  export interface PluginCoreOrgScope {
    listSpaces(optionen?: {
      parentSpaceId?: string | null;
      rootSpaceId?: string;
      includeArchived?: boolean;
    }): Promise<SpaceKontext[]>;
    getSpace?(spaceId: string): Promise<SpaceKontext | null>;
    getSpaceBreadcrumbs?(spaceId: string): Promise<SpaceBreadcrumbEintrag[]>;
  }

  export interface PluginCoreStorageQuotaScope {
    getSpaceStorage(spaceId: string): Promise<SpaceSpeicherStatus | null>;
    setSpaceQuota(
      spaceId: string,
      params: { quotaBytes: number | null; softLimitPercent?: number }
    ): Promise<SpaceSpeicherStatus | null>;
    reconcileSpaceUsage(
      spaceId: string,
      exactUsedBytes: number
    ): Promise<SpaceSpeicherStatus | null>;
    listChildSpaceStorages(parentSpaceId: string): Promise<SpaceSpeicherUebersichtEintrag[]>;
    getDefaultQuota(): Promise<CoreStorageDefaultQuota>;
    setDefaultQuota(params: CoreStorageDefaultQuota): Promise<CoreStorageDefaultQuota>;
    listUserStorages(): Promise<UserSpeicherUebersichtEintrag[]>;
    getUserStorage(userUuid: string): Promise<BenutzerSpeicherStatus | null>;
    setUserQuota(
      userUuid: string,
      params: { quotaBytes: number | null; softLimitPercent?: number }
    ): Promise<BenutzerSpeicherStatus | null>;
    reconcileUserUsage(
      userUuid: string,
      exactUsedBytes: number
    ): Promise<BenutzerSpeicherStatus | null>;
    getDefaultUserQuota(): Promise<CoreStorageDefaultQuota>;
    setDefaultUserQuota(params: CoreStorageDefaultQuota): Promise<CoreStorageDefaultQuota>;
  }

  export interface PluginCoreStorageNodesScope {
    getSpaceNode(spaceId: string): Promise<string | null>;
    assignSpaceNode(spaceId: string, nodeId: string): Promise<SpaceSpeicherStatus | null>;
    getUserNode(userUuid: string): Promise<string | null>;
    assignUserNode(userUuid: string, nodeId: string): Promise<BenutzerSpeicherStatus | null>;
  }

  export interface PluginCoreAdminScope {
    org?: PluginCoreOrgScope;
    storageQuota?: PluginCoreStorageQuotaScope;
    storageNodes?: PluginCoreStorageNodesScope;
    storageDrivers?: PluginCoreStorageDriversScope;
  }

  export interface PluginLaufzeitKontext {
    pluginId: PluginId;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    spaceBreadcrumbs: SpaceBreadcrumbEintrag[];
    effectiveRole: SpaceRolle | null;
    isReadOnly: boolean;
    lockInfo: SpaceLockInfo | null;
    user: BenutzerKonto;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    activeView: string;
    navigateToView: (routeSegment: string) => void;
    locale: UnterstuetzteSprache;
    apiBaseUrl: string;
    apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
  }

  export interface PluginAnsichtProps {
    ctx: PluginLaufzeitKontext;
  }

  export interface PluginSettingsPanelProps {
    panelId: string;
    target: SettingsPanelZiel;
    space: SpaceKontext | null;
    user: BenutzerKonto;
    locale: UnterstuetzteSprache;
    apiFetch: (subPfad: string, init?: RequestInit) => Promise<Response>;
    onContextRefresh: () => Promise<void>;
  }

  export interface SidelinePlugin {
    manifest: PluginManifest;
    HauptAnsicht?: ComponentType<PluginAnsichtProps>;
    OeffentlicheAnsicht?: ComponentType<{ token: string; locale: UnterstuetzteSprache }>;
    SettingsPanel?: ComponentType<PluginSettingsPanelProps>;
  }

  export interface PluginSqlMigration {
    name: string;
    sql: string;
  }

  export interface PluginDbScope {
    readonly schemaName: string;
    query<T = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<{ rows: T[]; rowCount: number }>;
  }

  export interface PluginBackendAnfrage {
    method: string;
    path: string;
    scope: 'user' | 'space' | 'system';
    params: Record<string, string>;
    query: Record<string, unknown>;
    body: unknown;
  }

  export interface PluginBackendAntwort {
    status: number;
    body: unknown;
  }

  export interface PluginBackendKontext {
    pluginId: PluginId;
    manifest: PluginManifest;
    db: PluginDbScope;
    selfServiceStorage?: PluginSelfServiceStorageScope;
    coreAdmin?: PluginCoreAdminScope;
    user: BenutzerKonto;
    locale: UnterstuetzteSprache;
    activeScope: ActiveScope;
    space: SpaceKontext | null;
    spaceBreadcrumbs: SpaceBreadcrumbEintrag[];
    effectiveRole: SpaceRolle | null;
    isReadOnly: boolean;
    lockInfo: SpaceLockInfo | null;
    userTags: string[];
    memberSpaces: readonly MemberSpaceSummary[];
    hasPermission(permission: PluginPermission): boolean;
    hasApprovedCapability(capability: PrivilegiertePluginPermission): boolean;
  }

  export interface SidelineBackendPlugin {
    manifest: PluginManifest;
    migrations?: readonly PluginSqlMigration[];
    storageProvider?: StorageProviderAdapter;
    storageDriver?: StorageDriverAdapter;
    handleRequest?: (
      req: PluginBackendAnfrage,
      ctx: PluginBackendKontext
    ) => Promise<PluginBackendAntwort>;
  }

  export function definierePlugin(plugin: SidelinePlugin): SidelinePlugin;
  export function definiereBackendPlugin(plugin: SidelineBackendPlugin): SidelineBackendPlugin;
}
