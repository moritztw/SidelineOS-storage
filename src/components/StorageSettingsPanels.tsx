import type { PluginSettingsPanelProps } from '@sidelineos/plugin-sdk';
import { useMemo } from 'react';
import { createStorageApiClient } from '../services/apiClient';
import { SelfServiceStoragePanel } from './SelfServiceStoragePanel';
import { StorageOverviewPanel } from './StorageOverviewPanel';
import { StorageQuotasPanel } from './StorageQuotasPanel';

export function StorageSettingsPanels({
  panelId,
  target,
  locale,
  apiFetch,
  onContextRefresh,
}: PluginSettingsPanelProps) {
  const api = useMemo(() => createStorageApiClient(apiFetch), [apiFetch]);

  const isAccountPanel = panelId === 'account-storage' || target === 'account';
  const isClubPanel = panelId === 'club-storage' || target === 'club';

  return (
    <div data-sl-plugin="storage" className="sideline-storage-root">
      {isAccountPanel ? (
        <SelfServiceStoragePanel
          scopeMode="account"
          api={api}
          locale={locale}
          onContextRefresh={onContextRefresh}
        />
      ) : isClubPanel ? (
        <SelfServiceStoragePanel
          scopeMode="club"
          api={api}
          locale={locale}
          onContextRefresh={onContextRefresh}
        />
      ) : panelId === 'storage-quotas' ? (
        <StorageQuotasPanel api={api} locale={locale} onContextRefresh={onContextRefresh} />
      ) : (
        <StorageOverviewPanel api={api} locale={locale} onContextRefresh={onContextRefresh} />
      )}
    </div>
  );
}
