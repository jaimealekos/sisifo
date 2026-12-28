// Bienvenida de Sísifo (primera vez): ocupa la ventana entera con el rail superpuesto,
// elige apps, tema y arranque con Windows, y avisa una sola vez al pulsar «Empezar».

import { useEffect, useRef, useState } from 'react';
import { Button, Icon } from '@suite/ui';
import { AppIcon } from './AppIcon.tsx';
import type { FinishSetupSelection, SuiteOptions } from '../../src/suite-preload.ts';
import type { WindowAction } from '../../src/suite-contract.ts';
import { ThemeChoice, type ThemeMode } from './ThemeChoice.tsx';
import { t } from './i18n/index.ts';

export interface WelcomeScreenProps {
  apps: readonly (SuiteOptions['apps'][number])[];
  colorScheme: ThemeMode;
  onColorSchemeChange: (mode: ThemeMode) => void;
  onSubmit: (selection: FinishSetupSelection) => void | Promise<void>;
  /** Empieza una sesión con datos de ejemplo. */
  onDemo?: () => void;
  onWindowAction?: (action: WindowAction) => void;
  maximized?: boolean;
  onOverlay?: (on: boolean) => void;
}

export function WelcomeScreen({
  apps,
  colorScheme,
  onColorSchemeChange,
  onSubmit,
  onDemo,
  onWindowAction,
  maximized = false,
  onOverlay,
}: WelcomeScreenProps) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(apps.map((app) => app.id)));
  const [startWithWindows, setStartWithWindows] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(false);

  useEffect(() => {
    onOverlay?.(true);
    return () => onOverlay?.(false);
  }, [onOverlay]);

  const chosen = apps.filter((app) => selected.has(app.id)).map((app) => app.id);
  const canSubmit = chosen.length > 0 && !submitting;

  const toggleApp = (id: string, checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const submit = (): void => {
    if (!canSubmit || submitted.current) return;
    submitted.current = true;
    setSubmitting(true);
    setError(null);
    void (async () => {
      try {
        await onSubmit({ apps: chosen, startWithWindows });
      } catch (reason: unknown) {
        submitted.current = false;
        setSubmitting(false);
        setError(reason instanceof Error ? reason.message : t('No se pudo empezar. Inténtalo de nuevo.'));
      }
    })();
  };

  const windowControls: ReadonlyArray<{ action: WindowAction; icon: string; label: string }> = [
    { action: 'minimize', icon: 'minus', label: t('Minimizar') },
    maximized
      ? { action: 'maximize', icon: 'copy', label: t('Restaurar') }
      : { action: 'maximize', icon: 'square', label: t('Maximizar') },
    { action: 'close', icon: 'x', label: t('Cerrar') },
  ];

  return (
    <main className="welcome" aria-labelledby="welcome-title">
      <div className="welcome-titlebar">
        <span className="welcome-title">{'Sísifo' /* // sin traducir */}</span>
        {onWindowAction === undefined ? null : (
          <div className="window-controls">
            {windowControls.map((control) => (
              <button
                key={control.action}
                type="button"
                className={`winctl${control.action === 'close' ? ' winctl-close' : ''}`}
                aria-label={control.label}
                title={control.label}
                tabIndex={-1}
                onClick={() => onWindowAction(control.action)}
              >
                <Icon name={control.icon} size={16} strokeWidth={1.5} />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="welcome-body">
        <div className="welcome-card">
          <h1 className="welcome-heading" id="welcome-title">
            Sísifo{/* // sin traducir */}
          </h1>
          <p className="welcome-intro">
            {t('Elige qué quieres usar; podrás cambiarlo en Opciones.')}
          </p>

          <div className="welcome-apps">
            {apps.map((app) => {
              const checked = selected.has(app.id);
              return (
                <label key={app.id} className={`welcome-app${checked ? ' is-selected' : ''}`}>
                  <input
                    type="checkbox"
                    className="welcome-app-check"
                    checked={checked}
                    onChange={(event) => toggleApp(app.id, event.target.checked)}
                  />
                  <span className="welcome-app-icon" aria-hidden="true">
                    <AppIcon name={app.icon} size={24} />
                  </span>
                  <span className="welcome-app-text">
                    <span className="welcome-app-name">{app.name}</span>
                    <span className="welcome-app-role">{app.role}</span>
                  </span>
                </label>
              );
            })}
          </div>

          <ThemeChoice value={colorScheme} onChange={onColorSchemeChange} />

          <label className="welcome-option">
            <input
              type="checkbox"
              className="welcome-check"
              checked={startWithWindows}
              onChange={(event) => setStartWithWindows(event.target.checked)}
            />
            <span>{t('Abrir Sísifo con Windows')}</span>
          </label>

          {error !== null ? (
            <p className="welcome-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="welcome-actions">
            <Button variant="primary" disabled={!canSubmit} onClick={submit}>
              {t('Empezar')}
            </Button>
            <button type="button" className="welcome-link" onClick={() => onDemo?.()}>
              {t('Probar con datos de ejemplo')}
            </button>
          </div>
          <p className="welcome-footnote">
            {t('Cada app te pedirá lo suyo la primera vez que la abras: tu cuenta, tu calendario o una carpeta.')}
          </p>
        </div>
      </div>
    </main>
  );
}
