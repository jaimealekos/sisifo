import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DavError, type CollectionInfo } from '../src/dav/index.ts';
import type { CalendarConfig, StoredResource } from '../src/model.ts';
import type { Provider } from '../src/providers.ts';
import { CacheStore, Outbox, type OutboxOp } from '../src/store/index.ts';
import { SyncEngine, type SyncDeps } from '../src/sync.ts';

interface ServerEvent { ics: string; etag: string }

class FakeServer {
  readonly resources = new Map<string, ServerEvent>();
  ctag: string | null = 'c0';
  private etagSeq = 0;
  private ctagSeq = 0;
  private putSeq = 0;

  set(href: string, ics: string, etag?: string): void {
    this.etagSeq += 1;
    this.resources.set(href, { ics, etag: etag ?? `e${this.etagSeq}` });
  }

  bumpCtag(): void {
    this.ctagSeq += 1;
    this.ctag = `c${this.ctagSeq}`;
  }

  nextPutEtag(): string {
    this.putSeq += 1;
    return `p${this.putSeq}`;
  }
}

class FakeProvider implements Provider {
  readonly writable = true;
  readonly server: FakeServer;
  infoCalls = 0;
  listCalls = 0;
  fetchCalls: string[][] = [];
  putCalls: Array<{ href: string; ics: string; etag: string | null; force: boolean }> = [];
  removeCalls: Array<{ href: string; etag: string | null }> = [];
  infoError: Error | null = null;
  listError: DavError | null = null;
  fetchError: DavError | null = null;
  putError: ((href: string) => DavError | null) | null = null;
  removeError: ((href: string) => DavError | null) | null = null;
  omitFromFetch = new Set<string>();
  onPut: ((href: string) => void | Promise<void>) | null = null;
  /** Cuando es true, `put` responde sin ETag (servidor que no los expone). */
  noEtag = false;
  /** Hrefs que `listEtags` omite aunque existan (servidor que indexa con retraso). */
  hideFromList = new Set<string>();

  constructor(server: FakeServer) {
    this.server = server;
  }

  async info(): Promise<CollectionInfo> {
    this.infoCalls += 1;
    if (this.infoError !== null) throw this.infoError;
    return { displayName: 'Agenda', color: '#123456', ctag: this.server.ctag, readOnly: !this.writable, isCalendar: true };
  }

  async listEtags(): Promise<Map<string, string>> {
    this.listCalls += 1;
    if (this.listError !== null) throw this.listError;
    const etags = new Map<string, string>();
    for (const [href, event] of this.server.resources) {
      if (!this.hideFromList.has(href)) etags.set(href, event.etag);
    }
    return etags;
  }

  async fetch(hrefs: string[]): Promise<StoredResource[]> {
    this.fetchCalls.push([...hrefs]);
    if (this.fetchError !== null) throw this.fetchError;
    return hrefs.flatMap((href) => {
      if (this.omitFromFetch.has(href)) return [];
      const event = this.server.resources.get(href);
      return event === undefined ? [] : [{ href, etag: event.etag, ics: event.ics }];
    });
  }

  async put(href: string, ics: string, etag: string | null, opts?: { force?: boolean }): Promise<string | null> {
    const force = opts?.force === true;
    this.putCalls.push({ href, ics, etag, force });
    const injected = this.putError?.(href) ?? null;
    if (injected !== null) throw injected;
    if (!force) {
      const current = this.server.resources.get(href);
      if (etag === null) {
        if (current !== undefined) throw new DavError('conflict', href, 412, 'ya existe');
      } else if (current === undefined || current.etag !== etag) {
        throw new DavError('conflict', href, 412, 'cambió en el servidor');
      }
    }
    const newEtag = this.server.nextPutEtag();
    this.server.resources.set(href, { ics, etag: newEtag });
    this.server.bumpCtag();
    if (this.onPut !== null) await this.onPut(href);
    return this.noEtag ? null : newEtag;
  }

