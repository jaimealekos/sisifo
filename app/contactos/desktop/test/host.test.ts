// Criterios de aceptación del módulo desktop (host): 1, 4, 5, 6 y 8. Sin red ni Electron.

import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { SourceError, emptyFields } from '@contactos/core';
import type { HttpFn, HttpRequest, HttpResponse } from '@contactos/core';
import { Host } from '../src/host/host.ts';
import type { StoredAccount } from '../src/host/accounts-store.ts';
import {
  DEFAULT_NOW,
  FakeCardDav,
  FakeGraph,
  allFiles,
  makeEnv,
  seedAccount,
  tempDataDir,
} from './support.ts';

function json(status: number, body: unknown): HttpResponse {
  return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

function bearer(request: HttpRequest): string | null {
  for (const [key, value] of Object.entries(request.headers)) {
    if (key.toLowerCase() === 'authorization') return value;
  }
  return null;
}

function oauthSecret(accessToken: string, refreshToken: string, email: string | null = null): string {
  return JSON.stringify({
    accessToken,
    refreshToken,
    expiresAt: DEFAULT_NOW + 3_600_000,
    email,
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Host: criterios de aceptación', () => {
  test('criterio 1: CardDAV con contraseña mala no guarda cuenta ni secreto', async (t) => {
    const dir = await tempDataDir(t);
    const http: HttpFn = async () => ({ status: 401, headers: {}, body: '' });
    const host = await Host.create(makeEnv(dir, { http }));
    t.after(async () => {
      await host.stop();
    });

    await assert.rejects(
      host.api.addCardDav({
        provider: 'carddav',
        server: 'dav.example',
        username: 'ana',
        password: 'contraseña-mala',
      }),
      (error: unknown) => {
        assert.ok(error instanceof SourceError);
        assert.equal(error.kind, 'auth');
        assert.match(error.message, /rechazó el usuario o la contraseña/i);
        return true;
      },
    );

    const snapshot = await host.api.getSnapshot();
    assert.equal(snapshot.accounts.length, 0);
    assert.equal(snapshot.books.length, 0);
    assert.equal(existsSync(join(dir, 'accounts.json')), false);
    assert.equal(existsSync(join(dir, 'secrets.json')), false);
  });

  test('criterio 4: permiso revocado queda en needsAuth sin reintentos y las demás sincronizan', async (t) => {
    const dir = await tempDataDir(t);
    const one: StoredAccount = {
      id: 'acc-uno',
      provider: 'google',
      label: 'uno@example.com',
      username: 'uno@example.com',
      server: '',
    };
    const two: StoredAccount = {
      id: 'acc-dos',
      provider: 'google',
      label: 'dos@example.com',
      username: 'dos@example.com',
      server: '',
    };
    await seedAccount(dir, one, oauthSecret('token-uno', 'ref-uno', one.label));
    await seedAccount(dir, two, oauthSecret('token-dos', 'ref-dos', two.label));

    let unoCalls = 0;
    let dosCalls = 0;
    const http: HttpFn = async (request) => {
      const auth = bearer(request);
      if (auth === 'Bearer token-uno') {
        unoCalls += 1;
        return { status: 401, headers: {}, body: '' };
      }
      if (auth === 'Bearer token-dos') {
        dosCalls += 1;
        return json(200, { connections: [], totalItems: 0 });
      }
      throw new Error(`autorización inesperada en ${request.url}`);
    };
    const host = await Host.create(makeEnv(dir, { http }));
    t.after(async () => {
      await host.stop();
    });

    await host.api.syncNow();
    let snapshot = await host.api.getSnapshot();
    const viewOne = snapshot.accounts.find((account) => account.id === 'acc-uno');
    const viewTwo = snapshot.accounts.find((account) => account.id === 'acc-dos');
    assert.equal(viewOne?.state, 'needsAuth');
    assert.match(viewOne?.message ?? '', /autorización|cuenta/i);
    assert.equal(viewTwo?.state, 'idle');
    assert.equal(snapshot.books.some((book) => book.accountId === 'acc-dos'), true);
    assert.ok(unoCalls >= 1);
    const unoBefore = unoCalls;
    const dosBefore = dosCalls;

    await host.api.syncNow();
    snapshot = await host.api.getSnapshot();
    assert.equal(unoCalls, unoBefore, 'la cuenta con needsAuth no debe reintentarse');
    assert.ok(dosCalls > dosBefore, 'la otra cuenta debe seguir sincronizando');
    assert.equal(snapshot.accounts.find((account) => account.id === 'acc-uno')?.state, 'needsAuth');
  });

  test('criterio 5: crear, cerrar, reabrir y sincronizar: el contacto llega una vez', async (t) => {
    const dir = await tempDataDir(t);
    const graph = new FakeGraph();
    const account: StoredAccount = {
      id: 'acc-ms',
      provider: 'microsoft',
      label: 'ana@example.com',
      username: 'ana@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret('token-ms', 'ref-ms', account.label));

    const host1 = await Host.create(makeEnv(dir, { http: graph.handle }));
    await host1.api.syncNow();
    const first = await host1.api.getSnapshot();
    const bookId = first.books[0]?.id;
    assert.ok(bookId !== undefined);
    const fields = {
      ...emptyFields(),
      givenName: 'Ana',
      familyName: 'Pérez',
      displayName: 'Ana Pérez',
      emails: [{ value: 'ana@example.com', kind: 'work' as const, label: null }],
    };
    const localId = await host1.api.createContact(bookId, fields);
    const beforeClose = await host1.api.getSnapshot();
    assert.equal(beforeClose.contacts.length, 1);
    assert.equal(beforeClose.contacts[0]?.remoteId, localId);
    assert.deepEqual(beforeClose.contacts[0]?.pending, { state: 'waiting' });
    await host1.stop();

    const host2 = await Host.create(makeEnv(dir, { http: graph.handle }));
    t.after(async () => {
      await host2.stop();
    });
    await host2.api.syncNow();
    const posts = () => graph.calls.filter(
      (request) => request.method === 'POST' && request.url.endsWith('/me/contacts'),
    ).length;
    assert.equal(posts(), 1);
    const afterSync = await host2.api.getSnapshot();
    assert.equal(afterSync.contacts.length, 1);
    assert.notEqual(afterSync.contacts[0]?.remoteId, localId);
    assert.equal(afterSync.contacts[0]?.pending, null);
    assert.equal(graph.contacts.size, 1);

    await host2.api.syncNow();
    assert.equal(posts(), 1, 'una segunda sincronización no debe duplicar');
    assert.equal((await host2.api.getSnapshot()).contacts.length, 1);
  });

  test('criterio 6: ni los ficheros de dataDir ni console filtran la contraseña o los tokens', async (t) => {
    const dir = await tempDataDir(t);
    const password = 'Contraseña-Muy-Secreta-99';
    const accessToken = 'Token-Acceso-Secreto-77';
    const refreshToken = 'Token-Renovar-Secreto-88';
    const carddav = new FakeCardDav('https://dav.example/books/', 'ana', password);
    const graph = new FakeGraph();
    const account: StoredAccount = {
      id: 'acc-google',
      provider: 'google',
      label: 'ana@example.com',
      username: 'ana@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret(accessToken, refreshToken, account.label));

    const http: HttpFn = async (request) => {
      if (request.url.includes('googleapis.com')) return json(200, { connections: [], totalItems: 0 });
      if (request.url.includes('graph.microsoft.com')) return graph.handle(request);
      return carddav.handle(request);
    };

    const captured: string[] = [];
    const originals = {
      log: console.log,
      warn: console.warn,
      error: console.error,
      info: console.info,
      debug: console.debug,
    };
    for (const key of Object.keys(originals) as Array<keyof typeof originals>) {
      console[key] = (...args: unknown[]) => {
        captured.push(args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' '));
      };
    }
    t.after(() => {
      console.log = originals.log;
      console.warn = originals.warn;
      console.error = originals.error;
      console.info = originals.info;
      console.debug = originals.debug;
    });

    const host = await Host.create(makeEnv(dir, { http }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.addCardDav({
      provider: 'carddav',
      server: 'dav.example/books',
      username: 'ana',
      password,
    });
    await host.api.syncNow();

    const snapshot = await host.api.getSnapshot();
    assert.equal(snapshot.accounts.length, 2);
    for (const accountView of snapshot.accounts) assert.equal(accountView.state, 'idle');

    const forbidden = [password, accessToken, refreshToken];
    for (const file of await allFiles(dir)) {
      const content = await readFile(file, 'utf8');
      for (const secret of forbidden) {
        assert.equal(content.includes(secret), false, `«${file}» filtra «${secret}»`);
      }
    }
    const consoleText = captured.join('\n');
    for (const secret of forbidden) {
      assert.equal(consoleText.includes(secret), false, `console filtra «${secret}»`);
    }
  });

  test('criterio 8: quitar una cuenta durante una sincronización no deja ficheros suyos', async (t) => {
    const dir = await tempDataDir(t);
    const graph = new FakeGraph();
    graph.contacts.set('c0', {
      id: 'c0',
      changeKey: 'ck0',
      givenName: 'Inicial',
      surname: 'Contacto',
      displayName: 'Inicial Contacto',
    });
    const account: StoredAccount = {
      id: 'acc-remove-1',
      provider: 'microsoft',
      label: 'ana@example.com',
      username: 'ana@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret('token-ms', 'ref-ms', account.label));

    let hold = false;
    let entered!: () => void;
    const enteredGate = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const http: HttpFn = async (request) => {
      if (hold && request.url.endsWith('/me/contactFolders')) {
        entered();
        await gate;
      }
      return graph.handle(request);
    };
    const host = await Host.create(makeEnv(dir, { http }));
    t.after(async () => {
      await host.stop();
    });

    await host.api.syncNow();
    const before = await host.api.getSnapshot();
    const bookId = before.books[0]?.id;
    assert.ok(bookId !== undefined);
    assert.equal(existsSync(join(dir, 'store', 'books', `${bookId}.json`)), true);

    hold = true;
    const syncPromise = host.api.syncNow();
    await enteredGate;
    let removed = false;
    const removePromise = host.api.removeAccount(account.id);
    void removePromise.then(() => {
      removed = true;
    });
    await sleep(50);
    assert.equal(removed, false, 'quitar la cuenta debe esperar a la sincronización');

    hold = false;
    release();
    await syncPromise;
    await removePromise;

    const after = await host.api.getSnapshot();
    assert.equal(after.accounts.length, 0);
    assert.equal(after.books.length, 0);
    assert.equal(after.contacts.length, 0);
    assert.equal(existsSync(join(dir, 'store', 'books', `${bookId}.json`)), false);
    const booksDir = join(dir, 'store', 'books');
    if (existsSync(booksDir)) assert.deepEqual(await readdir(booksDir), []);
    const accountsRaw = existsSync(join(dir, 'accounts.json'))
      ? await readFile(join(dir, 'accounts.json'), 'utf8')
      : '';
    assert.equal(accountsRaw.includes(account.id), false);
    assert.equal(accountsRaw.includes(bookId), false);
    const secretsRaw = existsSync(join(dir, 'secrets.json'))
      ? await readFile(join(dir, 'secrets.json'), 'utf8')
      : '';
    assert.equal(secretsRaw.includes(account.id), false);
    for (const name of ['outbox.json', 'conflicts.json']) {
      const file = join(dir, 'store', name);
      if (!existsSync(file)) continue;
      const content = await readFile(file, 'utf8');
      assert.equal(content.includes(bookId), false, `${name} conserva la libreta`);
    }
  });
});
