import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WORKSPACE,
  MAX_HISTORY,
  activeTab,
  reduce,
  type Tab,
  type WorkspaceState,
} from '../../src/workspace/index.ts';

/** Generador de ids predecible para las pruebas. */
function ids(prefix = 't'): () => string {
  let n = 0;
  return () => `${prefix}${++n}`;
}

function tab(over: Partial<Tab> & { id: string }): Tab {
  const path = over.path ?? null;
  return { path, mode: 'edit', history: [path], historyIndex: 0, pinned: false, ...over };
}

function stateWith(over: Partial<WorkspaceState>): WorkspaceState {
  return { ...DEFAULT_WORKSPACE, ...over };
}

function first(state: WorkspaceState): Tab {
  const value = state.tabs[0];
  assert.ok(value, 'se esperaba al menos una pestaña');
  return value;
}

describe('reduce · apertura e historial', () => {
  it('estado vacío + open a.md → una pestaña activa con historial [a.md]', () => {
    const s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, ids());
    assert.equal(s.tabs.length, 1);
    assert.equal(s.activeTabId, first(s).id);
    assert.equal(first(s).path, 'a.md');
    assert.deepEqual(first(s).history, ['a.md']);
    assert.equal(first(s).historyIndex, 0);
  });

  it('open b.md reutiliza la activa y back/forward navegan; open tras back corta el futuro', () => {
    const newId = ids();
    let s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    s = reduce(s, { type: 'open', path: 'b.md', mode: 'edit', newTab: false }, newId);
    assert.deepEqual(first(s).history, ['a.md', 'b.md']);

    s = reduce(s, { type: 'back' }, newId);
    assert.equal(first(s).path, 'a.md');
    assert.equal(first(s).historyIndex, 0);

    s = reduce(s, { type: 'forward' }, newId);
    assert.equal(first(s).path, 'b.md');

    s = reduce(s, { type: 'back' }, newId);
    s = reduce(s, { type: 'open', path: 'c.md', mode: 'edit', newTab: false }, newId);
    assert.deepEqual(first(s).history, ['a.md', 'c.md']);
    assert.equal(first(s).historyIndex, 1);
  });

  it('open con newTab:false sobre una ruta abierta en otra pestaña la activa sin crear', () => {
    const newId = ids();
    let s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    const firstId = first(s).id;
    s = reduce(s, { type: 'open', path: 'b.md', mode: 'edit', newTab: true }, newId);
    assert.equal(s.tabs.length, 2);

    s = reduce(s, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    assert.equal(s.tabs.length, 2);
    assert.equal(s.activeTabId, firstId);
  });

  it('open sobre la ruta de la activa solo cambia el modo', () => {
    const newId = ids();
    let s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    s = reduce(s, { type: 'open', path: 'a.md', mode: 'read', newTab: false }, newId);
    assert.equal(s.tabs.length, 1);
    assert.equal(first(s).mode, 'read');
    assert.deepEqual(first(s).history, ['a.md']);
  });

  it('pestaña activa fijada + open b.md → pestaña nueva', () => {
    const newId = ids();
    let s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    const pinnedId = first(s).id;
    s = reduce(s, { type: 'toggle-pin', tabId: pinnedId }, newId);
    s = reduce(s, { type: 'open', path: 'b.md', mode: 'edit', newTab: false }, newId);
    assert.equal(s.tabs.length, 2);
    assert.notEqual(s.activeTabId, pinnedId);
    assert.equal(first(s).pinned, true);
  });

  it('60 aperturas en una pestaña dejan un historial de MAX_HISTORY', () => {
    const newId = ids();
    let s = DEFAULT_WORKSPACE;
    for (let i = 0; i < 60; i += 1) {
      s = reduce(s, { type: 'open', path: `n${i}.md`, mode: 'edit', newTab: false }, newId);
    }
    assert.equal(s.tabs.length, 1);
    assert.equal(first(s).history.length, MAX_HISTORY);
    assert.equal(first(s).history[0], 'n10.md');
    assert.equal(first(s).history[MAX_HISTORY - 1], 'n59.md');
  });

  it('back sin historial devuelve la misma referencia', () => {
    const s = stateWith({ tabs: [tab({ id: 't1', path: 'a.md' })], activeTabId: 't1' });
    assert.strictEqual(reduce(s, { type: 'back' }, ids()), s);
    const empty = DEFAULT_WORKSPACE;
    assert.strictEqual(reduce(empty, { type: 'forward' }, ids()), empty);
  });
});

