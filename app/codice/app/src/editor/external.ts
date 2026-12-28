// Aplicación de cambios externos al editor.
// Calcula el diff por caracteres con diff-match-patch y despacha cambios
// mínimos que no entran en deshacer ni disparan onChange.

import { Transaction, type ChangeSpec, type EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import DiffMatchPatch from 'diff-match-patch';

const dmp = new DiffMatchPatch();

/** Cambios mínimos entre `current` y `next`, fusionando borrados e inserciones contiguos. */
function computeChanges(current: string, next: string): ChangeSpec[] {
  if (current === next) return [];
  const diffs = dmp.diff_main(current, next);
  dmp.diff_cleanupSemantic(diffs);

  const changes: ChangeSpec[] = [];
  let oldPos = 0;
  let pending: { from: number; to: number; insert: string } | null = null;
  const flush = (): void => {
    if (pending === null) return;
    if (pending.from !== pending.to || pending.insert !== '') {
      changes.push({ from: pending.from, to: pending.to, insert: pending.insert });
    }
    pending = null;
  };

  for (const [op, data] of diffs) {
    if (op === DiffMatchPatch.DIFF_EQUAL) {
      flush();
      oldPos += data.length;
    } else if (op === DiffMatchPatch.DIFF_DELETE) {
      if (pending === null) pending = { from: oldPos, to: oldPos, insert: '' };
      pending.to += data.length;
      oldPos += data.length;
    } else {
      if (pending === null) pending = { from: oldPos, to: oldPos, insert: '' };
      pending.insert += data;
    }
  }
  flush();
  return changes;
}

/** Transacción que sustituye el documento por `text`, marcada como externa. */
export function externalTransaction(state: EditorState, text: string): Transaction {
  const changes = computeChanges(state.doc.toString(), text);
  const annotations = [Transaction.addToHistory.of(false), Transaction.remote.of(true)];
  if (changes.length === 0) return state.update({ annotations });
  return state.update({ changes, annotations });
}

/** Sustituye el documento de `view` conservando selección y scroll. */
export function applyExternalText(view: EditorView, text: string): void {
  const transaction = externalTransaction(view.state, text);
  if (!transaction.docChanged) return;
  const scroller = view.scrollDOM;
  const top = scroller.scrollTop;
  const left = scroller.scrollLeft;
  view.dispatch(transaction);
  scroller.scrollTop = top;
  scroller.scrollLeft = left;
}
