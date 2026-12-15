import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  FolderTree,
  HardDrive,
  RefreshCw,
  Scale,
  Search,
  SlidersHorizontal,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatBytes, formatSpaceKind, getWoerterbuch } from '../i18n/woerterbuch';
import { StorageApiError, type StorageApiClient } from '../services/apiClient';
import {
  BYTES_PER_GIB,
  BYTES_PER_MIB,
  DEFAULT_QUOTA_BYTES,
} from '../services/validation';
import type {
  DriverOverviewDTO,
  LocationsListResponseDTO,
  QuotaUpdateInput,
  SpaceStorageOverviewDTO,
  StorageOwnerScopeType,
  StorageQuotaPolicyDTO,
  UserStorageOverviewDTO,
} from '../types/storage';
import { MigrationModal, type MigrationModalTarget } from './MigrationModal';
import { QuotaModal, type QuotaModalTarget } from './QuotaModal';
import { ScopeLocationsExplorer } from './ScopeLocationsExplorer';

type ScopeTab = 'spaces' | 'users';
type SpacePoolFilter = 'own' | 'all';
type SpaceQuotaFilter = 'all' | 'warning' | 'hard_limit' | 'no_limit';
type UserQuotaFilter = 'all' | 'disabled' | 'warning' | 'hard_limit' | 'unlimited';
type PolicyUnit = 'MB' | 'GB';
type UserPolicyMode = 'disabled' | 'limited' | 'unlimited';

function formatPolicyValue(bytes: number, unit: PolicyUnit): string {
  const divisor = unit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
  const val = bytes / divisor;
  return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
}

/**
 * Sortiert Spaces tiefenorientiert (Parent -> Kinder) anhand von `parentSpaceId` und `depth` (0-3),
 * sodass die 4-stufige Hierarchie in der Tabelle sauber erkennbar bleibt.
 */