describe('reduce · cierre, reapertura y activación', () => {
  function threeTabs(): WorkspaceState {
    const newId = ids();
    let s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    s = reduce(s, { type: 'open', path: 'b.md', mode: 'edit', newTab: true }, newId);
    s = reduce(s, { type: 'open', path: 'c.md', mode: 'edit', newTab: true }, newId);
    return s;
  }

  it('close de la del medio activa la de la derecha; de la última, la de la izquierda; de la única, null', () => {
    const s = threeTabs();
    const [a, b, c] = s.tabs as [Tab, Tab, Tab];

    let next = reduce(s, { type: 'activate', tabId: b.id }, ids());
    next = reduce(next, { type: 'close', tabId: b.id }, ids());
    assert.equal(next.activeTabId, c.id);

    next = reduce(next, { type: 'close', tabId: c.id }, ids());
    assert.equal(next.activeTabId, a.id);

    next = reduce(next, { type: 'close', tabId: a.id }, ids());
    assert.equal(next.activeTabId, null);
    assert.deepEqual(next.tabs, []);
  });

  it('close-others conserva la elegida y apila las demás con fichero', () => {
    const s = threeTabs();
    const [a, b, c] = s.tabs as [Tab, Tab, Tab];
    const next = reduce(s, { type: 'close-others', tabId: b.id }, ids());
    assert.deepEqual(next.tabs.map((t) => t.id), [b.id]);
    assert.equal(next.activeTabId, b.id);
    assert.deepEqual(next.closedTabs.map((t) => t.path), ['a.md', 'c.md']);
  });

  it('reopen reabre la última cerrada, luego la anterior, y con la pila vacía no cambia', () => {
    const newId = ids();
    let s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    s = reduce(s, { type: 'open', path: 'b.md', mode: 'edit', newTab: true }, newId);
    const [a, b] = s.tabs as [Tab, Tab];

    s = reduce(s, { type: 'close', tabId: a.id }, newId);
    s = reduce(s, { type: 'close', tabId: b.id }, newId);
    assert.deepEqual(s.closedTabs.map((t) => t.path), ['a.md', 'b.md']);

    s = reduce(s, { type: 'reopen' }, newId);
    assert.equal(activeTab(s)?.path, 'b.md');
    assert.deepEqual(s.closedTabs.map((t) => t.path), ['a.md']);

    s = reduce(s, { type: 'reopen' }, newId);
    assert.equal(activeTab(s)?.path, 'a.md');
    assert.deepEqual(s.closedTabs, []);

    const before = s;
    assert.strictEqual(reduce(s, { type: 'reopen' }, newId), before);
  });

  it('25 cierres dejan closedTabs en el tope', () => {
    const newId = ids();
    const tabs = Array.from({ length: 25 }, (_, i) => tab({ id: `t${i}`, path: `f${i}.md` }));
    let s = stateWith({ tabs, activeTabId: 't0' });
    for (const item of tabs) s = reduce(s, { type: 'close', tabId: item.id }, newId);
    assert.equal(s.closedTabs.length, 20);
  });

  it('close-others respeta el tope de closedTabs descartando las más antiguas', () => {
    const tabs = Array.from({ length: 25 }, (_, i) => tab({ id: `t${i}`, path: `f${i}.md` }));
    const s = stateWith({ tabs, activeTabId: 't0' });
    const next = reduce(s, { type: 'close-others', tabId: 't0' }, ids());
    assert.equal(next.tabs.length, 1);
    assert.equal(next.closedTabs.length, 20);
    assert.equal(next.closedTabs[0]?.path, 'f5.md');
    assert.equal(next.closedTabs[19]?.path, 'f24.md');
  });

  it('activate-offset es circular', () => {
    const s = threeTabs();
    const [a, , c] = s.tabs as [Tab, Tab, Tab];
    let next = reduce(s, { type: 'activate-index', index: -1 }, ids());
    assert.equal(next.activeTabId, c.id);
    next = reduce(next, { type: 'activate-offset', offset: 1 }, ids());
    assert.equal(next.activeTabId, a.id);
    next = reduce(next, { type: 'activate-offset', offset: -1 }, ids());
    assert.equal(next.activeTabId, c.id);
  });

  it('activate-offset con activeTabId null activa la primera pestaña', () => {
    const s = stateWith({
      tabs: [tab({ id: 't1', path: 'a.md' }), tab({ id: 't2', path: 'b.md' })],
      activeTabId: null,
    });
    assert.equal(reduce(s, { type: 'activate-offset', offset: 1 }, ids()).activeTabId, 't1');
    assert.equal(reduce(s, { type: 'activate-offset', offset: -1 }, ids()).activeTabId, 't1');
  });

  it('reopen inserta a la derecha de la activa', () => {
    const newId = ids();
    let s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    s = reduce(s, { type: 'open', path: 'b.md', mode: 'edit', newTab: true }, newId);
    s = reduce(s, { type: 'open', path: 'c.md', mode: 'edit', newTab: true }, newId);
    const [a, b, c] = s.tabs as [Tab, Tab, Tab];

    s = reduce(s, { type: 'close', tabId: c.id }, newId);
    s = reduce(s, { type: 'activate', tabId: a.id }, newId);
    s = reduce(s, { type: 'reopen' }, newId);
    assert.deepEqual(s.tabs.map((t) => t.id), [a.id, s.activeTabId, b.id]);
    assert.equal(s.tabs[1]?.path, 'c.md');
    assert.equal(s.activeTabId, s.tabs[1]?.id);
  });

  it('activate-index acepta 0..n-1 y -1; fuera de rango no cambia', () => {
    const s = threeTabs();
    const [, b, c] = s.tabs as [Tab, Tab, Tab];
    let next = reduce(s, { type: 'activate-index', index: 1 }, ids());
    assert.equal(next.activeTabId, b.id);
    next = reduce(next, { type: 'activate-index', index: -1 }, ids());
    assert.equal(next.activeTabId, c.id);
    const before = next;
    assert.strictEqual(reduce(next, { type: 'activate-index', index: 5 }, ids()), before);
  });
});

