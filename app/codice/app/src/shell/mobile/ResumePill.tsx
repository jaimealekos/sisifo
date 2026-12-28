// Píldora flotante de reanudación del iPhone.
// Una línea de progreso de 2 px bajo la barra superior y, encima, el aviso del estado.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.tsx';
import { useShell } from '../AppState.ts';
import { syncPercent } from '../sync-indicator.tsx';
import {
  PILL_FADE_MS,
  PILL_OK_MS,
  PILL_SLOW_CYCLE_MS,
  resumePillState,
  type ResumePillKind,
  type ResumePillState,
} from './resume-pill-model.ts';

const ICON_SIZE = 13;
const RING_RADIUS = 5.5;
const RING_STROKE = 1.5;

const ICONS: Record<Exclude<ResumePillKind, 'syncing'>, { name: string; tone: string; spin?: boolean }> = {
  resuming: { name: 'loader-circle', tone: 'accent', spin: true },
  synced: { name: 'circle-check', tone: 'green' },
  offline: { name: 'cloud-off', tone: 'muted' },
  warning: { name: 'triangle-alert', tone: 'orange' },
};

export function ResumePill() {
  const shell = useShell();
  const linked = shell.ref.remoteVaultId !== null;
  const status = shell.sync.status;
  const progress = shell.sync.progress;

  // Marcas de tiempo de la reanudación, que decide el modelo puro.
  const [resuming, setResuming] = useState(true);
  const [slow, setSlow] = useState(false);
  const [ok, setOk] = useState(false);
  const [fading, setFading] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // En segundo plano no corre ningún temporizador de la píldora.
  const [visible, setVisible] = useState(document.visibilityState !== 'hidden');

  // Al arrancar y cada vez que vuelve a primer plano empieza una reanudación.
  useEffect(() => {
    const onVisibility = (): void => {
      setVisible(document.visibilityState !== 'hidden');
      if (document.visibilityState !== 'visible') return;
      setResuming(true);
      setOk(false);
      setFading(false);
      setDismissed(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Al dejar `syncing`, si veníamos de reanudación o ciclo lento, «Sincronizado».
  const previous = useRef(status);
  useEffect(() => {
    const before = previous.current;
    previous.current = status;
    if (status === 'syncing') {
      setOk(false);
      setFading(false);
      return;
    }
    if (before === 'syncing' && status === 'idle' && (resuming || slow)) {
      setResuming(false);
      setSlow(false);
      setOk(true);
    }
    if (status !== 'offline') setDismissed(false);
  }, [status, resuming, slow]);

  // «Sincronizado» se queda PILL_OK_MS y se desvanece PILL_FADE_MS.
  useEffect(() => {
    if (!ok || !visible) return;
    const fade = globalThis.setTimeout(() => setFading(true), PILL_OK_MS);
    const hide = globalThis.setTimeout(() => {
      setOk(false);
      setFading(false);
    }, PILL_OK_MS + PILL_FADE_MS);
    return () => {
      globalThis.clearTimeout(fade);
      globalThis.clearTimeout(hide);
    };
  }, [ok, visible]);

  // Ciclo lento: si sigue sincronizando tras el umbral, la píldora sale.
  useEffect(() => {
    if (status !== 'syncing' || !visible) {
      setSlow(false);
      return;
    }
    if (slow) return;
    const timer = globalThis.setTimeout(() => setSlow(true), PILL_SLOW_CYCLE_MS);
    return () => globalThis.clearTimeout(timer);
  }, [status, slow, visible]);

  // Reanudación sin señales: si el estado sigue en reposo, se da por asentada.
  useEffect(() => {
    if (!resuming || status !== 'idle' || !visible) return;
    const timer = globalThis.setTimeout(() => {
      setResuming(false);
      setOk(true);
    }, PILL_SLOW_CYCLE_MS);
    return () => globalThis.clearTimeout(timer);
  }, [resuming, status, visible]);

  const state = resumePillState({
    linked,
    sync: shell.sync,
    conflicts: shell.conflicts.length,
    resuming,
    slow,
    ok,
  });
  const hidden = state === null || (state.dismissible && dismissed);

  const onSelect = (): void => {
    if (state === null) return;
    if (state.dismissible) {
      setDismissed(true);
      return;
    }
    if (shell.conflicts.length > 0) shell.openConflict(shell.conflicts[0]!);
    else shell.openSyncView();
  };

  if (!linked) return null;

  return (
    <>
      {progress !== null && progress.total > 0 ? (
        <div className="mobile-sync-progress" aria-hidden="true">
          <div className="mobile-sync-progress-fill" style={{ width: `${syncPercent(progress)}%` }} />
        </div>
      ) : null}
      {!hidden && state !== null ? (
        <button
          type="button"
          className={`resume-pill is-${state.kind}${fading ? ' is-out' : ''}`}
          role="status"
          aria-live="polite"
          onClick={onSelect}
        >
          <PillIcon state={state} />
          <span className="resume-pill-label">{state.label}</span>
        </button>
      ) : null}
    </>
  );
}

function PillIcon(p: { state: ResumePillState }) {
  if (p.state.kind === 'syncing') return <ProgressRing percent={p.state.percent} />;
  const icon = ICONS[p.state.kind];
  return (
    <Icon
      name={icon.name}
      size={ICON_SIZE}
      className={`resume-pill-icon is-${icon.tone}${icon.spin === true ? ' is-spin' : ''}`}
    />
  );
}

/** Anillo de progreso: arco = porcentaje del ciclo en curso. */
function ProgressRing(p: { percent: number }) {
  const circumference = 2 * Math.PI * RING_RADIUS;
  const dash = (p.percent / 100) * circumference;
  return (
    <svg className="resume-pill-ring" width={ICON_SIZE} height={ICON_SIZE} viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`} aria-hidden="true">
      <circle cx={ICON_SIZE / 2} cy={ICON_SIZE / 2} r={RING_RADIUS} fill="none" stroke="currentColor" strokeWidth={RING_STROKE} opacity={0.25} />
      <circle
        cx={ICON_SIZE / 2}
        cy={ICON_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth={RING_STROKE}
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circumference - dash}`}
        transform={`rotate(-90 ${ICON_SIZE / 2} ${ICON_SIZE / 2})`}
      />
    </svg>
  );
}
