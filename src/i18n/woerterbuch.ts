import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';

export interface StorageWoerterbuch {
  overviewTitle: string;
  overviewSubtitle: string;
  quotasTitle: string;
  quotasSubtitle: string;
  tabClubs: string;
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
  scopeClubLabel: string;
  scopeUserLabel: string;
  scopeTeamLabel: string;
  nodeScopeSystem: string;
  nodeScopeByoPrefix: string;
  driverCapabilitySelfService: string;
  jobReconcile: string;
  jobMigrate: string;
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
  filterAll: string;
  filterDisabled: string;
  filterWarning: string;
  filterHardLimit: string;
  filterNoLimit: string;
  filterUnlimited: string;
  searchClubsPlaceholder: string;
  searchUsersPlaceholder: string;
  colClubName: string;
  colUserName: string;
  colNode: string;
  colUsage: string;
  colQuota: string;
  colState: string;
  stateNormal: string;
  stateDisabled: string;
  stateWarning: string;
  stateHardLimit: string;
  stateUnconfigured: string;
  stateUnlimited: string;
  actionQuota: string;
  actionReconcile: string;
  actionMigrate: string;
  reconciling: string;
  noClubsMatch: string;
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
  // Self-Service BYO Storage & Club Team Sub-Quotas
  selfServiceAccountTitle: string;
  selfServiceAccountSubtitle: string;
  selfServiceClubTitle: string;
  selfServiceClubSubtitle: string;
  selfServiceStatusTitle: string;
  selfServiceModeSystem: string;
  selfServiceModeByo: string;
  selfServiceActiveNodeLabel: string;
  selfServiceUsedLabel: string;
  selfServiceQuotaLabel: string;
  selfServiceByoLimitHint: string;
  selfServiceSystemDisabledHint: string;
  selfServiceSwitchToSystem: string;
  selfServiceSwitchToSystemMigrate: string;
  selfServiceSwitching: string;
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
  clubTeamsTitle: string;
  clubTeamsDesc: string;
  clubTeamsEmpty: string;
  clubTeamsUnsupportedHint: string;
  clubTeamsColTeam: string;
  clubTeamsColStatus: string;
  clubTeamsColUsed: string;
  clubTeamsColSubQuota: string;
  clubTeamsInheritedPool: string;
  clubTeamsEditQuota: string;
  clubTeamsModePool: string;
  clubTeamsModeDisabled: string;
  clubTeamsModeLimited: string;
  clubTeamsQuotaSaved: string;
  clubTeamsStatusActive: string;
  clubTeamsStatusArchived: string;
}

