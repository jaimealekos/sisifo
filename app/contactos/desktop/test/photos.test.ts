// Criterios de aceptación del módulo photos (desktop): 1 a 7, sin red ni Electron.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { emptyFields } from '@contactos/core';
import type { HttpFn } from '@contactos/core';
import { PhotoStore, downloadPhoto } from '../src/host/photos.ts';
import { Host } from '../src/host/host.ts';
import type { StoredAccount, StoredBook } from '../src/host/accounts-store.ts';
import { setWriteProbe } from '../../core/src/store/atomic.ts';
import { makeEnv, seedAccount, tempDataDir } from './support.ts';

const URL_A = 'https://lh3.googleusercontent.com/a';
const URL_B = 'https://lh3.googleusercontent.com/b';
const URL_C = 'https://lh3.googleusercontent.com/c';

function hashOf(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function bytesOf(text: string): Uint8Array {
  return Buffer.from(text, 'utf8');
}

function dataUrlOf(type: string, text: string): string {
  return `data:${type};base64,${Buffer.from(text, 'utf8').toString('base64')}`;
}

function image(type: string, text: string): { type: string; bytes: Uint8Array } {
  return { type, bytes: bytesOf(text) };
}

function captureWarn(t: { after(fn: () => void): void }): string[] {
  const lines: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    lines.push(args.map((arg) => String(arg)).join(' '));
  };
  t.after(() => {
    console.warn = original;
  });
  return lines;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function seedCachedPhoto(dataDir: string, photo: string): Promise<StoredAccount> {
  const account: StoredAccount = {
    id: 'acc-fotos',
    provider: 'carddav',
    label: 'ana',
    username: 'ana',
    server: 'https://dav.example/',
  };
  const book: StoredBook = {
    id: 'book-fotos',
    accountId: account.id,
    visible: true,
    remote: {
      remoteId: 'remote-book',
      name: 'Agenda',
      capabilities: {
        readOnly: false,
        fields: [],
        maxEmails: null,
        emailLabels: true,
        phoneKinds: ['home', 'work', 'mobile', 'other', 'custom'],
        customLabels: true,
        birthdayWithoutYear: true,
      },
    },
  };
  await seedAccount(dataDir, account, 'secreta', [book]);
  const contacts = {
    r1: {
      bookId: book.id,
      remoteId: 'r1',
      version: null,
      raw: '',
      fields: emptyFields(),
      photo,
    },
  };
  await mkdir(join(dataDir, 'store', 'books'), { recursive: true });
  await writeFile(
    join(dataDir, 'store', 'books', `${book.id}.json`),
    JSON.stringify({ bookId: book.id, syncedAt: 1, contacts }),
  );
  return account;
}

const httpNoAccess: HttpFn = async () => ({ status: 401, headers: {}, body: '' });

describe('PhotoStore: criterios de aceptación', () => {
  test('criterio 1: primera sesión baja todas, las guarda y reparte identificadores', async (t) => {
    const dir = await tempDataDir(t);
    const photosDir = join(dir, 'photos');
    const calls: string[] = [];
    const store = await PhotoStore.open(photosDir, async (url) => {
      calls.push(url);
      return url === URL_A ? image('image/jpeg', 'A') : image('image/png', 'B');
    });
    const changes: number[] = [];
    await store.refresh([URL_A, URL_B], () => changes.push(1), () => false);

    assert.deepEqual([...calls].sort(), [URL_A, URL_B].sort());
    assert.equal(changes.length, 1);
    const idA = store.idOf(URL_A);
    const idB = store.idOf(URL_B);
    assert.ok(idA !== null && idB !== null && idA !== idB);
    assert.equal(store.idOf(null), null);
    assert.deepEqual(store.data([idA, idB, 'desconocido']), {
      [idA]: dataUrlOf('image/jpeg', 'A'),
      [idB]: dataUrlOf('image/png', 'B'),
    });
    const files = await readdir(photosDir);
    assert.deepEqual(files.sort(), [`${hashOf(URL_A)}.json`, `${hashOf(URL_B)}.json`].sort());
    const rawA = JSON.parse(await readFile(join(photosDir, `${hashOf(URL_A)}.json`), 'utf8'));
    assert.deepEqual(rawA, { url: URL_A, data: dataUrlOf('image/jpeg', 'A') });

    const before = calls.length;
    const dataPhoto = 'data:image/png;base64,AAAA';
    const dataId = store.idOf(dataPhoto);
    assert.ok(dataId !== null);
    assert.equal(store.idOf(dataPhoto), dataId);
    assert.equal(calls.length, before, 'una foto data: no se descarga');
    assert.deepEqual(store.data([dataId]), { [dataId]: dataPhoto });
  });

  test('criterio 2: segunda sesión sin red conserva identificadores, imágenes y ficheros', async (t) => {
    const dir = await tempDataDir(t);
    const photosDir = join(dir, 'photos');
    const first = await PhotoStore.open(photosDir, async (url) =>
      url === URL_A ? image('image/jpeg', 'A') : image('image/png', 'B'));
    await first.refresh([URL_A, URL_B], () => {}, () => false);
    const idA = first.idOf(URL_A);
    const idB = first.idOf(URL_B);
    assert.ok(idA !== null && idB !== null);
    const beforeFiles = await readdir(photosDir);

    const warnings = captureWarn(t);
    let fetches = 0;
    const second = await PhotoStore.open(photosDir, async () => {
      fetches += 1;
      throw new Error('sin red');
    });
    assert.equal(second.idOf(URL_A), idA, 'el primer snapshot ya tiene el identificador');
    assert.equal(second.idOf(URL_B), idB);
    let changes = 0;
    await second.refresh([URL_A, URL_B], () => {
      changes += 1;
    }, () => false);

    assert.equal(changes, 0);
    assert.equal(fetches, 2, 'la primera ronda revisa las guardadas');
    assert.deepEqual(second.data([idA, idB]), {
      [idA]: dataUrlOf('image/jpeg', 'A'),
      [idB]: dataUrlOf('image/png', 'B'),
    });
    assert.deepEqual((await readdir(photosDir)).sort(), [...beforeFiles].sort());
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /2/);
    assert.equal(warnings[0]!.includes('googleusercontent'), false);
  });

  test('criterio 3: misma URL con otro contenido cambia id y solo reescribe la cambiada', async (t) => {
    const dir = await tempDataDir(t);
    const photosDir = join(dir, 'photos');
    const first = await PhotoStore.open(photosDir, async (url) =>
      url === URL_A ? image('image/jpeg', 'A1') : image('image/jpeg', 'B1'));
    await first.refresh([URL_A, URL_B], () => {}, () => false);
    const oldA = first.idOf(URL_A);
    const oldB = first.idOf(URL_B);
    assert.ok(oldA !== null && oldB !== null);

    const writes: string[] = [];
    setWriteProbe((file) => writes.push(file));
    t.after(() => setWriteProbe(null));
    const second = await PhotoStore.open(photosDir, async (url) =>
      url === URL_A ? image('image/jpeg', 'A2') : image('image/jpeg', 'B1'));
    let changes = 0;
    await second.refresh([URL_A, URL_B], () => {
      changes += 1;
    }, () => false);

    const newA = second.idOf(URL_A);
    const newB = second.idOf(URL_B);
    assert.ok(newA !== null && newB !== null);
    assert.notEqual(newA, oldA);
    assert.equal(newB, oldB);
    assert.equal(changes, 1);
    assert.deepEqual(writes, [join(photosDir, `${hashOf(URL_A)}.json`)]);
    assert.deepEqual(second.data([newA]), { [newA]: dataUrlOf('image/jpeg', 'A2') });
    const rawA = JSON.parse(await readFile(join(photosDir, `${hashOf(URL_A)}.json`), 'utf8'));
    assert.deepEqual(rawA, { url: URL_A, data: dataUrlOf('image/jpeg', 'A2') });
  });

  test('criterio 4: otra URL baja la nueva y prune borra la vieja y las que sobran', async (t) => {
    const dir = await tempDataDir(t);
    const photosDir = join(dir, 'photos');
    const store = await PhotoStore.open(photosDir, async (url) =>
      url === URL_A ? image('image/jpeg', 'A') : image('image/jpeg', 'B'));
    await store.refresh([URL_A], () => {}, () => false);
    assert.equal(existsSync(join(photosDir, `${hashOf(URL_A)}.json`)), true);

    let changes = 0;
    await store.refresh([URL_B], () => {
      changes += 1;
    }, () => false);
    assert.equal(changes, 1);
    await store.prune(() => [URL_B]);
    assert.equal(existsSync(join(photosDir, `${hashOf(URL_A)}.json`)), false);
    assert.equal(existsSync(join(photosDir, `${hashOf(URL_B)}.json`)), true);
    assert.equal(store.idOf(URL_A), null);
    assert.ok(store.idOf(URL_B) !== null);

    await store.prune(() => []);
    assert.deepEqual(await readdir(photosDir), []);
    assert.equal(store.idOf(URL_B), null);
  });

  test('criterio 6: rechaza otro servidor, http, SVG, no-imagen y más de 5 MB', async (t) => {
    const dir = await tempDataDir(t);
    const photosDir = join(dir, 'photos');
    const warnings = captureWarn(t);
    const calls: string[] = [];
    const svgUrl = 'https://lh3.googleusercontent.com/svg';
    const bigUrl = 'https://lh3.googleusercontent.com/big';
    const textUrl = 'https://lh3.googleusercontent.com/text';
    const otherUrl = 'https://example.com/foto.jpg';
    const httpUrl = 'http://lh3.googleusercontent.com/foto.jpg';
    const store = await PhotoStore.open(photosDir, async (url) => {
      calls.push(url);
      if (url === URL_A) return image('image/png', 'ok');
      if (url === svgUrl) return image('image/svg+xml', '<svg/>');
      if (url === bigUrl) return { type: 'image/png', bytes: new Uint8Array(5 * 1024 * 1024 + 1) };
      return image('text/html', 'no');
    });
    await store.refresh([URL_A, svgUrl, bigUrl, textUrl, otherUrl, httpUrl], () => {}, () => false);

    assert.deepEqual([...calls].sort(), [URL_A, svgUrl, bigUrl, textUrl].sort());
    assert.ok(store.idOf(URL_A) !== null);
    assert.equal(store.idOf(svgUrl), null);
    assert.equal(store.idOf(bigUrl), null);
    assert.equal(store.idOf(textUrl), null);
    assert.equal(store.idOf(otherUrl), null);
    assert.equal(store.idOf(httpUrl), null);
    assert.deepEqual(await readdir(photosDir), [`${hashOf(URL_A)}.json`]);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /3/);
    assert.equal(warnings[0]!.includes('googleusercontent'), false);
    assert.equal(warnings[0]!.includes('example.com'), false);
  });

  test('criterio 7: un fichero dañado o con otra forma se ignora y se vuelve a bajar', async (t) => {
    const dir = await tempDataDir(t);
    const photosDir = join(dir, 'photos');
    const first = await PhotoStore.open(photosDir, async (url) =>
      url === URL_A ? image('image/jpeg', 'A') : image('image/jpeg', 'B'));
    await first.refresh([URL_A, URL_B], () => {}, () => false);
    const fileA = join(photosDir, `${hashOf(URL_A)}.json`);
    const fileB = join(photosDir, `${hashOf(URL_B)}.json`);
    await writeFile(fileA, '{ roto');
    await writeFile(fileB, JSON.stringify({ url: URL_B }));

    const calls: string[] = [];
    const second = await PhotoStore.open(photosDir, async (url) => {
      calls.push(url);
      return url === URL_A ? image('image/jpeg', 'A2') : image('image/jpeg', 'B2');
    });
    assert.equal(second.idOf(URL_A), null);
    assert.equal(second.idOf(URL_B), null);
    await second.refresh([URL_A, URL_B], () => {}, () => false);

    assert.deepEqual([...calls].sort(), [URL_A, URL_B].sort());
    assert.ok(second.idOf(URL_A) !== null);
    assert.ok(second.idOf(URL_B) !== null);
    assert.deepEqual(JSON.parse(await readFile(fileA, 'utf8')), {
      url: URL_A,
      data: dataUrlOf('image/jpeg', 'A2'),
    });
    assert.deepEqual(JSON.parse(await readFile(fileB, 'utf8')), {
      url: URL_B,
      data: dataUrlOf('image/jpeg', 'B2'),
    });
  });
});

