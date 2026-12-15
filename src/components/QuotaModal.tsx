import type { UnterstuetzteSprache } from '@sidelineos/plugin-sdk';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatBytes, getWoerterbuch } from '../i18n/woerterbuch';
import { BYTES_PER_GIB, BYTES_PER_MIB } from '../services/validation';
import type { QuotaUpdateInput, StorageOwnerScopeType } from '../types/storage';

type SizeUnit = 'MB' | 'GB';
type QuotaModalMode = 'disabled' | 'limited' | 'unlimited';

const SPACE_PRESETS: Array<{ label: string; bytes: number; unit: SizeUnit; value: number }> = [
  { label: '500 MB', bytes: 500 * BYTES_PER_MIB, unit: 'MB', value: 500 },
  { label: '5 GB', bytes: 5 * BYTES_PER_GIB, unit: 'GB', value: 5 },
  { label: '25 GB', bytes: 25 * BYTES_PER_GIB, unit: 'GB', value: 25 },
  { label: '50 GB', bytes: 50 * BYTES_PER_GIB, unit: 'GB', value: 50 },
  { label: '100 GB', bytes: 100 * BYTES_PER_GIB, unit: 'GB', value: 100 },
  { label: '250 GB', bytes: 250 * BYTES_PER_GIB, unit: 'GB', value: 250 },
];

const USER_PRESETS: Array<{ label: string; bytes: number; unit: SizeUnit; value: number }> = [
  { label: '100 MB', bytes: 100 * BYTES_PER_MIB, unit: 'MB', value: 100 },
  { label: '500 MB', bytes: 500 * BYTES_PER_MIB, unit: 'MB', value: 500 },
  { label: '1 GB', bytes: 1 * BYTES_PER_GIB, unit: 'GB', value: 1 },
  { label: '5 GB', bytes: 5 * BYTES_PER_GIB, unit: 'GB', value: 5 },
  { label: '10 GB', bytes: 10 * BYTES_PER_GIB, unit: 'GB', value: 10 },
  { label: '25 GB', bytes: 25 * BYTES_PER_GIB, unit: 'GB', value: 25 },
];

function bytesToUnitValue(bytes: number, unit: SizeUnit): string {
  const divisor = unit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
  const raw = bytes / divisor;
  return Number.isInteger(raw) ? String(raw) : String(Number(raw.toFixed(3)));
}

function initialUnitForBytes(bytes: number): SizeUnit {
  return bytes >= BYTES_PER_GIB ? 'GB' : 'MB';
}

export interface QuotaModalTarget {
  scopeType: StorageOwnerScopeType;
  id: string;
  label: string;
  subtitle?: string;
  nodeId: string;
  quotaBytes: number | null;
  usedBytes: number;
  softLimitPercent: number;
  explicitUnlimited?: boolean;
  allowZero?: boolean;
}

export interface QuotaModalProps {
  target: QuotaModalTarget;
  defaultQuotaBytes: number;
  defaultSoftLimitPercent: number;
  locale: UnterstuetzteSprache;
  onClose: () => void;
  onSave: (input: QuotaUpdateInput) => Promise<void>;
}

