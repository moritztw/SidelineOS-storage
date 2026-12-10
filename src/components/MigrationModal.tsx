import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import { ArrowRight, CheckCircle2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatBytes, getWoerterbuch } from '../i18n/woerterbuch';
import { parseQualifiedNodeId } from '../services/driverContract';
import type {
  DriverOverviewDTO,
  MigrateScopeNodeResult,
  StorageOwnerScopeType,
} from '../types/storage';

const DELAY_PRESETS = [
  { label: '0 min', value: 0 },
  { label: '60 min', value: 60 },
  { label: '24 h', value: 1440 },
];

export interface MigrationModalTarget {
  scopeType: StorageOwnerScopeType;
  id: string;
  label: string;
  nodeId: string;
  usedBytes: number;
}

export interface MigrationModalProps {
  target: MigrationModalTarget;
  drivers: DriverOverviewDTO[];
  locale: UnterstuetzteSprache;
  onClose: () => void;
  onMigrate: (params: {
    targetQualifiedNodeId: string;
    cleanupDelayMinutes: number;
  }) => Promise<MigrateScopeNodeResult>;
}

export function MigrationModal({
  target,
  drivers,
  locale,
  onClose,
  onMigrate,
}: MigrationModalProps) {
  const t = getWoerterbuch(locale);
  const isUserScope = target.scopeType === 'user';

  const targetOwnerScope = `${target.scopeType}:${target.id}`;

  const selectableNodes = useMemo(() => {
    const list: Array<{
      driverId: string;
      driverLabel: string;
      qualifiedNodeId: string;
      nodeLabel: string;
      status: string;
      selectable: boolean;
    }> = [];

    for (const driver of drivers) {
      for (const node of driver.nodes) {
        const allowedForTarget =
          !node.ownerScope ||
          node.ownerScope === 'system' ||
          node.ownerScope === targetOwnerScope;
        if (!allowedForTarget) continue;
        const isSame =
          node.qualifiedNodeId === target.nodeId || node.nodeId === target.nodeId;
        list.push({
          driverId: driver.driverId,
          driverLabel: driver.label,
          qualifiedNodeId: node.qualifiedNodeId,
          nodeLabel: node.label,
          status: node.status,
          selectable: node.status === 'ACTIVE' && !isSame,
        });
      }
    }
    return list;
  }, [drivers, target.nodeId, targetOwnerScope]);

  const firstSelectable = selectableNodes.find((n) => n.selectable)?.qualifiedNodeId ?? '';
  const [targetQualifiedNodeId, setTargetQualifiedNodeId] = useState<string>(firstSelectable);
  const [cleanupDelayMinutes, setCleanupDelayMinutes] = useState<string>('60');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MigrateScopeNodeResult | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !running) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, running]);

  const sourceParsed = parseQualifiedNodeId(target.nodeId);
  const targetParsed = parseQualifiedNodeId(targetQualifiedNodeId);
  const isCrossDriver = Boolean(
    targetParsed.driverId &&
      sourceParsed.driverId &&
      sourceParsed.driverId !== targetParsed.driverId
  );

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!targetQualifiedNodeId) {
      setError(t.migrationNoTargetNodes);
      return;
    }

    const parsedDelay = Number(cleanupDelayMinutes);
    if (!Number.isInteger(parsedDelay) || parsedDelay < 0 || parsedDelay > 43200) {
      setError(
        locale === 'en'
          ? 'Cleanup delay must be an integer between 0 and 43,200 minutes.'
          : 'Das Cleanup-Delay muss eine ganze Zahl zwischen 0 und 43.200 Minuten sein.'
      );
      return;
    }

    setRunning(true);
    try {
      const migrationResult = await onMigrate({
        targetQualifiedNodeId,
        cleanupDelayMinutes: parsedDelay,
      });
      setResult(migrationResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Migration fehlgeschlagen.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-sl-overlay p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="migration-modal-title"
    >
      <div className="w-full max-w-2xl rounded-sl-lg border border-sl-border-strong bg-sl-surface text-sl-primary shadow-sl-popover">
        <div className="flex items-start justify-between gap-4 border-b border-sl-border px-6 py-4">
          <div className="min-w-0">
            <h3 id="migration-modal-title" className="text-lg font-semibold text-sl-heading">
              {isUserScope ? t.migrationModalUserTitle : t.migrationModalTitle}
            </h3>
            <p className="mt-1 text-xs text-sl-muted">
              <span>{target.label}</span>
              <span className="mx-1.5" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums">{formatBytes(target.usedBytes, locale)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={running}
            aria-label={t.close}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sl-md border border-sl-border bg-sl-elevated text-sl-muted transition-colors hover:border-sl-border-strong hover:text-sl-heading"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {result ? (
          <div className="space-y-5 px-6 py-5">
            <div className="flex items-start gap-3 rounded-sl-md border border-sl-border-strong bg-sl-canvas p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-sl-success-text" />
              <div className="min-w-0 space-y-1">
                <div className="text-sm font-semibold text-sl-heading">{t.migrationDoneTitle}</div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-sl-muted">
                  <span>{result.sourceQualifiedNodeId}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-sl-accent" />
                  <span className="text-sl-heading">{result.targetQualifiedNodeId}</span>
                  {result.crossDriver && (
                    <span className="text-sl-accent">· Cross-Driver</span>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-sl-border pt-4">
              <div>
                <div className="text-xs text-sl-subtle">{t.colProcessed}</div>
                <div className="mt-1 font-mono text-sm font-medium tabular-nums text-sl-heading">
                  {result.objectsMigrated} · {formatBytes(result.bytesMigrated, locale)}
                </div>
              </div>
              <div>
                <div className="text-xs text-sl-subtle">Cleanup-Queue</div>
                <div className="mt-1 font-mono text-sm font-medium tabular-nums text-sl-primary">
                  {result.cleanupScheduledCount} ({result.cleanupDelayMinutes} min)
                </div>
              </div>
              <div>
                <div className="text-xs text-sl-subtle">{t.colNode}</div>
                <div className="mt-1 font-mono text-sm font-medium text-sl-success-text">
                  {result.targetQualifiedNodeId}
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-sl-border pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-sl-md bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover"
              >
                {t.close}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
            {/* Quelle -> Ziel */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="text-xs text-sl-muted">{t.migrationSourceLabel}</div>
                <div className="mt-1.5 rounded-sl-md border border-sl-border bg-sl-canvas px-3.5 py-2.5 font-mono text-sm text-sl-heading">
                  {target.nodeId}
                </div>
              </div>

              <div>
                <label
                  htmlFor="migration-target-node"
                  className="block text-xs text-sl-muted"
                >
                  {t.migrationTargetLabel}
                </label>
                <select
                  id="migration-target-node"
                  value={targetQualifiedNodeId}
                  onChange={(e) => setTargetQualifiedNodeId(e.target.value)}
                  disabled={selectableNodes.every((n) => !n.selectable)}
                  className="mt-1.5 w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3.5 py-2.5 font-mono text-sm text-sl-heading focus:border-sl-accent focus:outline-none disabled:opacity-50"
                >
                  {selectableNodes.every((n) => !n.selectable) && (
                    <option value="">{t.migrationNoTargetNodes}</option>
                  )}
                  {drivers.map((driver) => {
                    const visibleNodes = driver.nodes.filter(
                      (node) =>
                        !node.ownerScope ||
                        node.ownerScope === 'system' ||
                        node.ownerScope === targetOwnerScope
                    );
                    if (visibleNodes.length === 0) return null;
                    return (
                      <optgroup
                        key={driver.driverId}
                        label={`${driver.label} (${driver.driverId})`}
                      >
                        {visibleNodes.map((node) => {
                          const isSame =
                            node.qualifiedNodeId === target.nodeId || node.nodeId === target.nodeId;
                          const disabled = node.status !== 'ACTIVE' || isSame;
                          const suffix = isSame
                            ? ' (aktuell)'
                            : node.status !== 'ACTIVE'
                              ? ` (${node.status})`
                              : '';
                          return (
                            <option
                              key={node.qualifiedNodeId}
                              value={node.qualifiedNodeId}
                              disabled={disabled}
                            >
                              {node.qualifiedNodeId} — {node.label}
                              {suffix}
                            </option>
                          );
                        })}
                      </optgroup>
                    );
                  })}
                </select>
              </div>
            </div>

            {isCrossDriver && (
              <div className="rounded-sl-md border border-sl-border-strong bg-sl-elevated px-4 py-3 text-xs text-sl-warning-text">
                {t.migrationCrossDriverNotice}
              </div>
            )}

            {/* Cleanup-Delay */}
            <div className="space-y-2 border-t border-sl-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="migration-cleanup-delay"
                  className="text-sm font-medium text-sl-heading"
                >
                  {t.migrationCleanupDelayLabel}
                </label>
                <div className="flex items-center gap-1.5">
                  {DELAY_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setCleanupDelayMinutes(String(preset.value))}
                      className={`rounded-sl-sm border px-2.5 py-1 font-mono text-xs whitespace-nowrap transition-colors ${
                        cleanupDelayMinutes === String(preset.value)
                          ? 'border-sl-accent bg-sl-elevated text-sl-accent'
                          : 'border-sl-border bg-sl-canvas text-sl-muted hover:border-sl-border-strong hover:text-sl-heading'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="migration-cleanup-delay"
                type="number"
                min={0}
                max={43200}
                step={1}
                value={cleanupDelayMinutes}
                onChange={(e) => setCleanupDelayMinutes(e.target.value)}
                className="w-40 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 font-mono text-sm tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
              />
              <p className="text-xs text-sl-muted">{t.migrationCleanupDelayHint}</p>
            </div>

            {/* Verifikations-Zusammenfassung */}
            <div className="border-t border-sl-border pt-4">
              <div className="text-xs font-medium text-sl-heading">
                {t.migrationPipelineTitle}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-sl-muted">
                {isUserScope ? t.migrationPipelineUserSummary : t.migrationPipelineSummary}
              </p>
            </div>

            {error && (
              <div className="rounded-sl-md border border-sl-danger bg-sl-canvas px-4 py-2.5 text-xs text-sl-danger-text">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-sl-border pt-4">
              <button
                type="button"
                onClick={onClose}
                disabled={running}
                className="rounded-sl-md border border-sl-border bg-sl-elevated px-4 py-2 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={running || !targetQualifiedNodeId}
                className="rounded-sl-md bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
              >
                {running ? t.migrationRunning : t.migrationStart}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
