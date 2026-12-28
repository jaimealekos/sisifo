// Pantalla de bienvenida.
import { useState } from 'react';
import type { DeviceSettings, Platform } from '../platform.ts';
import { Button, Notice } from '../components/index.ts';
import { ConnectVaultDialog } from './ConnectVaultDialog.tsx';
import { CreateVaultDialog } from './CreateVaultDialog.tsx';
import { withRecentVault, messageOf, type OnOpened } from './logic.ts';
import { t } from '../i18n/index.ts';

interface Option {
  id: string;
  title: string;
  description: string;
  action: string;
  primary: boolean;
  onSelect: () => void;
}

export function Welcome(p: {
  platform: Platform;
  settings: DeviceSettings;
  onSettingsChange: (s: DeviceSettings) => void;
  onOpened: OnOpened;
}) {
  const [dialog, setDialog] = useState<'create' | 'connect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pwa = p.platform.kind === 'pwa';

  const openFolder = async (): Promise<void> => {
    try {
      const ref = await p.platform.pickFolder();
      if (ref === null) return;
      p.onSettingsChange(withRecentVault(p.settings, ref));
      p.onOpened(ref);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const create: Option = {
    id: 'create',
    title: t('Crear un vault nuevo'),
    description: t('Crea una carpeta nueva para tus notas y, si quieres, súbela al servidor.'),
    action: t('Crear'),
    primary: !pwa,
    onSelect: () => setDialog('create'),
  };
  const open: Option = {
    id: 'open',
    title: t('Abrir una carpeta como vault'),
    description: t('Usa una carpeta de notas que ya tengas en este equipo.'),
    action: t('Abrir'),
    primary: false,
    onSelect: () => void openFolder(),
  };
  const connect: Option = {
    id: 'connect',
    title: t('Conectar un vault del servidor'),
    description: t('Descarga un vault que ya está en el NAS y mantenlo sincronizado.'),
    action: t('Conectar'),
    primary: pwa,
    onSelect: () => setDialog('connect'),
  };
  const options = pwa ? [connect, create] : [create, open, connect];

  return (
    <div className="welcome">
      <div className="welcome-column">
        <div className="welcome-logo" aria-hidden="true">
          C
        </div>
        <h1 className="welcome-title">Codice</h1>{/* // sin traducir */}
        <p className="welcome-version">{t('Versión {version}', { version: p.platform.appVersion })}</p>
        {error !== null ? <Notice kind="error" message={error} /> : null}
        <div className="welcome-options">
          {options.map((option) => (
            <div className="welcome-option" key={option.id}>
              <div className="welcome-option-text">
                <span className="welcome-option-title">{option.title}</span>
                <span className="welcome-option-description">{option.description}</span>
              </div>
              <Button
                variant={option.primary ? 'primary' : 'secondary'}
                onClick={option.onSelect}
              >
                {option.action}
              </Button>
            </div>
          ))}
        </div>
      </div>
      {dialog === 'create' ? (
        <CreateVaultDialog
          platform={p.platform}
          settings={p.settings}
          onSettingsChange={p.onSettingsChange}
          onOpened={p.onOpened}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'connect' ? (
        <ConnectVaultDialog
          platform={p.platform}
          settings={p.settings}
          onSettingsChange={p.onSettingsChange}
          onOpened={p.onOpened}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
