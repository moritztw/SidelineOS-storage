import type {
  StorageDriverConfigField,
  UnterstuetzteSprache,
} from '@sidelineos/plugin-sdk';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  Play,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatBytes, getWoerterbuch } from '../i18n/woerterbuch';
import { StorageApiError, type StorageApiClient } from '../services/apiClient';
import { BYTES_PER_GIB, BYTES_PER_MIB } from '../services/validation';
import type {
  SelfServiceDriverDTO,
  SelfServiceOverviewDTO,
  SelfServiceTestResultDTO,
  TeamStorageOverviewDTO,
} from '../types/storage';

export interface SelfServiceStoragePanelProps {
  scopeMode: 'account' | 'club';
  api: StorageApiClient;
  locale: UnterstuetzteSprache;
  onContextRefresh?: () => Promise<void>;
}

type TeamQuotaMode = 'pool' | 'disabled' | 'limited';
type QuotaUnit = 'MB' | 'GB';

function buildInitialConfig(fields: readonly StorageDriverConfigField[]): Record<string, unknown> {
  const initial: Record<string, unknown> = {};
  for (const field of fields) {
    initial[field.key] = field.type === 'boolean' ? false : '';
  }
  return initial;
}

function formatTeamAmount(bytes: number, unit: QuotaUnit): string {
  const divisor = unit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
  const val = bytes / divisor;
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
}

