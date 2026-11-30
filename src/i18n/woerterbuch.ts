import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';

export interface StorageWoerterbuch {
  overviewTitle: string;
  overviewSubtitle: string;
  quotasTitle: string;
  quotasSubtitle: string;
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
  colClub: string;
  colRoute: string;
  colResult: string;
  colProcessed: string;
  colTime: string;
  jobReconcile: string;
  jobMigrate: string;
  jobCleanup: string;
  jobSucceeded: string;
  jobFailed: string;
  defaultPolicyTitle: string;
  defaultPolicySubtitle: string;
  defaultLimitLabel: string;
  softLimitLabel: string;
  savePolicy: string;
  policySaved: string;
  unconfiguredBannerTitle: string;
  unconfiguredBannerBody: string;
  applyDefaultBulk: string;
  confirmBulkApply: string;
  applying: string;
  setDefaultRow: string;
  filterAll: string;
  filterWarning: string;
  filterHardLimit: string;
  filterNoLimit: string;
  searchClubsPlaceholder: string;
  colClubName: string;
  colNode: string;
  colUsage: string;
  colQuota: string;
  colState: string;
  stateNormal: string;
  stateWarning: string;
  stateHardLimit: string;
  stateUnconfigured: string;
  stateUnlimited: string;
  actionQuota: string;
  actionReconcile: string;
  actionMigrate: string;
  reconciling: string;
  noClubsMatch: string;
  quotaModalTitle: string;
  quotaModeLimited: string;
  quotaModeUnlimited: string;
  quotaValueLabel: string;
  quotaPresetsLabel: string;
  quotaPreviewTitle: string;
  quotaPreviewHard: string;
  quotaPreviewSoft: string;
  quotaPreviewUsage: string;
  quotaUnlimitedNotice: string;
  quotaUnconfiguredHint: string;
  migrationModalTitle: string;
  migrationSourceLabel: string;
  migrationTargetLabel: string;
  migrationNoTargetNodes: string;
  migrationCrossDriverNotice: string;
  migrationCleanupDelayLabel: string;
  migrationCleanupDelayHint: string;
  migrationPipelineTitle: string;
  migrationPipelineSummary: string;
  migrationStart: string;
  migrationRunning: string;
  migrationDoneTitle: string;
  capabilitiesTitle: string;
  capabilityApproved: string;
  capabilityPending: string;
}

const DE: StorageWoerterbuch = {
  overviewTitle: 'Speicher-Übersicht & Driver',
  overviewSubtitle:
    'Backend-agnostische Orchestrierung aller registrierten Storage-Driver, Nodes, Cleanup-Aufträge und System-Jobs.',
  quotasTitle: 'Speicher-Quotas',
  quotasSubtitle:
    'Globale Standard-Begrenzung für neue Vereine, individuelle Club-Limits, exakter Verbrauchsabgleich und verifizierte Migrationen.',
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
  kpiDefaultQuota: 'Standard-Quota',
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
  colClub: 'Verein',
  colRoute: 'Node / Route',
  colResult: 'Status',
  colProcessed: 'Objekte / Volumen',
  colTime: 'Zeitpunkt',
  jobReconcile: 'Abgleich',
  jobMigrate: 'Migration',
  jobCleanup: 'Cleanup',
  jobSucceeded: 'Erfolgreich',
  jobFailed: 'Fehlgeschlagen',
  defaultPolicyTitle: 'Globale Standard-Quota',
  defaultPolicySubtitle:
    'Wird direkt mit SidelineOS-Core synchronisiert und automatisch auf alle neu angelegten Vereine angewendet.',
  defaultLimitLabel: 'Standard-Limit',
  softLimitLabel: 'Soft-Limit (%)',
  savePolicy: 'Standard speichern',
  policySaved: 'Standard-Quota gespeichert und mit Core synchronisiert.',
  unconfiguredBannerTitle: 'Vereine ohne absolutes Speicherlimit erkannt',
  unconfiguredBannerBody:
    'Vereine besitzen aktuell noch keinen konfigurierten Quota-Wert (NULL) und sind nicht als bewusst unbegrenzt markiert.',
  applyDefaultBulk: 'Standard-Quota anwenden',
  confirmBulkApply: 'Standard-Quota jetzt auf alle unkonfigurierten Vereine anwenden?',
  applying: 'Wird angewendet…',
  setDefaultRow: 'Standard setzen',
  filterAll: 'Alle',
  filterWarning: 'Warnung',
  filterHardLimit: 'Limit erreicht',
  filterNoLimit: 'Kein Limit',
  searchClubsPlaceholder: 'Verein, Slug oder Node suchen…',
  colClubName: 'Verein',
  colNode: 'Zugewiesener Node',
  colUsage: 'Belegt',
  colQuota: 'Limit & Auslastung',
  colState: 'Zustand',
  stateNormal: 'Normal',
  stateWarning: 'Warnung',
  stateHardLimit: 'Limit erreicht',
  stateUnconfigured: 'Kein Limit (Standard ausstehend)',
  stateUnlimited: 'Unbegrenzt',
  actionQuota: 'Quota',
  actionReconcile: 'Abgleichen',
  actionMigrate: 'Migrieren',
  reconciling: 'Gleiche ab…',
  noClubsMatch: 'Keine Vereine für den gewählten Filter gefunden.',
  quotaModalTitle: 'Speicher-Quota bearbeiten',
  quotaModeLimited: 'Begrenzt (MB / GB)',
  quotaModeUnlimited: 'Bewusst unbegrenzt',
  quotaValueLabel: 'Speicherlimit',
  quotaPresetsLabel: 'Schnellwahl',
  quotaPreviewTitle: 'Live-Vorschau',
  quotaPreviewHard: 'Hard-Limit (100 %)',
  quotaPreviewSoft: 'Soft-Limit-Warnung',
  quotaPreviewUsage: 'Aktuelle Auslastung',
  quotaUnlimitedNotice:
    'Dieser Verein wird explizit als unbegrenzt markiert (explicitUnlimited = true) und bei Bulk-Standard-Quota-Läufen übersprungen.',
  quotaUnconfiguredHint:
    'Für diesen Verein war bisher kein absolutes Limit gesetzt (NULL). Das Feld ist mit der globalen Standard-Quota vorausgefüllt.',
  migrationModalTitle: 'Verein auf Ziel-Node migrieren',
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
  migrationStart: 'Migration starten',
  migrationRunning: 'Migriere & verifiziere…',
  migrationDoneTitle: 'Migration erfolgreich verifiziert',
  capabilitiesTitle: 'Privilegierte Capabilities',
  capabilityApproved: 'Freigegeben',
  capabilityPending: 'Ausstehend',
};

