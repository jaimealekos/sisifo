import '../support/dom.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, type Transaction } from '@codemirror/state';
import { CompletionContext, insertCompletionText } from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { linkCompletionSource } from '../../src/editor/link-complete.ts';
import { mountEditor } from '../../src/editor/index.ts';
import { makeOptions } from './support.ts';

const candidates = ['Notas/Nota.md', 'Otra.md', 'Archivo/Nota.md'];

/** Teclea `text` por el inputHandler, como lo haría el usuario (closeBrackets incluido). */
function type(view: EditorView, text: string): void {
  const { from, to } = view.state.selection.main;
  const insert = (): Transaction => {
    const transaction = view.state.update({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
      userEvent: 'input.type',
    });
    view.dispatch(transaction);
    return transaction;
  };
  if (!view.state.facet(EditorView.inputHandler).some((handler) => handler(view, from, to, text, insert))) insert();
}

describe('linkCompletionSource', () => {
  it('ofrece los nombres que coinciden con la consulta', () => {
    const state = EditorState.create({ doc: '[[no' });
    const result = linkCompletionSource(() => candidates)(new CompletionContext(state, 4, true));
    assert.ok(result);
    assert.ok(!(result instanceof Promise));
    const labels = result.options.map((option) => option.label);
    assert.ok(labels.includes('Nota'));
    assert.ok(!labels.includes('Otra'));
  });

  it('inserta la ruta completa cuando el nombre está repetido', () => {
    const state = EditorState.create({ doc: '[[no' });
    const result = linkCompletionSource(() => candidates)(new CompletionContext(state, 4, true));
    assert.ok(result);
    assert.ok(!(result instanceof Promise));
    const first = result.options[0];
    assert.ok(first);
    assert.equal(first.apply, 'Notas/Nota]]');
    const apply = typeof first.apply === 'string' ? first.apply : '';
    const inserted = state.doc.toString().slice(0, result.from) + apply;
    assert.equal(inserted, '[[Notas/Nota]]');
  });

  it('no ofrece nada si no hay coincidencias', () => {
    const state = EditorState.create({ doc: '[[zz' });
    assert.equal(linkCompletionSource(() => candidates)(new CompletionContext(state, 4, true)), null);
  });
});

describe('linkCompletionSource con closeBrackets', () => {
  it('aceptar tras teclear `[[no` no duplica los `]]`', () => {
    const view = mountEditor(
      document.createElement('div'),
      makeOptions({ linkCandidates: () => candidates }),
    );
    try {
      for (const char of '[[no') type(view, char);
      assert.equal(view.state.doc.toString(), '[[no]]');
      assert.equal(view.state.selection.main.head, 4);

      const pos = view.state.selection.main.head;
      const result = linkCompletionSource(() => candidates)(new CompletionContext(view.state, pos, false));
      assert.ok(result && !(result instanceof Promise));
      const option = result.options.find((candidate) => candidate.label === 'Nota');
      assert.ok(option);
      const apply = typeof option.apply === 'string' ? option.apply : option.label;
      view.dispatch(insertCompletionText(view.state, apply, result.from, result.to ?? pos));
      assert.equal(view.state.doc.toString(), '[[Notas/Nota]]');
      assert.equal(view.state.selection.main.head, 14);
    } finally {
      view.destroy();
    }
  });
});

describe('linkCompletionSource con alias', () => {
  it('ignora lo que sigue a `|` al consultar', () => {
    const state = EditorState.create({ doc: '[[no|', selection: { anchor: 5 } });
    const result = linkCompletionSource(() => candidates)(new CompletionContext(state, 5, false));
    assert.ok(result && !(result instanceof Promise));
    const labels = result.options.map((option) => option.label);
    assert.ok(labels.includes('Nota'));
    assert.ok(!labels.includes('Otra'));
  });

  it('al aceptar con texto tras el cursor sustituye solo hasta el `|`', () => {
    const state = EditorState.create({ doc: '[[nota|alias]]', selection: { anchor: 4 } });
    const result = linkCompletionSource(() => ['Nota2.md'])(new CompletionContext(state, 4, false));
    assert.ok(result && !(result instanceof Promise));
    const option = result.options[0];
    assert.ok(option);
    const apply = typeof option.apply === 'string' ? option.apply : option.label;
    assert.equal(apply, 'Nota2');
    const next = state.update(insertCompletionText(state, apply, result.from, result.to ?? 4)).state;
    assert.equal(next.doc.toString(), '[[Nota2|alias]]');
  });

  it('al aceptar con `]]` presentes deja el cursor después de ellos', () => {
    const state = EditorState.create({ doc: '[[no]]', selection: { anchor: 4 } });
    const result = linkCompletionSource(() => candidates)(new CompletionContext(state, 4, false));
    assert.ok(result && !(result instanceof Promise));
    const option = result.options.find((candidate) => candidate.label === 'Nota');
    assert.ok(option);
    const apply = typeof option.apply === 'string' ? option.apply : option.label;
    const next = state.update(insertCompletionText(state, apply, result.from, result.to ?? 4)).state;
    assert.equal(next.doc.toString(), '[[Notas/Nota]]');
    assert.equal(next.selection.main.head, 14);
  });
});
