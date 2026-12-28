// Pruebas del diálogo de opciones de Sísifo (diseño §5.3 y contrato suite-opciones).
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { OptionsDialog } from '../src/OptionsDialog.tsx';
import type { SuiteOptions } from '../../src/suite-preload.ts';

afterEach(cleanup);

function makeOptions(overrides: Partial<SuiteOptions> = {}): SuiteOptions {
  return {
    startWithWindows: true,
    colorScheme: 'dark',
    language: 'system',
    restartNeeded: false,
    globalShortcuts: {
      gmail: 'Ctrl+Alt+Shift+1',
      memento: 'Ctrl+Alt+Shift+2',
      codice: 'Ctrl+Alt+Shift+3',
      todo: '',
    },
    shortcutStatus: { gmail: 'ok', memento: 'ok', codice: 'ok', todo: 'off' },
    apps: [
      {
        id: 'gmail',
        name: 'Correo',
        icon: 'mail',
        role: 'Correo web, una o varias cuentas',
        enabled: true,
        setupLabel: 'Cuentas…',
      },
      {
        id: 'memento',
        name: 'Memento',
        icon: 'calendar-days',
        role: 'Agenda',
        enabled: true,
        setupLabel: 'Añadir calendario…',
      },
      {
        id: 'codice',
        name: 'Codice',
        icon: 'notebook-pen',
        role: 'Notas',
        enabled: true,
        setupLabel: null,
      },
      {
        id: 'todo',
        name: 'To-do',
        icon: 'list-checks',
        role: 'Lista de tareas',
        enabled: true,
        setupLabel: null,
      },
    ],
    pin: { enabled: false, idleMinutes: 5 },
    openWith: false,
    ...overrides,
  };
}

function shortcutButton(name: string): HTMLButtonElement {
  const rows = [...document.querySelectorAll<HTMLElement>('.opt-shortcut-row')];
  const row = rows.find((candidate) => candidate.querySelector('.opt-label')?.textContent === name);
  assert.ok(row !== undefined, `No hay fila de atajo para ${name}`);
  return within(row).getByRole('button') as HTMLButtonElement;
}

function shortcutNames(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.opt-shortcut-row .opt-label')].map(
    (node) => node.textContent ?? '',
  );
}

