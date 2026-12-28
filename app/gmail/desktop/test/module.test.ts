// Módulo de correo con runtime doble: cuentas, sesiones por partición, invitadas, IPC,
// no leídos, tema, descargas, migración y parada.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { GmailInit } from '@gmail/app/platform';
import { AppLockedError } from '../src/app-lock.ts';
import { THEME_CSS, THEME_SCRIPT } from '../src/content-theme.ts';
import { createGmailModuleWith } from '../src/module.ts';
import { SettingsStore } from '../src/settings.ts';
import type { SettingsStoreOptions } from '../src/settings.ts';
import type { AppStatus } from '../src/suite-contract.ts';
import {
  FakeContents,
  FakeDownloadItem,
  FakeGuest,
  FakeSession,
  makeContext,
  makeIpcMain,
  makeRuntime,
} from './support.ts';
import type { FakeRuntime } from './support.ts';

type Handler = (event: { sender: unknown }, ...args: unknown[]) => unknown;

const LEGACY_ACCOUNT = {
  id: 'gmail',
  provider: 'gmail' as const,
  label: '',
  partition: 'persist:gmail',
};

async function tempRoot(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'gmail-module-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return dir;
}

interface HarnessOptions {
  exists?: boolean;
  prepare?: (dir: string) => Promise<void>;
  start?: boolean;
  failRuntimeTimes?: number;
  settingsOptions?: SettingsStoreOptions;
}

interface Harness {
  dir: string;
  session: (partition: string) => FakeSession;
  contents: FakeContents;
  context: ReturnType<typeof makeContext>;
  runtime: FakeRuntime;
  statuses: AppStatus[];
  sent: unknown[][];
  shown: () => number;
  handlers: Map<string, Handler>;
  module: ReturnType<typeof createGmailModuleWith>;
}

async function harness(t: TestContext, options: HarnessOptions = {}): Promise<Harness> {
  const root = await tempRoot(t);
  const dir = options.exists === false ? join(root, 'datos') : root;
  if (options.prepare !== undefined) await options.prepare(dir);
  const { ipcMain, handlers } = makeIpcMain();
  const contents = new FakeContents();
  const runtime = makeRuntime(ipcMain);
  const statuses: AppStatus[] = [];
  let shown = 0;
  const context = makeContext(dir, new FakeSession(), contents, {
    setStatus: (status) => statuses.push(status),
    showApp: () => {
      shown += 1;
    },
  });
  let runtimeAttempts = 0;
  const module = createGmailModuleWith(async () => {
    runtimeAttempts += 1;
    if (runtimeAttempts <= (options.failRuntimeTimes ?? 0)) throw new Error('runtime roto');
    return runtime;
  }, options.settingsOptions);
  t.after(async () => {
    await module.stop();
  });
  if (options.start !== false) await module.start(context);
  return {
    dir,
    session: (partition) => runtime.fakeSession(partition),
    contents,
    context,
    runtime,
    statuses,
    sent: contents.sent,
    shown: () => shown,
    handlers,
    module,
  };
}

function attach(
  h: Harness,
  partition: string,
  guest: FakeGuest = new FakeGuest(),
  url?: string,
): FakeGuest {
  guest.session = h.session(partition);
  if (url !== undefined) guest.url = url;
  h.contents.emit('did-attach-webview', {}, guest);
  return guest;
}

async function call(h: Harness, channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = h.handlers.get(`gmail:${channel}`);
  assert.ok(handler !== undefined, `falta el canal ${channel}`);
  return handler({ sender: h.contents }, ...args);
}

async function initOf(h: Harness): Promise<GmailInit> {
  const result = (await call(h, 'init')) as { ok: true; value: GmailInit };
  return result.value;
}

async function writeSettings(dir: string, settings: unknown): Promise<void> {
  await writeFile(join(dir, 'settings.json'), JSON.stringify(settings), 'utf8');
}

