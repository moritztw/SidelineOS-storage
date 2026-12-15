import type {
  SpaceKontext,
  StorageDriverConfigField,
  UnterstuetzteSprache,
} from '@sidelineos/plugin-sdk';
import {
  AlertTriangle,
  Archive,
  ArrowRightLeft,
  Check,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  Layers,
  Lock,
  Play,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatBytes,
  formatDateTime,
  formatPoolKind,
  formatSpaceKind,
  getWoerterbuch,
} from '../i18n/woerterbuch';
import { StorageApiError, type StorageApiClient } from '../services/apiClient';
import { BYTES_PER_GIB, BYTES_PER_MIB } from '../services/validation';
import type {
  ChildSpaceStorageOverviewDTO,
  ObjectLocationDTO,
  ScopePoolSummaryDTO,
  SelfServiceDriverDTO,
  SelfServiceOverviewDTO,
  SelfServiceTestResultDTO,
} from '../types/storage';
import { ScopeLocationsExplorer } from './ScopeLocationsExplorer';

export interface SelfServiceStoragePanelProps {
  scopeMode: 'account' | 'space';
  space: SpaceKontext | null;
  api: StorageApiClient;
  locale: UnterstuetzteSprache;
  onContextRefresh?: () => Promise<void>;
}

type ChildQuotaMode = 'pool' | 'disabled' | 'limited';
type QuotaUnit = 'MB' | 'GB';

function buildInitialConfig(fields: readonly StorageDriverConfigField[]): Record<string, unknown> {
  const initial: Record<string, unknown> = {};
  for (const field of fields) {
    initial[field.key] = field.type === 'boolean' ? false : '';
  }
  return initial;
}

function formatQuotaAmount(bytes: number, unit: QuotaUnit): string {
  const divisor = unit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
  const val = bytes / divisor;
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
}

