// Ajustes (Ctrl+,): general, apariencia, sincronización, notificaciones y acerca de
//. Los cambios se aplican al instante.
import { useEffect, useState } from 'react';
import type { Account, Settings as SettingsModel, SyncStatus } from '@memento/core';
import { Button, Icon, Modal, Toggle } from '../components/index.ts';
import type { MementoApi } from '../platform.ts';
import { errorMessage } from './messages.ts';
import { msg, t } from '../i18n/index.ts';

type Section = 'general' | 'apariencia' | 'sincronizacion' | 'notificaciones' | 'acerca';

const SECTIONS: Array<{ id: Section; label: string; icon: 'settings' | 'palette' | 'refresh-cw' | 'bell' | 'info' }> = [
  { id: 'general', label: msg('General'), icon: 'settings' },
  { id: 'apariencia', label: msg('Apariencia'), icon: 'palette' },
  { id: 'sincronizacion', label: msg('Sincronización'), icon: 'refresh-cw' },
  { id: 'notificaciones', label: msg('Notificaciones'), icon: 'bell' },
  { id: 'acerca', label: msg('Acerca de'), icon: 'info' },
];

export function Settings(p: {
  api: MementoApi;
  settings: SettingsModel;
  accounts: Account[];
  sync: SyncStatus;
  onChange(patch: Partial<SettingsModel>): void;
  onSync(): void;
  onError(message: string): void;
  onClose(): void;
}) {
  const [section, setSection] = useState<Section>('apariencia');
  const [skins, setSkins] = useState<string[]>([]);
  const [interval, setIntervalValue] = useState(String(p.settings.syncIntervalMinutes));
  const [intervalError, setIntervalError] = useState<string | null>(null);
  const [clientId, setClientId] = useState(p.settings.googleClientId ?? '');
  const [clientSecret, setClientSecret] = useState(p.settings.googleClientSecret ?? '');

  useEffect(() => {
    let alive = true;
    p.api.listSkins().then(
      (names) => {
        if (alive) setSkins(names);
      },
      (cause: unknown) => p.onError(errorMessage(cause)),
    );
    return () => {
      alive = false;
    };
  }, [p.api, p.onError]);

  const saveInterval = () => {
    const value = Number(interval);
    if (!Number.isInteger(value) || value < 1 || value > 120) {
      setIntervalError(t('Escribe un número entre 1 y 120.'));
      return;
    }
    setIntervalError(null);
    p.onChange({ syncIntervalMinutes: value });
  };

  const saveGoogleClientId = () => {
    const value = clientId.trim();
    p.onChange({ googleClientId: value === '' ? null : value });
  };

  const saveGoogleClientSecret = () => {
    p.onChange({ googleClientSecret: clientSecret === '' ? null : clientSecret });
  };

  const account = p.accounts[0];

  return (
    <Modal
      title={t('Ajustes')}
      width={760}
      height={560}
      onClose={p.onClose}
      footer={
        <Button variant="secondary" onClick={p.onClose}>
          {t('Cerrar')}
        </Button>
      }
    >
      <div className="settings">
        <nav className="settings-nav" role="tablist" aria-label={t('Secciones de ajustes')} aria-orientation="vertical">
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={section === item.id}
              className={`settings-tab${section === item.id ? ' is-active' : ''}`}
              onClick={() => setSection(item.id)}
            >
              <Icon name={item.icon} size={16} />
              {t(item.label)}
            </button>
          ))}
        </nav>

        <div className="settings-body">
          {section === 'general' ? (
            <>
              {/* El arranque con Windows es de Sísifo (menú de Sísifo → Opciones). */}
              <Toggle
                label={t('Números de semana')}
                description={t('Muestra la semana del año en la vista mes y en el mini-mes.')}
                checked={p.settings.weekNumbers}
                onChange={(value) => p.onChange({ weekNumbers: value })}
              />
              <Toggle
                label={t('Contraseñas portátiles')}
                description={t('Las contraseñas de tus calendarios siguen valiendo si copias la carpeta de Sísifo a otro equipo, pero quien tenga la carpeta puede leerlas. Desactivado, las protege Windows y solo valen en este equipo.')}
                checked={p.settings.portableSecrets}
                onChange={(value) => p.onChange({ portableSecrets: value })}
              />
            </>
          ) : null}

          {section === 'apariencia' ? (
            <>
              <div className="settings-row">
                <span className="settings-label">{t('Skin')}</span>
                <div className="settings-skins">
                  <button
                    type="button"
                    className={`settings-skin${p.settings.skin === null ? ' is-active' : ''}`}
                    onClick={() => p.onChange({ skin: null })}
                  >
                    {t('Memento (por defecto)')}
                  </button>
                  {skins.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className={`settings-skin${p.settings.skin === name ? ' is-active' : ''}`}
                      onClick={() => p.onChange({ skin: name })}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {section === 'sincronizacion' ? (
            <>
              <p className="settings-account">
                <Icon name="refresh-cw" size={16} />
                {account !== undefined
                  ? `${account.label} · ${p.sync.state === 'syncing' ? t('Sincronizando…') : t('Sincronizado')}`
                  : t('Sin cuenta')}
              </p>
              <div className="settings-row">
                <label className="settings-label" htmlFor="settings-interval">
                  {t('Intervalo')}
                </label>
                <span className="settings-interval">
                  <input
                    id="settings-interval"
                    type="number"
                    min={1}
                    max={120}
                    value={interval}
                    onChange={(event) => setIntervalValue(event.target.value)}
                    onBlur={saveInterval}
                  />
                  <span>{t('minutos')}</span>
                </span>
              </div>
              {intervalError !== null ? <p className="shell-error">{intervalError}</p> : null}
              <label className="shell-field" htmlFor="settings-google-id">
                <span>{t('ID de cliente')}</span>
                <input
                  id="settings-google-id"
                  type="text"
                  value={clientId}
                  onChange={(event) => setClientId(event.target.value)}
                  onBlur={saveGoogleClientId}
                />
              </label>
              <label className="shell-field" htmlFor="settings-google-secret">
                <span>{t('Secreto de cliente')}</span>
                <input
                  id="settings-google-secret"
                  type="password"
                  value={clientSecret}
                  onChange={(event) => setClientSecret(event.target.value)}
                  onBlur={saveGoogleClientSecret}
                />
              </label>
              <div className="settings-row">
                <Button variant="secondary" icon="refresh-cw" onClick={p.onSync}>
                  {t('Sincronizar ahora')}
                </Button>
              </div>
            </>
          ) : null}

          {section === 'notificaciones' ? (
            <Toggle
              label={t('Avisos de eventos')}
              description={t('Muestra una notificación de Windows con cada aviso.')}
              checked={p.settings.notifications}
              onChange={(value) => p.onChange({ notifications: value })}
            />
          ) : null}

          {section === 'acerca' ? (
            <div className="settings-about">
              <p className="settings-about-title">{
                'Memento' // sin traducir
              }</p>
              <p className="shell-hint">{t('Versión {version}', { version: '0.1.0' })}</p>
              <p className="shell-hint">
                {t('iA Writer Quattro S y Mono V (SIL OFL 1.1), Lucide (ISC), React y Electron (MIT).')}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
