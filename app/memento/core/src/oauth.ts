// Flujo OAuth 2 (código de autorización con PKCE) para Google en apps de escritorio.

import { t } from './i18n/index.ts';
import type { HttpFn } from './dav/index.ts';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALENDAR_LIST_URL = 'https://www.googleapis.com/calendar/v3/users/me/calendarList';
const CALDAV_BASE = 'https://apidata.googleusercontent.com/caldav/v2';

const REFRESH_MARGIN_MS = 60_000;
const VERIFIER_BYTES = 48; // 48 bytes → 64 caracteres en base64url

export const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/calendar', 'openid', 'email'];

export interface GoogleClient {
  clientId: string;
  clientSecret: string | null;
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // ms
  email: string | null;
}

export type OAuthErrorKind = 'denied' | 'state' | 'invalidGrant' | 'network' | 'server';

export class OAuthError extends Error {
  readonly kind: OAuthErrorKind;

  constructor(kind: OAuthErrorKind, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'OAuthError';
    this.kind = kind;
  }
}

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

/**
 * Genera el `code_verifier` (base64url sin relleno) y su `code_challenge` S256.
 * Es asíncrona porque el hash usa `crypto.subtle`.
 */
export async function createPkce(
  random: (bytes: number) => Uint8Array,
): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(random(VERIFIER_BYTES));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

export function buildAuthUrl(client: GoogleClient, redirectUri: string, challenge: string, state: string): string {
  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

export function parseRedirect(url: string, expectedState: string): string {
  const params = new URL(url).searchParams;
  const error = params.get('error');
  if (error === 'access_denied') {
    throw new OAuthError('denied', t('Has cancelado el acceso a Google.'));
  }
  if (error !== null && error !== '') {
    throw new OAuthError('server', t('Google devolvió un error de autorización: {error}.', { error }));
  }
  if (params.get('state') !== expectedState) {
    throw new OAuthError('state', t('La respuesta de Google no corresponde a esta petición; vuelve a intentarlo.'));
  }
  const code = params.get('code');
  if (code === null || code === '') {
    throw new OAuthError('server', t('La respuesta de Google no incluye el código de autorización.'));
  }
  return code;
}

function parseJson(body: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new OAuthError('server', t('Google devolvió una respuesta ilegible; inténtalo de nuevo.'));
  }
  return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
}

function errorHint(code: string): string {
  switch (code) {
    case 'invalid_client':
      return t('Revisa el ID y el secreto de cliente en Ajustes.');
    case 'redirect_uri_mismatch':
      return t('El redirect configurado no coincide con el registrado en Google.');
    case 'invalid_scope':
      return t('Revisa los permisos solicitados en Ajustes.');
    default:
      return t('Revisa la configuración de la cuenta en Ajustes.');
  }
}

function describeHttpError(data: Record<string, unknown>, status: number): string {
  const code = textOf(data['error']);
  const detail = textOf(data['error_description']);
  const description = [code, detail].filter((part) => part !== '').join(': ');
  const hint = errorHint(code);
  return description === ''
    ? t('Google rechazó la petición ({status}). {hint}', { status, hint })
    : t('Google rechazó la petición ({status}): {detail}. {hint}', { status, detail: description, hint });
}