export function SelfServiceStoragePanel({
  scopeMode,
  space,
  api,
  locale,
  onContextRefresh,
}: SelfServiceStoragePanelProps) {
  const t = getWoerterbuch(locale);

  const [overview, setOverview] = useState<SelfServiceOverviewDTO | null>(null);
  const [locations, setLocations] = useState<ObjectLocationDTO[]>([]);
  const [childSpaces, setChildSpaces] = useState<ChildSpaceStorageOverviewDTO[]>([]);
  const [childSpacesSupported, setChildSpacesSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Node-Aktionen (Aktivieren / Wechsel / Löschen)
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [confirmDeleteNodeId, setConfirmDeleteNodeId] = useState<string | null>(null);

  // Wizard-State (dynamisch aus driver.configSchema)
  const [selectedDriverId, setSelectedDriverId] = useState<string>('');
  const [nodeLabel, setNodeLabel] = useState<string>('');
  const [configValues, setConfigValues] = useState<Record<string, unknown>>({});
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<SelfServiceTestResultDTO | null>(null);
  const [activateAfterSave, setActivateAfterSave] = useState(false);
  const [migrateOnActivate, setMigrateOnActivate] = useState(false);
  const [savingNode, setSavingNode] = useState(false);

  // Kind-Space-Unterkontingent Inline-Editor (nur im Space-Scope)
  const [editingChildId, setEditingChildId] = useState<string | null>(null);
  const [childQuotaMode, setChildQuotaMode] = useState<ChildQuotaMode>('pool');
  const [childQuotaUnit, setChildQuotaUnit] = useState<QuotaUnit>('GB');
  const [childQuotaExactBytes, setChildQuotaExactBytes] = useState<number>(5 * BYTES_PER_GIB);
  const [childQuotaInput, setChildQuotaInput] = useState<string>('5');
  const [childSoftLimit, setChildSoftLimit] = useState<string>('90');
  const [savingChildQuota, setSavingChildQuota] = useState(false);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [overviewRes, locationsRes] = await Promise.all([
        api.getSelfServiceOverview(),
        api.listSelfServiceLocations({ limit: 500 }).catch(() => null),
      ]);
      setOverview(overviewRes);
      setLocations(locationsRes?.locations ?? []);

      if (scopeMode === 'space') {
        try {
          const childRes = await api.listSelfServiceChildSpaces();
          setChildSpaces(childRes.childSpaces);
          setChildSpacesSupported(childRes.supported);
        } catch (err) {
          if (err instanceof StorageApiError && err.status === 501) {
            setChildSpacesSupported(false);
            setChildSpaces([]);
          } else {
            throw err;
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speicherstatus konnte nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [api, scopeMode]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selfServiceDrivers = useMemo(
    () => overview?.selfServiceDrivers ?? [],
    [overview]
  );

  const selectedDriver: SelfServiceDriverDTO | null = useMemo(() => {
    if (selfServiceDrivers.length === 0) return null;
    return (
      selfServiceDrivers.find((d) => d.driverId === selectedDriverId) ?? selfServiceDrivers[0]
    );
  }, [selfServiceDrivers, selectedDriverId]);

  useEffect(() => {
    if (!selectedDriver) return;
    if (selectedDriverId !== selectedDriver.driverId) {
      setSelectedDriverId(selectedDriver.driverId);
    }
    setConfigValues((prev) => {
      const keys = selectedDriver.configSchema.map((f) => f.key);
      const hasAllKeys = keys.every((k) => k in prev);
      return hasAllKeys ? prev : buildInitialConfig(selectedDriver.configSchema);
    });
  }, [selectedDriver, selectedDriverId]);

  const effectiveSpaceStatus = overview?.spaceStatus ?? space?.status ?? 'ACTIVE';
  const isArchived = scopeMode === 'space' && effectiveSpaceStatus === 'ARCHIVED';
  const isLocked = scopeMode === 'space' && effectiveSpaceStatus === 'LOCKED';
  const isReadOnly = Boolean(overview?.isReadOnly) || isArchived || isLocked;

  const handleDriverSelect = (nextDriverId: string) => {
    setSelectedDriverId(nextDriverId);
    setTestResult(null);
    const drv = selfServiceDrivers.find((d) => d.driverId === nextDriverId);
    if (drv) {
      setConfigValues(buildInitialConfig(drv.configSchema));
      setRevealedSecrets({});
    }
  };

  const handleFieldChange = (key: string, value: unknown) => {
    setConfigValues((prev) => ({ ...prev, [key]: value }));
    setTestResult(null);
  };

  const buildPayloadConfig = (driver: SelfServiceDriverDTO): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const field of driver.configSchema) {
      const raw = configValues[field.key];
      if (field.type === 'boolean') {
        out[field.key] = Boolean(raw);
      } else {
        const str = typeof raw === 'string' ? raw.trim() : '';
        if (str.length > 0 || field.required) {
          out[field.key] = str;
        }
      }
    }
    return out;
  };

  const validateRequiredFields = (driver: SelfServiceDriverDTO): string | null => {
    for (const field of driver.configSchema) {
      if (!field.required) continue;
      const val = configValues[field.key];
      if (field.type === 'boolean') continue;
      if (typeof val !== 'string' || val.trim().length === 0) {
        const fieldLabel = locale === 'en' && field.labelEn ? field.labelEn : field.label;
        return locale === 'en'
          ? `Please fill in required field "${fieldLabel}".`
          : `Bitte fülle das Pflichtfeld „${fieldLabel}“ aus.`;
      }
    }
    return null;
  };

  const handleTestConnection = async () => {
    if (!selectedDriver) return;
    setError(null);
    setTestResult(null);

    const validationError = validateRequiredFields(selectedDriver);
    if (validationError) {
      setError(validationError);
      return;
    }

    setTesting(true);
    try {
      const res = await api.testSelfServiceNodeConfig(
        selectedDriver.driverId,
        buildPayloadConfig(selectedDriver)
      );
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        nachricht: err instanceof Error ? err.message : t.selfServiceTestFailed,
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveNode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedDriver || isReadOnly) return;

    setError(null);
    setFeedback(null);

    const trimmedLabel = nodeLabel.trim();
    if (!trimmedLabel) {
      setError(
        locale === 'en'
          ? 'Please enter a display name for the storage node.'
          : 'Bitte gib einen Anzeigenamen für den Speicher-Node ein.'
      );
      return;
    }

    const validationError = validateRequiredFields(selectedDriver);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSavingNode(true);
    try {
      const created = await api.createSelfServiceNode({
        driverId: selectedDriver.driverId,
        label: trimmedLabel,
        config: buildPayloadConfig(selectedDriver),
      });

      let successMessage = t.selfServiceNodeSaved;

      if (activateAfterSave) {
        const shouldMigrate = migrateOnActivate && (overview?.storage.usedBytes ?? 0) > 0;
        const activation = await api.activateSelfServiceNode({
          targetNodeId: created.node.qualifiedNodeId,
          migrateExisting: shouldMigrate,
        });
        successMessage = activation.migrated
          ? t.selfServiceNodeMigrated
          : t.selfServiceNodeActivated;
      }

      setNodeLabel('');
      setConfigValues(buildInitialConfig(selectedDriver.configSchema));
      setRevealedSecrets({});
      setTestResult(null);
      setMigrateOnActivate(false);
      setFeedback(successMessage);

      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speicher-Node konnte nicht gespeichert werden.');
    } finally {
      setSavingNode(false);
    }
  };

  const handleActivateNode = async (targetNodeId: string, migrateExisting: boolean) => {
    if (isReadOnly) return;
    setBusyActionKey(`${targetNodeId}:${migrateExisting ? 'migrate' : 'switch'}`);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.activateSelfServiceNode({
        targetNodeId,
        migrateExisting,
      });
      setFeedback(res.migrated ? t.selfServiceNodeMigrated : t.selfServiceNodeActivated);
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speicher-Node konnte nicht umgestellt werden.');
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleDeleteNode = async (driverId: string, nodeId: string, qualifiedNodeId: string) => {
    if (isReadOnly) return;
    setBusyActionKey(`delete:${qualifiedNodeId}`);
    setConfirmDeleteNodeId(null);
    setError(null);
    setFeedback(null);
    try {
      await api.deleteSelfServiceNode(driverId, nodeId);
      setFeedback(t.selfServiceNodeDeleted);
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speicher-Node konnte nicht entfernt werden.');
    } finally {
      setBusyActionKey(null);
    }
  };

  // ---- Kind-Space Unterkontingent-Editor ----
  const startEditingChildSpace = (child: ChildSpaceStorageOverviewDTO) => {
    setEditingChildId(child.spaceId);
    setChildSoftLimit(String(child.softLimitPercent || 90));
    if (child.quotaBytes === null) {
      setChildQuotaMode('pool');
      setChildQuotaUnit('GB');
      setChildQuotaExactBytes(5 * BYTES_PER_GIB);
      setChildQuotaInput('5');
    } else if (child.quotaBytes === 0) {
      setChildQuotaMode('disabled');
      setChildQuotaUnit('MB');
      setChildQuotaExactBytes(500 * BYTES_PER_MIB);
      setChildQuotaInput('500');
    } else {
      const nextUnit: QuotaUnit = child.quotaBytes >= BYTES_PER_GIB ? 'GB' : 'MB';
      setChildQuotaMode('limited');
      setChildQuotaUnit(nextUnit);
      setChildQuotaExactBytes(child.quotaBytes);
      setChildQuotaInput(formatQuotaAmount(child.quotaBytes, nextUnit));
    }
  };

  const handleChildUnitChange = (nextUnit: QuotaUnit) => {
    if (nextUnit === childQuotaUnit) return;
    setChildQuotaUnit(nextUnit);
    setChildQuotaInput(formatQuotaAmount(childQuotaExactBytes, nextUnit));
  };

  const handleChildAmountChange = (raw: string) => {
    setChildQuotaInput(raw);
    const parsed = Number(raw.replace(',', '.').trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      const mult = childQuotaUnit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
      setChildQuotaExactBytes(Math.round(parsed * mult));
    }
  };

  const handleSaveChildQuota = async (childSpaceId: string) => {
    if (isReadOnly) return;
    setError(null);
    setFeedback(null);

    const parsedSoft = Number(childSoftLimit);
    if (!Number.isInteger(parsedSoft) || parsedSoft < 50 || parsedSoft > 99) {
      setError(
        locale === 'en'
          ? 'Soft limit must be an integer between 50 and 99%.'
          : 'Soft-Limit muss eine ganze Zahl zwischen 50 und 99 % sein.'
      );
      return;
    }

    if (childQuotaMode === 'limited' && childQuotaExactBytes < BYTES_PER_MIB) {
      setError(
        locale === 'en'
          ? 'Sub-quota must be at least 1 MB.'
          : 'Das Unterkontingent muss mindestens 1 MB betragen.'
      );
      return;
    }

    setSavingChildQuota(true);
    try {
      await api.setSelfServiceChildSpaceQuota(childSpaceId, {
        quotaBytes:
          childQuotaMode === 'pool'
            ? null
            : childQuotaMode === 'disabled'
              ? 0
              : childQuotaExactBytes,
        softLimitPercent: parsedSoft,
      });
      setEditingChildId(null);
      setFeedback(t.childSpacesQuotaSaved);
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unterkontingent konnte nicht gespeichert werden.');
    } finally {
      setSavingChildQuota(false);
    }
  };

  const storage = overview?.storage ?? null;
  const pools: ScopePoolSummaryDTO[] = overview?.pools ?? [];
  const hasUsedData = (storage?.usedBytes ?? 0) > 0 || locations.length > 0;
  const isInheritedSpace =
    scopeMode === 'space' && storage?.storageMode === 'inherit_parent';

  const hasFiniteSystemQuota =
    storage !== null &&
    typeof storage.quotaBytes === 'number' &&
    Number.isFinite(storage.quotaBytes) &&
    storage.quotaBytes > 0;
  const systemPct =
    hasFiniteSystemQuota && storage
      ? typeof storage.auslastungProzent === 'number' && Number.isFinite(storage.auslastungProzent)
        ? Math.max(0, storage.auslastungProzent)
        : (storage.usedBytes / storage.quotaBytes!) * 100
      : null;
  const systemBarWidth =
    systemPct !== null && Number.isFinite(systemPct) ? Math.min(100, Math.max(0, systemPct)) : 0;
  const systemBarTone = storage?.hardLimitErreicht
    ? 'bg-sl-danger'
    : storage?.softLimitErreicht
      ? 'bg-sl-accent'
      : 'bg-sl-success';

  const title =
    scopeMode === 'space'
      ? space?.name
        ? `${t.selfServiceSpaceTitle} · ${space.name}`
        : t.selfServiceSpaceTitle
      : t.selfServiceAccountTitle;
  const subtitle =
    scopeMode === 'space' ? t.selfServiceSpaceSubtitle : t.selfServiceAccountSubtitle;
  const scopeLabel =
    scopeMode === 'space'
      ? space?.name ?? overview?.ownerScope ?? 'Space'
      : overview?.ownerScope ?? 'Account';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-sl-heading">{title}</h1>
          <p className="mt-1.5 text-sm text-sl-muted">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void loadAll();
          }}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-sl-md border border-sl-border-strong bg-sl-elevated px-4 py-2 text-xs font-medium text-sl-heading whitespace-nowrap shrink-0 transition-colors hover:border-sl-accent disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t.refresh}</span>
        </button>
      </div>

      {/* Space Lifecycle Banners (ARCHIVED / LOCKED) */}
      {isArchived && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-sl-lg border border-sl-border-strong bg-sl-elevated px-5 py-4"
        >
          <Archive className="mt-0.5 h-5 w-5 shrink-0 text-sl-warning-text" />
          <div className="space-y-1">
            <div className="text-sm font-semibold text-sl-heading">{t.spaceArchivedBannerTitle}</div>
            <p className="text-xs leading-relaxed text-sl-muted">{t.spaceArchivedBannerBody}</p>
          </div>
        </div>
      )}

      {isLocked && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-sl-lg border border-sl-warning-text/60 bg-sl-elevated px-5 py-4"
        >
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-sl-warning-text" />
          <div className="space-y-1">
            <div className="text-sm font-semibold text-sl-heading">{t.spaceLockedBannerTitle}</div>
            <p className="text-xs leading-relaxed text-sl-muted">{t.spaceLockedBannerBody}</p>
            {overview?.lockInfo && (
              <div className="font-mono text-[11px] text-sl-subtle">
                {overview.lockInfo.ownerNode && (
                  <span>Node: {overview.lockInfo.ownerNode}</span>
                )}
                {overview.lockInfo.expiresAt && (
                  <span>
                    {overview.lockInfo.ownerNode ? ' · ' : ''}
                    {locale === 'en' ? 'Expires' : 'Läuft ab'}:{' '}
                    {formatDateTime(overview.lockInfo.expiresAt, locale)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Feedback / Error */}
      {error && (
        <div
          role="alert"
          className="rounded-sl-lg border border-sl-danger bg-sl-surface px-4 py-3 text-sm text-sl-danger-text"
        >
          {error}
        </div>
      )}
      {feedback && (
        <div
          role="status"
          className="rounded-sl-lg border border-sl-border-strong bg-sl-surface px-4 py-3 text-sm text-sl-success-text"
        >
          {feedback}
        </div>
      )}

      {/* Section 1: Aktiver Speicherstatus */}
      <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
        <div className="border-b border-sl-border px-6 py-4">
          <h2 className="text-base font-semibold text-sl-heading">{t.selfServiceStatusTitle}</h2>
        </div>

        {loading && !storage ? (
          <div className="px-6 py-8 text-sm text-sl-muted">{t.loading}</div>
        ) : storage ? (
          <div>
            <div className="grid grid-cols-1 divide-y divide-sl-border sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              <div className="px-6 py-4">
                <div className="text-xs text-sl-muted">Modus</div>
                <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-sl-heading">
                  <HardDrive className="h-4 w-4 shrink-0 text-sl-accent" />
                  <span>
                    {storage.istByoNode
                      ? t.selfServiceModeByo
                      : isInheritedSpace
                        ? t.selfServiceModeInherited
                        : t.selfServiceModeSystem}
                  </span>
                </div>
                {isInheritedSpace && storage.inheritedPoolSpaceName && (
                  <div className="mt-0.5 text-xs text-sl-muted truncate">
                    {storage.inheritedPoolSpaceName}
                  </div>
                )}
              </div>

              <div className="px-6 py-4">
                <div className="text-xs text-sl-muted">{t.selfServiceActiveNodeLabel}</div>
                <div className="mt-1.5 truncate text-sm font-semibold text-sl-heading">
                  {storage.activeNodeLabel ?? storage.nodeId}
                </div>
                <div className="mt-0.5 truncate font-mono text-xs text-sl-muted">
                  {storage.nodeId}
                </div>
              </div>

              <div className="px-6 py-4">
                <div className="text-xs text-sl-muted">{t.selfServiceUsedLabel}</div>
                <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-sl-heading">
                  {formatBytes(storage.usedBytes, locale)}
                </div>
              </div>

              <div className="px-6 py-4">
                <div className="text-xs text-sl-muted">{t.selfServiceQuotaLabel}</div>
                <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-sl-heading">
                  {storage.quotaBytes === null
                    ? t.stateUnlimited
                    : storage.quotaBytes === 0
                      ? t.stateDisabled
                      : formatBytes(storage.quotaBytes, locale)}
                </div>
                {!storage.istByoNode && hasFiniteSystemQuota && (
                  <div className="mt-2 space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-sl-canvas">
                      <div
                        className={`h-full rounded-full transition-all ${systemBarTone}`}
                        style={{ width: `${systemBarWidth}%` }}
                      />
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-sl-muted">
                      {systemPct !== null ? `${systemPct.toFixed(1)} %` : '—'} · Soft{' '}
                      {storage.softLimitPercent}%
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-sl-border px-6 py-4">
              {storage.istByoNode ? (
                <>
                  <p className="max-w-2xl text-xs leading-relaxed text-sl-muted">
                    {t.selfServiceByoLimitHint}
                    {!overview?.canSwitchBackToSystem && overview?.switchBackBlockedReason && (
                      <span className="mt-1 block text-sl-warning-text">
                        {overview.switchBackBlockedReason}
                      </span>
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleActivateNode('default', false)}
                      disabled={
                        isReadOnly || busyActionKey !== null || !overview?.canSwitchBackToSystem
                      }
                      className="rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3.5 py-2 text-xs font-medium text-sl-heading whitespace-nowrap transition-colors hover:border-sl-accent disabled:opacity-45"
                    >
                      {busyActionKey === 'default:switch'
                        ? t.selfServiceSwitching
                        : t.selfServiceSwitchToSystem}
                    </button>
                    {hasUsedData && (
                      <button
                        type="button"
                        onClick={() => void handleActivateNode('default', true)}
                        disabled={
                          isReadOnly || busyActionKey !== null || !overview?.canSwitchBackToSystem
                        }
                        className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border-strong bg-sl-elevated px-3.5 py-2 text-xs font-medium text-sl-heading whitespace-nowrap transition-colors hover:border-sl-accent disabled:opacity-45"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                        <span>
                          {busyActionKey === 'default:migrate'
                            ? t.selfServiceSwitching
                            : t.selfServiceSwitchToSystemMigrate}
                        </span>
                      </button>
                    )}
                  </div>
                </>
              ) : storage.quotaBytes === 0 ? (
                <div className="flex items-start gap-2.5 text-xs text-sl-warning-text">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t.selfServiceSystemDisabledHint}</span>
                </div>
              ) : isInheritedSpace ? (
                <p className="text-xs leading-relaxed text-sl-muted">
                  {t.selfServiceInheritedHint}
                </p>
              ) : (
                <p className="text-xs text-sl-muted">
                  {locale === 'en'
                    ? 'Default uploads are stored on the central system storage node. Additional BYO pools can be used in parallel.'
                    : 'Standard-Uploads werden im zentralen System-Speicher abgelegt. Zusätzliche BYO-Pools können parallel genutzt werden.'}
                </p>
              )}
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 2: Multi-Pool Übersicht (Geerbt + System + Alle BYO-Nodes) */}
      <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
        <div className="border-b border-sl-border px-6 py-4">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-sl-accent" />
            <h2 className="text-base font-semibold text-sl-heading">{t.poolsInventoryTitle}</h2>
          </div>
          <p className="mt-1 text-xs text-sl-muted">{t.poolsInventoryDesc}</p>
        </div>

        {pools.length === 0 ? (
          <div className="px-6 py-6 text-sm text-sl-muted">{t.poolsNoEntries}</div>
        ) : (
          <div className="divide-y divide-sl-border">
            {pools.map((pool) => {
              const isByo = pool.poolKind === 'byo';
              const isActive = pool.isDefaultUploadTarget;
              const isBusy = busyActionKey !== null;
              const kindTone =
                pool.poolKind === 'byo'
                  ? 'text-sl-accent'
                  : pool.poolKind === 'inherited'
                    ? 'text-sl-muted'
                    : 'text-sl-primary';

              return (
                <div
                  key={pool.poolId}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Server className="h-4 w-4 shrink-0 text-sl-muted" />
                      <span className="text-sm font-semibold text-sl-heading">{pool.label}</span>
                      <span className="text-xs text-sl-subtle" aria-hidden="true">
                        ·
                      </span>
                      <span className={`text-xs font-medium ${kindTone}`}>
                        {formatPoolKind(pool.poolKind, locale)}
                      </span>
                      {pool.inheritedFromSpaceName && (
                        <span className="text-xs text-sl-muted">
                          ({pool.inheritedFromSpaceName})
                        </span>
                      )}
                      {isActive && (
                        <span className="text-xs font-medium text-sl-success-text">
                          · {t.poolDefaultUploadTarget}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-sl-muted">
                      <span className="font-mono text-sl-primary">{pool.qualifiedNodeId}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-sl-heading">
                        {pool.objectsCount} {t.poolObjectsUnit} ·{' '}
                        {formatBytes(pool.trackedBytes, locale)}
                      </span>
                      {[pool.bucket, pool.region, pool.endpoint].filter(Boolean).length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="max-w-md truncate">
                            {[pool.bucket, pool.region, pool.endpoint].filter(Boolean).join(' · ')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Aktionen pro Pool */}
                  <div className="flex flex-wrap items-center gap-2">
                    {!isActive && (isByo || overview?.canSwitchBackToSystem) && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void handleActivateNode(
                              isByo ? pool.qualifiedNodeId : 'default',
                              false
                            )
                          }
                          disabled={isReadOnly || isBusy}
                          className="inline-flex items-center gap-1.5 rounded-sl-md bg-sl-accent px-3 py-1.5 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-45"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>
                            {busyActionKey ===
                            `${isByo ? pool.qualifiedNodeId : 'default'}:switch`
                              ? t.selfServiceSwitching
                              : t.selfServiceActivateAction}
                          </span>
                        </button>

                        {hasUsedData && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleActivateNode(
                                isByo ? pool.qualifiedNodeId : 'default',
                                true
                              )
                            }
                            disabled={isReadOnly || isBusy}
                            className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border-strong bg-sl-elevated px-3 py-1.5 text-xs font-medium text-sl-heading whitespace-nowrap transition-colors hover:border-sl-accent disabled:opacity-45"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            <span>
                              {busyActionKey ===
                              `${isByo ? pool.qualifiedNodeId : 'default'}:migrate`
                                ? t.selfServiceSwitching
                                : t.selfServiceActivateMigrateAction}
                            </span>
                          </button>
                        )}
                      </>
                    )}

                    {isByo && (
                      <>
                        {confirmDeleteNodeId === pool.qualifiedNodeId ? (
                          <div className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-2.5 py-1 text-xs">
                            <span className="text-sl-warning-text">
                              {t.selfServiceDeleteConfirm}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void handleDeleteNode(
                                  pool.driverId,
                                  pool.nodeId,
                                  pool.qualifiedNodeId
                                )
                              }
                              disabled={isReadOnly || isBusy}
                              className="rounded-sl-sm bg-sl-danger px-2.5 py-1 font-medium text-white whitespace-nowrap"
                            >
                              {t.confirm}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteNodeId(null)}
                              className="rounded-sl-sm border border-sl-border px-2 py-1 text-sl-muted hover:text-sl-heading whitespace-nowrap"
                            >
                              {t.cancel}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteNodeId(pool.qualifiedNodeId)}
                            disabled={isReadOnly || isBusy || isActive || pool.objectsCount > 0}
                            title={
                              isActive
                                ? locale === 'en'
                                  ? 'Switch to another storage node before deleting.'
                                  : 'Wechsle zuerst auf einen anderen Speicher-Node.'
                                : pool.objectsCount > 0
                                  ? locale === 'en'
                                    ? 'Move existing objects to another pool before deleting.'
                                    : 'Verschiebe zuerst alle Objekte auf einen anderen Pool.'
                                  : undefined
                            }
                            className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs text-sl-muted whitespace-nowrap transition-colors hover:border-sl-danger hover:text-sl-danger-text disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{t.deleteAction}</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Objekt-Standorte & feingranulare Migration */}
      <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
        <div className="border-b border-sl-border px-6 py-4">
          <h2 className="text-base font-semibold text-sl-heading">{t.locationsTitle}</h2>
          <p className="mt-1 text-xs text-sl-muted">{t.locationsDesc}</p>
        </div>

        <ScopeLocationsExplorer
          scopeLabel={scopeLabel}
          locations={locations}
          pools={pools}
          loading={loading}
          readOnly={isReadOnly}
          locale={locale}
          onMigrateObjects={(params) =>
            api.migrateSelfServiceObjects({
              objectKeys: params.objectKeys,
              targetNodeId: params.targetNodeId,
              cleanupDelayMinutes: params.cleanupDelayMinutes,
            })
          }
          onAfterMigrate={async () => {
            await loadAll();
            if (onContextRefresh) await onContextRefresh();
          }}
        />
      </section>

      {/* Section 4: Einrichtungs-Wizard für zusätzliche BYO-Nodes */}
      <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
        <div className="border-b border-sl-border px-6 py-4">
          <h2 className="text-base font-semibold text-sl-heading">{t.selfServiceWizardTitle}</h2>
          <p className="mt-1 text-xs text-sl-muted">{t.selfServiceWizardDesc}</p>
        </div>

        {selfServiceDrivers.length === 0 || !selectedDriver ? (
          <div className="px-6 py-6">
            <div className="flex items-start gap-3">
              <Database className="mt-0.5 h-5 w-5 shrink-0 text-sl-muted" />
              <div className="max-w-xl space-y-1">
                <h3 className="text-sm font-semibold text-sl-heading">
                  {t.selfServiceNoDriversTitle}
                </h3>
                <p className="text-xs leading-relaxed text-sl-muted">
                  {t.selfServiceNoDriversBody}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveNode} className="space-y-5 px-6 py-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="byo-driver-select"
                  className="mb-1.5 block text-xs font-medium text-sl-muted"
                >
                  {t.selfServiceDriverLabel}
                </label>
                {selfServiceDrivers.length > 1 ? (
                  <select
                    id="byo-driver-select"
                    disabled={isReadOnly}
                    value={selectedDriver.driverId}
                    onChange={(e) => handleDriverSelect(e.target.value)}
                    className="w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 text-sm text-sl-heading focus:border-sl-accent focus:outline-none disabled:opacity-50"
                  >
                    {selfServiceDrivers.map((drv) => (
                      <option key={drv.driverId} value={drv.driverId}>
                        {drv.label} ({drv.driverId})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="rounded-sl-md border border-sl-border bg-sl-canvas px-3 py-2 text-sm text-sl-heading">
                    {selectedDriver.label}{' '}
                    <span className="font-mono text-xs text-sl-muted">
                      ({selectedDriver.driverId})
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="byo-node-label"
                  className="mb-1.5 block text-xs font-medium text-sl-muted"
                >
                  {t.selfServiceNodeLabelInput} <span className="text-sl-danger-text">*</span>
                </label>
                <input
                  id="byo-node-label"
                  type="text"
                  required
                  disabled={isReadOnly}
                  maxLength={80}
                  value={nodeLabel}
                  onChange={(e) => setNodeLabel(e.target.value)}
                  placeholder={t.selfServiceNodeLabelPlaceholder}
                  className="w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 text-sm text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none disabled:opacity-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {selectedDriver.configSchema.map((field) => {
                const inputId = `byo-field-${selectedDriver.driverId}-${field.key}`;
                const value = configValues[field.key];
                const fieldLabel = locale === 'en' && field.labelEn ? field.labelEn : field.label;

                if (field.type === 'boolean') {
                  return (
                    <div
                      key={field.key}
                      className="flex items-start gap-2.5 pt-2 md:col-span-2"
                    >
                      <input
                        id={inputId}
                        type="checkbox"
                        disabled={isReadOnly}
                        checked={Boolean(value)}
                        onChange={(e) => handleFieldChange(field.key, e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-sl-border-strong bg-sl-canvas accent-sl-accent"
                      />
                      <label
                        htmlFor={inputId}
                        className="cursor-pointer text-xs font-medium text-sl-heading"
                      >
                        {fieldLabel}
                      </label>
                    </div>
                  );
                }

                if (field.type === 'select' && field.options) {
                  return (
                    <div key={field.key}>
                      <label
                        htmlFor={inputId}
                        className="mb-1.5 block text-xs font-medium text-sl-muted"
                      >
                        {fieldLabel}{' '}
                        {field.required && <span className="text-sl-danger-text">*</span>}
                      </label>
                      <select
                        id={inputId}
                        required={field.required}
                        disabled={isReadOnly}
                        value={typeof value === 'string' ? value : ''}
                        onChange={(e) => handleFieldChange(field.key, e.target.value)}
                        className="w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 text-sm text-sl-heading focus:border-sl-accent focus:outline-none disabled:opacity-50"
                      >
                        {!field.required && <option value="">—</option>}
                        {field.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                }

                const isPassword = field.type === 'password' || field.secret === true;
                const isRevealed = Boolean(revealedSecrets[field.key]);

                return (
                  <div key={field.key}>
                    <label
                      htmlFor={inputId}
                      className="mb-1.5 block text-xs font-medium text-sl-muted"
                    >
                      {fieldLabel}{' '}
                      {field.required && <span className="text-sl-danger-text">*</span>}
                    </label>
                    <div className="relative">
                      <input
                        id={inputId}
                        type={
                          isPassword
                            ? isRevealed
                              ? 'text'
                              : 'password'
                            : field.type === 'url'
                              ? 'url'
                              : 'text'
                        }
                        required={field.required}
                        disabled={isReadOnly}
                        autoComplete="off"
                        value={typeof value === 'string' ? value : ''}
                        onChange={(e) => handleFieldChange(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        className={`w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 font-mono text-xs text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none disabled:opacity-50 ${
                          isPassword ? 'pr-10' : ''
                        }`}
                      />
                      {isPassword && (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedSecrets((prev) => ({
                              ...prev,
                              [field.key]: !prev[field.key],
                            }))
                          }
                          aria-label={
                            isRevealed ? t.selfServiceHideSecret : t.selfServiceShowSecret
                          }
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-sl-muted hover:text-sl-heading"
                        >
                          {isRevealed ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {testResult && (
              <div
                role="status"
                className={`rounded-sl-md border px-4 py-3 text-xs ${
                  testResult.ok
                    ? 'border-sl-border-strong bg-sl-canvas text-sl-success-text'
                    : 'border-sl-danger bg-sl-canvas text-sl-danger-text'
                }`}
              >
                <span className="font-semibold">
                  {testResult.ok ? t.selfServiceTestOk : t.selfServiceTestFailed}
                </span>
                {testResult.latencyMs !== undefined && (
                  <span className="ml-1.5 font-mono tabular-nums text-sl-muted">
                    · {testResult.latencyMs} ms
                  </span>
                )}
                {testResult.nachricht && (
                  <div className="mt-1 text-sl-primary">{testResult.nachricht}</div>
                )}
              </div>
            )}

            <div className="space-y-2.5 border-t border-sl-border pt-4">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  checked={activateAfterSave}
                  onChange={(e) => {
                    setActivateAfterSave(e.target.checked);
                    if (!e.target.checked) setMigrateOnActivate(false);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-sl-border-strong bg-sl-canvas accent-sl-accent"
                />
                <div>
                  <span className="text-xs font-medium text-sl-heading">
                    {t.selfServiceActivateAfterSave}
                  </span>
                  <p className="mt-0.5 text-xs text-sl-muted">{t.selfServiceMigrateHint}</p>
                </div>
              </label>

              {activateAfterSave && hasUsedData && (
                <label className="ml-6 flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={migrateOnActivate}
                    onChange={(e) => setMigrateOnActivate(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-sl-border-strong bg-sl-canvas accent-sl-accent"
                  />
                  <span className="text-xs font-medium text-sl-heading">
                    {t.selfServiceMigrateOnActivate}
                  </span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={isReadOnly || testing || savingNode}
                className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-4 py-2 text-xs font-medium text-sl-heading whitespace-nowrap transition-colors hover:border-sl-accent disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{testing ? t.selfServiceTesting : t.selfServiceTestConnection}</span>
              </button>

              <button
                type="submit"
                disabled={isReadOnly || savingNode || testing}
                className="rounded-sl-md bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
              >
                {savingNode
                  ? t.saving
                  : activateAfterSave
                    ? t.selfServiceSaveAndActivate
                    : t.selfServiceSaveNode}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Section 5: Kind-Space Unterkontingente (nur im Space-Scope) */}
      {scopeMode === 'space' && (
        <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
          <div className="border-b border-sl-border px-6 py-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-sl-accent" />
              <h2 className="text-base font-semibold text-sl-heading">{t.childSpacesTitle}</h2>
            </div>
            <p className="mt-1 text-xs text-sl-muted">{t.childSpacesDesc}</p>
          </div>

          {!childSpacesSupported ? (
            <div className="px-6 py-6 text-sm text-sl-muted">{t.childSpacesUnsupportedHint}</div>
          ) : childSpaces.length === 0 ? (
            <div className="px-6 py-6 text-sm text-sl-muted">{t.childSpacesEmpty}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-sl-border text-xs font-medium text-sl-muted">
                    <th className="px-6 py-3 font-medium">{t.childSpacesColSpace}</th>
                    <th className="px-4 py-3 font-medium">{t.childSpacesColStatus}</th>
                    <th className="px-4 py-3 text-right font-medium">{t.childSpacesColUsed}</th>
                    <th className="px-4 py-3 font-medium">{t.childSpacesColSubQuota}</th>
                    <th className="px-6 py-3 text-right font-medium">{t.colActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sl-border">
                  {childSpaces.map((child) => {
                    const isEditing = editingChildId === child.spaceId;
                    const hasFiniteQuota =
                      typeof child.quotaBytes === 'number' &&
                      Number.isFinite(child.quotaBytes) &&
                      child.quotaBytes > 0;
                    const pct = hasFiniteQuota
                      ? typeof child.auslastungProzent === 'number' &&
                        Number.isFinite(child.auslastungProzent)
                        ? Math.max(0, child.auslastungProzent)
                        : (child.usedBytes / child.quotaBytes!) * 100
                      : null;
                    const barWidth =
                      pct !== null && Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
                    const barTone = child.hardLimitErreicht
                      ? 'bg-sl-danger'
                      : child.softLimitErreicht
                        ? 'bg-sl-accent'
                        : 'bg-sl-success';

                    return (
                      <tr key={child.spaceId} className="align-top transition-colors hover:bg-sl-hover/40">
                        <td className="px-6 py-3.5">
                          <div className="font-medium text-sl-heading">{child.name}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-sl-subtle">
                            <span>{formatSpaceKind(child.kind, locale)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{child.slug}</span>
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <span
                            className={
                              child.status === 'ACTIVE'
                                ? 'text-sl-success-text'
                                : child.status === 'LOCKED'
                                  ? 'text-sl-warning-text'
                                  : 'text-sl-subtle'
                            }
                          >
                            {child.status === 'ACTIVE'
                              ? t.childSpacesStatusActive
                              : child.status === 'LOCKED'
                                ? t.childSpacesStatusLocked
                                : t.childSpacesStatusArchived}
                          </span>
                        </td>

                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-sl-heading whitespace-nowrap">
                          {formatBytes(child.usedBytes, locale)}
                        </td>

                        <td className="min-w-[230px] px-4 py-3.5">
                          {isEditing ? (
                            <div className="space-y-3 rounded-sl-md border border-sl-border-strong bg-sl-canvas p-3">
                              <div className="flex flex-wrap gap-1 rounded-sl-sm border border-sl-border bg-sl-surface p-1">
                                {(
                                  [
                                    { id: 'pool', label: t.childSpacesModePool },
                                    { id: 'limited', label: t.childSpacesModeLimited },
                                    { id: 'disabled', label: t.childSpacesModeDisabled },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setChildQuotaMode(opt.id)}
                                    className={`rounded-sl-sm px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                                      childQuotaMode === opt.id
                                        ? 'bg-sl-elevated text-sl-heading'
                                        : 'text-sl-muted hover:text-sl-heading'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>

                              {childQuotaMode === 'limited' && (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    step="any"
                                    min="1"
                                    value={childQuotaInput}
                                    onChange={(e) => handleChildAmountChange(e.target.value)}
                                    className="w-24 rounded-sl-sm border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 font-mono text-xs tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
                                  />
                                  <div className="flex rounded-sl-sm border border-sl-border bg-sl-surface p-0.5">
                                    {(['MB', 'GB'] as const).map((u) => (
                                      <button
                                        key={u}
                                        type="button"
                                        onClick={() => handleChildUnitChange(u)}
                                        className={`rounded-sl-sm px-2 py-1 font-mono text-xs whitespace-nowrap ${
                                          childQuotaUnit === u
                                            ? 'bg-sl-elevated text-sl-heading'
                                            : 'text-sl-muted'
                                        }`}
                                      >
                                        {u}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="text-sl-muted">{t.softLimitLabel}</span>
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    min={50}
                                    max={99}
                                    value={childSoftLimit}
                                    onChange={(e) => setChildSoftLimit(e.target.value)}
                                    className="w-16 rounded-sl-sm border border-sl-border-strong bg-sl-surface px-2 py-1 text-right font-mono text-xs tabular-nums text-sl-heading"
                                  />
                                  <span className="font-mono text-sl-muted">%</span>
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setEditingChildId(null)}
                                  disabled={savingChildQuota}
                                  className="rounded-sl-sm border border-sl-border px-2.5 py-1 text-xs text-sl-muted hover:text-sl-heading whitespace-nowrap"
                                >
                                  {t.cancel}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleSaveChildQuota(child.spaceId)}
                                  disabled={savingChildQuota}
                                  className="rounded-sl-sm bg-sl-accent px-3 py-1 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap"
                                >
                                  {savingChildQuota ? t.saving : t.save}
                                </button>
                              </div>
                            </div>
                          ) : child.quotaBytes === null ? (
                            <span className="text-xs text-sl-muted">
                              {t.childSpacesInheritedPool}
                            </span>
                          ) : child.quotaBytes === 0 ? (
                            <span className="text-xs font-medium text-sl-warning-text">
                              {t.stateDisabled}
                            </span>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                                <span className="text-sl-primary">
                                  {formatBytes(child.quotaBytes, locale)}
                                </span>
                                <span className="text-sl-muted">
                                  {pct !== null ? `${pct.toFixed(1)} %` : '—'} · Soft{' '}
                                  {child.softLimitPercent}%
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-sl-canvas">
                                <div
                                  className={`h-full rounded-full transition-all ${barTone}`}
                                  style={{ width: `${barWidth}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="px-6 py-3.5 text-right whitespace-nowrap">
                          {!isEditing && (
                            <button
                              type="button"
                              disabled={isReadOnly || child.status !== 'ACTIVE'}
                              onClick={() => startEditingChildSpace(child)}
                              className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-40"
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                              <span>{t.childSpacesEditQuota}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
