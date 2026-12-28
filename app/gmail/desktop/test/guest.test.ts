// Invitada de correo: navegación, ventanas nuevas, no leídos, notificaciones, teclas y zoom.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applySisifoTheme, guestShortcut, removeSisifoTheme, wireGuest } from '../src/guest.ts';
import type { GuestDeps, GuestShortcutInput } from '../src/guest.ts';
import { NOTIFICATION_CLICK_MARKER, NOTIFICATION_HOOK } from '../src/notification-hook.ts';
import { UNREAD_HOOK } from '../src/unread-hook.ts';
import { THEME_CSS, THEME_SCRIPT } from '../src/content-theme.ts';
import type { ContentTheme } from '../src/content-theme.ts';
import { FakeGuest, makeIpcMain, makeRuntime } from './support.ts';

function input(overrides: Partial<GuestShortcutInput>): GuestShortcutInput {
  return { type: 'keyDown', key: 'a', control: false, alt: false, ...overrides };
}

function setup(
  options: { zoom?: number; contentTheme?: ContentTheme; provider?: GuestDeps['provider']; url?: string } = {},
): {
  guest: FakeGuest;
  deps: GuestDeps;
  runtime: ReturnType<typeof makeRuntime>;
  unread: Array<number | null>;
  notifications: () => number;
  cycles: number[];
  saved: number[];
  zoom: () => number;
} {
  const { zoom = 0, contentTheme = 'google', provider = 'gmail' } = options;
  const runtime = makeRuntime(makeIpcMain().ipcMain);
  let zoomLevel = zoom;
  let themeCssKey: string | null = null;
  const saved: number[] = [];
  const unread: Array<number | null> = [];
  const cycles: number[] = [];
  let notificationClicks = 0;
  const deps: GuestDeps = {
    provider,
    onUnread: (count) => unread.push(count),
    onNotificationClick: () => {
      notificationClicks += 1;
    },
    onCycleAccount: (direction) => cycles.push(direction),
    openExternal: (url) => runtime.openExternal(url),
    writeClipboardText: (text) => runtime.writeClipboardText(text),
    popupMenu: (template, window) => runtime.popupMenu(template, window),
    getWindow: () => null,
    getZoomLevel: () => zoomLevel,
    saveZoomLevel: (level) => {
      zoomLevel = level;
      saved.push(level);
    },
    getContentTheme: () => contentTheme,
    getThemeCssKey: () => themeCssKey,
    setThemeCssKey: (key) => {
      themeCssKey = key;
    },
    sendThemeHint: () => {},
  };
  const guest = new FakeGuest();
  if (options.url !== undefined) guest.url = options.url;
  wireGuest(guest, deps);
  return {
    guest,
    deps,
    runtime,
    unread,
    notifications: () => notificationClicks,
    cycles,
    saved,
    zoom: () => zoomLevel,
  };
}

describe('guestShortcut', () => {
  it('reconoce recarga, zoom, atrás y cambio de cuenta', () => {
    assert.equal(guestShortcut(input({ key: 'F5' })), 'reload');
    assert.equal(guestShortcut(input({ key: 'r', control: true })), 'reload');
    assert.equal(guestShortcut(input({ key: 'R', control: true, shift: true })), 'hard-reload');
    assert.equal(guestShortcut(input({ key: 'F5', control: true })), 'hard-reload');
    assert.equal(guestShortcut(input({ key: '=', control: true })), 'zoom-in');
    assert.equal(guestShortcut(input({ key: '+', control: true, shift: true })), 'zoom-in');
    assert.equal(guestShortcut(input({ key: '-', control: true })), 'zoom-out');
    assert.equal(guestShortcut(input({ key: '0', control: true })), 'zoom-reset');
    assert.equal(guestShortcut(input({ key: 'ArrowLeft', alt: true })), 'back');
    assert.equal(guestShortcut(input({ key: 'Tab', control: true })), 'next-account');
    assert.equal(guestShortcut(input({ key: 'Tab', control: true, shift: true })), 'previous-account');
  });

  it('ignora teclas sin modificador y keyUp', () => {
    assert.equal(guestShortcut(input({ key: 'a' })), null);
    assert.equal(guestShortcut(input({ key: 'F5', type: 'keyUp' })), null);
    assert.equal(guestShortcut(input({ key: 'Tab' })), null);
  });
});

