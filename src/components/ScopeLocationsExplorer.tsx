import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import { ArrowRightLeft, Layers, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBytes, formatPoolKind, getWoerterbuch } from '../i18n/woerterbuch';
import type {
  MigrateScopeObjectsResult,
  ObjectLocationDTO,
  ScopePoolSummaryDTO,
} from '../types/storage';
import { ObjectMigrationModal } from './ObjectMigrationModal';

export interface ScopeLocationsExplorerProps {
  scopeLabel: string;
  locations: ObjectLocationDTO[];
  pools: ScopePoolSummaryDTO[];
  loading?: boolean;
  readOnly?: boolean;
  locale: UnterstuetzteSprache;
  onMigrateObjects: (params: {
    objectKeys: string[];
    targetNodeId: string;
    cleanupDelayMinutes: number;
  }) => Promise<MigrateScopeObjectsResult>;
  onAfterMigrate?: () => Promise<void>;
}

export function ScopeLocationsExplorer({
  scopeLabel,
  locations,
  pools,
  loading = false,
  readOnly = false,
  locale,
  onMigrateObjects,
  onAfterMigrate,
}: ScopeLocationsExplorerProps) {
  const t = getWoerterbuch(locale);

  const [poolFilter, setPoolFilter] = useState<string>('all');
  const [pluginFilter, setPluginFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<string>>(new Set());
  const [migrationModalOpen, setMigrationModalOpen] = useState(false);

  const availablePlugins = useMemo(() => {
    const set = new Set<string>();
    for (const loc of locations) {
      if (loc.pluginId) set.add(loc.pluginId);
    }
    return Array.from(set).sort();
  }, [locations]);

  const entityCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const loc of locations) {
      if (loc.entityUri) {
        counts.set(loc.entityUri, (counts.get(loc.entityUri) ?? 0) + 1);
      }
    }
    return counts;
  }, [locations]);

  const filteredLocations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return locations.filter((loc) => {
      if (poolFilter !== 'all' && loc.qualifiedNodeId !== poolFilter) return false;
      if (pluginFilter !== 'all' && loc.pluginId !== pluginFilter) return false;
      if (!q) return true;
      return (
        loc.objectKey.toLowerCase().includes(q) ||
        (loc.pluginId ?? '').toLowerCase().includes(q) ||
        (loc.entityUri ?? '').toLowerCase().includes(q) ||
        loc.qualifiedNodeId.toLowerCase().includes(q) ||
        (loc.nodeLabel ?? '').toLowerCase().includes(q)
      );
    });
  }, [locations, poolFilter, pluginFilter, search]);

  const selectedObjects = useMemo(
    () => locations.filter((loc) => selectedKeys.has(loc.objectKey)),
    [locations, selectedKeys]
  );

  const selectedBytes = useMemo(
    () => selectedObjects.reduce((sum, loc) => sum + loc.sizeBytes, 0),
    [selectedObjects]
  );

  const allFilteredSelected =
    filteredLocations.length > 0 &&
    filteredLocations.every((loc) => selectedKeys.has(loc.objectKey));

  const activePoolsCount = useMemo(
    () => pools.filter((p) => p.status === 'ACTIVE').length,
    [pools]
  );

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAllFiltered = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const loc of filteredLocations) next.delete(loc.objectKey);
      } else {
        for (const loc of filteredLocations) next.add(loc.objectKey);
      }
      return next;
    });
  };

  const selectEntityGroup = (entityUri: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const loc of locations) {
        if (loc.entityUri === entityUri) {
          next.add(loc.objectKey);
        }
      }
      return next;
    });
  };

  const handleCloseModal = async () => {
    setMigrationModalOpen(false);
    setSelectedKeys(new Set());
    if (onAfterMigrate) {
      await onAfterMigrate();
    }
  };

  return (
    <div>
      {/* Filter- & Aktionsleiste */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sl-border px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-sl-subtle" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.locationsSearchPlaceholder}
              className="w-full rounded-sl-md border border-sl-border bg-sl-canvas py-1.5 pr-3 pl-9 text-xs text-sl-heading placeholder:text-sl-subtle focus:border-sl-accent focus:outline-none"
            />
          </div>

          <select
            aria-label={t.locationsAllPools}
            value={poolFilter}
            onChange={(e) => setPoolFilter(e.target.value)}
            className="rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
          >
            <option value="all">{t.locationsAllPools}</option>
            {pools.map((pool) => (
              <option key={pool.poolId} value={pool.qualifiedNodeId}>
                {pool.label} ({pool.qualifiedNodeId})
              </option>
            ))}
          </select>

          {availablePlugins.length > 0 && (
            <select
              aria-label={t.locationsAllPlugins}
              value={pluginFilter}
              onChange={(e) => setPluginFilter(e.target.value)}
              className="rounded-sl-md border border-sl-border bg-sl-canvas px-2.5 py-1.5 text-xs text-sl-heading focus:border-sl-accent focus:outline-none"
            >
              <option value="all">{t.locationsAllPlugins}</option>
              {availablePlugins.map((pluginId) => (
                <option key={pluginId} value={pluginId}>
                  {pluginId}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {selectedObjects.length > 0 && (
            <span className="font-mono text-xs tabular-nums text-sl-muted">
              {selectedObjects.length} {t.locationsSelectedCount} ·{' '}
              {formatBytes(selectedBytes, locale)}
            </span>
          )}
          <button
            type="button"
            disabled={
              readOnly || selectedObjects.length === 0 || activePoolsCount < 2
            }
            onClick={() => setMigrationModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-sl-md bg-sl-accent px-3.5 py-1.5 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-45"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            <span>{t.locationsMoveSelected}</span>
          </button>
        </div>
      </div>

      {/* Tabelle */}
      {loading ? (
        <div className="px-6 py-8 text-sm text-sl-muted">{t.loading}</div>
      ) : filteredLocations.length === 0 ? (
        <div className="px-6 py-8 text-sm text-sl-muted">{t.locationsEmpty}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-sl-border text-xs font-medium text-sl-muted">
                <th className="w-10 px-6 py-3">
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={allFilteredSelected}
                    onChange={toggleAllFiltered}
                    aria-label={t.filterAll}
                    className="h-3.5 w-3.5 rounded border-sl-border-strong bg-sl-canvas accent-sl-accent"
                  />
                </th>
                <th className="px-3 py-3 font-medium">{t.locationsColObject}</th>
                <th className="px-4 py-3 font-medium">{t.locationsColPluginEntity}</th>
                <th className="px-4 py-3 font-medium">{t.locationsColPoolNode}</th>
                <th className="px-6 py-3 text-right font-medium">{t.locationsColSize}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sl-border">
              {filteredLocations.map((loc) => {
                const checked = selectedKeys.has(loc.objectKey);
                const entitySize = loc.entityUri ? (entityCounts.get(loc.entityUri) ?? 1) : 0;
                const poolTone =
                  loc.poolKind === 'byo'
                    ? 'text-sl-accent'
                    : loc.poolKind === 'inherited'
                      ? 'text-sl-muted'
                      : 'text-sl-primary';

                return (
                  <tr
                    key={loc.objectKey}
                    className={`transition-colors hover:bg-sl-hover/40 ${
                      checked ? 'bg-sl-elevated/50' : ''
                    }`}
                  >
                    <td className="px-6 py-3 align-top">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={checked}
                        onChange={() => toggleKey(loc.objectKey)}
                        aria-label={loc.objectKey}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-sl-border-strong bg-sl-canvas accent-sl-accent"
                      />
                    </td>
                    <td className="max-w-md px-3 py-3 align-top">
                      <div className="truncate font-mono text-xs text-sl-heading" title={loc.objectKey}>
                        {loc.objectKey}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium text-sl-primary">
                          {loc.pluginId ?? '—'}
                        </span>
                        {loc.entityUri && (
                          <>
                            <span className="text-sl-subtle" aria-hidden="true">
                              ·
                            </span>
                            <span
                              className="max-w-[220px] truncate font-mono text-[11px] text-sl-muted"
                              title={loc.entityUri}
                            >
                              {loc.entityUri}
                            </span>
                            {entitySize > 1 && !readOnly && (
                              <button
                                type="button"
                                onClick={() => selectEntityGroup(loc.entityUri!)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-sl-accent hover:underline whitespace-nowrap"
                              >
                                <Layers className="h-3 w-3" />
                                <span>
                                  {t.locationsSelectEntity} ({entitySize})
                                </span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs whitespace-nowrap">
                      <div className="font-medium text-sl-heading">
                        {loc.nodeLabel ?? loc.qualifiedNodeId}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-sl-muted">
                        <span>{loc.qualifiedNodeId}</span>
                        <span aria-hidden="true">·</span>
                        <span className={poolTone}>{formatPoolKind(loc.poolKind, locale)}</span>
                      </div>
                    </td>
                    <td className="px-6 py-3 text-right align-top font-mono text-xs tabular-nums text-sl-heading whitespace-nowrap">
                      {formatBytes(loc.sizeBytes, locale)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {migrationModalOpen && selectedObjects.length > 0 && (
        <ObjectMigrationModal
          scopeLabel={scopeLabel}
          selectedObjects={selectedObjects}
          pools={pools}
          locale={locale}
          onClose={() => void handleCloseModal()}
          onMigrate={onMigrateObjects}
        />
      )}
    </div>
  );
}
