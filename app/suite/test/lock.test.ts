// Pruebas del PIN, la espera tras fallos y los disparadores del bloqueo.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../../suite-ui/src/i18n/index.ts';
import {
  DEFAULT_IDLE_LOCK_MINUTES,
  IdleLockTimer,
  INITIAL_WAIT_MS,
  MAX_WAIT_MS,
  hashPin,
  isValidPin,
  parseIdleLockMinutes,
  parseLockoutState,
  shouldLock,
  verifyAttempt,
  verifyPin,
  waitForFailures,
  type LockClock,
  type LockoutState,
} from '../src/lock.ts';

afterEach(() => setLanguage('es'));

class FakeClock implements LockClock {
  time = 0;
  next = 1;
  tasks = new Map<number, { at: number; callback: () => void }>();

  now(): number {
    return this.time;
  }

  setTimeout(callback: () => void, ms: number): unknown {
    const id = this.next++;
    this.tasks.set(id, { at: this.time + ms, callback });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.tasks.delete(handle as number);
  }

  advance(ms: number): void {
    this.time += ms;
    for (;;) {
      const due = [...this.tasks.entries()]
        .filter(([, task]) => task.at <= this.time)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (due === undefined) break;
      this.tasks.delete(due[0]);
      due[1].callback();
    }
  }
}

test('el PIN exige entre 4 y 12 cifras', () => {
  assert.equal(isValidPin('1234'), true);
  assert.equal(isValidPin('123456789012'), true);
  assert.equal(isValidPin('123'), false);
  assert.equal(isValidPin('1234567890123'), false);
  assert.equal(isValidPin('12a4'), false);
  assert.equal(isValidPin(' 1234'), false);
});

test('se guarda scrypt con sal y se comprueba sin el PIN', async () => {
  const stored = await hashPin('2468');
  assert.match(stored.salt, /^[0-9a-f]{32}$/);
  assert.match(stored.hash, /^[0-9a-f]{64}$/);
  assert.equal(stored.hash.includes('2468'), false);
  assert.equal(await verifyPin('2468', stored), true);
  assert.equal(await verifyPin('1357', stored), false);
  const other = await hashPin('2468');
  assert.notEqual(other.hash, stored.hash);
  assert.notEqual(other.salt, stored.salt);
  await assert.rejects(() => hashPin('12'), /4 y 12 cifras/);
});

test('tras 5 fallos hay 30 s de espera que se dobla hasta 15 min', async () => {
  const stored = await hashPin('2468');
  let state: LockoutState = { failures: 0, blockedUntil: 0 };
  let now = 1_000_000;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const result = await verifyAttempt('0000', stored, state, now);
    assert.equal(result.ok, false);
    assert.equal(result.waitMs, 0);
    state = result.state;
  }
  const fifth = await verifyAttempt('0000', stored, state, now);
  assert.equal(fifth.waitMs, INITIAL_WAIT_MS);
  assert.equal(fifth.state.blockedUntil, now + INITIAL_WAIT_MS);
  state = fifth.state;

  const during = await verifyAttempt('2468', stored, state, now + 1000);
  assert.equal(during.ok, false);
  assert.equal(during.waitMs, INITIAL_WAIT_MS - 1000);
  assert.deepEqual(during.state, state);

  now += INITIAL_WAIT_MS;
  const sixth = await verifyAttempt('0000', stored, state, now);
  assert.equal(sixth.waitMs, 60_000);
  assert.equal(sixth.state.failures, 6);
  const duringSixth = await verifyAttempt('0000', stored, sixth.state, now + 1);
  assert.equal(duringSixth.waitMs, 59_999);
  assert.equal(waitForFailures(13), MAX_WAIT_MS);

  const success = await verifyAttempt('2468', stored, sixth.state, now + 60_000);
  assert.equal(success.ok, true);
  assert.deepEqual(success.state, { failures: 0, blockedUntil: 0 });
});

test('la espera guardada sobrevive a un reinicio', async () => {
  const stored = await hashPin('2468');
  let state: LockoutState = { failures: 5, blockedUntil: 50_000 };
  const reloaded = parseLockoutState(state);
  assert.deepEqual(reloaded, state);
  const result = await verifyAttempt('2468', stored, reloaded, 40_000);
  assert.equal(result.ok, false);
  assert.equal(result.waitMs, 10_000);
  assert.equal(parseLockoutState('basura').blockedUntil, 0);
});

test('se bloquea al arrancar, ocultar, suspender, cerrar sesión o pasar el tiempo',
  () => {
    assert.equal(shouldLock('startup', { hasPin: false, locked: false, idleMs: 0, idleTimeoutMs: 300_000 }), false);
    assert.equal(shouldLock('startup', { hasPin: true, locked: false, idleMs: 0, idleTimeoutMs: 300_000 }), true);
    assert.equal(shouldLock('hide', { hasPin: true, locked: false, idleMs: 0, idleTimeoutMs: 300_000 }), true);
    assert.equal(shouldLock('suspend', { hasPin: true, locked: false, idleMs: 0, idleTimeoutMs: 300_000 }), true);
    assert.equal(shouldLock('lock-screen', { hasPin: true, locked: false, idleMs: 0, idleTimeoutMs: 300_000 }), true);
    assert.equal(shouldLock('idle', { hasPin: true, locked: false, idleMs: 299_999, idleTimeoutMs: 300_000 }), false);
    assert.equal(shouldLock('idle', { hasPin: true, locked: false, idleMs: 300_000, idleTimeoutMs: 300_000 }), true);
    assert.equal(shouldLock('hide', { hasPin: true, locked: true, idleMs: 0, idleTimeoutMs: 300_000 }), false);
  });

test('el temporizador de inactividad usa el reloj inyectado', () => {
  const clock = new FakeClock();
  let locked = 0;
  const timer = new IdleLockTimer(clock, DEFAULT_IDLE_LOCK_MINUTES, () => locked++);
  timer.start();
  clock.advance(4 * 60_000);
  assert.equal(locked, 0);
  timer.reset();
  clock.advance(4 * 60_000);
  assert.equal(locked, 0);
  clock.advance(60_000);
  assert.equal(locked, 1);
  timer.reset();
  clock.advance(5 * 60_000);
  assert.equal(locked, 2);
  timer.setMinutes(1);
  timer.reset();
  clock.advance(60_000);
  assert.equal(locked, 3);
  timer.stop();
  timer.reset();
  clock.advance(10 * 60_000);
  assert.equal(locked, 3);
});

test('los minutos de inactividad solo aceptan 1, 5, 15 o 60', () => {
  assert.equal(parseIdleLockMinutes(1), 1);
  assert.equal(parseIdleLockMinutes(15), 15);
  assert.equal(parseIdleLockMinutes(60), 60);
  assert.equal(parseIdleLockMinutes(7), 5);
  assert.equal(parseIdleLockMinutes('5'), 5);
});
