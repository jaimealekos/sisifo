// Utilidades compartidas por las pruebas de `desktop`: carpeta temporal, `HostEnv` falso,
// cifrado reversible y servidores Graph/CardDAV en memoria.

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { HttpFn, HttpRequest, HttpResponse } from '@contactos/core';
import { Secrets } from '@memento/desktop/host/secrets';
import type { HostCrypto } from '@memento/desktop/host/secrets';
import { AccountsStore } from '../src/host/accounts-store.ts';
import type { StoredAccount, StoredBook } from '../src/host/accounts-store.ts';
import type { HostEnv } from '../src/host/host.ts';

const fixedMode = {
  portable: () => false,
  setPortable: async () => {},
  discardKey: async () => {},
};

/** Cifrado falso reversible; el texto cifrado no contiene el original en claro. */
export const fakeCrypto: HostCrypto = {
  ...fixedMode,
  available: () => true,
  encrypt: (text: string): string => Buffer.from(text, 'utf8').toString('base64'),
  decrypt: (b64: string): string => Buffer.from(b64, 'base64').toString('utf8'),
};

/** Cifrado no disponible: no se guarda en disco. */
export const unavailableCrypto: HostCrypto = {
  ...fixedMode,
  available: () => false,
  encrypt: () => {
    throw new Error('sin cifrado');
  },
  decrypt: () => {
    throw new Error('sin cifrado');
  },
};

export async function tempDataDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'contactos-host-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

export const DEFAULT_NOW = Date.UTC(2026, 0, 15, 9, 0, 0);

export function makeEnv(dataDir: string, options: Partial<HostEnv> = {}): HostEnv {
  let seed = 0;
  const base: HostEnv = {
    dataDir,
    http: async () => ({ status: 200, headers: {}, body: '' }),
    crypto: fakeCrypto,
    openExternal: async () => {},
    pickOpenVcf: async () => null,
    pickSaveVcf: async () => null,
    now: () => DEFAULT_NOW,
    fetchPhoto: async () => {
      throw new Error('sin red');
    },
    random: (bytes: number) => {
      const out = new Uint8Array(bytes);
      for (let i = 0; i < bytes; i += 1) out[i] = (seed + i * 29 + 11) & 0xff;
      seed += 1;
      return out;
    },
  };
  return { ...base, ...options };
}

export async function seedAccount(
  dataDir: string,
  account: StoredAccount,
  secret: string,
  books: StoredBook[] = [],
): Promise<void> {
  const store = new AccountsStore(dataDir);
  const existing = await store.loadAccounts();
  await store.saveAccounts({
    accounts: [...existing.accounts.filter((item) => item.id !== account.id), account],
    books: [...existing.books, ...books],
  });
  const secrets = await Secrets.open(join(dataDir, 'secrets.json'), fakeCrypto);
  await secrets.set(account.id, secret);
}

export async function allFiles(dir: string): Promise<string[]> {
  const result: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return result;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...await allFiles(path));
    else result.push(path);
  }
  return result;
}

function header(request: HttpRequest, name: string): string | null {
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(request.headers)) {
    if (key.toLowerCase() === wanted) return value;
  }
  return null;
}

