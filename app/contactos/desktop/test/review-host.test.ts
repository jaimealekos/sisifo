// Correcciones de la revisión (host): pruebas escritas antes de cada arreglo.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SourceError, emptyFields } from '@contactos/core';
import type { ContactFields, HttpFn, HttpResponse, StoredContact } from '@contactos/core';
import { Secrets } from '@memento/desktop/host/secrets';
import type { Secrets as SecretsType } from '@memento/desktop/host/secrets';
import { AccountsStore } from '../src/host/accounts-store.ts';
import type { StoredAccount, StoredBook } from '../src/host/accounts-store.ts';
import { Credentials } from '../src/host/credentials.ts';
import { Host } from '../src/host/host.ts';
import { buildVcf } from '../src/host/vcf.ts';
import { statusFor } from '../src/module.ts';
import {
  DEFAULT_NOW,
  FakeGraph,
  fakeCrypto,
  makeEnv,
  seedAccount,
  tempDataDir,
} from './support.ts';

const MT = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GRAPH = 'https://graph.microsoft.com/v1.0';

function json(status: number, body: unknown): HttpResponse {
  return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

function idToken(payload: Record<string, unknown>): string {
  const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode(payload)}.firma`;
}

function oauthBody(email: string | null, accessToken = 'access-nuevo'): HttpResponse {
  const body: Record<string, unknown> = {
    access_token: accessToken,
    refresh_token: 'refresh-nuevo',
    expires_in: 3600,
  };
  if (email !== null) body['id_token'] = idToken({ email });
  return json(200, body);
}

function oauthSecret(accessToken: string, email: string | null): string {
  return JSON.stringify({
    accessToken,
    refreshToken: 'refresh-viejo',
    expiresAt: DEFAULT_NOW + 3_600_000,
    email,
  });
}

async function finishRedirect(authUrl: string): Promise<void> {
  const url = new URL(authUrl);
  const redirectUri = url.searchParams.get('redirect_uri') ?? '';
  const state = url.searchParams.get('state') ?? '';
  const response = await fetch(`${redirectUri}?code=codigo&state=${encodeURIComponent(state)}`);
  await response.text();
}

function graphBook(accountId: string): StoredBook {
  return {
    id: 'book-ms',
    accountId,
    visible: true,
    remote: {
      remoteId: '',
      name: 'Contactos',
      capabilities: {
        readOnly: false,
        fields: [
          'givenName', 'familyName', 'displayName', 'nickname', 'company', 'department',
          'jobTitle', 'emails', 'phones', 'urls', 'addresses', 'birthday', 'notes', 'groups',
        ],
        maxEmails: 3,
        emailLabels: false,
        phoneKinds: ['home', 'work', 'mobile'],
        customLabels: false,
        birthdayWithoutYear: false,
      },
    },
  };
}

function fields(patch: Partial<ContactFields> = {}): ContactFields {
  return { ...emptyFields(), ...patch };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('correcciones de revisión (host)', () => {
  test('1: accounts.json corrupto se aparta y avisa', async (t) => {
    const dir = await tempDataDir(t);
    await writeFile(join(dir, 'accounts.json'), '{esto no es json', 'utf8');
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map((arg) => String(arg)).join(' '));
    };
    t.after(() => {
      console.warn = originalWarn;
    });

    const store = new AccountsStore(dir);
    const data = await store.loadAccounts();

    assert.deepEqual(data, { accounts: [], books: [] });
    const files = await readdir(dir);
    assert.ok(
      files.some((name) => name.startsWith('accounts.json.') && name.endsWith('.dañado')),
      `no se apartó el fichero dañado: ${files.join(', ')}`,
    );
    assert.ok(warnings.some((line) => line.includes('accounts.json')), 'no se avisó del daño');
    await store.saveAccounts({ accounts: [], books: [] });
    assert.equal(existsSync(join(dir, 'accounts.json')), true);
    assert.ok((await readdir(dir)).some((name) => name.endsWith('.dañado')));
  });

  test('2: reconectar con otra identidad o sin poder saberla se rechaza', async (t) => {
    const dir = await tempDataDir(t);
    const account: StoredAccount = {
      id: 'acc-ms',
      provider: 'microsoft',
      label: 'a@example.com',
      username: 'a@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret('access-viejo', account.label), [graphBook(account.id)]);
    const graph = new FakeGraph();
    let tokenEmail: string | null = null;
    const http: HttpFn = async (request) => {
      if (request.url === MT) return oauthBody(tokenEmail);
      if (request.url.startsWith(GRAPH)) return graph.handle(request);
      return { status: 404, headers: {}, body: '' };
    };
    const host = await Host.create(makeEnv(dir, {
      http,
      openExternal: async (url) => {
        await finishRedirect(url);
      },
    }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.updateSettings({ microsoftClientId: 'ms-id' });
    await host.api.createContact('book-ms', fields({ givenName: 'Pendiente' }));

    await assert.rejects(host.api.reconnect(account.id, null), /identidad|no se puede|reconectar/i);
    tokenEmail = 'b@example.com';
    await assert.rejects(host.api.reconnect(account.id, null), /identidad|no coincide|reconectar/i);

    const snapshot = await host.api.getSnapshot();
    assert.equal(snapshot.accounts[0]?.label, 'a@example.com');
    assert.equal(graph.calls.filter((call) => call.method === 'POST').length, 0);
    const secrets = await Secrets.open(join(dir, 'secrets.json'), fakeCrypto);
    const stored = JSON.parse(secrets.get(account.id) ?? '{}') as Record<string, unknown>;
    assert.equal(stored['accessToken'], 'access-viejo');
  });

  test('2: addOAuth sin correo no funde cuentas distintas', async (t) => {
    const dir = await tempDataDir(t);
    const http: HttpFn = async (request) => {
      if (request.url === MT) return oauthBody(null, `access-${Math.random()}`);
      if (request.url.includes('/me/contactFolders')) return json(200, { value: [] });
      if (request.url.includes('/me/contacts?')) return json(200, { value: [] });
      return { status: 404, headers: {}, body: '' };
    };
    const host = await Host.create(makeEnv(dir, {
      http,
      openExternal: async (url) => {
        await finishRedirect(url);
      },
    }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.updateSettings({ microsoftClientId: 'ms-id' });

    const first = await host.api.addOAuth('microsoft');
    const second = await host.api.addOAuth('microsoft');

    assert.notEqual(first, second);
    assert.equal((await host.api.getSnapshot()).accounts.length, 2);
  });

  test('3: una libreta que desaparece con conflictos se conserva', async (t) => {
    const dir = await tempDataDir(t);
    const graph = new FakeGraph();
    graph.folders = [{ id: 'f1', displayName: 'Trabajo' }];
    graph.contacts.set('c0', {
      id: 'c0',
      changeKey: 'ck0',
      givenName: 'Inicial',
      surname: 'Contacto',
      displayName: 'Inicial Contacto',
    });
    const account: StoredAccount = {
      id: 'acc-ms',
      provider: 'microsoft',
      label: 'a@example.com',
      username: 'a@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret('access-ms', account.label));
    const originalWarn = console.warn;
    console.warn = () => {};
    t.after(() => {
      console.warn = originalWarn;
    });
    const host = await Host.create(makeEnv(dir, { http: graph.handle }));
    t.after(async () => {
      await host.stop();
    });

    await host.api.syncNow();
    const before = await host.api.getSnapshot();
    const folderBook = before.books.find((book) => book.name === 'Trabajo');
    assert.ok(folderBook !== undefined);
    await host.api.updateContact(folderBook.id, 'c0', fields({
      givenName: 'Inicial',
      familyName: 'Contacto',
      displayName: 'Cambio local',
    }));
    const remote = graph.contacts.get('c0')!;
    graph.contacts.set('c0', { ...remote, changeKey: 'ck2', displayName: 'Cambio remoto' });
    await host.api.syncNow();
    assert.ok((await host.api.getSnapshot()).conflicts.some((conflict) => conflict.name === 'Cambio local'));

    graph.folders = [];
    await host.api.syncNow();
    const after = await host.api.getSnapshot();
    assert.ok(after.books.some((book) => book.id === folderBook.id), 'la libreta con conflictos se borró');
    assert.equal(after.conflicts.length > 0, true);
  });

  test('4: exportar usa los campos nuevos cuando hay una edición pendiente', () => {
    const contact: StoredContact = {
      bookId: 'b',
      remoteId: 'r',
      version: '1',
      raw: 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Viejo\r\nEMAIL:viejo@example.com\r\nEND:VCARD\r\n',
      fields: fields({
        displayName: 'Nuevo',
        emails: [{ value: 'nuevo@example.com', kind: 'work', label: null }],
      }),
      photo: null,
    };
    const out = buildVcf([contact], () => true, () => true);
    assert.match(out, /nuevo@example\.com/);
    assert.equal(out.includes('viejo@example.com'), false);
  });

  test('5: el error de una libreta no corta la sincronización de las demás', async (t) => {
    const dir = await tempDataDir(t);
    const graph = new FakeGraph();
    graph.folders = [{ id: 'f1', displayName: 'Trabajo' }];
    const account: StoredAccount = {
      id: 'acc-ms',
      provider: 'microsoft',
      label: 'a@example.com',
      username: 'a@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret('access-ms', account.label));
    const resource = {
      id: 'c1',
      changeKey: 'ck1',
      givenName: 'Ana',
      surname: 'Pérez',
      displayName: 'Ana Pérez',
    };
    const http: HttpFn = async (request) => {
      if (request.method === 'GET') {
        const path = new URL(request.url).pathname;
        if (path === '/v1.0/me/contacts') return { status: 500, headers: {}, body: '' };
        if (path === '/v1.0/me/contactFolders/f1/contacts') return json(200, { value: [resource] });
      }
      return graph.handle(request);
    };
    const originalWarn = console.warn;
    console.warn = () => {};
    t.after(() => {
      console.warn = originalWarn;
    });
    const host = await Host.create(makeEnv(dir, { http }));
    t.after(async () => {
      await host.stop();
    });

    await host.api.syncNow();
    const snapshot = await host.api.getSnapshot();
    assert.equal(snapshot.contacts.length, 1);
    assert.equal(snapshot.contacts[0]?.fields.displayName, 'Ana Pérez');
    assert.equal(snapshot.accounts[0]?.state, 'error');
  });

  test('6: tras stop no se programa ni se sincroniza nada', async (t) => {
    const dir = await tempDataDir(t);
    const account: StoredAccount = {
      id: 'acc-google',
      provider: 'google',
      label: 'a@example.com',
      username: 'a@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret('access-google', account.label));
    let calls = 0;
    const http: HttpFn = async () => {
      calls += 1;
      return json(200, { connections: [], totalItems: 0 });
    };
    const host = await Host.create(makeEnv(dir, { http }));
    await host.stop();
    await host.api.syncNow();
    host.windowFocused();
    await sleep(20);
    assert.equal(calls, 0);
  });

  test('8: quitar la cuenta durante reconnect no deja su token', async (t) => {
    const dir = await tempDataDir(t);
    const account: StoredAccount = {
      id: 'acc-reconnect',
      provider: 'microsoft',
      label: 'a@example.com',
      username: 'a@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret('access-viejo', account.label));
    let opened!: () => void;
    const openedPromise = new Promise<void>((resolve) => {
      opened = resolve;
    });
    const http: HttpFn = async (request) => {
      if (request.url === MT) return oauthBody('a@example.com', 'token-prohibido');
      if (request.url.includes('/me/contactFolders')) return json(200, { value: [] });
      if (request.url.includes('/me/contacts?')) return json(200, { value: [] });
      return { status: 404, headers: {}, body: '' };
    };
    const host = await Host.create(makeEnv(dir, {
      http,
      openExternal: async () => {
        opened();
      },
    }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.updateSettings({ microsoftClientId: 'ms-id' });

    const reconnectedPromise = host.api.reconnect(account.id, null)
      .then(() => 'resolved' as const, () => 'rejected' as const);
    await openedPromise;
    const removing = host.api.removeAccount(account.id);
    await removing;
    const reconnected = await Promise.race([
      reconnectedPromise,
      sleep(50).then(() => 'pending' as const),
    ]);
    if (reconnected === 'pending') await host.api.cancelOAuth();
    await reconnectedPromise;

    assert.equal(reconnected, 'rejected');
    const snapshot = await host.api.getSnapshot();
    assert.equal(snapshot.accounts.length, 0);
    const secretsRaw = existsSync(join(dir, 'secrets.json'))
      ? await readFile(join(dir, 'secrets.json'), 'utf8')
      : '';
    assert.equal(secretsRaw.includes('acc-reconnect'), false);
    assert.equal(secretsRaw.includes('token-prohibido'), false);
  });

  test('8: crear un contacto durante removeAccount no deja operación huérfana', async (t) => {
    const dir = await tempDataDir(t);
    const graph = new FakeGraph();
    const account: StoredAccount = {
      id: 'acc-remove',
      provider: 'microsoft',
      label: 'a@example.com',
      username: 'a@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret('access-ms', account.label));
    let hold = false;
    let entered!: () => void;
    const enteredPromise = new Promise<void>((resolve) => {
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
    const bookId = (await host.api.getSnapshot()).books[0]?.id;
    assert.ok(bookId !== undefined);

    hold = true;
    const syncing = host.api.syncNow();
    await enteredPromise;
    const removing = host.api.removeAccount(account.id);
    const creating = host.api.createContact(bookId, fields({ givenName: 'Huérfano' }));
    const outcome = await creating.then(() => 'resolved', () => 'rejected');
    hold = false;
    release();
    await syncing;
    await removing;

    assert.equal(outcome, 'rejected');
    const outbox = join(dir, 'store', 'outbox.json');
    if (existsSync(outbox)) {
      const content = await readFile(outbox, 'utf8');
      assert.equal(content.includes(bookId), false);
      assert.equal(content.includes('Huérfano'), false);
    }
  });

  test('9: los pendientes de libretas ocultas cuentan para la insignia', async (t) => {
    const dir = await tempDataDir(t);
    const graph = new FakeGraph();
    const account: StoredAccount = {
      id: 'acc-ms',
      provider: 'microsoft',
      label: 'a@example.com',
      username: 'a@example.com',
      server: '',
    };
    await seedAccount(dir, account, oauthSecret('access-ms', account.label));
    const host = await Host.create(makeEnv(dir, { http: graph.handle }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.syncNow();
    const bookId = (await host.api.getSnapshot()).books[0]?.id;
    assert.ok(bookId !== undefined);
    await host.api.createContact(bookId, fields({ givenName: 'Oculto' }));
    await host.api.setBookVisible(bookId, false);
    const snapshot = await host.api.getSnapshot();
    assert.equal(snapshot.contacts.length, 0);
    assert.equal(statusFor(snapshot).badge, 'pending');
  });

  test('10: un fallo al guardar el token conserva su mensaje', async (t) => {
    const fakeSecrets = {
      get: () => JSON.stringify({
        accessToken: 'viejo',
        refreshToken: 'refresh-viejo',
        expiresAt: 0,
        email: 'a@example.com',
      }),
      set: async () => {
        throw new Error('disco lleno');
      },
    } as unknown as SecretsType;
    const http: HttpFn = async (request) => {
      if (request.url === MT) return oauthBody('a@example.com', 'nuevo');
      return json(200, { value: [] });
    };
    const credentials = new Credentials({
      http,
      secrets: fakeSecrets,
      config: () => ({ googleClientId: '', googleClientSecret: '', microsoftClientId: 'ms-id' }),
      now: () => DEFAULT_NOW,
      random: (bytes) => new Uint8Array(bytes),
    });
    const account: StoredAccount = {
      id: 'acc',
      provider: 'microsoft',
      label: 'a@example.com',
      username: 'a@example.com',
      server: '',
    };
    const source = credentials.source(account);
    await assert.rejects(
      source.listVersions({
        remoteId: '',
        name: 'Contactos',
        capabilities: graphBook('acc').remote.capabilities,
      }),
      (error: unknown) => {
        assert.ok(error instanceof SourceError);
        assert.match(error.message, /disco lleno/);
        return true;
      },
    );
  });
});