async function waitUntil(predicate: () => boolean, timeoutMs = 1000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('tiempo de espera agotado');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('contrato de suite', () => {
  it('declara id, esquemas y acción de bandeja de correo', async () => {
    const module = createGmailModuleWith(async () => makeRuntime(makeIpcMain().ipcMain));
    assert.equal(module.id, 'gmail');
    assert.deepEqual(module.schemes, []);
    assert.deepEqual(module.trayEntries, [{ id: 'compose', label: 'Redactar correo' }]);
    assert.deepEqual(await module.workFolders(''), []);
  });

  it('con el bloqueo ocupado rechaza sin cargar el runtime ni registrar canales', async (t) => {
    const dir = await tempRoot(t);
    await writeFile(join(dir, 'app.lock'), JSON.stringify({ pid: process.pid, holder: 'Sisifo', startedAt: 1 }));
    const { ipcMain, handlers } = makeIpcMain();
    const contents = new FakeContents();
    let loaded = false;
    const module = createGmailModuleWith(async () => {
      loaded = true;
      return makeRuntime(ipcMain);
    });

    await assert.rejects(
      module.start(makeContext(dir, new FakeSession(), contents)),
      (error: unknown) => error instanceof AppLockedError,
    );
    assert.equal(loaded, false);
    assert.equal(handlers.size, 0);
    assert.equal(contents.listenerCount('will-attach-webview'), 0);
  });

  it('start prepara la sesión de cada cuenta y registra los canales gmail:', async (t) => {
    const h = await harness(t);
    const session = h.session('persist:gmail');
    assert.equal(session.userAgent.includes('Electron/'), false);
    assert.equal(session.userAgent.includes('Sisifo/'), false);
    assert.deepEqual(session.spellLanguages, ['es-ES', 'en-US']);
    assert.equal(session.listenerCount('will-download'), 1);
    assert.equal(h.runtime.themeListenerCount(), 1);
    assert.equal(h.contents.listenerCount('will-attach-webview'), 1);
    assert.equal(h.contents.listenerCount('did-attach-webview'), 1);
    assert.deepEqual([...h.handlers.keys()].sort(), [
      'gmail:addAccount',
      'gmail:clearSession',
      'gmail:init',
      'gmail:openDownload',
      'gmail:openExternal',
      'gmail:removeAccount',
      'gmail:renameAccount',
      'gmail:setActiveAccount',
      'gmail:setContentTheme',
      'gmail:showDownload',
    ]);

    let granted: boolean | null = null;
    session.permissionRequest?.(null, 'notifications', (value) => {
      granted = value;
    }, { requestingUrl: 'https://mail.google.com/mail/u/0/' });
    assert.equal(granted, true);
    session.permissionRequest?.(null, 'media', (value) => {
      granted = value;
    }, { requestingUrl: 'https://mail.google.com/' });
    assert.equal(granted, false);
    assert.equal(session.permissionCheck?.(null, 'notifications', 'https://mail.google.com'), true);
    assert.equal(session.permissionCheck?.(null, 'notifications', 'https://ejemplo.org'), false);
    // Con el PIN puesto no salen avisos: enseñarían remitente y asunto.
    h.context.locked = () => true;
    assert.equal(session.permissionCheck?.(null, 'notifications', 'https://mail.google.com'), false);
    assert.deepEqual(h.statuses.at(-1), { badge: 'none', detail: '' });
  });
});

describe('cuentas y migración', () => {
  it('criterio 1: settings viejo migra a la cuenta heredada y conserva zoom y tema', async (t) => {
    const h = await harness(t, {
      prepare: async (dir) => writeSettings(dir, { zoomLevel: -0.5, contentTheme: 'sisifo' }),
    });
    const init = await initOf(h);
    assert.deepEqual(init.accounts, [
      {
        id: 'gmail',
        provider: 'gmail',
        providerName: 'Gmail',
        label: '',
        home: 'https://mail.google.com/mail/u/0/',
        compose: 'https://mail.google.com/mail/u/0/#inbox?compose=new',
        partition: 'persist:gmail',
      },
    ]);
    assert.equal(init.activeAccount, 'gmail');
    assert.equal(init.providers.length, 5);
    assert.equal(init.maxAccounts, 6);
    assert.equal(init.contentTheme, 'sisifo');

    const saved = JSON.parse(await readFile(join(h.dir, 'settings.json'), 'utf8')) as {
      zoomLevel: number;
      accounts: unknown[];
      activeAccount: string;
    };
    assert.equal(saved.zoomLevel, -0.5);
    assert.deepEqual(saved.accounts, [LEGACY_ACCOUNT]);
    assert.equal(saved.activeAccount, 'gmail');
  });

  it('criterio 2: carpeta inexistente arranca sin cuentas y el segundo arranque sigue en 0', async (t) => {
    const h = await harness(t, { exists: false });
    let init = await initOf(h);
    assert.deepEqual(init.accounts, []);
    assert.equal(init.activeAccount, null);
    const first = JSON.parse(await readFile(join(h.dir, 'settings.json'), 'utf8')) as { accounts: unknown[] };
    assert.deepEqual(first.accounts, []);

    await h.module.stop();
    await h.module.start(h.context);
    init = await initOf(h);
    assert.deepEqual(init.accounts, []);
    assert.equal(init.activeAccount, null);
  });

  it('addAccount crea una cuenta nueva, prepara su sesión y la deja activa', async (t) => {
    const h = await harness(t);
    const result = (await call(h, 'addAccount', 'outlook')) as {
      ok: true;
      value: { accounts: Array<{ id: string; provider: string; partition: string; active?: boolean }>; activeAccount: string };
    };
    assert.equal(result.ok, true);
    const created = result.value.accounts[1];
    assert.ok(created !== undefined);
    assert.match(created.id, /^m-[0-9a-f]{8}$/);
    assert.equal(created.provider, 'outlook');
    assert.equal(created.partition, `persist:mail-${created.id}`);
    assert.equal(result.value.activeAccount, created.id);

    const session = h.session(created.partition);
    assert.equal(session.userAgent.includes('Electron/'), false);
    assert.equal(session.listenerCount('will-download'), 1);
    let granted: boolean | null = null;
    session.permissionRequest?.(null, 'notifications', (value) => {
      granted = value;
    }, { requestingUrl: 'https://outlook.live.com/mail/0/' });
    assert.equal(granted, true);
    session.permissionRequest?.(null, 'notifications', (value) => {
      granted = value;
    }, { requestingUrl: 'https://mail.google.com/' });
    assert.equal(granted, false);
    assert.equal((await initOf(h)).activeAccount, created.id);
  });

  it('no supera MAX_ACCOUNTS = 6 al añadir', async (t) => {
    const accounts = Array.from({ length: 6 }, (_, index) => ({
      id: index === 0 ? 'gmail' : `m-${index}`,
      provider: index === 0 ? 'gmail' : 'proton',
      label: '',
      partition: index === 0 ? 'persist:gmail' : `persist:mail-m-${index}`,
    }));
    const h = await harness(t, {
      prepare: async (dir) => writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts, activeAccount: 'gmail' }),
    });
    const result = (await call(h, 'addAccount', 'fastmail')) as { ok: boolean; error?: { message: string } };
    assert.equal(result.ok, false);
    assert.match(result.error?.message ?? '', /máximo|más de 6/);
  });

  it('renameAccount recorta, limita a 40 y actualiza sin desenganchar la invitada', async (t) => {
    const h = await harness(t);
    const guest = attach(h, 'persist:gmail');
    assert.ok(guest.listenerCount('will-navigate') > 0);

    const renamed = (await call(h, 'renameAccount', 'gmail', '  Casa  ')) as {
      ok: true;
      value: { accounts: Array<{ label: string }> };
    };
    assert.equal(renamed.value.accounts[0]?.label, 'Casa');
    assert.ok(guest.listenerCount('will-navigate') > 0);

    const long = (await call(h, 'renameAccount', 'gmail', 'x'.repeat(60))) as {
      ok: true;
      value: { accounts: Array<{ label: string }> };
    };
    assert.equal(long.value.accounts[0]?.label.length, 40);
    const missing = (await call(h, 'renameAccount', 'no-existe', 'Casa')) as { ok: boolean };
    assert.equal(missing.ok, false);
  });
});

