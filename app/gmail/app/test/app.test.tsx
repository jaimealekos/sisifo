// Criterios 3 a 9 del contrato.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App.tsx';
import type { GmailApi } from '../src/platform.ts';
import { account, download, init, makeApi, type FakeApi } from './support.ts';
import { OFFLINE_RETRY_MS } from '../src/view-state.ts';

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  cleanup();
  delete (window as { gmail?: GmailApi }).gmail;
  window.matchMedia = originalMatchMedia;
});

interface FakeColorScheme {
  /** Cambia el modo y avisa a los suscriptores de `prefers-color-scheme`. */
  setPrefersDark(dark: boolean): void;
}

/** Sustituye `matchMedia` por un modo de color controlable. */
function fakeColorScheme(initialDark: boolean): FakeColorScheme {
  let dark = initialDark;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-color-scheme: dark') ? dark : !dark,
    media: query,
    onchange: null,
    addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    },
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => true,
  })) as typeof window.matchMedia;
  return {
    setPrefersDark(next) {
      dark = next;
      for (const listener of listeners) listener({ matches: next } as MediaQueryListEvent);
    },
  };
}

function renderApp(fake: FakeApi): HTMLElement {
  window.gmail = fake.api;
  return render(<App />).container;
}

/** El nodo aparece antes de que `GuestView` enganche sus oyentes: se espera a los efectos. */
async function flushEffects(): Promise<void> {
  await act(async () => {});
}

async function waitWebview(container: HTMLElement): Promise<HTMLWebViewElement> {
  let element: HTMLWebViewElement | null = null;
  await waitFor(() => {
    element = container.querySelector('webview');
    assert.ok(element !== null, 'no se creó la invitada');
  });
  await flushEffects();
  return element as unknown as HTMLWebViewElement;
}

function prepare(element: HTMLWebViewElement): void {
  element.canGoBack = () => false;
  element.canGoForward = () => false;
  element.goBack = () => undefined;
  element.goForward = () => undefined;
  element.reload = () => undefined;
  element.loadURL = () => undefined;
  element.focus = () => undefined;
  element.getURL = () => '';
}

function emit(element: HTMLElement, type: string, properties: Record<string, unknown> = {}): void {
  const event = new Event(type);
  Object.assign(event, properties);
  act(() => {
    element.dispatchEvent(event);
  });
}

test('tras init hay una webview con la partición y la URL inicial, y el título dice Gmail', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);

  assert.equal(fake.initCalls, 1);
  assert.equal(element.getAttribute('partition'), 'persist:gmail');
  assert.equal(element.getAttribute('src'), init().accounts[0]!.home);
  assert.ok(screen.getByText('Gmail'));
});

test('la cabecera sigue el modo de color de Sísifo y reacciona a sus cambios', async () => {
  const scheme = fakeColorScheme(false);
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  assert.ok(document.body.classList.contains('theme-light'), 'falta theme-light en body');
  assert.ok(!document.body.classList.contains('theme-dark'), 'sobra theme-dark en body');

  act(() => scheme.setPrefersDark(true));
  await waitFor(() => assert.ok(document.body.classList.contains('theme-dark')));
  assert.ok(!document.body.classList.contains('theme-light'), 'sobra theme-light en body');
});

test('did-fail-load sin conexión muestra el panel y «Reintentar» recarga la invitada', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);
  prepare(element);
  const urls: string[] = [];
  element.loadURL = (url) => urls.push(url);

  emit(element, 'dom-ready');
  emit(element, 'did-fail-load', { errorCode: -106, errorDescription: 'Sin conexión', isMainFrame: true });

  assert.ok(await screen.findByText('Sin conexión'));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  await waitFor(() => assert.deepEqual(urls, [init().accounts[0]!.home]));
  await waitFor(() => assert.equal(screen.queryByText('Sin conexión'), null));
});

test('render-process-gone muestra «Gmail se ha cerrado inesperadamente»', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);

  emit(element, 'render-process-gone', { details: { reason: 'crashed' } });

  assert.ok(await screen.findByText('Gmail se ha cerrado inesperadamente'));
});

test('onCommand compose antes de dom-ready se ejecuta al llegar dom-ready', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);
  prepare(element);
  const urls: string[] = [];
  element.loadURL = (url) => urls.push(url);

  fake.emitCommand('compose');
  assert.deepEqual(urls, []);

  emit(element, 'dom-ready');
  await waitFor(() => assert.deepEqual(urls, [init().accounts[0]!.compose ?? '']));
});

