import type { SpaceKind, UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import type { StoragePoolKind } from '../types/storage';

export interface StorageWoerterbuch {
  overviewTitle: string;
  overviewSubtitle: string;
  quotasTitle: string;
  quotasSubtitle: string;
  tabSpaces: string;
  tabUsers: string;
  refresh: string;
  loading: string;
  save: string;
  saving: string;
  cancel: string;
  confirm: string;
  deleteAction: string;
  close: string;
  kpiDrivers: string;
  kpiActiveNodes: string;
  kpiCleanupDue: string;
  kpiDefaultQuota: string;
  driversSectionTitle: string;
  driversSectionDesc: string;
  noDriversTitle: string;
  noDriversBody: string;
  noDriversHint: string;
  nodesSectionTitle: string;
  nodesSectionDesc: string;
  noNodesYet: string;
  driverCapabilityPresign: string;
  driverCapabilityMultipart: string;
  driverCapabilitySelfService: string;
  supported: string;
  unsupported: string;
  defaultNodeBadge: string;
  setAsDefaultNode: string;
  settingDefaultNode: string;
  checkHealth: string;
  checkingHealth: string;
  healthOk: string;
  healthFailed: string;
  statusActive: string;
  statusDraining: string;
  statusReadonly: string;
  cleanupSectionTitle: string;
  cleanupSectionDesc: string;
  cleanupEmpty: string;
  processDue: string;
  processAll: string;
  processing: string;
  confirmProcessAll: string;
  confirmDeleteEntry: string;
  colDriverNode: string;
  colObjectKey: string;
  colAttempts: string;
  colNextRetry: string;
  colLastError: string;
  colActions: string;
  jobsSectionTitle: string;
  jobsSectionDesc: string;
  jobsEmpty: string;
  colJobType: string;
  colScope: string;
  colRoute: string;
  colResult: string;
  colProcessed: string;
  colTime: string;
  scopeSpaceLabel: string;
  scopeUserLabel: string;
  nodeScopeSystem: string;
  nodeScopeByoPrefix: string;
  jobReconcile: string;
  jobMigrate: string;
  jobMigrateObjects: string;
  jobCopyObjects: string;
  jobCleanup: string;
  jobSucceeded: string;
  jobFailed: string;
  defaultPolicyTitle: string;
  defaultPolicySubtitle: string;
  userDefaultPolicyTitle: string;
  userDefaultPolicySubtitle: string;
  defaultLimitLabel: string;
  softLimitLabel: string;
  savePolicy: string;
  policySaved: string;
  userPolicySaved: string;
  unconfiguredBannerTitle: string;
  unconfiguredBannerBody: string;
  applyDefaultBulk: string;
  confirmBulkApply: string;
  applying: string;
  setDefaultRow: string;
  poolFilterOwnOnly: string;
  poolFilterAllSpaces: string;
  filterAll: string;
  filterDisabled: string;
  filterWarning: string;
  filterHardLimit: string;
  filterNoLimit: string;
  filterUnlimited: string;
  searchSpacesPlaceholder: string;
  searchUsersPlaceholder: string;
  colSpaceName: string;
  colUserName: string;
  colPoolMode: string;
  colNode: string;
  colUsage: string;
  colQuota: string;
  colState: string;
  poolModeOwn: string;
  poolModeInherit: string;
  stateNormal: string;
  stateDisabled: string;
  stateWarning: string;
  stateHardLimit: string;
  stateUnconfigured: string;
  stateUnlimited: string;
  stateArchived: string;
  stateLocked: string;
  actionQuota: string;
  actionReconcile: string;
  actionMigrate: string;
  actionObjects: string;
  reconciling: string;
  noSpacesMatch: string;
  noUsersMatch: string;
  usersUnsupportedHint: string;
  quotaModalTitle: string;
  quotaModalUserTitle: string;
  quotaModeDisabled: string;
  quotaModeLimited: string;
  quotaModeUnlimited: string;
  quotaValueLabel: string;
  quotaPresetsLabel: string;
  quotaPreviewTitle: string;
  quotaPreviewHard: string;
  quotaPreviewSoft: string;
  quotaPreviewUsage: string;
  quotaDisabledNotice: string;
  quotaUnlimitedNotice: string;
  quotaUserUnlimitedNotice: string;
  quotaUnconfiguredHint: string;
  migrationModalTitle: string;
  migrationModalUserTitle: string;
  migrationSourceLabel: string;
  migrationTargetLabel: string;
  migrationNoTargetNodes: string;
  migrationCrossDriverNotice: string;
  migrationCleanupDelayLabel: string;
  migrationCleanupDelayHint: string;
  migrationPipelineTitle: string;
  migrationPipelineSummary: string;
  migrationPipelineUserSummary: string;
  migrationStart: string;
  migrationRunning: string;
  migrationDoneTitle: string;
  capabilitiesTitle: string;
  capabilityApproved: string;
  capabilityPending: string;
  // Self-Service, Multi-Pool, Object Locations & Child-Space Sub-Quotas
  selfServiceAccountTitle: string;
  selfServiceAccountSubtitle: string;
  selfServiceSpaceTitle: string;
  selfServiceSpaceSubtitle: string;
  selfServiceStatusTitle: string;
  selfServiceModeSystem: string;
  selfServiceModeByo: string;
  selfServiceModeInherited: string;
  selfServiceActiveNodeLabel: string;
  selfServiceUsedLabel: string;
  selfServiceQuotaLabel: string;
  selfServiceByoLimitHint: string;
  selfServiceSystemDisabledHint: string;
  selfServiceInheritedHint: string;
  selfServiceSwitchToSystem: string;
  selfServiceSwitchToSystemMigrate: string;
  selfServiceSwitching: string;
  spaceArchivedBannerTitle: string;
  spaceArchivedBannerBody: string;
  spaceLockedBannerTitle: string;
  spaceLockedBannerBody: string;
  poolsInventoryTitle: string;
  poolsInventoryDesc: string;
  poolsNoEntries: string;
  poolDefaultUploadTarget: string;
  poolObjectsUnit: string;
  selfServiceOwnNodesTitle: string;
  selfServiceOwnNodesDesc: string;
  selfServiceNoOwnNodes: string;
  selfServiceActiveBadge: string;
  selfServiceActivateAction: string;
  selfServiceActivateMigrateAction: string;
  selfServiceDeleteConfirm: string;
  selfServiceWizardTitle: string;
  selfServiceWizardDesc: string;
  selfServiceNoDriversTitle: string;
  selfServiceNoDriversBody: string;
  selfServiceDriverLabel: string;
  selfServiceNodeLabelInput: string;
  selfServiceNodeLabelPlaceholder: string;
  selfServiceTestConnection: string;
  selfServiceTesting: string;
  selfServiceTestOk: string;
  selfServiceTestFailed: string;
  selfServiceActivateAfterSave: string;
  selfServiceMigrateOnActivate: string;
  selfServiceMigrateHint: string;
  selfServiceSaveNode: string;
  selfServiceSaveAndActivate: string;
  selfServiceNodeSaved: string;
  selfServiceNodeActivated: string;
  selfServiceNodeMigrated: string;
  selfServiceNodeDeleted: string;
  selfServiceShowSecret: string;
  selfServiceHideSecret: string;
  // Object Explorer & Fine-Grained Object Migration
  locationsTitle: string;
  locationsDesc: string;
  locationsEmpty: string;
  locationsSearchPlaceholder: string;
  locationsAllPools: string;
  locationsAllPlugins: string;
  locationsSelectEntity: string;
  locationsSelectedCount: string;
  locationsMoveSelected: string;
  locationsColObject: string;
  locationsColPluginEntity: string;
  locationsColPoolNode: string;
  locationsColSize: string;
  objectMigrationTitle: string;
  objectMigrationSubtitle: string;
  objectMigrationSelectedLabel: string;
  objectMigrationTargetPoolLabel: string;
  objectMigrationNoTargetPools: string;
  objectMigrationQuotaDeltaTitle: string;
  objectMigrationQuotaFreeing: string;
  objectMigrationQuotaConsuming: string;
  objectMigrationQuotaNeutral: string;
  objectMigrationStart: string;
  objectMigrationRunning: string;
  objectMigrationDoneTitle: string;
  // Child-Space Sub-Quotas
  childSpacesTitle: string;
  childSpacesDesc: string;
  childSpacesEmpty: string;
  childSpacesUnsupportedHint: string;
  childSpacesColSpace: string;
  childSpacesColStatus: string;
  childSpacesColUsed: string;
  childSpacesColSubQuota: string;
  childSpacesInheritedPool: string;
  childSpacesEditQuota: string;
  childSpacesModePool: string;
  childSpacesModeDisabled: string;
  childSpacesModeLimited: string;
  childSpacesQuotaSaved: string;
  childSpacesStatusActive: string;
  childSpacesStatusArchived: string;
  childSpacesStatusLocked: string;
}

const DE: StorageWoerterbuch = {
  overviewTitle: 'Speicher-Übersicht & Driver',
  overviewSubtitle:
    'Backend-agnostische Orchestrierung aller registrierten Storage-Driver, Multi-Pool-Nodes, Cleanup-Aufträge und System-Jobs.',
  quotasTitle: 'Speicher-Quotas',
  quotasSubtitle:
    'Hierarchische Kontingente für Spaces und persönliche Benutzer-Speicherpools, Multi-Pool-Abgleich und feingranulare Datenmigrationen.',
  tabSpaces: 'Spaces',
  tabUsers: 'Benutzer',
  refresh: 'Aktualisieren',
  loading: 'Daten werden geladen…',
  save: 'Speichern',
  saving: 'Wird gespeichert…',
  cancel: 'Abbrechen',
  confirm: 'Bestätigen',
  deleteAction: 'Entfernen',
  close: 'Schließen',
  kpiDrivers: 'Registrierte Driver',
  kpiActiveNodes: 'Aktive Nodes',
  kpiCleanupDue: 'Fällige Cleanup-Einträge',
  kpiDefaultQuota: 'Space-Standard',
  driversSectionTitle: 'Registrierte Storage-Driver-Plugins',
  driversSectionDesc:
    'Konkrete Speicher-Backends binden sich über die privilegierte Capability storage:driver an diesen Provider an.',
  noDriversTitle: 'Kein Storage-Driver-Plugin registriert',
  noDriversBody:
    'SidelineOS-storage arbeitet backend-agnostisch und benötigt mindestens ein installiertes und freigegebenes Driver-Plugin, um Dateien zu speichern oder abzugleichen.',
  noDriversHint:
    'Installiere beispielsweise SidelineOS-storage-s3 (S3 / R2 / MinIO / Garage) und gib die Capability storage:driver im Notfall-Admin frei.',
  nodesSectionTitle: 'Verfügbare Storage-Nodes (alle Driver)',
  nodesSectionDesc:
    'Alle Nodes über sämtliche registrierten Driver im qualifizierten Format <driverId>:<nodeId>.',
  noNodesYet: 'Derzeit melden die registrierten Driver noch keine konfigurierten Nodes.',
  driverCapabilityPresign: 'Direkt-Presign',
  driverCapabilityMultipart: 'Multipart-Upload',
  driverCapabilitySelfService: 'BYO Self-Service',
  supported: 'Unterstützt',
  unsupported: 'Nicht unterstützt',
  defaultNodeBadge: 'Standard-Node',
  setAsDefaultNode: 'Als Standard setzen',
  settingDefaultNode: 'Setze Standard…',
  checkHealth: 'Health-Check',
  checkingHealth: 'Prüfe…',
  healthOk: 'Erreichbar',
  healthFailed: 'Fehler',
  statusActive: 'Aktiv',
  statusDraining: 'Draining',
  statusReadonly: 'Schreibgeschützt',
  cleanupSectionTitle: 'Zentrale Cleanup-Queue',
  cleanupSectionDesc:
    'Verzögerte Objekt-Löschungen nach Migrationen sowie automatische Wiederholungen fehlgeschlagener Löschaufträge mit exponentiellem Backoff.',
  cleanupEmpty: 'Keine offenen Cleanup-Einträge vorhanden.',
  processDue: 'Fällige verarbeiten',
  processAll: 'Alle jetzt verarbeiten',
  processing: 'Verarbeite…',
  confirmProcessAll: 'Alle geplanten Löschungen inkl. laufendem Delay jetzt sofort ausführen?',
  confirmDeleteEntry: 'Eintrag wirklich aus der Queue entfernen?',
  colDriverNode: 'Driver / Node',
  colObjectKey: 'Objekt-Schlüssel',
  colAttempts: 'Versuche',
  colNextRetry: 'Nächster Lauf',
  colLastError: 'Letzter Fehler',
  colActions: 'Aktionen',
  jobsSectionTitle: 'Job-Verlauf',
  jobsSectionDesc: 'Protokoll der letzten Verbrauchsabgleiche, Migrationen, Objekt-Kopien und Cleanup-Läufe.',
  jobsEmpty: 'Noch keine protokollierten Storage-Jobs vorhanden.',
  colJobType: 'Typ',
  colScope: 'Scope / Ziel',
  colRoute: 'Node / Route',
  colResult: 'Status',
  colProcessed: 'Objekte / Volumen',
  colTime: 'Zeitpunkt',
  scopeSpaceLabel: 'Space',
  scopeUserLabel: 'Benutzer',
  nodeScopeSystem: 'System',
  nodeScopeByoPrefix: 'BYO',
  jobReconcile: 'Abgleich',
  jobMigrate: 'Pool-Migration',
  jobMigrateObjects: 'Objekt-Migration',
  jobCopyObjects: 'Cross-Scope-Kopie',
  jobCleanup: 'Cleanup',
  jobSucceeded: 'Erfolgreich',
  jobFailed: 'Fehlgeschlagen',
  defaultPolicyTitle: 'Globale Space-Standard-Quota',
  defaultPolicySubtitle:
    'Wird direkt mit SidelineOS-Core synchronisiert und auf neue Spaces mit eigenem Speicherpool angewendet.',
  userDefaultPolicyTitle: 'Globale Benutzer-Standard-Quota',
  userDefaultPolicySubtitle:
    'Standard-Kontingent für neue Benutzerkonten. Ab Werk 0 MB (Uploads gesperrt bis zur bewussten Freigabe).',
  defaultLimitLabel: 'Standard-Limit',
  softLimitLabel: 'Soft-Limit (%)',
  savePolicy: 'Standard speichern',
  policySaved: 'Space-Standard-Quota gespeichert und mit Core synchronisiert.',
  userPolicySaved: 'Benutzer-Standard-Quota gespeichert und mit Core synchronisiert.',
  unconfiguredBannerTitle: 'Spaces mit eigenem Pool ohne absolutes Speicherlimit erkannt',
  unconfiguredBannerBody:
    'Spaces mit eigenem Speicherpool besitzen aktuell noch keinen konfigurierten Quota-Wert (NULL) und sind nicht als bewusst unbegrenzt markiert.',
  applyDefaultBulk: 'Standard-Quota anwenden',
  confirmBulkApply: 'Standard-Quota jetzt auf alle unkonfigurierten Spaces mit eigenem Pool anwenden?',
  applying: 'Wird angewendet…',
  setDefaultRow: 'Standard setzen',
  poolFilterOwnOnly: 'Nur eigene Pools',
  poolFilterAllSpaces: 'Alle Spaces',
  filterAll: 'Alle',
  filterDisabled: 'Gesperrt (0 MB)',
  filterWarning: 'Warnung',
  filterHardLimit: 'Limit erreicht',
  filterNoLimit: 'Kein Limit',
  filterUnlimited: 'Unbegrenzt',
  searchSpacesPlaceholder: 'Space, Slug, Typ oder Node suchen…',
  searchUsersPlaceholder: 'Name, Benutzername, UUID oder Node suchen…',
  colSpaceName: 'Space & Hierarchie',
  colUserName: 'Benutzer',
  colPoolMode: 'Speicherpool',
  colNode: 'Aktiver Upload-Node',
  colUsage: 'Belegt',
  colQuota: 'Limit & Auslastung',
  colState: 'Zustand',
  poolModeOwn: 'Eigener Pool',
  poolModeInherit: 'Geerbt',
  stateNormal: 'Normal',
  stateDisabled: 'Gesperrt (0 MB)',
  stateWarning: 'Warnung',
  stateHardLimit: 'Limit erreicht',
  stateUnconfigured: 'Kein Limit (Standard ausstehend)',
  stateUnlimited: 'Unbegrenzt',
  stateArchived: 'Archiviert',
  stateLocked: 'Gesperrt (Umzug)',
  actionQuota: 'Quota',
  actionReconcile: 'Abgleichen',
  actionMigrate: 'Pool migrieren',
  actionObjects: 'Objekte',
  reconciling: 'Gleiche ab…',
  noSpacesMatch: 'Keine Spaces für den gewählten Filter gefunden.',
  noUsersMatch: 'Keine Benutzer für den gewählten Filter gefunden.',
  usersUnsupportedHint:
    'Persönliche Benutzer-Speicherpools erfordern eine SidelineOS-Core-Version mit aktiviertem User-Storage-Scope.',
  quotaModalTitle: 'Space-Speicher-Quota bearbeiten',
  quotaModalUserTitle: 'Benutzer-Speicher-Quota bearbeiten',
  quotaModeDisabled: 'Gesperrt (0 MB)',
  quotaModeLimited: 'Begrenzt (MB / GB)',
  quotaModeUnlimited: 'Bewusst unbegrenzt',
  quotaValueLabel: 'Speicherlimit',
  quotaPresetsLabel: 'Schnellwahl',
  quotaPreviewTitle: 'Live-Vorschau',
  quotaPreviewHard: 'Hard-Limit (100 %)',
  quotaPreviewSoft: 'Soft-Limit-Warnung',
  quotaPreviewUsage: 'Aktuelle Auslastung',
  quotaDisabledNotice:
    'Mit 0 MB sind Uploads in den System-Speicherpool gesperrt. Bestehende Dateien bleiben les- und löschbar; eigene BYO-Nodes bleiben nutzbar.',
  quotaUnlimitedNotice:
    'Dieser Space wird explizit als unbegrenzt markiert (explicitUnlimited = true) und bei Bulk-Standard-Quota-Läufen übersprungen.',
  quotaUserUnlimitedNotice:
    'Dieser Benutzer-Speicherpool wird explizit als unbegrenzt markiert (explicitUnlimited = true).',
  quotaUnconfiguredHint:
    'Für diesen Space war bisher kein absolutes Limit gesetzt (NULL). Das Feld ist mit der globalen Standard-Quota vorausgefüllt.',
  migrationModalTitle: 'Gesamten Space-Pool auf Ziel-Node migrieren',
  migrationModalUserTitle: 'Benutzer-Speicherpool migrieren',
  migrationSourceLabel: 'Aktueller Quell-Node',
  migrationTargetLabel: 'Ziel-Node auswählen',
  migrationNoTargetNodes: 'Keine weiteren aktiven Ziel-Nodes verfügbar.',
  migrationCrossDriverNotice:
    'Cross-Driver-Migration erkannt: Alle Objekte werden per Stream zwischen unterschiedlichen Drivern kopiert und per statObject verifiziert.',
  migrationCleanupDelayLabel: 'Cleanup-Verzögerung (Minuten)',
  migrationCleanupDelayHint:
    'Quellobjekte werden erst nach Ablauf der Schutzfrist über die zentrale Cleanup-Queue entfernt.',
  migrationPipelineTitle: 'Verifikationsablauf',
  migrationPipelineSummary:
    '1. readObjectStream (spaces/<id>/) · 2. writeObjectStream zum Ziel-Driver · 3. statObject-Prüfung · 4. Objekt-Standorte aktualisieren & assignSpaceNode · 5. Verzögerte Cleanup-Queue',
  migrationPipelineUserSummary:
    '1. readObjectStream (users/<uuid>/) · 2. writeObjectStream zum Ziel-Driver · 3. statObject-Prüfung · 4. Objekt-Standorte aktualisieren & assignUserNode · 5. Verzögerte Cleanup-Queue',
  migrationStart: 'Migration starten',
  migrationRunning: 'Migriere & verifiziere…',
  migrationDoneTitle: 'Migration erfolgreich verifiziert',
  capabilitiesTitle: 'Privilegierte Capabilities',
  capabilityApproved: 'Freigegeben',
  capabilityPending: 'Ausstehend',
  selfServiceAccountTitle: 'Mein Speicher',
  selfServiceAccountSubtitle:
    'Verwalte deinen persönlichen Speicherpool, binde mehrere eigene S3-Speicher (BYO) an und verschiebe einzelne Datensätze flexibel zwischen Pools.',
  selfServiceSpaceTitle: 'Space-Speicher',
  selfServiceSpaceSubtitle:
    'Verwalte alle verfügbaren Speicherpools dieses Spaces (geerbt, System & BYO), verschiebe einzelne Objekte zwischen Nodes und steuere Unterkontingente für Kind-Spaces.',
  selfServiceStatusTitle: 'Aktiver Speicherstatus',
  selfServiceModeSystem: 'System-Speicher',
  selfServiceModeByo: 'Eigener Speicher (BYO)',
  selfServiceModeInherited: 'Geerbter Eltern-Pool',
  selfServiceActiveNodeLabel: 'Standard-Upload-Node',
  selfServiceUsedLabel: 'System-Verbrauch',
  selfServiceQuotaLabel: 'System-Kontingent',
  selfServiceByoLimitHint:
    'Neue Uploads laufen über deinen eigenen BYO-Node und belasten das zentrale System-Kontingent nicht. Bestehende Dateien auf anderen Nodes bleiben transparent erreichbar.',
  selfServiceSystemDisabledHint:
    'System-Uploads sind aktuell auf 0 MB begrenzt. Du kannst dennoch eigene BYO-Speicher-Nodes anbinden und sofort aktivieren.',
  selfServiceInheritedHint:
    'Dieser Space teilt sich den übergeordneten System-Pool. Du kannst zusätzlich eigene BYO-Speicher-Nodes anbinden und Objekte gezielt zwischen Pools verschieben.',
  selfServiceSwitchToSystem: 'System-Pool als Standard setzen',
  selfServiceSwitchToSystemMigrate: 'Mit Vollmigration auf System wechseln',
  selfServiceSwitching: 'Wechsle Speicher…',
  spaceArchivedBannerTitle: 'Space ist archiviert (Schreibschutz aktiv)',
  spaceArchivedBannerBody:
    'In einem archivierten Space sind keine Änderungen an Nodes, Quotas oder Objekt-Migrationen möglich. Bestehende Dateien bleiben lesbar.',
  spaceLockedBannerTitle: 'Space ist vorübergehend gesperrt',
  spaceLockedBannerBody:
    'Für diesen Space läuft aktuell eine Umzugs- oder Wartungsoperation im Core. Schreibaktionen sind bis zur Freigabe deaktiviert.',
  poolsInventoryTitle: 'Verfügbare Speicherpools (Multi-Pool)',
  poolsInventoryDesc:
    'Alle für diesen Kontext nutzbaren Pools inkl. geerbtem Eltern-Pool, System-Speicher und eigenen BYO-Nodes. Fach-Plugins lesen Dateien automatisch vom jeweiligen physischen Standort.',
  poolsNoEntries: 'Keine Speicherpools verfügbar.',
  poolDefaultUploadTarget: 'Standard-Upload-Ziel',
  poolObjectsUnit: 'Objekte',
  selfServiceOwnNodesTitle: 'Eigene BYO-Speicher-Nodes',
  selfServiceOwnNodesDesc:
    'Isolierte BYO-Nodes dieses Kontexts (mehrere Nodes parallel möglich, z. B. Schnell-Speicher & Archiv). Zugangsdaten werden im Driver verschlüsselt gespeichert.',
  selfServiceNoOwnNodes: 'Noch kein eigener BYO-Speicher-Node eingerichtet.',
  selfServiceActiveBadge: 'Standard-Upload',
  selfServiceActivateAction: 'Als Upload-Ziel',
  selfServiceActivateMigrateAction: 'Aktivieren & alle migrieren',
  selfServiceDeleteConfirm: 'Node endgültig entfernen?',
  selfServiceWizardTitle: 'Weiteren eigenen Speicher-Node anbinden',
  selfServiceWizardDesc:
    'Teste die Verbindung vor dem Speichern. Geheimnisse werden nach dem Speichern nie im Klartext zurückgegeben.',
  selfServiceNoDriversTitle: 'Kein Self-Service-Storage-Driver verfügbar',
  selfServiceNoDriversBody:
    'Derzeit unterstützt kein registrierter Storage-Driver die Selbstverwaltung eigener Speicher-Nodes. Wende dich bei Bedarf an die Systemadministration.',
  selfServiceDriverLabel: 'Speicher-Driver',
  selfServiceNodeLabelInput: 'Anzeigename',
  selfServiceNodeLabelPlaceholder: 'z. B. Vereins-Archiv (Hetzner / Backblaze B2)',
  selfServiceTestConnection: 'Verbindung testen',
  selfServiceTesting: 'Prüfe Verbindung…',
  selfServiceTestOk: 'Verbindung erfolgreich',
  selfServiceTestFailed: 'Verbindung fehlgeschlagen',
  selfServiceActivateAfterSave: 'Nach dem Speichern direkt als Standard-Upload-Ziel nutzen',
  selfServiceMigrateOnActivate: 'Alle bestehenden Dateien verifiziert auf den neuen Node migrieren',
  selfServiceMigrateHint:
    'Alternativ kannst du den Node passiv anbinden und unten im Objekt-Explorer nur ausgewählte Videos oder Datensätze verschieben.',
  selfServiceSaveNode: 'Node speichern',
  selfServiceSaveAndActivate: 'Speichern & aktivieren',
  selfServiceNodeSaved: 'Speicher-Node gespeichert.',
  selfServiceNodeActivated: 'Standard-Upload-Node umgestellt.',
  selfServiceNodeMigrated: 'Speicher-Node umgestellt und bestehende Dateien verifiziert migriert.',
  selfServiceNodeDeleted: 'Speicher-Node entfernt.',
  selfServiceShowSecret: 'Anzeigen',
  selfServiceHideSecret: 'Verbergen',
  locationsTitle: 'Objekt-Standorte & feingranulare Migration',
  locationsDesc:
    'Übersicht aller gespeicherten Dateien und ihrer physischen Nodes. Markiere einzelne Dateien oder ganze Plugin-Datensätze (z. B. ein Spielvideo), um sie verlustfrei auf einen anderen Pool zu verschieben.',
  locationsEmpty: 'Keine protokollierten Objekte für den aktuellen Filter vorhanden.',
  locationsSearchPlaceholder: 'Dateipfad, Plugin oder Entity-URI suchen…',
  locationsAllPools: 'Alle Pools',
  locationsAllPlugins: 'Alle Plugins',
  locationsSelectEntity: 'Datensatz wählen',
  locationsSelectedCount: 'ausgewählt',
  locationsMoveSelected: 'Auswahl auf Pool verschieben',
  locationsColObject: 'Objekt-Pfad',
  locationsColPluginEntity: 'Plugin & Datensatz',
  locationsColPoolNode: 'Physischer Pool / Node',
  locationsColSize: 'Größe',
  objectMigrationTitle: 'Ausgewählte Objekte auf Ziel-Pool verschieben',
  objectMigrationSubtitle:
    'Die Dateien werden verifiziert kopiert, ihr physischer Standort in der Datenbank aktualisiert und Quellobjekte erst nach Ablauf der Schutzfrist bereinigt.',
  objectMigrationSelectedLabel: 'Auswahl',
  objectMigrationTargetPoolLabel: 'Ziel-Speicherpool',
  objectMigrationNoTargetPools: 'Kein abweichender aktiver Ziel-Pool verfügbar.',
  objectMigrationQuotaDeltaTitle: 'Auswirkung auf System-Quota',
  objectMigrationQuotaFreeing: 'System-Kontingent wird entlastet um',
  objectMigrationQuotaConsuming: 'System-Kontingent wird zusätzlich belegt um',
  objectMigrationQuotaNeutral: 'Keine Auswirkung auf das zentrale System-Kontingent.',
  objectMigrationStart: 'Objekte verschieben',
  objectMigrationRunning: 'Verschiebe & verifiziere…',
  objectMigrationDoneTitle: 'Objekte erfolgreich verschoben',
  childSpacesTitle: 'Unterkontingente für Kind-Spaces',
  childSpacesDesc:
    'Optionale Obergrenzen für untergeordnete Spaces (z. B. Abteilungen, Teams, Units), die den Speicherpool dieses Spaces erben.',
  childSpacesEmpty: 'Dieser Space hat derzeit keine direkt untergeordneten Spaces.',
  childSpacesUnsupportedHint:
    'Kind-Space-Unterkontingente erfordern SidelineOS-Core v0.3.0 mit Space-Hierarchie-Unterstützung.',
  childSpacesColSpace: 'Kind-Space',
  childSpacesColStatus: 'Status',
  childSpacesColUsed: 'Belegt',
  childSpacesColSubQuota: 'Unterkontingent',
  childSpacesInheritedPool: 'Eltern-Pool (kein Limit)',
  childSpacesEditQuota: 'Limit ändern',
  childSpacesModePool: 'Eltern-Pool',
  childSpacesModeDisabled: 'Gesperrt (0 MB)',
  childSpacesModeLimited: 'Eigenes Limit',
  childSpacesQuotaSaved: 'Unterkontingent gespeichert.',
  childSpacesStatusActive: 'Aktiv',
  childSpacesStatusArchived: 'Archiviert',
  childSpacesStatusLocked: 'Gesperrt',
};

const EN: StorageWoerterbuch = {
  overviewTitle: 'Storage Overview & Drivers',
  overviewSubtitle:
    'Backend-agnostic orchestration across all registered storage drivers, multi-pool nodes, cleanup tasks, and system jobs.',
  quotasTitle: 'Storage Quotas',
  quotasSubtitle:
    'Hierarchical quotas for Spaces and personal user storage pools, multi-pool reconciliation, and fine-grained data migrations.',
  tabSpaces: 'Spaces',
  tabUsers: 'Users',
  refresh: 'Refresh',
  loading: 'Loading data…',
  save: 'Save',
  saving: 'Saving…',
  cancel: 'Cancel',
  confirm: 'Confirm',
  deleteAction: 'Remove',
  close: 'Close',
  kpiDrivers: 'Registered Drivers',
  kpiActiveNodes: 'Active Nodes',
  kpiCleanupDue: 'Due Cleanup Items',
  kpiDefaultQuota: 'Space Default',
  driversSectionTitle: 'Registered Storage Driver Plugins',
  driversSectionDesc:
    'Concrete storage backends register themselves with this provider via the privileged storage:driver capability.',
  noDriversTitle: 'No Storage Driver Plugin Registered',
  noDriversBody:
    'SidelineOS-storage is backend-agnostic and requires at least one installed and approved driver plugin to store or reconcile files.',
  noDriversHint:
    'Install SidelineOS-storage-s3 (S3 / R2 / MinIO / Garage), for example, and approve the storage:driver capability in Recovery Admin.',
  nodesSectionTitle: 'Available Storage Nodes (All Drivers)',
  nodesSectionDesc:
    'Aggregated nodes across all registered drivers in qualified <driverId>:<nodeId> notation.',
  noNodesYet: 'No configured nodes are reported by the registered drivers yet.',
  driverCapabilityPresign: 'Direct Presign',
  driverCapabilityMultipart: 'Multipart Upload',
  driverCapabilitySelfService: 'BYO Self-Service',
  supported: 'Supported',
  unsupported: 'Not supported',
  defaultNodeBadge: 'Default Node',
  setAsDefaultNode: 'Set as Default',
  settingDefaultNode: 'Setting default…',
  checkHealth: 'Health Check',
  checkingHealth: 'Checking…',
  healthOk: 'Healthy',
  healthFailed: 'Failed',
  statusActive: 'Active',
  statusDraining: 'Draining',
  statusReadonly: 'Read-only',
  cleanupSectionTitle: 'Central Cleanup Queue',
  cleanupSectionDesc:
    'Deferred object deletions after migrations and automatic retries for failed deletes using exponential backoff.',
  cleanupEmpty: 'No pending cleanup entries.',
  processDue: 'Process Due',
  processAll: 'Process All Now',
  processing: 'Processing…',
  confirmProcessAll: 'Run all queued deletions immediately, including items still in grace period?',
  confirmDeleteEntry: 'Remove this entry from the cleanup queue?',
  colDriverNode: 'Driver / Node',
  colObjectKey: 'Object Key',
  colAttempts: 'Attempts',
  colNextRetry: 'Next Retry',
  colLastError: 'Last Error',
  colActions: 'Actions',
  jobsSectionTitle: 'Job History',
  jobsSectionDesc: 'Audit log of recent reconciliations, migrations, object copies, and cleanup runs.',
  jobsEmpty: 'No storage jobs recorded yet.',
  colJobType: 'Type',
  colScope: 'Scope / Target',
  colRoute: 'Node / Route',
  colResult: 'Status',
  colProcessed: 'Objects / Volume',
  colTime: 'Timestamp',
  scopeSpaceLabel: 'Space',
  scopeUserLabel: 'User',
  nodeScopeSystem: 'System',
  nodeScopeByoPrefix: 'BYO',
  jobReconcile: 'Reconcile',
  jobMigrate: 'Pool Migration',
  jobMigrateObjects: 'Object Migration',
  jobCopyObjects: 'Cross-Scope Copy',
  jobCleanup: 'Cleanup',
  jobSucceeded: 'Succeeded',
  jobFailed: 'Failed',
  defaultPolicyTitle: 'Global Space Default Quota',
  defaultPolicySubtitle:
    'Synced directly with SidelineOS-Core and automatically applied to new Spaces with their own storage pool.',
  userDefaultPolicyTitle: 'Global User Default Quota',
  userDefaultPolicySubtitle:
    'Default quota for new user accounts. Ships at 0 MB (uploads disabled until explicitly enabled).',
  defaultLimitLabel: 'Default Limit',
  softLimitLabel: 'Soft Limit (%)',
  savePolicy: 'Save Default',
  policySaved: 'Space default quota saved and synced with Core.',
  userPolicySaved: 'User default quota saved and synced with Core.',
  unconfiguredBannerTitle: 'Spaces with own storage pool missing an absolute limit',
  unconfiguredBannerBody:
    'Spaces with their own storage pool currently have no configured quota value (NULL) and are not marked as explicitly unlimited.',
  applyDefaultBulk: 'Apply Default Quota',
  confirmBulkApply: 'Apply the global default quota to all unconfigured Spaces with own storage pool?',
  applying: 'Applying…',
  setDefaultRow: 'Set Default',
  poolFilterOwnOnly: 'Own Pools Only',
  poolFilterAllSpaces: 'All Spaces',
  filterAll: 'All',
  filterDisabled: 'Disabled (0 MB)',
  filterWarning: 'Warning',
  filterHardLimit: 'Limit Reached',
  filterNoLimit: 'No Limit',
  filterUnlimited: 'Unlimited',
  searchSpacesPlaceholder: 'Search space, slug, kind, or node…',
  searchUsersPlaceholder: 'Search name, username, UUID, or node…',
  colSpaceName: 'Space & Hierarchy',
  colUserName: 'User',
  colPoolMode: 'Storage Pool',
  colNode: 'Default Upload Node',
  colUsage: 'Used',
  colQuota: 'Limit & Utilization',
  colState: 'State',
  poolModeOwn: 'Own Pool',
  poolModeInherit: 'Inherited',
  stateNormal: 'Nominal',
  stateDisabled: 'Disabled (0 MB)',
  stateWarning: 'Warning',
  stateHardLimit: 'Limit Reached',
  stateUnconfigured: 'No Limit (Default Pending)',
  stateUnlimited: 'Unlimited',
  stateArchived: 'Archived',
  stateLocked: 'Locked (Transfer)',
  actionQuota: 'Quota',
  actionReconcile: 'Reconcile',
  actionMigrate: 'Migrate Pool',
  actionObjects: 'Objects',
  reconciling: 'Reconciling…',
  noSpacesMatch: 'No Spaces match the selected filter.',
  noUsersMatch: 'No users match the selected filter.',
  usersUnsupportedHint:
    'Personal user storage pools require a SidelineOS-Core version with User Storage Scope enabled.',
  quotaModalTitle: 'Edit Space Storage Quota',
  quotaModalUserTitle: 'Edit User Storage Quota',
  quotaModeDisabled: 'Disabled (0 MB)',
  quotaModeLimited: 'Limited (MB / GB)',
  quotaModeUnlimited: 'Explicitly Unlimited',
  quotaValueLabel: 'Storage Limit',
  quotaPresetsLabel: 'Quick Presets',
  quotaPreviewTitle: 'Live Preview',
  quotaPreviewHard: 'Hard Limit (100%)',
  quotaPreviewSoft: 'Soft Limit Warning',
  quotaPreviewUsage: 'Current Utilization',
  quotaDisabledNotice:
    'At 0 MB, uploads to the system storage pool are blocked. Existing files remain readable and deletable; own BYO nodes remain usable.',
  quotaUnlimitedNotice:
    'This Space will be explicitly marked as unlimited (explicitUnlimited = true) and skipped during bulk default quota runs.',
  quotaUserUnlimitedNotice:
    'This user storage pool will be explicitly marked as unlimited (explicitUnlimited = true).',
  quotaUnconfiguredHint:
    'This Space had no absolute limit configured (NULL). The field is prefilled with the global default quota.',
  migrationModalTitle: 'Migrate Entire Space Pool to Target Node',
  migrationModalUserTitle: 'Migrate User Storage Pool',
  migrationSourceLabel: 'Current Source Node',
  migrationTargetLabel: 'Select Target Node',
  migrationNoTargetNodes: 'No other active target nodes available.',
  migrationCrossDriverNotice:
    'Cross-driver migration detected: All objects will be streamed across drivers and verified via statObject.',
  migrationCleanupDelayLabel: 'Cleanup Delay (minutes)',
  migrationCleanupDelayHint:
    'Source objects will only be removed via the central cleanup queue after the grace period elapses.',
  migrationPipelineTitle: 'Verification Pipeline',
  migrationPipelineSummary:
    '1. readObjectStream (spaces/<id>/) · 2. writeObjectStream to target driver · 3. statObject verification · 4. Update object locations & assignSpaceNode · 5. Deferred cleanup queue',
  migrationPipelineUserSummary:
    '1. readObjectStream (users/<uuid>/) · 2. writeObjectStream to target driver · 3. statObject verification · 4. Update object locations & assignUserNode · 5. Deferred cleanup queue',
  migrationStart: 'Start Migration',
  migrationRunning: 'Migrating & verifying…',
  migrationDoneTitle: 'Migration Verified Successfully',
  capabilitiesTitle: 'Privileged Capabilities',
  capabilityApproved: 'Approved',
  capabilityPending: 'Pending',
  selfServiceAccountTitle: 'My Storage',
  selfServiceAccountSubtitle:
    'Manage your personal storage pool, connect multiple own S3 buckets (BYO), and move individual datasets between pools.',
  selfServiceSpaceTitle: 'Space Storage',
  selfServiceSpaceSubtitle:
    'Manage all available storage pools for this Space (inherited, system & BYO), move individual objects between nodes, and control child-Space sub-quotas.',
  selfServiceStatusTitle: 'Active Storage Status',
  selfServiceModeSystem: 'System Storage',
  selfServiceModeByo: 'Own Storage (BYO)',
  selfServiceModeInherited: 'Inherited Parent Pool',
  selfServiceActiveNodeLabel: 'Default Upload Node',
  selfServiceUsedLabel: 'System Usage',
  selfServiceQuotaLabel: 'System Quota',
  selfServiceByoLimitHint:
    'New uploads go directly to your BYO node without counting against system quota. Existing files on other nodes remain transparently accessible.',
  selfServiceSystemDisabledHint:
    'System uploads are currently limited to 0 MB. You can still connect and activate your own BYO storage nodes right away.',
  selfServiceInheritedHint:
    'This Space shares the parent system pool. You can also connect your own BYO storage nodes and move objects selectively between pools.',
  selfServiceSwitchToSystem: 'Set System Pool as Default',
  selfServiceSwitchToSystemMigrate: 'Switch & Migrate All to System',
  selfServiceSwitching: 'Switching storage…',
  spaceArchivedBannerTitle: 'Space is archived (read-only)',
  spaceArchivedBannerBody:
    'Modifications to nodes, quotas, or object migrations are disabled while a Space is archived. Existing files remain readable.',
  spaceLockedBannerTitle: 'Space is temporarily locked',
  spaceLockedBannerBody:
    'A transfer or maintenance operation is currently in progress in Core. Write actions are disabled until the lock is released.',
  poolsInventoryTitle: 'Available Storage Pools (Multi-Pool)',
  poolsInventoryDesc:
    'All storage pools usable in this scope including inherited parent pool, system storage, and own BYO nodes. Domain plugins automatically read files from their physical node.',
  poolsNoEntries: 'No storage pools available.',
  poolDefaultUploadTarget: 'Default Upload Target',
  poolObjectsUnit: 'objects',
  selfServiceOwnNodesTitle: 'Own BYO Storage Nodes',
  selfServiceOwnNodesDesc:
    'Isolated BYO nodes for this scope (multiple parallel nodes supported, e.g. hot storage & archive). Credentials are encrypted inside the driver.',
  selfServiceNoOwnNodes: 'No custom BYO storage node configured yet.',
  selfServiceActiveBadge: 'Default Upload',
  selfServiceActivateAction: 'Set as Upload Target',
  selfServiceActivateMigrateAction: 'Activate & Migrate All',
  selfServiceDeleteConfirm: 'Permanently remove this node?',
  selfServiceWizardTitle: 'Connect Additional Own Storage Node',
  selfServiceWizardDesc:
    'Test the connection before saving. Secrets are never returned in plaintext after saving.',
  selfServiceNoDriversTitle: 'No Self-Service Storage Driver Available',
  selfServiceNoDriversBody:
    'No registered storage driver currently supports self-service storage nodes. Contact your system administrator if needed.',
  selfServiceDriverLabel: 'Storage Driver',
  selfServiceNodeLabelInput: 'Display Name',
  selfServiceNodeLabelPlaceholder: 'e.g. Club Archive (Hetzner / Backblaze B2)',
  selfServiceTestConnection: 'Test Connection',
  selfServiceTesting: 'Testing connection…',
  selfServiceTestOk: 'Connection succeeded',
  selfServiceTestFailed: 'Connection failed',
  selfServiceActivateAfterSave: 'Set immediately as default upload target after saving',
  selfServiceMigrateOnActivate: 'Verify and migrate all existing files to the new node',
  selfServiceMigrateHint:
    'Alternatively, keep the node passive and move selected videos or datasets below in the Object Explorer.',
  selfServiceSaveNode: 'Save Node',
  selfServiceSaveAndActivate: 'Save & Activate',
  selfServiceNodeSaved: 'Storage node saved.',
  selfServiceNodeActivated: 'Default upload node updated.',
  selfServiceNodeMigrated: 'Storage node updated and existing files migrated with verification.',
  selfServiceNodeDeleted: 'Storage node removed.',
  selfServiceShowSecret: 'Show',
  selfServiceHideSecret: 'Hide',
  locationsTitle: 'Object Locations & Fine-Grained Migration',
  locationsDesc:
    'Overview of stored files and their physical nodes. Select individual files or entire plugin datasets (e.g., a game video) to move them without data loss to another pool.',
  locationsEmpty: 'No tracked objects match the current filter.',
  locationsSearchPlaceholder: 'Search object path, plugin, or entity URI…',
  locationsAllPools: 'All Pools',
  locationsAllPlugins: 'All Plugins',
  locationsSelectEntity: 'Select dataset',
  locationsSelectedCount: 'selected',
  locationsMoveSelected: 'Move selection to pool',
  locationsColObject: 'Object Path',
  locationsColPluginEntity: 'Plugin & Dataset',
  locationsColPoolNode: 'Physical Pool / Node',
  locationsColSize: 'Size',
  objectMigrationTitle: 'Move Selected Objects to Target Pool',
  objectMigrationSubtitle:
    'Files are copied with verification, their physical location is updated in the database, and source objects are cleaned up after the safety delay.',
  objectMigrationSelectedLabel: 'Selection',
  objectMigrationTargetPoolLabel: 'Target Storage Pool',
  objectMigrationNoTargetPools: 'No other active target pool available.',
  objectMigrationQuotaDeltaTitle: 'System Quota Impact',
  objectMigrationQuotaFreeing: 'System quota freed by',
  objectMigrationQuotaConsuming: 'Additional system quota used',
  objectMigrationQuotaNeutral: 'No impact on central system quota.',
  objectMigrationStart: 'Move Objects',
  objectMigrationRunning: 'Moving & verifying…',
  objectMigrationDoneTitle: 'Objects Moved Successfully',
  childSpacesTitle: 'Child Space Sub-Quotas',
  childSpacesDesc:
    'Optional storage ceilings for direct child Spaces (e.g., departments, teams, units) that inherit this Space’s storage pool.',
  childSpacesEmpty: 'This Space currently has no direct child Spaces.',
  childSpacesUnsupportedHint:
    'Child Space sub-quotas require SidelineOS-Core v0.3.0 with Space hierarchy support.',
  childSpacesColSpace: 'Child Space',
  childSpacesColStatus: 'Status',
  childSpacesColUsed: 'Used',
  childSpacesColSubQuota: 'Sub-Quota',
  childSpacesInheritedPool: 'Parent Pool (No Limit)',
  childSpacesEditQuota: 'Edit Limit',
  childSpacesModePool: 'Parent Pool',
  childSpacesModeDisabled: 'Disabled (0 MB)',
  childSpacesModeLimited: 'Custom Limit',
  childSpacesQuotaSaved: 'Sub-quota saved.',
  childSpacesStatusActive: 'Active',
  childSpacesStatusArchived: 'Archived',
  childSpacesStatusLocked: 'Locked',
};

export function getWoerterbuch(locale: UnterstuetzteSprache): StorageWoerterbuch {
  return locale === 'en' ? EN : DE;
}

export function formatSpaceKind(kind: SpaceKind, locale: UnterstuetzteSprache = 'de'): string {
  const mapDe: Record<SpaceKind, string> = {
    club: 'Verein',
    department: 'Abteilung',
    team: 'Team',
    unit: 'Unit',
    event: 'Event',
    group: 'Gruppe',
    project: 'Projekt',
  };
  const mapEn: Record<SpaceKind, string> = {
    club: 'Club',
    department: 'Department',
    team: 'Team',
    unit: 'Unit',
    event: 'Event',
    group: 'Group',
    project: 'Project',
  };
  return (locale === 'en' ? mapEn : mapDe)[kind] ?? kind;
}

export function formatPoolKind(
  poolKind: StoragePoolKind,
  locale: UnterstuetzteSprache = 'de'
): string {
  if (poolKind === 'inherited') {
    return locale === 'en' ? 'Inherited Pool' : 'Geerbter Pool';
  }
  if (poolKind === 'byo') {
    return locale === 'en' ? 'BYO Pool' : 'BYO-Pool';
  }
  return locale === 'en' ? 'System Pool' : 'System-Pool';
}

export function formatBytes(bytes: number, locale: UnterstuetzteSprache = 'de'): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const base = 1024;
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(base)), units.length - 1);
  const value = bytes / Math.pow(base, idx);
  const formatted = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'de-DE', {
    maximumFractionDigits: idx === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2,
  }).format(value);
  return `${formatted} ${units[idx]}`;
}

export function formatDateTime(iso: string, locale: UnterstuetzteSprache = 'de'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'de-DE', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(d);
}