describe('PhotoStore: revisión y descarga', () => {
  test('lo que no se pudo revisar sin red se revisa en la ronda siguiente, y solo una vez', async (t) => {
    const photosDir = join(await tempDataDir(t), 'photos');
    const first = await PhotoStore.open(photosDir, async () => image('image/jpeg', 'A1'));
    await first.refresh([URL_A], () => {}, () => false);

    captureWarn(t);
    let online = false;
    let fetches = 0;
    const second = await PhotoStore.open(photosDir, async () => {
      fetches += 1;
      if (!online) throw new Error('sin red');
      return image('image/jpeg', 'A2');
    });
    await second.refresh([URL_A], () => {}, () => false);
    online = true;
    await second.refresh([URL_A], () => {}, () => false);
    const id = second.idOf(URL_A);
    assert.ok(id !== null);
    assert.deepEqual(second.data([id]), { [id]: dataUrlOf('image/jpeg', 'A2') });
    await second.refresh([URL_A], () => {}, () => false);
    assert.equal(fetches, 2);
  });

  test('prune lee las fuentes al llegar su turno, no al pedirlo', async (t) => {
    const photosDir = join(await tempDataDir(t), 'photos');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const store = await PhotoStore.open(photosDir, async () => {
      await gate;
      return image('image/jpeg', 'A');
    });
    const refreshing = store.refresh([URL_A], () => {}, () => false);
    const sources = [URL_A];
    const pruning = store.prune(() => sources);
    const late = 'data:image/png;base64,AAAA';
    const lateId = store.idOf(late);
    assert.ok(lateId !== null);
    sources.push(late);
    release();
    await Promise.all([refreshing, pruning]);
    assert.deepEqual(store.data([lateId]), { [lateId]: late });
  });

  test('downloadPhoto rechaza redirecciones, errores y respuestas de más de 5 MB', async (t) => {
    const server = createServer((request, response) => {
      if (request.url === '/redirect') response.writeHead(302, { location: '/ok' }).end();
      else if (request.url === '/missing') response.writeHead(404).end();
      else if (request.url === '/big') response.end(Buffer.alloc(5 * 1024 * 1024 + 1));
      else response.writeHead(200, { 'content-type': 'image/png' }).end('FOTO');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const signal = AbortSignal.timeout(10_000);
    const ok = await downloadPhoto(`${base}/ok`, signal);
    assert.equal(ok.type, 'image/png');
    assert.equal(Buffer.from(ok.bytes).toString(), 'FOTO');
    await assert.rejects(downloadPhoto(`${base}/redirect`, signal));
    await assert.rejects(downloadPhoto(`${base}/missing`, signal), /404/);
    await assert.rejects(downloadPhoto(`${base}/big`, signal), /tamaño máximo/);
  });
});

describe('Host y photos: criterios de aceptación', () => {
  test('criterio 1: tras la ronda el snapshot trae el identificador y getPhotos la imagen', async (t) => {
    const dir = await tempDataDir(t);
    await seedCachedPhoto(dir, URL_A);
    const host = await Host.create(makeEnv(dir, {
      http: httpNoAccess,
      fetchPhoto: async () => image('image/png', 'FOTO'),
    }));
    t.after(async () => {
      await host.stop();
    });
    let ready!: (id: string) => void;
    const firstId = new Promise<string>((resolve) => {
      ready = resolve;
    });
    let done = false;
    host.onSnapshot((snap) => {
      const id = snap.contacts[0]?.photo ?? null;
      if (!done && id !== null) {
        done = true;
        ready(id);
      }
    });
    await host.api.syncNow();
    const id = await firstId;
    const images = await host.api.getPhotos([id, 'desconocido']);
    assert.deepEqual(images, { [id]: dataUrlOf('image/png', 'FOTO') });
    assert.deepEqual(await readdir(join(dir, 'photos')), [`${hashOf(URL_A)}.json`]);
  });

  test('criterio 5: quitar la cuenta durante una descarga deja photos/ vacía', async (t) => {
    const dir = await tempDataDir(t);
    const account = await seedCachedPhoto(dir, URL_A);
    captureWarn(t);
    let entered!: () => void;
    const enteredGate = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const host = await Host.create(makeEnv(dir, {
      http: httpNoAccess,
      fetchPhoto: async () => {
        entered();
        await gate;
        return image('image/png', 'FOTO');
      },
    }));
    t.after(async () => {
      await host.stop();
    });

    await host.api.syncNow();
    await enteredGate;
    let removed = false;
    const removePromise = host.api.removeAccount(account.id);
    void removePromise.then(() => {
      removed = true;
    });
    await sleep(30);
    assert.equal(removed, false, 'el prune espera a la descarga en curso');
    release();
    await removePromise;

    const photosDir = join(dir, 'photos');
    if (existsSync(photosDir)) assert.deepEqual(await readdir(photosDir), []);
  });

  test('quitar una cuenta corta la descarga entre grupos en vez de esperar a todas', async (t) => {
    const dir = await tempDataDir(t);
    const account = await seedCachedPhoto(dir, URL_A);
    captureWarn(t);
    const contacts = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`r${index}`, {
      bookId: 'book-fotos',
      remoteId: `r${index}`,
      version: null,
      raw: '',
      fields: emptyFields(),
      photo: `${URL_A}${index}`,
    }]));
    await writeFile(
      join(dir, 'store', 'books', 'book-fotos.json'),
      JSON.stringify({ bookId: 'book-fotos', syncedAt: 1, contacts }),
    );
    let fetches = 0;
    let entered!: () => void;
    const enteredGate = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const host = await Host.create(makeEnv(dir, {
      http: httpNoAccess,
      fetchPhoto: async () => {
        fetches += 1;
        entered();
        await gate;
        return image('image/png', 'FOTO');
      },
    }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.syncNow();
    await enteredGate;
    const removing = host.api.removeAccount(account.id);
    release();
    await removing;
    assert.equal(fetches, 8, 'solo el primer grupo');
    assert.deepEqual(await readdir(join(dir, 'photos')), []);
  });

  test('reconectar una cuenta baja sus fotos sin esperar a la ronda siguiente', async (t) => {
    const dir = await tempDataDir(t);
    const account = await seedCachedPhoto(dir, URL_A);
    let fetched!: (url: string) => void;
    const firstFetch = new Promise<string>((resolve) => {
      fetched = resolve;
    });
    const host = await Host.create(makeEnv(dir, {
      http: httpNoAccess,
      fetchPhoto: async (url) => {
        fetched(url);
        return image('image/png', 'FOTO');
      },
    }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.reconnect(account.id, 'nueva');
    assert.equal(await firstFetch, URL_A);
  });
});
