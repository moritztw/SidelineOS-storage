declare module '*.sql' {
  const content: string;
  export default content;
}

declare module '@sidelineos/plugin-sdk' {
  import type { ComponentType } from 'react';

  export type UnterstuetzteSprache = 'de' | 'en';
  export type PluginId = string;
  export type ClubRolle = 'CLUB_ADMIN' | 'CLUB_MEMBER';
  export type TeamRolle = 'TEAM_ADMIN' | 'STAFF' | 'MEMBER';
  export type MitgliedschaftStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED';
  export type TeamStatus = 'ACTIVE' | 'ARCHIVED';
  export type ScopeTyp = 'user' | 'club' | 'team';
  export type NotificationPrioritaet = 'info' | 'warning' | 'urgent';

  export const SIDELINE_SDK_VERSION: '2.0';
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
    | 'shield';

  export type StandardPluginPermission =
    | 'db:plugin-schema'
    | 'storage:team-rw'
    | 'storage:club-rw'
    | 'notifications:send'
    | 'notifications:channel'
    | 'share:public-links'
    | 'theme:presets'
    | 'ui:account-panel'
    | 'ui:club-panel'
    | 'ui:system-panel';

  export type PrivilegiertePluginPermission =
    | 'storage:provider'
    | 'storage:driver'
    | 'core:org-manage'
    | 'core:users-manage'
    | 'core:plugins-manage'
    | 'core:storage-quota-manage'
    | 'core:storage-nodes-manage'
    | 'notifications:channel'
    | 'dev:git-install';

  export type PluginPermission = StandardPluginPermission | PrivilegiertePluginPermission;

  export const PRIVILEGIERTE_CAPABILITIES: readonly PrivilegiertePluginPermission[];

  export function istPrivilegierteCapability(
    permission: PluginPermission
  ): permission is PrivilegiertePluginPermission;

  export interface BenutzerKonto {
    uuid: string;
    benutzername: string;
    vollerName: string;
    email: string;
    istSysadmin: boolean;
    preferredLocale: UnterstuetzteSprache;
    preferredTheme?: string;
    metadata: Record<string, unknown>;
    erstelltAm: string;
  }

  export interface ClubSpeicherStatus {
    nodeId: string;
    istByoNode?: boolean;
    quotaBytes: number | null;
    usedBytes: number;
    softLimitPercent: number;
    auslastungProzent: number | null;
    softLimitErreicht: boolean;
    hardLimitErreicht: boolean;
  }

  export type BenutzerSpeicherStatus = ClubSpeicherStatus;

  export interface TeamSpeicherStatus {
    quotaBytes: number | null;
    usedBytes: number;
    softLimitPercent: number;
    auslastungProzent: number | null;
    softLimitErreicht: boolean;
    hardLimitErreicht: boolean;
  }

  export interface UserSpeicherUebersichtEintrag {
    uuid: string;
    benutzername: string;
    vollerName: string;
    speicher: BenutzerSpeicherStatus;
  }

  export interface TeamSpeicherUebersichtEintrag {
    teamId: string;
    clubId: string;
    slug: string;
    name: string;
    status: TeamStatus;
    speicher: TeamSpeicherStatus;
  }

  export interface ClubKontext {
    id: string;
    slug: string;
    name: string;
    speicher: ClubSpeicherStatus;
    metadata: Record<string, unknown>;
    erstelltAm: string;
  }

  export interface TeamKontext {
    id: string;
    clubId: string;
    name: string;
    status: TeamStatus;
    speicher?: TeamSpeicherStatus;
    metadata: Record<string, unknown>;
    erstelltAm: string;
  }

  export type SettingsPanelZiel = 'account' | 'club' | 'system';

  export interface PluginSettingsPanelManifest {
    id: string;
    target: SettingsPanelZiel;
    group: string;
    label: string;
    labelEn?: string;
    routeSegment: string;
    requiredClubRoles?: ClubRolle[];
    requiredTeamRoles?: TeamRolle[];
  }

  export interface PluginNavigationManifest {
    surface?: 'app' | 'system';
    scopes?: string[];
    settingsPanels?: PluginSettingsPanelManifest[];
    routes?: Array<{
      path: string;
      label: string;
      labelEn?: string;
      icon?: PluginIconName;
    }>;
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
    kurzbeschreibung?: string;
    version: string;
    sdkVersion: PluginSdkVersion;
    minCoreVersion: string;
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

