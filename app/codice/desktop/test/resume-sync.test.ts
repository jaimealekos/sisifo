import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { FOCUS_SYNC_MIN_MS, createResumeSync, type SyncableSession } from '../src/host/resume-sync.ts';

function fakeSession(linked = true): SyncableSession & { calls: number } {
  const session = {
    linked,
    calls: 0,
    syncNow: async (): Promise<unknown> => {
      session.calls += 1;
      return {};
    },
  };
  return session;
}

function captureConsole(method: 'warn'): { calls: unknown[][]; restore: () => void } {
  const original = console[method];
  const calls: unknown[][] = [];
  console[method] = (...args: unknown[]) => {
    calls.push(args);
  };
  return { calls, restore: () => (console[method] = original) };
}

describe('createResumeSync', () => {
  it('onResume y onUnlockScreen sincronizan todas las sesiones abiertas', () => {
    const a = fakeSession();
    const b = fakeSession();
    const handlers = createResumeSync(() => [a, b]);

    handlers.onResume();
    handlers.onUnlockScreen();

    assert.equal(a.calls, 2);
    assert.equal(b.calls, 2);
  });

  it('consulta las sesiones en cada llamada: ve las abiertas después', () => {
    const sessions: SyncableSession[] = [];
    const handlers = createResumeSync(() => sessions);
    const a = fakeSession();
    sessions.push(a);

    handlers.onResume();

    assert.equal(a.calls, 1);
  });

  it('onFocus respeta el mínimo entre llamadas y no lo aplica a resume/unlock', async () => {
    let clock = 0;
    const session = fakeSession();
    const handlers = createResumeSync(() => [session], () => clock);

    handlers.onFocus();
    assert.equal(session.calls, 1);

    clock = FOCUS_SYNC_MIN_MS - 1;
    handlers.onFocus();
    assert.equal(session.calls, 1, 'dentro del mínimo no sincroniza');

    clock = FOCUS_SYNC_MIN_MS;
    handlers.onFocus();
    assert.equal(session.calls, 2, 'al alcanzar el mínimo vuelve a sincronizar');

    // resume/unlock-screen ignoran el mínimo del foco.
    handlers.onResume();
    handlers.onUnlockScreen();
    assert.equal(session.calls, 4);

    await delay(0);
  });

  it('un syncNow que falla no lanza: lo registra con console.warn', async () => {
    const capture = captureConsole('warn');
    try {
      const failing: SyncableSession = {
        syncNow: async () => {
          throw new Error('sin red');
        },
      };
      const handlers = createResumeSync(() => [failing]);
      handlers.onResume();
      await delay(0);
      assert.equal(capture.calls.length, 1);
    } finally {
      capture.restore();
    }
  });

  it('no llama a syncNow en sesiones sin motor y no avisa', async () => {
    const linked = fakeSession();
    const unlinked = fakeSession(false);
    const capture = captureConsole('warn');
    try {
      const handlers = createResumeSync(() => [linked, unlinked]);
      handlers.onResume();
      handlers.onUnlockScreen();
      handlers.onFocus();
      await delay(0);
      assert.equal(linked.calls, 3);
      assert.equal(unlinked.calls, 0);
      assert.equal(capture.calls.length, 0);
    } finally {
      capture.restore();
    }
  });
});
