// Criterio 3: un token caducado se renueva una sola vez aunque lo pidan dos libretas a la
// vez, y el token renovado queda guardado antes de usarse.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HttpFn, HttpRequest, HttpResponse } from '@contactos/core';
import { Secrets } from '@memento/desktop/host/secrets';
import { Credentials } from '../src/host/credentials.ts';
import type { StoredAccount } from '../src/host/accounts-store.ts';
import { DEFAULT_NOW, fakeCrypto, tempDataDir } from './support.ts';

function json(status: number, body: unknown): HttpResponse {
  return { status, headers: {}, body: JSON.stringify(body) };
}

function authHeader(request: HttpRequest): string | null {
  for (const [key, value] of Object.entries(request.headers)) {
    if (key.toLowerCase() === 'authorization') return value;
  }
  return null;
}

describe('Credentials: renovación de token', () => {
  it('renueva una vez para dos libretas a la vez y guarda antes de usar', async (t) => {
    const dir = await tempDataDir(t);
    const secrets = await Secrets.open(join(dir, 'secrets.json'), fakeCrypto);
    const account: StoredAccount = {
      id: 'acc-ms',
      provider: 'microsoft',
      label: 'ana@example.com',
      username: 'ana@example.com',
      server: '',
    };
    await secrets.set(account.id, JSON.stringify({
      accessToken: 'viejo-token',
      refreshToken: 'ref-1',
      expiresAt: DEFAULT_NOW - 1000,
      email: 'ana@example.com',
    }));

    let tokenCalls = 0;
    const savedWhenGraphCalled: boolean[] = [];
    const graphAuth: Array<string | null> = [];
    const http: HttpFn = async (request) => {
      if (request.url.includes('login.microsoftonline.com')) {
        tokenCalls += 1;
        await new Promise<void>((resolve) => setImmediate(resolve));
        return json(200, {
          access_token: 'nuevo-token',
          refresh_token: 'ref-2',
          expires_in: 3600,
        });
      }
      if (request.url.includes('graph.microsoft.com')) {
        graphAuth.push(authHeader(request));
        const current = secrets.get(account.id) ?? '';
        savedWhenGraphCalled.push(current.includes('nuevo-token'));
        return json(200, { value: [] });
      }
      throw new Error(`petición inesperada: ${request.url}`);
    };

    const credentials = new Credentials({
      http,
      secrets,
      config: () => ({ googleClientId: '', googleClientSecret: '', microsoftClientId: 'ms-id' }),
      now: () => DEFAULT_NOW,
      random: (bytes) => new Uint8Array(bytes),
    });
    const sourceA = credentials.source(account);
    const sourceB = credentials.source(account);
    const bookA = {
      remoteId: '',
      name: 'Contactos',
      capabilities: {
        readOnly: false,
        fields: [] as const,
        maxEmails: 3,
        emailLabels: false,
        phoneKinds: ['home', 'work', 'mobile'] as const,
        customLabels: false,
        birthdayWithoutYear: false,
      },
    };
    const bookB = { ...bookA, remoteId: 'folder-1', name: 'Trabajo' };

    await Promise.all([sourceA.listVersions(bookA), sourceB.listVersions(bookB)]);

    assert.equal(tokenCalls, 1, 'el token solo debe renovarse una vez');
    assert.equal(graphAuth.length, 2);
    assert.deepEqual(graphAuth, ['Bearer nuevo-token', 'Bearer nuevo-token']);
    assert.deepEqual(savedWhenGraphCalled, [true, true]);
    const stored = JSON.parse(secrets.get(account.id) ?? '{}') as Record<string, unknown>;
    assert.equal(stored['accessToken'], 'nuevo-token');
    assert.equal(stored['refreshToken'], 'ref-2');
    const rawSecrets = await readFile(join(dir, 'secrets.json'), 'utf8');
    assert.equal(rawSecrets.includes('nuevo-token'), false);
  });

  it('permiso revocado: authorization lanza SourceError de tipo auth', async (t) => {
    const dir = await tempDataDir(t);
    const secrets = await Secrets.open(join(dir, 'secrets.json'), fakeCrypto);
    const account: StoredAccount = {
      id: 'acc-google',
      provider: 'google',
      label: 'ana@example.com',
      username: 'ana@example.com',
      server: '',
    };
    await secrets.set(account.id, JSON.stringify({
      accessToken: 'viejo',
      refreshToken: 'ref',
      expiresAt: 0,
      email: 'ana@example.com',
    }));
    const http: HttpFn = async (request) => {
      if (request.url.includes('oauth2.googleapis.com')) {
        return json(400, { error: 'invalid_grant' });
      }
      throw new Error('no debería llegar a Google');
    };
    const credentials = new Credentials({
      http,
      secrets,
      config: () => ({ googleClientId: 'g-id', googleClientSecret: '', microsoftClientId: '' }),
      now: () => DEFAULT_NOW,
      random: (bytes) => new Uint8Array(bytes),
    });
    const source = credentials.source(account);
    const book = {
      remoteId: 'people/me',
      name: 'Contactos',
      capabilities: {
        readOnly: false,
        fields: [] as const,
        maxEmails: null,
        emailLabels: true,
        phoneKinds: ['home', 'work', 'mobile', 'other', 'custom'] as const,
        customLabels: true,
        birthdayWithoutYear: true,
      },
    };
    await assert.rejects(
      source.listVersions(book),
      (error: unknown) => {
        assert.equal((error as { name?: string }).name, 'SourceError');
        assert.equal((error as { kind?: string }).kind, 'auth');
        return true;
      },
    );
  });
});