  async remove(href: string, etag: string | null): Promise<void> {
    this.removeCalls.push({ href, etag });
    const injected = this.removeError?.(href) ?? null;
    if (injected !== null) throw injected;
    const current = this.server.resources.get(href);
    if (etag !== null && current !== undefined && current.etag !== etag) {
      throw new DavError('conflict', href, 412, 'cambió en el servidor');
    }
    this.server.resources.delete(href);
    this.server.bumpCtag();
  }

  async setProperties(): Promise<boolean> {
    return true;
  }
}

function calendar(id: string, over: Partial<CalendarConfig> = {}): CalendarConfig {
  return {
    id,
    accountId: 'a1',
    kind: 'caldav',
    url: `https://cal.example/${id}/`,
    name: id,
    color: '#123456',
    group: 'mine',
    readOnly: false,
    hidden: false,
    order: 0,
    highlighted: false,
    localOverrides: [],
    ...over,
  };
}

let opSeq = 0;
function putOp(over: Partial<Extract<OutboxOp, { kind: 'put' }>> = {}): OutboxOp {
  opSeq += 1;
  return {
    id: `op-${opSeq}`,
    kind: 'put',
    calendarId: 'c1',
    href: 'h1',
    ics: 'ICS',
    baseEtag: null,
    title: 'Evento',
    createdAt: 1,
    attempts: 0,
    lastError: null,
    force: false,
    ...over,
  };
}

function delOp(over: Partial<Extract<OutboxOp, { kind: 'delete' }>> = {}): OutboxOp {
  opSeq += 1;
  return {
    id: `op-${opSeq}`,
    kind: 'delete',
    calendarId: 'c1',
    href: 'h1',
    baseEtag: null,
    title: 'Evento',
    createdAt: 1,
    attempts: 0,
    lastError: null,
    force: false,
    ...over,
  };
}

interface Harness {
  engine: SyncEngine;
  deps: SyncDeps;
  cache: CacheStore;
  outbox: Outbox;
  server: FakeServer;
  provider: FakeProvider;
  dir: string;
}

async function harness(): Promise<Harness> {
  const dir = await mkdtemp(join(tmpdir(), 'memento-sync-'));
  const cache = await CacheStore.open(join(dir, 'cache'));
  const outbox = await Outbox.open(join(dir, 'outbox.json'));
  const server = new FakeServer();
  const provider = new FakeProvider(server);
  let id = 0;
  const deps: SyncDeps = {
    cache,
    outbox,
    providerFor: () => provider,
    now: () => 1000,
    newId: () => `conf-${(id += 1)}`,
  };
  return { engine: new SyncEngine(deps), deps, cache, outbox, server, provider, dir };
}

/**
 * Deja dos ops de la misma clave en la outbox (como tras una reapertura): la
 * primera se marca en vuelo para que la segunda no se fusione con ella.
 */
async function enqueueWithFollowing(h: Harness, first: OutboxOp, second: OutboxOp): Promise<void> {
  await h.outbox.enqueue(first);
  h.outbox.beginSend(first.id);
  await h.outbox.enqueue(second);
}