function json(status: number, body: unknown): HttpResponse {
  return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

/** Microsoft Graph en memoria: carpetas, contactos por id y creación/edición/borrado. */
export class FakeGraph {
  readonly calls: HttpRequest[] = [];
  readonly contacts = new Map<string, Record<string, unknown>>();
  folders: Array<{ id: string; displayName: string }> = [];
  unauthorized = false;
  private nextId = 0;

  handle = async (request: HttpRequest): Promise<HttpResponse> => {
    this.calls.push(request);
    if (this.unauthorized) return { status: 401, headers: {}, body: '' };
    const url = new URL(request.url);
    if (url.hostname !== 'graph.microsoft.com') return { status: 404, headers: {}, body: '' };
    const path = url.pathname;
    if (path === '/v1.0/me/contactFolders' && request.method === 'GET') {
      return json(200, { value: this.folders });
    }
    const listMatch = /^\/v1\.0\/me\/contactFolders\/([^/]+)\/contacts$/.exec(path);
    const isDefaultList = path === '/v1.0/me/contacts';
    if (isDefaultList || listMatch !== null) {
      if (request.method === 'GET') {
        return json(200, { value: [...this.contacts.values()] });
      }
      if (request.method === 'POST') {
        const body = JSON.parse(request.body ?? '{}') as Record<string, unknown>;
        this.nextId += 1;
        const id = `c${this.nextId}`;
        const resource = { ...body, id, changeKey: `ck${this.nextId}` };
        this.contacts.set(id, resource);
        return json(201, resource);
      }
    }
    const itemMatch = /^\/v1\.0\/me\/(?:contacts|contactFolders\/[^/]+\/contacts)\/([^/]+)$/.exec(path);
    if (itemMatch !== null) {
      const id = decodeURIComponent(itemMatch[1]!);
      if (request.method === 'GET') {
        const resource = this.contacts.get(id);
        return resource === undefined ? { status: 404, headers: {}, body: '' } : json(200, resource);
      }
      if (request.method === 'PATCH') {
        const current = this.contacts.get(id);
        if (current === undefined) return { status: 404, headers: {}, body: '' };
        const body = JSON.parse(request.body ?? '{}') as Record<string, unknown>;
        this.nextId += 1;
        const updated = { ...current, ...body, changeKey: `ck${this.nextId}` };
        this.contacts.set(id, updated);
        return json(200, updated);
      }
      if (request.method === 'DELETE') {
        this.contacts.delete(id);
        return { status: 204, headers: {}, body: '' };
      }
    }
    return { status: 404, headers: {}, body: '' };
  };
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function multistatus(items: string[]): string {
  return '<?xml version="1.0" encoding="utf-8"?>'
    + '<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">'
    + items.join('')
    + '</d:multistatus>';
}

/** Servidor CardDAV mínimo para descubrir una libreta y listar tarjetas vacías. */
export class FakeCardDav {
  readonly calls: HttpRequest[] = [];
  bookUrl: string;
  bookName: string;
  username: string;
  password: string;
  readOnly: boolean;

  constructor(
    bookUrl = 'https://dav.example/books/',
    username = 'ana',
    password = 'secreta',
    bookName = 'Contactos',
    readOnly = false,
  ) {
    this.bookUrl = bookUrl;
    this.username = username;
    this.password = password;
    this.bookName = bookName;
    this.readOnly = readOnly;
  }

  handle = async (request: HttpRequest): Promise<HttpResponse> => {
    this.calls.push(request);
    const expected = `Basic ${Buffer.from(`${this.username}:${this.password}`).toString('base64')}`;
    if (header(request, 'authorization') !== expected) {
      return { status: 401, headers: {}, body: '' };
    }
    const body = request.body ?? '';
    if (request.method === 'PROPFIND') {
      const privilege = this.readOnly ? '<d:read/>' : '<d:write/>';
      if (body.includes('getetag')) {
        const response = `<d:response><d:href>${escapeXml(this.bookUrl)}</d:href><d:propstat><d:prop>`
          + '<d:resourcetype><d:collection/></d:resourcetype></d:prop>'
          + '<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
        return { status: 207, headers: { 'content-type': 'application/xml' }, body: multistatus([response]) };
      }
      const response = `<d:response><d:href>${escapeXml(this.bookUrl)}</d:href><d:propstat><d:prop>`
        + '<d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>'
        + `<d:displayname>${escapeXml(this.bookName)}</d:displayname>`
        + `<d:current-user-privilege-set><d:privilege>${privilege}</d:privilege></d:current-user-privilege-set>`
        + '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
      return { status: 207, headers: { 'content-type': 'application/xml' }, body: multistatus([response]) };
    }
    return { status: 501, headers: {}, body: '' };
  };
}
