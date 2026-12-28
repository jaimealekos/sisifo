import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GOOGLE_SCOPES,
  OAuthError,
  TokenKeeper,
  buildAuthUrl,
  createPkce,
  exchangeCode,
  googleCalDavUrl,
  listGoogleCalendars,
  parseRedirect,
  refreshTokens,
  type GoogleClient,
  type OAuthTokens,
} from '../src/oauth.ts';
import type { HttpFn, HttpRequest, HttpResponse } from '../src/dav/index.ts';

const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const CLIENT: GoogleClient = { clientId: 'id.apps.googleusercontent.com', clientSecret: 'secret' };
const REDIRECT = 'http://127.0.0.1:4321';

interface Fake {
  http: HttpFn;
  requests: HttpRequest[];
}

function fakeHttp(responses: HttpResponse[]): Fake {
  const requests: HttpRequest[] = [];
  const queue = [...responses];
  const http: HttpFn = async (req) => {
    requests.push(req);
    const next = queue.shift();
    if (next === undefined) throw new Error(`Sin respuesta preparada para ${req.method} ${req.url}`);
    return next;
  };
  return { http, requests };
}

function json(data: unknown, status = 200): HttpResponse {
  return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) };
}

function idToken(payload: Record<string, unknown>): string {
  return `header.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`;
}

describe('createPkce', () => {
  it('reproduce el vector de RFC 7636 con un random fijo', async () => {
    const rfcBytes = Buffer.from(RFC_VERIFIER, 'base64url');
    const { verifier, challenge } = await createPkce(() => rfcBytes);
    assert.equal(verifier, RFC_VERIFIER);
    assert.equal(challenge, RFC_CHALLENGE);
  });

  it('con 48 bytes produce un verifier base64url de 64 caracteres sin relleno', async () => {
    const { verifier } = await createPkce((bytes) => new Uint8Array(bytes).fill(7));
    assert.equal(verifier.length, 64);
    assert.equal(verifier.includes('='), false);
    assert.match(verifier, /^[A-Za-z0-9_-]+$/);
  });
});

describe('buildAuthUrl', () => {
  it('incluye todos los parámetros y el redirect exacto', () => {
    const url = buildAuthUrl(CLIENT, REDIRECT, 'challenge123', 'state123');
    const parsed = new URL(url);
    assert.equal(`${parsed.origin}${parsed.pathname}`, 'https://accounts.google.com/o/oauth2/v2/auth');
    const params = parsed.searchParams;
    assert.equal(params.get('client_id'), CLIENT.clientId);
    assert.equal(params.get('redirect_uri'), REDIRECT);
    assert.equal(params.get('response_type'), 'code');
    assert.equal(params.get('scope'), GOOGLE_SCOPES.join(' '));
    assert.equal(params.get('access_type'), 'offline');
    assert.equal(params.get('prompt'), 'consent');
    assert.equal(params.get('code_challenge'), 'challenge123');
    assert.equal(params.get('code_challenge_method'), 'S256');
    assert.equal(params.get('state'), 'state123');
  });
});

describe('parseRedirect', () => {
  it('devuelve el code cuando el state coincide', () => {
    assert.equal(parseRedirect('http://127.0.0.1:1/?code=x&state=s', 's'), 'x');
  });

  it('lanza state cuando el state no coincide', () => {
    assert.throws(
      () => parseRedirect('http://127.0.0.1:1/?code=x&state=otro', 's'),
      (err: unknown) => err instanceof OAuthError
        && err.kind === 'state'
        && err.message === 'La respuesta de Google no corresponde a esta petición; vuelve a intentarlo.',
    );
  });

  it('lanza denied con error=access_denied', () => {
    assert.throws(
      () => parseRedirect('http://127.0.0.1:1/?error=access_denied', 's'),
      (err: unknown) => err instanceof OAuthError
        && err.kind === 'denied'
        && err.message === 'Has cancelado el acceso a Google.',
    );
  });

  it('lanza con el valor de un error distinto de access_denied', () => {
    assert.throws(
      () => parseRedirect('http://127.0.0.1:1/?error=invalid_scope', 's'),
      (err: unknown) => err instanceof OAuthError
        && err.kind === 'server'
        && err.message.includes('invalid_scope'),
    );
  });
});