test('progressing muestra «Descargando…» y completed permite abrir y mostrar en carpeta', async () => {
  const fake = makeApi();
  renderApp(fake);
  await screen.findByText('Gmail');

  fake.emitDownload(download({ id: 'd7', fileName: 'a.pdf', state: 'progressing' }));

  assert.ok(await screen.findByText('Descargando…'));
  assert.ok(screen.getByText('a.pdf'));
  assert.equal(screen.queryByRole('button', { name: 'Abrir' }), null);
  assert.equal(screen.queryByRole('button', { name: 'Mostrar en carpeta' }), null);

  fake.emitDownload(download({ id: 'd7', fileName: 'a.pdf', state: 'completed' }));

  assert.ok(await screen.findByText('Descargado'));
  assert.equal(screen.queryByText('Descargando…'), null);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
  await waitFor(() => assert.deepEqual(fake.openDownloadCalls, ['d7']));
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar en carpeta' }));
  await waitFor(() => assert.deepEqual(fake.showDownloadCalls, ['d7']));
});

test('«Descargando…» no se oculta solo y el aviso terminado se oculta a los 15 s', async (t) => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });

  act(() => fake.emitDownload(download({ id: 'd8', fileName: 'a.pdf', state: 'progressing' })));
  assert.ok(screen.getByText('Descargando…'));
  act(() => t.mock.timers.tick(60_000));
  assert.ok(screen.getByText('Descargando…'));

  act(() => fake.emitDownload(download({ id: 'd8', fileName: 'a.pdf', state: 'completed' })));
  assert.ok(screen.getByText('Descargado'));
  act(() => t.mock.timers.tick(14_999));
  assert.ok(screen.getByText('Descargado'));
  act(() => t.mock.timers.tick(1));
  assert.equal(screen.queryByText('Descargado'), null);
  t.mock.timers.reset();
});

test('el puntero encima del aviso detiene la cuenta de cierre', async (t) => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });

  act(() => fake.emitDownload(download({ id: 'd9', fileName: 'a.pdf', state: 'completed' })));
  const toast = screen.getByRole('status');
  fireEvent.pointerEnter(toast);
  act(() => t.mock.timers.tick(20_000));
  assert.ok(screen.getByText('Descargado'));

  fireEvent.pointerLeave(toast);
  act(() => t.mock.timers.tick(15_000));
  assert.equal(screen.queryByText('Descargado'), null);
  t.mock.timers.reset();
});

test('la pausa conserva el tiempo que quedaba', async (t) => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });

  act(() => fake.emitDownload(download({ id: 'd10', fileName: 'a.pdf', state: 'completed' })));
  act(() => t.mock.timers.tick(10_000));
  const toast = screen.getByRole('status');
  fireEvent.pointerEnter(toast);
  act(() => t.mock.timers.tick(20_000));
  fireEvent.pointerLeave(toast);
  act(() => t.mock.timers.tick(4_999));
  assert.ok(screen.getByText('Descargado'));
  act(() => t.mock.timers.tick(1));
  assert.equal(screen.queryByText('Descargado'), null);
  t.mock.timers.reset();
});

test('cancelled quita «Descargando…» de su descarga y no el aviso de otra', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);

  act(() => fake.emitDownload(download({ id: 'd11', fileName: 'a.pdf', state: 'progressing' })));
  assert.ok(screen.getByText('Descargando…'));
  act(() => fake.emitDownload(download({ id: 'd11', fileName: 'a.pdf', state: 'cancelled' })));
  assert.equal(screen.queryByText('Descargando…'), null);

  act(() => fake.emitDownload(download({ id: 'd13', fileName: 'b.pdf', state: 'progressing' })));
  act(() => fake.emitDownload(download({ id: 'd12', fileName: 'a.pdf', state: 'cancelled' })));
  assert.ok(screen.getByText('Descargando…'));
});

