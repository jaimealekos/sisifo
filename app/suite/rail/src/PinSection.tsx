// Sección «Bloqueo» de Opciones: poner, cambiar y quitar el PIN y elegir cuándo pedirlo.

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '@suite/ui';
import type { PinIdleMinutes, PinOptions, PinOutcome, SuiteOptions } from '../../src/suite-preload.ts';
import { useKeepFocus } from './use-keep-focus.ts';
import { formatCountdown } from './WaitingScreen.tsx';
import { t } from './i18n/index.ts';

export interface PinSectionProps {
  pin: PinOptions;
  onChange: (patch: Partial<SuiteOptions>) => void;
  setPin?: (current: string | null, next: string | null) => Promise<PinOutcome>;
  /** Reloj inyectable para las pruebas. */
  now?: () => number;
}

type FormMode = 'create' | 'change' | 'remove';

const IDLE_CHOICES: readonly PinIdleMinutes[] = [1, 5, 15, 60];
const PIN_PATTERN = /^\d{4,12}$/;

function useTicker(active: boolean): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [active]);
}

function idleLabel(minutes: PinIdleMinutes): string {
  return minutes === 1 ? t('1 minuto') : t('{minutes} minutos', { minutes });
}

export function PinSection({ pin, onChange, setPin, now = Date.now }: PinSectionProps) {
  const keepFocus = useKeepFocus();
  const [mode, setMode] = useState<FormMode | null>(null);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [repeatPin, setRepeatPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retryAt, setRetryAt] = useState<number | null>(null);

  const remaining = retryAt === null ? 0 : retryAt - now();
  const waiting = remaining > 0;
  useTicker(waiting);

  const open = (next: FormMode): void => {
    setMode(next);
    setCurrentPin('');
    setNewPin('');
    setRepeatPin('');
    setError(null);
    setRetryAt(null);
  };

  const close = (): void => {
    setMode(null);
    setCurrentPin('');
    setNewPin('');
    setRepeatPin('');
    setError(null);
    setRetryAt(null);
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (mode === null || busy || waiting || setPin === undefined) return;
    const needsCurrent = mode === 'change' || mode === 'remove';
    if (needsCurrent && currentPin.length === 0) {
      setError(t('Escribe el PIN actual.'));
      return;
    }
    if (mode !== 'remove') {
      if (!PIN_PATTERN.test(newPin)) {
        setError(t('El PIN debe tener entre 4 y 12 cifras.'));
        return;
      }
      if (newPin !== repeatPin) {
        setError(t('Los PIN no coinciden.'));
        return;
      }
    }
    const current = needsCurrent ? currentPin : null;
    const next = mode === 'remove' ? null : newPin;
    setCurrentPin('');
    setNewPin('');
    setRepeatPin('');
    setError(null);
    setBusy(true);
    void setPin(current, next)
      .then((outcome) => {
        if (outcome.ok) {
          close();
          return;
        }
        setError(t('PIN incorrecto'));
        setRetryAt(outcome.retryAt);
      })
      .catch(() => {
        setError(t('No se pudo guardar el PIN.'));
      })
      .finally(() => setBusy(false));
  };

  return (
    <section {...keepFocus}>
      <h3 className="opt-section-title">{t('Bloqueo')}</h3>
      <p className="opt-desc opt-intro">{t('Evita que alguien curiosee. No cifra tus datos.')}</p>
      <div className="opt-group">
        <div className="opt-row pin-section-actions">
          {pin.enabled ? (
            <>
              <Button variant="secondary" disabled={setPin === undefined || busy} onClick={() => open('change')}>
                {t('Cambiar…')}
              </Button>
              <Button variant="secondary" disabled={setPin === undefined || busy} onClick={() => open('remove')}>
                {t('Quitar…')}
              </Button>
            </>
          ) : (
            <Button variant="secondary" disabled={setPin === undefined || busy} onClick={() => open('create')}>
              {t('Poner PIN…')}
            </Button>
          )}
        </div>
        {pin.enabled ? (
          <div className="opt-row">
            <span className="opt-text">
              <label className="opt-label" htmlFor="opt-pin-idle">
                {t('Pedirlo tras')}
              </label>
            </span>
            <select
              id="opt-pin-idle"
              className="select-input"
              value={pin.idleMinutes}
              onChange={(event) =>
                onChange({
                  pin: { ...pin, idleMinutes: Number(event.target.value) as PinIdleMinutes },
                })
              }
            >
              {IDLE_CHOICES.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {idleLabel(minutes)}
                </option>
              ))}
            </select>
            <span className="opt-desc">{t('sin usarlo')}</span>
          </div>
        ) : null}
        {mode !== null ? (
          <form className="opt-form pin-section-form" onSubmit={submit}>
            {mode === 'change' || mode === 'remove' ? (
              <div className="opt-field">
                <label className="opt-label" htmlFor="opt-pin-current">
                  {t('PIN actual')}
                </label>
                <input
                  id="opt-pin-current"
                  className="text-field-input"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  value={currentPin}
                  onChange={(event) => setCurrentPin(event.target.value)}
                />
              </div>
            ) : null}
            {mode !== 'remove' ? (
              <>
                <div className="opt-field">
                  <label className="opt-label" htmlFor="opt-pin-new">
                    {t('PIN nuevo')}
                  </label>
                  <input
                    id="opt-pin-new"
                    className="text-field-input"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    value={newPin}
                    onChange={(event) => setNewPin(event.target.value)}
                  />
                </div>
                <div className="opt-field">
                  <label className="opt-label" htmlFor="opt-pin-repeat">
                    {t('Repite el PIN')}
                  </label>
                  <input
                    id="opt-pin-repeat"
                    className="text-field-input"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    value={repeatPin}
                    onChange={(event) => setRepeatPin(event.target.value)}
                  />
                </div>
              </>
            ) : null}
            {error !== null ? (
              <p className="opt-error" role="alert">
                {error}
              </p>
            ) : null}
            {waiting ? (
              <p className="pin-countdown" role="status">
                {t('Prueba otra vez en {time}', { time: formatCountdown(remaining) })}
              </p>
            ) : null}
            <div className="opt-actions">
              <Button variant="secondary" type="button" disabled={busy} onClick={close}>
                {t('Cancelar')}
              </Button>
              <Button
                variant={mode === 'remove' ? 'danger' : 'primary'}
                type="submit"
                loading={busy}
                loadingText={t('Comprobando…')}
                disabled={waiting}
              >
                {mode === 'remove' ? t('Quitar PIN') : t('Guardar')}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </section>
  );
}
