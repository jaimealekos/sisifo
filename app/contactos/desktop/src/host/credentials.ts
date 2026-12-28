// De una cuenta guardada a su `ContactSource` con `authorization()`. Los secretos nunca
// salen de aquí: ni en mensajes ni en el registro.

import { OAuthError, SourceError, TokenKeeper } from '@contactos/core';
import { t } from '../i18n/index.ts';
import type { ContactSource, HttpFn, OAuthClient, OAuthTokens } from '@contactos/core';
import { cardDavSource } from '../../../core/src/carddav/index.ts';
import { googleSource } from '../../../core/src/google/index.ts';
import { graphSource } from '../../../core/src/graph/index.ts';
import type { Secrets } from '@memento/desktop/host/secrets';
import type { StoredAccount } from './accounts-store.ts';

export interface CredentialsConfig {
  googleClientId: string;
  googleClientSecret: string;
  microsoftClientId: string;
}

export interface CredentialsDeps {
  http: HttpFn;
  secrets: Secrets;
  config(): CredentialsConfig;
  now(): number;
  random(bytes: number): Uint8Array;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseTokens(secret: string, label: string): OAuthTokens {
  let parsed: unknown;
  try {
    parsed = JSON.parse(secret);
  } catch {
    throw new SourceError(
      'auth',
      `Los permisos de «${label}» están dañados; vuelve a conectar la cuenta.`,
    );
  }
  if (
    !isRecord(parsed)
    || typeof parsed['accessToken'] !== 'string'
    || parsed['accessToken'] === ''
    || typeof parsed['refreshToken'] !== 'string'
    || parsed['refreshToken'] === ''
    || typeof parsed['expiresAt'] !== 'number'
    || !Number.isFinite(parsed['expiresAt'])
  ) {
    throw new SourceError(
      'auth',
      `Los permisos de «${label}» están incompletos; vuelve a conectar la cuenta.`,
    );
  }
  return {
    accessToken: parsed['accessToken'],
    refreshToken: parsed['refreshToken'],
    expiresAt: parsed['expiresAt'],
    email: typeof parsed['email'] === 'string' ? parsed['email'] : null,
  };
}

function asSourceError(error: unknown): SourceError {
  if (error instanceof SourceError) return error;
  if (error instanceof OAuthError) {
    const kind = error.kind === 'network'
      ? 'network'
      : error.kind === 'server'
        ? 'server'
        : 'auth';
    return new SourceError(kind, error.message);
  }
  const message = error instanceof Error && error.message.trim() !== ''
    ? error.message
    : t('No se pudo obtener la autorización; comprueba la conexión e inténtalo de nuevo.');
  return new SourceError('network', message);
}

function basicAuth(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

function hexOf(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** Fuente CardDAV para comprobar una contraseña antes de guardarla. */
export function cardDavSourceFor(
  http: HttpFn,
  server: string,
  username: string,
  password: string,
  random: (bytes: number) => Uint8Array,
): ContactSource {
  return cardDavSource(
    http,
    server,
    async () => basicAuth(username, password),
    () => hexOf(random(16)),
  );
}

export class Credentials {
  readonly #deps: CredentialsDeps;
  readonly #keepers = new Map<string, TokenKeeper>();

  constructor(deps: CredentialsDeps) {
    this.#deps = deps;
  }

  /** Olvida el estado en memoria de una cuenta (tras reconectar, quitar o cambiar ajustes). */
  forget(accountId: string): void {
    this.#keepers.delete(accountId);
  }

  forgetAll(): void {
    this.#keepers.clear();
  }

  source(account: StoredAccount): ContactSource {
    const authorization = (): Promise<string> => this.#authorization(account);
    if (account.provider === 'google') {
      return googleSource(this.#deps.http, authorization);
    }
    if (account.provider === 'microsoft') {
      return graphSource(this.#deps.http, authorization);
    }
    return cardDavSource(
      this.#deps.http,
      account.server,
      authorization,
      () => hexOf(this.#deps.random(16)),
    );
  }

  async #authorization(account: StoredAccount): Promise<string> {
    if (account.provider === 'google' || account.provider === 'microsoft') {
      try {
        return await this.#keeperFor(account).authorization();
      } catch (error) {
        throw asSourceError(error);
      }
    }
    const password = this.#deps.secrets.get(account.id);
    if (password === null) {
      throw new SourceError(
        'auth',
        `Falta la contraseña de «${account.label}»; vuelve a conectar la cuenta.`,
      );
    }
    return basicAuth(account.username, password);
  }

  #keeperFor(account: StoredAccount): TokenKeeper {
    const existing = this.#keepers.get(account.id);
    if (existing !== undefined) return existing;
    const secret = this.#deps.secrets.get(account.id);
    if (secret === null) {
      throw new SourceError(
        'auth',
        `Falta el acceso de «${account.label}»; vuelve a conectar la cuenta.`,
      );
    }
    const tokens = parseTokens(secret, account.label);
    const config = this.#deps.config();
    const client: OAuthClient = account.provider === 'google'
      ? {
        provider: 'google',
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret === '' ? null : config.googleClientSecret,
      }
      : {
        provider: 'microsoft',
        clientId: config.microsoftClientId,
        clientSecret: null,
      };
    const keeper = new TokenKeeper(
      this.#deps.http,
      client,
      tokens,
      this.#deps.now,
      async (next) => {
        await this.#deps.secrets.set(account.id, JSON.stringify(next));
      },
    );
    this.#keepers.set(account.id, keeper);
    return keeper;
  }
}