describe('invitada y sesiones', () => {
  it('sanea la webview de una cuenta existente y rechaza partición ajena o src inválido', async (t) => {
    const h = await harness(t);
    const allowed = { prevented: false, preventDefault() { this.prevented = true; } };
    const preferences: Record<string, unknown> = {
      preload: 'x',
      preloadURL: 'y',
      nodeIntegration: true,
      nodeIntegrationInSubFrames: true,
      contextIsolation: false,
      sandbox: false,
      webSecurity: false,
    };
    h.contents.emit('will-attach-webview', allowed, preferences, {
      src: 'https://mail.google.com/mail/u/0/',
      partition: 'persist:gmail',
    });
    assert.equal(allowed.prevented, false);
    assert.equal(preferences['preload'], undefined);
    assert.equal(preferences['preloadURL'], undefined);
    assert.equal(preferences['nodeIntegration'], false);
    assert.equal(preferences['nodeIntegrationInSubFrames'], false);
    assert.equal(preferences['contextIsolation'], true);
    assert.equal(preferences['sandbox'], true);
    assert.equal(preferences['webSecurity'], true);
    assert.equal(preferences['backgroundThrottling'], false);

    const badSrc = { prevented: false, preventDefault() { this.prevented = true; } };
    h.contents.emit('will-attach-webview', badSrc, {}, {
      src: 'https://mail.google.com.evil.com/',
      partition: 'persist:gmail',
    });
    assert.equal(badSrc.prevented, true);

    const badPartition = { prevented: false, preventDefault() { this.prevented = true; } };
    h.contents.emit('will-attach-webview', badPartition, {}, {
      src: 'https://mail.google.com/mail/u/0/',
      partition: 'persist:otra',
    });
    assert.equal(badPartition.prevented, true);
  });

  it('did-attach-webview reconoce la cuenta por identidad de sesión e ignora las ajenas', async (t) => {
    const h = await harness(t);
    const ajeno = new FakeGuest();
    ajeno.session = new FakeSession();
    const original = console.warn;
    const avisos: string[] = [];
    console.warn = (...args: unknown[]) => avisos.push(args.map(String).join(' '));
    try {
      h.contents.emit('did-attach-webview', {}, ajeno);
    } finally {
      console.warn = original;
    }
    assert.ok(avisos.some((line) => line.includes('desconocida')));
    assert.equal(ajeno.eventNames().length, 0);

    const guest = attach(h, 'persist:gmail');
    assert.ok(guest.listenerCount('will-navigate') > 0);
  });

  it('criterio 4: con guion de no leídos manda su valor y el título posterior no cambia la insignia', async (t) => {
    const h = await harness(t);
    const guest = attach(h, 'persist:gmail');
    guest.emit('page-title-updated', {}, 'Recibidos (3) - a@b.c - Gmail');
    assert.deepEqual(h.statuses.at(-1), { badge: 'pending', detail: '3 sin leer' });

    guest.emit('console-message', { message: '__sisifo_unread__:0', frame: { parent: null } });
    assert.deepEqual(h.statuses.at(-1), { badge: 'none', detail: '' });
    assert.deepEqual(
      h.sent.filter(([channel]) => channel === 'gmail:unread').at(-1),
      ['gmail:unread', { id: 'gmail', count: 0 }],
    );

    guest.emit('page-title-updated', {}, 'Asunto abierto - a@b.c - Gmail');
    guest.emit('page-title-updated', {}, 'Recibidos (5) - a@b.c - Gmail');
    assert.deepEqual(h.statuses.at(-1), { badge: 'none', detail: '' });
  });

  it('criterio 3: dos cuentas suman no leídos en la insignia y al quitar una se recalcula', async (t) => {
    const accounts = [
      LEGACY_ACCOUNT,
      { id: 'm-1', provider: 'outlook' as const, label: '', partition: 'persist:mail-m-1' },
    ];
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts, activeAccount: 'gmail' }),
    });
    const gmail = attach(h, 'persist:gmail');
    const outlook = attach(h, 'persist:mail-m-1');
    gmail.emit('page-title-updated', {}, 'Recibidos (3) - a@b.c - Gmail');
    outlook.emit('page-title-updated', {}, '(2) Bandeja de entrada - a@b.c');
    assert.deepEqual(h.statuses.at(-1), { badge: 'pending', detail: '5 sin leer' });
    assert.deepEqual(
      h.sent.filter(([channel]) => channel === 'gmail:unread').slice(-2),
      [
        ['gmail:unread', { id: 'gmail', count: 3 }],
        ['gmail:unread', { id: 'm-1', count: 2 }],
      ],
    );

    const removed = (await call(h, 'removeAccount', 'm-1')) as {
      ok: true;
      value: { accounts: Array<{ id: string }>; activeAccount: string };
    };
    assert.equal(removed.ok, true);
    assert.deepEqual(removed.value.accounts.map((account) => account.id), ['gmail']);
    assert.equal(removed.value.activeAccount, 'gmail');
    assert.deepEqual(h.statuses.at(-1), { badge: 'pending', detail: '3 sin leer' });
    assert.equal(h.session('persist:mail-m-1').storageCleared, true);
    assert.equal(h.session('persist:mail-m-1').cacheCleared, true);
    assert.equal(outlook.eventNames().length, 0);
  });

  it('quitar la cuenta activa elige la primera restante', async (t) => {
    const accounts = [
      LEGACY_ACCOUNT,
      { id: 'm-1', provider: 'proton' as const, label: '', partition: 'persist:mail-m-1' },
    ];
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts, activeAccount: 'm-1' }),
    });
    const removed = (await call(h, 'removeAccount', 'm-1')) as {
      ok: true;
      value: { activeAccount: string | null };
    };
    assert.equal(removed.value.activeAccount, 'gmail');
  });

  it('pulsar una notificación trae la app al frente, activa su cuenta y avisa al renderer', async (t) => {
    const accounts = [
      LEGACY_ACCOUNT,
      { id: 'm-1', provider: 'outlook' as const, label: '', partition: 'persist:mail-m-1' },
    ];
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts, activeAccount: 'gmail' }),
    });
    const outlook = attach(h, 'persist:mail-m-1');
    outlook.emit('console-message', { message: '__sisifo_gmail_notification_click__' });
    assert.equal(h.shown(), 1);
    assert.deepEqual(h.sent.at(-1), ['gmail:showAccount', 'm-1']);
    assert.equal((await initOf(h)).activeAccount, 'm-1');
  });

  it('Ctrl+Tab y Ctrl+Mayús+Tab dentro de la invitada cambian de cuenta', async (t) => {
    const accounts = [
      LEGACY_ACCOUNT,
      { id: 'm-1', provider: 'outlook' as const, label: '', partition: 'persist:mail-m-1' },
    ];
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts, activeAccount: 'gmail' }),
    });
    const gmail = attach(h, 'persist:gmail');
    gmail.emit('before-input-event', { preventDefault() {} }, {
      type: 'keyDown',
      key: 'Tab',
      control: true,
      alt: false,
    });
    assert.deepEqual(h.sent.at(-1), ['gmail:showAccount', 'm-1']);
    assert.equal((await initOf(h)).activeAccount, 'm-1');

    gmail.emit('before-input-event', { preventDefault() {} }, {
      type: 'keyDown',
      key: 'Tab',
      control: true,
      alt: false,
      shift: true,
    });
    assert.equal((await initOf(h)).activeAccount, 'gmail');
  });
});