describe('reduce · orden, pins y modo', () => {
  it('move de una no fijada a la posición 0 con una fijada en 0 la deja en 1', () => {
    const newId = ids();
    let s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    const pinnedId = first(s).id;
    s = reduce(s, { type: 'toggle-pin', tabId: pinnedId }, newId);
    s = reduce(s, { type: 'open', path: 'b.md', mode: 'edit', newTab: true }, newId);
    const unpinnedId = activeTab(s)?.id;
    assert.ok(unpinnedId);

    s = reduce(s, { type: 'move', tabId: unpinnedId, toIndex: 0 }, newId);
    assert.equal(s.tabs[0]?.id, pinnedId);
    assert.equal(s.tabs[1]?.id, unpinnedId);
  });

  it('new-tab se inserta a la derecha de la activa sin entrar en el bloque fijado', () => {
    const newId = ids();
    let s = reduce(DEFAULT_WORKSPACE, { type: 'open', path: 'a.md', mode: 'edit', newTab: false }, newId);
    const aId = first(s).id;
    s = reduce(s, { type: 'toggle-pin', tabId: aId }, newId);
    s = reduce(s, { type: 'open', path: 'b.md', mode: 'edit', newTab: true }, newId);
    const bId = activeTab(s)?.id;
    assert.ok(bId);

    // Con la fijada activa, la pestaña vacía queda justo tras el bloque fijado.
    s = reduce(s, { type: 'activate', tabId: aId }, newId);
    s = reduce(s, { type: 'new-tab' }, newId);
    assert.deepEqual(s.tabs.map((t) => t.id), [aId, s.activeTabId, bId]);
    assert.equal(s.tabs[0]?.pinned, true);
    assert.equal(s.tabs[1]?.pinned, false);
  });

  it('toggle-pin fija al final del bloque fijado y desfija al principio del resto', () => {
    const p0 = tab({ id: 'p0', path: 'p0.md', pinned: true });
    const x = tab({ id: 'x', path: 'x.md' });
    const y = tab({ id: 'y', path: 'y.md' });

    let s = stateWith({ tabs: [p0, x, y], activeTabId: 'p0' });
    s = reduce(s, { type: 'toggle-pin', tabId: 'y' }, ids());
    assert.deepEqual(s.tabs.map((t) => t.id), ['p0', 'y', 'x']);

    s = stateWith({
      tabs: [p0, x, tab({ id: 'p1', path: 'p1.md', pinned: true })],
      activeTabId: 'p0',
    });
    s = reduce(s, { type: 'toggle-pin', tabId: 'p1' }, ids());
    assert.deepEqual(s.tabs.map((t) => t.id), ['p0', 'p1', 'x']);
  });

  it('move reordena dentro del bloque fijado y no lo cruza', () => {
    const p0 = tab({ id: 'p0', path: 'p0.md', pinned: true });
    const p1 = tab({ id: 'p1', path: 'p1.md', pinned: true });
    const x = tab({ id: 'x', path: 'x.md' });
    let s = stateWith({ tabs: [p0, p1, x], activeTabId: 'p0' });

    s = reduce(s, { type: 'move', tabId: 'p0', toIndex: 1 }, ids());
    assert.deepEqual(s.tabs.map((t) => t.id), ['p1', 'p0', 'x']);

    // Una fijada no puede acabar a la derecha de las no fijadas.
    s = reduce(s, { type: 'move', tabId: 'p0', toIndex: 2 }, ids());
    assert.deepEqual(s.tabs.map((t) => t.id), ['p1', 'p0', 'x']);
  });

  it('set-mode cambia el modo y es no-op si ya coincide', () => {
    const s = stateWith({ tabs: [tab({ id: 't1', path: 'a.md' })], activeTabId: 't1' });
    const changed = reduce(s, { type: 'set-mode', tabId: 't1', mode: 'read' }, ids());
    assert.equal(first(changed).mode, 'read');
    assert.strictEqual(reduce(s, { type: 'set-mode', tabId: 't1', mode: 'edit' }, ids()), s);
  });
});

