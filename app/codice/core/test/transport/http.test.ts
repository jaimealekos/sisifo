import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HttpTransport, listVaults, createVault, deleteVault } from '../../src/transport/http.ts';
import type { WebSocketLike } from '../../src/transport/http.ts';
import { NetworkError, ServerError } from '../../src/errors.ts';

interface RecordedCall {
  url: string;
  init: RequestInit;
}

function stubFetch(handler: (url: string, init: RequestInit) => Promise<Response>): {
  fetchImpl: typeof fetch;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const actualInit = init ?? {};
    calls.push({ url, init: actualInit });
    return handler(url, actualInit);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const FILE = {
  id: 'a1',
  path: 'notas/a.md',
  version: 3,
  hash: 'h1',
  size: 10,
  deleted: false,
  mtime: 1700000000000,
  device: 'dev',
  seq: 8,
};

describe('HttpTransport: getChanges', () => {
  it('construye la URL y convierte la respuesta a camelCase', async () => {
    const { fetchImpl, calls } = stubFetch(async () => json(200, { changes: [FILE], seq: 8, more: true, head: 20 }));
    const transport = new HttpTransport({
      baseUrl: 'https://codice.ts.net/api/v1',
      vault: 'Mi Vault',
      device: 'dev-1',
      fetch: fetchImpl,
    });
    const page = await transport.getChanges(5, 100);
    const call = calls[0]!;
    assert.equal(call.url, 'https://codice.ts.net/api/v1/vaults/Mi%20Vault/changes?since=5&limit=100');
    assert.equal((call.init.headers as Record<string, string>)['X-Codice-Device'], 'dev-1');
    assert.deepEqual(page, { changes: [FILE], seq: 8, more: true, head: 20 });
  });

  it('usa limit 500 por defecto', async () => {
    const { fetchImpl, calls } = stubFetch(async () => json(200, { changes: [], seq: 0, more: false, head: 0 }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await transport.getChanges(0);
    assert.equal(calls[0]!.url, 'https://h/api/vaults/v/changes?since=0&limit=500');
  });

  it('un cambio con un campo que falta lanza ServerError unknown', async () => {
    const { fetchImpl } = stubFetch(async () => json(200, { changes: [{ id: 'a1' }], seq: 1, more: false, head: 1 }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await assert.rejects(() => transport.getChanges(0), (err: unknown) => {
      assert.ok(err instanceof ServerError);
      assert.equal(err.status, 200);
      assert.equal(err.code, 'unknown');
      assert.ok(err.message.includes('path'));
      return true;
    });
  });
});

describe('HttpTransport: putFile y deleteFile', () => {
  it('putFile manda snake_case y devuelve 200 ok', async () => {
    const { fetchImpl, calls } = stubFetch(async () => json(200, { file: FILE }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    const result = await transport.putFile('a1', {
      opId: 'op-1',
      baseVersion: 3,
      path: 'notas/a.md',
      hash: 'h1',
      size: 10,
      mtime: 1700000000000,
    });
    const call = calls[0]!;
    assert.equal(call.url, 'https://h/api/vaults/v/files/a1');
    assert.equal(call.init.method, 'PUT');
    assert.equal((call.init.headers as Record<string, string>)['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(String(call.init.body)), {
      op_id: 'op-1',
      base_version: 3,
      path: 'notas/a.md',
      hash: 'h1',
      size: 10,
      mtime: 1700000000000,
    });
    assert.deepEqual(result, { ok: true, file: FILE });
  });

  it('putFile 409 version_conflict no lanza', async () => {
    const current = { ...FILE, version: 4 };
    const { fetchImpl } = stubFetch(async () => json(409, { code: 'version_conflict', message: 'conflicto', current }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    const result = await transport.putFile('a1', { opId: 'op', baseVersion: 3, path: 'a.md', hash: 'h', size: 1, mtime: 2 });
    assert.deepEqual(result, { ok: false, reason: 'version_conflict', current });
  });

  it('putFile 409 path_conflict no lanza', async () => {
    const current = { ...FILE, id: 'b2', path: 'notas/a.md' };
    const { fetchImpl } = stubFetch(async () => json(409, { code: 'path_conflict', message: 'ruta ocupada', current }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    const result = await transport.putFile('a1', { opId: 'op', baseVersion: 3, path: 'notas/a.md', hash: 'h', size: 1, mtime: 2 });
    assert.deepEqual(result, { ok: false, reason: 'path_conflict', current });
  });

  it('putFile 409 con código ajeno lanza ServerError', async () => {
    const { fetchImpl } = stubFetch(async () => json(409, { code: 'vault_exists', message: 'ya existe' }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await assert.rejects(
      () => transport.putFile('a1', { opId: 'op', baseVersion: 3, path: 'a.md', hash: 'h', size: 1, mtime: 2 }),
      (err: unknown) => {
        assert.ok(err instanceof ServerError);
        assert.equal(err.status, 409);
        assert.equal(err.code, 'vault_exists');
        return true;
      },
    );
  });

  it('deleteFile usa DELETE con cuerpo snake_case', async () => {
    const { fetchImpl, calls } = stubFetch(async () => json(200, { file: { ...FILE, version: 4 } }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    const result = await transport.deleteFile('a1', { opId: 'op-2', baseVersion: 3 });
    const call = calls[0]!;
    assert.equal(call.init.method, 'DELETE');
    assert.deepEqual(JSON.parse(String(call.init.body)), { op_id: 'op-2', base_version: 3 });
    assert.deepEqual(result, { ok: true, file: { ...FILE, version: 4 } });
  });

  it('deleteFile 409 version_conflict no lanza', async () => {
    const current = { ...FILE, version: 4 };
    const { fetchImpl } = stubFetch(async () => json(409, { code: 'version_conflict', message: 'conflicto', current }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    const result = await transport.deleteFile('a1', { opId: 'op', baseVersion: 3 });
    assert.deepEqual(result, { ok: false, reason: 'version_conflict', current });
  });
});

describe('HttpTransport: getFile', () => {
  it('pide /files/{id} y convierte la respuesta', async () => {
    const { fetchImpl, calls } = stubFetch(async () => json(200, FILE));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    const file = await transport.getFile('a1');
    assert.equal(calls[0]!.url, 'https://h/api/vaults/v/files/a1');
    assert.equal(calls[0]!.init.method, 'GET');
    assert.deepEqual(file, FILE);
  });

  it('404 file_not_found lanza ServerError', async () => {
    const { fetchImpl } = stubFetch(async () => json(404, { code: 'file_not_found', message: 'no existe' }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await assert.rejects(() => transport.getFile('a1'), (err: unknown) => {
      assert.ok(err instanceof ServerError);
      assert.equal(err.code, 'file_not_found');
      return true;
    });
  });
});

describe('HttpTransport: blobs', () => {
  it('hasBlob: 200 → true, 404 → false, 500 → ServerError', async () => {
    for (const [status, expected] of [
      [200, true],
      [404, false],
    ] as const) {
      const { fetchImpl, calls } = stubFetch(async () => new Response(null, { status }));
      const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
      assert.equal(await transport.hasBlob('h1'), expected);
      assert.equal(calls[0]!.init.method, 'HEAD');
      assert.equal(calls[0]!.url, 'https://h/api/blobs/h1');
    }
    const { fetchImpl } = stubFetch(async () => json(500, { code: 'internal', message: 'fallo' }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await assert.rejects(() => transport.hasBlob('h1'), (err: unknown) => {
      assert.ok(err instanceof ServerError);
      assert.equal(err.status, 500);
      assert.equal(err.code, 'internal');
      return true;
    });
  });

  it('putBlob manda los bytes y acepta 200 y 201', async () => {
    for (const status of [200, 201]) {
      const { fetchImpl, calls } = stubFetch(async () => new Response(null, { status }));
      const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
      await transport.putBlob('h1', new Uint8Array([1, 2, 3]));
      const call = calls[0]!;
      assert.equal(call.init.method, 'PUT');
      assert.equal(call.url, 'https://h/api/blobs/h1');
      assert.equal((call.init.headers as Record<string, string>)['Content-Type'], 'application/octet-stream');
      assert.deepEqual(call.init.body, new Uint8Array([1, 2, 3]));
    }
  });

  it('putBlob 412 lanza ServerError con el code', async () => {
    const { fetchImpl } = stubFetch(async () => json(412, { code: 'blob_missing', message: 'sube el blob antes' }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await assert.rejects(() => transport.putBlob('h1', new Uint8Array([1])), (err: unknown) => {
      assert.ok(err instanceof ServerError);
      assert.equal(err.status, 412);
      assert.equal(err.code, 'blob_missing');
      return true;
    });
  });

  it('putBlob 400 lanza ServerError con el code', async () => {
    const { fetchImpl } = stubFetch(async () => json(400, { code: 'invalid_hash', message: 'hash inválido' }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await assert.rejects(() => transport.putBlob('h1', new Uint8Array([1])), (err: unknown) => {
      assert.ok(err instanceof ServerError);
      assert.equal(err.status, 400);
      assert.equal(err.code, 'invalid_hash');
      return true;
    });
  });

  it('getBlob devuelve los bytes exactos', async () => {
    const bytes = new Uint8Array([9, 8, 7]);
    const { fetchImpl } = stubFetch(async () => new Response(bytes, { status: 200 }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    assert.deepEqual(await transport.getBlob('h1'), bytes);
  });
});

describe('HttpTransport: listVersions', () => {
  it('convierte created_at a createdAt', async () => {
    const { fetchImpl, calls } = stubFetch(async () =>
      json(200, {
        versions: [
          { version: 2, path: 'a.md', hash: 'h', size: 4, deleted: false, mtime: 5, device: 'd', seq: 6, created_at: 1700000000000 },
        ],
      }),
    );
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    const versions = await transport.listVersions('a1');
    assert.equal(calls[0]!.url, 'https://h/api/vaults/v/files/a1/versions');
    assert.deepEqual(versions, [
      { version: 2, path: 'a.md', hash: 'h', size: 4, deleted: false, mtime: 5, device: 'd', seq: 6, createdAt: 1700000000000 },
    ]);
  });
});

describe('HttpTransport: errores de red y estado', () => {
  it('fetch que rechaza lanza NetworkError', async () => {
    const fetchImpl = (async () => {
      throw new Error('se cayó la conexión');
    }) as unknown as typeof fetch;
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await assert.rejects(() => transport.getChanges(0), NetworkError);
  });

  it('sin respuesta en timeoutMs aborta y lanza NetworkError', async () => {
    let aborted = false;
    const fetchImpl = ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('abortado'));
        });
      })) as unknown as typeof fetch;
    const transport = new HttpTransport({
      baseUrl: 'https://h/api',
      vault: 'v',
      device: 'd',
      fetch: fetchImpl,
      timeoutMs: 10,
    });
    await assert.rejects(() => transport.getChanges(0), NetworkError);
    assert.equal(aborted, true);
  });

  it('timeout a mitad de cuerpo también lanza NetworkError', async () => {
    let aborted = false;
    const { fetchImpl } = stubFetch(async (_url, init) => {
      const signal = init.signal;
      return {
        status: 200,
        ok: true,
        text: () =>
          new Promise<string>((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              aborted = true;
              reject(new Error('cortado'));
            });
          }),
      } as unknown as Response;
    });
    const transport = new HttpTransport({
      baseUrl: 'https://h/api',
      vault: 'v',
      device: 'd',
      fetch: fetchImpl,
      timeoutMs: 10,
    });
    await assert.rejects(() => transport.getChanges(0), NetworkError);
    assert.equal(aborted, true);
  });

  it('estado no previsto lanza ServerError con el code del cuerpo', async () => {
    const { fetchImpl } = stubFetch(async () => json(400, { code: 'invalid_device', message: 'dispositivo inválido' }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await assert.rejects(() => transport.getChanges(0), (err: unknown) => {
      assert.ok(err instanceof ServerError);
      assert.equal(err.status, 400);
      assert.equal(err.code, 'invalid_device');
      return true;
    });
  });

  it('cuerpo no JSON usa code unknown y el texto', async () => {
    const { fetchImpl } = stubFetch(async () => new Response('vaya', { status: 502 }));
    const transport = new HttpTransport({ baseUrl: 'https://h/api', vault: 'v', device: 'd', fetch: fetchImpl });
    await assert.rejects(() => transport.getChanges(0), (err: unknown) => {
      assert.ok(err instanceof ServerError);
      assert.equal(err.code, 'unknown');
      assert.ok(err.message.includes('vaya'));
      return true;
    });
  });
});

interface PendingTimer {
  fn: () => void;
  ms: number;
}

interface FakeTimers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  pending: Map<number, PendingTimer>;
  runNext: () => void;
  runAll: () => void;
}

function fakeTimers(): FakeTimers {
  let nextHandle = 1;
  const pending = new Map<number, PendingTimer>();
  return {
    setTimeout(fn, ms) {
      const handle = nextHandle++;
      pending.set(handle, { fn, ms });
      return handle;
    },
    clearTimeout(handle) {
      pending.delete(handle as number);
    },
    pending,
    runNext() {
      const entry = pending.entries().next();
      if (entry.done === true) throw new Error('No hay temporizador pendiente');
      const [handle, timer] = entry.value;
      pending.delete(handle);
      timer.fn();
    },
    runAll() {
      while (pending.size > 0) {
        const entry = pending.entries().next();
        if (entry.done === true) return;
        const [handle, timer] = entry.value;
        pending.delete(handle);
        timer.fn();
      }
    },
  };
}

function onlyPendingMs(pending: Map<number, PendingTimer>): number {
  assert.equal(pending.size, 1);
  return [...pending.values()][0]!.ms;
}

class FakeWebSocket implements WebSocketLike {
  static instances: FakeWebSocket[] = [];
  url: string;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }
}

class ThrowingWebSocket {
  static attempts = 0;
  constructor(_url: string) {
    ThrowingWebSocket.attempts++;
    throw new Error('no se pudo abrir el WebSocket');
  }
}

function makeTransport(timers: FakeTimers, WebSocket: unknown): HttpTransport {
  return new HttpTransport({
    baseUrl: 'https://codice.tail1234.ts.net/api/v1',
    vault: 'Mi Vault',
    device: 'dev 1',
    WebSocket: WebSocket as new (url: string) => WebSocketLike,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
  });
}

describe('HttpTransport: subscribe', () => {
  it('abre wss, entrega head y ignora mensajes basura', () => {
    FakeWebSocket.instances.length = 0;
    const timers = fakeTimers();
    const heads: number[] = [];
    const connections: boolean[] = [];
    const transport = makeTransport(timers, FakeWebSocket);
    const cancel = transport.subscribe(
      (seq) => heads.push(seq),
      (connected) => connections.push(connected),
    );

    const first = FakeWebSocket.instances[0]!;
    assert.equal(first.url, 'wss://codice.tail1234.ts.net/api/v1/vaults/Mi%20Vault/events?device=dev%201');

    first.onopen?.({});
    assert.deepEqual(connections, [true]);

    first.onmessage?.({ data: JSON.stringify({ type: 'head', seq: 7 }) });
    first.onmessage?.({ data: 'esto no es json' });
    first.onmessage?.({ data: JSON.stringify({ type: 'otra', seq: 8 }) });
    first.onmessage?.({ data: JSON.stringify({ type: 'head', seq: 'no-numero' }) });
    assert.deepEqual(heads, [7]);

    cancel();
  });

  it('al cerrar reconecta tras 1s y luego 2s', () => {
    FakeWebSocket.instances.length = 0;
    const timers = fakeTimers();
    const connections: boolean[] = [];
    const transport = makeTransport(timers, FakeWebSocket);
    const cancel = transport.subscribe(
      () => {},
      (connected) => connections.push(connected),
    );

    FakeWebSocket.instances[0]!.onclose?.({});
    assert.deepEqual(connections, [false]);
    assert.equal(onlyPendingMs(timers.pending), 1000);

    timers.runNext();
    assert.equal(FakeWebSocket.instances.length, 2);
    FakeWebSocket.instances[1]!.onclose?.({});
    assert.equal(onlyPendingMs(timers.pending), 2000);

    cancel();
  });

  it('onopen reinicia la espera a 1000 ms', () => {
    FakeWebSocket.instances.length = 0;
    const timers = fakeTimers();
    const transport = makeTransport(timers, FakeWebSocket);
    const cancel = transport.subscribe(
      () => {},
      () => {},
    );

    FakeWebSocket.instances[0]!.onclose?.({});
    timers.runNext();
    const second = FakeWebSocket.instances[1]!;
    second.onopen?.({});
    second.onclose?.({});
    assert.equal(onlyPendingMs(timers.pending), 1000);

    cancel();
  });

  it('tras 6 cierres seguidos la espera queda en 30000 ms', () => {
    FakeWebSocket.instances.length = 0;
    const timers = fakeTimers();
    const transport = makeTransport(timers, FakeWebSocket);
    const cancel = transport.subscribe(
      () => {},
      () => {},
    );

    const expected = [1000, 2000, 4000, 8000, 16000, 30000];
    for (let i = 0; i < expected.length; i++) {
      FakeWebSocket.instances[i]!.onclose?.({});
      assert.equal(onlyPendingMs(timers.pending), expected[i]);
      timers.runNext();
    }

    cancel();
  });

  it('cancelar impide reconexiones y callbacks', () => {
    FakeWebSocket.instances.length = 0;
    const timers = fakeTimers();
    const heads: number[] = [];
    const transport = makeTransport(timers, FakeWebSocket);
    const cancel = transport.subscribe(
      (seq) => heads.push(seq),
      () => {},
    );

    const first = FakeWebSocket.instances[0]!;
    first.onclose?.({});
    timers.runNext();
    const second = FakeWebSocket.instances[1]!;

    cancel();
    assert.equal(second.closed, true);
    assert.equal(timers.pending.size, 0);
    timers.runAll();
    assert.equal(FakeWebSocket.instances.length, 2);

    first.onmessage?.({ data: JSON.stringify({ type: 'head', seq: 99 }) });
    assert.deepEqual(heads, []);
  });

  it('si el constructor del WebSocket falla, trata como cierre y reprograma', () => {
    ThrowingWebSocket.attempts = 0;
    const timers = fakeTimers();
    const connections: boolean[] = [];
    const transport = makeTransport(timers, ThrowingWebSocket);
    const cancel = transport.subscribe(
      () => {},
      (connected) => connections.push(connected),
    );

    assert.equal(ThrowingWebSocket.attempts, 1);
    assert.deepEqual(connections, [false]);
    assert.equal(onlyPendingMs(timers.pending), 1000);

    timers.runNext();
    assert.equal(ThrowingWebSocket.attempts, 2);
    assert.deepEqual(connections, [false, false]);
    assert.equal(onlyPendingMs(timers.pending), 2000);

    cancel();
  });
});

describe('HttpTransport: reconnectNow', () => {
  it('corta la espera, conecta ya y no duplica sockets', () => {
    FakeWebSocket.instances.length = 0;
    const timers = fakeTimers();
    const transport = makeTransport(timers, FakeWebSocket);
    const cancel = transport.subscribe(
      () => {},
      () => {},
    );

    FakeWebSocket.instances[0]!.onclose?.({});
    assert.equal(onlyPendingMs(timers.pending), 1000);

    transport.reconnectNow();
    assert.equal(timers.pending.size, 0);
    assert.equal(FakeWebSocket.instances.length, 2);

    // El temporizador cancelado ya no puede abrir un tercer socket.
    timers.runAll();
    assert.equal(FakeWebSocket.instances.length, 2);

    cancel();
  });

  it('con el socket abierto o sin suscripción no hace nada', () => {
    FakeWebSocket.instances.length = 0;
    const timers = fakeTimers();
    const transport = makeTransport(timers, FakeWebSocket);

    transport.reconnectNow();
    assert.equal(FakeWebSocket.instances.length, 0);

    const cancel = transport.subscribe(
      () => {},
      () => {},
    );
    FakeWebSocket.instances[0]!.onopen?.({});
    transport.reconnectNow();
    assert.equal(FakeWebSocket.instances.length, 1);
    assert.equal(timers.pending.size, 0);

    cancel();
  });

  it('reinicia el retroceso a la base', () => {
    FakeWebSocket.instances.length = 0;
    const timers = fakeTimers();
    const transport = makeTransport(timers, FakeWebSocket);
    const cancel = transport.subscribe(
      () => {},
      () => {},
    );

    FakeWebSocket.instances[0]!.onclose?.({});
    timers.runNext();
    FakeWebSocket.instances[1]!.onclose?.({});
    assert.equal(onlyPendingMs(timers.pending), 2000);

    transport.reconnectNow();
    assert.equal(FakeWebSocket.instances.length, 3);

    FakeWebSocket.instances[2]!.onclose?.({});
    assert.equal(onlyPendingMs(timers.pending), 1000);

    cancel();
  });
});

describe('listVaults y createVault', () => {
  it('listVaults pide /vaults y convierte VaultInfo', async () => {
    const { fetchImpl, calls } = stubFetch(async () => json(200, { vaults: [{ name: 'Mi Vault', seq: 4, files: 2 }] }));
    const vaults = await listVaults({ baseUrl: 'https://h/api/v1/', device: 'dev-1', fetch: fetchImpl });
    assert.equal(calls[0]!.url, 'https://h/api/v1/vaults');
    assert.equal((calls[0]!.init.headers as Record<string, string>)['X-Codice-Device'], 'dev-1');
    assert.deepEqual(vaults, [{ name: 'Mi Vault', seq: 4, files: 2 }]);
  });

  it('createVault hace POST con el nombre y acepta 201', async () => {
    const { fetchImpl, calls } = stubFetch(async () => json(201, { name: 'Nuevo', seq: 0, files: 0 }));
    const vault = await createVault({ baseUrl: 'https://h/api/v1', device: 'd', fetch: fetchImpl }, 'Nuevo');
    const call = calls[0]!;
    assert.equal(call.url, 'https://h/api/v1/vaults');
    assert.equal(call.init.method, 'POST');
    assert.deepEqual(JSON.parse(String(call.init.body)), { name: 'Nuevo' });
    assert.deepEqual(vault, { name: 'Nuevo', seq: 0, files: 0 });
  });

  it('baseUrl con barra final no duplica', async () => {
    const { fetchImpl, calls } = stubFetch(async () => json(200, { vaults: [] }));
    await listVaults({ baseUrl: 'https://h/api/v1/', device: 'd', fetch: fetchImpl });
    assert.equal(calls[0]!.url, 'https://h/api/v1/vaults');
  });

  it('listVaults con error de estado lanza ServerError', async () => {
    const { fetchImpl } = stubFetch(async () => json(400, { code: 'invalid_device', message: 'dispositivo inválido' }));
    await assert.rejects(() => listVaults({ baseUrl: 'https://h/api/v1', device: 'd', fetch: fetchImpl }), (err: unknown) => {
      assert.ok(err instanceof ServerError);
      assert.equal(err.status, 400);
      assert.equal(err.code, 'invalid_device');
      return true;
    });
  });

  it('createVault con error de estado lanza ServerError', async () => {
    const { fetchImpl } = stubFetch(async () => json(409, { code: 'vault_exists', message: 'ya existe' }));
    await assert.rejects(() => createVault({ baseUrl: 'https://h/api/v1', device: 'd', fetch: fetchImpl }, 'Nuevo'), (err: unknown) => {
      assert.ok(err instanceof ServerError);
      assert.equal(err.status, 409);
      assert.equal(err.code, 'vault_exists');
      return true;
    });
  });

  it('deleteVault hace DELETE al nombre codificado y acepta 204', async () => {
    const { fetchImpl, calls } = stubFetch(async () => new Response(null, { status: 204 }));
    await deleteVault({ baseUrl: 'https://h/api/v1/', device: 'd', fetch: fetchImpl }, 'Mi Vault');
    const call = calls[0]!;
    assert.equal(call.url, 'https://h/api/v1/vaults/Mi%20Vault');
    assert.equal(call.init.method, 'DELETE');
    assert.equal((call.init.headers as Record<string, string>)['X-Codice-Device'], 'd');
  });

  it('deleteVault 404 vault_not_found lanza ServerError', async () => {
    const { fetchImpl } = stubFetch(async () => json(404, { code: 'vault_not_found', message: 'no existe' }));
    await assert.rejects(
      () => deleteVault({ baseUrl: 'https://h/api/v1', device: 'd', fetch: fetchImpl }, 'X'),
      (err: unknown) => {
        assert.ok(err instanceof ServerError);
        assert.equal(err.status, 404);
        assert.equal(err.code, 'vault_not_found');
        return true;
      },
    );
  });
});

describe('fetch por defecto', () => {
  it('llama a globalThis.fetch sin cambiarle el this (los navegadores lanzan «Illegal invocation»)', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      return Promise.resolve(new Response(JSON.stringify({ vaults: [] }), { status: 200 }));
    } as typeof fetch;
    try {
      assert.deepEqual(await listVaults({ baseUrl: 'https://h/api/v1', device: 'd' }), []);
    } finally {
      globalThis.fetch = original;
    }
  });
});
