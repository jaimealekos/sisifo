// Pantalla de bloqueo con PIN: ocupa toda la ventana, rail incluido, con fondo opaco.

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Icon } from '@suite/ui';
import type { WindowAction } from '../../src/suite-contract.ts';
import type { PinOutcome } from '../../src/suite-preload.ts';
import { formatCountdown } from './WaitingScreen.tsx';
import { t } from './i18n/index.ts';

export interface PinScreenProps {
  retryAt?: number | null;
  onUnlock: (pin: string) => Promise<PinOutcome>;
  onQuit: () => void;
  onWindowAction?: (action: WindowAction) => void;
  maximized?: boolean;
  onOverlay?: (on: boolean) => void;
  /** Reloj inyectable para las pruebas. */
  now?: () => number;
}

function useTicker(active: boolean): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [active]);
}

export function PinScreen({
  retryAt = null,
  onUnlock,
  onQuit,
  onWindowAction,
  maximized = false,
  onOverlay,
  now = Date.now,
}: PinScreenProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<number | null>(retryAt);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setLockedUntil(retryAt);
  }, [retryAt]);

  useEffect(() => {
    onOverlay?.(true);
    return () => onOverlay?.(false);
  }, [onOverlay]);

  const remaining = lockedUntil === null ? 0 : lockedUntil - now();
  const waiting = remaining > 0;
  useTicker(waiting);

  useEffect(() => {
    if (!waiting && !sending) inputRef.current?.focus();
  }, [waiting, sending]);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (sending || waiting || pin.length === 0) return;
    const value = pin;
    // El PIN no se queda en el estado en cuanto se manda.
    setPin('');
    setError(null);
    setSending(true);
    void onUnlock(value)
      .then((outcome) => {
        if (outcome.ok) return;
        setPin('');
        setError(t('PIN incorrecto'));
        setLockedUntil(outcome.retryAt);
      })
      .catch(() => {
        setPin('');
        setError(t('No se pudo comprobar el PIN.'));
      })
      .finally(() => setSending(false));
  };

  const controls: ReadonlyArray<{ action: WindowAction; icon: string; label: string }> = [
    { action: 'minimize', icon: 'minus', label: t('Minimizar') },
    maximized
      ? { action: 'maximize', icon: 'copy', label: t('Restaurar') }
      : { action: 'maximize', icon: 'square', label: t('Maximizar') },
    { action: 'close', icon: 'x', label: t('Cerrar') },
  ];

  return (
    <main className="pin" aria-labelledby="pin-title">
      <div className="locked-titlebar pin-titlebar">
        <span className="locked-app-name">{'Sísifo' /* // sin traducir */}</span>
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
      <div className="locked-body pin-body">
        <div className="locked-card pin-card">
          <svg className="pin-seal" viewBox="0 0 100 100" role="img" aria-label={'Sísifo' /* // sin traducir */}>
            <circle cx="50" cy="50" r="50" className="pin-seal-disc" />
            <path d="M0 85 L40 32 L58 55 L70 42 L100 85 Z" className="pin-seal-mountain" />
          </svg>
          <h1 className="locked-title" id="pin-title">
            {t('Escribe tu PIN')}
          </h1>
          <form className="pin-form" onSubmit={submit}>
            <input
              ref={inputRef}
              className="text-field-input pin-input"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              aria-label={t('Escribe tu PIN')}
              aria-invalid={error !== null}
              value={pin}
              disabled={waiting || sending}
              onChange={(event) => {
                setPin(event.target.value);
                if (error !== null) setError(null);
              }}
            />
            {error !== null ? (
              <p className="locked-error pin-error" role="alert">
                {error}
              </p>
            ) : null}
            {waiting ? (
              <p className="pin-countdown" role="status">
                {t('Prueba otra vez en {time}', { time: formatCountdown(remaining) })}
              </p>
            ) : null}
            <Button
              variant="primary"
              type="submit"
              loading={sending}
              loadingText={t('Comprobando…')}
              disabled={waiting || pin.length === 0}
            >
              {t('Desbloquear')}
            </Button>
          </form>
          <button type="button" className="pin-link" onClick={onQuit}>
            {t('Salir de Sísifo')}
          </button>
          <p className="locked-help pin-help">
            {t('¿Lo has olvidado? Cierra Sísifo y borra la línea "pin" de datos\\Sisifo\\settings.json.')}
          </p>
        </div>
      </div>
    </main>
  );
}