describe('wireGuest: navegación y ventanas', () => {
  it('siempre deniega ventanas nuevas y abre fuera las externas', () => {
    const { guest, runtime } = setup();
    assert.ok(guest.openHandler !== null);
    assert.deepEqual(guest.openHandler({ url: 'https://ejemplo.org/' }), { action: 'deny' });
    assert.deepEqual(guest.openHandler({ url: 'https://mail.google.com/mail/u/0/' }), { action: 'deny' });
    assert.deepEqual(guest.openHandler({ url: 'javascript:alert(1)' }), { action: 'deny' });
    assert.deepEqual(runtime.opened, ['https://ejemplo.org/', 'https://mail.google.com/mail/u/0/']);
  });

  it('deja pasar el inicio de sesión y cancela lo externo y lo bloqueado', () => {
    const { guest, runtime } = setup();
    const login = { prevented: false, preventDefault() { this.prevented = true; } };
    guest.emit('will-navigate', login, 'https://accounts.google.com/v3/signin');
    assert.equal(login.prevented, false);

    const externo = { prevented: false, preventDefault() { this.prevented = true; } };
    guest.emit('will-navigate', externo, 'https://ejemplo.org/');
    assert.equal(externo.prevented, true);
    assert.deepEqual(runtime.opened, ['https://ejemplo.org/']);

    const bloqueado = { prevented: false, preventDefault() { this.prevented = true; } };
    guest.emit('will-navigate', bloqueado, 'javascript:x');
    assert.equal(bloqueado.prevented, true);
    assert.deepEqual(runtime.opened, ['https://ejemplo.org/']);
  });

  it('con proveedor de empresa deja pasar el SSO desde su inicio de sesión', () => {
    const login = setup({ provider: 'office', url: 'https://login.microsoftonline.com/common' });
    const sso = { prevented: false, preventDefault() { this.prevented = true; } };
    login.guest.emit('will-navigate', sso, 'https://adfs.empresa.com/login');
    assert.equal(sso.prevented, false);

    const mail = setup({ provider: 'office', url: 'https://outlook.office.com/mail/' });
    const fuera = { prevented: false, preventDefault() { this.prevented = true; } };
    mail.guest.emit('will-navigate', fuera, 'https://adfs.empresa.com/login');
    assert.equal(fuera.prevented, true);
    assert.deepEqual(mail.runtime.opened, ['https://adfs.empresa.com/login']);
  });
});

describe('wireGuest: no leídos, inicio de sesión y notificaciones', () => {
  it('actualiza los no leídos con el título, no repite el mismo estado y lo limpia al volver al login', () => {
    const { guest, unread } = setup();
    guest.emit('page-title-updated', {}, 'Recibidos (3) - a@b.c - Gmail');
    assert.deepEqual(unread, [3]);

    guest.emit('page-title-updated', {}, 'Enviados - a@b.c - Gmail');
    assert.deepEqual(unread, [3]);

    guest.emit('did-navigate', {}, 'https://accounts.google.com/v3/signin');
    assert.deepEqual(unread, [3, null]);
  });

  it('el guion de no leídos manda sobre el título hasta navegar y valida el mensaje', () => {
    const { guest, unread } = setup();
    guest.emit('page-title-updated', {}, 'Recibidos (3) - a@b.c - Gmail');
    guest.emit('console-message', { message: '__sisifo_unread__:0', frame: { parent: null } });
    assert.deepEqual(unread, [3, 0]);

    guest.emit('page-title-updated', {}, 'Asunto abierto - a@b.c - Gmail');
    guest.emit('page-title-updated', {}, 'Recibidos (6) - a@b.c - Gmail');
    assert.deepEqual(unread, [3, 0]);

    guest.emit('console-message', { message: '__sisifo_unread__:12345678' });
    guest.emit('console-message', { message: '__sisifo_unread__:-1' });
    guest.emit('console-message', { message: '__sisifo_unread__:abc' });
    assert.deepEqual(unread, [3, 0]);

    guest.emit('did-navigate', {}, 'https://mail.google.com/mail/u/0/#inbox');
    guest.emit('page-title-updated', {}, 'Recibidos (4) - a@b.c - Gmail');
    assert.deepEqual(unread, [3, 0, 4]);
  });

  it('en otros proveedores lee el recuento con su formato de título', () => {
    const { guest, unread } = setup({ provider: 'outlook' });
    guest.emit('page-title-updated', {}, '(5) Bandeja de entrada - a@b.c');
    assert.deepEqual(unread, [5]);
  });

  it('la marca de no leídos solo vale de Gmail, en página de correo y en el marco principal', () => {
    const main = { parent: null };
    const gmail = setup();
    gmail.guest.emit('console-message', { message: '__sisifo_unread__:4', frame: main });
    assert.deepEqual(gmail.unread, [4]);
    gmail.guest.emit('console-message', { message: '__sisifo_unread__:5', frame: { parent: {} } });
    gmail.guest.emit('console-message', { message: '__sisifo_unread__:6' });
    assert.deepEqual(gmail.unread, [4]);

    gmail.guest.url = 'https://accounts.google.com/v3/signin';
    gmail.guest.emit('console-message', { message: '__sisifo_unread__:7', frame: main });
    assert.deepEqual(gmail.unread, [4]);

    const outlook = setup({ provider: 'outlook', url: 'https://outlook.live.com/mail/0/' });
    outlook.guest.emit('console-message', { message: '__sisifo_unread__:8', frame: main });
    assert.deepEqual(outlook.unread, []);
  });

  it('trae Sísifo al frente solo con el marcador de notificación', () => {
    const { guest, notifications } = setup();
    guest.emit('console-message', { message: NOTIFICATION_CLICK_MARKER });
    assert.equal(notifications(), 1);
    guest.emit('console-message', { message: 'otra cosa' });
    assert.equal(notifications(), 1);
  });

  it('en dom-ready inyecta avisos, el guion de no leídos y reaplica el zoom', () => {
    const { guest } = setup({ zoom: 1.5 });
    guest.emit('dom-ready');
    assert.ok(guest.scripts.includes(NOTIFICATION_HOOK));
    assert.ok(guest.scripts.includes(UNREAD_HOOK));
    assert.deepEqual(guest.zoomLevels, [1.5]);
  });

  it('con tema Sísifo aplica hoja y guion solo en mail.google.com y solo gmail', () => {
    const themed = setup({ contentTheme: 'sisifo' });
    themed.guest.emit('dom-ready');
    assert.deepEqual(themed.guest.inserted, [THEME_CSS]);
    assert.ok(themed.guest.scripts.includes(THEME_SCRIPT));

    const login = setup({ contentTheme: 'sisifo', url: 'https://accounts.google.com/v3/signin' });
    login.guest.emit('dom-ready');
    assert.deepEqual(login.guest.inserted, []);
    assert.equal(login.guest.scripts.includes(THEME_SCRIPT), false);
    assert.equal(login.guest.scripts.includes(UNREAD_HOOK), false);

    const outlook = setup({ contentTheme: 'sisifo', provider: 'outlook', url: 'https://outlook.live.com/mail/0/' });
    outlook.guest.emit('dom-ready');
    assert.deepEqual(outlook.guest.inserted, []);
    assert.equal(outlook.guest.scripts.includes(UNREAD_HOOK), false);
  });

  it('no reinserta la hoja si ya hay clave y la quita con esa clave', async () => {
    const { guest, deps } = setup({ contentTheme: 'sisifo' });
    applySisifoTheme(guest, deps);
    await new Promise((resolve) => setTimeout(resolve, 0));
    applySisifoTheme(guest, deps);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(guest.inserted.length, 1);

    removeSisifoTheme(guest, deps.getThemeCssKey(), deps);
    assert.deepEqual(guest.removed, ['css-0']);
  });
});

