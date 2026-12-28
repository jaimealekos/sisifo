// Pantalla «Esperando a las carpetas»: se pinta en el área de la app (x ≥ 56) cuando sus
// carpetas de trabajo no responden al arrancar (unidad de red aún sin montar). Muestra la
// cuenta atrás hasta el siguiente reintento automático y deja reintentar ya o abrir igualmente.

import { useEffect, useState } from 'react';
import { Button, Icon } from '@suite/ui';
import type { WindowAction } from '../../src/suite-contract.ts';
import type { RailAppState, RailWaiting } from '../../src/suite-preload.ts';
import { ScreenTitlebar } from './LockedScreen.tsx';
import { t } from './i18n/index.ts';

export interface WaitingScreenProps {
  app: Pick<RailAppState, 'id' | 'name' | 'icon' | 'titlebarHeight'>;
  waiting: RailWaiting;
  onRetry: (id: string) => void;
  onStartAnyway: (id: string) => void;
  onWindowAction?: (action: WindowAction) => void;
  maximized?: boolean;
  /** Reloj inyectable para las pruebas. */
  now?: () => number;
}

/** Cuenta atrás «m:ss» (nunca negativa; redondea hacia arriba). */
export function formatCountdown(remainingMs: number): string {
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Fuerza un repintado cada segundo mientras haya un reintento programado. */
function useTicker(active: boolean): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [active]);
}

export function WaitingScreen({
  app,
  waiting,
  onRetry,
  onStartAnyway,
  onWindowAction,
  maximized = false,
  now = Date.now,
}: WaitingScreenProps) {
  useTicker(waiting.retryAt !== null && !waiting.checking);
  const single = waiting.folders.length === 1;
  const gaveUp = waiting.retryAt === null;

  let status: string;
  if (waiting.checking) status = t('Comprobando…');
  else if (gaveUp) status = t('No quedan reintentos automáticos.');
  else status = t('Nuevo intento en {time}', { time: formatCountdown(waiting.retryAt! - now()) });

  return (
    <main className="locked" aria-labelledby="waiting-title">
      <ScreenTitlebar app={app} onWindowAction={onWindowAction} maximized={maximized} />
      <div className="locked-body">
        <div className="locked-card">
          <Icon name="folder-x" size={32} strokeWidth={1.5} className="locked-app-icon" />
          <h1 className="locked-title" id="waiting-title">
            {single
              ? t('{app} no puede leer su carpeta', { app: app.name })
              : t('{app} no puede leer sus carpetas', { app: app.name })}
          </h1>
          <p className="locked-text">
            {single
              ? t('Puede que la unidad de red aún no esté montada. {app} arrancará en cuanto responda.', {
                  app: app.name,
                })
              : t('Puede que las unidades de red aún no estén montadas. {app} arrancará en cuanto respondan.', {
                  app: app.name,
                })}
          </p>
          <ul className="waiting-folders">
            {waiting.folders.map((folder) => (
              <li key={folder} title={folder}>
                {folder}
              </li>
            ))}
          </ul>
          <p className={`waiting-countdown${gaveUp ? ' is-final' : ''}`} role="status" aria-live="polite">
            {status}
          </p>
          <div className="waiting-actions">
            <Button
              variant="primary"
              loading={waiting.checking}
              loadingText={t('Comprobando…')}
              onClick={() => onRetry(app.id)}
            >
              {gaveUp ? t('Reintentar') : t('Reintentar ahora')}
            </Button>
            <Button variant="secondary" disabled={waiting.checking} onClick={() => onStartAnyway(app.id)}>
              {t('Abrir igualmente')}
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}
