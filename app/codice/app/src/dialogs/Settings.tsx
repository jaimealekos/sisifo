// Modal de ajustes.
import { useState } from 'react';
import type { DeviceSettings, Platform, ServerInfo, VaultHost, VaultRef } from '../platform.ts';
import type { ContrastIssue, ThemeIssue } from '../theme/index.ts';
import { Icon, Modal } from '../components/index.ts';
import { About } from './settings/About.tsx';
import { Appearance } from './settings/Appearance.tsx';
import { EditorSettings } from './settings/EditorSettings.tsx';
import { SyncSettings } from './settings/SyncSettings.tsx';
import { msg, t } from '../i18n/index.ts';

export type SettingsSection = 'appearance' | 'editor' | 'sync' | 'about';

const TABS: { id: SettingsSection; label: string; icon: string }[] = [
  { id: 'appearance', label: msg('Apariencia'), icon: 'palette' },
  { id: 'sync', label: msg('Sincronización'), icon: 'refresh-cw' },
  { id: 'editor', label: msg('Editor'), icon: 'pencil' },
  { id: 'about', label: msg('Acerca de'), icon: 'info' },
];

export function Settings(p: {
  platform: Platform;
  host: VaultHost;
  settings: DeviceSettings;
  onSettingsChange: (s: DeviceSettings) => void;
  /** Vault abierto y qué hacer cuando se vincula al servidor desde Sincronización. */
  vault: VaultRef;
  onVaultLinked: (ref: VaultRef) => Promise<void>;
  theme: { active: string | null; list: string[]; issues: ThemeIssue[]; contrast: ContrastIssue[] };
  sync: { lastCycleAt: number | null; blockedDeletes: string[] };
  /** Abre la pestaña «Sincronización» desde el botón «Ver estado y registro». */
  onOpenSync?: () => void;
  onSelectTheme: (name: string | null) => void;
  onCreateTheme: (name: string) => Promise<void>;
  onImportTheme: () => Promise<void>;
  onReloadThemes: () => Promise<void>;
  initialSection?: SettingsSection;
  onClose: () => void;
}) {
  const [section, setSection] = useState<SettingsSection>(p.initialSection ?? 'appearance');
  const [server, setServer] = useState<ServerInfo | null>(null);

  return (
    <Modal title={t('Ajustes')} width={960} height={680} onClose={p.onClose}>
      <div className="settings">
        <div className="settings-index" role="tablist" aria-orientation="vertical" aria-label={t('Ajustes')}>
          {TABS.map((tab) => (
            <button
              type="button"
              key={tab.id}
              role="tab"
              aria-selected={section === tab.id}
              className={`settings-tab${section === tab.id ? ' is-selected' : ''}`}
              onClick={() => setSection(tab.id)}
            >
              <Icon name={tab.icon} size={16} />
              {t(tab.label)}
            </button>
          ))}
        </div>
        <div className="settings-content">
          {section === 'appearance' ? (
            <Appearance
              platform={p.platform}
              host={p.host}
              settings={p.settings}
              onSettingsChange={p.onSettingsChange}
              theme={p.theme}
              onSelectTheme={p.onSelectTheme}
              onCreateTheme={p.onCreateTheme}
              onImportTheme={p.onImportTheme}
              onReloadThemes={p.onReloadThemes}
            />
          ) : null}
          {section === 'editor' ? (
            <EditorSettings settings={p.settings} onSettingsChange={p.onSettingsChange} />
          ) : null}
          {section === 'sync' ? (
            <SyncSettings
              platform={p.platform}
              host={p.host}
              settings={p.settings}
              onSettingsChange={p.onSettingsChange}
              sync={p.sync}
              onOpenSync={p.onOpenSync}
              onServerChecked={setServer}
              vault={p.vault}
              onVaultLinked={p.onVaultLinked}
            />
          ) : null}
          {section === 'about' ? <About platform={p.platform} server={server} /> : null}
        </div>
      </div>
    </Modal>
  );
}
