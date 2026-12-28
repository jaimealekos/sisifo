// Pruebas del cuadro «Buscar en todo»: grupos, teclado, secuencia y apertura.
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { RailAppState, SearchPart } from '../../src/suite-preload.ts';
import { SearchPalette } from '../src/SearchPalette.tsx';
import type { SearchClock } from '../src/use-search.ts';

afterEach(cleanup);

const APPS: Array<Pick<RailAppState, 'id' | 'name' | 'icon'>> = [
  { id: 'memento', name: 'Memento', icon: 'calendar' },
  { id: 'codice', name: 'Codice', icon: 'notes' },
];

function makeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    clock: {
      setTimeout(callback: () => void, ms: number) {
        const id = nextId;
        nextId += 1;
        timers.set(id, { at: now + ms, callback });
        return id;
      },
      clearTimeout(handle: unknown) {
        timers.delete(handle as number);
      },
    } satisfies SearchClock,
    advance(ms: number) {
      now += ms;
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= now);
      for (const [id, timer] of due) {
        timers.delete(id);
        timer.callback();
      }
    },
  };
}

function makeBridge() {
  let partListener: ((part: SearchPart) => void) | null = null;
  const calls: Array<{ seq: number; query: string; resolve: (ids: string[]) => void }> = [];
  const opened: Array<{ appId: string; id: string }> = [];
  return {
    calls,
    opened,
    emit(part: SearchPart) {
      partListener?.(part);
    },
    bridge: {
      search: (seq: number, query: string) =>
        new Promise<string[]>((resolve) => {
          calls.push({ seq, query, resolve });
        }),
      onSearchPart: (callback: (part: SearchPart) => void) => {
        partListener = callback;
        return () => {
          if (partListener === callback) partListener = null;
        };
      },
      openResult: (appId: string, id: string) => opened.push({ appId, id }),
    },
  };
}

async function searchAndAnswer(
  clockAdvance: (ms: number) => void,
  emit: (part: SearchPart) => void,
  calls: Array<{ seq: number; query: string; resolve: (ids: string[]) => void }>,
  value: string,
  parts: SearchPart[],
) {
  fireEvent.change(screen.getByRole('combobox'), { target: { value } });
  act(() => clockAdvance(150));
  const call = calls.at(-1);
  assert.ok(call !== undefined, 'No se lanzó la búsqueda');
  await act(async () => {
    call.resolve(APPS.map((app) => app.id));
    await Promise.resolve();
  });
  for (const part of parts) {
    act(() => emit({ ...part, seq: call.seq }));
  }
}

test('SearchPalette: campo combobox con icono, grupos en orden y roles de lista', async () => {
  const { clock, advance } = makeClock();
  const { bridge, calls, emit } = makeBridge();
  const overlays: boolean[] = [];
  render(
    <SearchPalette
      apps={APPS}
      bridge={bridge}
      onActivate={() => {}}
      onClose={() => {}}
      onOverlay={(on) => overlays.push(on)}
      clock={clock}
    />,
  );
  const input = screen.getByRole('combobox', { name: 'Buscar en todo' });
  assert.equal(document.activeElement, input);
  assert.ok(screen.getByRole('listbox', { name: 'Resultados' }));
  assert.deepEqual(overlays, [true]);
  assert.equal(screen.getByText('Escribe al menos dos caracteres').textContent, 'Escribe al menos dos caracteres');

  await searchAndAnswer(advance, emit, calls, 're', [
    { seq: 0, appId: 'codice', results: [{ id: 'n1', title: 'Reunión', detail: 'Nota' }], failed: false },
    { seq: 0, appId: 'memento', results: [{ id: 'e1', title: 'Reunión', detail: 'Hoy' }], failed: false },
  ]);
  assert.deepEqual(
    [...document.querySelectorAll('.search-group-title')].map((node) => node.textContent),
    ['Memento', 'Codice'],
  );
  assert.equal(screen.getAllByRole('option').length, 2);
  assert.ok(screen.getByText('Nota'));
});

test('SearchPalette: flechas cruzan de grupo, dan la vuelta e Intro abre el activo', async () => {
  const { clock, advance } = makeClock();
  const { bridge, calls, emit, opened } = makeBridge();
  const activated: string[] = [];
  let closed = 0;
  render(
    <SearchPalette
      apps={APPS}
      bridge={bridge}
      onActivate={(id) => activated.push(id)}
      onClose={() => {
        closed += 1;
      }}
      clock={clock}
    />,
  );
  await searchAndAnswer(advance, emit, calls, 're', [
    { seq: 0, appId: 'memento', results: [{ id: 'e1', title: 'Evento', detail: '' }], failed: false },
    { seq: 0, appId: 'codice', results: [{ id: 'n1', title: 'Nota', detail: '' }], failed: false },
  ]);
  const input = screen.getByRole('combobox', { name: 'Buscar en todo' });
  const options = screen.getAllByRole('option');
  const selected = (): string | null =>
    options.find((option) => option.getAttribute('aria-selected') === 'true')?.textContent ?? null;

  assert.equal(selected(), 'Evento');
  assert.equal(input.getAttribute('aria-activedescendant'), options[0]?.id);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  assert.equal(selected(), 'Nota');
  assert.equal(input.getAttribute('aria-activedescendant'), options[1]?.id);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  assert.equal(selected(), 'Evento');
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  assert.equal(selected(), 'Nota');

  fireEvent.keyDown(input, { key: 'Enter' });
  assert.equal(closed, 1);
  assert.deepEqual(activated, ['codice']);
  assert.deepEqual(opened, [{ appId: 'codice', id: 'n1' }]);
});

