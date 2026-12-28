// PIN de bloqueo: scrypt con sal, espera tras fallos y disparadores del bloqueo.
// Lógica pura con el reloj inyectado donde hay temporizadores.

import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { t } from './i18n/index.ts';

export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 12;
const PIN_PATTERN = /^\d{4,12}$/;

/** Fallos seguidos antes de empezar a esperar. */
export const FAILURES_BEFORE_WAIT = 5;
/** Primera espera, en ms. */
export const INITIAL_WAIT_MS = 30_000;
/** Espera máxima, en ms (15 min). */
export const MAX_WAIT_MS = 15 * 60_000;

export const IDLE_LOCK_CHOICES = [1, 5, 15, 60] as const;
export type IdleLockMinutes = (typeof IDLE_LOCK_CHOICES)[number];
export const DEFAULT_IDLE_LOCK_MINUTES: IdleLockMinutes = 5;

const SALT_BYTES = 16;
const KEY_BYTES = 32;
const SCRYPT_COST = 16_384;

export interface StoredPin {
  /** Sal en hexadecimal. */
  salt: string;
  /** Derivado scrypt en hexadecimal. */
  hash: string;
}

export interface LockoutState {
  /** Fallos seguidos desde el último acierto. */
  failures: number;
  /** Epoch ms hasta el que no se admite otro intento; 0 si no hay espera. */
  blockedUntil: number;
}

export interface AttemptResult {
  ok: boolean;
  state: LockoutState;
  /** Espera restante en ms; 0 cuando se pudo comprobar el PIN. */
  waitMs: number;
}

export type LockTrigger = 'startup' | 'hide' | 'idle' | 'suspend' | 'lock-screen';

export interface LockContext {
  hasPin: boolean;
  locked: boolean;
  /** Tiempo sin usar la app, en ms. */
  idleMs: number;
  /** Límite elegido, en ms. */
  idleTimeoutMs: number;
}

/** Reloj y temporizadores inyectables para pruebas y control. */
export interface LockClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const SYSTEM_CLOCK: LockClock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function scrypt(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      keylen,
      { N: SCRYPT_COST, r: 8, p: 1 },
      (error, key) => {
        if (error !== null) reject(error);
        else resolve(key);
      },
    );
  });
}

function isHex(value: unknown, bytes: number): value is string {
  return typeof value === 'string' && new RegExp(`^[0-9a-f]{${bytes * 2}}$`).test(value);
}

export function isValidPin(pin: string): boolean {
  return typeof pin === 'string' && PIN_PATTERN.test(pin);
}

/** Deriva scrypt con sal nueva. Lanza si el PIN no tiene de 4 a 12 cifras. */
export async function hashPin(pin: string): Promise<StoredPin> {
  if (!isValidPin(pin)) throw new Error(t('El PIN debe tener entre 4 y 12 cifras.'));
  const salt = randomBytes(SALT_BYTES);
  const key = await scrypt(pin, salt, KEY_BYTES);
  return { salt: salt.toString('hex'), hash: key.toString('hex') };
}

/** Compara en tiempo constante el PIN con el guardado; nunca lanza por datos corruptos. */
export async function verifyPin(pin: string, stored: StoredPin | null | undefined): Promise<boolean> {
  if (stored === null || stored === undefined) return false;
  if (!isHex(stored.salt, SALT_BYTES) || !isHex(stored.hash, KEY_BYTES)) return false;
  if (!isValidPin(pin)) return false;
  const key = await scrypt(pin, Buffer.from(stored.salt, 'hex'), KEY_BYTES);
  const expected = Buffer.from(stored.hash, 'hex');
  return timingSafeEqual(key, expected);
}

/** Espera que corresponde tras `failures` fallos seguidos. */
export function waitForFailures(failures: number): number {
  if (failures < FAILURES_BEFORE_WAIT) return 0;
  const exponent = failures - FAILURES_BEFORE_WAIT;
  return Math.min(INITIAL_WAIT_MS * 2 ** exponent, MAX_WAIT_MS);
}