test('interrupted avisa sin botones y se oculta a los 15 s; un aviso nuevo empieza de cero', async (t) => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });

  act(() => fake.emitDownload(download({ id: 'd14', fileName: 'a.pdf', state: 'interrupted' })));
  assert.ok(screen.getByText('No se pudo descargar'));
  assert.equal(screen.queryByText('Abrir'), null);
  act(() => t.mock.timers.tick(10_000));
  act(() => fake.emitDownload(download({ id: 'd15', fileName: 'b.pdf', state: 'completed' })));
  act(() => t.mock.timers.tick(14_999));
  assert.ok(screen.getByText('Descargado'));
  act(() => t.mock.timers.tick(1));
  assert.equal(screen.queryByText('Descargado'), null);
  t.mock.timers.reset();
});

test('«Cerrar sesión y borrar datos…» confirma, limpia y recarga la bandeja', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);
  prepare(element);
  const urls: string[] = [];
  element.loadURL = (url) => urls.push(url);
  emit(element, 'dom-ready');

  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(screen.getByRole('menuitem', { name: /Cerrar sesión y borrar datos/ }));

  assert.ok(await screen.findByText('¿Cerrar la sesión de Gmail?'));
  fake.holdClearSession(true);
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

  assert.deepEqual(fake.clearSessionCalls, ['gmail']);
  assert.deepEqual(urls, []);

  fake.releaseClearSession();
  await waitFor(() => assert.deepEqual(urls, [init().accounts[0]!.home]));
});

test('los controles de ventana llaman a windowControl y Atrás está deshabilitado sin historial', async () => {
  const fake = makeApi();
  renderApp(fake);
  await waitWebview(document.body);

  const back = screen.getByRole('button', { name: 'Atrás' }) as HTMLButtonElement;
  assert.equal(back.disabled, true);

  fireEvent.click(screen.getByRole('button', { name: 'Minimizar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Maximizar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

  assert.deepEqual(fake.windowCalls, ['minimize', 'maximize', 'close']);
});

test('did-navigate antes de dom-ready no llama a canGoBack y conserva la URL', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);
  element.canGoBack = () => {
    throw new Error('canGoBack antes de dom-ready');
  };
  element.canGoForward = () => {
    throw new Error('canGoForward antes de dom-ready');
  };

  emit(element, 'did-navigate', { url: 'https://mail.google.com/mail/u/0/#inbox' });
  prepare(element);
  const urls: string[] = [];
  element.loadURL = (url) => urls.push(url);
  emit(element, 'dom-ready');
  emit(element, 'did-fail-load', { errorCode: -106, errorDescription: 'Sin conexión', isMainFrame: true });

  fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
  await waitFor(() => assert.deepEqual(urls, ['https://mail.google.com/mail/u/0/#inbox']));
});

test('«online» con el panel sin conexión reintenta la carga', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);
  prepare(element);
  const urls: string[] = [];
  element.loadURL = (url) => urls.push(url);
  emit(element, 'dom-ready');
  emit(element, 'did-fail-load', { errorCode: -106, errorDescription: 'Sin conexión', isMainFrame: true });
  await screen.findByText('Sin conexión');

  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await waitFor(() => assert.deepEqual(urls, [init().accounts[0]!.home]));
});

test('OFFLINE_RETRY_MS reintenta solo mientras siga sin conexión', async (t) => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);
  prepare(element);
  const urls: string[] = [];
  element.loadURL = (url) => urls.push(url);
  t.mock.timers.enable({ apis: ['setInterval'] });

  emit(element, 'dom-ready');
  emit(element, 'did-fail-load', { errorCode: -106, errorDescription: 'Sin conexión', isMainFrame: true });
  assert.ok(screen.getByText('Sin conexión'));

  act(() => {
    t.mock.timers.tick(OFFLINE_RETRY_MS);
  });
  assert.deepEqual(urls, [init().accounts[0]!.home]);

  act(() => {
    t.mock.timers.tick(OFFLINE_RETRY_MS);
  });
  assert.deepEqual(urls, [init().accounts[0]!.home]);
  t.mock.timers.reset();
});

test('con la fase ready, el foco de la ventana enfoca la invitada', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);
  prepare(element);
  let focused = 0;
  element.focus = () => {
    focused += 1;
  };
  emit(element, 'dom-ready');
  emit(element, 'did-stop-loading');

  act(() => {
    window.dispatchEvent(new Event('focus'));
  });
  assert.equal(focused, 1);
});

