// Flujo OAuth 2 (código de autorización con PKCE) para Google y Microsoft, sin Electron.

import type { HttpFn } from './source.ts';
import { GOOGLE_CONTACTS_SCOPES } from './google/source.ts';
import { GRAPH_CONTACTS_SCOPES } from './graph/source.ts';
import { t } from './i18n/index.ts';

export type OAuthProvider = 'google' | 'microsoft';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MICROSOFT_AUTHORITY = 'https://login.microsoftonline.com/common/oauth2/v2.0/';

const REFRESH_MARGIN_MS = 60_000;
const VERIFIER_BYTES = 48; // 48 bytes → 64 caracteres en base64url

export interface OAuthClient {
  provider: OAuthProvider;
  clientId: string;
  /** Solo Google; Microsoft no usa secreto de cliente. */
  clientSecret: string | null;
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // ms
  email: string | null;
}

export type OAuthErrorKind = 'config' | 'denied' | 'state' | 'invalidGrant' | 'network' | 'server';

export class OAuthError extends Error {
  readonly kind: OAuthErrorKind;

  constructor(kind: OAuthErrorKind, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'OAuthError';
    this.kind = kind;
  }
}

function providerName(provider: OAuthProvider): string {
  return provider === 'google' ? 'Google' : 'Microsoft';
}

function scopesFor(provider: OAuthProvider): readonly string[] {
  return provider === 'google' ? GOOGLE_CONTACTS_SCOPES : GRAPH_CONTACTS_SCOPES;
}