describe('descargas', () => {
  it('guarda con nombre único, avisa al renderer y muestra la descarga terminada', async (t) => {
    const h = await harness(t);
    h.runtime.files.add(join(h.runtime.downloadsDir, 'a.pdf'));
    const listener = h.session('persist:gmail').listeners('will-download')[0] as
      | ((event: unknown, item: FakeDownloadItem) => void)
      | undefined;
    assert.ok(listener !== undefined);

    const item = new FakeDownloadItem('a.pdf');
    listener({}, item);
    assert.equal(item.savePath, join(h.runtime.downloadsDir, 'a (1).pdf'));
    assert.deepEqual(h.sent.filter(([channel]) => channel === 'gmail:download'), [
      ['gmail:download', { id: '0', fileName: 'a (1).pdf', state: 'progressing' }],
    ]);

    item.emit('done', {}, 'completed');
    assert.deepEqual(h.sent.filter(([channel]) => channel === 'gmail:download'), [
      ['gmail:download', { id: '0', fileName: 'a (1).pdf', state: 'progressing' }],
      ['gmail:download', { id: '0', fileName: 'a (1).pdf', state: 'completed' }],
    ]);

    assert.deepEqual(await call(h, 'showDownload', '0'), { ok: true, value: undefined });
    assert.deepEqual(h.runtime.shown, [join(h.runtime.downloadsDir, 'a (1).pdf')]);
    assert.deepEqual(await call(h, 'showDownload', 'no-existe'), {
      ok: false,
      error: { message: 'La descarga ya no está disponible.' },
    });
  });

  it('abre una descarga terminada y explica el motivo si el sistema no puede', async (t) => {
    const h = await harness(t);
    const listener = h.session('persist:gmail').listeners('will-download')[0] as
      | ((event: unknown, item: FakeDownloadItem) => void)
      | undefined;
    assert.ok(listener !== undefined);
    const item = new FakeDownloadItem('a.pdf');
    listener({}, item);
    item.emit('done', {}, 'completed');

    const path = join(h.runtime.downloadsDir, 'a.pdf');
    assert.deepEqual(await call(h, 'openDownload', '0'), { ok: true, value: undefined });
    assert.deepEqual(h.runtime.openPathCalls, [path]);

    h.runtime.setOpenPathReason('Sin programa asociado');
    assert.deepEqual(await call(h, 'openDownload', '0'), {
      ok: false,
      error: { message: 'No se pudo abrir «a.pdf»: Sin programa asociado' },
    });
    assert.deepEqual(await call(h, 'openDownload', 'no-existe'), {
      ok: false,
      error: { message: 'La descarga ya no está disponible.' },
    });
  });
});