export function SelfServiceStoragePanel({
  scopeMode,
  api,
  locale,
  onContextRefresh,
}: SelfServiceStoragePanelProps) {
  const t = getWoerterbuch(locale);

  const [overview, setOverview] = useState<SelfServiceOverviewDTO | null>(null);
  const [teams, setTeams] = useState<TeamStorageOverviewDTO[]>([]);
  const [teamsSupported, setTeamsSupported] = useState(true);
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
  const [activateAfterSave, setActivateAfterSave] = useState(true);
  const [migrateOnActivate, setMigrateOnActivate] = useState(false);
  const [savingNode, setSavingNode] = useState(false);

  // Team-Unterkontingent Inline-Editor (nur im Club-Scope)
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamQuotaMode, setTeamQuotaMode] = useState<TeamQuotaMode>('pool');
  const [teamQuotaUnit, setTeamQuotaUnit] = useState<QuotaUnit>('GB');
  const [teamQuotaExactBytes, setTeamQuotaExactBytes] = useState<number>(5 * BYTES_PER_GIB);
  const [teamQuotaInput, setTeamQuotaInput] = useState<string>('5');
  const [teamSoftLimit, setTeamSoftLimit] = useState<string>('90');
  const [savingTeamQuota, setSavingTeamQuota] = useState(false);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const overviewRes = await api.getSelfServiceOverview();
      setOverview(overviewRes);

      if (scopeMode === 'club') {
        try {
          const teamList = await api.listSelfServiceTeams();
          setTeams(teamList);
          setTeamsSupported(true);
        } catch (err) {
          if (err instanceof StorageApiError && err.status === 501) {
            setTeamsSupported(false);
            setTeams([]);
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
      const res = await api.testSelfServiceNode({
        driverId: selectedDriver.driverId,
        config: buildPayloadConfig(selectedDriver),
      });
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
    if (!selectedDriver) return;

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
      const created = await api.upsertSelfServiceNode({
        driverId: selectedDriver.driverId,
        label: trimmedLabel,
        config: buildPayloadConfig(selectedDriver),
      });

      let successMessage = t.selfServiceNodeSaved;

      if (activateAfterSave) {
        const shouldMigrate = migrateOnActivate && (overview?.storage.usedBytes ?? 0) > 0;
        const activation = await api.activateSelfServiceNode({
          targetQualifiedNodeId: created.node.qualifiedNodeId,
          migrateExisting: shouldMigrate,
        });
        successMessage = activation.migrated
          ? t.selfServiceNodeMigrated
          : t.selfServiceNodeActivated;
      }

      // Sensible Felder direkt nach dem Speichern aus dem lokalen State leeren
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

  const handleActivateNode = async (targetQualifiedNodeId: string, migrateExisting: boolean) => {
    setBusyActionKey(`${targetQualifiedNodeId}:${migrateExisting ? 'migrate' : 'switch'}`);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.activateSelfServiceNode({
        targetQualifiedNodeId,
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

  const handleDeleteNode = async (qualifiedNodeId: string) => {
    setBusyActionKey(`delete:${qualifiedNodeId}`);
    setConfirmDeleteNodeId(null);
    setError(null);
    setFeedback(null);
    try {
      await api.deleteSelfServiceNode(qualifiedNodeId);
      setFeedback(t.selfServiceNodeDeleted);
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speicher-Node konnte nicht entfernt werden.');
    } finally {
      setBusyActionKey(null);
    }
  };

  // ---- Team-Unterkontingent-Editor ----
  const startEditingTeam = (team: TeamStorageOverviewDTO) => {
    setEditingTeamId(team.teamId);
    setTeamSoftLimit(String(team.softLimitPercent || 90));
    if (team.quotaBytes === null) {
      setTeamQuotaMode('pool');
      setTeamQuotaUnit('GB');
      setTeamQuotaExactBytes(5 * BYTES_PER_GIB);
      setTeamQuotaInput('5');
    } else if (team.quotaBytes === 0) {
      setTeamQuotaMode('disabled');
      setTeamQuotaUnit('MB');
      setTeamQuotaExactBytes(500 * BYTES_PER_MIB);
      setTeamQuotaInput('500');
    } else {
      const nextUnit: QuotaUnit = team.quotaBytes >= BYTES_PER_GIB ? 'GB' : 'MB';
      setTeamQuotaMode('limited');
      setTeamQuotaUnit(nextUnit);
      setTeamQuotaExactBytes(team.quotaBytes);
      setTeamQuotaInput(formatTeamAmount(team.quotaBytes, nextUnit));
    }
  };

  const handleTeamUnitChange = (nextUnit: QuotaUnit) => {
    if (nextUnit === teamQuotaUnit) return;
    setTeamQuotaUnit(nextUnit);
    setTeamQuotaInput(formatTeamAmount(teamQuotaExactBytes, nextUnit));
  };

  const handleTeamAmountChange = (raw: string) => {
    setTeamQuotaInput(raw);
    const parsed = Number(raw.replace(',', '.').trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      const mult = teamQuotaUnit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
      setTeamQuotaExactBytes(Math.round(parsed * mult));
    }
  };

  const handleSaveTeamQuota = async (teamId: string) => {
    setError(null);
    setFeedback(null);

    const parsedSoft = Number(teamSoftLimit);
    if (!Number.isInteger(parsedSoft) || parsedSoft < 50 || parsedSoft > 99) {
      setError(
        locale === 'en'
          ? 'Soft limit must be an integer between 50 and 99%.'
          : 'Soft-Limit muss eine ganze Zahl zwischen 50 und 99 % sein.'
      );
      return;
    }

    if (teamQuotaMode === 'limited' && teamQuotaExactBytes < BYTES_PER_MIB) {
      setError(
        locale === 'en'
          ? 'Team sub-quota must be at least 1 MB.'
          : 'Das Team-Unterkontingent muss mindestens 1 MB betragen.'
      );
      return;
    }

    setSavingTeamQuota(true);
    try {
      await api.setSelfServiceTeamQuota(teamId, {
        quotaBytes:
          teamQuotaMode === 'pool'
            ? null
            : teamQuotaMode === 'disabled'
              ? 0
              : teamQuotaExactBytes,
        softLimitPercent: parsedSoft,
      });
      setEditingTeamId(null);
      setFeedback(t.clubTeamsQuotaSaved);
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Team-Limit konnte nicht gespeichert werden.');
    } finally {
      setSavingTeamQuota(false);
    }
  };

  const storage = overview?.storage ?? null;
  const ownNodes = overview?.ownNodes ?? [];
  const hasUsedData = (storage?.usedBytes ?? 0) > 0;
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

  const title = scopeMode === 'club' ? t.selfServiceClubTitle : t.selfServiceAccountTitle;
  const subtitle = scopeMode === 'club' ? t.selfServiceClubSubtitle : t.selfServiceAccountSubtitle;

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
                    {storage.istByoNode ? t.selfServiceModeByo : t.selfServiceModeSystem}
                  </span>
                </div>
              </div>

              <div className="px-6 py-4">
                <div className="text-xs text-sl-muted">{t.selfServiceActiveNodeLabel}</div>
                <div className="mt-1.5 text-sm font-semibold text-sl-heading truncate">
                  {storage.activeNodeLabel ?? storage.nodeId}
                </div>
                <div className="mt-0.5 font-mono text-xs text-sl-muted truncate">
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

            {/* Kontext-Hinweis & Rückwechsel zum System-Speicher */}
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
                        busyActionKey !== null || !overview?.canSwitchBackToSystem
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
                          busyActionKey !== null || !overview?.canSwitchBackToSystem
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
              ) : (
                <p className="text-xs text-sl-muted">
                  {locale === 'en'
                    ? 'Active uploads are stored on the central system storage node.'
                    : 'Aktive Uploads werden im zentralen System-Speicher abgelegt.'}
                </p>
              )}
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 2: Eigene BYO-Nodes */}
      <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
        <div className="border-b border-sl-border px-6 py-4">
          <h2 className="text-base font-semibold text-sl-heading">{t.selfServiceOwnNodesTitle}</h2>
          <p className="mt-1 text-xs text-sl-muted">{t.selfServiceOwnNodesDesc}</p>
        </div>

        {ownNodes.length === 0 ? (
          <div className="px-6 py-6 text-sm text-sl-muted">{t.selfServiceNoOwnNodes}</div>
        ) : (
          <div className="divide-y divide-sl-border">
            {ownNodes.map((node) => {
              const isActive = storage?.nodeId === node.qualifiedNodeId;
              const isBusy = busyActionKey !== null;
              return (
                <div
                  key={node.qualifiedNodeId}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Server className="h-4 w-4 shrink-0 text-sl-muted" />
                      <span className="text-sm font-semibold text-sl-heading">{node.label}</span>
                      {isActive && (
                        <span className="text-xs font-medium text-sl-success-text">
                          · {t.selfServiceActiveBadge}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-sl-muted">
                      <span className="font-mono text-sl-primary">{node.qualifiedNodeId}</span>
                      {[node.bucket, node.region, node.endpoint].filter(Boolean).length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-md">
                            {[node.bucket, node.region, node.endpoint].filter(Boolean).join(' · ')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isActive && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleActivateNode(node.qualifiedNodeId, false)}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1.5 rounded-sl-md bg-sl-accent px-3 py-1.5 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-45"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>
                            {busyActionKey === `${node.qualifiedNodeId}:switch`
                              ? t.selfServiceSwitching
                              : t.selfServiceActivateAction}
                          </span>
                        </button>

                        {hasUsedData && (
                          <button
                            type="button"
                            onClick={() => void handleActivateNode(node.qualifiedNodeId, true)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border-strong bg-sl-elevated px-3 py-1.5 text-xs font-medium text-sl-heading whitespace-nowrap transition-colors hover:border-sl-accent disabled:opacity-45"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            <span>
                              {busyActionKey === `${node.qualifiedNodeId}:migrate`
                                ? t.selfServiceSwitching
                                : t.selfServiceActivateMigrateAction}
                            </span>
                          </button>
                        )}
                      </>
                    )}

                    {confirmDeleteNodeId === node.qualifiedNodeId ? (
                      <div className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-2.5 py-1 text-xs">
                        <span className="text-sl-warning-text">{t.selfServiceDeleteConfirm}</span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteNode(node.qualifiedNodeId)}
                          disabled={isBusy}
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
                        onClick={() => setConfirmDeleteNodeId(node.qualifiedNodeId)}
                        disabled={isBusy || isActive}
                        title={
                          isActive
                            ? locale === 'en'
                              ? 'Switch to another storage node before deleting.'
                              : 'Wechsle zuerst auf einen anderen Speicher-Node.'
                            : undefined
                        }
                        className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs text-sl-muted whitespace-nowrap transition-colors hover:border-sl-danger hover:text-sl-danger-text disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t.deleteAction}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Einrichtungs-Wizard (dynamisch aus driver.configSchema) */}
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
                    value={selectedDriver.driverId}
                    onChange={(e) => handleDriverSelect(e.target.value)}
                    className="w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 text-sm text-sl-heading focus:border-sl-accent focus:outline-none"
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
                  maxLength={80}
                  value={nodeLabel}
                  onChange={(e) => setNodeLabel(e.target.value)}
                  placeholder={t.selfServiceNodeLabelPlaceholder}
                  className="w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 text-sm text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none"
                />
              </div>
            </div>

            {/* Dynamische Schema-Felder des gewählten Drivers */}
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
                        checked={Boolean(value)}
                        onChange={(e) => handleFieldChange(field.key, e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-sl-border-strong bg-sl-canvas accent-sl-accent"
                      />
                      <label
                        htmlFor={inputId}
                        className="text-xs font-medium text-sl-heading cursor-pointer"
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
                        value={typeof value === 'string' ? value : ''}
                        onChange={(e) => handleFieldChange(field.key, e.target.value)}
                        className="w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 text-sm text-sl-heading focus:border-sl-accent focus:outline-none"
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
                        autoComplete="off"
                        value={typeof value === 'string' ? value : ''}
                        onChange={(e) => handleFieldChange(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        className={`w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 font-mono text-xs text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none ${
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

            {/* Verbindungstest-Ergebnis */}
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

            {/* Aktivierungs- & Migrationsoptionen */}
            <div className="space-y-2.5 border-t border-sl-border pt-4">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activateAfterSave}
                  onChange={(e) => {
                    setActivateAfterSave(e.target.checked);
                    if (!e.target.checked) setMigrateOnActivate(false);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-sl-border-strong bg-sl-canvas accent-sl-accent"
                />
                <span className="text-xs font-medium text-sl-heading">
                  {t.selfServiceActivateAfterSave}
                </span>
              </label>

              {activateAfterSave && hasUsedData && (
                <label className="ml-6 flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={migrateOnActivate}
                    onChange={(e) => setMigrateOnActivate(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-sl-border-strong bg-sl-canvas accent-sl-accent"
                  />
                  <div>
                    <span className="text-xs font-medium text-sl-heading">
                      {t.selfServiceMigrateOnActivate}
                    </span>
                    <p className="mt-0.5 text-xs text-sl-muted">{t.selfServiceMigrateHint}</p>
                  </div>
                </label>
              )}
            </div>

            {/* Aktionsleiste */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={testing || savingNode}
                className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-4 py-2 text-xs font-medium text-sl-heading whitespace-nowrap transition-colors hover:border-sl-accent disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{testing ? t.selfServiceTesting : t.selfServiceTestConnection}</span>
              </button>

              <button
                type="submit"
                disabled={savingNode || testing}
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

      {/* Section 4: Team-Unterkontingente (nur im Vereins-Scope) */}
      {scopeMode === 'club' && (
        <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
          <div className="border-b border-sl-border px-6 py-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-sl-accent" />
              <h2 className="text-base font-semibold text-sl-heading">{t.clubTeamsTitle}</h2>
            </div>
            <p className="mt-1 text-xs text-sl-muted">{t.clubTeamsDesc}</p>
          </div>

          {!teamsSupported ? (
            <div className="px-6 py-6 text-sm text-sl-muted">{t.clubTeamsUnsupportedHint}</div>
          ) : teams.length === 0 ? (
            <div className="px-6 py-6 text-sm text-sl-muted">{t.clubTeamsEmpty}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-sl-border text-xs font-medium text-sl-muted">
                    <th className="px-6 py-3 font-medium">{t.clubTeamsColTeam}</th>
                    <th className="px-4 py-3 font-medium">{t.clubTeamsColStatus}</th>
                    <th className="px-4 py-3 text-right font-medium">{t.clubTeamsColUsed}</th>
                    <th className="px-4 py-3 font-medium">{t.clubTeamsColSubQuota}</th>
                    <th className="px-6 py-3 text-right font-medium">{t.colActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sl-border">
                  {teams.map((team) => {
                    const isEditing = editingTeamId === team.teamId;
                    const hasFiniteTeamQuota =
                      typeof team.quotaBytes === 'number' &&
                      Number.isFinite(team.quotaBytes) &&
                      team.quotaBytes > 0;
                    const pct = hasFiniteTeamQuota
                      ? typeof team.auslastungProzent === 'number' &&
                        Number.isFinite(team.auslastungProzent)
                        ? Math.max(0, team.auslastungProzent)
                        : (team.usedBytes / team.quotaBytes!) * 100
                      : null;
                    const barWidth =
                      pct !== null && Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
                    const barTone = team.hardLimitErreicht
                      ? 'bg-sl-danger'
                      : team.softLimitErreicht
                        ? 'bg-sl-accent'
                        : 'bg-sl-success';

                    return (
                      <tr key={team.teamId} className="align-top transition-colors hover:bg-sl-hover/40">
                        <td className="px-6 py-3.5">
                          <div className="font-medium text-sl-heading">{team.name}</div>
                          <div className="mt-0.5 font-mono text-xs text-sl-subtle">{team.slug}</div>
                        </td>

                        <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                          <span
                            className={
                              team.status === 'ACTIVE'
                                ? 'text-sl-success-text'
                                : 'text-sl-subtle'
                            }
                          >
                            {team.status === 'ACTIVE'
                              ? t.clubTeamsStatusActive
                              : t.clubTeamsStatusArchived}
                          </span>
                        </td>

                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-sl-heading whitespace-nowrap">
                          {formatBytes(team.usedBytes, locale)}
                        </td>

                        <td className="min-w-[220px] px-4 py-3.5">
                          {isEditing ? (
                            <div className="space-y-3 rounded-sl-md border border-sl-border-strong bg-sl-canvas p-3">
                              <div className="flex flex-wrap gap-1 rounded-sl-sm border border-sl-border bg-sl-surface p-1">
                                {(
                                  [
                                    { id: 'pool', label: t.clubTeamsModePool },
                                    { id: 'limited', label: t.clubTeamsModeLimited },
                                    { id: 'disabled', label: t.clubTeamsModeDisabled },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setTeamQuotaMode(opt.id)}
                                    className={`rounded-sl-sm px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                                      teamQuotaMode === opt.id
                                        ? 'bg-sl-elevated text-sl-heading'
                                        : 'text-sl-muted hover:text-sl-heading'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>

                              {teamQuotaMode === 'limited' && (
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    type="number"
                                    step="any"
                                    min="1"
                                    value={teamQuotaInput}
                                    onChange={(e) => handleTeamAmountChange(e.target.value)}
                                    className="w-24 rounded-sl-sm border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 font-mono text-xs tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
                                  />
                                  <div className="flex rounded-sl-sm border border-sl-border bg-sl-surface p-0.5">
                                    {(['MB', 'GB'] as const).map((u) => (
                                      <button
                                        key={u}
                                        type="button"
                                        onClick={() => handleTeamUnitChange(u)}
                                        className={`rounded-sl-sm px-2 py-1 font-mono text-xs font-medium ${
                                          teamQuotaUnit === u
                                            ? 'bg-sl-elevated text-sl-heading'
                                            : 'text-sl-muted'
                                        }`}
                                      >
                                        {u}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <span className="text-xs text-sl-muted">Soft</span>
                                    <input
                                      type="number"
                                      min={50}
                                      max={99}
                                      step={1}
                                      value={teamSoftLimit}
                                      onChange={(e) => setTeamSoftLimit(e.target.value)}
                                      className="w-16 rounded-sl-sm border border-sl-border-strong bg-sl-surface px-2 py-1.5 text-right font-mono text-xs tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
                                    />
                                    <span className="font-mono text-xs text-sl-muted">%</span>
                                  </div>
                                </div>
                              )}

                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingTeamId(null)}
                                  className="rounded-sl-sm border border-sl-border px-2.5 py-1 text-xs text-sl-muted hover:text-sl-heading"
                                >
                                  {t.cancel}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleSaveTeamQuota(team.teamId)}
                                  disabled={savingTeamQuota}
                                  className="rounded-sl-sm bg-sl-accent px-3 py-1 text-xs font-semibold text-sl-accent-contrast hover:bg-sl-accent-hover disabled:opacity-50"
                                >
                                  {savingTeamQuota ? t.saving : t.save}
                                </button>
                              </div>
                            </div>
                          ) : hasFiniteTeamQuota ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                                <span className="text-sl-primary">
                                  {formatBytes(team.quotaBytes!, locale)}
                                </span>
                                <span className="text-sl-muted">
                                  {pct !== null ? `${pct.toFixed(1)} %` : '—'} · Soft{' '}
                                  {team.softLimitPercent}%
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-sl-canvas">
                                <div
                                  className={`h-full rounded-full transition-all ${barTone}`}
                                  style={{ width: `${barWidth}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="font-mono text-xs text-sl-muted">
                              {team.quotaBytes === 0
                                ? t.stateDisabled
                                : t.clubTeamsInheritedPool}
                            </span>
                          )}
                        </td>

                        <td className="px-6 py-3.5 text-right whitespace-nowrap">
                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => startEditingTeam(team)}
                              className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading"
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                              <span>{t.clubTeamsEditQuota}</span>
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
