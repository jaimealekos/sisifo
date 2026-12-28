import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, type StateCommand } from '@codemirror/state';
import {
  indentList,
  insertLink,
  outdentList,
  setHeading,
  toggleBold,
  toggleBulletList,
  toggleHighlight,
  toggleInlineCode,
  toggleItalic,
  toggleNumberedList,
  toggleQuote,
  toggleStrikethrough,
  toggleTask,
  toggleTaskAtLine,
  toggleTaskInText,
} from '../../src/editor/index.ts';

function state(doc: string, selection?: { anchor: number; head?: number }): EditorState {
  return EditorState.create({ doc, selection });
}

function run(command: StateCommand, current: EditorState): EditorState {
  let next = current;
  command({
    state: current,
    dispatch: (transaction) => {
      next = transaction.state;
    },
  });
  return next;
}

function applies(command: StateCommand, current: EditorState): boolean {
  return command({ state: current, dispatch: () => {} });
}

describe('toggleBold', () => {
  it('envuelve la selección y la desenvuelve al repetir', () => {
    let s = state('hola', { anchor: 0, head: 4 });
    s = run(toggleBold, s);
    assert.equal(s.doc.toString(), '**hola**');
    s = run(toggleBold, s);
    assert.equal(s.doc.toString(), 'hola');
  });

  it('sin selección envuelve la palabra bajo el cursor', () => {
    const s = run(toggleBold, state('hola', { anchor: 2 }));
    assert.equal(s.doc.toString(), '**hola**');
  });

  it('sin palabra inserta las marcas con el cursor en medio', () => {
    const s = run(toggleBold, state('', { anchor: 0 }));
    assert.equal(s.doc.toString(), '****');
    assert.equal(s.selection.main.head, 2);
  });
});

describe('toggleItalic', () => {
  it('no deshace la negrita al cursor sobre una palabra en `**hola**`', () => {
    const s = run(toggleItalic, state('**hola**', { anchor: 4 }));
    assert.notEqual(s.doc.toString(), '*hola*');
    assert.equal(s.doc.toString(), '***hola***');
  });

  it('no deshace la negrita con `**hola**` seleccionado', () => {
    const s = run(toggleItalic, state('**hola**', { anchor: 0, head: 8 }));
    assert.notEqual(s.doc.toString(), '*hola*');
    assert.equal(s.doc.toString(), '***hola***');
  });
});

describe('marcas de asterisco solapadas', () => {
  it('cursiva dentro de negrita añade y quita su capa (cursor dentro)', () => {
    let s = run(toggleItalic, state('**hola**', { anchor: 4 }));
    assert.equal(s.doc.toString(), '***hola***');
    s = run(toggleItalic, s);
    assert.equal(s.doc.toString(), '**hola**');
  });

  it('cursiva dentro de negrita añade y quita su capa (palabra seleccionada)', () => {
    let s = run(toggleItalic, state('**hola**', { anchor: 2, head: 6 }));
    assert.equal(s.doc.toString(), '***hola***');
    s = run(toggleItalic, s);
    assert.equal(s.doc.toString(), '**hola**');
  });

  it('negrita sobre negrita+cursiva quita solo la negrita (cursor dentro)', () => {
    let s = run(toggleBold, state('***hola***', { anchor: 4 }));
    assert.equal(s.doc.toString(), '*hola*');
    s = run(toggleBold, s);
    assert.equal(s.doc.toString(), '***hola***');
  });

  it('negrita sobre negrita+cursiva quita solo la negrita (selección completa)', () => {
    const s = run(toggleBold, state('***hola***', { anchor: 0, head: 10 }));
    assert.equal(s.doc.toString(), '*hola*');
  });

  it('cursiva sobre negrita+cursiva quita solo la cursiva (selección completa)', () => {
    const s = run(toggleItalic, state('***hola***', { anchor: 0, head: 10 }));
    assert.equal(s.doc.toString(), '**hola**');
  });
});

describe('toggleStrikethrough', () => {
  it('envuelve la selección y la desenvuelve al repetir', () => {
    let s = state('hola', { anchor: 0, head: 4 });
    s = run(toggleStrikethrough, s);
    assert.equal(s.doc.toString(), '~~hola~~');
    s = run(toggleStrikethrough, s);
    assert.equal(s.doc.toString(), 'hola');
  });
});

