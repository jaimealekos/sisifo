import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WORKSPACE,
  MAX_HISTORY,
  parseWorkspace,
  serializeWorkspace,
  type Tab,
  type WorkspaceState,
} from '../../src/workspace/index.ts';

function tab(over: Partial<Tab> & { id: string }): Tab {
  const path = over.path ?? null;
  return { path, mode: 'edit', history: [path], historyIndex: 0, pinned: false, ...over };
}

describe('serializeWorkspace', () => {
  it('emite JSON con sangría de 2, salto final y sin closedTabs', () => {
    const state: WorkspaceState = {
      tabs: [tab({ id: 't1', path: 'a.md', mode: 'read', history: [null, 'a.md'], historyIndex: 1, pinned: true })],
      activeTabId: 't1',
      leftOpen: false,
      leftPanel: 'search',
      leftWidth: 300,
      rightOpen: true,
      rightPanel: 'outline',
      expanded: ['Notas'],
      closedTabs: [{ path: 'x.md', mode: 'edit' }],
    };
    const text = serializeWorkspace(state);
    assert.ok(text.endsWith('\n'));
    assert.ok(text.includes('\n  "tabs"'));
    assert.equal(text.includes('closedTabs'), false);
    const parsed = JSON.parse(text) as Record<string, unknown>;
    assert.equal(parsed.activeTabId, 't1');
    assert.equal(parsed.leftWidth, 300);
  });
});

