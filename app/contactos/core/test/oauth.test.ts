import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  OAuthError,
  TokenKeeper,
  buildAuthUrl,
  createPkce,
  exchangeCode,
  parseRedirect,
  refreshTokens,
} from '../src/oauth.ts';
import type { OAuthClient, OAuthTokens } from '../src/oauth.ts';
import type { HttpFn, HttpRequest, HttpResponse } from '../src/source.ts';
import { GRAPH_CONTACTS_SCOPES } from '../src/graph/source.ts';
import { GOOGLE_CONTACTS_SCOPES } from '../src/google/source.ts';

function seqRandom(): (bytes: number) => Uint8Array {
  let seed = 0;
  return (bytes) => {
    const out = new Uint8Array(bytes);
    for (let i = 0; i < bytes; i += 1) out[i] = (seed + i * 17 + 3) & 0xff;
    seed += 5;
    return out;
  };
}

function idToken(payload: Record<string, unknown>): string {
  const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode(payload)}.firma`;
}

function makeHttp(
  handler: (request: HttpRequest) => HttpResponse | Promise<HttpResponse>,
): { http: HttpFn; calls: HttpRequest[] } {
  const calls: HttpRequest[] = [];
  return {
    calls,
    http: async (request) => {
      calls.push(request);
      return handler(request);
    },
  };
}

function json(status: number, body: unknown): HttpResponse {
  return { status, headers: {}, body: JSON.stringify(body) };
}

const GOOGLE: OAuthClient = { provider: 'google', clientId: 'google-id', clientSecret: 'google-secret' };
const MICROSOFT: OAuthClient = { provider: 'microsoft', clientId: 'ms-id', clientSecret: null };

describe('PKCE y URL de permiso', () => {
  it('genera verifier base64url y challenge S256', async () => {
    const pkce = await createPkce(seqRandom());
    assert.match(pkce.verifier, /^[A-Za-z0-9_-]{64}$/);
    assert.match(pkce.challenge, /^[A-Za-z0-9_-]{43}$/);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pkce.verifier));
    assert.equal(pkce.challenge, Buffer.from(digest).toString('base64url'));
  });

  it('Microsoft: la URL lleva PKCE, state y los permisos de GRAPH_CONTACTS_SCOPES', async () => {
    const pkce = await createPkce(seqRandom());
    const redirect = 'http://localhost:4567/oauth';
    const url = new URL(buildAuthUrl(MICROSOFT, redirect, pkce.challenge, 'estado-1'));
    assert.equal(url.origin + url.pathname, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
    assert.equal(url.searchParams.get('client_id'), 'ms-id');
    assert.equal(url.searchParams.get('redirect_uri'), redirect);
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.equal(url.searchParams.get('code_challenge'), pkce.challenge);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('state'), 'estado-1');
    assert.deepEqual(url.searchParams.get('scope')?.split(' '), [...GRAPH_CONTACTS_SCOPES]);
  });

  it('Google: la URL lleva PKCE, state, offline y sus permisos', async () => {
    const pkce = await createPkce(seqRandom());
    const redirect = 'http://127.0.0.1:4567/oauth';
    const url = new URL(buildAuthUrl(GOOGLE, redirect, pkce.challenge, 'estado-2'));
    assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.equal(url.searchParams.get('prompt'), 'consent');
    assert.equal(url.searchParams.get('code_challenge'), pkce.challenge);
    assert.equal(url.searchParams.get('state'), 'estado-2');
    assert.deepEqual(url.searchParams.get('scope')?.split(' '), [...GOOGLE_CONTACTS_SCOPES]);
  });

  it('sin ID de cliente da un error que manda a Ajustes', () => {
    assert.throws(
      () => buildAuthUrl({ ...MICROSOFT, clientId: '' }, 'http://localhost:1/oauth', 'c', 's'),
      (error: unknown) => error instanceof OAuthError && error.kind === 'config' && /Ajustes/.test(error.message),
    );
  });
});

describe('parseRedirect', () => {
  it('devuelve el código si el state coincide y rechaza otro state', () => {
    assert.equal(parseRedirect('http://localhost:1/oauth?code=abc&state=ok', 'ok', 'microsoft'), 'abc');
    assert.throws(
      () => parseRedirect('http://localhost:1/oauth?code=abc&state=otro', 'ok', 'microsoft'),
      (error: unknown) => error instanceof OAuthError && error.kind === 'state',
    );
  });

  it('distingue cancelación y error del servicio', () => {
    assert.throws(
      () => parseRedirect('http://localhost:1/oauth?error=access_denied', 'ok'),
      (error: unknown) => error instanceof OAuthError && error.kind === 'denied',
    );
    assert.throws(
      () => parseRedirect('http://localhost:1/oauth?error=server_error', 'ok'),
      (error: unknown) => error instanceof OAuthError && error.kind === 'server',
    );
  });
});

describe('canje y renovación', () => {
  it('Microsoft no envía secreto aunque se pase; Google sí lo envía si lo hay', async () => {
    const body = {
      access_token: 'acc-1',
      refresh_token: 'ref-1',
      expires_in: 3600,
      id_token: idToken({ email: 'ana@example.com' }),
    };
    const server = makeHttp(() => json(200, body));
    const ms = await exchangeCode(
      server.http,
      { ...MICROSOFT, clientSecret: 'ignorar' },
      'codigo',
      'verifier',
      'http://localhost:4567/oauth',
      1000,
    );
    assert.equal(ms.accessToken, 'acc-1');
    assert.equal(ms.refreshToken, 'ref-1');
    assert.equal(ms.expiresAt, 1000 + 3600 * 1000);
    assert.equal(ms.email, 'ana@example.com');
    const msParams = new URLSearchParams(server.calls[0]!.body);
    assert.equal(msParams.get('grant_type'), 'authorization_code');
    assert.equal(msParams.get('code_verifier'), 'verifier');
    assert.equal(msParams.get('client_secret'), null);
    assert.equal(server.calls[0]!.url, 'https://login.microsoftonline.com/common/oauth2/v2.0/token');

    const googleServer = makeHttp(() => json(200, body));
    await exchangeCode(
      googleServer.http,
      GOOGLE,
      'codigo',
      'verifier',
      'http://127.0.0.1:4567/oauth',
      1000,
    );
    const googleParams = new URLSearchParams(googleServer.calls[0]!.body);
    assert.equal(googleParams.get('client_secret'), 'google-secret');
    assert.equal(googleServer.calls[0]!.url, 'https://oauth2.googleapis.com/token');
  });

  it('renueva conservando el refresh token y el correo si no vienen', async () => {
    const server = makeHttp(() => json(200, { access_token: 'acc-2', expires_in: 60 }));
    const tokens: OAuthTokens = {
      accessToken: 'acc-1',
      refreshToken: 'ref-1',
      expiresAt: 0,
      email: 'ana@example.com',
    };
    const next = await refreshTokens(server.http, MICROSOFT, tokens, 5000);
    assert.equal(next.accessToken, 'acc-2');
    assert.equal(next.refreshToken, 'ref-1');
    assert.equal(next.email, 'ana@example.com');
    assert.equal(next.expiresAt, 5000 + 60_000);
  });

  it('clasifica invalid_grant, red y servidor', async () => {
    const invalid = makeHttp(() => json(400, { error: 'invalid_grant' }));
    await assert.rejects(
      refreshTokens(invalid.http, MICROSOFT, { accessToken: 'a', refreshToken: 'r', expiresAt: 0, email: null }, 1),
      (error: unknown) => error instanceof OAuthError && error.kind === 'invalidGrant',
    );
    const network = makeHttp(() => {
      throw new Error('sin red');
    });
    await assert.rejects(
      refreshTokens(network.http, MICROSOFT, { accessToken: 'a', refreshToken: 'r', expiresAt: 0, email: null }, 1),
      (error: unknown) => error instanceof OAuthError && error.kind === 'network',
    );
    const down = makeHttp(() => json(503, {}));
    await assert.rejects(
      refreshTokens(down.http, MICROSOFT, { accessToken: 'a', refreshToken: 'r', expiresAt: 0, email: null }, 1),
      (error: unknown) => error instanceof OAuthError && error.kind === 'server',
    );
  });
});

describe('TokenKeeper', () => {
  it('caducado: renueva una vez aunque lo pidan dos a la vez y guarda antes de usarlo', async () => {
    const seenSecrets: string[] = [];
    let tokenCalls = 0;
    const http: HttpFn = async (request) => {
      tokenCalls += 1;
      return json(200, { access_token: 'nuevo', refresh_token: 'ref-2', expires_in: 3600 });
    };
    const keeper = new TokenKeeper(
      http,
      MICROSOFT,
      { accessToken: 'viejo', refreshToken: 'ref-1', expiresAt: 100, email: null },
      () => 0,
      async (tokens) => {
        await new Promise<void>((resolve) => setImmediate(resolve));
        seenSecrets.push(tokens.accessToken);
      },
    );
    const [a, b] = await Promise.all([keeper.authorization(), keeper.authorization()]);
    assert.equal(a, 'Bearer nuevo');
    assert.equal(b, 'Bearer nuevo');
    assert.equal(tokenCalls, 1);
    assert.deepEqual(seenSecrets, ['nuevo']);
  });

  it('no renueva si el token sigue vigente', async () => {
    const http = makeHttp(() => {
      throw new Error('no debería pedir token');
    });
    const keeper = new TokenKeeper(
      http.http,
      MICROSOFT,
      { accessToken: 'vigente', refreshToken: 'ref', expiresAt: 100_000, email: null },
      () => 0,
      () => {},
    );
    assert.equal(await keeper.authorization(), 'Bearer vigente');
    assert.equal(http.calls.length, 0);
  });

  it('si no se puede guardar el token nuevo, no lo entrega', async () => {
    const server = makeHttp(() => json(200, { access_token: 'nuevo', expires_in: 3600 }));
    const keeper = new TokenKeeper(
      server.http,
      MICROSOFT,
      { accessToken: 'viejo', refreshToken: 'ref', expiresAt: 0, email: null },
      () => 0,
      () => {
        throw new Error('disco lleno');
      },
    );
    await assert.rejects(keeper.authorization(), /disco lleno/);
  });
});
