import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StoredResource } from '../../src/model.ts';
import { CacheStore } from '../../src/store/index.ts';

const tempDir = (): Promise<string> => mkdtemp(join(tmpdir(), 'memento-cache-'));

const resource = (href: string, etag = 'e', ics = 'X'): StoredResource => ({ href, etag, ics });

describe('CacheStore', () => {
  it('1. persiste dos recursos y version() sube en cada cambio', async () => {
    const dir = await tempDir();
    try {
      const store = await CacheStore.open(dir);
      assert.equal(store.version(), 0);

      await store.putResource('cal1', resource('a.ics', 'e1', 'A'));
      assert.equal(store.version(), 1);
      await store.putResource('cal1', resource('b.ics', 'e2', 'B'));
      assert.equal(store.version(), 2);

      const reopened = await CacheStore.open(dir);
      const cache = reopened.get('cal1');
      assert.equal(cache.calendarId, 'cal1');
      assert.deepEqual(Object.keys(cache.resources).sort(), ['a.ics', 'b.ics']);
      assert.deepEqual(cache.resources['a.ics'], resource('a.ics', 'e1', 'A'));
      assert.deepEqual(cache.resources['b.ics'], resource('b.ics', 'e2', 'B'));
      assert.deepEqual(reopened.ids(), ['cal1']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('2. veinte putResource concurrentes sin await quedan todos en disco', async () => {
    const dir = await tempDir();
    try {
      const store = await CacheStore.open(dir);
      await Promise.all(
        Array.from({ length: 20 }, (_, i) => store.putResource('cal', resource(`h${i}.ics`, `e${i}`))),
      );

      const reopened = await CacheStore.open(dir);
      const cache = reopened.get('cal');
      assert.equal(Object.keys(cache.resources).length, 20);
      for (let i = 0; i < 20; i += 1) {
        assert.equal(cache.resources[`h${i}.ics`]?.etag, `e${i}`);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('3. un JSON dañado se aparta y get devuelve caché vacía', async () => {
    const dir = await tempDir();
    try {
      await writeFile(join(dir, 'roto.json'), '{ esto no es json', 'utf8');

      const store = await CacheStore.open(dir);
      assert.deepEqual(store.get('roto'), {
        calendarId: 'roto',
        ctag: null,
        syncedAt: null,
        resources: {},
      });

      const names = await readdir(dir);
      assert.ok(names.some((name) => name.startsWith('roto.json.corrupt-')));
      assert.ok(!names.includes('roto.json'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('4. replace sustituye por completo y drop borra el fichero', async () => {
    const dir = await tempDir();
    try {
      const store = await CacheStore.open(dir);
      await store.putResource('cal', resource('viejo.ics'));

      await store.replace({
        calendarId: 'cal',
        ctag: 'ctag-2',
        syncedAt: 123,
        resources: { 'nuevo.ics': resource('nuevo.ics', 'e9', 'N') },
      });
      const cache = store.get('cal');
      assert.equal(cache.ctag, 'ctag-2');
      assert.equal(cache.syncedAt, 123);
      assert.deepEqual(Object.keys(cache.resources), ['nuevo.ics']);

      await store.drop('cal');
      assert.deepEqual(store.get('cal').resources, {});
      assert.deepEqual(store.ids(), []);
      const names = await readdir(dir);
      assert.ok(!names.includes('cal.json'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('removeResource quita el recurso, sube la versión y no falla si no existe', async () => {
    const dir = await tempDir();
    try {
      const store = await CacheStore.open(dir);
      await store.putResource('cal', resource('a.ics'));
      const before = store.version();

      await store.removeResource('cal', 'a.ics');
      assert.equal(store.version(), before + 1);
      assert.deepEqual(store.get('cal').resources, {});

      await store.removeResource('cal', 'fantasma.ics');
      assert.equal(store.version(), before + 1);
      await store.removeResource('otro', 'a.ics');
      assert.equal(store.version(), before + 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('7. un calendarId con ../ no escapa del directorio', async () => {
    const parent = await tempDir();
    try {
      const dir = join(parent, 'store');
      const store = await CacheStore.open(dir);
      await store.putResource('../fuera', resource('a.ics'));

      const names = await readdir(dir);
      const jsonFiles = names.filter((name) => name.endsWith('.json'));
      assert.equal(jsonFiles.length, 1);
      assert.ok(!jsonFiles[0]!.includes('..'));
      await assert.rejects(access(join(parent, 'fuera.json')));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });

  it('8. un calendarId con caracteres saneables se recupera con su id real al reabrir', async () => {
    const dir = await tempDir();
    try {
      const store = await CacheStore.open(dir);
      await store.putResource('cal.uno@x', resource('a.ics', 'e1', 'A'));
      assert.ok((await readdir(dir)).includes('cal_uno_x.json'));

      const reopened = await CacheStore.open(dir);
      assert.deepEqual(reopened.ids(), ['cal.uno@x']);
      assert.deepEqual(reopened.get('cal.uno@x').resources['a.ics'], resource('a.ics', 'e1', 'A'));
      assert.deepEqual(reopened.get('cal_uno_x').resources, {});

      await reopened.drop('cal.uno@x');
      assert.ok(!(await readdir(dir)).includes('cal_uno_x.json'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('un putResource sin await seguido de drop no recrea el fichero', async () => {
    const dir = await tempDir();
    try {
      const store = await CacheStore.open(dir);
      const put = store.putResource('cal', resource('a.ics'));
      const drop = store.drop('cal');
      await Promise.all([put, drop]);

      assert.deepEqual((await CacheStore.open(dir)).ids(), []);
      assert.ok(!(await readdir(dir)).includes('cal.json'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
