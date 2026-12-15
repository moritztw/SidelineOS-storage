import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import { ArrowRight, CheckCircle2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatBytes, formatPoolKind, getWoerterbuch } from '../i18n/woerterbuch';
import type {
  MigrateScopeObjectsResult,
  ObjectLocationDTO,
  ScopePoolSummaryDTO,
} from '../types/storage';

const DELAY_PRESETS = [
  { label: '0 min', value: 0 },
  { label: '60 min', value: 60 },
  { label: '24 h', value: 1440 },
];

export interface ObjectMigrationModalProps {
  scopeLabel: string;
  selectedObjects: ObjectLocationDTO[];
  pools: ScopePoolSummaryDTO[];
  locale: UnterstuetzteSprache;
  onClose: () => void;
  onMigrate: (params: {
    objectKeys: string[];
    targetNodeId: string;
    cleanupDelayMinutes: number;
  }) => Promise<MigrateScopeObjectsResult>;
}

export function ObjectMigrationModal({
  scopeLabel,
  selectedObjects,
  pools,
  locale,
  onClose,
  onMigrate,
}: ObjectMigrationModalProps) {
  const t = getWoerterbuch(locale);

  const activePools = useMemo(
    () => pools.filter((p) => p.status === 'ACTIVE'),
    [pools]
  );

  const sourceNodes = useMemo(
    () => new Set(selectedObjects.map((o) => o.qualifiedNodeId)),
    [selectedObjects]
  );

  // Bevorzuge einen Pool, auf dem noch nicht alle ausgewählten Objekte liegen
  const defaultTargetPool = useMemo(() => {
    const candidate = activePools.find(
      (p) => !(sourceNodes.size === 1 && sourceNodes.has(p.qualifiedNodeId))
    );
    return candidate?.qualifiedNodeId ?? '';
  }, [activePools, sourceNodes]);

  const [targetNodeId, setTargetNodeId] = useState<string>(defaultTargetPool);
  const [cleanupDelayMinutes, setCleanupDelayMinutes] = useState<string>('60');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MigrateScopeObjectsResult | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !running) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, running]);

  const targetPool = useMemo(
    () => activePools.find((p) => p.qualifiedNodeId === targetNodeId) ?? null,
    [activePools, targetNodeId]
  );

  // Live-Berechnung der System-Quota-Auswirkung (System <-> BYO)
  const preview = useMemo(() => {
    let movableCount = 0;
    let movableBytes = 0;
    let systemQuotaDeltaBytes = 0;
    const targetIsByo = targetPool?.poolKind === 'byo';

    for (const obj of selectedObjects) {
      if (!targetPool || obj.qualifiedNodeId === targetPool.qualifiedNodeId) {
        continue;
      }
      movableCount += 1;
      movableBytes += obj.sizeBytes;
      const sourceIsByo = obj.poolKind === 'byo';
      if (!sourceIsByo && targetIsByo) {
        systemQuotaDeltaBytes -= obj.sizeBytes;
      } else if (sourceIsByo && !targetIsByo) {
        systemQuotaDeltaBytes += obj.sizeBytes;
      }
    }

    return {
      totalCount: selectedObjects.length,
      movableCount,
      movableBytes,
      systemQuotaDeltaBytes,
    };
  }, [selectedObjects, targetPool]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!targetNodeId || preview.movableCount === 0) {
      setError(t.objectMigrationNoTargetPools);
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
      const res = await onMigrate({
        objectKeys: selectedObjects.map((o) => o.objectKey),
        targetNodeId,
        cleanupDelayMinutes: parsedDelay,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Objekt-Migration fehlgeschlagen.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-sl-overlay p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="object-migration-modal-title"
    >
      <div className="w-full max-w-2xl rounded-sl-lg border border-sl-border-strong bg-sl-surface text-sl-primary shadow-sl-popover">
        <div className="flex items-start justify-between gap-4 border-b border-sl-border px-6 py-4">
          <div className="min-w-0">
            <h3 id="object-migration-modal-title" className="text-lg font-semibold text-sl-heading">
              {t.objectMigrationTitle}
            </h3>
            <p className="mt-1 text-xs text-sl-muted">{scopeLabel}</p>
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
                <div className="text-sm font-semibold text-sl-heading">
                  {t.objectMigrationDoneTitle}
                </div>
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-sl-muted">
                  <span>{result.objectsMigrated} {t.poolObjectsUnit}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-sl-accent" />
                  <span className="text-sl-heading">{result.targetQualifiedNodeId}</span>
                  <span>· {formatPoolKind(result.targetPoolKind, locale)}</span>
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
                <div className="text-xs text-sl-subtle">{t.objectMigrationQuotaDeltaTitle}</div>
                <div
                  className={`mt-1 font-mono text-sm font-medium tabular-nums ${
                    result.systemQuotaDeltaBytes < 0
                      ? 'text-sl-success-text'
                      : result.systemQuotaDeltaBytes > 0
                        ? 'text-sl-warning-text'
                        : 'text-sl-muted'
                  }`}
                >
                  {result.systemQuotaDeltaBytes < 0
                    ? `-${formatBytes(Math.abs(result.systemQuotaDeltaBytes), locale)}`
                    : result.systemQuotaDeltaBytes > 0
                      ? `+${formatBytes(result.systemQuotaDeltaBytes, locale)}`
                      : '0 B'}
                </div>
              </div>
              <div>
                <div className="text-xs text-sl-subtle">Cleanup-Queue</div>
                <div className="mt-1 font-mono text-sm font-medium tabular-nums text-sl-primary">
                  {result.cleanupScheduledCount}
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
            <p className="text-xs leading-relaxed text-sl-muted">{t.objectMigrationSubtitle}</p>

            {/* Ausgewählte Objekte kompakt */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-sl-heading">{t.objectMigrationSelectedLabel}</span>
                <span className="font-mono tabular-nums text-sl-muted">
                  {preview.movableCount} / {preview.totalCount} {t.poolObjectsUnit} ·{' '}
                  {formatBytes(preview.movableBytes, locale)}
                </span>
              </div>
              <div className="max-h-36 overflow-y-auto rounded-sl-md border border-sl-border bg-sl-canvas divide-y divide-sl-border">
                {selectedObjects.map((obj) => (
                  <div
                    key={obj.objectKey}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono text-sl-primary">{obj.objectKey}</div>
                      <div className="mt-0.5 text-[11px] text-sl-subtle">
                        {obj.qualifiedNodeId} · {formatPoolKind(obj.poolKind, locale)}
                        {obj.entityUri ? ` · ${obj.entityUri}` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono tabular-nums text-sl-muted">
                      {formatBytes(obj.sizeBytes, locale)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Ziel-Pool Auswahl */}
            <div>
              <label
                htmlFor="object-migration-target-pool"
                className="block text-xs font-medium text-sl-muted"
              >
                {t.objectMigrationTargetPoolLabel}
              </label>
              <select
                id="object-migration-target-pool"
                value={targetNodeId}
                onChange={(e) => setTargetNodeId(e.target.value)}
                disabled={activePools.length === 0}
                className="mt-1.5 w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3.5 py-2.5 text-sm text-sl-heading focus:border-sl-accent focus:outline-none disabled:opacity-50"
              >
                {activePools.length === 0 && (
                  <option value="">{t.objectMigrationNoTargetPools}</option>
                )}
                {activePools.map((pool) => {
                  const allAlreadyHere =
                    sourceNodes.size === 1 && sourceNodes.has(pool.qualifiedNodeId);
                  return (
                    <option
                      key={pool.poolId}
                      value={pool.qualifiedNodeId}
                      disabled={allAlreadyHere}
                    >
                      {pool.label} — {pool.qualifiedNodeId} ({formatPoolKind(pool.poolKind, locale)})
                      {allAlreadyHere
                        ? locale === 'en'
                          ? ' · already here'
                          : ' · bereits hier'
                        : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Live Quota-Delta Vorschau */}
            <div className="rounded-sl-md border border-sl-border bg-sl-canvas px-4 py-3 text-xs">
              <div className="font-medium text-sl-heading">{t.objectMigrationQuotaDeltaTitle}</div>
              <div className="mt-1">
                {preview.systemQuotaDeltaBytes < 0 ? (
                  <span className="text-sl-success-text">
                    {t.objectMigrationQuotaFreeing}{' '}
                    <strong className="font-mono tabular-nums">
                      {formatBytes(Math.abs(preview.systemQuotaDeltaBytes), locale)}
                    </strong>
                    .
                  </span>
                ) : preview.systemQuotaDeltaBytes > 0 ? (
                  <span className="text-sl-warning-text">
                    {t.objectMigrationQuotaConsuming}{' '}
                    <strong className="font-mono tabular-nums">
                      {formatBytes(preview.systemQuotaDeltaBytes, locale)}
                    </strong>
                    .
                  </span>
                ) : (
                  <span className="text-sl-muted">{t.objectMigrationQuotaNeutral}</span>
                )}
              </div>
            </div>

            {/* Cleanup-Delay */}
            <div className="space-y-2 border-t border-sl-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="obj-migration-cleanup-delay"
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
                id="obj-migration-cleanup-delay"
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
                disabled={running || !targetNodeId || preview.movableCount === 0}
                className="rounded-sl-md bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
              >
                {running ? t.objectMigrationRunning : t.objectMigrationStart}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