describe('SyncEngine.syncCalendar', () => {
  it('1. caché vacía y servidor con 3 recursos → los baja todos y guarda el ctag', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      h.server.set('h2', 'ICS2', 'e2');
      h.server.set('h3', 'ICS3', 'e3');

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.changed, true);
      assert.deepEqual(result.errors, []);
      assert.equal(result.info?.displayName, 'Agenda');
      assert.equal(result.info?.readOnly, false);
      assert.equal(h.provider.fetchCalls.length, 1);
      assert.deepEqual([...h.provider.fetchCalls[0]!].sort(), ['h1', 'h2', 'h3']);
      const cached = h.cache.get('c1');
      assert.equal(cached.ctag, h.server.ctag);
      assert.equal(cached.syncedAt, 1000);
      assert.deepEqual(Object.keys(cached.resources).sort(), ['h1', 'h2', 'h3']);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('2. segunda ronda con el mismo ctag → no lista ni descarga; changed: false', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      const listCalls = h.provider.listCalls;
      const fetchCalls = h.provider.fetchCalls.length;

      const second = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(second.changed, false);
      assert.equal(h.provider.listCalls, listCalls);
      assert.equal(h.provider.fetchCalls.length, fetchCalls);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('3. un recurso cambia y otro se borra → pide solo el cambiado y quita el borrado', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      h.server.set('h2', 'ICS2', 'e2');
      await h.engine.syncCalendar(calendar('c1'));

      h.server.set('h1', 'ICS1-nuevo', 'e1b');
      h.server.resources.delete('h2');
      h.server.bumpCtag();
      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.changed, true);
      assert.deepEqual(h.provider.fetchCalls.at(-1), ['h1']);
      const cached = h.cache.get('c1');
      assert.deepEqual(Object.keys(cached.resources), ['h1']);
      assert.equal(cached.resources['h1']?.ics, 'ICS1-nuevo');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('4. put con etag correcto → sube, vacía la outbox y cachea el etag nuevo', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'ICS-nuevo', baseEtag: 'e1' }));

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors.length, 0);
      assert.equal(h.outbox.size(), 0);
      assert.equal(h.provider.putCalls[0]?.force, false);
      const cached = h.cache.get('c1');
      assert.equal(cached.resources['h1']?.ics, 'ICS-nuevo');
      assert.equal(cached.resources['h1']?.etag, h.server.resources.get('h1')?.etag);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('5. put con etag viejo (412) → conflicto, outbox vacía y caché con la versión del servidor', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      h.server.set('h1', 'ICS-servidor', 'e2');
      h.server.bumpCtag();
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'ICS-local', baseEtag: 'e1', title: 'Mío' }));

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(h.outbox.size(), 0);
      assert.equal(result.conflicts.length, 1);
      assert.equal(result.conflicts[0]?.calendarId, 'c1');
      assert.equal(result.conflicts[0]?.href, 'h1');
      assert.equal(result.conflicts[0]?.title, 'Mío');
      assert.equal(result.conflicts[0]?.localIcs, 'ICS-local');
      assert.equal(result.conflicts[0]?.at, 1000);
      assert.equal(h.cache.get('c1').resources['h1']?.ics, 'ICS-servidor');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('6. put force se sube sin comparar etag aunque no coincida', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'ICS-force', baseEtag: 'etag-viejo', force: true }));

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.conflicts.length, 0);
      assert.equal(h.provider.putCalls[0]?.force, true);
      assert.equal(h.provider.putCalls[0]?.etag, 'etag-viejo');
      assert.equal(h.server.resources.get('h1')?.ics, 'ICS-force');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('7. red caída al subir → op con attempts 1, error network y la caché no cambia', async () => {
    const h = await harness();
    try {
      await h.cache.putResource('c1', { href: 'h1', etag: 'e1', ics: 'ICS-viejo' });
      h.server.set('h1', 'ICS-servidor', 'e1');
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'ICS-local', baseEtag: 'e1' }));
      h.provider.putError = () => new DavError('network', 'https://cal.example/', null, 'sin red');

      const versionBefore = h.cache.version();
      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors[0]?.kind, 'network');
      assert.equal(h.provider.infoCalls, 0);
      assert.equal(h.cache.version(), versionBefore);
      const [op] = h.outbox.list('c1');
      assert.equal(op?.attempts, 1);
      assert.equal(op?.lastError, 'sin red');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('7b. syncAll con todo caído → offline: true y un error por calendario', async () => {
    const h = await harness();
    try {
      h.provider.infoError = new DavError('network', 'https://cal.example/', null, 'sin red');

      const report = await h.engine.syncAll([calendar('c1'), calendar('c2')]);

      assert.equal(report.offline, true);
      assert.equal(report.results.length, 2);
      assert.ok(report.results.every((result) => result.errors[0]?.kind === 'network'));
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('8. op pendiente por 500 y servidor con otra versión → la bajada no la sobrescribe', async () => {
    const h = await harness();
    try {
      await h.cache.putResource('c1', { href: 'h1', etag: 'e1', ics: 'ICS-local' });
      h.server.set('h1', 'ICS-servidor', 'e2');
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'ICS-local', baseEtag: 'e1' }));
      h.provider.putError = () => new DavError('server', 'https://cal.example/', 500, 'error 500');

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors[0]?.kind, 'server');
      assert.equal(h.outbox.list('c1')[0]?.attempts, 1);
      assert.equal(h.cache.get('c1').resources['h1']?.ics, 'ICS-local');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('9. 403 al subir → op descartada, error forbidden y recurso restaurado del servidor', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS-servidor', 'e1');
      // Sincronización previa para que el ctag de la caché ya coincida: así solo
      // la bajada forzada tras el 403 puede restaurar la versión del servidor.
      await h.engine.syncCalendar(calendar('c1'));
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'ICS-local', baseEtag: 'e1', title: 'Mi evento' }));
      h.provider.putError = () => new DavError('forbidden', 'https://cal.example/', 403, 'sin permiso');

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(h.outbox.size(), 0);
      assert.equal(result.errors[0]?.kind, 'forbidden');
      assert.match(result.errors[0]?.message ?? '', /No tienes permiso para cambiar «Mi evento»/);
      assert.equal(h.cache.get('c1').resources['h1']?.ics, 'ICS-servidor');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('12. delete en cola → borra en el servidor y deja caché y outbox coherentes', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      await h.outbox.enqueue(delOp({ href: 'h1', baseEtag: 'e1' }));

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors.length, 0);
      assert.equal(h.outbox.size(), 0);
      assert.equal(h.server.resources.has('h1'), false);
      assert.equal(h.cache.get('c1').resources['h1'], undefined);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('13. delete con etag viejo (412) → conflicto con localIcs null', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      h.server.set('h1', 'ICS-servidor', 'e2');
      h.server.bumpCtag();
      await h.outbox.enqueue(delOp({ href: 'h1', baseEtag: 'e1', title: 'Mío' }));

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(h.outbox.size(), 0);
      assert.equal(result.conflicts.length, 1);
      assert.equal(result.conflicts[0]?.localIcs, null);
      assert.equal(result.conflicts[0]?.title, 'Mío');
      assert.equal(h.cache.get('c1').resources['h1']?.ics, 'ICS-servidor');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('14. delete con force llama a remove con etag null y borra aunque no coincida', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      h.server.set('h1', 'ICS-servidor', 'e2');
      h.server.bumpCtag();
      await h.outbox.enqueue(delOp({ href: 'h1', baseEtag: 'e1', force: true }));

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors.length, 0);
      assert.equal(h.provider.removeCalls.at(-1)?.etag, null);
      assert.equal(h.server.resources.has('h1'), false);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('15. auth durante la subida → error auth, no baja y deja la op en cola', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'X', baseEtag: 'e1' }));
      h.provider.putError = () => new DavError('auth', 'https://cal.example/', 401, 'falta el secreto');

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors[0]?.kind, 'auth');
      assert.equal(h.provider.infoCalls, 0);
      assert.equal(h.outbox.size(), 1);
      assert.equal(h.outbox.list()[0]?.attempts, 0);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('16. hasPending evita que la bajada borre una creación pendiente que el servidor aún no lista', async () => {
    const h = await harness();
    try {
      await h.cache.putResource('c1', { href: 'h1', etag: '', ics: 'ICS-local' });
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'ICS-local', baseEtag: null }));
      h.provider.putError = () => new DavError('server', 'https://cal.example/', 500, 'error 500');

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors[0]?.kind, 'server');
      assert.equal(h.outbox.list('c1')[0]?.attempts, 1);
      assert.equal(h.cache.get('c1').resources['h1']?.ics, 'ICS-local');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('17. PUT aplicado con respuesta perdida → reintento 412 → conflicto sin pérdida', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS-servidor', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'ICS-local', baseEtag: 'e1', title: 'Mío' }));
      // El proveedor aplica el cambio pero la respuesta se pierde: falla la red.
      h.provider.onPut = () => {
        throw new DavError('network', 'https://cal.example/', null, 'respuesta perdida');
      };

      const first = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(first.errors[0]?.kind, 'network');
      assert.equal(h.outbox.list('c1')[0]?.attempts, 1);

      h.provider.onPut = null;
      const second = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(second.conflicts.length, 1);
      assert.equal(second.conflicts[0]?.localIcs, 'ICS-local');
      assert.equal(h.outbox.size(), 0);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('18. edición encolada durante un PUT en vuelo se sube después con el etag nuevo', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'A', baseEtag: 'e1' }));
      h.provider.onPut = async () => {
        h.provider.onPut = null;
        // La edición del usuario actualiza la caché antes de encolarse (como hace Editor).
        await h.cache.putResource('c1', { href: 'h1', etag: 'e1', ics: 'B' });
        await h.outbox.enqueue(putOp({ href: 'h1', ics: 'B', baseEtag: 'e1' }));
      };

      await h.engine.syncCalendar(calendar('c1'));

      const ops = h.outbox.list('c1');
      assert.equal(ops.length, 1);
      assert.equal(ops[0]?.kind, 'put');
      assert.equal(ops[0]?.baseEtag, h.server.resources.get('h1')?.etag);
      if (ops[0]?.kind === 'put') assert.equal(ops[0].ics, 'B');
      // La caché conserva la edición local B: no vuelve a verse como A.
      assert.equal(h.cache.get('c1').resources['h1']?.ics, 'B');
      assert.equal(h.cache.get('c1').resources['h1']?.etag, h.server.resources.get('h1')?.etag);

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors.length, 0);
      assert.equal(h.outbox.size(), 0);
      assert.equal(h.server.resources.get('h1')?.ics, 'B');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('19. creación + borrado local durante el PUT acaba borrando en el servidor', async () => {
    const h = await harness();
    try {
      await h.cache.putResource('c1', { href: 'h1', etag: '', ics: 'NUEVO' });
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'NUEVO', baseEtag: null }));
      h.provider.onPut = async () => {
        h.provider.onPut = null;
        // El borrado del usuario vacía la caché antes de encolarse (como hace Editor).
        await h.cache.removeResource('c1', 'h1');
        await h.outbox.enqueue(delOp({ href: 'h1', baseEtag: null, title: 'Borrón' }));
      };

      await h.engine.syncCalendar(calendar('c1'));

      const ops = h.outbox.list('c1');
      assert.equal(ops.length, 1);
      assert.equal(ops[0]?.kind, 'delete');
      assert.equal(ops[0]?.baseEtag, h.server.resources.get('h1')?.etag);
      assert.equal(h.server.resources.has('h1'), true);
      // El borrado local no reaparece en la caché tras el PUT.
      assert.equal(h.cache.get('c1').resources['h1'], undefined);

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors.length, 0);
      assert.equal(h.outbox.size(), 0);
      assert.equal(h.server.resources.has('h1'), false);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('20. con ctag nulo, una ronda sin cambios no marca changed', async () => {
    const h = await harness();
    try {
      h.server.ctag = null;
      h.server.set('h1', 'ICS1', 'e1');

      const first = await h.engine.syncCalendar(calendar('c1'));
      const second = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(first.changed, true);
      assert.equal(second.changed, false);
      assert.equal(h.provider.fetchCalls.length, 1);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('21. tras un 403 la ronda marca changed aunque la bajada no aporte nada', async () => {
    const h = await harness();
    try {
      await h.engine.syncCalendar(calendar('c1')); // servidor vacío, ctag ya cacheado
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'X', baseEtag: null }));
      h.provider.putError = () => new DavError('forbidden', 'https://cal.example/', 403, 'sin permiso');

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors[0]?.kind, 'forbidden');
      assert.equal(result.changed, true);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('22. una op fusionada durante un 500 no se vuelve a procesar (no lanza)', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      await enqueueWithFollowing(
        h,
        putOp({ href: 'h1', ics: 'A', baseEtag: 'e1' }),
        delOp({ href: 'h1', baseEtag: 'e1', title: 'Borrón' }),
      );
      h.provider.putError = () => new DavError('server', 'https://cal.example/', 500, 'error 500');

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors[0]?.kind, 'server');
      const ops = h.outbox.list('c1');
      assert.equal(ops.length, 1);
      assert.equal(ops[0]?.kind, 'delete');
      assert.equal(ops[0]?.baseEtag, 'e1');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('23. un 412 no deja sin condición la op siguiente (conserva su baseEtag)', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      await enqueueWithFollowing(
        h,
        putOp({ href: 'h1', ics: 'A', baseEtag: 'e1' }),
        delOp({ href: 'h1', baseEtag: 'e2', title: 'Borrón' }),
      );
      h.server.set('h1', 'ICS-servidor', 'e2'); // el servidor cambió: el put dará 412
      h.server.bumpCtag();

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.conflicts.length, 1);
      assert.equal(h.provider.removeCalls.at(-1)?.etag, 'e2');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('24. un 403 no deja sin condición la op siguiente (conserva su baseEtag)', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      await enqueueWithFollowing(
        h,
        putOp({ href: 'h1', ics: 'A', baseEtag: 'e1' }),
        delOp({ href: 'h1', baseEtag: 'e1', title: 'Borrón' }),
      );
      h.provider.putError = () => new DavError('forbidden', 'https://cal.example/', 403, 'sin permiso');

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.errors[0]?.kind, 'forbidden');
      assert.equal(h.provider.removeCalls.at(-1)?.etag, 'e1');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('25. un PUT sin ETag propaga baseEtag vacío (sin condición) a la op siguiente', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      await h.engine.syncCalendar(calendar('c1'));
      await h.outbox.enqueue(putOp({ href: 'h1', ics: 'A', baseEtag: 'e1' }));
      h.provider.noEtag = true;
      h.provider.onPut = async () => {
        h.provider.onPut = null;
        await h.outbox.enqueue(putOp({ href: 'h1', ics: 'B', baseEtag: 'e1' }));
      };

      await h.engine.syncCalendar(calendar('c1'));

      const ops = h.outbox.list('c1');
      assert.equal(ops.length, 1);
      assert.equal(ops[0]?.kind, 'put');
      assert.equal(ops[0]?.baseEtag, '');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('5b. recurso listado por el servidor pero ausente en el fetch → se borra de la caché', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      h.server.set('h2', 'ICS2', 'e2');
      await h.engine.syncCalendar(calendar('c1'));

      h.server.set('h1', 'ICS1-nuevo', 'e1b');
      h.server.bumpCtag();
      h.provider.omitFromFetch.add('h1');

      await h.engine.syncCalendar(calendar('c1'));

      assert.equal(h.cache.get('c1').resources['h1'], undefined);
      assert.ok(h.cache.get('c1').resources['h2'] !== undefined);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('un fallo al leer info() se reporta con su kind y deja info a null', async () => {
    const h = await harness();
    try {
      h.provider.infoError = new DavError('server', 'https://cal.example/', 503, 'caído');

      const result = await h.engine.syncCalendar(calendar('c1'));

      assert.equal(result.info, null);
      assert.equal(result.errors[0]?.kind, 'server');
      assert.equal(result.changed, false);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('una excepción no DavError se clasifica como protocol con su mensaje', async () => {
    const h = await harness();
    try {
      h.provider.infoError = new Error('boom');
      const result = await h.engine.syncCalendar(calendar('c1'));
      assert.equal(result.errors[0]?.kind, 'protocol');
      assert.equal(result.errors[0]?.message, 'boom');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('SyncEngine.syncCalendar: índice retrasado tras subir', () => {
  const GRACE_PAST = 6 * 60 * 1000;

  async function uploadHidden(h: Harness): Promise<void> {
    await h.outbox.enqueue(putOp({ href: 'h1', ics: 'NUEVO' }));
    h.provider.noEtag = true;
    h.provider.hideFromList.add('h1');
    await h.engine.syncCalendar(calendar('c1'));
  }

  it('un recurso recién subido que el listado no incluye se conserva y el ctag queda null', async () => {
    const h = await harness();
    try {
      await uploadHidden(h);

      assert.equal(h.cache.get('c1').resources['h1']?.ics, 'NUEVO');
      assert.equal(h.cache.get('c1').ctag, null);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('la siguiente sincronización baja el recurso con el etag del servidor', async () => {
    const h = await harness();
    try {
      await uploadHidden(h);
      h.provider.hideFromList.clear();

      await h.engine.syncCalendar(calendar('c1'));

      assert.equal(h.cache.get('c1').resources['h1']?.etag, h.server.resources.get('h1')?.etag);
      assert.notEqual(h.cache.get('c1').ctag, null);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('pasada la gracia sin aparecer en el listado, se borra', async () => {
    const h = await harness();
    try {
      await uploadHidden(h);
      h.deps.now = () => 1000 + GRACE_PAST;

      await h.engine.syncCalendar(calendar('c1'));

      assert.equal(h.cache.get('c1').resources['h1'], undefined);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('un DELETE con éxito olvida la subida: el recurso recreado se borra sin gracia', async () => {
    const h = await harness();
    try {
      await uploadHidden(h);
      await h.outbox.enqueue(delOp({ href: 'h1' }));
      await h.engine.syncCalendar(calendar('c1'));
      await h.cache.putResource('c1', { href: 'h1', etag: 'x', ics: 'RECREADO' });
      h.server.bumpCtag(); // evita el atajo por ctag

      await h.engine.syncCalendar(calendar('c1'));

      assert.equal(h.cache.get('c1').resources['h1'], undefined);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('un recurso que nunca se subió y no aparece en el listado se borra', async () => {
    const h = await harness();
    try {
      await h.cache.putResource('c1', { href: 'h9', etag: 'x', ics: 'VIEJO' });

      await h.engine.syncCalendar(calendar('c1'));

      assert.equal(h.cache.get('c1').resources['h9'], undefined);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});

describe('SyncEngine.syncAll', () => {
  it('10. dos llamadas seguidas devuelven la misma promesa y respeta isRunning()', async () => {
    const h = await harness();
    try {
      h.server.set('h1', 'ICS1', 'e1');
      const first = h.engine.syncAll([calendar('c1')]);
      const second = h.engine.syncAll([calendar('c1')]);

      assert.equal(first, second);
      assert.equal(h.engine.isRunning(), true);

      await first;

      assert.equal(h.engine.isRunning(), false);
      assert.equal(h.cache.get('c1').resources['h1']?.ics, 'ICS1');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('11. un calendario falla por auth y el otro se sincroniza igualmente', async () => {
    const h = await harness();
    h.deps.providerFor = (cal) => {
      if (cal.id === 'bad') throw new DavError('auth', 'https://cal.example/', 401, 'falta el secreto');
      return h.provider;
    };
    try {
      h.server.set('h1', 'ICS1', 'e1');

      const report = await h.engine.syncAll([calendar('bad'), calendar('good')]);

      assert.equal(report.results[0]?.errors[0]?.kind, 'auth');
      assert.equal(report.results[1]?.errors.length, 0);
      assert.equal(h.cache.get('good').resources['h1']?.ics, 'ICS1');
      assert.equal(report.offline, false);
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });

  it('un error en un calendario no impide sincronizar el resto', async () => {
    const h = await harness();
    const bad = new FakeProvider(new FakeServer());
    bad.infoError = new DavError('server', 'https://cal.example/', 500, 'caído');
    h.deps.providerFor = (cal) => (cal.id === 'bad' ? bad : h.provider);
    try {
      h.server.set('h1', 'ICS1', 'e1');

      const report = await h.engine.syncAll([calendar('bad'), calendar('good')]);

      assert.equal(report.results[0]?.errors[0]?.kind, 'server');
      assert.equal(report.results[1]?.errors.length, 0);
      assert.equal(h.cache.get('good').resources['h1']?.ics, 'ICS1');
    } finally {
      await rm(h.dir, { recursive: true, force: true });
    }
  });
});