test('si init falla se ve el panel y «Reintentar» vuelve a llamar a init', async () => {
  const fake = makeApi();
  fake.setInitError('No arranca Gmail');
  const container = renderApp(fake);

  assert.ok(await screen.findByText('No arranca Gmail'));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

  await waitWebview(container);
  assert.equal(fake.initCalls, 2);
});

test('el rechazo de clearSession se muestra en un aviso', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  fake.setClearSessionError('No se pudo borrar la sesión');
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(screen.getByRole('menuitem', { name: /Cerrar sesión y borrar datos/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));

  assert.ok(await screen.findByText('No se pudo borrar la sesión'));
});

test('el rechazo de openExternal se muestra en un aviso', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  fake.setOpenExternalError('No se pudo abrir el navegador');
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Abrir en el navegador' }));

  assert.ok(await screen.findByText('No se pudo abrir el navegador'));
});

test('el rechazo de showDownload se muestra en un aviso', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  fake.setShowDownloadError('No se pudo mostrar la descarga');
  fake.emitDownload(download({ id: 'd9', fileName: 'a.pdf', state: 'completed' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Mostrar en carpeta' }));

  assert.ok(await screen.findByText('No se pudo mostrar la descarga'));
});

test('el rechazo de openDownload se muestra en un aviso', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  fake.setOpenDownloadError('No se pudo abrir «a.pdf»: sin programa asociado');
  fake.emitDownload(download({ id: 'd9', fileName: 'a.pdf', state: 'completed' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir' }));

  assert.ok(await screen.findByText('No se pudo abrir «a.pdf»: sin programa asociado'));
});

test('al desmontar se anulan las suscripciones de eventos', async () => {
  const fake = makeApi();
  window.gmail = fake.api;
  const view = render(<App />);
  await waitWebview(view.container);

  view.unmount();
  assert.deepEqual(fake.unsubscribed, {
    command: 1,
    maximized: 1,
    download: 1,
    themeHint: 1,
    unread: 1,
    showAccount: 1,
  });
});

test('la invitada lleva el atributo allowpopups', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);

  assert.ok(element.hasAttribute('allowpopups'));
});

test('el menú muestra los dos temas con el activo marcado', async () => {
  fakeColorScheme(true);
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);

  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  const sisifo = screen.getByRole('menuitemcheckbox', { name: 'Tema de Sísifo' });
  const google = screen.getByRole('menuitemcheckbox', { name: 'Tema de Google' });
  assert.equal(sisifo.getAttribute('aria-checked'), 'true');
  assert.equal(google.getAttribute('aria-checked'), 'false');
});

test('elegir «Tema de Google» llama a setContentTheme y actualiza el estado', async () => {
  fakeColorScheme(true);
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);

  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Tema de Google' }));

  await waitFor(() => assert.deepEqual(fake.setContentThemeCalls, ['google']));
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  const google = await screen.findByRole('menuitemcheckbox', { name: 'Tema de Google' });
  assert.equal(google.getAttribute('aria-checked'), 'true');
});

test('en modo claro el menú oculta los temas y avisa de los colores de Google', async () => {
  fakeColorScheme(false);
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);

  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  assert.equal(screen.queryByRole('menuitemcheckbox', { name: 'Tema de Sísifo' }), null);
  assert.equal(screen.queryByRole('menuitemcheckbox', { name: 'Tema de Google' }), null);
  assert.ok(screen.getByRole('menuitem', { name: 'En modo claro, Gmail usa sus colores normales' }));
});

test('onThemeHint incompatible en modo claro no muestra el aviso', async () => {
  fakeColorScheme(false);
  const fake = makeApi(init({ contentTheme: 'sisifo' }));
  const container = renderApp(fake);
  await waitWebview(container);

  act(() => fake.emitThemeHint({ id: 'gmail', compatible: false }));
  assert.equal(screen.queryByText(/El tema de Sísifo necesita el tema oscuro de Google/), null);
});

test('onThemeHint incompatible con tema Sísifo muestra el aviso una vez', async () => {
  fakeColorScheme(true);
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);

  act(() => fake.emitThemeHint({ id: 'gmail', compatible: false }));
  assert.ok(await screen.findByText(/El tema de Sísifo necesita el tema oscuro de Google/));

  act(() => fake.emitThemeHint({ id: 'gmail', compatible: false }));
  assert.equal(screen.getAllByText(/El tema de Sísifo necesita el tema oscuro de Google/).length, 1);
});