const EN: StorageWoerterbuch = {
  overviewTitle: 'Storage Overview & Drivers',
  overviewSubtitle:
    'Backend-agnostic orchestration across all registered storage drivers, nodes, cleanup tasks, and system jobs.',
  quotasTitle: 'Storage Quotas',
  quotasSubtitle:
    'Global default quota for new clubs, individual club limits, exact usage reconciliation, and verified migrations.',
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
  kpiDefaultQuota: 'Default Quota',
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
  colClub: 'Club',
  colRoute: 'Node / Route',
  colResult: 'Status',
  colProcessed: 'Objects / Volume',
  colTime: 'Timestamp',
  jobReconcile: 'Reconcile',
  jobMigrate: 'Migration',
  jobCleanup: 'Cleanup',
  jobSucceeded: 'Succeeded',
  jobFailed: 'Failed',
  defaultPolicyTitle: 'Global Default Quota',
  defaultPolicySubtitle:
    'Synced directly with SidelineOS-Core and automatically applied to newly created clubs.',
  defaultLimitLabel: 'Default Limit',
  softLimitLabel: 'Soft Limit (%)',
  savePolicy: 'Save Default',
  policySaved: 'Default quota saved and synced with Core.',
  unconfiguredBannerTitle: 'Clubs without an absolute storage limit detected',
  unconfiguredBannerBody:
    'clubs currently have no configured quota value (NULL) and are not marked as explicitly unlimited.',
  applyDefaultBulk: 'Apply Default Quota',
  confirmBulkApply: 'Apply the global default quota to all unconfigured clubs now?',
  applying: 'Applying…',
  setDefaultRow: 'Set Default',
  filterAll: 'All',
  filterWarning: 'Warning',
  filterHardLimit: 'Limit Reached',
  filterNoLimit: 'No Limit',
  searchClubsPlaceholder: 'Search club, slug, or node…',
  colClubName: 'Club',
  colNode: 'Assigned Node',
  colUsage: 'Used',
  colQuota: 'Limit & Utilization',
  colState: 'State',
  stateNormal: 'Nominal',
  stateWarning: 'Warning',
  stateHardLimit: 'Limit Reached',
  stateUnconfigured: 'No Limit (Default Pending)',
  stateUnlimited: 'Unlimited',
  actionQuota: 'Quota',
  actionReconcile: 'Reconcile',
  actionMigrate: 'Migrate',
  reconciling: 'Reconciling…',
  noClubsMatch: 'No clubs match the selected filter.',
  quotaModalTitle: 'Edit Storage Quota',
  quotaModeLimited: 'Limited (MB / GB)',
  quotaModeUnlimited: 'Explicitly Unlimited',
  quotaValueLabel: 'Storage Limit',
  quotaPresetsLabel: 'Quick Presets',
  quotaPreviewTitle: 'Live Preview',
  quotaPreviewHard: 'Hard Limit (100%)',
  quotaPreviewSoft: 'Soft Limit Warning',
  quotaPreviewUsage: 'Current Utilization',
  quotaUnlimitedNotice:
    'This club will be explicitly marked as unlimited (explicitUnlimited = true) and skipped during bulk default quota runs.',
  quotaUnconfiguredHint:
    'This club had no absolute limit configured (NULL). The field is prefilled with the global default quota.',
  migrationModalTitle: 'Migrate Club to Target Node',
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
  migrationStart: 'Start Migration',
  migrationRunning: 'Migrating & verifying…',
  migrationDoneTitle: 'Migration Verified Successfully',
  capabilitiesTitle: 'Privileged Capabilities',
  capabilityApproved: 'Approved',
  capabilityPending: 'Pending',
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
