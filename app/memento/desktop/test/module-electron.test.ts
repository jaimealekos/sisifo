// Pruebas del cifrado de secretos (Windows o `secrets.key`, y el cambio entre ambos) y del
// adaptador de red. Cada prueba usa su propia carpeta temporal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createNetHttp, safeStorageCrypto } from '../src/module-electron.ts';
import type {
  NetLike,
  NetRequestLike,
  NetRequestOptions,
  NetResponseLike,
  SafeStorageLike,
} from '../src/module-electron.ts';
import { KEY_FILE, createHostCrypto, loadOrCreateKey } from '../src/host/file-crypto.ts';
import { Secrets } from '../src/host/secrets.ts';
import type { HostCrypto } from '../src/host/secrets.ts';
import { tempDataDir } from './support.ts';

const hostStorage = (): SafeStorageLike => ({
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`host:${text}`, 'utf8'),
  decryptString: (buffer) => buffer.toString('utf8').replace(/^host:/, ''),
});

const open = (dir: string, storage = hostStorage()): Promise<HostCrypto> =>
  createHostCrypto(dir, safeStorageCrypto(storage));
const keyExists = (dir: string): Promise<boolean> =>
  access(join(dir, KEY_FILE)).then(() => true, () => false);

test('carpeta nueva: protege Windows y no se crea secrets.key', async (t) => {
  const dir = await tempDataDir(t);
  const crypto = await open(dir);
  const encoded = crypto.encrypt('clave');
  assert.equal(crypto.portable(), false);
  assert.equal(crypto.decrypt(encoded), 'clave');
  assert.equal(Buffer.from(encoded, 'base64').toString('utf8').startsWith('host:'), true);
  assert.equal(await keyExists(dir), false);
});

test('con secrets.key sigue portátil: la carpeta copiada basta, sin el cifrado de Windows', async (t) => {
  const dir = await tempDataDir(t);
  const file = join(dir, 'secrets.json');
  await loadOrCreateKey(dir);
  const first = await Secrets.open(file, await open(dir));
  await first.set('caldav-1', 'secreta');
  // «Tras formatear»: nada en memoria y Windows no puede cifrar; solo quedan los ficheros.
  const crypto = await open(dir, { ...hostStorage(), isEncryptionAvailable: () => false });
  assert.equal(crypto.portable(), true);
  assert.equal((await Secrets.open(file, crypto)).get('caldav-1'), 'secreta');
});

test('cambiar de modo recifra lo guardado en los dos sentidos y borra la clave al dejar de usarla', async (t) => {
  const dir = await tempDataDir(t);
  const file = join(dir, 'secrets.json');
  const secrets = await Secrets.open(file, await open(dir));
  await secrets.set('caldav-1', 'secreta');
  await secrets.setPortable(true);
  assert.equal(await keyExists(dir), true);
  assert.equal((await Secrets.open(file, await open(dir))).get('caldav-1'), 'secreta');
  await secrets.setPortable(false);
  assert.equal(await keyExists(dir), false);
  assert.equal((await Secrets.open(file, await open(dir))).get('caldav-1'), 'secreta');
});

test('un secreto guardado durante el cambio de modo no se pierde', async (t) => {
  const dir = await tempDataDir(t);
  const file = join(dir, 'secrets.json');
  await loadOrCreateKey(dir);
  const secrets = await Secrets.open(file, await open(dir));
  await secrets.set('a', '1');
  await Promise.all([secrets.setPortable(false), secrets.set('b', '2')]);
  const reopened = await Secrets.open(file, await open(dir));
  assert.deepEqual([reopened.get('a'), reopened.get('b')], ['1', '2']);
});

test('si Windows no puede cifrar, no deja el modo portátil ni borra la clave', async (t) => {
  const dir = await tempDataDir(t);
  await loadOrCreateKey(dir);
  const secrets = await Secrets.open(
    join(dir, 'secrets.json'),
    await open(dir, { ...hostStorage(), isEncryptionAvailable: () => false }),
  );
  await secrets.set('a', '1');
  await assert.rejects(secrets.setPortable(false), /siguen en modo portátil/);
  assert.equal(secrets.get('a'), '1');
  assert.equal(await keyExists(dir), true);
});

test('si no se puede escribir secrets.json, el cambio se deshace', async (t) => {
  const dir = await tempDataDir(t);
  await loadOrCreateKey(dir);
  const file = join(dir, 'secrets.json');
  const crypto = await open(dir);
  const secrets = await Secrets.open(file, crypto);
  await secrets.set('a', '1');
  await rm(file);
  await mkdir(join(file, 'ocupado'), { recursive: true }); // una carpeta impide el renombrado
  await assert.rejects(secrets.setPortable(false));
  assert.equal(crypto.portable(), true);
  assert.equal(secrets.get('a'), '1');
  assert.equal(await keyExists(dir), true);
});

test('un secreto que Windows no puede descifrar se trata como ausente', async (t) => {
  const dir = await tempDataDir(t);
  const file = join(dir, 'secrets.json');
  await writeFile(file, JSON.stringify({ 'caldav-1': Buffer.from('v10ajeno').toString('base64') }), 'utf8');
  const crypto = await open(dir, {
    ...hostStorage(),
    decryptString: () => {
      throw new Error('otra instalación de Windows');
    },
  });
  assert.equal((await Secrets.open(file, crypto)).get('caldav-1'), null);
});