describe('exchangeCode', () => {
  it('envía el formulario, calcula expiresAt y lee el email del id_token', async () => {
    const { http, requests } = fakeHttp([json({
      access_token: 'at',
      refresh_token: 'rt',
      expires_in: 3600,
      id_token: idToken({ email: 'persona@example.com' }),
    })]);
    const tokens = await exchangeCode(http, CLIENT, 'code1', 'ver1', REDIRECT, 1000);
    assert.deepEqual(tokens, {
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: 1000 + 3600 * 1000,
      email: 'persona@example.com',
    });
    const req = requests[0]!;
    assert.equal(req.method, 'POST');
    assert.equal(req.url, 'https://oauth2.googleapis.com/token');
    assert.equal(req.headers['content-type'], 'application/x-www-form-urlencoded');
    const body = new URLSearchParams(req.body);
    assert.equal(body.get('grant_type'), 'authorization_code');
    assert.equal(body.get('code'), 'code1');
    assert.equal(body.get('code_verifier'), 'ver1');
    assert.equal(body.get('client_id'), CLIENT.clientId);
    assert.equal(body.get('redirect_uri'), REDIRECT);
    assert.equal(body.get('client_secret'), 'secret');
  });

  it('omite client_secret cuando es null', async () => {
    const noSecret: GoogleClient = { clientId: 'id', clientSecret: null };
    const { http, requests } = fakeHttp([json({ access_token: 'at', refresh_token: 'rt', expires_in: 60 })]);
    await exchangeCode(http, noSecret, 'c', 'v', REDIRECT, 0);
    assert.equal(new URLSearchParams(requests[0]!.body).get('client_secret'), null);
  });

  it('convierte un 400 invalid_grant en invalidGrant', async () => {
    const { http } = fakeHttp([json({ error: 'invalid_grant' }, 400)]);
    await assert.rejects(
      exchangeCode(http, CLIENT, 'c', 'v', REDIRECT, 0),
      (err: unknown) => err instanceof OAuthError
        && err.kind === 'invalidGrant'
        && err.message === 'Google ha revocado el acceso de Memento; vuelve a conectar la cuenta.',
    );
  });

  it('sin refresh_token lanza server con el mensaje de reconexión', async () => {
    const { http } = fakeHttp([json({ access_token: 'at', expires_in: 60 })]);
    await assert.rejects(
      exchangeCode(http, CLIENT, 'c', 'v', REDIRECT, 0),
      (err: unknown) => err instanceof OAuthError
        && err.kind === 'server'
        && err.message === 'Google no devolvió el permiso de acceso sin conexión; '
          + 'quita Memento en tu cuenta de Google y vuelve a conectar.',
    );
  });

  it('incluye error, descripción y cómo corregir en un 4xx distinto de invalid_grant', async () => {
    const { http } = fakeHttp([
      json({ error: 'invalid_client', error_description: 'The OAuth client was not found.' }, 401),
    ]);
    await assert.rejects(exchangeCode(http, CLIENT, 'c', 'v', REDIRECT, 0), (err: unknown) => {
      assert.ok(err instanceof OAuthError);
      assert.equal(err.kind, 'server');
      assert.match(err.message, /invalid_client/);
      assert.match(err.message, /The OAuth client was not found\./);
      assert.match(err.message, /Revisa el ID y el secreto de cliente en Ajustes\./);
      return true;
    });
  });

  it('convierte un JSON ilegible en server', async () => {
    const { http } = fakeHttp([{ status: 200, headers: {}, body: 'esto no es JSON <<<' }]);
    await assert.rejects(
      exchangeCode(http, CLIENT, 'c', 'v', REDIRECT, 0),
      (err: unknown) => err instanceof OAuthError && err.kind === 'server',
    );
  });

  it('convierte un fallo de red en network y un 5xx en server', async () => {
    const offline: HttpFn = async () => {
      throw new TypeError('fetch failed');
    };
    await assert.rejects(
      exchangeCode(offline, CLIENT, 'c', 'v', REDIRECT, 0),
      (err: unknown) => err instanceof OAuthError && err.kind === 'network',
    );
    const { http } = fakeHttp([json({ error: 'boom' }, 503)]);
    await assert.rejects(
      exchangeCode(http, CLIENT, 'c', 'v', REDIRECT, 0),
      (err: unknown) => err instanceof OAuthError && err.kind === 'server',
    );
  });
});

describe('refreshTokens', () => {
  const tokens: OAuthTokens = { accessToken: 'old', refreshToken: 'rt', expiresAt: 0, email: 'a@b.c' };

  it('conserva refreshToken y email cuando la respuesta no los trae', async () => {
    const { http, requests } = fakeHttp([json({ access_token: 'new', expires_in: 3600 })]);
    const refreshed = await refreshTokens(http, CLIENT, tokens, 500);
    assert.deepEqual(refreshed, {
      accessToken: 'new',
      refreshToken: 'rt',
      expiresAt: 500 + 3600 * 1000,
      email: 'a@b.c',
    });
    const body = new URLSearchParams(requests[0]!.body);
    assert.equal(body.get('grant_type'), 'refresh_token');
    assert.equal(body.get('refresh_token'), 'rt');
  });

  it('usa el refresh_token nuevo si viene', async () => {
    const { http } = fakeHttp([json({ access_token: 'new', refresh_token: 'rt2', expires_in: 60 })]);
    const refreshed = await refreshTokens(http, CLIENT, tokens, 0);
    assert.equal(refreshed.refreshToken, 'rt2');
  });

  it('convierte un 400 invalid_grant en invalidGrant', async () => {
    const { http } = fakeHttp([json({ error: 'invalid_grant' }, 400)]);
    await assert.rejects(
      refreshTokens(http, CLIENT, tokens, 0),
      (err: unknown) => err instanceof OAuthError && err.kind === 'invalidGrant',
    );
  });
});