async function requestToken(http: HttpFn, params: Record<string, string>): Promise<Record<string, unknown>> {
  const body = new URLSearchParams(params).toString();
  let response;
  try {
    response = await http({
      method: 'POST',
      url: TOKEN_URL,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (cause) {
    throw new OAuthError('network', t('Sin conexión con Google.'), cause);
  }
  const data = parseJson(response.body);
  if (response.status >= 400 && response.status < 500 && data['error'] === 'invalid_grant') {
    throw new OAuthError('invalidGrant', t('Google ha revocado el acceso de Memento; vuelve a conectar la cuenta.'));
  }
  if (response.status >= 500) {
    throw new OAuthError('server', t('Google no está disponible ({status}); inténtalo de nuevo.', { status: response.status }));
  }
  if (response.status < 200 || response.status >= 300) {
    throw new OAuthError('server', describeHttpError(data, response.status));
  }
  return data;
}

function accessTokenFrom(data: Record<string, unknown>): string {
  const token = data['access_token'];
  if (typeof token !== 'string' || token === '') {
    throw new OAuthError('server', t('Google no devolvió el token de acceso.'));
  }
  return token;
}

function expiresAtFrom(data: Record<string, unknown>, now: number): number {
  const seconds = Number(data['expires_in']);
  if (!Number.isFinite(seconds)) {
    throw new OAuthError('server', t('Google no devolvió la caducidad del token.'));
  }
  return now + seconds * 1000;
}

function optionalString(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

// Sin verificar la firma: el id_token viene directo de Google por HTTPS.
function emailFromIdToken(data: Record<string, unknown>): string | null {
  const idToken = data['id_token'];
  if (typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as Record<string, unknown>;
    return typeof payload['email'] === 'string' ? payload['email'] : null;
  } catch {
    return null;
  }
}

export async function exchangeCode(
  http: HttpFn,
  client: GoogleClient,
  code: string,
  verifier: string,
  redirectUri: string,
  now: number,
): Promise<OAuthTokens> {
  const params: Record<string, string> = {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    client_id: client.clientId,
    redirect_uri: redirectUri,
  };
  if (client.clientSecret !== null) params['client_secret'] = client.clientSecret;
  const data = await requestToken(http, params);
  const refreshToken = optionalString(data, 'refresh_token');
  if (refreshToken === null) {
    throw new OAuthError('server',
      t('Google no devolvió el permiso de acceso sin conexión; quita Memento en tu cuenta de Google y vuelve a conectar.'));
  }
  return {
    accessToken: accessTokenFrom(data),
    refreshToken,
    expiresAt: expiresAtFrom(data, now),
    email: emailFromIdToken(data),
  };
}

export async function refreshTokens(
  http: HttpFn,
  client: GoogleClient,
  tokens: OAuthTokens,
  now: number,
): Promise<OAuthTokens> {
  const params: Record<string, string> = {
    grant_type: 'refresh_token',
    refresh_token: tokens.refreshToken,
    client_id: client.clientId,
  };
  if (client.clientSecret !== null) params['client_secret'] = client.clientSecret;
  const data = await requestToken(http, params);
  return {
    accessToken: accessTokenFrom(data),
    refreshToken: optionalString(data, 'refresh_token') ?? tokens.refreshToken,
    expiresAt: expiresAtFrom(data, now),
    email: emailFromIdToken(data) ?? tokens.email,
  };
}

export class TokenKeeper {
  readonly #http: HttpFn;
  readonly #client: GoogleClient;
  readonly #now: () => number;
  readonly #onRefresh: (tokens: OAuthTokens) => void;
  #tokens: OAuthTokens;
  #refreshing: Promise<OAuthTokens> | null = null;

  constructor(
    http: HttpFn,
    client: GoogleClient,
    tokens: OAuthTokens,
    now: () => number,
    onRefresh: (tokens: OAuthTokens) => void,
  ) {
    this.#http = http;
    this.#client = client;
    this.#tokens = tokens;
    this.#now = now;
    this.#onRefresh = onRefresh;
  }

  async authorization(): Promise<string> {
    if (this.#tokens.expiresAt - this.#now() < REFRESH_MARGIN_MS) {
      if (this.#refreshing === null) {
        this.#refreshing = refreshTokens(this.#http, this.#client, this.#tokens, this.#now())
          .then((tokens) => {
            this.#tokens = tokens;
            this.#onRefresh(tokens);
            return tokens;
          })
          .finally(() => {
            this.#refreshing = null;
          });
      }
      await this.#refreshing;
    }
    return `Bearer ${this.#tokens.accessToken}`;
  }
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export async function listGoogleCalendars(
  http: HttpFn,
  authorization: string,
): Promise<Array<{ id: string; name: string; color: string; readOnly: boolean; primary: boolean }>> {
  const calendars: Array<{ id: string; name: string; color: string; readOnly: boolean; primary: boolean }> = [];
  let pageToken: string | undefined;
  do {
    let url = CALENDAR_LIST_URL;
    if (pageToken !== undefined) url += `?pageToken=${encodeURIComponent(pageToken)}`;
    let response;
    try {
      response = await http({ method: 'GET', url, headers: { authorization } });
    } catch (cause) {
      throw new OAuthError('network', t('Sin conexión con Google.'), cause);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new OAuthError('server', t('Google rechazó la petición ({status}).', { status: response.status }));
    }
    const data = parseJson(response.body);
    const items = Array.isArray(data['items']) ? data['items'] : [];
    for (const item of items) {
      if (typeof item !== 'object' || item === null) continue;
      const record = item as Record<string, unknown>;
      const accessRole = record['accessRole'];
      calendars.push({
        id: textOf(record['id']),
        name: textOf(record['summary']),
        color: textOf(record['backgroundColor']).toLowerCase(),
        readOnly: accessRole === 'reader' || accessRole === 'freeBusyReader',
        primary: record['primary'] === true,
      });
    }
    const next = data['nextPageToken'];
    pageToken = typeof next === 'string' && next !== '' ? next : undefined;
  } while (pageToken !== undefined);
  return calendars;
}

export function googleCalDavUrl(calendarId: string): string {
  return `${CALDAV_BASE}/${encodeURIComponent(calendarId)}/events/`;
}