test('onThemeHint incompatible con tema Google no muestra el aviso', async () => {
  fakeColorScheme(true);
  const fake = makeApi(init({ contentTheme: 'google' }));
  const container = renderApp(fake);
  await waitWebview(container);

  act(() => fake.emitThemeHint({ id: 'gmail', compatible: false }));
  assert.equal(screen.queryByText(/El tema de Sísifo necesita el tema oscuro de Google/), null);
});

async function waitWebviews(container: HTMLElement, count: number): Promise<HTMLWebViewElement[]> {
  await waitFor(() => assert.equal(container.querySelectorAll('webview').length, count));
  await flushEffects();
  return [...container.querySelectorAll('webview')] as unknown as HTMLWebViewElement[];
}

test('criterio 7: añadir una segunda cuenta no desmonta la primera webview', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const first = await waitWebview(container);

  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cuentas de correo…' }));
  assert.ok(await screen.findByText('Cuentas de correo'));
  fireEvent.click(screen.getByRole('button', { name: 'Añadir cuenta' }));
  fireEvent.click(await screen.findByRole('button', { name: /Outlook/ }));

  const webviews = await waitWebviews(container, 2);
  assert.equal(webviews[0], first);
  assert.equal(first.getAttribute('data-active'), 'false');
  assert.equal(webviews[1]?.getAttribute('data-active'), 'true');
  assert.equal(first.getAttribute('partition'), 'persist:gmail');
  assert.deepEqual(fake.addAccountCalls, ['outlook']);
  await waitFor(() => assert.equal(screen.queryByRole('dialog'), null));
  assert.ok(screen.getByRole('tablist'));
});

test('sin cuentas muestra «Elige tu correo» con los proveedores y añade al elegir', async () => {
  const fake = makeApi(init({ accounts: [], activeAccount: null }));
  const container = renderApp(fake);

  assert.ok(await screen.findByText('Elige tu correo'));
  assert.ok(
    screen.getByText(
      'Se abre su web e inicias sesión en ella; Sísifo no ve ni guarda tu contraseña.',
    ),
  );
  const options = screen.getAllByRole('button').filter((button) => button.classList.contains('provider-option'));
  assert.equal(options.length, 5);
  for (const name of ['Gmail', 'Outlook', 'Microsoft 365', 'Proton Mail', 'Fastmail']) {
    assert.ok(options.some((button) => button.textContent?.includes(name)));
  }

  fireEvent.click(screen.getByRole('button', { name: /Proton Mail/ }));
  const [webview] = await waitWebviews(container, 1);
  assert.deepEqual(fake.addAccountCalls, ['proton']);
  assert.equal(webview?.hasAttribute('allowpopups'), true);
  assert.match(webview?.getAttribute('partition') ?? '', /^persist:mail-m-/);
  assert.equal(screen.queryByText('Elige tu correo'), null);
});

test('con varias cuentas muestra pestañas con no leídos y cambia con clic, flechas y Ctrl+Tab', async () => {
  const fake = makeApi(
    init({
      accounts: [
        account({ id: 'gmail', provider: 'gmail' }),
        account({ id: 'm-1', provider: 'outlook', label: 'Trabajo' }),
      ],
      activeAccount: 'gmail',
    }),
  );
  const container = renderApp(fake);
  await waitWebviews(container, 2);

  const tablist = screen.getByRole('tablist');
  const tabs = screen.getAllByRole('tab');
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0]?.getAttribute('aria-selected'), 'true');
  assert.equal(tabs[1]?.textContent, 'Trabajo');

  act(() => fake.emitUnread({ id: 'gmail', count: 3 }));
  act(() => fake.emitUnread({ id: 'm-1', count: 2 }));
  await waitFor(() => assert.ok(tabs[0]?.textContent?.includes('3')));
  assert.ok(tabs[1]?.textContent?.includes('2'));

  fireEvent.click(tabs[1]!);
  await waitFor(() => assert.deepEqual(fake.setActiveAccountCalls, ['m-1']));
  await waitFor(() => assert.equal(screen.getAllByRole('tab')[1]?.getAttribute('aria-selected'), 'true'));

  fireEvent.keyDown(tablist, { key: 'ArrowLeft' });
  await waitFor(() => assert.deepEqual(fake.setActiveAccountCalls, ['m-1', 'gmail']));

  fireEvent.keyDown(window, { key: 'Tab', ctrlKey: true });
  await waitFor(() => assert.deepEqual(fake.setActiveAccountCalls, ['m-1', 'gmail', 'm-1']));
});

