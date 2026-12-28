import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { syntaxTree } from '@codemirror/language';
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown';
import type { StateCommand } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { createEditorState } from '../../src/editor/index.ts';
import { makeOptions } from './support.ts';

function run(command: StateCommand, state: ReturnType<typeof createEditorState>) {
  let next = state;
  command({
    state,
    dispatch: (transaction) => {
      next = transaction.state;
    },
  });
  return next;
}

describe('createEditorState', () => {
  it("kind 'text' no carga el lenguaje markdown (árbol vacío)", () => {
    const state = createEditorState(makeOptions({ kind: 'text', text: '# A' }));
    assert.equal(syntaxTree(state).length, 0);
  });

  it("kind 'markdown' sí carga el lenguaje (árbol con el documento)", () => {
    const state = createEditorState(makeOptions({ kind: 'markdown', text: '# A' }));
    assert.equal(syntaxTree(state).length, 3);
  });

  it('una hora con segundos es texto corriente, no un código de emoji', () => {
    const state = createEditorState(makeOptions({ text: '## 00:00:00 — 00:30:00\n\n- **00:04:30** — a' }));
    const names: string[] = [];
    syntaxTree(state).iterate({ enter: (node) => void names.push(node.name) });
    assert.ok(names.includes('StrongEmphasis'));
    assert.ok(!names.includes('Emoji'));
  });

  it('Intro al final de una casilla continúa la tarea', () => {
    const base = createEditorState(makeOptions({ text: '- [ ] a' }));
    const state = base.update({ selection: { anchor: base.doc.length } }).state;
    assert.equal(run(insertNewlineContinueMarkup, state).doc.toString(), '- [ ] a\n- [ ] ');
  });

  it('Intro en una casilla vacía deja una línea vacía', () => {
    const base = createEditorState(makeOptions({ text: '- [ ] ' }));
    const state = base.update({ selection: { anchor: base.doc.length } }).state;
    const next = run(insertNewlineContinueMarkup, state);
    assert.equal(next.doc.toString(), '');
  });

  it('el keymap del estado incluye Intro y Mod-h', () => {
    const state = createEditorState(makeOptions({ text: '- a' }));
    const bindings = state.facet(keymap).flat();
    assert.ok(bindings.some((binding) => binding.key === 'Enter'));
    assert.ok(bindings.some((binding) => binding.key === 'Mod-h'));
  });
});