describe('IPC', () => {
  it('rechaza remitentes ajenos y valida los enlaces externos', async (t) => {
    const h = await harness(t);
    const open = h.handlers.get('gmail:openExternal');
    assert.ok(open !== undefined);

    const ajeno = await open({ sender: { nombre: 'otra' } }, 'https://a.b/');
    assert.deepEqual(ajeno, {
      ok: false,
      error: { message: 'Petición IPC rechazada: no procede de la vista de Gmail.' },
    });
    assert.deepEqual(h.runtime.opened, []);

    assert.deepEqual(await open({ sender: h.contents }, 'file:///C:/x'), {
      ok: false,
      error: { message: 'Solo se abren enlaces http, https o mailto.' },
    });
    assert.deepEqual(await open({ sender: h.contents }, 'https://a.b/'), { ok: true, value: undefined });
    assert.deepEqual(h.runtime.opened, ['https://a.b/']);
  });

  it('init devuelve las cuentas, proveedores y límites del renderer', async (t) => {
    const h = await harness(t);
    const init = await initOf(h);
    assert.equal(init.accounts.length, 1);
    assert.equal(init.activeAccount, 'gmail');
    assert.deepEqual(init.providers[0], {
      id: 'gmail',
      name: 'Gmail',
      description: 'Cuentas de Google y Google Workspace',
      home: 'https://mail.google.com/mail/u/0/',
      compose: 'https://mail.google.com/mail/u/0/#inbox?compose=new',
    });
    assert.equal(init.maxAccounts, 6);
    assert.equal(init.maximized, false);
    assert.equal(init.contentTheme, 'sisifo');
  });

  it('setActiveAccount y clearSession validan la cuenta y actúan sobre su partición', async (t) => {
    const accounts = [
      LEGACY_ACCOUNT,
      { id: 'm-1', provider: 'outlook' as const, label: '', partition: 'persist:mail-m-1' },
    ];
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts, activeAccount: 'gmail' }),
    });
    assert.deepEqual(await call(h, 'setActiveAccount', 'm-1'), { ok: true, value: undefined });
    assert.equal((await initOf(h)).activeAccount, 'm-1');
    assert.equal(((await call(h, 'setActiveAccount', 'no')) as { ok: boolean }).ok, false);

    assert.deepEqual(await call(h, 'clearSession', 'm-1'), { ok: true, value: undefined });
    assert.equal(h.session('persist:mail-m-1').storageCleared, true);
    assert.equal(h.session('persist:mail-m-1').cacheCleared, true);
    assert.deepEqual(
      h.sent.filter(([channel]) => channel === 'gmail:unread').at(-1),
      ['gmail:unread', { id: 'm-1', count: 0 }],
    );
    assert.equal(((await call(h, 'clearSession', 'no')) as { ok: boolean }).ok, false);
  });

  it('acepta addAccount inválido como error de argumento', async (t) => {
    const h = await harness(t);
    const result = (await call(h, 'addAccount', 'nope')) as { ok: false; error: { message: string } };
    assert.equal(result.ok, false);
    assert.match(result.error.message, /gmail:addAccount/);
  });
});

describe('tema del contenido', () => {
  it('en dom-ready con tema Sísifo inserta la hoja y el guion solo en Gmail', async (t) => {
    const h = await harness(t);
    const guest = attach(h, 'persist:gmail');
    guest.emit('dom-ready');
    assert.deepEqual(guest.inserted, [THEME_CSS]);

    const login = attach(h, 'persist:gmail', new FakeGuest(), 'https://accounts.google.com/v3/signin');
    login.emit('dom-ready');
    assert.deepEqual(login.inserted, []);
  });

  it('con tema Google no aplica nada al llegar dom-ready', async (t) => {
    const h = await harness(t, {
      prepare: async (dir) => writeSettings(dir, { zoomLevel: 0, contentTheme: 'google' }),
    });
    const guest = attach(h, 'persist:gmail');
    guest.emit('dom-ready');
    assert.deepEqual(guest.inserted, []);
    assert.equal(guest.scripts.includes(THEME_SCRIPT), false);
  });

  it('setContentTheme google quita la hoja y recarga; un tema inválido da error', async (t) => {
    const h = await harness(t);
    const guest = attach(h, 'persist:gmail');
    guest.emit('dom-ready');
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.deepEqual(await call(h, 'setContentTheme', 'google'), { ok: true, value: undefined });
    assert.deepEqual(guest.removed, ['css-0']);
    assert.ok(guest.calls.includes('reload'));

    const invalidTheme = (await call(h, 'setContentTheme', 'x')) as { ok: boolean };
    assert.equal(invalidTheme.ok, false);
  });

  it('setContentTheme sisifo aplica en la invitada actual solo si es Gmail', async (t) => {
    const h = await harness(t, {
      prepare: async (dir) => writeSettings(dir, { zoomLevel: 0, contentTheme: 'google' }),
    });
    const login = attach(h, 'persist:gmail', new FakeGuest(), 'https://accounts.google.com/v3/signin');
    assert.deepEqual(await call(h, 'setContentTheme', 'sisifo'), { ok: true, value: undefined });
    assert.deepEqual(login.inserted, []);
    assert.equal(login.scripts.includes(THEME_SCRIPT), false);

    await call(h, 'setContentTheme', 'google');
    const mail = attach(h, 'persist:gmail');
    assert.deepEqual(await call(h, 'setContentTheme', 'sisifo'), { ok: true, value: undefined });
    assert.deepEqual(mail.inserted, [THEME_CSS]);
    assert.ok(mail.scripts.includes(THEME_SCRIPT));
  });

  it('en modo claro el tema efectivo es Google aunque el ajuste guardado sea Sísifo', async (t) => {
    const h = await harness(t, {
      prepare: async (dir) => writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo' }),
    });
    h.runtime.setDark(false);
    const guest = attach(h, 'persist:gmail');
    guest.emit('dom-ready');
    assert.deepEqual(guest.inserted, []);
    assert.equal(guest.scripts.includes(THEME_SCRIPT), false);
  });

  it('al cambiar el modo en caliente quita el tema al aclarar y lo aplica al oscurecer', async (t) => {
    const h = await harness(t);
    const guest = attach(h, 'persist:gmail');
    guest.emit('dom-ready');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(guest.inserted, [THEME_CSS]);

    h.runtime.setDark(false);
    assert.deepEqual(guest.removed, ['css-0']);
    assert.ok(guest.calls.includes('reload'));

    h.runtime.setDark(true);
    assert.deepEqual(guest.inserted, [THEME_CSS, THEME_CSS]);
    assert.equal(guest.scripts.filter((script) => script === THEME_SCRIPT).length, 2);
  });

  it('en modo claro setContentTheme solo guarda la preferencia', async (t) => {
    const h = await harness(t, {
      prepare: async (dir) => writeSettings(dir, { zoomLevel: 0, contentTheme: 'google' }),
    });
    h.runtime.setDark(false);
    const guest = attach(h, 'persist:gmail');
    guest.emit('dom-ready');
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.deepEqual(await call(h, 'setContentTheme', 'sisifo'), { ok: true, value: undefined });
    assert.deepEqual(guest.inserted, []);
    assert.deepEqual(guest.removed, []);
    assert.equal(guest.calls.includes('reload'), false);

    await h.module.beforeQuit();
    assert.equal(JSON.parse(await readFile(join(h.dir, 'settings.json'), 'utf8')).contentTheme, 'sisifo');
  });

  it('did-stop-loading envía gmail:themeHint solo en Gmail', async (t) => {
    const h = await harness(t);
    const login = attach(h, 'persist:gmail', new FakeGuest(), 'https://accounts.google.com/v3/signin');
    login.emit('did-stop-loading');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(h.sent.some(([channel]) => channel === 'gmail:themeHint'), false);

    const guest = attach(h, 'persist:gmail');
    guest.emit('did-stop-loading');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(
      h.sent.find(([channel]) => channel === 'gmail:themeHint'),
      ['gmail:themeHint', { id: 'gmail', compatible: false }],
    );
  });
});