describe('reduce · ficheros movidos y borrados', () => {
  it('file-moved renombra pestaña, historial y expanded', () => {
    const s = stateWith({
      tabs: [tab({ id: 't1', path: 'Notas/a.md', history: ['Notas/x.md', 'Notas/a.md'], historyIndex: 1 })],
      activeTabId: 't1',
      expanded: ['Notas', 'Otra'],
    });
    const next = reduce(s, { type: 'file-moved', from: 'Notas', to: 'Archivo/Notas' }, ids());
    assert.equal(first(next).path, 'Archivo/Notas/a.md');
    assert.deepEqual(first(next).history, ['Archivo/Notas/x.md', 'Archivo/Notas/a.md']);
    assert.deepEqual(next.expanded, ['Archivo/Notas', 'Otra']);
  });

  it('file-moved corrige también las pestañas cerradas', () => {
    const s = stateWith({ closedTabs: [{ path: 'Notas/a.md', mode: 'read' }] });
    const next = reduce(s, { type: 'file-moved', from: 'Notas', to: 'Archivo/Notas' }, ids());
    assert.deepEqual(next.closedTabs, [{ path: 'Archivo/Notas/a.md', mode: 'read' }]);
  });

  it('file-deleted deja la pestaña vacía y quita la ruta del historial', () => {
    const s = stateWith({
      tabs: [tab({ id: 't1', path: 'a.md', history: ['x.md', 'a.md'], historyIndex: 1 })],
      activeTabId: 't1',
      expanded: ['carpeta', 'carpeta/a.md'],
      closedTabs: [{ path: 'a.md', mode: 'edit' }],
    });
    const next = reduce(s, { type: 'file-deleted', path: 'a.md' }, ids());
    assert.equal(first(next).path, null);
    assert.deepEqual(first(next).history, ['x.md']);
    assert.equal(first(next).historyIndex, 0);
    assert.deepEqual(next.closedTabs, []);
  });

  it('file-deleted de una carpeta limpia las rutas bajo el prefijo', () => {
    const s = stateWith({
      tabs: [tab({ id: 't1', path: 'Notas/sub/a.md', history: ['Notas/sub/a.md'] })],
      activeTabId: 't1',
      expanded: ['Notas', 'Notas/sub'],
    });
    const next = reduce(s, { type: 'file-deleted', path: 'Notas' }, ids());
    assert.equal(first(next).path, null);
    assert.deepEqual(first(next).history, [null]);
    assert.deepEqual(next.expanded, []);
  });

  it('file-deleted quita también entradas del historial posteriores a la actual', () => {
    const s = stateWith({
      tabs: [tab({ id: 't1', path: 'a.md', history: ['a.md', 'x.md'], historyIndex: 0 })],
      activeTabId: 't1',
    });
    const next = reduce(s, { type: 'file-deleted', path: 'x.md' }, ids());
    assert.equal(first(next).path, 'a.md');
    assert.deepEqual(first(next).history, ['a.md']);
    assert.equal(first(next).historyIndex, 0);
  });
});