const DE: StorageWoerterbuch = {
  overviewTitle: 'Speicher-Übersicht & Driver',
  overviewSubtitle:
    'Backend-agnostische Orchestrierung aller registrierten Storage-Driver, Nodes, Cleanup-Aufträge und System-Jobs.',
  quotasTitle: 'Speicher-Quotas',
  quotasSubtitle:
    'Zentrale Kontingente für Vereine und persönliche Benutzer-Speicherpools, exakter Verbrauchsabgleich und verifizierte Migrationen.',
  tabClubs: 'Vereine',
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
  kpiDefaultQuota: 'Vereins-Standard',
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
  jobsSectionDesc: 'Protokoll der letzten Verbrauchsabgleiche, Migrationen und Cleanup-Läufe.',
  jobsEmpty: 'Noch keine protokollierten Storage-Jobs vorhanden.',
  colJobType: 'Typ',
  colScope: 'Scope / Ziel',
  colRoute: 'Node / Route',
  colResult: 'Status',
  colProcessed: 'Objekte / Volumen',
  colTime: 'Zeitpunkt',
  scopeClubLabel: 'Verein',
  scopeUserLabel: 'Benutzer',
  scopeTeamLabel: 'Team',
  nodeScopeSystem: 'System',
  nodeScopeByoPrefix: 'BYO',
  jobReconcile: 'Abgleich',
  jobMigrate: 'Migration',
  jobCleanup: 'Cleanup',
  jobSucceeded: 'Erfolgreich',
  jobFailed: 'Fehlgeschlagen',
  defaultPolicyTitle: 'Globale Vereins-Standard-Quota',
  defaultPolicySubtitle:
    'Wird direkt mit SidelineOS-Core synchronisiert und automatisch auf alle neu angelegten Vereine angewendet.',
  userDefaultPolicyTitle: 'Globale Benutzer-Standard-Quota',
  userDefaultPolicySubtitle:
    'Standard-Kontingent für neue Benutzerkonten. Ab Werk 0 MB (Uploads gesperrt bis zur bewussten Freigabe).',
  defaultLimitLabel: 'Standard-Limit',
  softLimitLabel: 'Soft-Limit (%)',
  savePolicy: 'Standard speichern',
  policySaved: 'Vereins-Standard-Quota gespeichert und mit Core synchronisiert.',
  userPolicySaved: 'Benutzer-Standard-Quota gespeichert und mit Core synchronisiert.',
  unconfiguredBannerTitle: 'Vereine ohne absolutes Speicherlimit erkannt',
  unconfiguredBannerBody:
    'Vereine besitzen aktuell noch keinen konfigurierten Quota-Wert (NULL) und sind nicht als bewusst unbegrenzt markiert.',
  applyDefaultBulk: 'Standard-Quota anwenden',
  confirmBulkApply: 'Standard-Quota jetzt auf alle unkonfigurierten Vereine anwenden?',
  applying: 'Wird angewendet…',
  setDefaultRow: 'Standard setzen',
  filterAll: 'Alle',
  filterDisabled: 'Gesperrt (0 MB)',
  filterWarning: 'Warnung',
  filterHardLimit: 'Limit erreicht',
  filterNoLimit: 'Kein Limit',
  filterUnlimited: 'Unbegrenzt',
  searchClubsPlaceholder: 'Verein, Slug oder Node suchen…',
  searchUsersPlaceholder: 'Name, Benutzername, UUID oder Node suchen…',
  colClubName: 'Verein',
  colUserName: 'Benutzer',
  colNode: 'Zugewiesener Node',
  colUsage: 'Belegt',
  colQuota: 'Limit & Auslastung',
  colState: 'Zustand',
  stateNormal: 'Normal',
  stateDisabled: 'Gesperrt (0 MB)',
  stateWarning: 'Warnung',
  stateHardLimit: 'Limit erreicht',
  stateUnconfigured: 'Kein Limit (Standard ausstehend)',
  stateUnlimited: 'Unbegrenzt',
  actionQuota: 'Quota',
  actionReconcile: 'Abgleichen',
  actionMigrate: 'Migrieren',
  reconciling: 'Gleiche ab…',
  noClubsMatch: 'Keine Vereine für den gewählten Filter gefunden.',
  noUsersMatch: 'Keine Benutzer für den gewählten Filter gefunden.',
  usersUnsupportedHint:
    'Persönliche Benutzer-Speicherpools erfordern eine SidelineOS-Core-Version mit aktiviertem User-Storage-Scope.',
  quotaModalTitle: 'Vereins-Speicher-Quota bearbeiten',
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
    'Mit 0 MB sind Uploads in den persönlichen Speicherpool dieses Benutzers gesperrt. Bestehende Dateien bleiben les- und löschbar.',
  quotaUnlimitedNotice:
    'Dieser Verein wird explizit als unbegrenzt markiert (explicitUnlimited = true) und bei Bulk-Standard-Quota-Läufen übersprungen.',
  quotaUserUnlimitedNotice:
    'Dieser Benutzer-Speicherpool wird explizit als unbegrenzt markiert (explicitUnlimited = true).',
  quotaUnconfiguredHint:
    'Für diesen Verein war bisher kein absolutes Limit gesetzt (NULL). Das Feld ist mit der globalen Standard-Quota vorausgefüllt.',
  migrationModalTitle: 'Verein auf Ziel-Node migrieren',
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
    '1. readObjectStream vom Quell-Driver · 2. writeObjectStream zum Ziel-Driver · 3. statObject-Größen-/ETag-Prüfung · 4. Atomare Umschaltung (assignClubNode) · 5. Verzögerte Cleanup-Queue',
  migrationPipelineUserSummary:
    '1. readObjectStream (users/<uuid>/) · 2. writeObjectStream zum Ziel-Driver · 3. statObject-Größen-/ETag-Prüfung · 4. Atomare Umschaltung (assignUserNode) · 5. Verzögerte Cleanup-Queue',
  migrationStart: 'Migration starten',
  migrationRunning: 'Migriere & verifiziere…',
  migrationDoneTitle: 'Migration erfolgreich verifiziert',
  capabilitiesTitle: 'Privilegierte Capabilities',
  capabilityApproved: 'Freigegeben',
  capabilityPending: 'Ausstehend',
  selfServiceAccountTitle: 'Mein Speicher',
  selfServiceAccountSubtitle:
    'Verwalte deinen persönlichen Speicherpool oder binde einen eigenen S3-kompatiblen Speicher (Bring Your Own Storage) an.',
  selfServiceClubTitle: 'Vereins-Speicher',
  selfServiceClubSubtitle:
    'Verwalte den Vereins-Speicher, binde eigenen S3-Speicher (BYO) an und steuere optionale Unterkontingente für Teams.',
  selfServiceStatusTitle: 'Aktiver Speicherstatus',
  selfServiceModeSystem: 'System-Speicher',
  selfServiceModeByo: 'Eigener Speicher (BYO)',
  selfServiceActiveNodeLabel: 'Aktiver Node',
  selfServiceUsedLabel: 'Belegt',
  selfServiceQuotaLabel: 'System-Kontingent',
  selfServiceByoLimitHint:
    'Uploads laufen über deinen eigenen Speicher-Node. Das zentrale System-Hard-Limit greift dabei nicht; dein Verbrauch bleibt zur Übersicht erfasst.',
  selfServiceSystemDisabledHint:
    'System-Uploads sind aktuell auf 0 MB begrenzt. Du kannst dennoch einen eigenen Speicher-Node anbinden und sofort aktivieren.',
  selfServiceSwitchToSystem: 'Auf System-Speicher wechseln',
  selfServiceSwitchToSystemMigrate: 'Mit Migration auf System wechseln',
  selfServiceSwitching: 'Wechsle Speicher…',
  selfServiceOwnNodesTitle: 'Eigene Speicher-Nodes',
  selfServiceOwnNodesDesc:
    'Nur für diesen Kontext sichtbare und isolierte BYO-Nodes. Zugangsdaten werden im Driver verschlüsselt gespeichert.',
  selfServiceNoOwnNodes: 'Noch kein eigener Speicher-Node eingerichtet.',
  selfServiceActiveBadge: 'Aktiv',
  selfServiceActivateAction: 'Aktivieren',
  selfServiceActivateMigrateAction: 'Mit Migration aktivieren',
  selfServiceDeleteConfirm: 'Node endgültig entfernen?',
  selfServiceWizardTitle: 'Eigenen Speicher-Node anbinden',
  selfServiceWizardDesc:
    'Teste die Verbindung vor dem Speichern. Geheimnisse werden nach dem Speichern nie im Klartext zurückgegeben.',
  selfServiceNoDriversTitle: 'Kein Self-Service-Storage-Driver verfügbar',
  selfServiceNoDriversBody:
    'Derzeit unterstützt kein registrierter Storage-Driver die Selbstverwaltung eigener Speicher-Nodes. Wende dich bei Bedarf an die Systemadministration.',
  selfServiceDriverLabel: 'Speicher-Driver',
  selfServiceNodeLabelInput: 'Anzeigename',
  selfServiceNodeLabelPlaceholder: 'z. B. Mein Cloudflare R2 Bucket',
  selfServiceTestConnection: 'Verbindung testen',
  selfServiceTesting: 'Prüfe Verbindung…',
  selfServiceTestOk: 'Verbindung erfolgreich',
  selfServiceTestFailed: 'Verbindung fehlgeschlagen',
  selfServiceActivateAfterSave: 'Nach dem Speichern direkt als aktiven Speicher nutzen',
  selfServiceMigrateOnActivate: 'Bestehende Dateien verifiziert auf den neuen Node migrieren',
  selfServiceMigrateHint:
    'Vorhandene Dateien werden per Stream kopiert, verifiziert und danach verzögert auf dem Quell-Node bereinigt.',
  selfServiceSaveNode: 'Node speichern',
  selfServiceSaveAndActivate: 'Speichern & aktivieren',
  selfServiceNodeSaved: 'Speicher-Node gespeichert.',
  selfServiceNodeActivated: 'Aktiver Speicher-Node umgestellt.',
  selfServiceNodeMigrated: 'Speicher-Node umgestellt und bestehende Dateien verifiziert migriert.',
  selfServiceNodeDeleted: 'Speicher-Node entfernt.',
  selfServiceShowSecret: 'Anzeigen',
  selfServiceHideSecret: 'Verbergen',
  clubTeamsTitle: 'Team-Unterkontingente',
  clubTeamsDesc:
    'Optionale Obergrenzen pro Team innerhalb des Vereins-Speichers. Ohne eigenes Limit nutzt ein Team den gemeinsamen Vereins-Pool.',
  clubTeamsEmpty: 'In diesem Verein sind derzeit keine Teams vorhanden.',
  clubTeamsUnsupportedHint:
    'Team-Unterkontingente erfordern eine SidelineOS-Core-Version mit Team-Quota-Unterstützung.',
  clubTeamsColTeam: 'Team',
  clubTeamsColStatus: 'Status',
  clubTeamsColUsed: 'Belegt',
  clubTeamsColSubQuota: 'Unterkontingent',
  clubTeamsInheritedPool: 'Vereins-Pool (kein Limit)',
  clubTeamsEditQuota: 'Limit ändern',
  clubTeamsModePool: 'Vereins-Pool',
  clubTeamsModeDisabled: 'Gesperrt (0 MB)',
  clubTeamsModeLimited: 'Eigenes Limit',
  clubTeamsQuotaSaved: 'Team-Unterkontingent gespeichert.',
  clubTeamsStatusActive: 'Aktiv',
  clubTeamsStatusArchived: 'Archiviert',
};