  export type StorageNodeOwnerScope = 'system' | `club:${string}` | `user:${string}`;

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
      ownerScope: `club:${string}` | `user:${string}`;
      config: Record<string, unknown>;
    }): Promise<{ ok: boolean; nachricht: string; latencyMs?: number }>;
    upsertScopedNode?(params: {
      ownerScope: `club:${string}` | `user:${string}`;
      nodeId?: string;
      label: string;
      config: Record<string, unknown>;
    }): Promise<StorageDriverNodeDescriptor>;
    deleteScopedNode?(params: {
      ownerScope: `club:${string}` | `user:${string}`;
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

  export interface StorageProviderAdapter {
    readonly providerId: string;
    readonly label: string;
    attachStorageDrivers?(storageDrivers: PluginCoreStorageDriversScope, db?: PluginDbScope): void;
    presignUpload(params: {
      nodeId: string;
      key: string;
      contentType?: string;
      expiresInSeconds: number;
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
    readonly ownerScope: `user:${string}` | `club:${string}`;
    getOwnStorageStatus(): Promise<BenutzerSpeicherStatus | ClubSpeicherStatus | null>;
    assignOwnNode(nodeId: string): Promise<BenutzerSpeicherStatus | ClubSpeicherStatus | null>;
  }

  export interface PluginCoreStorageDriversScope {
    listDrivers(): RegisteredStorageDriverInfo[];
    getDriver(driverId: string): StorageDriverAdapter | null;
    listAllNodes(): Promise<StorageDriverNodeDescriptor[]>;
  }

  export interface PluginCoreOrgScope {
    listClubs(): Promise<ClubKontext[]>;
  }

  export interface PluginCoreStorageQuotaScope {
    getClubStorage(clubId: string): Promise<ClubSpeicherStatus | null>;
    setClubQuota(
      clubId: string,
      params: { quotaBytes: number | null; softLimitPercent?: number }
    ): Promise<ClubSpeicherStatus | null>;
    reconcileClubUsage(clubId: string, exactUsedBytes: number): Promise<ClubSpeicherStatus | null>;
    getDefaultQuota?(): Promise<CoreStorageDefaultQuota>;
    setDefaultQuota?(params: CoreStorageDefaultQuota): Promise<CoreStorageDefaultQuota>;
    listTeamStorages?(clubId: string): Promise<TeamSpeicherUebersichtEintrag[]>;
    getTeamStorage?(teamId: string): Promise<TeamSpeicherStatus | null>;
    setTeamQuota?(
      teamId: string,
      params: { quotaBytes: number | null; softLimitPercent?: number }
    ): Promise<TeamSpeicherStatus | null>;
    reconcileTeamUsage?(
      teamId: string,
      exactUsedBytes: number
    ): Promise<TeamSpeicherStatus | null>;
    listUserStorages?(): Promise<UserSpeicherUebersichtEintrag[]>;
    getUserStorage?(userUuid: string): Promise<BenutzerSpeicherStatus | null>;
    setUserQuota?(
      userUuid: string,
      params: { quotaBytes: number | null; softLimitPercent?: number }
    ): Promise<BenutzerSpeicherStatus | null>;
    reconcileUserUsage?(
      userUuid: string,
      exactUsedBytes: number
    ): Promise<BenutzerSpeicherStatus | null>;
    getDefaultUserQuota?(): Promise<CoreStorageDefaultQuota>;
    setDefaultUserQuota?(params: CoreStorageDefaultQuota): Promise<CoreStorageDefaultQuota>;
  }

  export interface PluginCoreStorageNodesScope {
    getClubNode(clubId: string): Promise<string | null>;
    assignClubNode(clubId: string, nodeId: string): Promise<ClubSpeicherStatus | null>;
    getUserNode?(userUuid: string): Promise<string | null>;
    assignUserNode?(userUuid: string, nodeId: string): Promise<BenutzerSpeicherStatus | null>;
  }

  export interface PluginCoreAdminScope {
    org?: PluginCoreOrgScope;
    storageQuota?: PluginCoreStorageQuotaScope;
    storageNodes?: PluginCoreStorageNodesScope;
    storageDrivers?: PluginCoreStorageDriversScope;
  }

  export interface PluginLaufzeitKontext {
    pluginId: PluginId;
    club: ClubKontext | null;
    team: TeamKontext | null;
    isReadOnly: boolean;
    clubRolle: ClubRolle | null;
    effektiveTeamRolle: TeamRolle | null;
    user: BenutzerKonto;
    userGroups: string[];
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
    club: ClubKontext | null;
    team: TeamKontext | null;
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
    scope: 'user' | 'team' | 'club' | 'system';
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
    club: ClubKontext | null;
    team: TeamKontext | null;
    isReadOnly: boolean;
    clubRolle: ClubRolle | null;
    effektiveTeamRolle: TeamRolle | null;
    userGroups: string[];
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