test('con una cuenta la cabecera usa el contador del proceso principal y no el título', async () => {
  const fake = makeApi(init({ accounts: [account({ id: 'm-1', provider: 'outlook' })], activeAccount: 'm-1' }));
  const container = renderApp(fake);
  const element = await waitWebview(container);
  assert.ok(screen.getByText('Outlook'));
  assert.equal(screen.queryByText(/sin leer/), null);

  act(() => fake.emitUnread({ id: 'm-1', count: 4 }));
  assert.ok(await screen.findByText('4 sin leer'));

  emit(element, 'page-title-updated', { title: 'Recibidos (9) - a@b.c' });
  assert.equal(screen.queryByText('9 sin leer'), null);
  assert.ok(screen.getByText('4 sin leer'));

  act(() => fake.emitUnread({ id: 'm-1', count: 0 }));
  await waitFor(() => assert.equal(screen.queryByText(/sin leer/), null));
});

test('el menú adapta redactar, temas y borrar sesión a la cuenta activa', async () => {
  const fake = makeApi(
    init({
      accounts: [
        account({ id: 'm-1', provider: 'proton', label: 'Cifrado' }),
        account({ id: 'm-2', provider: 'outlook', label: 'Personal' }),
        account({ id: 'gmail', provider: 'gmail' }),
      ],
      activeAccount: 'm-1',
    }),
  );
  fakeColorScheme(true);
  renderApp(fake);
  await waitFor(() => assert.equal(document.querySelectorAll('webview').length, 3));

  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  assert.ok(screen.getByRole('menuitem', { name: 'Cuentas de correo…' }));
  assert.equal(screen.queryByRole('menuitem', { name: 'Redactar correo' }), null);
  assert.equal(screen.queryByRole('menuitemcheckbox', { name: 'Tema de Sísifo' }), null);
  assert.ok(screen.getByRole('menuitem', { name: /borrar datos de Cifrado/ }));
  fireEvent.keyDown(document, { key: 'Escape' });
});

