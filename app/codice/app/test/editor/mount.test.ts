import '../support/dom.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { undo } from '@codemirror/commands';
import { applyExternalText, mountEditor } from '../../src/editor/index.ts';
import { makeOptions } from './support.ts';

describe('mountEditor', () => {
  it('avisa de los cambios del usuario pero no de los externos', () => {
    const changes: string[] = [];
    const view = mountEditor(document.createElement('div'), makeOptions({ text: 'uno', onChange: (text) => changes.push(text) }));
    try {
      view.dispatch({ changes: { from: 0, insert: 'X' } });
      assert.deepEqual(changes, ['Xuno']);

      applyExternalText(view, 'extXuno');
      assert.equal(view.state.doc.toString(), 'extXuno');
      assert.deepEqual(changes, ['Xuno']);
    } finally {
      view.destroy();
    }
  });

  it('applyExternalText conserva la selección y no entra en deshacer', () => {
    const view = mountEditor(document.createElement('div'), makeOptions({ text: 'uno' }));
    try {
      view.dispatch({ changes: { from: 3, insert: 'X' } }); // usuario: 'unoX'
      view.dispatch({ selection: { anchor: 4 } });

      applyExternalText(view, 'ZunoX'); // externo: inserta al principio
      assert.equal(view.state.doc.toString(), 'ZunoX');
      assert.equal(view.state.selection.main.head, 5);

      const done = undo({ state: view.state, dispatch: (transaction) => view.dispatch(transaction) });
      assert.equal(done, true);
      assert.equal(view.state.doc.toString(), 'Zuno'); // el cambio externo sigue: no está en el historial
    } finally {
      view.destroy();
    }
  });
});
