import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  Database,
  Play,
  RefreshCw,
  Server,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatBytes, formatDateTime, getWoerterbuch } from '../i18n/woerterbuch';
import type { StorageApiClient } from '../services/apiClient';
import type {
  CleanupQueueEntryDTO,
  DriverNodeHealthDTO,
  DriversOverviewResponseDTO,
  PluginStatusDTO,
  StorageJobRunDTO,
} from '../types/storage';

export interface StorageOverviewPanelProps {
  api: StorageApiClient;
  locale: UnterstuetzteSprache;
  onContextRefresh?: () => Promise<void>;
}

export function StorageOverviewPanel({
  api,
  locale,
  onContextRefresh,
}: StorageOverviewPanelProps) {
  const t = getWoerterbuch(locale);

  const [status, setStatus] = useState<PluginStatusDTO | null>(null);
  const [driversData, setDriversData] = useState<DriversOverviewResponseDTO | null>(null);
  const [cleanupEntries, setCleanupEntries] = useState<CleanupQueueEntryDTO[]>([]);
  const [cleanupDueCount, setCleanupDueCount] = useState(0);
  const [jobs, setJobs] = useState<StorageJobRunDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [healthByNode, setHealthByNode] = useState<Record<string, DriverNodeHealthDTO>>({});
  const [checkingNodeKey, setCheckingNodeKey] = useState<string | null>(null);
  const [settingDefaultKey, setSettingDefaultKey] = useState<string | null>(null);

  const [processingCleanup, setProcessingCleanup] = useState(false);
  const [confirmProcessAll, setConfirmProcessAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [statusRes, driversRes, cleanupRes, jobsRes] = await Promise.all([
        api.getStatus(),
        api.getDrivers(),
        api.listCleanupQueue(100),
        api.listJobs(25),
      ]);
      setStatus(statusRes);
      setDriversData(driversRes);
      setCleanupEntries(cleanupRes.entries);
      setCleanupDueCount(cleanupRes.dueCount);
      setJobs(jobsRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Laden fehlgeschlagen.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCheckHealth = async (driverId: string, nodeId: string, qualifiedNodeId: string) => {
    setCheckingNodeKey(qualifiedNodeId);
    setError(null);
    try {
      const result = await api.checkNodeHealth(driverId, nodeId);
      setHealthByNode((prev) => ({ ...prev, [qualifiedNodeId]: result }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Health-Check fehlgeschlagen.');
    } finally {
      setCheckingNodeKey(null);
    }
  };

  const handleSetDefaultNode = async (qualifiedNodeId: string) => {
    setSettingDefaultKey(qualifiedNodeId);
    setError(null);
    setFeedback(null);
    try {
      await api.updateQuotaPolicy({ defaultQualifiedNodeId: qualifiedNodeId });
      setFeedback(
        locale === 'en'
          ? `Default storage node set to ${qualifiedNodeId} and synced with Core.`
          : `Standard-Node auf ${qualifiedNodeId} gesetzt und mit Core synchronisiert.`
      );
      await loadAll();
      if (onContextRefresh) await onContextRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Standard-Node konnte nicht gesetzt werden.');
    } finally {
      setSettingDefaultKey(null);
    }
  };

  const handleProcessCleanup = async (includeScheduled: boolean) => {
    setProcessingCleanup(true);
    setConfirmProcessAll(false);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.processCleanupQueue(includeScheduled);
      setFeedback(
        locale === 'en'
          ? `Cleanup completed: ${res.deleted} of ${res.processed} deleted, ${res.rescheduled} rescheduled.`
          : `Cleanup-Lauf abgeschlossen: ${res.deleted} von ${res.processed} gelöscht, ${res.rescheduled} erneut eingeplant.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cleanup-Verarbeitung fehlgeschlagen.');
    } finally {
      setProcessingCleanup(false);
    }
  };

  const handleRemoveCleanupEntry = async (id: number) => {
    setError(null);
    setConfirmDeleteId(null);
    try {
      await api.removeCleanupEntry(id);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eintrag konnte nicht entfernt werden.');
    }
  };

  const drivers = driversData?.drivers ?? [];
  const allNodes = driversData?.nodes ?? [];
  const configuredDefaultNodeId =
    driversData?.defaultQualifiedNodeId ?? status?.defaultQualifiedNodeId ?? null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-sl-heading">
            {t.overviewTitle}
          </h1>
          <p className="mt-1.5 text-sm text-sl-muted">{t.overviewSubtitle}</p>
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

      {/* KPI Strip */}
      <section className="grid grid-cols-2 divide-y divide-sl-border rounded-sl-lg border border-sl-border bg-sl-surface sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-xs text-sl-muted">{t.kpiDrivers}</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-sl-heading">
            {status ? status.registeredDriverCount : '—'}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-sl-muted">{t.kpiActiveNodes}</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-sl-heading">
            {status ? `${status.activeNodeCount} / ${status.registeredNodeCount}` : '—'}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-sl-muted">{t.kpiCleanupDue}</div>
          <div
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              cleanupDueCount > 0 ? 'text-sl-warning-text' : 'text-sl-heading'
            }`}
          >
            {status ? `${cleanupDueCount} / ${cleanupEntries.length}` : '—'}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-sl-muted">{t.kpiDefaultQuota}</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-sl-heading">
            {status ? formatBytes(status.defaultQuotaBytes, locale) : '—'}
          </div>
        </div>
      </section>

      {/* Capabilities Status Bar */}
      {status && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-sl-border py-3 text-xs text-sl-muted">
          <span className="font-medium text-sl-heading">{t.capabilitiesTitle}</span>
          {status.capabilities.map((cap) => (
            <span key={cap.capability} className="inline-flex items-center gap-1.5">
              <span className="font-mono text-sl-primary">{cap.capability}</span>
              <span aria-hidden="true">·</span>
              <span className={cap.approved ? 'text-sl-success-text' : 'text-sl-warning-text'}>
                {cap.approved ? t.capabilityApproved : t.capabilityPending}
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Section 1: Registrierte Storage-Driver-Plugins */}
      <section className="rounded-sl-lg border border-sl-border bg-sl-surface">
        <div className="border-b border-sl-border px-6 py-4">
          <h2 className="text-base font-semibold text-sl-heading">{t.driversSectionTitle}</h2>
          <p className="mt-1 text-xs text-sl-muted">{t.driversSectionDesc}</p>
        </div>

        {loading && !driversData ? (
          <div className="px-6 py-8 text-sm text-sl-muted">{t.loading}</div>
        ) : drivers.length === 0 ? (
          <div className="px-6 py-8">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-sl-warning-text" />
              <div className="max-w-2xl space-y-2">
                <h3 className="text-sm font-semibold text-sl-heading">{t.noDriversTitle}</h3>
                <p className="text-sm leading-relaxed text-sl-muted">{t.noDriversBody}</p>
                <p className="text-xs leading-relaxed text-sl-warning-text">{t.noDriversHint}</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-sl-border">
            {drivers.map((driver) => (
              <div
                key={driver.driverId}
                className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Database className="h-4 w-4 shrink-0 text-sl-accent" />
                    <span className="text-sm font-semibold text-sl-heading">{driver.label}</span>
                    <span className="text-xs text-sl-subtle" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-xs text-sl-muted">
                      driverId: {driver.driverId}
                    </span>
                    <span className="text-xs text-sl-subtle" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-xs text-sl-muted">
                      plugin: {driver.pluginId}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-sl-muted">
                    <span>
                      {t.driverCapabilityPresign}:{' '}
                      <strong
                        className={
                          driver.capabilities.directPresignedUrls
                            ? 'font-medium text-sl-success-text'
                            : 'font-medium text-sl-subtle'
                        }
                      >
                        {driver.capabilities.directPresignedUrls ? t.supported : t.unsupported}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t.driverCapabilityMultipart}:{' '}
                      <strong
                        className={
                          driver.capabilities.multipartUpload
                            ? 'font-medium text-sl-success-text'
                            : 'font-medium text-sl-subtle'
                        }
                      >
                        {driver.capabilities.multipartUpload ? t.supported : t.unsupported}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t.driverCapabilitySelfService}:{' '}
                      <strong
                        className={
                          driver.supportsSelfService
                            ? 'font-medium text-sl-success-text'
                            : 'font-medium text-sl-subtle'
                        }
                      >
                        {driver.supportsSelfService ? t.supported : t.unsupported}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {driver.nodes.length} {driver.nodes.length === 1 ? 'Node' : 'Nodes'}
                    </span>
                  </div>
                  {driver.error && (
                    <div className="text-xs text-sl-danger-text">{driver.error}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Aggregierte Nodes über alle Driver */}
      <section className="rounded-sl-lg border border-sl-border bg-sl-surface">
        <div className="border-b border-sl-border px-6 py-4">
          <h2 className="text-base font-semibold text-sl-heading">{t.nodesSectionTitle}</h2>
          <p className="mt-1 text-xs text-sl-muted">{t.nodesSectionDesc}</p>
        </div>

        {allNodes.length === 0 ? (
          <div className="px-6 py-8 text-sm text-sl-muted">{t.noNodesYet}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-sl-border text-xs font-medium text-sl-muted">
                  <th className="px-6 py-3 font-medium">Node</th>
                  <th className="px-4 py-3 font-medium">Driver & Ziel</th>
                  <th className="px-4 py-3 font-medium">{t.colResult}</th>
                  <th className="px-4 py-3 font-medium">Health</th>
                  <th className="px-6 py-3 text-right font-medium">{t.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sl-border">
                {allNodes.map((node) => {
                  const isSystemNode = !node.ownerScope || node.ownerScope === 'system';
                  const isConfiguredDefault =
                    isSystemNode &&
                    (configuredDefaultNodeId === node.qualifiedNodeId ||
                      (!configuredDefaultNodeId && node.isDefault));
                  const health = healthByNode[node.qualifiedNodeId];
                  const isChecking = checkingNodeKey === node.qualifiedNodeId;
                  const isSettingDefault = settingDefaultKey === node.qualifiedNodeId;

                  const statusLabel =
                    node.status === 'ACTIVE'
                      ? t.statusActive
                      : node.status === 'DRAINING'
                        ? t.statusDraining
                        : t.statusReadonly;
                  const statusTone =
                    node.status === 'ACTIVE'
                      ? 'text-sl-success-text'
                      : node.status === 'DRAINING'
                        ? 'text-sl-warning-text'
                        : 'text-sl-danger-text';

                  return (
                    <tr
                      key={node.qualifiedNodeId}
                      className="transition-colors hover:bg-sl-hover/40"
                    >
                      <td className="px-6 py-3.5 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <Server className="h-3.5 w-3.5 shrink-0 text-sl-muted" />
                          <span className="font-medium text-sl-heading">{node.label}</span>
                          {isConfiguredDefault && (
                            <span className="text-xs font-medium text-sl-accent">
                              · {t.defaultNodeBadge}
                            </span>
                          )}
                          {!isSystemNode && (
                            <span className="font-mono text-xs text-sl-muted">
                              · {t.nodeScopeByoPrefix} ({node.ownerScope})
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-sl-muted">
                          {node.qualifiedNodeId}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs text-sl-muted">
                        <div className="font-mono text-sl-primary">{node.driverId}</div>
                        <div className="mt-0.5 max-w-xs truncate">
                          {[node.bucket, node.region, node.endpoint].filter(Boolean).join(' · ') ||
                            '—'}
                        </div>
                      </td>

                      <td className={`px-4 py-3.5 align-top text-xs font-medium ${statusTone}`}>
                        {statusLabel}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs">
                        {health ? (
                          <div>
                            <div
                              className={
                                health.ok
                                  ? 'font-medium text-sl-success-text'
                                  : 'font-medium text-sl-danger-text'
                              }
                            >
                              {health.ok ? t.healthOk : t.healthFailed}
                              {health.latencyMs !== undefined && (
                                <span className="ml-1.5 font-mono tabular-nums text-sl-muted">
                                  · {health.latencyMs} ms
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 max-w-xs truncate text-sl-muted">
                              {health.nachricht}
                            </div>
                          </div>
                        ) : (
                          <span className="text-sl-subtle">—</span>
                        )}
                      </td>

                      <td className="px-6 py-3.5 text-right align-top">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleCheckHealth(
                                node.driverId,
                                node.nodeId,
                                node.qualifiedNodeId
                              )
                            }
                            disabled={isChecking}
                            className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border bg-sl-canvas px-3 py-1.5 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-50"
                          >
                            <Activity className="h-3.5 w-3.5" />
                            <span>{isChecking ? t.checkingHealth : t.checkHealth}</span>
                          </button>

                          {isSystemNode && !isConfiguredDefault && node.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => void handleSetDefaultNode(node.qualifiedNodeId)}
                              disabled={isSettingDefault}
                              className="inline-flex items-center gap-1.5 rounded-sl-md border border-sl-border-strong bg-sl-elevated px-3 py-1.5 text-xs font-medium text-sl-heading whitespace-nowrap transition-colors hover:border-sl-accent disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>
                                {isSettingDefault ? t.settingDefaultNode : t.setAsDefaultNode}
                              </span>
                            </button>
                          )}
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

      {/* Section 3: Zentrale Cleanup-Queue */}
      <section className="rounded-sl-lg border border-sl-border bg-sl-surface">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-sl-border px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-sl-heading">{t.cleanupSectionTitle}</h2>
            <p className="mt-1 text-xs text-sl-muted">{t.cleanupSectionDesc}</p>
          </div>
          {cleanupEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleProcessCleanup(false)}
                disabled={processingCleanup || cleanupDueCount === 0}
                className="inline-flex items-center gap-1.5 rounded-sl-md bg-sl-accent px-3.5 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-45"
              >
                <Play className="h-3.5 w-3.5" />
                <span>
                  {processingCleanup
                    ? t.processing
                    : `${t.processDue} (${cleanupDueCount})`}
                </span>
              </button>

              {confirmProcessAll ? (
                <div className="inline-flex items-center gap-2 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-1.5 text-xs">
                  <span className="text-sl-warning-text">{t.confirmProcessAll}</span>
                  <button
                    type="button"
                    onClick={() => void handleProcessCleanup(true)}
                    className="rounded-sl-sm bg-sl-accent px-2.5 py-1 font-semibold text-sl-accent-contrast whitespace-nowrap"
                  >
                    {t.confirm}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmProcessAll(false)}
                    className="rounded-sl-sm border border-sl-border px-2.5 py-1 text-sl-muted hover:text-sl-heading whitespace-nowrap"
                  >
                    {t.cancel}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmProcessAll(true)}
                  disabled={processingCleanup}
                  className="rounded-sl-md border border-sl-border bg-sl-canvas px-3.5 py-2 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading disabled:opacity-45"
                >
                  {t.processAll}
                </button>
              )}
            </div>
          )}
        </div>

        {cleanupEntries.length === 0 ? (
          <div className="px-6 py-6 text-sm text-sl-muted">{t.cleanupEmpty}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-sl-border text-xs font-medium text-sl-muted">
                  <th className="px-6 py-3 font-medium">{t.colDriverNode}</th>
                  <th className="px-4 py-3 font-medium">{t.colObjectKey}</th>
                  <th className="px-4 py-3 text-right font-medium">{t.colAttempts}</th>
                  <th className="px-4 py-3 font-medium">{t.colNextRetry}</th>
                  <th className="px-4 py-3 font-medium">{t.colLastError}</th>
                  <th className="px-6 py-3 text-right font-medium">{t.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sl-border">
                {cleanupEntries.map((entry) => {
                  const isDue = new Date(entry.nextRetryAt).getTime() <= Date.now();
                  return (
                    <tr key={entry.id} className="transition-colors hover:bg-sl-hover/40">
                      <td className="px-6 py-3 font-mono text-xs text-sl-heading whitespace-nowrap">
                        {entry.qualifiedNodeId}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 font-mono text-xs text-sl-primary">
                        {entry.objectKey}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-sl-muted">
                        {entry.attempts}
                      </td>
                      <td
                        className={`px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap ${
                          isDue ? 'text-sl-warning-text' : 'text-sl-muted'
                        }`}
                      >
                        {formatDateTime(entry.nextRetryAt, locale)}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-xs text-sl-danger-text">
                        {entry.lastError ?? <span className="text-sl-subtle">—</span>}
                      </td>
                      <td className="px-6 py-3 text-right whitespace-nowrap">
                        {confirmDeleteId === entry.id ? (
                          <div className="inline-flex items-center gap-1.5 text-xs">
                            <button
                              type="button"
                              onClick={() => void handleRemoveCleanupEntry(entry.id)}
                              className="rounded-sl-sm bg-sl-danger px-2.5 py-1 font-medium text-white whitespace-nowrap"
                            >
                              {t.confirm}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-sl-sm border border-sl-border px-2.5 py-1 text-sl-muted hover:text-sl-heading whitespace-nowrap"
                            >
                              {t.cancel}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(entry.id)}
                            aria-label={`${t.deleteAction} ${entry.objectKey}`}
                            className="inline-flex items-center gap-1 rounded-sl-sm border border-sl-border bg-sl-canvas px-2.5 py-1 text-xs text-sl-muted transition-colors hover:border-sl-danger hover:text-sl-danger-text whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{t.deleteAction}</span>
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

      {/* Section 4: Job-Verlauf */}
      <section className="rounded-sl-lg border border-sl-border bg-sl-surface">
        <div className="border-b border-sl-border px-6 py-4">
          <h2 className="text-base font-semibold text-sl-heading">{t.jobsSectionTitle}</h2>
          <p className="mt-1 text-xs text-sl-muted">{t.jobsSectionDesc}</p>
        </div>

        {jobs.length === 0 ? (
          <div className="px-6 py-6 text-sm text-sl-muted">{t.jobsEmpty}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-sl-border text-xs font-medium text-sl-muted">
                  <th className="px-6 py-3 font-medium">{t.colJobType}</th>
                  <th className="px-4 py-3 font-medium">{t.colScope}</th>
                  <th className="px-4 py-3 font-medium">{t.colRoute}</th>
                  <th className="px-4 py-3 font-medium">{t.colResult}</th>
                  <th className="px-4 py-3 text-right font-medium">{t.colProcessed}</th>
                  <th className="px-6 py-3 text-right font-medium">{t.colTime}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sl-border">
                {jobs.map((job) => {
                  const typeLabel =
                    job.jobType === 'RECONCILE'
                      ? t.jobReconcile
                      : job.jobType === 'MIGRATE'
                        ? t.jobMigrate
                        : job.jobType === 'MIGRATE_OBJECTS'
                          ? t.jobMigrateObjects
                          : job.jobType === 'COPY_OBJECTS'
                            ? t.jobCopyObjects
                            : t.jobCleanup;

                  const scopeRaw = job.ownerScope ?? (job.spaceId ? `space:${job.spaceId}` : null);
                  const scopeDisplay = scopeRaw?.startsWith('user:')
                    ? { kind: t.scopeUserLabel, target: scopeRaw.slice('user:'.length) }
                    : scopeRaw?.startsWith('space:')
                      ? { kind: t.scopeSpaceLabel, target: scopeRaw.slice('space:'.length) }
                      : scopeRaw
                        ? { kind: '', target: scopeRaw }
                        : null;

                  return (
                    <tr key={job.id} className="transition-colors hover:bg-sl-hover/40">
                      <td className="px-6 py-3 align-top">
                        <div className="text-xs font-medium text-sl-heading">{typeLabel}</div>
                        <div className="mt-0.5 max-w-md truncate text-xs text-sl-muted">
                          {job.summary}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top text-xs whitespace-nowrap">
                        {scopeDisplay ? (
                          <div>
                            {scopeDisplay.kind && (
                              <span className="text-sl-muted">{scopeDisplay.kind} · </span>
                            )}
                            <span className="font-mono text-sl-primary">{scopeDisplay.target}</span>
                          </div>
                        ) : (
                          <span className="text-sl-subtle">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-xs text-sl-muted whitespace-nowrap">
                        {job.sourceQualifiedNodeId && job.targetQualifiedNodeId ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span>{job.sourceQualifiedNodeId}</span>
                            <ArrowRight className="h-3 w-3 text-sl-accent" />
                            <span className="text-sl-primary">{job.targetQualifiedNodeId}</span>
                          </span>
                        ) : (
                          job.targetQualifiedNodeId ?? job.sourceQualifiedNodeId ?? '—'
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 align-top text-xs font-medium whitespace-nowrap ${
                          job.status === 'SUCCEEDED'
                            ? 'text-sl-success-text'
                            : 'text-sl-danger-text'
                        }`}
                      >
                        {job.status === 'SUCCEEDED' ? t.jobSucceeded : t.jobFailed}
                      </td>
                      <td className="px-4 py-3 text-right align-top font-mono text-xs tabular-nums text-sl-primary whitespace-nowrap">
                        {job.objectsProcessed} · {formatBytes(job.bytesProcessed, locale)}
                      </td>
                      <td className="px-6 py-3 text-right align-top font-mono text-xs tabular-nums text-sl-muted whitespace-nowrap">
                        {formatDateTime(job.createdAt, locale)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