describe('toggleHighlight', () => {
  it('envuelve la selección y la desenvuelve al repetir', () => {
    let s = state('hola', { anchor: 0, head: 4 });
    s = run(toggleHighlight, s);
    assert.equal(s.doc.toString(), '==hola==');
    s = run(toggleHighlight, s);
    assert.equal(s.doc.toString(), 'hola');
  });
});

describe('toggleInlineCode', () => {
  it('envuelve la selección y la desenvuelve al repetir', () => {
    let s = state('hola', { anchor: 0, head: 4 });
    s = run(toggleInlineCode, s);
    assert.equal(s.doc.toString(), '`hola`');
    s = run(toggleInlineCode, s);
    assert.equal(s.doc.toString(), 'hola');
  });
});

describe('toggleBulletList', () => {
  it('crea la viñeta y la quita', () => {
    let s = run(toggleBulletList, state('texto'));
    assert.equal(s.doc.toString(), '- texto');
    s = run(toggleBulletList, s);
    assert.equal(s.doc.toString(), 'texto');
  });
});

describe('toggleNumberedList', () => {
  it('crea el número y lo quita', () => {
    let s = run(toggleNumberedList, state('texto'));
    assert.equal(s.doc.toString(), '1. texto');
    s = run(toggleNumberedList, s);
    assert.equal(s.doc.toString(), 'texto');
  });
});

describe('toggleQuote', () => {
  it('crea la cita y la quita', () => {
    let s = run(toggleQuote, state('texto'));
    assert.equal(s.doc.toString(), '> texto');
    s = run(toggleQuote, s);
    assert.equal(s.doc.toString(), 'texto');
  });
});

describe('setHeading', () => {
  it('fija y quita el título', () => {
    assert.equal(run(setHeading(2), state('# A')).doc.toString(), '## A');
    assert.equal(run(setHeading(0), state('## A')).doc.toString(), 'A');
    assert.equal(run(setHeading(0), state('# A')).doc.toString(), 'A');
  });
});

describe('toggleTask', () => {
  it('crea la casilla y alterna su estado', () => {
    assert.equal(run(toggleTask, state('texto')).doc.toString(), '- [ ] texto');
    assert.equal(run(toggleTask, state('- [ ] texto')).doc.toString(), '- [x] texto');
    assert.equal(run(toggleTask, state('- [x] texto')).doc.toString(), '- [ ] texto');
  });
});

describe('toggleTaskAtLine', () => {
  it('devuelve null si la línea no tiene casilla', () => {
    assert.equal(toggleTaskAtLine(state('a\nb\nc'), 2), null);
  });

  it('alterna la casilla de la línea dada', () => {
    const transaction = toggleTaskAtLine(state('a\n- [ ] b'), 1);
    assert.ok(transaction);
    assert.equal(transaction.state.doc.toString(), 'a\n- [x] b');
  });
});

describe('toggleTaskInText', () => {
  it('alterna la casilla de la línea y conserva los saltos', () => {
    assert.equal(toggleTaskInText('a\n- [ ] b', 1), 'a\n- [x] b');
    assert.equal(toggleTaskInText('a\n\n- [ ] b', 2), 'a\n\n- [x] b');
  });

  it('devuelve null si la línea no tiene casilla', () => {
    assert.equal(toggleTaskInText('a', 0), null);
    assert.equal(toggleTaskInText('a\n\n- [ ] b', 1), null);
  });

  it('conserva los finales de línea CRLF', () => {
    assert.equal(toggleTaskInText('a\r\n- [ ] b\r\n', 1), 'a\r\n- [x] b\r\n');
  });
});

describe('indentList / outdentList', () => {
  it('sangra la viñeta con un tabulador y lo deshace', () => {
    let s = state('- a\n- b', { anchor: 5 });
    s = run(indentList, s);
    assert.equal(s.doc.toString(), '- a\n\t- b');
    s = run(outdentList, s);
    assert.equal(s.doc.toString(), '- a\n- b');
  });

  it('no aplica sobre un párrafo', () => {
    assert.equal(applies(indentList, state('párrafo')), false);
    assert.equal(applies(outdentList, state('párrafo')), false);
  });
});

describe('insertLink', () => {
  it('sin selección deja el cursor dentro de [[ ]]', () => {
    const s = run(insertLink, state('', { anchor: 0 }));
    assert.equal(s.doc.toString(), '[[]]');
    assert.equal(s.selection.main.head, 2);
  });

  it('con selección la envuelve', () => {
    const s = run(insertLink, state('Nota', { anchor: 0, head: 4 }));
    assert.equal(s.doc.toString(), '[[Nota]]');
  });
});