/** Milisegundos que faltan para poder intentar el PIN; 0 si no hay espera. */
export function waitRemaining(state: LockoutState, now: number): number {
  return Math.max(0, state.blockedUntil - now);
}

/** Aplica un fallo al estado persistido; el siguiente intento esperará si toca. */
export function recordFailure(state: LockoutState, now: number): LockoutState {
  const failures = Math.max(0, Math.floor(state.failures)) + 1;
  const wait = waitForFailures(failures);
  return { failures, blockedUntil: wait > 0 ? now + wait : 0 };
}

export function clearLockout(): LockoutState {
  return { failures: 0, blockedUntil: 0 };
}

/**
 * Intenta un PIN respetando la espera. Durante la espera no se comprueba el PIN, ni siquiera
 * el correcto; el estado devuelto es el que hay que guardar para sobrevivir a un reinicio.
 */
export async function verifyAttempt(
  pin: string,
  stored: StoredPin | null | undefined,
  state: LockoutState,
  now: number,
): Promise<AttemptResult> {
  const remaining = waitRemaining(state, now);
  if (remaining > 0) return { ok: false, state, waitMs: remaining };
  if (await verifyPin(pin, stored)) return { ok: true, state: clearLockout(), waitMs: 0 };
  const next = recordFailure(state, now);
  return { ok: false, state: next, waitMs: waitForFailures(next.failures) };
}

/** PIN guardado en los ajustes; si falta o está estropeado, sin bloqueo (no se podría acertar nunca). */
export function parseStoredPin(value: unknown): StoredPin | null {
  if (value === null || typeof value !== 'object') return null;
  const { salt, hash } = value as { salt?: unknown; hash?: unknown };
  return isHex(salt, SALT_BYTES) && isHex(hash, KEY_BYTES) ? { salt, hash } : null;
}

export function parseLockoutState(value: unknown): LockoutState {
  if (value === null || typeof value !== 'object') return clearLockout();
  const candidate = value as { failures?: unknown; blockedUntil?: unknown };
  const failures =
    typeof candidate.failures === 'number' && Number.isFinite(candidate.failures)
      ? Math.max(0, Math.floor(candidate.failures))
      : 0;
  const blockedUntil =
    typeof candidate.blockedUntil === 'number' && Number.isFinite(candidate.blockedUntil)
      ? Math.max(0, candidate.blockedUntil)
      : 0;
  return { failures, blockedUntil };
}

export function parseIdleLockMinutes(value: unknown): IdleLockMinutes {
  return value === 1 || value === 5 || value === 15 || value === 60
    ? value
    : DEFAULT_IDLE_LOCK_MINUTES;
}

/** Decide si un evento debe mostrar la pantalla del PIN. */
export function shouldLock(trigger: LockTrigger, context: LockContext): boolean {
  if (!context.hasPin || context.locked) return false;
  if (trigger === 'idle') return context.idleMs >= context.idleTimeoutMs;
  return true;
}

/** Programa el cierre por inactividad con el reloj inyectado. */
export class IdleLockTimer {
  private readonly clock: LockClock;
  private readonly onIdle: () => void;
  private idleMinutes: IdleLockMinutes;
  private handle: unknown = null;
  private running = false;

  constructor(clock: LockClock, idleMinutes: IdleLockMinutes, onIdle: () => void) {
    this.clock = clock;
    this.idleMinutes = idleMinutes;
    this.onIdle = onIdle;
  }

  start(): void {
    this.running = true;
    this.reset();
  }

  /** Reinicia la cuenta tras actividad del usuario. */
  reset(): void {
    if (!this.running) return;
    if (this.handle !== null) this.clock.clearTimeout(this.handle);
    this.handle = this.clock.setTimeout(() => {
      this.handle = null;
      this.onIdle();
    }, this.idleMinutes * 60_000);
  }

  stop(): void {
    this.running = false;
    if (this.handle !== null) {
      this.clock.clearTimeout(this.handle);
      this.handle = null;
    }
  }

  setMinutes(minutes: IdleLockMinutes): void {
    this.idleMinutes = minutes;
    if (this.running) this.reset();
  }
}