test('el diálogo de cuentas renombra al salir o con Intro, confirma al quitar y limita a seis', async () => {
  const fake = makeApi(
    init({
      accounts: [account({ id: 'gmail', provider: 'gmail', label: 'Casa' })],
      activeAccount: 'gmail',
    }),
  );
  renderApp(fake);
  await waitWebview(document.body);
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cuentas de correo…' }));

  const field = await screen.findByLabelText('Nombre');
  fireEvent.change(field, { target: { value: '  Trabajo  ' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => assert.deepEqual(fake.renameAccountCalls, [{ id: 'gmail', label: 'Trabajo' }]));

  fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
  assert.ok(await screen.findByText('Se cerrará la sesión en Sísifo. Tus correos no se borran.'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  assert.equal(screen.queryByText('Se cerrará la sesión en Sísifo. Tus correos no se borran.'), null);
  fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Quitar' }));
  await waitFor(() => assert.deepEqual(fake.removeAccountCalls, ['gmail']));
});

test('con seis cuentas «Añadir cuenta» está desactivado y explica el máximo', async () => {
  const accounts = Array.from({ length: 6 }, (_, index) =>
    account({ id: index === 0 ? 'gmail' : `m-${index}`, provider: index === 0 ? 'gmail' : 'outlook' }),
  );
  const fake = makeApi(init({ accounts, activeAccount: 'gmail' }));
  renderApp(fake);
  await waitFor(() => assert.equal(document.querySelectorAll('webview').length, 6));
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cuentas de correo…' }));

  const add = (await screen.findByRole('button', { name: 'Añadir cuenta' })) as HTMLButtonElement;
  assert.equal(add.disabled, true);
  assert.ok(screen.getByText('Ya hay 6 cuentas, que es el máximo.'));
});

test('showAccount cambia la cuenta activa y las órdenes accounts abren el diálogo', async () => {
  const fake = makeApi(
    init({
      accounts: [
        account({ id: 'gmail', provider: 'gmail' }),
        account({ id: 'm-1', provider: 'outlook' }),
      ],
      activeAccount: 'gmail',
    }),
  );
  const container = renderApp(fake);
  const webviews = await waitWebviews(container, 2);
  assert.equal(webviews[0]?.getAttribute('data-active'), 'true');

  act(() => fake.emitShowAccount('m-1'));
  await waitFor(() => assert.equal(webviews[0]?.getAttribute('data-active'), 'false'));
  await waitFor(() => assert.equal(webviews[1]?.getAttribute('data-active'), 'true'));
  assert.deepEqual(fake.setActiveAccountCalls, []);

  act(() => fake.emitCommand('accounts'));
  assert.ok(await screen.findByRole('dialog'));
  assert.ok(screen.getByText('Cuentas de correo'));
});

test('los textos de estado usan el proveedor activo y el aviso de tema solo sale en Gmail', async () => {
  fakeColorScheme(true);
  const fake = makeApi(
    init({
      accounts: [account({ id: 'm-1', provider: 'outlook' })],
      activeAccount: 'm-1',
    }),
  );
  const container = renderApp(fake);
  const element = await waitWebview(container);
  prepare(element);
  emit(element, 'dom-ready');
  emit(element, 'did-fail-load', { errorCode: -310, errorDescription: 'Fallo', isMainFrame: true });
  assert.ok(await screen.findByText('No se pudo abrir Outlook'));

  act(() => fake.emitThemeHint({ id: 'gmail', compatible: false }));
  assert.equal(screen.queryByText(/El tema de Sísifo necesita el tema oscuro de Google/), null);
});

test('«Redactar» del menú solo aparece si la cuenta activa tiene compose', async () => {
  const fake = makeApi(
    init({
      accounts: [account({ id: 'm-1', provider: 'proton' })],
      activeAccount: 'm-1',
    }),
  );
  renderApp(fake);
  await waitWebview(document.body);
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  assert.equal(screen.queryByRole('menuitem', { name: 'Redactar correo' }), null);
  assert.ok(screen.getByRole('menuitem', { name: 'Cuentas de correo…' }));
  assert.ok(screen.getByRole('menuitem', { name: /borrar datos de Proton Mail/ }));
});

test('el comando compose carga la URL de redacción de la cuenta activa', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);
  prepare(element);
  const urls: string[] = [];
  element.loadURL = (url) => urls.push(url);
  emit(element, 'dom-ready');

  act(() => fake.emitCommand('compose'));
  await waitFor(() => assert.deepEqual(urls, [init().accounts[0]!.compose]));
});

test('un mailto espera a la invitada y carga su redacción; un aviso se enseña', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  const element = await waitWebview(container);
  prepare(element);
  const urls: string[] = [];
  element.loadURL = (url) => urls.push(url);
  const url = 'https://mail.google.com/mail/u/0/?view=cm&fs=1&to=ana%40example.com';

  act(() => fake.emitCommand({ kind: 'compose-to', account: init().accounts[0]!.id, url }));
  assert.deepEqual(urls, []);
  emit(element, 'dom-ready');
  await waitFor(() => assert.deepEqual(urls, [url]));

  act(() => fake.emitCommand({ kind: 'notice', text: 'Dirección copiada' }));
  assert.ok(await screen.findByText('Dirección copiada'));
});

test('si falla guardar al añadir, el error se ve en el selector y no se duplica', async () => {
  const fake = makeApi(init({ accounts: [], activeAccount: null }));
  fake.setAddAccountError('No se pudo guardar la cuenta');
  renderApp(fake);
  await screen.findByText('Elige tu correo');
  fireEvent.click(screen.getByRole('button', { name: /Proton Mail/ }));
  const message = await screen.findByText('No se pudo guardar la cuenta');
  assert.ok(message.closest('.provider-picker'));
  assert.equal(screen.getAllByText('No se pudo guardar la cuenta').length, 1);
  assert.deepEqual(fake.addAccountCalls, ['proton']);
  assert.equal(screen.getByText('Elige tu correo').closest('.provider-picker') !== null, true);
});

test('si falla guardar al añadir desde el diálogo, el error se ve dentro y el diálogo sigue', async () => {
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cuentas de correo…' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Añadir cuenta' }));
  fake.setAddAccountError('No se pudo guardar la cuenta');
  fireEvent.click(await screen.findByRole('button', { name: /Outlook/ }));
  const dialog = await screen.findByRole('dialog');
  assert.ok(await within(dialog).findByText('No se pudo guardar la cuenta'));
  assert.equal(screen.getAllByText('No se pudo guardar la cuenta').length, 1);
  assert.deepEqual(fake.addAccountCalls, ['outlook']);
  assert.ok(screen.getByRole('dialog'));
});

