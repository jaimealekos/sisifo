// Pruebas del ayudante de limpieza LIFO: orden inverso, tolerancia a fallos y
// propagación del error.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { defer, type CleanupTarget } from '../../core/test/support/cleanup.ts';

interface FakeContext extends CleanupTarget {
  run: () => Promise<void>;
}

/** Contexto mínimo: guarda los `after` registrados y los ejecuta al pedirlo. */
function fakeContext(): FakeContext {
  const hooks: Array<() => void | Promise<void>> = [];
  return {
    after: (fn) => {
      hooks.push(fn);
    },
    run: async () => {
      for (const hook of hooks) await hook();
    },
  };
}

describe('defer', () => {
  it('registra un solo after y ejecuta las limpiezas en orden inverso', async () => {
    const ctx = fakeContext();
    const order: string[] = [];
    defer(ctx, () => {
      order.push('primera');
    });
    defer(ctx, () => {
      order.push('segunda');
    });
    defer(ctx, () => {
      order.push('tercera');
    });

    await ctx.run();

    assert.deepEqual(order, ['tercera', 'segunda', 'primera']);
  });

  it('ejecuta todas aunque una lance y relanza su error', async () => {
    const ctx = fakeContext();
    const order: string[] = [];
    defer(ctx, () => {
      order.push('primera');
    });
    defer(ctx, () => {
      order.push('segunda');
      throw new Error('boom');
    });
    defer(ctx, () => {
      order.push('tercera');
    });

    await assert.rejects(ctx.run(), /boom/);
    assert.deepEqual(order, ['tercera', 'segunda', 'primera']);
  });

  it('con varias limpiezas que lanzan agrupa los errores en AggregateError', async () => {
    const ctx = fakeContext();
    defer(ctx, () => {
      throw new Error('uno');
    });
    defer(ctx, () => {
      throw new Error('dos');
    });

    await assert.rejects(ctx.run(), (error: unknown) => {
      assert.ok(error instanceof AggregateError);
      assert.equal((error as AggregateError).errors.length, 2);
      return true;
    });
  });

  it('espera a las limpiezas asíncronas', async () => {
    const ctx = fakeContext();
    const order: string[] = [];
    defer(ctx, async () => {
      await new Promise((done) => setTimeout(done, 5));
      order.push('lenta');
    });
    defer(ctx, () => {
      order.push('rápida');
    });

    await ctx.run();

    assert.deepEqual(order, ['rápida', 'lenta']);
  });
});
