import type { PluginSettingsPanelProps } from '@sidelineos/plugin-sdk';
import { useMemo } from 'react';
import { createStorageApiClient } from '../services/apiClient';
import { StorageOverviewPanel } from './StorageOverviewPanel';
import { StorageQuotasPanel } from './StorageQuotasPanel';

export function StorageSettingsPanels({
  panelId,
  locale,
  apiFetch,
  onContextRefresh,
}: PluginSettingsPanelProps) {
  const api = useMemo(() => createStorageApiClient(apiFetch), [apiFetch]);

  return (
    <div data-sl-plugin="storage" className="sideline-storage-root">
      {panelId === 'storage-quotas' ? (
        <StorageQuotasPanel api={api} locale={locale} onContextRefresh={onContextRefresh} />
      ) : (
        <StorageOverviewPanel api={api} locale={locale} onContextRefresh={onContextRefresh} />
      )}
    </div>
  );
}
