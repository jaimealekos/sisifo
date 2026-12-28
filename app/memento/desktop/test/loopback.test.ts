import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { startLoopback } from '../src/host/loopback.ts';

describe('startLoopback', () => {
  it('recibe /oauth, resuelve con la URL completa y cierra el servidor', async () => {
    const session = await startLoopback(5_000);
    const response = await fetch(`${session.redirectUri}?code=c&state=s`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Ya puedes volver a Memento/);

    const received = await session.result;
    assert.equal(received, `${session.redirectUri}?code=c&state=s`);

    await session.close();
    await assert.rejects(fetch(session.redirectUri));
  });

  it('responde 404 en rutas que no son /oauth', async () => {
    const session = await startLoopback(5_000);
    const other = session.redirectUri.replace('/oauth', '/otra');
    const response = await fetch(other);
    assert.equal(response.status, 404);
    await session.close();
  });

  it('close es idempotente', async () => {
    const session = await startLoopback(5_000);
    await session.close();
    await session.close();
  });

  it('al agotar el tiempo el mensaje no nombra un proveedor concreto', async () => {
    const session = await startLoopback(10);
    await assert.rejects(session.result, (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /Se agotó el tiempo para completar el acceso; vuelve a intentarlo\./);
      assert.doesNotMatch(error.message, /Google/i);
      return true;
    });
    await session.close();
  });
});
