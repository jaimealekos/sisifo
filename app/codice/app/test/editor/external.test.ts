import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, Transaction } from '@codemirror/state';
import { externalTransaction } from '../../src/editor/index.ts';

describe('externalTransaction', () => {
  it('mantiene el cursor: inserción delante lo mueve, detrás no', () => {
    const original = EditorState.create({ doc: '0123456789abc', selection: { anchor: 10 } });

    const front = externalTransaction(original, 'XX0123456789abc');
    assert.equal(front.state.doc.toString(), 'XX0123456789abc');
    assert.equal(front.state.selection.main.head, 12);

    const back = externalTransaction(original, '0123456789abcXX');
    assert.equal(back.state.doc.toString(), '0123456789abcXX');
    assert.equal(back.state.selection.main.head, 10);
  });

  it('se marca como externa (addToHistory false y remote)', () => {
    const original = EditorState.create({ doc: 'uno' });
    const transaction = externalTransaction(original, 'dos');
    assert.equal(transaction.annotation(Transaction.addToHistory), false);
    assert.equal(transaction.annotation(Transaction.remote), true);
  });

  it('un texto idéntico no produce cambios', () => {
    const original = EditorState.create({ doc: 'igual' });
    const transaction = externalTransaction(original, 'igual');
    assert.equal(transaction.docChanged, false);
    assert.equal(transaction.annotation(Transaction.addToHistory), false);
  });
});
