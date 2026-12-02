import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import {
  AlertTriangle,
  ArrowRightLeft,
  RefreshCw,
  Scale,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatBytes, getWoerterbuch } from '../i18n/woerterbuch';
import type { StorageApiClient } from '../services/apiClient';
import { BYTES_PER_GIB, BYTES_PER_MIB, DEFAULT_QUOTA_BYTES } from '../services/validation';
import type {
  ClubStorageOverviewDTO,
  DriverOverviewDTO,
  QuotaUpdateInput,
  StorageQuotaPolicyDTO,
} from '../types/storage';
import { MigrationModal } from './MigrationModal';
import { QuotaModal } from './QuotaModal';

type QuotaFilter = 'all' | 'warning' | 'hard_limit' | 'no_limit';
type PolicyUnit = 'MB' | 'GB';

function formatPolicyValue(bytes: number, unit: PolicyUnit): string {
  const divisor = unit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
  const val = bytes / divisor;
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
}

export interface StorageQuotasPanelProps {
  api: StorageApiClient;
  locale: UnterstuetzteSprache;
  onContextRefresh?: () => Promise<void>;
}

export function StorageQuotasPanel({
  api,
  locale,
  onContextRefresh,
}: StorageQuotasPanelProps) {
  const t = getWoerterbuch(locale);

  const [policy, setPolicy] = useState<StorageQuotaPolicyDTO | null>(null);
  const [clubs, setClubs] = useState<ClubStorageOverviewDTO[]>([]);
  const [drivers, setDrivers] = useState<DriverOverviewDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Globale Standard-Quota-Leiste
  const [policyUnit, setPolicyUnit] = useState<PolicyUnit>('GB');
  const [policyExactBytes, setPolicyExactBytes] = useState<number>(DEFAULT_QUOTA_BYTES);
  const [policyValueInput, setPolicyValueInput] = useState<string>('25');
  const [policySoftLimit, setPolicySoftLimit] = useState<string>('90');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Filter & Suche
  const [filter, setFilter] = useState<QuotaFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Bulk- & Zeilen-Aktionen
  const [confirmBulkApply, setConfirmBulkApply] = useState(false);
  const [applyingBulk, setApplyingBulk] = useState(false);
  const [busyClubId, setBusyClubId] = useState<string | null>(null);

  // Modals
  const [quotaModalClub, setQuotaModalClub] = useState<ClubStorageOverviewDTO | null>(null);
  const [migrateModalClub, setMigrateModalClub] = useState<ClubStorageOverviewDTO | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [policyRes, clubsRes, driversRes] = await Promise.all([
        api.getQuotaPolicy(),
        api.listClubsStorage(),
        api.listDrivers(),
      ]);

      const explicitSet = new Set(policyRes.explicitUnlimitedClubIds ?? []);
      const enrichedClubs = clubsRes.map((club) => ({
        ...club,
        explicitUnlimited:
          club.quotaBytes === null && (Boolean(club.explicitUnlimited) || explicitSet.has(club.id)),
      }));

      setPolicy(policyRes);
      setClubs(enrichedClubs);
      setDrivers(driversRes.drivers);

      const initialUnit: PolicyUnit =
        policyRes.defaultQuotaBytes >= BYTES_PER_GIB ? 'GB' : 'MB';
      setPolicyUnit(initialUnit);
      setPolicyExactBytes(policyRes.defaultQuotaBytes);
      setPolicyValueInput(formatPolicyValue(policyRes.defaultQuotaBytes, initialUnit));
      setPolicySoftLimit(String(policyRes.defaultSoftLimitPercent));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Laden der Quotas fehlgeschlagen.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const unconfiguredClubs = useMemo(
    () => clubs.filter((c) => c.quotaBytes === null && !c.explicitUnlimited),
    [clubs]
  );

  const filterCounts = useMemo(() => {
    return {
      all: clubs.length,
      warning: clubs.filter((c) => c.softLimitErreicht && !c.hardLimitErreicht).length,
      hard_limit: clubs.filter((c) => c.hardLimitErreicht).length,
      no_limit: clubs.filter((c) => c.quotaBytes === null).length,
    };
  }, [clubs]);

  const filteredClubs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clubs.filter((club) => {
      if (filter === 'warning' && !(club.softLimitErreicht && !club.hardLimitErreicht)) {
        return false;
      }
      if (filter === 'hard_limit' && !club.hardLimitErreicht) {
        return false;
      }
      if (filter === 'no_limit' && club.quotaBytes !== null) {
        return false;
      }
      if (!q) return true;
      return (
        club.name.toLowerCase().includes(q) ||
        club.slug.toLowerCase().includes(q) ||
        club.id.toLowerCase().includes(q) ||
        (club.nodeId ?? '').toLowerCase().includes(q)
      );
    });
  }, [clubs, filter, searchQuery]);

  const handlePolicyUnitChange = (nextUnit: PolicyUnit) => {
    if (nextUnit === policyUnit) return;
    setPolicyUnit(nextUnit);
    setPolicyValueInput(formatPolicyValue(policyExactBytes, nextUnit));
  };

  const handlePolicyAmountChange = (raw: string) => {
    setPolicyValueInput(raw);
    const parsed = Number(raw.replace(',', '.').trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      const mult = policyUnit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
      setPolicyExactBytes(Math.round(parsed * mult));
    }
  };

  const handleSavePolicy = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setFeedback(null);

    const parsedSoft = Number(policySoftLimit);
    if (!Number.isInteger(parsedSoft) || parsedSoft < 50 || parsedSoft > 99) {
      setError(
        locale === 'en'
          ? 'Soft limit must be an integer between 50 and 99%.'
          : 'Soft-Limit muss eine ganze Zahl zwischen 50 und 99 % sein.'
      );
      return;
    }

    if (policyExactBytes < BYTES_PER_MIB) {
      setError(
        locale === 'en'
          ? 'Default quota must be at least 1 MB.'
          : 'Die Standard-Quota muss mindestens 1 MB betragen.'
      );
      return;
    }

    setSavingPolicy(true);
    try {
      await api.updateQuotaPolicy({
        defaultQuotaBytes: policyExactBytes,
        defaultSoftLimitPercent: parsedSoft,
      });
      setFeedback(t.policySaved);
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Standard-Quota konnte nicht gespeichert werden.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleApplyDefaultsBulk = async () => {
    setApplyingBulk(true);
    setConfirmBulkApply(false);
    setError(null);
    setFeedback(null);
    try {
      const targetIds = unconfiguredClubs.map((c) => c.id);
      const res = await api.applyDefaultQuota(targetIds);
      setFeedback(
        locale === 'en'
          ? `Default quota (${formatBytes(res.defaultQuotaBytes, locale)}) applied to ${res.appliedClubIds.length} club(s).`
          : `Standard-Quota (${formatBytes(res.defaultQuotaBytes, locale)}) auf ${res.appliedClubIds.length} Verein(e) angewendet.`
      );
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk-Anwendung fehlgeschlagen.');
    } finally {
      setApplyingBulk(false);
    }
  };

  const handleApplyDefaultSingle = async (club: ClubStorageOverviewDTO) => {
    if (!policy) return;
    setBusyClubId(club.id);
    setError(null);
    setFeedback(null);
    try {
      await api.setClubQuota(club.id, {
        quotaBytes: policy.defaultQuotaBytes,
        softLimitPercent: policy.defaultSoftLimitPercent,
        explicitUnlimited: false,
      });
      setFeedback(
        locale === 'en'
          ? `Applied default quota to ${club.name}.`
          : `Standard-Quota für ${club.name} gesetzt.`
      );
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Standard-Quota konnte nicht gesetzt werden.');
    } finally {
      setBusyClubId(null);
    }
  };

  const handleSaveClubQuota = async (club: ClubStorageOverviewDTO, input: QuotaUpdateInput) => {
    setError(null);
    setFeedback(null);
    await api.setClubQuota(club.id, input);
    setFeedback(
      locale === 'en'
        ? `Quota updated for ${club.name}.`
        : `Speicher-Quota für ${club.name} aktualisiert.`
    );
    await loadAll();
    if (onContextRefresh) await onContextRefresh();
  };

  const handleReconcile = async (club: ClubStorageOverviewDTO) => {
    setBusyClubId(club.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.reconcileClubUsage(club.id);
      setFeedback(
        locale === 'en'
          ? `Reconciled ${club.name}: ${res.objectsCounted} objects (${formatBytes(res.exactUsedBytes, locale)}) on ${res.qualifiedNodeId}.`
          : `Verbrauchsabgleich für ${club.name}: ${res.objectsCounted} Objekte (${formatBytes(res.exactUsedBytes, locale)}) auf ${res.qualifiedNodeId}.`
      );
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verbrauchsabgleich fehlgeschlagen.');
    } finally {
      setBusyClubId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-sl-heading">
            {t.quotasTitle}
          </h1>
          <p className="mt-1.5 text-sm text-sl-muted">{t.quotasSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void loadAll();
          }}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-sl-border-strong bg-sl-elevated px-4 py-2 text-xs font-medium text-sl-heading whitespace-nowrap shrink-0 transition-colors hover:border-sl-accent disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t.refresh}</span>
        </button>
      </div>

      {/* Globale Standard-Quota-Leiste ganz oben */}
      <form
        onSubmit={handleSavePolicy}
        className="rounded-xl border border-sl-border bg-sl-surface px-6 py-5"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-md">
            <h2 className="text-base font-semibold text-sl-heading">{t.defaultPolicyTitle}</h2>
            <p className="mt-1 text-xs text-sl-muted">{t.defaultPolicySubtitle}</p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="global-default-quota"
                className="mb-1.5 block text-xs font-medium text-sl-muted"
              >
                {t.defaultLimitLabel}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="global-default-quota"
                  type="number"
                  step="any"
                  min="1"
                  value={policyValueInput}
                  onChange={(e) => handlePolicyAmountChange(e.target.value)}
                  className="w-28 rounded-lg border border-sl-border-strong bg-sl-canvas px-3 py-2 font-mono text-sm tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
                />
                <div className="flex rounded-lg border border-sl-border bg-sl-canvas p-1">
                  {(['MB', 'GB'] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => handlePolicyUnitChange(u)}
                      className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium whitespace-nowrap transition-colors ${
                        policyUnit === u
                          ? 'bg-sl-elevated text-sl-heading'
                          : 'text-sl-muted hover:text-sl-heading'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="global-soft-limit"
                className="mb-1.5 block text-xs font-medium text-sl-muted"
              >
                {t.softLimitLabel}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="global-soft-limit"
                  type="number"
                  min={50}
                  max={99}
                  step={1}
                  value={policySoftLimit}
                  onChange={(e) => setPolicySoftLimit(e.target.value)}
                  className="w-20 rounded-lg border border-sl-border-strong bg-sl-canvas px-3 py-2 text-right font-mono text-sm tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
                />
                <span className="font-mono text-xs text-sl-muted">%</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingPolicy}
              className="rounded-lg bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
            >
              {savingPolicy ? t.saving : t.savePolicy}
            </button>
          </div>
        </div>
      </form>

      {/* Hinweisbanner bei unkonfigurierten Vereinen (NULL & !explicitUnlimited) */}
      {unconfiguredClubs.length > 0 && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sl-border-strong bg-sl-elevated px-6 py-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-sl-warning-text" />
            <div>
              <h3 className="text-sm font-semibold text-sl-heading">
                {t.unconfiguredBannerTitle}
              </h3>
              <p className="mt-0.5 text-xs text-sl-muted">
                <span className="font-mono font-semibold tabular-nums text-sl-warning-text">
                  {unconfiguredClubs.length}
                </span>{' '}
                {t.unconfiguredBannerBody}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {confirmBulkApply ? (
              <div className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-sl-border-strong bg-sl-canvas px-3 py-1.5 text-xs">
                <span className="text-sl-warning-text">{t.confirmBulkApply}</span>
                <button
                  type="button"
                  onClick={() => void handleApplyDefaultsBulk()}
                  disabled={applyingBulk}
                  className="rounded-md bg-sl-accent px-3 py-1 font-semibold text-sl-accent-contrast whitespace-nowrap"
                >
                  {applyingBulk ? t.applying : t.confirm}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulkApply(false)}
                  className="rounded-md border border-sl-border px-2.5 py-1 text-sl-muted hover:text-sl-heading whitespace-nowrap"
                >
                  {t.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBulkApply(true)}
                disabled={applyingBulk}
                className="rounded-lg bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
              >
                {locale === 'en'
                  ? `Apply Default Quota to ${unconfiguredClubs.length} Club(s)`
                  : `Standard-Quota auf ${unconfiguredClubs.length} Vereine anwenden`}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Feedback / Error */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-sl-danger bg-sl-surface px-4 py-3 text-sm text-sl-danger-text"
        >
          {error}
        </div>
      )}
      {feedback && (
        <div
          role="status"
          className="rounded-xl border border-sl-border-strong bg-sl-surface px-4 py-3 text-sm text-sl-success-text"
        >
          {feedback}
        </div>
      )}

      {/* Vereins-Quota-Tabelle */}
      <section className="rounded-xl border border-sl-border bg-sl-surface">
        {/* Toolbar: Filter-Tabs + Suche */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-sl-border px-6 py-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-sl-border bg-sl-canvas p-1">
            {(
              [
                { id: 'all', label: t.filterAll, count: filterCounts.all },
                { id: 'warning', label: t.filterWarning, count: filterCounts.warning },
                { id: 'hard_limit', label: t.filterHardLimit, count: filterCounts.hard_limit },
                { id: 'no_limit', label: t.filterNoLimit, count: filterCounts.no_limit },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-sl-elevated text-sl-heading'
                      : 'text-sl-muted hover:text-sl-heading'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-sl-subtle">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-sl-subtle" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchClubsPlaceholder}
              className="w-full rounded-lg border border-sl-border bg-sl-canvas py-2 pr-3 pl-9 text-xs text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none"
            />
          </div>
        </div>

        {loading && clubs.length === 0 ? (
          <div className="px-6 py-8 text-sm text-sl-muted">{t.loading}</div>
        ) : filteredClubs.length === 0 ? (
          <div className="px-6 py-8 text-sm text-sl-muted">{t.noClubsMatch}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-sl-border text-xs font-medium text-sl-muted">
                  <th className="px-6 py-3 font-medium">{t.colClubName}</th>
                  <th className="px-4 py-3 font-medium">{t.colNode}</th>
                  <th className="px-4 py-3 text-right font-medium">{t.colUsage}</th>
                  <th className="px-4 py-3 font-medium">{t.colQuota}</th>
                  <th className="px-4 py-3 font-medium">{t.colState}</th>
                  <th className="px-6 py-3 text-right font-medium">{t.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sl-border">
                {filteredClubs.map((club) => {
                  const hasFiniteQuota =
                    typeof club.quotaBytes === 'number' && Number.isFinite(club.quotaBytes);
                  const isUnconfigured = !hasFiniteQuota && !club.explicitUnlimited;
                  const isUnlimited = !hasFiniteQuota && Boolean(club.explicitUnlimited);
                  const pct =
                    typeof club.auslastungProzent === 'number' &&
                    Number.isFinite(club.auslastungProzent)
                      ? Math.max(0, club.auslastungProzent)
                      : hasFiniteQuota && club.quotaBytes! > 0
                        ? (club.usedBytes / club.quotaBytes!) * 100
                        : null;
                  const barWidth =
                    pct !== null && Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;

                  const stateInfo = club.hardLimitErreicht
                    ? { label: t.stateHardLimit, cls: 'text-sl-danger-text' }
                    : club.softLimitErreicht
                      ? { label: t.stateWarning, cls: 'text-sl-warning-text' }
                      : isUnconfigured
                        ? { label: t.stateUnconfigured, cls: 'text-sl-warning-text' }
                        : isUnlimited
                          ? { label: t.stateUnlimited, cls: 'text-sl-muted' }
                          : { label: t.stateNormal, cls: 'text-sl-success-text' };

                  const barColor = club.hardLimitErreicht
                    ? 'bg-sl-danger'
                    : club.softLimitErreicht
                      ? 'bg-sl-accent'
                      : 'bg-sl-success';

                  const isBusy = busyClubId === club.id;

                  return (
                    <tr
                      key={club.id}
                      className="transition-colors hover:bg-sl-elevated/40"
                    >
                      <td className="px-6 py-3.5 align-middle">
                        <div className="font-medium text-sl-heading">{club.name}</div>
                        <div className="mt-0.5 font-mono text-xs text-sl-subtle">{club.slug}</div>
                      </td>

                      <td className="px-4 py-3.5 align-middle font-mono text-xs text-sl-muted whitespace-nowrap">
                        {club.nodeId}
                      </td>

                      <td className="px-4 py-3.5 text-right align-middle font-mono text-xs tabular-nums text-sl-heading whitespace-nowrap">
                        {formatBytes(club.usedBytes, locale)}
                      </td>

                      <td className="min-w-[190px] px-4 py-3.5 align-middle">
                        {hasFiniteQuota ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                              <span className="text-sl-primary">
                                {formatBytes(club.quotaBytes!, locale)}
                              </span>
                              <span className="text-sl-muted">
                                {pct !== null ? `${pct.toFixed(1)} %` : '—'} · Soft{' '}
                                {club.softLimitPercent}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-sl-canvas">
                              <div
                                className={`h-full rounded-full transition-all ${barColor}`}
                                style={{ width: `${barWidth}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="font-mono text-xs text-sl-subtle">
                            {isUnlimited ? t.stateUnlimited : 'NULL'}
                          </span>
                        )}
                      </td>

                      <td
                        className={`px-4 py-3.5 align-middle text-xs font-medium whitespace-nowrap ${stateInfo.cls}`}
                      >
                        {stateInfo.label}
                      </td>

                      <td className="px-6 py-3.5 text-right align-middle">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isUnconfigured && (
                            <button
                              type="button"
                              onClick={() => void handleApplyDefaultSingle(club)}
                              disabled={isBusy}
                              className="rounded-lg bg-sl-accent px-2.5 py-1.5 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
                            >
                              {t.setDefaultRow}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setQuotaModalClub(club)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded-lg border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            <span>{t.actionQuota}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleReconcile(club)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded-lg border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
                          >
                            <Scale className="h-3.5 w-3.5" />
                            <span>{isBusy ? t.reconciling : t.actionReconcile}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setMigrateModalClub(club)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded-lg border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            <span>{t.actionMigrate}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Quota Modal */}
      {quotaModalClub && (
        <QuotaModal
          club={quotaModalClub}
          defaultQuotaBytes={policy?.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES}
          defaultSoftLimitPercent={policy?.defaultSoftLimitPercent ?? 90}
          locale={locale}
          onClose={() => setQuotaModalClub(null)}
          onSave={(input) => handleSaveClubQuota(quotaModalClub, input)}
        />
      )}

      {/* Migration Modal */}
      {migrateModalClub && (
        <MigrationModal
          club={migrateModalClub}
          drivers={drivers}
          locale={locale}
          onClose={() => setMigrateModalClub(null)}
          onMigrate={async (params) => {
            const res = await api.migrateClub(migrateModalClub.id, params);
            await loadAll();
            if (onContextRefresh) await onContextRefresh();
            return res;
          }}
        />
      )}
    </div>
  );
}