describe('parada, reinicio y comandos', () => {
  it('stop dos veces quita canales, listeners, permisos y bloqueo', async (t) => {
    const h = await harness(t);
    const guest = attach(h, 'persist:gmail');
    assert.ok(guest.listenerCount('will-navigate') > 0);
    const session = h.session('persist:gmail');
    assert.equal(typeof session.permissionRequest, 'function');

    await h.module.stop();
    await h.module.stop();
    assert.equal(existsSync(join(h.dir, 'app.lock')), false);
    assert.equal(h.runtime.themeListenerCount(), 0);
    assert.equal(h.handlers.size, 0);
    assert.equal(session.listenerCount('will-download'), 0);
    assert.equal(h.contents.listenerCount('will-attach-webview'), 0);
    assert.equal(session.permissionRequest, null);
    assert.equal(session.permissionCheck, null);
    assert.equal(guest.eventNames().length, 0);
  });

  it('criterio 8: start, stop y start otra vez funciona con el mismo módulo', async (t) => {
    const h = await harness(t);
    const firstGuest = attach(h, 'persist:gmail');
    firstGuest.emit('page-title-updated', {}, 'Recibidos (2) - a@b.c - Gmail');
    assert.deepEqual(h.statuses.at(-1), { badge: 'pending', detail: '2 sin leer' });

    await h.module.stop();
    await h.module.start(h.context);
    assert.equal(h.handlers.size, 10);
    assert.equal(h.contents.listenerCount('did-attach-webview'), 1);
    const session = h.session('persist:gmail');
    assert.equal(session.listenerCount('will-download'), 1);
    assert.equal(typeof session.permissionRequest, 'function');

    const second = attach(h, 'persist:gmail');
    second.emit('page-title-updated', {}, 'Recibidos (1) - a@b.c - Gmail');
    assert.deepEqual(h.statuses.at(-1), { badge: 'pending', detail: '1 sin leer' });
    assert.equal((await initOf(h)).activeAccount, 'gmail');
  });

  it('si start falla tras configurar la sesión, deja los permisos a null y suelta el bloqueo', async (t) => {
    const dir = await tempRoot(t);
    const ipcMain = {
      ...makeIpcMain().ipcMain,
      handle: () => {
        throw new Error('registro roto');
      },
    };
    const contents = new FakeContents();
    const runtime = makeRuntime(ipcMain);
    const module = createGmailModuleWith(async () => runtime);

    await assert.rejects(module.start(makeContext(dir, new FakeSession(), contents)), /registro roto/);
    const session = runtime.fakeSession('persist:gmail');
    assert.equal(session.permissionRequest, null);
    assert.equal(session.permissionCheck, null);
    assert.equal(session.listenerCount('will-download'), 0);
    assert.equal(existsSync(join(dir, 'app.lock')), false);
  });

  it('command compose y accounts traen la app al frente y envían la orden', async (t) => {
    const h = await harness(t);
    await initOf(h);
    h.module.command('compose');
    assert.equal(h.shown(), 1);
    assert.deepEqual(h.sent.at(-1), ['gmail:command', 'compose']);
    h.module.command('accounts');
    assert.equal(h.shown(), 2);
    assert.deepEqual(h.sent.at(-1), ['gmail:command', 'accounts']);
  });

  it('openTarget redacta en la cuenta activa y espera a la interfaz', async (t) => {
    const h = await harness(t);
    await h.module.openTarget!('mailto:ana@example.com?subject=Hola');
    assert.equal(h.sent.some(([channel]) => channel === 'gmail:command'), false);
    await initOf(h);
    assert.deepEqual(h.sent.filter(([channel]) => channel === 'gmail:command'), [
      [
        'gmail:command',
        {
          kind: 'compose-to',
          account: 'gmail',
          url: 'https://mail.google.com/mail/u/0/?view=cm&fs=1&to=ana%40example.com&su=Hola',
        },
      ],
    ]);
    await assert.rejects(h.module.openTarget!('https://example.com'), /no es válido/);
  });

  it('openTarget con un proveedor sin redacción copia la dirección y avisa', async (t) => {
    const proton = { id: 'm-1', provider: 'proton' as const, label: '', partition: 'persist:mail-m-1' };
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts: [proton], activeAccount: 'm-1' }),
    });
    await initOf(h);
    await h.module.openTarget!('mailto:ana@example.com');
    assert.deepEqual(h.runtime.clipboard, ['ana@example.com']);
    assert.equal((h.sent.at(-1)?.[1] as { kind: string }).kind, 'notice');
  });

  it('guarda una orden anterior a init y la entrega una sola vez con init', async (t) => {
    const h = await harness(t);
    h.module.command('accounts');
    assert.equal(h.sent.some(([channel]) => channel === 'gmail:command'), false);
    await initOf(h);
    assert.deepEqual(
      h.sent.filter(([channel]) => channel === 'gmail:command'),
      [['gmail:command', 'accounts']],
    );
    await initOf(h);
    assert.equal(h.sent.filter(([channel]) => channel === 'gmail:command').length, 1);
    h.module.command('compose');
    assert.equal(h.sent.filter(([channel]) => channel === 'gmail:command').length, 2);
  });

  it('una instalación nueva que falla al cargar el runtime deja accounts: [] escrito', async (t) => {
    const h = await harness(t, { exists: false, failRuntimeTimes: 1, start: false });
    await assert.rejects(h.module.start(h.context), /runtime roto/);
    const saved = JSON.parse(await readFile(join(h.dir, 'settings.json'), 'utf8')) as { accounts: unknown[] };
    assert.deepEqual(saved.accounts, []);
    assert.equal(existsSync(join(h.dir, 'app.lock')), false);
    await h.module.start(h.context);
    assert.deepEqual((await initOf(h)).accounts, []);
  });

  it('maximizedChanged reenvía el estado de la ventana', async (t) => {
    const h = await harness(t);
    h.module.maximizedChanged(true);
    assert.deepEqual(h.sent.at(-1), ['gmail:maximized', true]);
  });
});

