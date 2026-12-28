import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_WINDOW, SettingsStore, defaultSettings } from '../src/host/settings-store.ts';
import { tempDataDir } from './support.ts';

describe('SettingsStore', () => {
  it('sin fichero devuelve los valores por defecto del contrato', async (t) => {
    const dir = await tempDataDir(t);
    const store = new SettingsStore(join(dir, 'settings.json'));
    const data = await store.load();
    assert.deepEqual(data.settings, defaultSettings());
    assert.deepEqual(data.accounts, []);
    assert.deepEqual(data.calendars, []);
    assert.deepEqual(data.window, DEFAULT_WINDOW);
  });

  it('un JSON inválido devuelve los valores por defecto sin lanzar', async (t) => {
    const dir = await tempDataDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(file, '{ esto no es json', 'utf8');
    const data = await new SettingsStore(file).load();
    assert.equal(data.settings.skin, null);
    assert.equal(data.settings.syncIntervalMinutes, 5);
  });

  it('recorta syncIntervalMinutes a 1..120 e ignora el colorMode antiguo', async (t) => {
    const dir = await tempDataDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(file, JSON.stringify({
      version: 1,
      settings: { syncIntervalMinutes: 999, colorMode: 'light', zoom: 10 },
      accounts: [],
      calendars: [],
    }), 'utf8');
    const data = await new SettingsStore(file).load();
    assert.equal(data.settings.syncIntervalMinutes, 120);
    assert.equal(data.settings.zoom, 80);
    assert.equal('colorMode' in data.settings, false);
  });

  it('save + load conserva ajustes, cuentas, calendarios y ventana', async (t) => {
    const dir = await tempDataDir(t);
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file);
    const data = await store.load();
    data.accounts.push({ id: 'a1', kind: 'caldav', label: 'ana', username: 'ana' });
    data.calendars.push({
      id: 'c1',
      accountId: 'a1',
      kind: 'caldav',
      url: 'https://cal.example/a/',
      name: 'Trabajo',
      color: '#3355aa',
      group: 'mine',
      readOnly: false,
      hidden: false,
      order: 0,
      highlighted: false,
      localOverrides: ['color'],
    });
    data.window = { width: 1000, height: 700, x: 10, y: 20, maximized: true };
    await store.save(data);

    const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    assert.equal(raw.version, 1);
    const reloaded = await store.load();
    assert.deepEqual(reloaded.accounts, data.accounts);
    assert.deepEqual(reloaded.calendars, data.calendars);
    assert.deepEqual(reloaded.window, data.window);
  });

  it('descarta cuentas y calendarios inválidos y sanea el color', async (t) => {
    const dir = await tempDataDir(t);
    const file = join(dir, 'settings.json');
    await writeFile(file, JSON.stringify({
      version: 1,
      settings: {},
      accounts: [{ id: 'ok', kind: 'caldav', label: 'ana', username: 'ana' }, { id: 'malo', kind: 'x' }],
      calendars: [
        { id: 'c1', kind: 'caldav', url: 'https://x/', name: 'A', color: '#AABBCCDD' },
        { id: 'c2', kind: 'otro', url: 'https://y/' },
      ],
    }), 'utf8');
    const data = await new SettingsStore(file).load();
    assert.equal(data.accounts.length, 1);
    assert.equal(data.calendars.length, 1);
    assert.equal(data.calendars[0]!.color, '#aabbcc');
  });

  it('highlighted se guarda, sobrevive a reabrir y por defecto es false', async (t) => {
    const dir = await tempDataDir(t);
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file);
    const data = await store.load();
    data.calendars.push({
      id: 'c1',
      accountId: null,
      kind: 'ics',
      url: 'https://cal.example/a.ics',
      name: 'Agenda',
      color: '#3355aa',
      group: 'mine',
      readOnly: false,
      hidden: false,
      highlighted: true,
      order: 0,
      localOverrides: [],
    });
    await store.save(data);

    const reloaded = await new SettingsStore(file).load();
    assert.equal(reloaded.calendars[0]!.highlighted, true);

    await writeFile(file, JSON.stringify({
      version: 1,
      settings: {},
      accounts: [],
      calendars: [{ id: 'c2', kind: 'ics', url: 'https://cal.example/b.ics' }],
    }), 'utf8');
    assert.equal((await new SettingsStore(file).load()).calendars[0]!.highlighted, false);
  });
});
