import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  RefreshCw,
  Scale,
  Search,
  SlidersHorizontal,
  User as UserIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatBytes, getWoerterbuch } from '../i18n/woerterbuch';
import { StorageApiError, type StorageApiClient } from '../services/apiClient';
import {
  BYTES_PER_GIB,
  BYTES_PER_MIB,
  DEFAULT_QUOTA_BYTES,
  DEFAULT_USER_QUOTA_BYTES,
} from '../services/validation';
import type {
  ClubStorageOverviewDTO,
  DriverOverviewDTO,
  QuotaUpdateInput,
  StorageQuotaPolicyDTO,
  UserStorageOverviewDTO,
} from '../types/storage';
import { MigrationModal, type MigrationModalTarget } from './MigrationModal';
import { QuotaModal, type QuotaModalTarget } from './QuotaModal';

type ScopeTab = 'clubs' | 'users';
type ClubQuotaFilter = 'all' | 'warning' | 'hard_limit' | 'no_limit';
type UserQuotaFilter = 'all' | 'disabled' | 'warning' | 'hard_limit' | 'unlimited';
type PolicyUnit = 'MB' | 'GB';
type UserPolicyMode = 'disabled' | 'limited' | 'unlimited';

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

  const [activeTab, setActiveTab] = useState<ScopeTab>('clubs');

  const [policy, setPolicy] = useState<StorageQuotaPolicyDTO | null>(null);
  const [userPolicy, setUserPolicy] = useState<StorageQuotaPolicyDTO | null>(null);
  const [clubs, setClubs] = useState<ClubStorageOverviewDTO[]>([]);
  const [users, setUsers] = useState<UserStorageOverviewDTO[]>([]);
  const [usersSupported, setUsersSupported] = useState(true);
  const [drivers, setDrivers] = useState<DriverOverviewDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Globale Vereins-Standard-Quota-Leiste
  const [policyUnit, setPolicyUnit] = useState<PolicyUnit>('GB');
  const [policyExactBytes, setPolicyExactBytes] = useState<number>(DEFAULT_QUOTA_BYTES);
  const [policyValueInput, setPolicyValueInput] = useState<string>('25');
  const [policySoftLimit, setPolicySoftLimit] = useState<string>('90');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Globale Benutzer-Standard-Quota-Leiste
  const [userPolicyMode, setUserPolicyMode] = useState<UserPolicyMode>('disabled');
  const [userPolicyUnit, setUserPolicyUnit] = useState<PolicyUnit>('MB');
  const [userPolicyExactBytes, setUserPolicyExactBytes] = useState<number>(500 * BYTES_PER_MIB);
  const [userPolicyValueInput, setUserPolicyValueInput] = useState<string>('500');
  const [userPolicySoftLimit, setUserPolicySoftLimit] = useState<string>('90');
  const [savingUserPolicy, setSavingUserPolicy] = useState(false);

  // Filter & Suche (je Tab getrennt)
  const [clubFilter, setClubFilter] = useState<ClubQuotaFilter>('all');
  const [clubSearch, setClubSearch] = useState('');
  const [userFilter, setUserFilter] = useState<UserQuotaFilter>('all');
  const [userSearch, setUserSearch] = useState('');

  // Bulk- & Zeilen-Aktionen
  const [confirmBulkApply, setConfirmBulkApply] = useState(false);
  const [applyingBulk, setApplyingBulk] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Gemeinsame Modals für Vereine & Benutzer
  const [quotaModalTarget, setQuotaModalTarget] = useState<QuotaModalTarget | null>(null);
  const [migrateModalTarget, setMigrateModalTarget] = useState<MigrationModalTarget | null>(null);

  const syncUserPolicyControls = useCallback((nextPolicy: StorageQuotaPolicyDTO) => {
    setUserPolicy(nextPolicy);
    setUserPolicySoftLimit(String(nextPolicy.defaultSoftLimitPercent));
    if (nextPolicy.defaultQuotaBytes === null) {
      setUserPolicyMode('unlimited');
    } else if (nextPolicy.defaultQuotaBytes === 0) {
      setUserPolicyMode('disabled');
    } else {
      const nextUnit: PolicyUnit = nextPolicy.defaultQuotaBytes >= BYTES_PER_GIB ? 'GB' : 'MB';
      setUserPolicyMode('limited');
      setUserPolicyUnit(nextUnit);
      setUserPolicyExactBytes(nextPolicy.defaultQuotaBytes);
      setUserPolicyValueInput(formatPolicyValue(nextPolicy.defaultQuotaBytes, nextUnit));
    }
  }, []);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [policyRes, clubsRes, driversRes, usersRes] = await Promise.all([
        api.getQuotaPolicy(),
        api.listClubsStorage(),
        api.listDrivers(),
        api.listUsersStorage().catch((err) => {
          if (err instanceof StorageApiError && err.status === 501) {
            return { unsupported: true as const };
          }
          throw err;
        }),
      ]);

      const explicitClubSet = new Set(policyRes.explicitUnlimitedClubIds ?? []);
      const enrichedClubs = clubsRes.map((club) => ({
        ...club,
        explicitUnlimited:
          club.quotaBytes === null &&
          (Boolean(club.explicitUnlimited) || explicitClubSet.has(club.id)),
      }));

      setPolicy(policyRes);
      setClubs(enrichedClubs);
      setDrivers(driversRes.drivers);

      const effectiveClubDefault = policyRes.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES;
      const initialUnit: PolicyUnit = effectiveClubDefault >= BYTES_PER_GIB ? 'GB' : 'MB';
      setPolicyUnit(initialUnit);
      setPolicyExactBytes(effectiveClubDefault);
      setPolicyValueInput(formatPolicyValue(effectiveClubDefault, initialUnit));
      setPolicySoftLimit(String(policyRes.defaultSoftLimitPercent));

      if ('unsupported' in usersRes) {
        setUsersSupported(false);
        setUsers([]);
      } else {
        setUsersSupported(true);
        setUsers(usersRes.users);
        if (usersRes.defaultUserQuota) {
          syncUserPolicyControls(usersRes.defaultUserQuota);
        } else {
          const fallbackPolicy = await api.getUserQuotaPolicy();
          syncUserPolicyControls(fallbackPolicy);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Laden der Quotas fehlgeschlagen.');
    } finally {
      setLoading(false);
    }
  }, [api, syncUserPolicyControls]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeNodes = useMemo(
    () =>
      drivers.flatMap((driver) =>
        driver.nodes
          .filter(
            (node) =>
              node.status === 'ACTIVE' &&
              (!node.ownerScope || node.ownerScope === 'system')
          )
          .map((node) => ({
            driverLabel: driver.label,
            qualifiedNodeId: node.qualifiedNodeId,
            label: node.label,
          }))
      ),
    [drivers]
  );

  // ---- Club-Berechnungen ----
  const unconfiguredClubs = useMemo(
    () => clubs.filter((c) => c.quotaBytes === null && !c.explicitUnlimited),
    [clubs]
  );

  const clubFilterCounts = useMemo(
    () => ({
      all: clubs.length,
      warning: clubs.filter((c) => c.softLimitErreicht && !c.hardLimitErreicht).length,
      hard_limit: clubs.filter((c) => c.hardLimitErreicht).length,
      no_limit: clubs.filter((c) => c.quotaBytes === null).length,
    }),
    [clubs]
  );

  const filteredClubs = useMemo(() => {
    const q = clubSearch.trim().toLowerCase();
    return clubs.filter((club) => {
      if (clubFilter === 'warning' && !(club.softLimitErreicht && !club.hardLimitErreicht)) {
        return false;
      }
      if (clubFilter === 'hard_limit' && !club.hardLimitErreicht) return false;
      if (clubFilter === 'no_limit' && club.quotaBytes !== null) return false;
      if (!q) return true;
      return (
        club.name.toLowerCase().includes(q) ||
        club.slug.toLowerCase().includes(q) ||
        club.id.toLowerCase().includes(q) ||
        (club.nodeId ?? '').toLowerCase().includes(q)
      );
    });
  }, [clubs, clubFilter, clubSearch]);

  // ---- User-Berechnungen ----
  const userFilterCounts = useMemo(
    () => ({
      all: users.length,
      disabled: users.filter((u) => u.quotaBytes === 0).length,
      warning: users.filter(
        (u) => u.quotaBytes !== 0 && u.softLimitErreicht && !u.hardLimitErreicht
      ).length,
      hard_limit: users.filter((u) => u.quotaBytes !== 0 && u.hardLimitErreicht).length,
      unlimited: users.filter((u) => u.quotaBytes === null).length,
    }),
    [users]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((user) => {
      if (userFilter === 'disabled' && user.quotaBytes !== 0) return false;
      if (
        userFilter === 'warning' &&
        !(user.quotaBytes !== 0 && user.softLimitErreicht && !user.hardLimitErreicht)
      ) {
        return false;
      }
      if (userFilter === 'hard_limit' && !(user.quotaBytes !== 0 && user.hardLimitErreicht)) {
        return false;
      }
      if (userFilter === 'unlimited' && user.quotaBytes !== null) return false;
      if (!q) return true;
      return (
        user.vollerName.toLowerCase().includes(q) ||
        user.benutzername.toLowerCase().includes(q) ||
        user.uuid.toLowerCase().includes(q) ||
        (user.nodeId ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, userFilter, userSearch]);

  // ---- Club-Policy-Handler ----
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

  // ---- User-Policy-Handler ----
  const handleUserPolicyUnitChange = (nextUnit: PolicyUnit) => {
    if (nextUnit === userPolicyUnit) return;
    setUserPolicyUnit(nextUnit);
    setUserPolicyValueInput(formatPolicyValue(userPolicyExactBytes, nextUnit));
  };

  const handleUserPolicyAmountChange = (raw: string) => {
    setUserPolicyValueInput(raw);
    const parsed = Number(raw.replace(',', '.').trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      const mult = userPolicyUnit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
      setUserPolicyExactBytes(Math.round(parsed * mult));
    }
  };

  const handleSaveUserPolicy = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setFeedback(null);

    const parsedSoft = Number(userPolicySoftLimit);
    if (!Number.isInteger(parsedSoft) || parsedSoft < 50 || parsedSoft > 99) {
      setError(
        locale === 'en'
          ? 'Soft limit must be an integer between 50 and 99%.'
          : 'Soft-Limit muss eine ganze Zahl zwischen 50 und 99 % sein.'
      );
      return;
    }

    if (userPolicyMode === 'limited' && userPolicyExactBytes < BYTES_PER_MIB) {
      setError(
        locale === 'en'
          ? 'User default quota must be at least 1 MB.'
          : 'Die Benutzer-Standard-Quota muss mindestens 1 MB betragen.'
      );
      return;
    }

    setSavingUserPolicy(true);
    try {
      await api.updateUserQuotaPolicy({
        defaultQuotaBytes:
          userPolicyMode === 'disabled'
            ? 0
            : userPolicyMode === 'unlimited'
              ? null
              : userPolicyExactBytes,
        defaultSoftLimitPercent: parsedSoft,
        explicitUnlimited: userPolicyMode === 'unlimited',
      });
      setFeedback(t.userPolicySaved);
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Benutzer-Standard-Quota konnte nicht gespeichert werden.'
      );
    } finally {
      setSavingUserPolicy(false);
    }
  };

  // ---- Club-Aktionen ----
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
    const key = `club:${club.id}`;
    setBusyKey(key);
    setError(null);
    setFeedback(null);
    try {
      await api.setClubQuota(club.id, {
        quotaBytes: policy.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES,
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
      setBusyKey(null);
    }
  };

  const handleReconcileClub = async (club: ClubStorageOverviewDTO) => {
    const key = `club:${club.id}`;
    setBusyKey(key);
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
      setBusyKey(null);
    }
  };

  // ---- User-Aktionen ----
  const handleReconcileUser = async (user: UserStorageOverviewDTO) => {
    const key = `user:${user.uuid}`;
    setBusyKey(key);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.reconcileUserUsage(user.uuid);
      setFeedback(
        locale === 'en'
          ? `Reconciled ${user.vollerName}: ${res.objectsCounted} objects (${formatBytes(res.exactUsedBytes, locale)}) on ${res.qualifiedNodeId}.`
          : `Verbrauchsabgleich für ${user.vollerName}: ${res.objectsCounted} Objekte (${formatBytes(res.exactUsedBytes, locale)}) auf ${res.qualifiedNodeId}.`
      );
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verbrauchsabgleich fehlgeschlagen.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAssignUserNode = async (user: UserStorageOverviewDTO, nextNodeId: string) => {
    if (!nextNodeId || nextNodeId === user.nodeId) return;
    const key = `user:${user.uuid}`;
    setBusyKey(key);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.assignUserNode(user.uuid, nextNodeId);
      setFeedback(
        locale === 'en'
          ? `Assigned node ${res.qualifiedNodeId} to ${user.vollerName}.`
          : `Node ${res.qualifiedNodeId} für ${user.vollerName} zugewiesen.`
      );
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Node-Zuweisung fehlgeschlagen.');
    } finally {
      setBusyKey(null);
    }
  };

  // ---- Gemeinsamer Modal-Save ----
  const handleSaveQuotaModal = async (target: QuotaModalTarget, input: QuotaUpdateInput) => {
    setError(null);
    setFeedback(null);
    if (target.scopeType === 'user') {
      await api.setUserQuota(target.id, input);
    } else {
      await api.setClubQuota(target.id, input);
    }
    setFeedback(
      locale === 'en'
        ? `Quota updated for ${target.label}.`
        : `Speicher-Quota für ${target.label} aktualisiert.`
    );
    await loadAll();
    if (onContextRefresh) await onContextRefresh();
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
          className="inline-flex items-center gap-2 rounded-sl-md border border-sl-border-strong bg-sl-elevated px-4 py-2 text-xs font-medium text-sl-heading whitespace-nowrap shrink-0 transition-colors hover:border-sl-accent disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t.refresh}</span>
        </button>
      </div>

      {/* Scope-Tabs: Vereine | Benutzer */}
      <div
        role="tablist"
        aria-label={t.quotasTitle}
        className="flex items-center gap-1 border-b border-sl-border"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'clubs'}
          onClick={() => {
            setActiveTab('clubs');
            setError(null);
            setFeedback(null);
          }}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
            activeTab === 'clubs'
              ? 'border-sl-accent text-sl-heading'
              : 'border-transparent text-sl-muted hover:text-sl-heading'
          }`}
        >
          <Building2 className="h-4 w-4" />
          <span>{t.tabClubs}</span>
          <span className="font-mono text-xs tabular-nums text-sl-subtle">{clubs.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'users'}
          onClick={() => {
            setActiveTab('users');
            setError(null);
            setFeedback(null);
          }}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
            activeTab === 'users'
              ? 'border-sl-accent text-sl-heading'
              : 'border-transparent text-sl-muted hover:text-sl-heading'
          }`}
        >
          <UserIcon className="h-4 w-4" />
          <span>{t.tabUsers}</span>
          <span className="font-mono text-xs tabular-nums text-sl-subtle">{users.length}</span>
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

      {/* ==================== TAB 1: VEREINE ==================== */}
      {activeTab === 'clubs' && (
        <>
          {/* Globale Vereins-Standard-Quota-Leiste */}
          <form
            onSubmit={handleSavePolicy}
            className="rounded-sl-lg border border-sl-border bg-sl-surface px-6 py-5 shadow-sl-surface"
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
                      className="w-28 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 font-mono text-sm tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
                    />
                    <div className="flex rounded-sl-md border border-sl-border bg-sl-canvas p-1">
                      {(['MB', 'GB'] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => handlePolicyUnitChange(u)}
                          className={`rounded-sl-sm px-2.5 py-1 font-mono text-xs font-medium whitespace-nowrap transition-colors ${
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
                      className="w-20 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 text-right font-mono text-sm tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
                    />
                    <span className="font-mono text-xs text-sl-muted">%</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingPolicy}
                  className="rounded-sl-md bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
                >
                  {savingPolicy ? t.saving : t.savePolicy}
                </button>
              </div>
            </div>
          </form>

          {/* Hinweisbanner bei unkonfigurierten Vereinen */}
          {unconfiguredClubs.length > 0 && (
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-sl-lg border border-sl-border-strong bg-sl-elevated px-6 py-4">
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
                  <div className="inline-flex flex-wrap items-center gap-2 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-1.5 text-xs">
                    <span className="text-sl-warning-text">{t.confirmBulkApply}</span>
                    <button
                      type="button"
                      onClick={() => void handleApplyDefaultsBulk()}
                      disabled={applyingBulk}
                      className="rounded-sl-sm bg-sl-accent px-3 py-1 font-semibold text-sl-accent-contrast whitespace-nowrap"
                    >
                      {applyingBulk ? t.applying : t.confirm}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkApply(false)}
                      className="rounded-sl-sm border border-sl-border px-2.5 py-1 text-sl-muted hover:text-sl-heading whitespace-nowrap"
                    >
                      {t.cancel}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmBulkApply(true)}
                    disabled={applyingBulk}
                    className="rounded-sl-md bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
                  >
                    {locale === 'en'
                      ? `Apply Default Quota to ${unconfiguredClubs.length} Club(s)`
                      : `Standard-Quota auf ${unconfiguredClubs.length} Vereine anwenden`}
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Vereins-Quota-Tabelle */}
          <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-sl-border px-6 py-4">
              <div className="flex flex-wrap items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas p-1">
                {(
                  [
                    { id: 'all', label: t.filterAll, count: clubFilterCounts.all },
                    { id: 'warning', label: t.filterWarning, count: clubFilterCounts.warning },
                    { id: 'hard_limit', label: t.filterHardLimit, count: clubFilterCounts.hard_limit },
                    { id: 'no_limit', label: t.filterNoLimit, count: clubFilterCounts.no_limit },
                  ] as const
                ).map((tab) => {
                  const active = clubFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setClubFilter(tab.id)}
                      className={`inline-flex items-center gap-1.5 rounded-sl-sm px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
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
                  value={clubSearch}
                  onChange={(e) => setClubSearch(e.target.value)}
                  placeholder={t.searchClubsPlaceholder}
                  className="w-full rounded-sl-md border border-sl-border bg-sl-canvas py-2 pr-3 pl-9 text-xs text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none"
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

                      const isBusy = busyKey === `club:${club.id}`;

                      return (
                        <tr
                          key={club.id}
                          className="transition-colors hover:bg-sl-hover/40"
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
                                  className="rounded-sl-md bg-sl-accent px-2.5 py-1.5 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
                                >
                                  {t.setDefaultRow}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  setQuotaModalTarget({
                                    scopeType: 'club',
                                    id: club.id,
                                    label: club.name,
                                    subtitle: club.slug,
                                    nodeId: club.nodeId,
                                    quotaBytes: club.quotaBytes,
                                    usedBytes: club.usedBytes,
                                    softLimitPercent: club.softLimitPercent,
                                    explicitUnlimited: club.explicitUnlimited,
                                  })
                                }
                                disabled={isBusy}
                                className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                                <span>{t.actionQuota}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleReconcileClub(club)}
                                disabled={isBusy}
                                className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
                              >
                                <Scale className="h-3.5 w-3.5" />
                                <span>{isBusy ? t.reconciling : t.actionReconcile}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setMigrateModalTarget({
                                    scopeType: 'club',
                                    id: club.id,
                                    label: club.name,
                                    nodeId: club.nodeId,
                                    usedBytes: club.usedBytes,
                                  })
                                }
                                disabled={isBusy}
                                className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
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
        </>
      )}

      {/* ==================== TAB 2: BENUTZER ==================== */}
      {activeTab === 'users' && (
        <>
          {!usersSupported ? (
            <section className="rounded-sl-lg border border-sl-border bg-sl-surface px-6 py-8 text-sm text-sl-muted">
              {t.usersUnsupportedHint}
            </section>
          ) : (
            <>
              {/* Globale Benutzer-Standard-Quota-Leiste */}
              <form
                onSubmit={handleSaveUserPolicy}
                className="rounded-sl-lg border border-sl-border bg-sl-surface px-6 py-5 shadow-sl-surface"
              >
                <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
                  <div className="max-w-md">
                    <h2 className="text-base font-semibold text-sl-heading">
                      {t.userDefaultPolicyTitle}
                    </h2>
                    <p className="mt-1 text-xs text-sl-muted">{t.userDefaultPolicySubtitle}</p>
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <div className="mb-1.5 text-xs font-medium text-sl-muted">
                        {t.defaultLimitLabel}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex rounded-sl-md border border-sl-border bg-sl-canvas p-1">
                          {(
                            [
                              { id: 'disabled', label: t.quotaModeDisabled },
                              { id: 'limited', label: t.quotaModeLimited },
                              { id: 'unlimited', label: t.stateUnlimited },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setUserPolicyMode(opt.id)}
                              className={`rounded-sl-sm px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                                userPolicyMode === opt.id
                                  ? 'bg-sl-elevated text-sl-heading'
                                  : 'text-sl-muted hover:text-sl-heading'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>

                        {userPolicyMode === 'limited' && (
                          <div className="flex items-center gap-1.5">
                            <input
                              id="user-default-quota"
                              type="number"
                              step="any"
                              min="1"
                              value={userPolicyValueInput}
                              onChange={(e) => handleUserPolicyAmountChange(e.target.value)}
                              className="w-24 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 font-mono text-sm tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
                            />
                            <div className="flex rounded-sl-md border border-sl-border bg-sl-canvas p-1">
                              {(['MB', 'GB'] as const).map((u) => (
                                <button
                                  key={u}
                                  type="button"
                                  onClick={() => handleUserPolicyUnitChange(u)}
                                  className={`rounded-sl-sm px-2.5 py-1 font-mono text-xs font-medium whitespace-nowrap transition-colors ${
                                    userPolicyUnit === u
                                      ? 'bg-sl-elevated text-sl-heading'
                                      : 'text-sl-muted hover:text-sl-heading'
                                  }`}
                                >
                                  {u}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="user-default-soft-limit"
                        className="mb-1.5 block text-xs font-medium text-sl-muted"
                      >
                        {t.softLimitLabel}
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="user-default-soft-limit"
                          type="number"
                          min={50}
                          max={99}
                          step={1}
                          value={userPolicySoftLimit}
                          onChange={(e) => setUserPolicySoftLimit(e.target.value)}
                          className="w-20 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 text-right font-mono text-sm tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
                        />
                        <span className="font-mono text-xs text-sl-muted">%</span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={savingUserPolicy}
                      className="rounded-sl-md bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
                    >
                      {savingUserPolicy ? t.saving : t.savePolicy}
                    </button>
                  </div>
                </div>
              </form>

              {/* Benutzer-Speicherpool-Tabelle */}
              <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-sl-border px-6 py-4">
                  <div className="flex flex-wrap items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas p-1">
                    {(
                      [
                        { id: 'all', label: t.filterAll, count: userFilterCounts.all },
                        { id: 'disabled', label: t.filterDisabled, count: userFilterCounts.disabled },
                        { id: 'warning', label: t.filterWarning, count: userFilterCounts.warning },
                        {
                          id: 'hard_limit',
                          label: t.filterHardLimit,
                          count: userFilterCounts.hard_limit,
                        },
                        {
                          id: 'unlimited',
                          label: t.filterUnlimited,
                          count: userFilterCounts.unlimited,
                        },
                      ] as const
                    ).map((tab) => {
                      const active = userFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setUserFilter(tab.id)}
                          className={`inline-flex items-center gap-1.5 rounded-sl-sm px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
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
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder={t.searchUsersPlaceholder}
                      className="w-full rounded-sl-md border border-sl-border bg-sl-canvas py-2 pr-3 pl-9 text-xs text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none"
                    />
                  </div>
                </div>

                {loading && users.length === 0 ? (
                  <div className="px-6 py-8 text-sm text-sl-muted">{t.loading}</div>
                ) : filteredUsers.length === 0 ? (
                  <div className="px-6 py-8 text-sm text-sl-muted">{t.noUsersMatch}</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-sl-border text-xs font-medium text-sl-muted">
                          <th className="px-6 py-3 font-medium">{t.colUserName}</th>
                          <th className="px-4 py-3 font-medium">{t.colNode}</th>
                          <th className="px-4 py-3 text-right font-medium">{t.colUsage}</th>
                          <th className="px-4 py-3 font-medium">{t.colQuota}</th>
                          <th className="px-4 py-3 font-medium">{t.colState}</th>
                          <th className="px-6 py-3 text-right font-medium">{t.colActions}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-sl-border">
                        {filteredUsers.map((user) => {
                          const isDisabled = user.quotaBytes === 0;
                          const isUnlimited = user.quotaBytes === null;
                          const hasPositiveQuota =
                            typeof user.quotaBytes === 'number' &&
                            Number.isFinite(user.quotaBytes) &&
                            user.quotaBytes > 0;

                          const pct =
                            typeof user.auslastungProzent === 'number' &&
                            Number.isFinite(user.auslastungProzent)
                              ? Math.max(0, user.auslastungProzent)
                              : hasPositiveQuota
                                ? (user.usedBytes / user.quotaBytes!) * 100
                                : null;
                          const barWidth =
                            pct !== null && Number.isFinite(pct)
                              ? Math.min(100, Math.max(0, pct))
                              : 0;

                          const stateInfo = isDisabled
                            ? { label: t.stateDisabled, cls: 'text-sl-subtle' }
                            : user.hardLimitErreicht
                              ? { label: t.stateHardLimit, cls: 'text-sl-danger-text' }
                              : user.softLimitErreicht
                                ? { label: t.stateWarning, cls: 'text-sl-warning-text' }
                                : isUnlimited
                                  ? { label: t.stateUnlimited, cls: 'text-sl-muted' }
                                  : { label: t.stateNormal, cls: 'text-sl-success-text' };

                          const barColor = user.hardLimitErreicht
                            ? 'bg-sl-danger'
                            : user.softLimitErreicht
                              ? 'bg-sl-accent'
                              : 'bg-sl-success';

                          const isBusy = busyKey === `user:${user.uuid}`;
                          const nodeInActiveList = activeNodes.some(
                            (n) => n.qualifiedNodeId === user.nodeId
                          );

                          return (
                            <tr
                              key={user.uuid}
                              className="transition-colors hover:bg-sl-hover/40"
                            >
                              <td className="px-6 py-3.5 align-middle">
                                <div className="font-medium text-sl-heading">
                                  {user.vollerName || user.benutzername}
                                </div>
                                <div className="mt-0.5 font-mono text-xs text-sl-subtle">
                                  @{user.benutzername} · {user.uuid.slice(0, 8)}…
                                </div>
                              </td>

                              <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                                {activeNodes.length > 0 ? (
                                  <select
                                    aria-label={`${t.colNode} ${user.benutzername}`}
                                    value={user.nodeId}
                                    disabled={isBusy}
                                    onChange={(e) => void handleAssignUserNode(user, e.target.value)}
                                    className="rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 font-mono text-xs text-sl-primary focus:border-sl-accent focus:outline-none disabled:opacity-50"
                                  >
                                    {!nodeInActiveList && (
                                      <option value={user.nodeId}>{user.nodeId}</option>
                                    )}
                                    {activeNodes.map((node) => (
                                      <option
                                        key={node.qualifiedNodeId}
                                        value={node.qualifiedNodeId}
                                      >
                                        {node.qualifiedNodeId}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="font-mono text-xs text-sl-muted">
                                    {user.nodeId}
                                  </span>
                                )}
                              </td>

                              <td className="px-4 py-3.5 text-right align-middle font-mono text-xs tabular-nums text-sl-heading whitespace-nowrap">
                                {formatBytes(user.usedBytes, locale)}
                              </td>

                              <td className="min-w-[190px] px-4 py-3.5 align-middle">
                                {hasPositiveQuota ? (
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                                      <span className="text-sl-primary">
                                        {formatBytes(user.quotaBytes!, locale)}
                                      </span>
                                      <span className="text-sl-muted">
                                        {pct !== null ? `${pct.toFixed(1)} %` : '—'} · Soft{' '}
                                        {user.softLimitPercent}%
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
                                    {isDisabled ? '0 MB' : t.stateUnlimited}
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
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQuotaModalTarget({
                                        scopeType: 'user',
                                        id: user.uuid,
                                        label: user.vollerName || user.benutzername,
                                        subtitle: `@${user.benutzername}`,
                                        nodeId: user.nodeId,
                                        quotaBytes: user.quotaBytes,
                                        usedBytes: user.usedBytes,
                                        softLimitPercent: user.softLimitPercent,
                                        explicitUnlimited: user.explicitUnlimited,
                                      })
                                    }
                                    disabled={isBusy}
                                    className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
                                  >
                                    <SlidersHorizontal className="h-3.5 w-3.5" />
                                    <span>{t.actionQuota}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => void handleReconcileUser(user)}
                                    disabled={isBusy}
                                    className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
                                  >
                                    <Scale className="h-3.5 w-3.5" />
                                    <span>{isBusy ? t.reconciling : t.actionReconcile}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setMigrateModalTarget({
                                        scopeType: 'user',
                                        id: user.uuid,
                                        label: `${user.vollerName || user.benutzername} (@${user.benutzername})`,
                                        nodeId: user.nodeId,
                                        usedBytes: user.usedBytes,
                                      })
                                    }
                                    disabled={isBusy}
                                    className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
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
            </>
          )}
        </>
      )}

      {/* Gemeinsames Quota-Modal (Vereine & Benutzer) */}
      {quotaModalTarget && (
        <QuotaModal
          target={quotaModalTarget}
          defaultQuotaBytes={
            quotaModalTarget.scopeType === 'user'
              ? userPolicy?.defaultQuotaBytes ?? DEFAULT_USER_QUOTA_BYTES
              : policy?.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES
          }
          defaultSoftLimitPercent={
            quotaModalTarget.scopeType === 'user'
              ? userPolicy?.defaultSoftLimitPercent ?? 90
              : policy?.defaultSoftLimitPercent ?? 90
          }
          locale={locale}
          onClose={() => setQuotaModalTarget(null)}
          onSave={(input) => handleSaveQuotaModal(quotaModalTarget, input)}
        />
      )}

      {/* Gemeinsames Migrations-Modal (Vereine & Benutzer) */}
      {migrateModalTarget && (
        <MigrationModal
          target={migrateModalTarget}
          drivers={drivers}
          locale={locale}
          onClose={() => setMigrateModalTarget(null)}
          onMigrate={async (params) => {
            const res =
              migrateModalTarget.scopeType === 'user'
                ? await api.migrateUser(migrateModalTarget.id, params)
                : await api.migrateClub(migrateModalTarget.id, params);
            await loadAll();
            if (onContextRefresh) await onContextRefresh();
            return res;
          }}
        />
      )}
    </div>
  );
}