describe('TokenKeeper', () => {
  it('agrupa tres authorization concurrentes en un solo refresco', async () => {
    let refreshes = 0;
    const http: HttpFn = async (req) => {
      refreshes += 1;
      assert.equal(new URLSearchParams(req.body).get('grant_type'), 'refresh_token');
      return json({ access_token: `at${refreshes}`, expires_in: 3600 });
    };
    let onRefreshCalls = 0;
    const keeper = new TokenKeeper(
      http,
      CLIENT,
      { accessToken: 'old', refreshToken: 'rt', expiresAt: 0, email: null },
      () => 100_000,
      () => {
        onRefreshCalls += 1;
      },
    );
    const headers = await Promise.all([
      keeper.authorization(),
      keeper.authorization(),
      keeper.authorization(),
    ]);
    assert.equal(refreshes, 1);
    assert.equal(onRefreshCalls, 1);
    assert.deepEqual(headers, ['Bearer at1', 'Bearer at1', 'Bearer at1']);
  });

  it('no refresca si quedan más de 60 s', async () => {
    let calls = 0;
    const http: HttpFn = async () => {
      calls += 1;
      return json({ access_token: 'ignored', expires_in: 3600 });
    };
    const keeper = new TokenKeeper(
      http,
      CLIENT,
      { accessToken: 'fresh', refreshToken: 'rt', expiresAt: 200_000, email: null },
      () => 100_000,
      () => {},
    );
    assert.equal(await keeper.authorization(), 'Bearer fresh');
    assert.equal(calls, 0);
  });

  it('refresca en el límite de 59 999 ms', async () => {
    let calls = 0;
    const http: HttpFn = async () => {
      calls += 1;
      return json({ access_token: 'at', expires_in: 3600 });
    };
    const keeper = new TokenKeeper(
      http,
      CLIENT,
      { accessToken: 'old', refreshToken: 'rt', expiresAt: 159_999, email: null },
      () => 100_000,
      () => {},
    );
    assert.equal(await keeper.authorization(), 'Bearer at');
    assert.equal(calls, 1);
  });

  it('reintenta el refresco tras un fallo previo', async () => {
    let calls = 0;
    const http: HttpFn = async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('fetch failed');
      return json({ access_token: 'at2', expires_in: 3600 });
    };
    let onRefreshCalls = 0;
    const keeper = new TokenKeeper(
      http,
      CLIENT,
      { accessToken: 'old', refreshToken: 'rt', expiresAt: 0, email: null },
      () => 100_000,
      () => {
        onRefreshCalls += 1;
      },
    );
    await assert.rejects(
      keeper.authorization(),
      (err: unknown) => err instanceof OAuthError && err.kind === 'network',
    );
    assert.equal(await keeper.authorization(), 'Bearer at2');
    assert.equal(calls, 2);
    assert.equal(onRefreshCalls, 1);
  });
});

describe('listGoogleCalendars', () => {
  it('recorre dos páginas y mapea color y readOnly', async () => {
    const first = json({
      items: [{ id: 'a', summary: 'A', backgroundColor: '#AABBCC', accessRole: 'owner', primary: true }],
      nextPageToken: 'tok 1',
    });
    const second = json({
      items: [
        { id: 'b', summary: 'B', backgroundColor: '#112233', accessRole: 'reader', primary: false },
        { id: 'c', summary: 'C', backgroundColor: '#445566', accessRole: 'freeBusyReader', primary: false },
      ],
    });
    const { http, requests } = fakeHttp([first, second]);
    const calendars = await listGoogleCalendars(http, 'Bearer at');
    assert.deepEqual(calendars, [
      { id: 'a', name: 'A', color: '#aabbcc', readOnly: false, primary: true },
      { id: 'b', name: 'B', color: '#112233', readOnly: true, primary: false },
      { id: 'c', name: 'C', color: '#445566', readOnly: true, primary: false },
    ]);
    assert.equal(requests.length, 2);
    assert.equal(requests[0]!.method, 'GET');
    assert.equal(requests[0]!.url, 'https://www.googleapis.com/calendar/v3/users/me/calendarList');
    assert.equal(requests[0]!.headers.authorization, 'Bearer at');
    assert.equal(
      requests[1]!.url,
      'https://www.googleapis.com/calendar/v3/users/me/calendarList?pageToken=tok%201',
    );
  });

  it('convierte un JSON ilegible en server', async () => {
    const { http } = fakeHttp([{ status: 200, headers: {}, body: 'esto no es JSON <<<' }]);
    await assert.rejects(
      listGoogleCalendars(http, 'Bearer at'),
      (err: unknown) => err instanceof OAuthError && err.kind === 'server',
    );
  });
});

describe('googleCalDavUrl', () => {
  it('codifica # y @ del id del calendario', () => {
    assert.equal(
      googleCalDavUrl('es.spain#holiday@group.v.calendar.google.com'),
      'https://apidata.googleusercontent.com/caldav/v2/'
        + 'es.spain%23holiday%40group.v.calendar.google.com/events/',
    );
  });
});