const EN: StorageWoerterbuch = {
  overviewTitle: 'Storage Overview & Drivers',
  overviewSubtitle:
    'Backend-agnostic orchestration across all registered storage drivers, nodes, cleanup tasks, and system jobs.',
  quotasTitle: 'Storage Quotas',
  quotasSubtitle:
    'Central quotas for clubs and personal user storage pools, exact usage reconciliation, and verified migrations.',
  tabClubs: 'Clubs',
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
  kpiDefaultQuota: 'Club Default',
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
  jobsSectionDesc: 'Audit log of recent usage reconciliations, migrations, and cleanup runs.',
  jobsEmpty: 'No storage jobs recorded yet.',
  colJobType: 'Type',
  colScope: 'Scope / Target',
  colRoute: 'Node / Route',
  colResult: 'Status',
  colProcessed: 'Objects / Volume',
  colTime: 'Timestamp',
  scopeClubLabel: 'Club',
  scopeUserLabel: 'User',
  scopeTeamLabel: 'Team',
  nodeScopeSystem: 'System',
  nodeScopeByoPrefix: 'BYO',
  jobReconcile: 'Reconcile',
  jobMigrate: 'Migration',
  jobCleanup: 'Cleanup',
  jobSucceeded: 'Succeeded',
  jobFailed: 'Failed',
  defaultPolicyTitle: 'Global Club Default Quota',
  defaultPolicySubtitle:
    'Synced directly with SidelineOS-Core and automatically applied to newly created clubs.',
  userDefaultPolicyTitle: 'Global User Default Quota',
  userDefaultPolicySubtitle:
    'Default quota for new user accounts. Ships at 0 MB (uploads disabled until explicitly enabled).',
  defaultLimitLabel: 'Default Limit',
  softLimitLabel: 'Soft Limit (%)',
  savePolicy: 'Save Default',
  policySaved: 'Club default quota saved and synced with Core.',
  userPolicySaved: 'User default quota saved and synced with Core.',
  unconfiguredBannerTitle: 'Clubs without an absolute storage limit detected',
  unconfiguredBannerBody:
    'clubs currently have no configured quota value (NULL) and are not marked as explicitly unlimited.',
  applyDefaultBulk: 'Apply Default Quota',
  confirmBulkApply: 'Apply the global default quota to all unconfigured clubs now?',
  applying: 'Applying…',
  setDefaultRow: 'Set Default',
  filterAll: 'All',
  filterDisabled: 'Disabled (0 MB)',
  filterWarning: 'Warning',
  filterHardLimit: 'Limit Reached',
  filterNoLimit: 'No Limit',
  filterUnlimited: 'Unlimited',
  searchClubsPlaceholder: 'Search club, slug, or node…',
  searchUsersPlaceholder: 'Search name, username, UUID, or node…',
  colClubName: 'Club',
  colUserName: 'User',
  colNode: 'Assigned Node',
  colUsage: 'Used',
  colQuota: 'Limit & Utilization',
  colState: 'State',
  stateNormal: 'Nominal',
  stateDisabled: 'Disabled (0 MB)',
  stateWarning: 'Warning',
  stateHardLimit: 'Limit Reached',
  stateUnconfigured: 'No Limit (Default Pending)',
  stateUnlimited: 'Unlimited',
  actionQuota: 'Quota',
  actionReconcile: 'Reconcile',
  actionMigrate: 'Migrate',
  reconciling: 'Reconciling…',
  noClubsMatch: 'No clubs match the selected filter.',
  noUsersMatch: 'No users match the selected filter.',
  usersUnsupportedHint:
    'Personal user storage pools require a SidelineOS-Core version with User Storage Scope enabled.',
  quotaModalTitle: 'Edit Club Storage Quota',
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
    'At 0 MB, uploads to this user’s personal storage pool are blocked. Existing files remain readable and deletable.',
  quotaUnlimitedNotice:
    'This club will be explicitly marked as unlimited (explicitUnlimited = true) and skipped during bulk default quota runs.',
  quotaUserUnlimitedNotice:
    'This user storage pool will be explicitly marked as unlimited (explicitUnlimited = true).',
  quotaUnconfiguredHint:
    'This club had no absolute limit configured (NULL). The field is prefilled with the global default quota.',
  migrationModalTitle: 'Migrate Club to Target Node',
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
    '1. readObjectStream from source driver · 2. writeObjectStream to target driver · 3. statObject size/ETag verification · 4. Atomic switch (assignClubNode) · 5. Deferred cleanup queue',
  migrationPipelineUserSummary:
    '1. readObjectStream (users/<uuid>/) · 2. writeObjectStream to target driver · 3. statObject size/ETag verification · 4. Atomic switch (assignUserNode) · 5. Deferred cleanup queue',
  migrationStart: 'Start Migration',
  migrationRunning: 'Migrating & verifying…',
  migrationDoneTitle: 'Migration Verified Successfully',
  capabilitiesTitle: 'Privileged Capabilities',
  capabilityApproved: 'Approved',
  capabilityPending: 'Pending',
  selfServiceAccountTitle: 'My Storage',
  selfServiceAccountSubtitle:
    'Manage your personal storage pool or connect your own S3-compatible storage bucket (Bring Your Own Storage).',
  selfServiceClubTitle: 'Club Storage',
  selfServiceClubSubtitle:
    'Manage club storage, connect your own S3 storage (BYO), and configure optional team sub-quotas.',
  selfServiceStatusTitle: 'Active Storage Status',
  selfServiceModeSystem: 'System Storage',
  selfServiceModeByo: 'Own Storage (BYO)',
  selfServiceActiveNodeLabel: 'Active Node',
  selfServiceUsedLabel: 'Used',
  selfServiceQuotaLabel: 'System Quota',
  selfServiceByoLimitHint:
    'Uploads go directly to your own storage node. The central system hard limit does not block uploads; usage remains tracked for visibility.',
  selfServiceSystemDisabledHint:
    'System uploads are currently limited to 0 MB. You can still connect and activate your own storage node right away.',
  selfServiceSwitchToSystem: 'Switch to System Storage',
  selfServiceSwitchToSystemMigrate: 'Switch & Migrate to System',
  selfServiceSwitching: 'Switching storage…',
  selfServiceOwnNodesTitle: 'Own Storage Nodes',
  selfServiceOwnNodesDesc:
    'Isolated BYO nodes visible exclusively to this scope. Credentials are encrypted inside the driver.',
  selfServiceNoOwnNodes: 'No custom storage node configured yet.',
  selfServiceActiveBadge: 'Active',
  selfServiceActivateAction: 'Activate',
  selfServiceActivateMigrateAction: 'Activate & Migrate',
  selfServiceDeleteConfirm: 'Permanently remove this node?',
  selfServiceWizardTitle: 'Connect Own Storage Node',
  selfServiceWizardDesc:
    'Test the connection before saving. Secrets are never returned in plaintext after saving.',
  selfServiceNoDriversTitle: 'No Self-Service Storage Driver Available',
  selfServiceNoDriversBody:
    'No registered storage driver currently supports self-service storage nodes. Contact your system administrator if needed.',
  selfServiceDriverLabel: 'Storage Driver',
  selfServiceNodeLabelInput: 'Display Name',
  selfServiceNodeLabelPlaceholder: 'e.g. My Cloudflare R2 Bucket',
  selfServiceTestConnection: 'Test Connection',
  selfServiceTesting: 'Testing connection…',
  selfServiceTestOk: 'Connection succeeded',
  selfServiceTestFailed: 'Connection failed',
  selfServiceActivateAfterSave: 'Activate immediately after saving',
  selfServiceMigrateOnActivate: 'Verify and migrate existing files to the new node',
  selfServiceMigrateHint:
    'Existing files are streamed, verified via statObject, and cleaned up on the source node after a safety delay.',
  selfServiceSaveNode: 'Save Node',
  selfServiceSaveAndActivate: 'Save & Activate',
  selfServiceNodeSaved: 'Storage node saved.',
  selfServiceNodeActivated: 'Active storage node updated.',
  selfServiceNodeMigrated: 'Storage node updated and existing files migrated with verification.',
  selfServiceNodeDeleted: 'Storage node removed.',
  selfServiceShowSecret: 'Show',
  selfServiceHideSecret: 'Hide',
  clubTeamsTitle: 'Team Sub-Quotas',
  clubTeamsDesc:
    'Optional per-team ceilings inside the club storage pool. Without a dedicated limit, teams share the club pool.',
  clubTeamsEmpty: 'There are currently no teams in this club.',
  clubTeamsUnsupportedHint:
    'Team sub-quotas require a SidelineOS-Core version with team quota support.',
  clubTeamsColTeam: 'Team',
  clubTeamsColStatus: 'Status',
  clubTeamsColUsed: 'Used',
  clubTeamsColSubQuota: 'Sub-Quota',
  clubTeamsInheritedPool: 'Club Pool (No Limit)',
  clubTeamsEditQuota: 'Edit Limit',
  clubTeamsModePool: 'Club Pool',
  clubTeamsModeDisabled: 'Disabled (0 MB)',
  clubTeamsModeLimited: 'Custom Limit',
  clubTeamsQuotaSaved: 'Team sub-quota saved.',
  clubTeamsStatusActive: 'Active',
  clubTeamsStatusArchived: 'Archived',
};

export function getWoerterbuch(locale: UnterstuetzteSprache): StorageWoerterbuch {
  return locale === 'en' ? EN : DE;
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