function sortSpacesHierarchically(spaces: SpaceStorageOverviewDTO[]): SpaceStorageOverviewDTO[] {
  const byId = new Map<string, SpaceStorageOverviewDTO>();
  for (const s of spaces) byId.set(s.id, s);

  const childrenMap = new Map<string, SpaceStorageOverviewDTO[]>();
  const roots: SpaceStorageOverviewDTO[] = [];

  for (const s of spaces) {
    if (s.parentSpaceId && byId.has(s.parentSpaceId)) {
      const list = childrenMap.get(s.parentSpaceId) ?? [];
      list.push(s);
      childrenMap.set(s.parentSpaceId, list);
    } else {
      roots.push(s);
    }
  }

  const byName = (a: SpaceStorageOverviewDTO, b: SpaceStorageOverviewDTO) =>
    a.name.localeCompare(b.name, 'de');

  roots.sort(byName);
  for (const list of childrenMap.values()) list.sort(byName);

  const ordered: SpaceStorageOverviewDTO[] = [];
  const visited = new Set<string>();
  const walk = (node: SpaceStorageOverviewDTO) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    ordered.push(node);
    const kids = childrenMap.get(node.id);
    if (kids) {
      for (const kid of kids) walk(kid);
    }
  };

  for (const root of roots) walk(root);
  for (const s of spaces) {
    if (!visited.has(s.id)) ordered.push(s);
  }
  return ordered;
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

  const [activeTab, setActiveTab] = useState<ScopeTab>('spaces');

  const [policy, setPolicy] = useState<StorageQuotaPolicyDTO | null>(null);
  const [spaces, setSpaces] = useState<SpaceStorageOverviewDTO[]>([]);
  const [users, setUsers] = useState<UserStorageOverviewDTO[]>([]);
  const [usersSupported, setUsersSupported] = useState(true);
  const [drivers, setDrivers] = useState<DriverOverviewDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Globale Space-Standard-Quota-Leiste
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

  // Filter & Suche
  const [spacePoolFilter, setSpacePoolFilter] = useState<SpacePoolFilter>('all');
  const [spaceFilter, setSpaceFilter] = useState<SpaceQuotaFilter>('all');
  const [spaceSearch, setSpaceSearch] = useState('');
  const [userFilter, setUserFilter] = useState<UserQuotaFilter>('all');
  const [userSearch, setUserSearch] = useState('');

  // Bulk- & Zeilen-Aktionen
  const [confirmBulkApply, setConfirmBulkApply] = useState(false);
  const [applyingBulk, setApplyingBulk] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Modals
  const [quotaModalTarget, setQuotaModalTarget] = useState<QuotaModalTarget | null>(null);
  const [migrateModalTarget, setMigrateModalTarget] = useState<MigrationModalTarget | null>(null);
  const [inspectTarget, setInspectTarget] = useState<{
    scopeType: StorageOwnerScopeType;
    id: string;
    label: string;
    readOnly: boolean;
  } | null>(null);
  const [inspectData, setInspectData] = useState<LocationsListResponseDTO | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  const syncUserPolicyControls = useCallback((nextPolicy: StorageQuotaPolicyDTO) => {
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
      const policyRes = await api.getQuotaPolicy();
      const [spacesRes, driversRes, userPolicyRes, usersRes] = await Promise.all([
        api.listSpaces(policyRes.explicitUnlimitedSpaceIds),
        api.getDrivers(),
        api.getUserQuotaPolicy().catch(() => null),
        api.listUsers().catch((err) => {
          if (err instanceof StorageApiError && err.status === 501) {
            return { unsupported: true as const };
          }
          throw err;
        }),
      ]);

      setPolicy(policyRes);
      setSpaces(sortSpacesHierarchically(spacesRes));
      setDrivers(driversRes.drivers);

      const effectiveSpaceDefault = policyRes.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES;
      const initialUnit: PolicyUnit = effectiveSpaceDefault >= BYTES_PER_GIB ? 'GB' : 'MB';
      setPolicyUnit(initialUnit);
      setPolicyExactBytes(effectiveSpaceDefault);
      setPolicyValueInput(formatPolicyValue(effectiveSpaceDefault, initialUnit));
      setPolicySoftLimit(String(policyRes.defaultSoftLimitPercent));

      if (userPolicyRes) {
        syncUserPolicyControls(userPolicyRes);
      }

      if ('unsupported' in usersRes) {
        setUsersSupported(false);
        setUsers([]);
      } else {
        setUsersSupported(true);
        const explicitUserSet = new Set(userPolicyRes?.explicitUnlimitedScopes ?? []);
        setUsers(
          usersRes.map((u) => ({
            ...u,
            explicitUnlimited:
              u.quotaBytes === null &&
              (Boolean(u.explicitUnlimited) || explicitUserSet.has(u.uuid)),
          }))
        );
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

  const loadInspectLocations = useCallback(
    async (target: { scopeType: StorageOwnerScopeType; id: string }) => {
      setInspectLoading(true);
      try {
        const res =
          target.scopeType === 'user'
            ? await api.listUserLocations(target.id, { limit: 500 })
            : await api.listSpaceLocations(target.id, { limit: 500 });
        setInspectData(res);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Objekt-Standorte konnten nicht geladen werden.'
        );
      } finally {
        setInspectLoading(false);
      }
    },
    [api]
  );

  const openInspectModal = (target: {
    scopeType: StorageOwnerScopeType;
    id: string;
    label: string;
    readOnly: boolean;
  }) => {
    setInspectTarget(target);
    setInspectData(null);
    void loadInspectLocations(target);
  };

  const spaceNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of spaces) map.set(s.id, s.name);
    return map;
  }, [spaces]);

  const activeSystemNodes = useMemo(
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

  // ---- Space-Berechnungen ----
  const ownPoolSpaces = useMemo(
    () => spaces.filter((s) => s.storageMode === 'own'),
    [spaces]
  );

  const unconfiguredOwnSpaces = useMemo(
    () => ownPoolSpaces.filter((s) => s.quotaBytes === null && !s.explicitUnlimited),
    [ownPoolSpaces]
  );

  const poolScopedSpaces = useMemo(
    () => (spacePoolFilter === 'own' ? ownPoolSpaces : spaces),
    [spacePoolFilter, ownPoolSpaces, spaces]
  );

  const spaceFilterCounts = useMemo(
    () => ({
      all: poolScopedSpaces.length,
      warning: poolScopedSpaces.filter((s) => s.softLimitErreicht && !s.hardLimitErreicht).length,
      hard_limit: poolScopedSpaces.filter((s) => s.hardLimitErreicht).length,
      no_limit: poolScopedSpaces.filter((s) => s.quotaBytes === null).length,
    }),
    [poolScopedSpaces]
  );

  const filteredSpaces = useMemo(() => {
    const q = spaceSearch.trim().toLowerCase();
    return poolScopedSpaces.filter((space) => {
      if (spaceFilter === 'warning' && !(space.softLimitErreicht && !space.hardLimitErreicht)) {
        return false;
      }
      if (spaceFilter === 'hard_limit' && !space.hardLimitErreicht) return false;
      if (spaceFilter === 'no_limit' && space.quotaBytes !== null) return false;
      if (!q) return true;
      return (
        space.name.toLowerCase().includes(q) ||
        space.slug.toLowerCase().includes(q) ||
        space.id.toLowerCase().includes(q) ||
        space.kind.toLowerCase().includes(q) ||
        (space.nodeId ?? '').toLowerCase().includes(q)
      );
    });
  }, [poolScopedSpaces, spaceFilter, spaceSearch]);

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

  // ---- Policy-Handler ----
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

  // ---- Space-Aktionen ----
  const handleApplyDefaultsBulk = async () => {
    setApplyingBulk(true);
    setConfirmBulkApply(false);
    setError(null);
    setFeedback(null);
    try {
      const targetIds = unconfiguredOwnSpaces.map((s) => s.id);
      const res = await api.applyDefaultQuota(targetIds);
      setFeedback(
        locale === 'en'
          ? `Default quota (${formatBytes(res.defaultQuotaBytes, locale)}) applied to ${res.appliedSpaceIds.length} Space(s).`
          : `Standard-Quota (${formatBytes(res.defaultQuotaBytes, locale)}) auf ${res.appliedSpaceIds.length} Space(s) angewendet.`
      );
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk-Anwendung fehlgeschlagen.');
    } finally {
      setApplyingBulk(false);
    }
  };

  const handleApplyDefaultSingle = async (space: SpaceStorageOverviewDTO) => {
    if (!policy) return;
    const key = `space:${space.id}`;
    setBusyKey(key);
    setError(null);
    setFeedback(null);
    try {
      await api.setSpaceQuota(space.id, {
        quotaBytes: policy.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES,
        softLimitPercent: policy.defaultSoftLimitPercent,
        explicitUnlimited: false,
      });
      setFeedback(
        locale === 'en'
          ? `Applied default quota to ${space.name}.`
          : `Standard-Quota für ${space.name} gesetzt.`
      );
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Standard-Quota konnte nicht gesetzt werden.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleReconcileSpace = async (space: SpaceStorageOverviewDTO) => {
    const key = `space:${space.id}`;
    setBusyKey(key);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.reconcileSpace(space.id);
      setFeedback(
        locale === 'en'
          ? `Reconciled ${space.name}: ${res.objectsCounted} system objects (${formatBytes(res.exactUsedBytes, locale)}), ${res.byoObjectsCounted} BYO objects (${formatBytes(res.byoUsedBytes, locale)}).`
          : `Verbrauchsabgleich für ${space.name}: ${res.objectsCounted} System-Objekte (${formatBytes(res.exactUsedBytes, locale)}), ${res.byoObjectsCounted} BYO-Objekte (${formatBytes(res.byoUsedBytes, locale)}).`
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
      const res = await api.reconcileUser(user.uuid);
      setFeedback(
        locale === 'en'
          ? `Reconciled ${user.vollerName}: ${res.objectsCounted} system objects (${formatBytes(res.exactUsedBytes, locale)}), ${res.byoObjectsCounted} BYO objects.`
          : `Verbrauchsabgleich für ${user.vollerName}: ${res.objectsCounted} System-Objekte (${formatBytes(res.exactUsedBytes, locale)}), ${res.byoObjectsCounted} BYO-Objekte.`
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

  const handleSaveQuotaModal = async (target: QuotaModalTarget, input: QuotaUpdateInput) => {
    setError(null);
    setFeedback(null);
    if (target.scopeType === 'user') {
      await api.setUserQuota(target.id, input);
    } else {
      await api.setSpaceQuota(target.id, input);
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

      {/* Scope-Tabs: Spaces | Benutzer */}
      <div
        role="tablist"
        aria-label={t.quotasTitle}
        className="flex items-center gap-1 border-b border-sl-border"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'spaces'}
          onClick={() => {
            setActiveTab('spaces');
            setError(null);
            setFeedback(null);
          }}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
            activeTab === 'spaces'
              ? 'border-sl-accent text-sl-heading'
              : 'border-transparent text-sl-muted hover:text-sl-heading'
          }`}
        >
          <Building2 className="h-4 w-4" />
          <span>{t.tabSpaces}</span>
          <span className="font-mono text-xs tabular-nums text-sl-subtle">{spaces.length}</span>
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

      {/* ==================== TAB 1: SPACES (HIERARCHISCH) ==================== */}
      {activeTab === 'spaces' && (
        <>
          {/* Globale Space-Standard-Quota-Leiste */}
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

          {/* Hinweisbanner bei unkonfigurierten Spaces mit eigenem Pool */}
          {unconfiguredOwnSpaces.length > 0 && (
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-sl-lg border border-sl-border-strong bg-sl-elevated px-6 py-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-sl-warning-text" />
                <div>
                  <h3 className="text-sm font-semibold text-sl-heading">
                    {t.unconfiguredBannerTitle}
                  </h3>
                  <p className="mt-0.5 text-xs text-sl-muted">
                    <span className="font-mono font-semibold tabular-nums text-sl-warning-text">
                      {unconfiguredOwnSpaces.length}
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
                      ? `Apply Default Quota to ${unconfiguredOwnSpaces.length} Space(s)`
                      : `Standard-Quota auf ${unconfiguredOwnSpaces.length} Space(s) anwenden`}
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Hierarchische Space-Quota-Tabelle */}
          <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sl-border px-6 py-4">
              <div className="flex flex-wrap items-center gap-2">
                {/* Segmentierter Filter: Nur eigene Pools | Alle Spaces */}
                <div className="flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas p-1">
                  <button
                    type="button"
                    onClick={() => setSpacePoolFilter('own')}
                    className={`inline-flex items-center gap-1.5 rounded-sl-sm px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      spacePoolFilter === 'own'
                        ? 'bg-sl-accent text-sl-accent-contrast'
                        : 'text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    <span>{t.poolFilterOwnOnly}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      {ownPoolSpaces.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpacePoolFilter('all')}
                    className={`inline-flex items-center gap-1.5 rounded-sl-sm px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      spacePoolFilter === 'all'
                        ? 'bg-sl-accent text-sl-accent-contrast'
                        : 'text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    <FolderTree className="h-3.5 w-3.5" />
                    <span>{t.poolFilterAllSpaces}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      {spaces.length}
                    </span>
                  </button>
                </div>

                {/* Status-Filter */}
                <div className="flex flex-wrap items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas p-1">
                  {(
                    [
                      { id: 'all', label: t.filterAll, count: spaceFilterCounts.all },
                      { id: 'warning', label: t.filterWarning, count: spaceFilterCounts.warning },
                      { id: 'hard_limit', label: t.filterHardLimit, count: spaceFilterCounts.hard_limit },
                      { id: 'no_limit', label: t.filterNoLimit, count: spaceFilterCounts.no_limit },
                    ] as const
                  ).map((tab) => {
                    const active = spaceFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSpaceFilter(tab.id)}
                        className={`inline-flex items-center gap-1.5 rounded-sl-sm px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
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
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-sl-subtle" />
                <input
                  type="search"
                  value={spaceSearch}
                  onChange={(e) => setSpaceSearch(e.target.value)}
                  placeholder={t.searchSpacesPlaceholder}
                  className="w-full rounded-sl-md border border-sl-border bg-sl-canvas py-2 pr-3 pl-9 text-xs text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none"
                />
              </div>
            </div>

            {loading && spaces.length === 0 ? (
              <div className="px-6 py-8 text-sm text-sl-muted">{t.loading}</div>
            ) : filteredSpaces.length === 0 ? (
              <div className="px-6 py-8 text-sm text-sl-muted">{t.noSpacesMatch}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-sl-border text-xs font-medium text-sl-muted">
                      <th className="px-6 py-3 font-medium">{t.colSpaceName}</th>
                      <th className="px-4 py-3 font-medium">{t.colPoolMode}</th>
                      <th className="px-4 py-3 font-medium">{t.colNode}</th>
                      <th className="px-4 py-3 text-right font-medium">{t.colUsage}</th>
                      <th className="px-4 py-3 font-medium">{t.colQuota}</th>
                      <th className="px-4 py-3 font-medium">{t.colState}</th>
                      <th className="px-6 py-3 text-right font-medium">{t.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sl-border">
                    {filteredSpaces.map((space) => {
                      const isOwnPool = space.storageMode === 'own';
                      const hasFiniteQuota =
                        typeof space.quotaBytes === 'number' && Number.isFinite(space.quotaBytes);
                      const isUnconfigured = isOwnPool && !hasFiniteQuota && !space.explicitUnlimited;
                      const isUnlimited = !hasFiniteQuota && Boolean(space.explicitUnlimited);
                      const isReadOnlySpace = space.status !== 'ACTIVE';

                      const pct =
                        typeof space.auslastungProzent === 'number' &&
                        Number.isFinite(space.auslastungProzent)
                          ? Math.max(0, space.auslastungProzent)
                          : hasFiniteQuota && space.quotaBytes! > 0
                            ? (space.usedBytes / space.quotaBytes!) * 100
                            : null;
                      const barWidth =
                        pct !== null && Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;

                      const stateInfo =
                        space.status === 'ARCHIVED'
                          ? { label: t.stateArchived, cls: 'text-sl-subtle' }
                          : space.status === 'LOCKED'
                            ? { label: t.stateLocked, cls: 'text-sl-warning-text' }
                            : space.quotaBytes === 0
                              ? { label: t.stateDisabled, cls: 'text-sl-warning-text' }
                              : space.hardLimitErreicht
                                ? { label: t.stateHardLimit, cls: 'text-sl-danger-text' }
                                : space.softLimitErreicht
                                  ? { label: t.stateWarning, cls: 'text-sl-warning-text' }
                                  : isUnconfigured
                                    ? { label: t.stateUnconfigured, cls: 'text-sl-warning-text' }
                                    : isUnlimited
                                      ? { label: t.stateUnlimited, cls: 'text-sl-muted' }
                                      : { label: t.stateNormal, cls: 'text-sl-success-text' };

                      const barColor = space.hardLimitErreicht
                        ? 'bg-sl-danger'
                        : space.softLimitErreicht
                          ? 'bg-sl-accent'
                          : 'bg-sl-success';

                      const isBusy = busyKey === `space:${space.id}`;
                      const indentPx = spacePoolFilter === 'all' ? space.depth * 20 : 0;
                      const inheritedName = space.inheritedPoolSpaceId
                        ? spaceNameById.get(space.inheritedPoolSpaceId) ?? space.inheritedPoolSpaceId
                        : null;

                      return (
                        <tr key={space.id} className="transition-colors hover:bg-sl-hover/40">
                          <td className="px-6 py-3.5 align-middle">
                            <div
                              className="flex items-start gap-2"
                              style={indentPx > 0 ? { paddingLeft: `${indentPx}px` } : undefined}
                            >
                              {indentPx > 0 && (
                                <span
                                  aria-hidden="true"
                                  className="mt-1 font-mono text-xs text-sl-subtle"
                                >
                                  └
                                </span>
                              )}
                              <div className="min-w-0">
                                <div className="font-medium text-sl-heading">{space.name}</div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-sl-subtle">
                                  <span>{formatSpaceKind(space.kind, locale)}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono">{space.slug}</span>
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3.5 align-middle text-xs whitespace-nowrap">
                            {isOwnPool ? (
                              <span className="font-medium text-sl-primary">{t.poolModeOwn}</span>
                            ) : (
                              <div>
                                <div className="text-sl-muted">{t.poolModeInherit}</div>
                                {inheritedName && (
                                  <div className="mt-0.5 max-w-[160px] truncate text-[11px] text-sl-subtle">
                                    {inheritedName}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 align-middle font-mono text-xs text-sl-muted whitespace-nowrap">
                            <div>{space.nodeId}</div>
                            {space.istByoNode && (
                              <div className="mt-0.5 text-[11px] text-sl-accent">BYO</div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-right align-middle font-mono text-xs tabular-nums text-sl-heading whitespace-nowrap">
                            {formatBytes(space.usedBytes, locale)}
                          </td>

                          <td className="min-w-[180px] px-4 py-3.5 align-middle">
                            {hasFiniteQuota && space.quotaBytes! > 0 ? (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                                  <span className="text-sl-primary">
                                    {formatBytes(space.quotaBytes!, locale)}
                                  </span>
                                  <span className="text-sl-muted">
                                    {pct !== null ? `${pct.toFixed(1)} %` : '—'} · Soft{' '}
                                    {space.softLimitPercent}%
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-sl-canvas">
                                  <div
                                    className={`h-full rounded-full transition-all ${barColor}`}
                                    style={{ width: `${barWidth}%` }}
                                  />
                                </div>
                              </div>
                            ) : space.quotaBytes === 0 ? (
                              <span className="font-mono text-xs text-sl-warning-text">
                                {t.stateDisabled}
                              </span>
                            ) : (
                              <span className="font-mono text-xs text-sl-subtle">
                                {isUnlimited
                                  ? t.stateUnlimited
                                  : isOwnPool
                                    ? 'NULL'
                                    : t.childSpacesInheritedPool}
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
                              {isUnconfigured && !isReadOnlySpace && (
                                <button
                                  type="button"
                                  onClick={() => void handleApplyDefaultSingle(space)}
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
                                    scopeType: 'space',
                                    id: space.id,
                                    label: space.name,
                                    subtitle: `${formatSpaceKind(space.kind, locale)} · ${space.slug}`,
                                    nodeId: space.nodeId,
                                    quotaBytes: space.quotaBytes,
                                    usedBytes: space.usedBytes,
                                    softLimitPercent: space.softLimitPercent,
                                    explicitUnlimited: space.explicitUnlimited,
                                    allowZero: !isOwnPool,
                                  })
                                }
                                disabled={isBusy || isReadOnlySpace}
                                className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-45"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                                <span>{t.actionQuota}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleReconcileSpace(space)}
                                disabled={isBusy}
                                className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-45"
                              >
                                <Scale className="h-3.5 w-3.5" />
                                <span>{isBusy ? t.reconciling : t.actionReconcile}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  openInspectModal({
                                    scopeType: 'space',
                                    id: space.id,
                                    label: space.name,
                                    readOnly: isReadOnlySpace,
                                  })
                                }
                                disabled={isBusy}
                                className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-45"
                              >
                                <HardDrive className="h-3.5 w-3.5" />
                                <span>{t.actionObjects}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setMigrateModalTarget({
                                    scopeType: 'space',
                                    id: space.id,
                                    label: space.name,
                                    nodeId: space.nodeId,
                                    usedBytes: space.usedBytes,
                                  })
                                }
                                disabled={isBusy || isReadOnlySpace}
                                className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-45"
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

              <section className="rounded-sl-lg border border-sl-border bg-sl-surface shadow-sl-surface">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-sl-border px-6 py-4">
                  <div className="flex flex-wrap items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas p-1">
                    {(
                      [
                        { id: 'all', label: t.filterAll, count: userFilterCounts.all },
                        { id: 'disabled', label: t.filterDisabled, count: userFilterCounts.disabled },
                        { id: 'warning', label: t.filterWarning, count: userFilterCounts.warning },
                        { id: 'hard_limit', label: t.filterHardLimit, count: userFilterCounts.hard_limit },
                        { id: 'unlimited', label: t.filterUnlimited, count: userFilterCounts.unlimited },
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
                          const hasFinitePositive =
                            typeof user.quotaBytes === 'number' && user.quotaBytes > 0;
                          const pct =
                            hasFinitePositive && user.quotaBytes
                              ? typeof user.auslastungProzent === 'number' &&
                                Number.isFinite(user.auslastungProzent)
                                ? Math.max(0, user.auslastungProzent)
                                : (user.usedBytes / user.quotaBytes) * 100
                              : null;
                          const barWidth =
                            pct !== null && Number.isFinite(pct)
                              ? Math.min(100, Math.max(0, pct))
                              : 0;
                          const barColor = user.hardLimitErreicht
                            ? 'bg-sl-danger'
                            : user.softLimitErreicht
                              ? 'bg-sl-accent'
                              : 'bg-sl-success';

                          const stateInfo = isDisabled
                            ? { label: t.stateDisabled, cls: 'text-sl-muted' }
                            : user.hardLimitErreicht
                              ? { label: t.stateHardLimit, cls: 'text-sl-danger-text' }
                              : user.softLimitErreicht
                                ? { label: t.stateWarning, cls: 'text-sl-warning-text' }
                                : isUnlimited
                                  ? { label: t.stateUnlimited, cls: 'text-sl-muted' }
                                  : { label: t.stateNormal, cls: 'text-sl-success-text' };

                          const isBusy = busyKey === `user:${user.uuid}`;

                          return (
                            <tr key={user.uuid} className="transition-colors hover:bg-sl-hover/40">
                              <td className="px-6 py-3.5 align-middle">
                                <div className="font-medium text-sl-heading">{user.vollerName}</div>
                                <div className="mt-0.5 font-mono text-xs text-sl-subtle">
                                  @{user.benutzername}
                                </div>
                              </td>

                              <td className="px-4 py-3.5 align-middle">
                                {activeSystemNodes.length > 1 && !user.istByoNode ? (
                                  <select
                                    aria-label={`${t.colNode} ${user.vollerName}`}
                                    value={user.nodeId}
                                    disabled={isBusy}
                                    onChange={(e) =>
                                      void handleAssignUserNode(user, e.target.value)
                                    }
                                    className="rounded-sl-sm border border-sl-border bg-sl-canvas px-2 py-1 font-mono text-xs text-sl-primary focus:border-sl-accent focus:outline-none"
                                  >
                                    {!activeSystemNodes.some(
                                      (n) => n.qualifiedNodeId === user.nodeId
                                    ) && <option value={user.nodeId}>{user.nodeId}</option>}
                                    {activeSystemNodes.map((n) => (
                                      <option key={n.qualifiedNodeId} value={n.qualifiedNodeId}>
                                        {n.qualifiedNodeId}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <div className="font-mono text-xs text-sl-muted whitespace-nowrap">
                                    <div>{user.nodeId}</div>
                                    {user.istByoNode && (
                                      <div className="mt-0.5 text-[11px] text-sl-accent">BYO</div>
                                    )}
                                  </div>
                                )}
                              </td>

                              <td className="px-4 py-3.5 text-right align-middle font-mono text-xs tabular-nums text-sl-heading whitespace-nowrap">
                                {formatBytes(user.usedBytes, locale)}
                              </td>

                              <td className="min-w-[180px] px-4 py-3.5 align-middle">
                                {hasFinitePositive ? (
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
                                    {isDisabled ? t.stateDisabled : t.stateUnlimited}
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
                                        label: user.vollerName,
                                        subtitle: `@${user.benutzername}`,
                                        nodeId: user.nodeId,
                                        quotaBytes: user.quotaBytes,
                                        usedBytes: user.usedBytes,
                                        softLimitPercent: user.softLimitPercent,
                                        explicitUnlimited: user.explicitUnlimited,
                                        allowZero: true,
                                      })
                                    }
                                    disabled={isBusy}
                                    className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-45"
                                  >
                                    <SlidersHorizontal className="h-3.5 w-3.5" />
                                    <span>{t.actionQuota}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => void handleReconcileUser(user)}
                                    disabled={isBusy}
                                    className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-45"
                                  >
                                    <Scale className="h-3.5 w-3.5" />
                                    <span>{isBusy ? t.reconciling : t.actionReconcile}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      openInspectModal({
                                        scopeType: 'user',
                                        id: user.uuid,
                                        label: user.vollerName,
                                        readOnly: false,
                                      })
                                    }
                                    disabled={isBusy}
                                    className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-45"
                                  >
                                    <HardDrive className="h-3.5 w-3.5" />
                                    <span>{t.actionObjects}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      setMigrateModalTarget({
                                        scopeType: 'user',
                                        id: user.uuid,
                                        label: user.vollerName,
                                        nodeId: user.nodeId,
                                        usedBytes: user.usedBytes,
                                      })
                                    }
                                    disabled={isBusy}
                                    className="inline-flex items-center gap-1 rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-45"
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

      {/* Quota Modal */}
      {quotaModalTarget && (
        <QuotaModal
          target={quotaModalTarget}
          defaultQuotaBytes={policy?.defaultQuotaBytes ?? DEFAULT_QUOTA_BYTES}
          defaultSoftLimitPercent={policy?.defaultSoftLimitPercent ?? 90}
          locale={locale}
          onClose={() => setQuotaModalTarget(null)}
          onSave={(input) => handleSaveQuotaModal(quotaModalTarget, input)}
        />
      )}

      {/* Full Pool Migration Modal */}
      {migrateModalTarget && (
        <MigrationModal
          target={migrateModalTarget}
          drivers={drivers}
          locale={locale}
          onClose={() => {
            setMigrateModalTarget(null);
            void loadAll();
            if (onContextRefresh) void onContextRefresh();
          }}
          onMigrate={({ targetQualifiedNodeId, cleanupDelayMinutes }) =>
            migrateModalTarget.scopeType === 'user'
              ? api.migrateUserNode(
                  migrateModalTarget.id,
                  targetQualifiedNodeId,
                  cleanupDelayMinutes
                )
              : api.migrateSpaceNode(
                  migrateModalTarget.id,
                  targetQualifiedNodeId,
                  cleanupDelayMinutes
                )
          }
        />
      )}

      {/* Object Locations & Fine-Grained Migration Modal (Sysadmin) */}
      {inspectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-sl-overlay p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspect-locations-title"
        >
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-sl-lg border border-sl-border-strong bg-sl-surface text-sl-primary shadow-sl-popover">
            <div className="flex items-start justify-between gap-4 border-b border-sl-border px-6 py-4">
              <div className="min-w-0">
                <h3
                  id="inspect-locations-title"
                  className="text-lg font-semibold text-sl-heading"
                >
                  {t.locationsTitle} · {inspectTarget.label}
                </h3>
                <p className="mt-1 font-mono text-xs text-sl-muted">
                  {inspectTarget.scopeType}:{inspectTarget.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                aria-label={t.close}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sl-md border border-sl-border bg-sl-elevated text-sl-muted transition-colors hover:border-sl-border-strong hover:text-sl-heading"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto">
              <ScopeLocationsExplorer
                scopeLabel={inspectTarget.label}
                locations={inspectData?.locations ?? []}
                pools={inspectData?.pools ?? []}
                loading={inspectLoading}
                readOnly={inspectTarget.readOnly}
                locale={locale}
                onMigrateObjects={(params) =>
                  inspectTarget.scopeType === 'user'
                    ? api.migrateUserObjects(inspectTarget.id, params)
                    : api.migrateSpaceObjects(inspectTarget.id, params)
                }
                onAfterMigrate={async () => {
                  await loadInspectLocations(inspectTarget);
                  await loadAll();
                  if (onContextRefresh) await onContextRefresh();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