test('secrets.key dañada: falla con un mensaje claro', async (t) => {
  const dir = await tempDataDir(t);
  await writeFile(join(dir, KEY_FILE), 'corta', 'utf8');
  await assert.rejects(open(dir), /dañado/);
});

interface RecordedRequest {
  options: NetRequestOptions;
  headers: Record<string, string>;
  body: string;
  aborted: boolean;
}

function fakeNet(
  onEnd: (emit: (event: string, ...args: unknown[]) => void, state: RecordedRequest) => void,
): { net: NetLike; states: RecordedRequest[] } {
  const states: RecordedRequest[] = [];
  const net: NetLike = {
    request(options) {
      const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
      const emit = (event: string, ...args: unknown[]): void => {
        for (const listener of listeners.get(event) ?? []) listener(...args);
      };
      const state: RecordedRequest = { options, headers: {}, body: '', aborted: false };
      states.push(state);
      const request = {
        setHeader: (name: string, value: string) => {
          state.headers[name] = value;
        },
        write: (chunk: string) => {
          state.body += chunk;
        },
        end: () => onEnd(emit, state),
        abort: () => {
          state.aborted = true;
          emit('abort');
        },
        on: (event: string, listener: (...args: unknown[]) => void) => {
          const list = listeners.get(event) ?? [];
          list.push(listener);
          listeners.set(event, list);
        },
      };
      return request as unknown as NetRequestLike;
    },
  };
  return { net, states };
}

test('createNetHttp devuelve el redirect sin seguirlo y ignora el error/abort posterior', async () => {
  const session = { nombre: 'sesión falsa' };
  const { net, states } = fakeNet((emit) => {
    emit('redirect', 301, 'PROPFIND', 'https://cal.example/dav/', {
      location: ['https://cal.example/dav/'],
      'set-cookie': ['a=1'],
    });
    emit('error', new Error('Redirect was cancelled'));
    emit('abort');
  });
  const http = createNetHttp(net, { session });
  const response = await http({
    method: 'PROPFIND',
    url: 'https://cal.example/',
    headers: { authorization: 'Basic x', depth: '0' },
    body: '<d:propfind/>',
  });
  assert.equal(response.status, 301);
  assert.equal(response.headers.location, 'https://cal.example/dav/');
  assert.equal(response.headers['set-cookie'], 'a=1');
  assert.equal(response.body, '');
  // Sin 'manual', Electron real reenvía la petición con su Authorization al destino.
  assert.equal(states[0]?.options.redirect, 'manual');
  assert.equal(states[0]?.options.session, session);
  assert.equal(states[0]?.headers.authorization, 'Basic x');
  assert.equal(states[0]?.body, '<d:propfind/>');
});

test('createNetHttp acumula el cuerpo de una respuesta normal en varios trozos', async () => {
  const { net } = fakeNet((emit) => {
    const responseListeners = new Map<string, Array<(...args: unknown[]) => void>>();
    const emitResponse = (event: string, ...args: unknown[]): void => {
      for (const listener of responseListeners.get(event) ?? []) listener(...args);
    };
    const response = {
      statusCode: 207,
      headers: { 'Content-Type': ['application/xml; charset=utf-8'], 'X-Custom': 'valor' },
      on: (event: string, listener: (...args: unknown[]) => void) => {
        const list = responseListeners.get(event) ?? [];
        list.push(listener);
        responseListeners.set(event, list);
      },
    } as unknown as NetResponseLike;
    emit('response', response);
    emitResponse('data', Buffer.from('hola '));
    emitResponse('data', 'mundo');
    emitResponse('end');
  });
  const response = await createNetHttp(net)({ method: 'GET', url: 'https://cal.example/x', headers: {} });
  assert.equal(response.status, 207);
  assert.equal(response.headers['content-type'], 'application/xml; charset=utf-8');
  assert.equal(response.headers['x-custom'], 'valor');
  assert.equal(response.body, 'hola mundo');
});

test('createNetHttp envuelve un error de red', async () => {
  const { net } = fakeNet((emit) => emit('error', new Error('ECONNREFUSED')));
  await assert.rejects(
    createNetHttp(net)({ method: 'GET', url: 'https://cal.example/x', headers: {} }),
    /No se pudo conectar con cal\.example: ECONNREFUSED\./,
  );
});

test('createNetHttp agota el tiempo máximo y aborta la petición', async () => {
  const { net, states } = fakeNet(() => {});
  await assert.rejects(
    createNetHttp(net, { timeoutMs: 20 })({ method: 'GET', url: 'https://cal.example/x', headers: {} }),
    /Tiempo de espera agotado al conectar con cal\.example\./,
  );
  assert.equal(states[0]?.aborted, true);
});

test('createNetHttp respeta la señal de cancelación', async () => {
  const controller = new AbortController();
  const { net, states } = fakeNet(() => {});
  const pending = createNetHttp(net, { signal: controller.signal })({
    method: 'GET',
    url: 'https://cal.example/x',
    headers: {},
  });
  controller.abort();
  await assert.rejects(pending, /Petición cancelada: cal\.example\./);
  assert.equal(states[0]?.aborted, true);
});