function assertClient(client: OAuthClient): void {
  if (client.clientId.trim() === '') {
    const name = providerName(client.provider);
    throw new OAuthError('config', t('Configura el ID de cliente de {name} en Ajustes.', { name }));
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

export function buildAuthUrl(
  client: OAuthClient,
  redirectUri: string,
  challenge: string,
  state: string,
): string {
  assertClient(client);
  const common: Record<string, string> = {
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopesFor(client.provider).join(' '),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  };
  if (client.provider === 'google') {
    common['access_type'] = 'offline';
    common['prompt'] = 'consent';
    const params = new URLSearchParams(common);
    return `${GOOGLE_AUTH_URL}?${params.toString()}`;
  }
  common['response_mode'] = 'query';
  const params = new URLSearchParams(common);
  return `${MICROSOFT_AUTHORITY}authorize?${params.toString()}`;
}

export function parseRedirect(url: string, expectedState: string, provider: OAuthProvider = 'google'): string {
  const params = new URL(url).searchParams;
  const name = providerName(provider);
  const error = params.get('error');
  if (error === 'access_denied') {
    throw new OAuthError('denied', t('Has cancelado el acceso a {name}.', { name }));
  }
  if (error !== null && error !== '') {
    throw new OAuthError('server', t('{name} devolvió un error de autorización: {error}.', { name, error }));
  }
  if (params.get('state') !== expectedState) {
    throw new OAuthError('state', t('La respuesta de {name} no corresponde a esta petición; vuelve a intentarlo.', { name }));
  }
  const code = params.get('code');
  if (code === null || code === '') {
    throw new OAuthError('server', t('La respuesta de {name} no incluye el código de autorización.', { name }));
  }
  return code;
}

function parseJson(body: string, provider: OAuthProvider): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new OAuthError('server', t('{provider} devolvió una respuesta ilegible; inténtalo de nuevo.', { provider: providerName(provider) }));
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function errorHint(code: string): string {
  switch (code) {
    case 'invalid_client':
      return t('Revisa el ID y el secreto de cliente en Ajustes.');
    case 'redirect_uri_mismatch':
      return t('El redirect configurado no coincide con el registrado en el servicio.');
    case 'invalid_scope':
      return t('Revisa los permisos solicitados en Ajustes.');
    default:
      return t('Revisa la configuración de la cuenta en Ajustes.');
  }
}

function describeHttpError(data: Record<string, unknown>, status: number, provider: OAuthProvider): string {
  const code = textOf(data['error']);
  const detail = textOf(data['error_description']);
  const description = [code, detail].filter((part) => part !== '').join(': ');
  const hint = errorHint(code);
  const name = providerName(provider);
  return description === ''
    ? t('{name} rechazó la petición ({status}). {hint}', { name, status, hint })
    : t('{name} rechazó la petición ({status}): {description}. {hint}', { name, status, description, hint });
}

function tokenUrl(provider: OAuthProvider): string {
  return provider === 'google' ? GOOGLE_TOKEN_URL : `${MICROSOFT_AUTHORITY}token`;
}

async function requestToken(
  http: HttpFn,
  provider: OAuthProvider,
  params: Record<string, string>,
): Promise<Record<string, unknown>> {
  const body = new URLSearchParams(params).toString();
  let response;
  try {
    response = await http({
      method: 'POST',
      url: tokenUrl(provider),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (cause) {
    throw new OAuthError('network', t('Sin conexión con {provider}.', { provider: providerName(provider) }), cause);
  }
  const data = parseJson(response.body, provider);
  if (response.status >= 400 && response.status < 500 && data['error'] === 'invalid_grant') {
    throw new OAuthError(
      'invalidGrant',
      t('{provider} ha revocado el acceso de Contactos; vuelve a conectar la cuenta.', { provider: providerName(provider) }),
    );
  }
  if (response.status >= 500) {
    throw new OAuthError(
      'server',
      t('{provider} no está disponible ({status}); inténtalo de nuevo.', { provider: providerName(provider), status: response.status }),
    );
  }
  if (response.status < 200 || response.status >= 300) {
    throw new OAuthError('server', describeHttpError(data, response.status, provider));
  }
  return data;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function optionalString(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

function accessTokenFrom(data: Record<string, unknown>, provider: OAuthProvider): string {
  const token = data['access_token'];
  if (typeof token !== 'string' || token === '') {
    throw new OAuthError('server', t('{provider} no devolvió el token de acceso.', { provider: providerName(provider) }));
  }
  return token;
}

function expiresAtFrom(data: Record<string, unknown>, now: number, provider: OAuthProvider): number {
  const seconds = Number(data['expires_in']);
  if (!Number.isFinite(seconds)) {
    throw new OAuthError('server', t('{provider} no devolvió la caducidad del token.', { provider: providerName(provider) }));
  }
  return now + seconds * 1000;
}

// Sin verificar la firma: el id_token viene directo del servicio por HTTPS.
function emailFromIdToken(data: Record<string, unknown>): string | null {
  const idToken = data['id_token'];
  if (typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as Record<string, unknown>;
    const email = payload['email'];
    if (typeof email === 'string' && email !== '') return email;
    const preferred = payload['preferred_username'];
    if (typeof preferred === 'string' && preferred !== '') return preferred;
    const upn = payload['upn'];
    return typeof upn === 'string' && upn !== '' ? upn : null;
  } catch {
    return null;
  }
}

function tokenParams(client: OAuthClient): Record<string, string> {
  const params: Record<string, string> = { client_id: client.clientId };
  if (client.provider === 'google' && client.clientSecret !== null && client.clientSecret !== '') {
    params['client_secret'] = client.clientSecret;
  }
  return params;
}

export async function exchangeCode(
  http: HttpFn,
  client: OAuthClient,
  code: string,
  verifier: string,
  redirectUri: string,
  now: number,
): Promise<OAuthTokens> {
  assertClient(client);
  const params: Record<string, string> = {
    ...tokenParams(client),
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
  };
  const data = await requestToken(http, client.provider, params);
  const refreshToken = optionalString(data, 'refresh_token');
  if (refreshToken === null) {
    throw new OAuthError(
      'server',
      t('{provider} no devolvió el permiso de acceso sin conexión; vuelve a conectar la cuenta.', { provider: providerName(client.provider) }),
    );
  }
  return {
    accessToken: accessTokenFrom(data, client.provider),
    refreshToken,
    expiresAt: expiresAtFrom(data, now, client.provider),
    email: emailFromIdToken(data),
  };
}

export async function refreshTokens(
  http: HttpFn,
  client: OAuthClient,
  tokens: OAuthTokens,
  now: number,
): Promise<OAuthTokens> {
  assertClient(client);
  const params: Record<string, string> = {
    ...tokenParams(client),
    grant_type: 'refresh_token',
    refresh_token: tokens.refreshToken,
  };
  const data = await requestToken(http, client.provider, params);
  return {
    accessToken: accessTokenFrom(data, client.provider),
    refreshToken: optionalString(data, 'refresh_token') ?? tokens.refreshToken,
    expiresAt: expiresAtFrom(data, now, client.provider),
    email: emailFromIdToken(data) ?? tokens.email,
  };
}

export class TokenKeeper {
  readonly #http: HttpFn;
  readonly #client: OAuthClient;
  readonly #now: () => number;
  readonly #onRefresh: (tokens: OAuthTokens) => void | Promise<void>;
  #tokens: OAuthTokens;
  #refreshing: Promise<OAuthTokens> | null = null;

  constructor(
    http: HttpFn,
    client: OAuthClient,
    tokens: OAuthTokens,
    now: () => number,
    onRefresh: (tokens: OAuthTokens) => void | Promise<void>,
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
        const run = refreshTokens(this.#http, this.#client, this.#tokens, this.#now())
          .then(async (tokens) => {
            // Se guarda antes de usarse: si no se puede guardar, no se entrega el token nuevo.
            await this.#onRefresh(tokens);
            this.#tokens = tokens;
            return tokens;
          })
          .finally(() => {
            if (this.#refreshing === run) this.#refreshing = null;
          });
        this.#refreshing = run;
      }
      await this.#refreshing;
    }
    return `Bearer ${this.#tokens.accessToken}`;
  }
}