export function QuotaModal({
  target,
  defaultQuotaBytes,
  defaultSoftLimitPercent,
  locale,
  onClose,
  onSave,
}: QuotaModalProps) {
  const t = getWoerterbuch(locale);
  const isUserScope = target.scopeType === 'user';
  const supportsZero = isUserScope || Boolean(target.allowZero);
  const presets = isUserScope ? USER_PRESETS : SPACE_PRESETS;

  const isUnconfigured =
    !isUserScope && target.quotaBytes === null && !target.explicitUnlimited;
  const startDisabled = supportsZero && target.quotaBytes === 0;
  const startUnlimited =
    target.quotaBytes === null && (isUserScope || Boolean(target.explicitUnlimited));

  const fallbackPositiveBytes =
    defaultQuotaBytes >= BYTES_PER_MIB
      ? defaultQuotaBytes
      : isUserScope
        ? 500 * BYTES_PER_MIB
        : 25 * BYTES_PER_GIB;

  const seedBytes =
    target.quotaBytes !== null && target.quotaBytes >= BYTES_PER_MIB
      ? target.quotaBytes
      : fallbackPositiveBytes;
  const seedUnit = initialUnitForBytes(seedBytes);

  const [mode, setMode] = useState<QuotaModalMode>(
    startDisabled ? 'disabled' : startUnlimited ? 'unlimited' : 'limited'
  );
  const [unit, setUnit] = useState<SizeUnit>(seedUnit);
  const [exactBytes, setExactBytes] = useState<number>(seedBytes);
  const [inputValue, setInputValue] = useState<string>(bytesToUnitValue(seedBytes, seedUnit));
  const [softLimitPercent, setSoftLimitPercent] = useState<string>(
    String(target.softLimitPercent || defaultSoftLimitPercent)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const handleUnitSwitch = (nextUnit: SizeUnit) => {
    if (nextUnit === unit) return;
    setUnit(nextUnit);
    setInputValue(bytesToUnitValue(exactBytes, nextUnit));
  };

  const handleAmountChange = (raw: string) => {
    setInputValue(raw);
    const normalized = raw.replace(',', '.').trim();
    const parsed = Number(normalized);
    if (Number.isFinite(parsed) && parsed > 0) {
      const multiplier = unit === 'GB' ? BYTES_PER_GIB : BYTES_PER_MIB;
      setExactBytes(Math.round(parsed * multiplier));
    }
  };

  const handlePresetClick = (preset: { bytes: number; unit: SizeUnit; value: number }) => {
    setMode('limited');
    setUnit(preset.unit);
    setExactBytes(preset.bytes);
    setInputValue(String(preset.value));
    setError(null);
  };

  const parsedSoft = Number(softLimitPercent);
  const validSoft = Number.isInteger(parsedSoft) && parsedSoft >= 50 && parsedSoft <= 99;
  const previewHardBytes = mode === 'disabled' ? 0 : mode === 'limited' ? exactBytes : null;
  const previewSoftBytes =
    previewHardBytes !== null && previewHardBytes > 0 && validSoft
      ? Math.round((previewHardBytes * parsedSoft) / 100)
      : null;
  const previewUsagePct =
    previewHardBytes !== null && previewHardBytes > 0
      ? (target.usedBytes / previewHardBytes) * 100
      : null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!validSoft) {
      setError(
        locale === 'en'
          ? 'Soft limit must be an integer between 50 and 99%.'
          : 'Soft-Limit muss eine ganze Zahl zwischen 50 und 99 % sein.'
      );
      return;
    }

    if (mode === 'limited') {
      const parsed = Number(inputValue.replace(',', '.').trim());
      if (!Number.isFinite(parsed) || exactBytes < BYTES_PER_MIB) {
        setError(
          locale === 'en'
            ? 'Please enter a valid storage limit of at least 1 MB.'
            : 'Bitte gib ein gültiges Speicherlimit von mindestens 1 MB an.'
        );
        return;
      }
    }

    setSaving(true);
    try {
      if (mode === 'disabled') {
        await onSave({
          quotaBytes: 0,
          softLimitPercent: parsedSoft,
          explicitUnlimited: false,
        });
      } else if (mode === 'unlimited') {
        await onSave({
          quotaBytes: null,
          softLimitPercent: parsedSoft,
          explicitUnlimited: true,
        });
      } else {
        await onSave({
          quotaBytes: exactBytes,
          softLimitPercent: parsedSoft,
          explicitUnlimited: false,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-sl-overlay p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quota-modal-title"
    >
      <div className="w-full max-w-xl rounded-sl-lg border border-sl-border-strong bg-sl-surface text-sl-primary shadow-sl-popover">
        <div className="flex items-start justify-between gap-4 border-b border-sl-border px-6 py-4">
          <div className="min-w-0">
            <h3 id="quota-modal-title" className="text-lg font-semibold text-sl-heading">
              {isUserScope ? t.quotaModalUserTitle : t.quotaModalTitle}
            </h3>
            <p className="mt-1 text-xs text-sl-muted">
              <span>{target.label}</span>
              {target.subtitle && (
                <>
                  <span className="mx-1.5" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono">{target.subtitle}</span>
                </>
              )}
              <span className="mx-1.5" aria-hidden="true">
                ·
              </span>
              <span className="font-mono">{target.nodeId}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label={t.close}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sl-md border border-sl-border bg-sl-elevated text-sl-muted transition-colors hover:border-sl-border-strong hover:text-sl-heading focus-visible:outline-2 focus-visible:outline-sl-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
          {isUnconfigured && (
            <div className="rounded-sl-md border border-sl-border-strong bg-sl-elevated px-4 py-3 text-xs text-sl-warning-text">
              {t.quotaUnconfiguredHint}
            </div>
          )}

          {/* Segmentierte Modus-Auswahl */}
          <div
            className={`grid gap-1 rounded-sl-md border border-sl-border bg-sl-canvas p-1 ${
              supportsZero ? 'grid-cols-3' : 'grid-cols-2'
            }`}
            role="radiogroup"
            aria-label={t.quotaValueLabel}
          >
            {supportsZero && (
              <button
                type="button"
                onClick={() => setMode('disabled')}
                className={`rounded-sl-sm px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                  mode === 'disabled'
                    ? 'bg-sl-accent text-sl-accent-contrast'
                    : 'text-sl-muted hover:text-sl-heading'
                }`}
              >
                {t.quotaModeDisabled}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMode('limited')}
              className={`rounded-sl-sm px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === 'limited'
                  ? 'bg-sl-accent text-sl-accent-contrast'
                  : 'text-sl-muted hover:text-sl-heading'
              }`}
            >
              {t.quotaModeLimited}
            </button>
            <button
              type="button"
              onClick={() => setMode('unlimited')}
              className={`rounded-sl-sm px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === 'unlimited'
                  ? 'bg-sl-accent text-sl-accent-contrast'
                  : 'text-sl-muted hover:text-sl-heading'
              }`}
            >
              {t.quotaModeUnlimited}
            </button>
          </div>

          {/* MB/GB-Eingabe mit verlustfreiem Einheiten-Umschalter */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="scope-quota-amount" className="text-sm font-medium text-sl-heading">
                {t.quotaValueLabel}
              </label>
              <span className="font-mono text-xs tabular-nums text-sl-muted">
                {mode === 'disabled'
                  ? t.stateDisabled
                  : mode === 'limited'
                    ? formatBytes(exactBytes, locale)
                    : t.stateUnlimited}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                id="scope-quota-amount"
                type="number"
                step="any"
                min="1"
                value={inputValue}
                disabled={mode !== 'limited'}
                onChange={(e) => handleAmountChange(e.target.value)}
                className="w-full rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3.5 py-2.5 font-mono text-sm tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-45"
              />
              <div className="flex shrink-0 rounded-sl-md border border-sl-border bg-sl-canvas p-1">
                {(['MB', 'GB'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    disabled={mode !== 'limited'}
                    onClick={() => handleUnitSwitch(u)}
                    className={`rounded-sl-sm px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-45 ${
                      unit === u
                        ? 'bg-sl-elevated text-sl-heading'
                        : 'text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>

            {/* Schnellwahl-Presets */}
            <div className="space-y-1.5">
              <div className="text-xs text-sl-muted">{t.quotaPresetsLabel}</div>
              <div className="flex flex-wrap gap-2">
                {presets.map((preset) => {
                  const active = mode === 'limited' && exactBytes === preset.bytes;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handlePresetClick(preset)}
                      className={`rounded-sl-sm border px-2.5 py-1.5 font-mono text-xs tabular-nums whitespace-nowrap transition-colors ${
                        active
                          ? 'border-sl-accent bg-sl-elevated text-sl-accent'
                          : 'border-sl-border bg-sl-canvas text-sl-muted hover:border-sl-border-strong hover:text-sl-heading'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {mode === 'disabled' && (
            <div className="rounded-sl-md border border-sl-border bg-sl-canvas px-4 py-3 text-xs text-sl-muted">
              {t.quotaDisabledNotice}
            </div>
          )}

          {mode === 'unlimited' && (
            <div className="rounded-sl-md border border-sl-border bg-sl-canvas px-4 py-3 text-xs text-sl-muted">
              {isUserScope ? t.quotaUserUnlimitedNotice : t.quotaUnlimitedNotice}
            </div>
          )}

          {/* Soft-Limit % */}
          <div className="flex items-center justify-between gap-4 border-t border-sl-border pt-4">
            <label htmlFor="scope-soft-limit" className="text-sm font-medium text-sl-heading">
              {t.softLimitLabel}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="scope-soft-limit"
                type="number"
                min={50}
                max={99}
                step={1}
                value={softLimitPercent}
                onChange={(e) => setSoftLimitPercent(e.target.value)}
                className="w-24 rounded-sl-md border border-sl-border-strong bg-sl-canvas px-3 py-2 text-right font-mono text-sm tabular-nums text-sl-heading focus:border-sl-accent focus:outline-none"
              />
              <span className="font-mono text-sm text-sl-muted">%</span>
            </div>
          </div>

          {/* Live-Vorschau */}
          <div className="border-t border-sl-border pt-4">
            <div className="mb-2.5 text-xs font-medium text-sl-muted">{t.quotaPreviewTitle}</div>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-sl-subtle">{t.quotaPreviewSoft}</div>
                <div className="mt-1 font-mono text-sm font-medium tabular-nums text-sl-warning-text">
                  {previewSoftBytes !== null ? formatBytes(previewSoftBytes, locale) : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-sl-subtle">{t.quotaPreviewHard}</div>
                <div className="mt-1 font-mono text-sm font-medium tabular-nums text-sl-heading">
                  {previewHardBytes === 0
                    ? t.stateDisabled
                    : previewHardBytes !== null
                      ? formatBytes(previewHardBytes, locale)
                      : t.stateUnlimited}
                </div>
              </div>
              <div>
                <div className="text-xs text-sl-subtle">{t.quotaPreviewUsage}</div>
                <div
                  className={`mt-1 font-mono text-sm font-medium tabular-nums ${
                    previewHardBytes === 0
                      ? 'text-sl-muted'
                      : previewUsagePct !== null && previewUsagePct >= 100
                        ? 'text-sl-danger-text'
                        : previewUsagePct !== null && validSoft && previewUsagePct >= parsedSoft
                          ? 'text-sl-warning-text'
                          : 'text-sl-success-text'
                  }`}
                >
                  {previewUsagePct !== null
                    ? `${previewUsagePct.toFixed(1)} %`
                    : formatBytes(target.usedBytes, locale)}
                </div>
              </div>
            </div>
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
              disabled={saving}
              className="rounded-sl-md border border-sl-border bg-sl-elevated px-4 py-2 text-xs font-medium text-sl-primary whitespace-nowrap transition-colors hover:border-sl-border-strong hover:text-sl-heading"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-sl-md bg-sl-accent px-4 py-2 text-xs font-semibold text-sl-accent-contrast whitespace-nowrap transition-colors hover:bg-sl-accent-hover disabled:opacity-50"
            >
              {saving ? t.saving : t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