describe('reduce · paneles', () => {
  it('set-left-width acota a [200, 480] y conserva null', () => {
    let s = reduce(DEFAULT_WORKSPACE, { type: 'set-left-width', width: 9999 }, ids());
    assert.equal(s.leftWidth, 480);
    s = reduce(s, { type: 'set-left-width', width: 10 }, ids());
    assert.equal(s.leftWidth, 200);
    s = reduce(s, { type: 'set-left-width', width: 300 }, ids());
    assert.equal(s.leftWidth, 300);
    s = reduce(s, { type: 'set-left-width', width: null }, ids());
    assert.equal(s.leftWidth, null);
  });

  it('set-left-width ignora valores no finitos y no muta', () => {
    const s = stateWith({ leftWidth: 300 });
    assert.strictEqual(reduce(s, { type: 'set-left-width', width: Number.NaN }, ids()), s);
    assert.strictEqual(reduce(s, { type: 'set-left-width', width: Number.POSITIVE_INFINITY }, ids()), s);
  });

  it('toggle-left, set-left-panel, toggle-right, toggle-expanded y collapse-all', () => {
    let s = DEFAULT_WORKSPACE;
    s = reduce(s, { type: 'toggle-left' }, ids());
    assert.equal(s.leftOpen, false);
    s = reduce(s, { type: 'set-left-panel', panel: 'search' }, ids());
    assert.equal(s.leftPanel, 'search');
    s = reduce(s, { type: 'toggle-right' }, ids());
    assert.equal(s.rightOpen, true);
    s = reduce(s, { type: 'toggle-expanded', path: 'Notas' }, ids());
    assert.deepEqual(s.expanded, ['Notas']);
    s = reduce(s, { type: 'collapse-all' }, ids());
    assert.deepEqual(s.expanded, []);
    const collapsed = s;
    assert.strictEqual(reduce(s, { type: 'collapse-all' }, ids()), collapsed);
  });
});

describe('reduce · pureza y no-ops', () => {
  it('no muta la entrada', () => {
    const s = stateWith({ tabs: [tab({ id: 't1', path: 'a.md', history: ['a.md'] })], activeTabId: 't1' });
    const before = structuredClone(s);
    reduce(s, { type: 'open', path: 'b.md', mode: 'read', newTab: false }, ids());
    assert.deepEqual(s, before);
  });

  it('acciones sobre una pestaña inexistente devuelven la misma referencia', () => {
    const s = stateWith({ tabs: [tab({ id: 't1', path: 'a.md' })], activeTabId: 't1' });
    const newId = ids();
    assert.strictEqual(reduce(s, { type: 'close', tabId: 'nope' }, newId), s);
    assert.strictEqual(reduce(s, { type: 'close-others', tabId: 'nope' }, newId), s);
    assert.strictEqual(reduce(s, { type: 'activate', tabId: 'nope' }, newId), s);
    assert.strictEqual(reduce(s, { type: 'move', tabId: 'nope', toIndex: 0 }, newId), s);
    assert.strictEqual(reduce(s, { type: 'toggle-pin', tabId: 'nope' }, newId), s);
    assert.strictEqual(reduce(s, { type: 'set-mode', tabId: 'nope', mode: 'read' }, newId), s);
  });

  it('activeTab es null sin pestaña activa y devuelve la pestaña activa', () => {
    assert.equal(activeTab(DEFAULT_WORKSPACE), null);
    const s = stateWith({ tabs: [tab({ id: 't1', path: 'a.md' })], activeTabId: 't1' });
    assert.equal(activeTab(s)?.id, 't1');
  });
});