test('SearchPalette: Esc cierra y devuelve el foco al elemento anterior', () => {
  const { clock } = makeClock();
  const { bridge } = makeBridge();
  const before = document.createElement('button');
  before.textContent = 'antes';
  document.body.appendChild(before);
  before.focus();
  let closed = 0;
  const { unmount } = render(
    <SearchPalette
      apps={APPS}
      bridge={bridge}
      onActivate={() => {}}
      onClose={() => {
        closed += 1;
      }}
      clock={clock}
    />,
  );
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
  assert.equal(closed, 1);
  unmount();
  assert.equal(document.activeElement, before);
  before.remove();
});

test('SearchPalette: una parte de secuencia vieja no se pinta y una app fallida avisa', async () => {
  const { clock, advance } = makeClock();
  const { bridge, calls, emit } = makeBridge();
  render(
    <SearchPalette apps={APPS} bridge={bridge} onActivate={() => {}} onClose={() => {}} clock={clock} />,
  );
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 're' } });
  act(() => advance(150));
  const first = calls[0]!;
  await act(async () => {
    first.resolve(['memento', 'codice']);
    await Promise.resolve();
  });
  act(() => {
    emit({ seq: first.seq, appId: 'memento', results: [{ id: 'viejo', title: 'Resultado viejo', detail: '' }], failed: false });
  });
  assert.ok(screen.getByText('Resultado viejo'));

  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'nueva' } });
  act(() => advance(150));
  const second = calls[1]!;
  act(() => {
    emit({ seq: first.seq, appId: 'memento', results: [{ id: 'tarde', title: 'Tarde', detail: '' }], failed: false });
  });
  assert.equal(screen.queryByText('Tarde'), null);
  assert.equal(screen.queryByText('Resultado viejo'), null);

  await act(async () => {
    second.resolve(['memento']);
    await Promise.resolve();
  });
  act(() => {
    emit({ seq: second.seq, appId: 'memento', results: [], failed: true });
  });
  assert.equal(screen.getByText('No se pudo buscar en Memento').textContent, 'No se pudo buscar en Memento');
});

test('SearchPalette: estados buscando y sin resultados', async () => {
  const { clock, advance } = makeClock();
  const { bridge, calls, emit } = makeBridge();
  render(
    <SearchPalette apps={APPS} bridge={bridge} onActivate={() => {}} onClose={() => {}} clock={clock} />,
  );
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: 'zz' } });
  assert.equal(screen.getByText('Buscando…').textContent, 'Buscando…');
  act(() => advance(150));
  const call = calls[0]!;
  await act(async () => {
    call.resolve(['memento', 'codice']);
    await Promise.resolve();
  });
  assert.equal(screen.getByText('Buscando…').textContent, 'Buscando…');
  act(() => {
    emit({ seq: call.seq, appId: 'memento', results: [], failed: false });
    emit({ seq: call.seq, appId: 'codice', results: [], failed: false });
  });
  assert.equal(screen.getByText('Sin resultados').textContent, 'Sin resultados');
});

test('SearchPalette: Tab no saca el foco del campo y pulsar fuera cierra', () => {
  const { clock } = makeClock();
  const { bridge } = makeBridge();
  let closes = 0;
  const { container } = render(
    <SearchPalette apps={APPS} bridge={bridge} onActivate={() => {}} onClose={() => (closes += 1)} clock={clock} />,
  );
  const input = screen.getByRole('combobox');
  assert.equal(fireEvent.keyDown(input, { key: 'Tab' }), false);
  assert.equal(fireEvent.mouseDown(screen.getByRole('listbox')), false);
  assert.equal(fireEvent.mouseDown(input), true);
  assert.equal(closes, 0);
  fireEvent.mouseDown(container.querySelector('.search-layer')!);
  assert.equal(closes, 1);
});

test('SearchPalette: la fila activa se desplaza a la vista', async () => {
  const { clock, advance } = makeClock();
  const { bridge, calls, emit } = makeBridge();
  const revealed: string[] = [];
  const proto = window.HTMLElement.prototype as unknown as { scrollIntoView?: (this: HTMLElement) => void };
  proto.scrollIntoView = function reveal() {
    revealed.push(this.textContent ?? '');
  };
  try {
    render(<SearchPalette apps={APPS} bridge={bridge} onActivate={() => {}} onClose={() => {}} clock={clock} />);
    await searchAndAnswer(advance, emit, calls, 're', [
      { seq: 0, appId: 'memento', results: [{ id: '1', title: 'Uno', detail: '' }, { id: '2', title: 'Dos', detail: '' }], failed: false },
    ]);
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
    assert.equal(revealed.at(-1), 'Dos');
  } finally {
    delete proto.scrollIntoView;
  }
});

test('SearchPalette: si la búsqueda falla lo dice, en vez de «Sin resultados»', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { clock, advance } = makeClock();
  const { bridge } = makeBridge();
  render(
    <SearchPalette
      apps={APPS}
      bridge={{ ...bridge, search: () => Promise.reject(new Error('sin canal')) }}
      onActivate={() => {}}
      onClose={() => {}}
      clock={clock}
    />,
  );
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 're' } });
  await act(async () => advance(150));
  assert.equal(screen.getByRole('alert').textContent, 'No se pudo buscar.');
  assert.equal(screen.queryByText('Sin resultados'), null);
});
