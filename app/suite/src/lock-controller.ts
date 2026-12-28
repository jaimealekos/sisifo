// Bloqueo con PIN en marcha: qué está bloqueado, desde cuándo y qué se hará al desbloquear.
// Sin Electron: el anfitrión aporta los ajustes, el reloj y lo que se ve.

import { hashPin, IdleLockTimer, shouldLock, verifyAttempt, waitRemaining } from './lock.ts';
import type { IdleLockMinutes, LockClock, LockoutState, LockTrigger, StoredPin } from './lock.ts';
import type { PinOutcome } from './suite-preload.ts';

/** Con más actividad que esto, el contador no se reinicia: mover el ratón da decenas de avisos por segundo. */
const ACTIVITY_THROTTLE_MS = 1000;

export interface LockSettings {
  pin: StoredPin | null;
  pinLockout: LockoutState;
  pinIdleMinutes: IdleLockMinutes;
}

export interface LockDeps {
  clock: LockClock;
  read(): LockSettings;
  /** Guarda en disco antes de resolver: los fallos deben sobrevivir a un cierre brusco. */
  save(patch: Partial<LockSettings>): Promise<void>;
  /** Se acaba de bloquear: ocultar las apps y enseñar el PIN. */
  onLock(): void;
  /** Se acaba de desbloquear: volver a la app activa. */
  onUnlock(): void;
  log(message: string): void;
}

export interface LockController {
  readonly locked: boolean;
  /** Hasta cuándo no se admite otro intento (ms de época); null si ya se puede. */
  retryAt(): number | null;
  /** Bloquea si hay PIN y el motivo lo pide. */
  trigger(reason: LockTrigger): void;
  /** El usuario ha tocado Sísifo. */
  activity(): void;
  unlock(pin: string): Promise<PinOutcome>;
  /** Pone, cambia o quita (`next: null`) el PIN; si ya hay uno, `current` tiene que acertar. */
  setPin(current: string | null, next: string | null): Promise<PinOutcome>;
  setIdleMinutes(minutes: IdleLockMinutes): Promise<void>;
  /** Hace algo ahora o, si está bloqueado, en cuanto se desbloquee, por orden. */
  whenUnlocked(action: () => void): void;
}

export function createLockController(deps: LockDeps): LockController {
  const { clock } = deps;
  let locked = false;
  let lastActivity = clock.now();
  let waiting: Array<() => void> = [];
  /** Los intentos van de uno en uno: dos a la vez contarían como un solo fallo. */
  let attempts: Promise<unknown> = Promise.resolve();

  const idleTimer = new IdleLockTimer(clock, deps.read().pinIdleMinutes, () => trigger('idle'));

  function trigger(reason: LockTrigger): void {
    const timeout = deps.read().pinIdleMinutes * 60_000;
    // El temporizador solo vence cuando ha pasado el plazo entero sin actividad.
    if (!shouldLock(reason, { hasPin: deps.read().pin !== null, locked, idleMs: timeout, idleTimeoutMs: timeout })) return;
    locked = true;
    idleTimer.stop();
    deps.onLock();
  }

  function retryAt(): number | null {
    const { pinLockout } = deps.read();
    return waitRemaining(pinLockout, clock.now()) > 0 ? pinLockout.blockedUntil : null;
  }

  function run(action: () => void): void {
    try {
      action();
    } catch (error) {
      deps.log(`Falló una acción pedida con Sísifo bloqueado: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function attempt(pin: string): Promise<PinOutcome> {
    const { pin: stored, pinLockout } = deps.read();
    const result = await verifyAttempt(pin, stored, pinLockout, clock.now());
    if (result.state !== pinLockout) await deps.save({ pinLockout: result.state });
    return { ok: result.ok, retryAt: retryAt() };
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = attempts.then(task);
    attempts = result.catch(() => undefined); // el fallo ya lo recibe quien lo pidió
    return result;
  }

  if (deps.read().pin !== null) idleTimer.start();

  return {
    get locked() {
      return locked;
    },
    retryAt,
    trigger,

    activity(): void {
      const now = clock.now();
      if (locked || now - lastActivity < ACTIVITY_THROTTLE_MS) return;
      lastActivity = now;
      idleTimer.reset();
    },

    unlock: (pin) =>
      enqueue(async () => {
        if (!locked) return { ok: true, retryAt: null };
        const outcome = await attempt(pin);
        if (!outcome.ok) return outcome;
        locked = false;
        idleTimer.start();
        deps.onUnlock();
        const actions = waiting;
        waiting = [];
        actions.forEach(run);
        return outcome;
      }),

    setPin: (current, next) =>
      enqueue(async () => {
        if (deps.read().pin !== null) {
          const outcome = await attempt(current ?? '');
          if (!outcome.ok) return outcome;
        }
        await deps.save({ pin: next === null ? null : await hashPin(next) });
        if (next === null) idleTimer.stop();
        else idleTimer.start();
        return { ok: true, retryAt: null };
      }),

    async setIdleMinutes(minutes): Promise<void> {
      await deps.save({ pinIdleMinutes: minutes });
      idleTimer.setMinutes(minutes);
    },

    whenUnlocked(action): void {
      if (locked) waiting.push(action);
      else run(action);
    },
  };
}
