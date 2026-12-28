// Correcciones de la revisión (OAuth): cancelación y state en addOAuth.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { OAuthError } from '@contactos/core';
import type { HttpFn, HttpResponse } from '@contactos/core';
import { Host } from '../src/host/host.ts';
import { makeEnv, tempDataDir } from './support.ts';

const MT = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';

function json(status: number, body: unknown): HttpResponse {
  return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

function idToken(payload: Record<string, unknown>): string {
  const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode(payload)}.firma`;
}

function oauthBody(email: string, accessToken = 'access-nuevo'): HttpResponse {
  return json(200, {
    access_token: accessToken,
    refresh_token: 'refresh-nuevo',
    expires_in: 3600,
    id_token: idToken({ email }),
  });
}

async function finishRedirect(authUrl: string, stateOverride?: string): Promise<void> {
  const url = new URL(authUrl);
  const redirectUri = url.searchParams.get('redirect_uri') ?? '';
  const state = url.searchParams.get('state') ?? '';
  const response = await fetch(
    `${redirectUri}?code=codigo&state=${encodeURIComponent(stateOverride ?? state)}`,
  );
  await response.text();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('correcciones de revisión (OAuth)', () => {
  test('7: cancelar durante el canje surte efecto', async (t) => {
    const dir = await tempDataDir(t);
    let tokenSeen!: () => void;
    const tokenSeenPromise = new Promise<void>((resolve) => {
      tokenSeen = resolve;
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const http: HttpFn = async (request) => {
      if (request.url === MT) {
        tokenSeen();
        await gate;
        return oauthBody('a@example.com', 'token-tarde');
      }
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

    const adding = host.api.addOAuth('microsoft');
    await tokenSeenPromise;
    await host.api.cancelOAuth();
    const outcome = await Promise.race([
      adding.then(() => 'resolved', () => 'rejected'),
      sleep(100).then(() => 'pending'),
    ]);
    release();
    await adding.catch(() => {});
    assert.equal(outcome, 'rejected');
  });

  test('7 y 11: un segundo addOAuth cancela el primero', async (t) => {
    const dir = await tempDataDir(t);
    let tokenCalls = 0;
    let firstTokenSeen!: () => void;
    const firstTokenSeenPromise = new Promise<void>((resolve) => {
      firstTokenSeen = resolve;
    });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const http: HttpFn = async (request) => {
      if (request.url === MT) {
        tokenCalls += 1;
        if (tokenCalls === 1) {
          firstTokenSeen();
          await firstGate;
          return oauthBody('primero@example.com', 'token-1');
        }
        return oauthBody('segundo@example.com', 'token-2');
      }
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

    const first = host.api.addOAuth('microsoft');
    await firstTokenSeenPromise;
    const second = host.api.addOAuth('microsoft');
    const firstOutcome = await Promise.race([
      first.then(() => 'resolved', () => 'rejected'),
      sleep(100).then(() => 'pending'),
    ]);
    const secondId = await second;
    releaseFirst();
    await first.catch(() => {});
    assert.equal(firstOutcome, 'rejected');
    assert.ok(secondId.length > 0);
  });

  test('7: cancelar durante startLoopback surte efecto', async (t) => {
    const dir = await tempDataDir(t);
    const host = await Host.create(makeEnv(dir, {
      http: async () => json(200, {}),
      openExternal: async () => {},
    }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.updateSettings({ microsoftClientId: 'ms-id' });

    const adding = host.api.addOAuth('microsoft');
    await host.api.cancelOAuth();
    const outcome = await Promise.race([
      adding.then(() => 'resolved', () => 'rejected'),
      sleep(100).then(() => 'pending'),
    ]);
    await host.api.cancelOAuth();
    await adding.catch(() => {});
    assert.equal(outcome, 'rejected');
  });

  test('11: addOAuth con state distinto se rechaza', async (t) => {
    const dir = await tempDataDir(t);
    const host = await Host.create(makeEnv(dir, {
      http: async () => json(200, {}),
      openExternal: async (url) => {
        await finishRedirect(url, 'otro-state');
      },
    }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.updateSettings({ microsoftClientId: 'ms-id' });
    await assert.rejects(
      host.api.addOAuth('microsoft'),
      (error: unknown) => error instanceof OAuthError && error.kind === 'state',
    );
    assert.equal((await host.api.getSnapshot()).accounts.length, 0);
  });

  test('11: cancelar mientras se espera la redirección surte efecto', async (t) => {
    const dir = await tempDataDir(t);
    let opened!: () => void;
    const openedPromise = new Promise<void>((resolve) => {
      opened = resolve;
    });
    const host = await Host.create(makeEnv(dir, {
      http: async () => json(200, {}),
      openExternal: async () => {
        opened();
      },
    }));
    t.after(async () => {
      await host.stop();
    });
    await host.api.updateSettings({ microsoftClientId: 'ms-id' });

    const adding = host.api.addOAuth('microsoft');
    await openedPromise;
    await host.api.cancelOAuth();
    await assert.rejects(adding, /cancel/i);
  });
});
