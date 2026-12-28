// Carga las opciones para la bienvenida: si falla, enseña el aviso y deja reintentar.

import { useCallback, useEffect, useState } from 'react';
import { Button, Icon } from '@suite/ui';
import type { SisifoBridge, SuiteOptions } from '../../src/suite-preload.ts';
import type { WindowAction } from '../../src/suite-contract.ts';
import { WelcomeScreen } from './WelcomeScreen.tsx';
import { t } from './i18n/index.ts';

type WelcomeBridge = Pick<SisifoBridge, 'getOptions' | 'setOptions' | 'finishSetup'> &
  Partial<Pick<SisifoBridge, 'setDemo'>>;

export interface WelcomeGateProps {
  bridge: WelcomeBridge;
  onWindowAction?: (action: WindowAction) => void;
  maximized?: boolean;
  onOverlay?: (on: boolean) => void;
}

interface WelcomeLoadErrorProps {
  message: string;
  onRetry: () => void;
  onWindowAction?: (action: WindowAction) => void;
  maximized: boolean;
  onOverlay?: (on: boolean) => void;
}

function WelcomeLoadError({ message, onRetry, onWindowAction, maximized, onOverlay }: WelcomeLoadErrorProps) {
  useEffect(() => {
    onOverlay?.(true);
    return () => onOverlay?.(false);
  }, [onOverlay]);

  const controls: ReadonlyArray<{ action: WindowAction; icon: string; label: string }> = [
    { action: 'minimize', icon: 'minus', label: t('Minimizar') },
    maximized
      ? { action: 'maximize', icon: 'copy', label: t('Restaurar') }
      : { action: 'maximize', icon: 'square', label: t('Maximizar') },
    { action: 'close', icon: 'x', label: t('Cerrar') },
  ];

  return (
    <main className="welcome" aria-labelledby="welcome-error-title">
      <div className="welcome-titlebar">
        <span className="welcome-title">{'Sísifo' /* // sin traducir */}</span>
        {onWindowAction === undefined ? null : (
          <div className="window-controls">
            {controls.map((control) => (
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
          <h1 className="welcome-heading" id="welcome-error-title">
            {t('No se pudo abrir la bienvenida')}
          </h1>
          <p className="welcome-error" role="alert">
            {message}
          </p>
          <div className="welcome-actions">
            <Button variant="primary" onClick={onRetry}>
              {t('Reintentar')}
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}

export function WelcomeGate({ bridge, onWindowAction, maximized = false, onOverlay }: WelcomeGateProps) {
  const [options, setOptions] = useState<SuiteOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    setOptions(null);
    void bridge
      .getOptions()
      .then((current) => {
        if (active) setOptions(current);
      })
      .catch(() => {
        if (active) setLoadError(t('No se pudieron cargar las opciones de Sísifo.'));
      });
    return () => {
      active = false;
    };
  }, [bridge, attempt]);

  const retry = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);

  const changeTheme = useCallback(
    (colorScheme: SuiteOptions['colorScheme']) => {
      setOptions((current) => (current === null ? current : { ...current, colorScheme }));
      void bridge
        .setOptions({ colorScheme })
        .then((confirmed) => setOptions(confirmed))
        .catch((error: unknown) => console.error('No se pudo cambiar el tema:', error));
    },
    [bridge],
  );

  if (loadError !== null) {
    return (
      <WelcomeLoadError
        message={loadError}
        onRetry={retry}
        onWindowAction={onWindowAction}
        maximized={maximized}
        onOverlay={onOverlay}
      />
    );
  }
  if (options === null) return null;

  return (
    <WelcomeScreen
      apps={options.apps}
      colorScheme={options.colorScheme}
      onColorSchemeChange={changeTheme}
      onSubmit={async (selection) => {
        await bridge.finishSetup(selection);
      }}
      onDemo={bridge.setDemo === undefined ? undefined : () => bridge.setDemo?.(true)}
      onWindowAction={onWindowAction}
      maximized={maximized}
      onOverlay={onOverlay}
    />
  );
}