test('el aviso de tema se filtra por id de cuenta activa', async () => {
  fakeColorScheme(true);
  const fake = makeApi();
  const container = renderApp(fake);
  await waitWebview(container);
  act(() => fake.emitThemeHint({ id: 'otra', compatible: false }));
  assert.equal(screen.queryByText(/El tema de Sísifo necesita el tema oscuro de Google/), null);
  act(() => fake.emitThemeHint({ id: 'gmail', compatible: false }));
  assert.ok(await screen.findByText(/El tema de Sísifo necesita el tema oscuro de Google/));
  act(() => fake.emitThemeHint({ id: 'otra', compatible: true }));
  assert.ok(screen.getByText(/El tema de Sísifo necesita el tema oscuro de Google/));
});

test('un doble clic en un proveedor no crea dos cuentas', async () => {
  const fake = makeApi(init({ accounts: [], activeAccount: null }));
  const container = renderApp(fake);
  await screen.findByText('Elige tu correo');
  const option = screen
    .getAllByRole('button')
    .find((button) => button.classList.contains('provider-option') && button.textContent?.includes('Gmail'))!;
  fireEvent.click(option);
  assert.equal((option as HTMLButtonElement).disabled, true);
  fireEvent.click(option);
  await waitWebview(container);
  assert.deepEqual(fake.addAccountCalls, ['gmail']);
});

test('el reintento sin conexión recarga todas las cuentas caídas, no solo la activa', async () => {
  const gmail = account({ id: 'gmail', provider: 'gmail' });
  const outlook = account({ id: 'm-1', provider: 'outlook' });
  const fake = makeApi(init({ accounts: [gmail, outlook], activeAccount: 'gmail' }));
  const container = renderApp(fake);
  const webviews = await waitWebviews(container, 2);
  const urls: string[][] = [[], []];
  for (const [index, element] of webviews.entries()) {
    prepare(element);
    element.loadURL = (url) => urls[index]!.push(url);
    emit(element, 'dom-ready');
    emit(element, 'did-fail-load', {
      errorCode: -106,
      errorDescription: 'Sin conexión',
      isMainFrame: true,
    });
  }
  assert.ok(screen.getByText('Sin conexión'));
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => assert.deepEqual(urls, [[gmail.home], [outlook.home]]));
});

test('una cuenta de fondo sin conexión se reintenta aunque la activa haya cargado', async () => {
  const gmail = account({ id: 'gmail', provider: 'gmail' });
  const outlook = account({ id: 'm-1', provider: 'outlook' });
  const fake = makeApi(init({ accounts: [gmail, outlook], activeAccount: 'gmail' }));
  const container = renderApp(fake);
  const [active, background] = await waitWebviews(container, 2);
  const urls: string[] = [];
  for (const element of [active!, background!]) {
    prepare(element);
    element.loadURL = (url) => urls.push(url);
    emit(element, 'dom-ready');
  }
  emit(active!, 'did-stop-loading');
  emit(background!, 'did-fail-load', { errorCode: -106, errorDescription: 'Sin conexión', isMainFrame: true });
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await waitFor(() => assert.deepEqual(urls, [outlook.home]));
});

test('el aviso de tema de una cuenta de fondo sale al activarla', async () => {
  fakeColorScheme(true);
  const outlook = account({ id: 'm-1', provider: 'outlook' });
  const gmail = account({ id: 'gmail', provider: 'gmail' });
  const fake = makeApi(init({ accounts: [outlook, gmail], activeAccount: 'm-1' }));
  const container = renderApp(fake);
  await waitWebviews(container, 2);
  act(() => fake.emitThemeHint({ id: 'gmail', compatible: false }));
  assert.equal(screen.queryByText(/El tema de Sísifo necesita el tema oscuro de Google/), null);
  act(() => fake.emitShowAccount('gmail'));
  assert.ok(await screen.findByText(/El tema de Sísifo necesita el tema oscuro de Google/));
});
