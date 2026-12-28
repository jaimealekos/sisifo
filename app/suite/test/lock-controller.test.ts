import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearLockout, hashPin } from '../src/lock.ts';
import type { LockClock } from '../src/lock.ts';
import { createLockController } from '../src/lock-controller.ts';
import type { LockSettings } from '../src/lock-controller.ts';

function fakeClock() {
  let now = 1_000_000;
  let next = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  const clock: LockClock = {
    now: () => now,
    setTimeout: (run, ms) => {
      timers.set(++next, { at: now + ms, run });
      return next;
    },
    clearTimeout: (handle) => void timers.delete(handle as number),
  };
  return {
    clock,
    advance(ms: number): void {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.run();
      }
    },
  };
}

async function setup(pin: string | null = '1234', saved?: Partial<LockSettings>) {
  const time = fakeClock();
  const settings: LockSettings = {
    pin: pin === null ? null : await hashPin(pin),
    pinLockout: clearLockout(),
    pinIdleMinutes: 5,
    ...saved,
  };
  const events: string[] = [];
  const create = () =>
    createLockController({
      clock: time.clock,
      read: () => settings,
      save: async (patch) => void Object.assign(settings, patch),
      onLock: () => events.push('bloqueado'),
      onUnlock: () => events.push('desbloqueado'),
      log: (message) => events.push(message),
    });
  return { time, settings, events, create, lock: create() };
}

test('sin PIN no se bloquea nunca', async () => {
  const { lock, time, events } = await setup(null);
  for (const reason of ['startup', 'hide', 'suspend', 'lock-screen'] as const) lock.trigger(reason);
  time.advance(60 * 60_000);
  assert.equal(lock.locked, false);
  assert.deepEqual(events, []);
});

test('lo pedido con Sísifo bloqueado se hace al acertar, por orden y una sola vez', async () => {
  const { lock, events } = await setup();
  lock.trigger('startup');
  lock.whenUnlocked(() => events.push('a'));
  lock.whenUnlocked(() => {
    throw new Error('roto');
  });
  lock.whenUnlocked(() => events.push('b'));
  assert.deepEqual(await lock.unlock('9999'), { ok: false, retryAt: null });
  assert.deepEqual(events, ['bloqueado']);
  assert.deepEqual(await lock.unlock('1234'), { ok: true, retryAt: null });
  assert.deepEqual(events.filter((event) => !event.includes('roto')), ['bloqueado', 'desbloqueado', 'a', 'b']);
  lock.trigger('hide');
  await lock.unlock('1234');
  assert.equal(events.filter((event) => event === 'a').length, 1);
});

test('cinco fallos a la vez cuentan los cinco, y la espera sigue tras reiniciar', async () => {
  const { lock, create, time } = await setup();
  lock.trigger('startup');
  await Promise.all(Array.from({ length: 5 }, () => lock.unlock('0000')));
  const retryAt = lock.retryAt();
  assert.equal(retryAt, time.clock.now() + 30_000);

  const restarted = create();
  restarted.trigger('startup');
  assert.deepEqual(await restarted.unlock('1234'), { ok: false, retryAt });
  time.advance(30_000);
  assert.equal((await restarted.unlock('1234')).ok, true);
});

test('se bloquea tras el plazo sin uso, y usarlo lo aplaza', async () => {
  const { lock, time } = await setup();
  time.advance(4 * 60_000);
  lock.activity();
  time.advance(4 * 60_000);
  assert.equal(lock.locked, false);
  time.advance(60_000);
  assert.equal(lock.locked, true);
});

test('cambiar o quitar el PIN pide el actual, y sus fallos también cuentan', async () => {
  const { lock, settings } = await setup();
  const before = settings.pin;
  assert.equal((await lock.setPin(null, '5678')).ok, false);
  assert.equal((await lock.setPin('0000', null)).ok, false);
  assert.equal(settings.pin, before);
  assert.equal(settings.pinLockout.failures, 2);
  assert.equal((await lock.setPin('1234', '5678')).ok, true);
  lock.trigger('hide');
  assert.equal((await lock.unlock('5678')).ok, true);
  assert.equal((await lock.setPin('5678', null)).ok, true);
  assert.equal(settings.pin, null);
});

test('un PIN nuevo no válido se rechaza y deja el que había', async () => {
  const { lock, settings } = await setup(null);
  await assert.rejects(lock.setPin(null, '12a4'));
  assert.equal(settings.pin, null);
  assert.equal((await lock.setPin(null, '4321')).ok, true);
  assert.equal(JSON.stringify(settings).includes('4321'), false);
});