describe('parseWorkspace', () => {
  it('serializar y volver a leer conserva el estado salvo closedTabs', () => {
    const state: WorkspaceState = {
      tabs: [
        tab({ id: 't1', path: 'a.md', mode: 'edit', history: [null, 'a.md'], historyIndex: 1, pinned: true }),
        tab({ id: 't2', path: null, mode: 'read', history: [null] }),
      ],
      activeTabId: 't2',
      leftOpen: false,
      leftPanel: 'search',
      leftWidth: 300,
      rightOpen: true,
      rightPanel: 'outline',
      expanded: ['Notas', 'Notas/sub'],
      closedTabs: [{ path: 'x.md', mode: 'edit' }],
    };
    assert.deepEqual(parseWorkspace(serializeWorkspace(state)), { ...state, closedTabs: [] });
  });

  it('JSON inválido devuelve una copia de DEFAULT_WORKSPACE, no la referencia', () => {
    for (const input of ['{', 'null', '[]']) {
      const parsed = parseWorkspace(input);
      assert.deepEqual(parsed, DEFAULT_WORKSPACE);
      assert.notStrictEqual(parsed, DEFAULT_WORKSPACE);
      assert.notStrictEqual(parsed.tabs, DEFAULT_WORKSPACE.tabs);
    }
  });

  it('descarta pestañas con id repetido y coloca las fijadas primero (orden estable)', () => {
    const parsed = parseWorkspace(
      '{"tabs":[{"id":"a","path":"a.md"},{"id":"b","path":"b.md","pinned":true},{"id":"a","path":"dup.md"},{"id":"c","path":"c.md","pinned":true}]}',
    );
    assert.deepEqual(parsed.tabs.map((t) => t.id), ['b', 'c', 'a']);
    assert.deepEqual(parsed.tabs.map((t) => t.pinned), [true, true, false]);
    assert.equal(parsed.tabs[2]?.path, 'a.md');
  });

  it('toma path de history[historyIndex] y normaliza índices negativos, no enteros y fuera de rango', () => {
    const parsed = parseWorkspace(
      JSON.stringify({
        tabs: [
          { id: 'a', history: ['x.md', 'y.md', 'z.md'], historyIndex: 1 },
          { id: 'b', history: ['x.md', 'y.md'], historyIndex: -3 },
          { id: 'c', history: ['x.md', 'y.md'], historyIndex: 1.5 },
          { id: 'd', history: ['x.md', 'y.md'], historyIndex: 99 },
        ],
      }),
    );
    assert.equal(parsed.tabs[0]?.path, 'y.md');
    assert.equal(parsed.tabs[1]?.path, 'x.md');
    assert.equal(parsed.tabs[1]?.historyIndex, 0);
    assert.equal(parsed.tabs[2]?.path, 'y.md');
    assert.equal(parsed.tabs[2]?.historyIndex, 1);
    assert.equal(parsed.tabs[3]?.path, 'y.md');
    assert.equal(parsed.tabs[3]?.historyIndex, 1);
  });

  it('recorta el historial a MAX_HISTORY conservando lo más reciente', () => {
    const history = Array.from({ length: 60 }, (_, i) => `n${i}.md`);
    const parsed = parseWorkspace(JSON.stringify({ tabs: [{ id: 'a', history, historyIndex: 59 }] }));
    const parsedTab = parsed.tabs[0];
    assert.ok(parsedTab);
    assert.equal(parsedTab.history.length, MAX_HISTORY);
    assert.equal(parsedTab.history[0], 'n10.md');
    assert.equal(parsedTab.history[MAX_HISTORY - 1], 'n59.md');
    assert.equal(parsedTab.historyIndex, MAX_HISTORY - 1);
    assert.equal(parsedTab.path, 'n59.md');
  });

  it('activeTabId de tipo erróneo se repara a la primera pestaña o null', () => {
    assert.equal(parseWorkspace('{"tabs":[{"id":"a","path":"a.md"}],"activeTabId":7}').activeTabId, 'a');
    assert.equal(parseWorkspace('{"activeTabId":7}').activeTabId, null);
  });

  it('campos ausentes o de tipo erróneo toman el valor por defecto', () => {
    const parsed = parseWorkspace('{"tabs":"no","activeTabId":5,"leftOpen":"sí","leftPanel":"x","leftWidth":"ancha","rightOpen":1,"rightPanel":"x","expanded":"x"}');
    assert.deepEqual(parsed.tabs, []);
    assert.equal(parsed.activeTabId, null);
    assert.equal(parsed.leftOpen, true);
    assert.equal(parsed.leftPanel, 'files');
    assert.equal(parsed.leftWidth, null);
    assert.equal(parsed.rightOpen, false);
    assert.equal(parsed.rightPanel, 'outline');
    assert.deepEqual(parsed.expanded, []);
    assert.deepEqual(parsed.closedTabs, []);
  });

  it('leftWidth se acota a [200, 480]', () => {
    assert.equal(parseWorkspace('{"leftWidth":9999}').leftWidth, 480);
    assert.equal(parseWorkspace('{"leftWidth":10}').leftWidth, 200);
    assert.equal(parseWorkspace('{"leftWidth":null}').leftWidth, null);
  });

  it('descarta las pestañas sin id y repara el activeTabId', () => {
    const parsed = parseWorkspace(
      '{"tabs":[{"path":"a.md"},{"id":"t1","path":"b.md"}],"activeTabId":"inexistente"}',
    );
    assert.equal(parsed.tabs.length, 1);
    assert.equal(parsed.tabs[0]?.id, 't1');
    assert.equal(parsed.activeTabId, 't1');
  });

  it('sin pestañas, activeTabId es null', () => {
    assert.equal(parseWorkspace('{"activeTabId":"t1"}').activeTabId, null);
  });

  it('repara pestañas con campos de tipo erróneo', () => {
    const parsed = parseWorkspace(
      '{"tabs":[{"id":"t1","path":7,"mode":"otro","history":[1,"a.md",null],"historyIndex":99,"pinned":"sí"}]}',
    );
    const parsedTab = parsed.tabs[0];
    assert.ok(parsedTab);
    assert.equal(parsedTab.path, null);
    assert.equal(parsedTab.mode, 'edit');
    assert.deepEqual(parsedTab.history, ['a.md', null]);
    assert.equal(parsedTab.historyIndex, 1);
    assert.equal(parsedTab.pinned, false);
  });

  it('nunca lanza', () => {
    for (const input of ['', 'undefined', '{"tabs":', '\uFEFF{}']) {
      assert.doesNotThrow(() => parseWorkspace(input));
    }
  });
});