test('OptionsDialog: muestra las secciones en su orden y los textos del contrato', () => {
  render(
    <OptionsDialog
      options={makeOptions()}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  const headings = screen.getAllByRole('heading').map((heading) => heading.textContent);
  assert.deepEqual(headings, [
    'Opciones',
    'Tus apps',
    'Apariencia',
    'Al encender el ordenador',
    'Atajos de teclado',
    'Bloqueo',
    'Copia de seguridad',
    'Abrir desde otros programas',
    'Probar con datos de ejemplo',
  ]);
  assert.equal(screen.getByText('Quita las que no uses. Sus datos se conservan.').textContent, 'Quita las que no uses. Sus datos se conservan.');
  assert.equal(document.querySelector('.opt-app-row .opt-desc')?.textContent, 'Correo web, una o varias cuentas');
  assert.equal(
    screen.getByText('Se queda en la bandeja, junto al reloj, sin abrir ventana.').textContent,
    'Se queda en la bandeja, junto al reloj, sin abrir ventana.',
  );
  assert.equal(
    screen.getByText('Dentro de Sísifo: Alt+1…4 cambia de app; Ctrl+↑ y Ctrl+↓, la anterior y la siguiente').textContent,
    'Dentro de Sísifo: Alt+1…4 cambia de app; Ctrl+↑ y Ctrl+↓, la anterior y la siguiente',
  );
});

test('OptionsDialog: el botón de configuración llama a onSetup y cierra Opciones', () => {
  let setupId: string | null = null;
  let closed = 0;
  render(
    <OptionsDialog
      options={makeOptions()}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onSetup={(id) => {
        setupId = id;
      }}
      onClose={() => {
        closed += 1;
      }}
    />,
  );
  const button = screen.getByRole('button', { name: 'Cuentas…' });
  fireEvent.click(button);
  assert.equal(setupId, 'gmail');
  assert.equal(closed, 1);
  assert.ok(screen.getByRole('button', { name: 'Añadir calendario…' }));
});

test('OptionsDialog: sin configuración o con la app quitada no hay botón de configuración', () => {
  const options = makeOptions();
  options.apps = options.apps.map((app) =>
    app.id === 'gmail' ? { ...app, enabled: false } : app,
  );
  render(
    <OptionsDialog
      options={options}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  assert.equal(screen.queryByRole('button', { name: 'Cuentas…' }), null);
  assert.ok(screen.getByRole('button', { name: 'Añadir calendario…' }));
  assert.deepEqual(shortcutNames(), ['Memento', 'Codice', 'To-do']);
});

test('OptionsDialog: el interruptor de la última app activa está desactivado con su motivo', () => {
  const base = makeOptions();
  const options: SuiteOptions = {
    ...base,
    apps: base.apps.map((app) => ({ ...app, enabled: app.id === 'codice' })),
  };
  render(
    <OptionsDialog
      options={options}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  const last = screen.getByRole('switch', { name: 'Codice en Sísifo' }) as HTMLInputElement;
  assert.equal(last.disabled, true);
  assert.equal(last.checked, true);
  assert.equal(screen.getByText('Tiene que quedar al menos una').textContent, 'Tiene que quedar al menos una');
});

test('OptionsDialog: quitar una app manda el parche enabledApps', () => {
  const patches: Partial<SuiteOptions>[] = [];
  render(
    <OptionsDialog
      options={makeOptions()}
      onChange={(patch) => patches.push(patch)}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  const toggle = screen.getByRole('switch', { name: 'Memento en Sísifo' }) as HTMLInputElement;
  assert.equal(toggle.checked, true);
  fireEvent.click(toggle);
  assert.deepEqual(patches, [{ enabledApps: { memento: false } }]);
});

test('OptionsDialog: refleja y cambia «Abrir Sísifo con Windows»', () => {
  const patches: Partial<SuiteOptions>[] = [];
  render(
    <OptionsDialog
      options={makeOptions()}
      onChange={(patch) => patches.push(patch)}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  const toggle = screen.getByRole('switch', { name: /Abrir Sísifo con Windows/ }) as HTMLInputElement;
  assert.equal(toggle.checked, true);
  fireEvent.click(toggle);
  assert.deepEqual(patches, [{ startWithWindows: false }]);
});

test('OptionsDialog: Claro y Oscuro como radios; en claro avisa del correo', () => {
  const patches: Partial<SuiteOptions>[] = [];
  const { rerender } = render(
    <OptionsDialog
      options={makeOptions()}
      onChange={(patch) => patches.push(patch)}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  const light = screen.getByRole('radio', { name: 'Claro' }) as HTMLInputElement;
  const dark = screen.getByRole('radio', { name: 'Oscuro' }) as HTMLInputElement;
  assert.equal(light.checked, false);
  assert.equal(dark.checked, true);
  assert.equal(screen.queryByText('El correo usa sus colores normales.'), null);
  fireEvent.click(light);
  assert.deepEqual(patches, [{ colorScheme: 'light' }]);

  rerender(
    <OptionsDialog
      options={makeOptions({ colorScheme: 'light' })}
      onChange={(patch) => patches.push(patch)}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  assert.equal((screen.getByRole('radio', { name: 'Claro' }) as HTMLInputElement).checked, true);
  assert.equal(screen.getByText('El correo usa sus colores normales.').textContent, 'El correo usa sus colores normales.');
});

test('OptionsDialog: los atajos solo aparecen de apps puestas y el texto usa el total real', () => {
  const base = makeOptions();
  const options: SuiteOptions = {
    ...base,
    apps: base.apps.map((app) => (app.id === 'memento' ? { ...app, enabled: false } : app)),
  };
  render(
    <OptionsDialog
      options={options}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  assert.deepEqual(shortcutNames(), ['Correo', 'Codice', 'To-do']);
  assert.equal(
    screen.getByText('Dentro de Sísifo: Alt+1…3 cambia de app; Ctrl+↑ y Ctrl+↓, la anterior y la siguiente').textContent,
    'Dentro de Sísifo: Alt+1…3 cambia de app; Ctrl+↑ y Ctrl+↓, la anterior y la siguiente',
  );

  const keys = [...shortcutButton('Correo').querySelectorAll('kbd')].map((node) => node.textContent);
  assert.deepEqual(keys, ['Ctrl', 'Alt', 'Mayús', '1']);
  assert.equal(shortcutButton('To-do').textContent, 'Sin atajo');
});

test('OptionsDialog: captura una combinación válida, la guarda y suelta la captura', () => {
  const patches: Partial<SuiteOptions>[] = [];
  const captures: boolean[] = [];
  render(
    <OptionsDialog
      options={makeOptions()}
      onChange={(patch) => patches.push(patch)}
      onOverlay={() => {}}
      onCaptureShortcuts={(on) => captures.push(on)}
      onClose={() => {}}
    />,
  );
  const button = shortcutButton('Correo');
  fireEvent.click(button);
  assert.deepEqual(captures, [true]);
  assert.equal(button.textContent, 'Pulsa la combinación…');
  fireEvent.keyDown(button, { key: 'g', code: 'KeyG', ctrlKey: true, altKey: true, shiftKey: true });
  assert.deepEqual(patches, [{ globalShortcuts: { gmail: 'Ctrl+Alt+Shift+G' } }]);
  assert.deepEqual(captures, [true, false]);
});

test('OptionsDialog: Esc cancela la captura y no cierra el diálogo', () => {
  const captures: boolean[] = [];
  let closed = 0;
  render(
    <OptionsDialog
      options={makeOptions()}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={(on) => captures.push(on)}
      onClose={() => {
        closed += 1;
      }}
    />,
  );
  const button = shortcutButton('Correo');
  fireEvent.click(button);
  fireEvent.keyDown(button, { key: 'Escape', code: 'Escape' });
  assert.deepEqual(captures, [true, false]);
  assert.equal(closed, 0);
  assert.equal(button.querySelector('.opt-keys-capture'), null);
  assert.equal(button.textContent, 'CtrlAltMayús1');
});

test('OptionsDialog: Supr quita el atajo', () => {
  const patches: Partial<SuiteOptions>[] = [];
  const captures: boolean[] = [];
  render(
    <OptionsDialog
      options={makeOptions()}
      onChange={(patch) => patches.push(patch)}
      onOverlay={() => {}}
      onCaptureShortcuts={(on) => captures.push(on)}
      onClose={() => {}}
    />,
  );
  const button = shortcutButton('Correo');
  fireEvent.click(button);
  fireEvent.keyDown(button, { key: 'Delete', code: 'Delete' });
  assert.deepEqual(patches, [{ globalShortcuts: { gmail: '' } }]);
  assert.deepEqual(captures, [true, false]);
});

test('OptionsDialog: perder el foco cancela la captura', () => {
  const captures: boolean[] = [];
  render(
    <OptionsDialog
      options={makeOptions()}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={(on) => captures.push(on)}
      onClose={() => {}}
    />,
  );
  const button = shortcutButton('Correo');
  fireEvent.click(button);
  fireEvent.blur(button);
  assert.deepEqual(captures, [true, false]);
});

test('OptionsDialog: un atajo con error enseña el motivo y marca el botón', () => {
  render(
    <OptionsDialog
      options={makeOptions({ shortcutStatus: { gmail: 'taken' } })}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  assert.equal(screen.getByText('Lo usa otro programa: elige otro').textContent, 'Lo usa otro programa: elige otro');
  assert.ok(shortcutButton('Correo').classList.contains('has-error'));
});

test('OptionsDialog: desmontar durante la captura vuelve a registrar los atajos', () => {
  const captures: boolean[] = [];
  const { unmount } = render(
    <OptionsDialog
      options={makeOptions()}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={(on) => captures.push(on)}
      onClose={() => {}}
    />,
  );
  fireEvent.click(shortcutButton('Correo'));
  unmount();
  assert.deepEqual(captures, [true, false]);
});

test('OptionsDialog: activa el modo superpuesto mientras está abierto', () => {
  const overlays: boolean[] = [];
  const { unmount } = render(
    <OptionsDialog
      options={makeOptions({ startWithWindows: false })}
      onChange={() => {}}
      onOverlay={(on) => overlays.push(on)}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
    />,
  );
  assert.deepEqual(overlays, [true]);
  unmount();
  assert.deepEqual(overlays, [true, false]);
});

test('OptionsDialog: secciones nuevas detrás de Atajos; en demostración solo Apariencia y Atajos', () => {
  const bridge = {
    setPin: async () => ({ ok: true, retryAt: null }),
    createBackup: async () => ({ status: 'cancelled' as const }),
    cancelBackup: () => {},
    onBackupProgress: () => () => {},
    chooseRestore: async () => ({ status: 'cancelled' as const }),
    restore: async () => '',
    openDefaultApps: () => {},
    setDemo: () => {},
  };
  const { rerender } = render(
    <OptionsDialog
      options={makeOptions()}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
      bridge={bridge}
    />,
  );
  const headings = screen.getAllByRole('heading').map((heading) => heading.textContent);
  assert.deepEqual(headings, [
    'Opciones',
    'Tus apps',
    'Apariencia',
    'Al encender el ordenador',
    'Atajos de teclado',
    'Bloqueo',
    'Copia de seguridad',
    'Abrir desde otros programas',
    'Probar con datos de ejemplo',
  ]);

  rerender(
    <OptionsDialog
      options={makeOptions()}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
      bridge={bridge}
      demo
    />,
  );
  assert.deepEqual(screen.getAllByRole('heading').map((heading) => heading.textContent), [
    'Opciones',
    'Apariencia',
    'Atajos de teclado',
  ]);
});

test('OptionsDialog: la demostración del menú de Opciones pide entrar con bridge', () => {
  let demos = 0;
  render(
    <OptionsDialog
      options={makeOptions()}
      onChange={() => {}}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onClose={() => {}}
      bridge={{
        setPin: async () => ({ ok: true, retryAt: null }),
        createBackup: async () => ({ status: 'cancelled' }),
        cancelBackup: () => {},
        onBackupProgress: () => () => {},
        chooseRestore: async () => ({ status: 'cancelled' }),
        restore: async () => '',
        openDefaultApps: () => {},
        setDemo: () => {
          demos += 1;
        },
      }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Probar con datos de ejemplo' }));
  assert.equal(demos, 1);
});

test('Idioma: elegir otro manda el parche; el reinicio solo se ofrece si hace falta', () => {
  const patches: Array<Partial<SuiteOptions>> = [];
  let restarts = 0;
  const dialog = (overrides: Partial<SuiteOptions>) => (
    <OptionsDialog
      options={makeOptions(overrides)}
      onChange={(patch) => patches.push(patch)}
      onOverlay={() => {}}
      onCaptureShortcuts={() => {}}
      onRestart={() => {
        restarts += 1;
      }}
      onClose={() => {}}
    />
  );
  const { rerender } = render(dialog({}));
  assert.equal(screen.queryByRole('button', { name: 'Reiniciar ahora' }), null);
  fireEvent.change(screen.getByLabelText('Idioma'), { target: { value: 'en' } });
  assert.deepEqual(patches, [{ language: 'en' }]);

  rerender(dialog({ language: 'en', restartNeeded: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Reiniciar ahora' }));
  assert.equal(restarts, 1);
});