describe('wireGuest: teclas, zoom y menú contextual', () => {
  it('ejecuta los atajos reconocidos y previene el evento', () => {
    const { guest, cycles } = setup();
    guest.canGoBackValue = true;
    const fire = (key: string, extra: Partial<GuestShortcutInput> = {}): boolean => {
      const event = { prevented: false, preventDefault() { this.prevented = true; } };
      guest.emit('before-input-event', event, input({ key, ...extra }));
      return event.prevented;
    };
    assert.equal(fire('F5'), true);
    assert.equal(fire('r', { control: true, shift: true }), true);
    assert.equal(fire('ArrowLeft', { alt: true }), true);
    assert.equal(fire('Tab', { control: true }), true);
    assert.equal(fire('Tab', { control: true, shift: true }), true);
    assert.equal(fire('a'), false);
    assert.deepEqual(guest.calls, ['reload', 'hard-reload', 'back']);
    assert.deepEqual(cycles, [1, -1]);
  });

  it('el zoom respeta los límites y se guarda', () => {
    const zoomIn = setup();
    zoomIn.guest.emit('before-input-event', { preventDefault() {} }, input({ key: '=', control: true }));
    assert.deepEqual(zoomIn.guest.zoomLevels, [0.5]);
    assert.deepEqual(zoomIn.saved, [0.5]);

    const top = setup({ zoom: 4 });
    top.guest.emit('before-input-event', { preventDefault() {} }, input({ key: '=', control: true }));
    assert.deepEqual(top.guest.zoomLevels, [4]);
    assert.equal(top.zoom(), 4);

    const wheel = setup();
    wheel.guest.emit('zoom-changed', {}, 'out');
    assert.deepEqual(wheel.guest.zoomLevels, [-0.5]);
  });

  it('abre el menú contextual con las entradas del enlace', () => {
    const { guest, runtime } = setup();
    guest.emit('context-menu', {}, {
      misspelledWord: '',
      dictionarySuggestions: [],
      linkURL: 'https://ejemplo.org/',
      mediaType: 'none',
      srcURL: '',
      hasImageContents: false,
      isEditable: false,
      selectionText: '',
      editFlags: {
        canUndo: false,
        canRedo: false,
        canCut: false,
        canCopy: false,
        canPaste: false,
        canSelectAll: false,
      },
      x: 0,
      y: 0,
    });
    assert.equal(runtime.menus.length, 1);
    assert.deepEqual(runtime.menus[0]?.labels, ['Abrir enlace en el navegador', 'Copiar dirección del enlace']);
  });
});