describe('correcciones de cuentas', () => {
  it('JSON corrupto se copia antes de migrar y un error de lectura persistente no escribe ni deja bloqueo', async (t) => {
    const corrupt = await harness(t, {
      prepare: async (dir) => writeFile(join(dir, 'settings.json'), '{roto', 'utf8'),
    });
    assert.equal(await readFile(join(corrupt.dir, 'settings.json.corrupto'), 'utf8'), '{roto');
    assert.deepEqual((await initOf(corrupt)).accounts.map((account) => account.id), ['gmail']);

    const dir = await tempRoot(t);
    const original =
      '{"zoomLevel":1,"contentTheme":"sisifo","accounts":[{"id":"gmail","provider":"gmail","label":"","partition":"persist:gmail"}]}';
    await writeFile(join(dir, 'settings.json'), original, 'utf8');
    const ipc = makeIpcMain();
    const runtime = makeRuntime(ipc.ipcMain);
    const contents = new FakeContents();
    const module = createGmailModuleWith(async () => runtime, {
      readRetries: 2,
      delay: async () => {},
      readFile: async () => {
        throw Object.assign(new Error('ocupado'), { code: 'EBUSY' });
      },
    });
    t.after(async () => {
      await module.stop();
    });
    await assert.rejects(
      module.start(makeContext(dir, new FakeSession(), contents)),
      /No se pudo leer.*ocupado/,
    );
    assert.equal(await readFile(join(dir, 'settings.json'), 'utf8'), original);
    assert.equal(existsSync(join(dir, 'app.lock')), false);
    assert.equal(ipc.handlers.size, 0);
  });

  it('añadir mientras se quita espera en cola y conserva la cuenta nueva', async (t) => {
    const accounts = [
      LEGACY_ACCOUNT,
      { id: 'm-1', provider: 'outlook' as const, label: '', partition: 'persist:mail-m-1' },
    ];
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts, activeAccount: 'gmail' }),
    });
    const session = h.session('persist:gmail');
    session.holdClearStorage(true);
    const removePromise = call(h, 'removeAccount', 'gmail');
    await waitUntil(() => session.pendingClearStorageCount() === 1);
    const addPromise = call(h, 'addAccount', 'proton');
    let addDone = false;
    void addPromise.then(() => {
      addDone = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal(addDone, false);
    session.releaseClearStorage();
    const [removed, added] = (await Promise.all([removePromise, addPromise])) as [
      { ok: true; value: { accounts: Array<{ id: string; provider: string }> } },
      { ok: true; value: { accounts: Array<{ id: string; provider: string }> } },
    ];
    assert.equal(removed.ok, true);
    assert.equal(added.ok, true);
    const ids = (await initOf(h)).accounts.map((account) => account.id);
    assert.equal(ids.length, 2);
    assert.ok(ids.includes('m-1'));
    assert.ok(!ids.includes('gmail'));
    assert.ok(added.value.accounts.some((account) => account.id !== 'm-1' && account.provider === 'proton'));
  });

  it('dos «Quitar» seguidos no resucitan la primera cuenta', async (t) => {
    const accounts = [
      LEGACY_ACCOUNT,
      { id: 'm-1', provider: 'outlook' as const, label: '', partition: 'persist:mail-m-1' },
      { id: 'm-2', provider: 'proton' as const, label: '', partition: 'persist:mail-m-2' },
    ];
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts, activeAccount: 'gmail' }),
    });
    const session = h.session('persist:gmail');
    session.holdClearStorage(true);
    const first = call(h, 'removeAccount', 'gmail');
    await waitUntil(() => session.pendingClearStorageCount() === 1);
    const second = call(h, 'removeAccount', 'm-1');
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal(h.session('persist:mail-m-1').clearStorageCalls, 0);
    session.releaseClearStorage();
    await Promise.all([first, second]);
    assert.deepEqual((await initOf(h)).accounts.map((account) => account.id), ['m-2']);
  });

  it('si falla borrar la sesión la cuenta sigue, la invitada sigue enganchada y la activa no cambia', async (t) => {
    const h = await harness(t);
    const guest = attach(h, 'persist:gmail');
    const session = h.session('persist:gmail');
    session.failNextClearStorage('EBUSY al borrar almacenamiento');
    const failedStorage = (await call(h, 'removeAccount', 'gmail')) as {
      ok: false;
      error: { message: string };
    };
    assert.equal(failedStorage.ok, false);
    assert.match(failedStorage.error.message, /EBUSY al borrar almacenamiento/);
    assert.deepEqual((await initOf(h)).accounts.map((account) => account.id), ['gmail']);
    assert.ok(guest.listenerCount('will-navigate') > 0);

    session.failNextClearCache('EPERM al borrar caché');
    const failedCache = (await call(h, 'removeAccount', 'gmail')) as {
      ok: false;
      error: { message: string };
    };
    assert.equal(failedCache.ok, false);
    assert.match(failedCache.error.message, /EPERM al borrar caché/);
    assert.equal(session.storageCleared, true);
    assert.deepEqual((await initOf(h)).accounts.map((account) => account.id), ['gmail']);
    assert.ok(guest.listenerCount('will-navigate') > 0);
  });

  it('si no se puede guardar al añadir, rechaza y no deja la cuenta a medias', async (t) => {
    const h = await harness(t);
    await mkdir(join(h.dir, 'settings.json.tmp'));
    const result = (await call(h, 'addAccount', 'outlook')) as {
      ok: false;
      error: { message: string };
    };
    assert.equal(result.ok, false);
    assert.ok(result.error.message.length > 0);
    assert.deepEqual((await initOf(h)).accounts.map((account) => account.id), ['gmail']);
    const saved = JSON.parse(await readFile(join(h.dir, 'settings.json'), 'utf8')) as {
      accounts: Array<{ id: string }>;
    };
    assert.deepEqual(saved.accounts.map((account) => account.id), ['gmail']);
  });

  it('con datos previos, no poder guardar al arrancar no impide abrir el correo', async (t) => {
    t.mock.method(console, 'warn', () => {});
    const h = await harness(t, {
      prepare: async (dir) => writeSettings(dir, { zoomLevel: 1 }),
      settingsOptions: {
        rename: async () => {
          throw Object.assign(new Error('ocupado'), { code: 'EPERM' });
        },
      },
    });
    assert.deepEqual((await initOf(h)).accounts.map((account) => account.id), ['gmail']);
  });

  it('con la lista ya guardada, arrancar no reescribe los ajustes', async (t) => {
    let writes = 0;
    await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, {
          zoomLevel: 0,
          contentTheme: 'sisifo',
          accounts: [LEGACY_ACCOUNT],
          activeAccount: 'gmail',
        }),
      settingsOptions: {
        writeFile: async () => {
          writes += 1;
        },
        rename: async () => {},
      },
    });
    assert.equal(writes, 0);
  });

  it('una instalación nueva que no se puede escribir no deja carpeta que parezca heredada', async (t) => {
    t.mock.method(console, 'warn', () => {});
    let fail = true;
    const h = await harness(t, {
      exists: false,
      start: false,
      settingsOptions: {
        rename: async (from, to) => {
          if (fail) throw new Error('disco lleno');
          await rename(from, to);
        },
      },
    });
    await assert.rejects(h.module.start(h.context), /disco lleno/);
    assert.equal(existsSync(h.dir), false);
    fail = false;
    await h.module.start(h.context);
    assert.deepEqual((await initOf(h)).accounts, []);
  });

  it('si falla el alta, el tema cambiado a la vez se conserva y la cuenta no reaparece en disco', async (t) => {
    t.mock.method(console, 'warn', () => {});
    let failing: Promise<void> | null = null;
    const h = await harness(t, {
      settingsOptions: {
        rename: async (from, to) => {
          if (failing !== null) {
            await failing;
            throw new Error('disco lleno');
          }
          await rename(from, to);
        },
      },
    });
    let release = (): void => {};
    failing = new Promise((resolve) => {
      release = resolve;
    });
    const adding = call(h, 'addAccount', 'outlook');
    await new Promise((resolve) => setTimeout(resolve, 20));
    await call(h, 'setContentTheme', 'google');
    release();
    assert.equal(((await adding) as { ok: boolean }).ok, false);
    failing = null;
    const current = await initOf(h);
    assert.equal(current.contentTheme, 'google');
    assert.equal(current.activeAccount, 'gmail');
    await h.module.beforeQuit();
    const saved = JSON.parse(await readFile(join(h.dir, 'settings.json'), 'utf8')) as {
      contentTheme: string;
      accounts: Array<{ id: string }>;
    };
    assert.equal(saved.contentTheme, 'google');
    assert.deepEqual(saved.accounts.map((account) => account.id), ['gmail']);
  });

  it('cambiar de pestaña durante un «Quitar» lento no espera y se respeta al terminar', async (t) => {
    const accounts = ['m-1', 'm-2'].map((id) => ({
      id,
      provider: 'outlook' as const,
      label: '',
      partition: `persist:mail-${id}`,
    }));
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, {
          zoomLevel: 0,
          contentTheme: 'sisifo',
          accounts: [LEGACY_ACCOUNT, ...accounts],
          activeAccount: 'gmail',
        }),
    });
    const session = h.session('persist:mail-m-1');
    session.holdClearStorage(true);
    const removing = call(h, 'removeAccount', 'm-1');
    await waitUntil(() => session.pendingClearStorageCount() === 1);
    await call(h, 'setActiveAccount', 'm-2');
    session.releaseClearStorage();
    const removed = (await removing) as { value: { activeAccount: string } };
    assert.equal(removed.value.activeAccount, 'm-2');
  });

  it('themeHint lleva el id de la cuenta de Gmail que lo emite', async (t) => {
    const accounts = [
      LEGACY_ACCOUNT,
      { id: 'm-7', provider: 'gmail' as const, label: '', partition: 'persist:mail-m-7' },
    ];
    const h = await harness(t, {
      prepare: async (dir) =>
        writeSettings(dir, { zoomLevel: 0, contentTheme: 'sisifo', accounts, activeAccount: 'gmail' }),
    });
    const guest = attach(h, 'persist:mail-m-7');
    guest.emit('did-stop-loading');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(
      h.sent.find(([channel]) => channel === 'gmail:themeHint'),
      ['gmail:themeHint', { id: 'm-7', compatible: false }],
    );
  });
});
