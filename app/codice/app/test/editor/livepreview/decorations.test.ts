import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EditorSelection, EditorState, type Range } from '@codemirror/state';
import { Decoration } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { computeDecorations, revealedLines, type LivePreviewOptions } from '../../../src/editor/livepreview/index.ts';
import { TableWidget } from '../../../src/editor/livepreview/widgets/table.ts';
import { CalloutTitleWidget } from '../../../src/editor/livepreview/widgets/callout.ts';
import type { LinkTarget, RenderContext } from '../../../src/markdown/index.ts';

interface Spec {
  class?: string;
  widget?: unknown;
  attributes?: Record<string, string>;
}

const resolveLink = (link: LinkTarget, fromPath: string): string | null => {
  if (link.target.startsWith('Falta')) return null;
  return fromPath.includes('/') ? `${fromPath.slice(0, fromPath.lastIndexOf('/'))}/${link.target}.md` : `${link.target}.md`;
};

const context: RenderContext = {
  notePath: 'Nota.md',
  resolveLink,
  resourceUrl: (vaultPath) => `codice-vault://vault/${vaultPath}`,
  embedSource: () => null,
};

const opts: LivePreviewOptions = {
  context: () => context,
  onOpenLink: () => {},
  onOpenTag: () => {},
};

function makeState(doc: string, anchor = doc.length): EditorState {
  return EditorState.create({
    doc,
    selection: { anchor },
    extensions: [markdown({ base: markdownLanguage }), EditorState.allowMultipleSelections.of(true)],
  });
}

function spec(decoration: Decoration): Spec {
  return decoration.spec as Spec;
}

function plainReplaces(ranges: Range<Decoration>[], from: number, to: number): Range<Decoration>[] {
  return ranges.filter(
    (range) => range.from >= from && range.to <= to && Object.keys(spec(range.value)).length === 0,
  );
}

function withClass(ranges: Range<Decoration>[], className: string): Range<Decoration>[] {
  return ranges.filter((range) => spec(range.value).class === className);
}

describe('revealedLines', () => {
  it('una selección que abarca las líneas 2–4 (0-based) las revela todas', () => {
    const doc = Array.from({ length: 9 }, (_, i) => `l${i}`).join('\n');
    const base = makeState(doc);
    const selection = EditorSelection.create([
      EditorSelection.range(base.doc.line(3).from, base.doc.line(5).to),
    ]);
    const state = base.update({ selection }).state;
    assert.deepEqual([...revealedLines(state)].sort((a, b) => a - b), [2, 3, 4]);
  });

  it('dos cursores en las líneas 1 y 7 revelan {1,7}', () => {
    const doc = Array.from({ length: 9 }, (_, i) => `l${i}`).join('\n');
    const base = makeState(doc);
    const selection = EditorSelection.create([
      EditorSelection.cursor(base.doc.line(2).from),
      EditorSelection.cursor(base.doc.line(8).from),
    ]);
    const state = base.update({ selection }).state;
    assert.deepEqual([...revealedLines(state)].sort((a, b) => a - b), [1, 7]);
  });
});

describe('computeDecorations', () => {
  it('oculta `## ` fuera de la línea del cursor y deja la clase cm-header-2', () => {
    const doc = '## Título\n\notra';
    const hidden = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    assert.equal(plainReplaces(hidden, 0, 3).length, 1);
    assert.equal(withClass(hidden, 'cm-header-2').length, 1);

    const visible = computeDecorations(makeState(doc, 0), opts);
    assert.equal(plainReplaces(visible, 0, 3).length, 0);
    assert.equal(withClass(visible, 'cm-header-2').length, 1);
  });

  it('`**negrita**` oculta las dos marcas y marca el contenido con cm-strong', () => {
    const doc = '**negrita**\n\notra';
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    assert.equal(plainReplaces(ranges, 0, 11).length, 2);
    const mark = withClass(ranges, 'cm-strong')[0];
    assert.ok(mark);
    assert.equal(mark.from, 2);
    assert.equal(mark.to, 9);
  });

  it('`[[Carpeta/Nota|alias]]` deja visible «alias» con cm-link', () => {
    const doc = '[[Carpeta/Nota|alias]]\notra';
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    const mark = withClass(ranges, 'cm-link')[0];
    assert.ok(mark);
    assert.equal(mark.from, 15);
    assert.equal(mark.to, 20);
    assert.ok(!spec(mark.value).class?.includes('is-unresolved'));
  });

  it('un wikilink sin resolver lleva is-unresolved', () => {
    const doc = '[[Falta|x]]\notra';
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    const mark = withClass(ranges, 'cm-link is-unresolved')[0];
    assert.ok(mark);
    assert.equal(mark.from, 8);
    assert.equal(mark.to, 9);
  });

  it('`[texto](https://x.y)` deja visible «texto» con cm-link', () => {
    const doc = '[texto](https://x.y)\notra';
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    const mark = withClass(ranges, 'cm-link')[0];
    assert.ok(mark);
    assert.equal(mark.from, 1);
    assert.equal(mark.to, 6);
    assert.equal(spec(mark.value).attributes?.['data-external'], 'true');
  });

  it('no aplica resaltado ni etiquetas dentro de código en línea', () => {
    const doc = '`a #tag ==x==`\notra';
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    assert.equal(withClass(ranges, 'cm-inline-code').length, 1);
    assert.equal(withClass(ranges, 'cm-tag').length, 0);
    assert.equal(withClass(ranges, 'cm-highlight').length, 0);
  });

  it('no aplica resaltado dentro de la URL de un enlace', () => {
    const doc = '[texto](https://x.y/?q==x==)\notra';
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    assert.equal(withClass(ranges, 'cm-highlight').length, 0);
  });

  it('`%% nota %%` oculta las marcas y deja el texto con cm-comment', () => {
    const doc = '%% nota %%\notra';
    const hidden = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    assert.equal(plainReplaces(hidden, 0, 10).length, 2);
    const mark = withClass(hidden, 'cm-comment')[0];
    assert.ok(mark);
    assert.equal(mark.from, 2);
    assert.equal(mark.to, 8);

    const visible = computeDecorations(makeState(doc, 4), opts);
    assert.equal(plainReplaces(visible, 0, 10).length, 0);
    assert.equal(withClass(visible, 'cm-comment').length, 1);
  });

  it('un bloque de código cercado lleva cm-codeblock y no decora énfasis dentro', () => {
    const doc = ['```js', 'const a = 1; // **x**', '```', 'otra'].join('\n');
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    assert.equal(withClass(ranges, 'cm-codeblock').length, 3);
    assert.equal(withClass(ranges, 'cm-strong').length, 0);
    assert.ok(plainReplaces(ranges, 0, 5).length >= 1);
  });

  it('una tabla fuera de la línea del cursor se sustituye por un widget de bloque', () => {
    const doc = ['| a | b |', '| --- | --- |', '| 1 | 2 |', '', 'otra'].join('\n');
    const hidden = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    const tables = hidden.filter((range) => spec(range.value).widget instanceof TableWidget);
    assert.equal(tables.length, 1);

    const tableLine = makeState(doc, doc.indexOf('| 1'));
    const revealed = computeDecorations(tableLine, opts);
    assert.equal(revealed.filter((range) => spec(range.value).widget instanceof TableWidget).length, 0);
    assert.ok(revealedLines(tableLine).has(2));
  });

  it('un callout marca sus líneas y sustituye el título fuera de reveladas', () => {
    const doc = ['> [!tip] Ojo', '> texto', '', 'otra'].join('\n');
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    const calloutLines = withClass(ranges, 'cm-callout');
    assert.equal(calloutLines.length, 2);
    for (const line of calloutLines) assert.equal(spec(line.value).attributes?.['data-callout'], 'tip');
    assert.equal(ranges.filter((range) => spec(range.value).widget instanceof CalloutTitleWidget).length, 1);
  });
});

describe('tareas y título de callout', () => {
  it('el marcador «- » de una tarea se oculta fuera de la línea del cursor', () => {
    const doc = '- [ ] hacer\notra';
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    const hidden = plainReplaces(ranges, 0, 2);
    assert.equal(hidden.length, 1);
    assert.deepEqual([hidden[0]!.from, hidden[0]!.to], [0, 2]);
  });

  it('en la línea del cursor la tarea muestra el markdown', () => {
    const doc = '- [ ] hacer\notra';
    const ranges = computeDecorations(makeState(doc, 3), opts);
    assert.equal(plainReplaces(ranges, 0, 2).length, 0);
  });

  it('el título del callout es un reemplazo en línea que no oculta la línea', () => {
    const doc = ['> [!tip] Ojo', '> texto', '', 'otra'].join('\n');
    const ranges = computeDecorations(makeState(doc, doc.indexOf('otra')), opts);
    const title = ranges.find((range) => spec(range.value).widget instanceof CalloutTitleWidget);
    assert.ok(title);
    assert.equal((title.value as unknown as { block: boolean }).block, false);
    assert.equal(withClass(ranges, 'cm-callout-start').length, 1);
  });
});

describe('revelado con el cursor dentro del elemento', () => {
  const cases: { name: string; doc: string; anchor: number; from: number; to: number; className: string }[] = [
    { name: 'énfasis', doc: '**negrita**\notra', anchor: 5, from: 0, to: 11, className: 'cm-strong' },
    { name: 'código en línea', doc: '`código`\notra', anchor: 4, from: 0, to: 8, className: 'cm-inline-code' },
    { name: 'enlace markdown', doc: '[texto](https://x.y)\notra', anchor: 3, from: 0, to: 19, className: 'cm-link' },
    { name: 'wikilink', doc: '[[Carpeta/Nota|alias]]\notra', anchor: 15, from: 0, to: 21, className: 'cm-link' },
  ];

  for (const item of cases) {
    it(`muestra las marcas de ${item.name} sin ocultarlas`, () => {
      const ranges = computeDecorations(makeState(item.doc, item.anchor), opts);
      assert.equal(plainReplaces(ranges, item.from, item.to).length, 0, 'no debería ocultar marcas');
      assert.ok(withClass(ranges, item.className).length >= 1, `falta la clase ${item.className}`);
    });
  }
});

describe('computeDecorations y documento grande', () => {
  it('solo decora el rango visible: el número no crece con el documento', () => {
    const build = (lines: number): string =>
      Array.from({ length: lines }, (_, i) => `línea ${i} con **negrita**`).join('\n');

    const count = (doc: string): number => {
      const state = EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [markdown({ base: markdownLanguage })],
      });
      return computeDecorations(state, opts, [{ from: 0, to: 200 }]).length;
    };

    const small = count(build(100));
    const huge = count(build(20000));
    assert.ok(small < 100, `esperaba pocas decoraciones, hay ${small}`);
    assert.equal(huge, small);
  });
});

describe('sangría francesa en listas', () => {
  function listLines(doc: string, anchor: number): Range<Decoration>[] {
    return withClass(computeDecorations(makeState(doc, anchor), opts), 'cm-list-line');
  }

  it('`- texto` recibe la decoración de línea con nivel 0', () => {
    const doc = 'fuera\n- texto';
    const lines = listLines(doc, 0);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]!.from, doc.indexOf('- texto'));
    assert.equal(spec(lines[0]!.value).attributes?.style, '--list-level: 0');
  });

  it('`*` y `+` también la reciben', () => {
    assert.equal(listLines('* a\n+ b', 0).length, 2);
  });

  it('sangría con tabulador o cuatro espacios: nivel 1', () => {
    for (const doc of ['- a\n\t- b', '- a\n    - b']) {
      const lines = listLines(doc, 0);
      assert.equal(lines.length, 2);
      assert.equal(spec(lines[1]!.value).attributes?.style, '--list-level: 1');
    }
  });

  it('oculta la sangría inicial fuera de la línea del cursor y la deja en la del cursor', () => {
    const doc = '- a\n    - b';
    const start = doc.indexOf('    - b');
    assert.equal(plainReplaces(computeDecorations(makeState(doc, 0), opts), start, start + 4).length, 1);
    assert.equal(plainReplaces(computeDecorations(makeState(doc, doc.length), opts), start, start + 4).length, 0);
  });

  it('las tareas `- [ ] x` la reciben', () => {
    const lines = listLines('fuera\n- [ ] tarea\n- [x] hecha', 0);
    assert.equal(lines.length, 2);
  });

  it('con el cursor en `    - b` el nivel es 0 y fuera del cursor es 1', () => {
    const doc = '- a\n    - b';
    const inside = listLines(doc, doc.length);
    assert.equal(spec(inside[1]!.value).attributes?.style, '--list-level: 0');
    const outside = listLines(doc, 0);
    assert.equal(spec(outside[1]!.value).attributes?.style, '--list-level: 1');
  });

  it('`> - a` sustituye el `-` por la viñeta y no recibe cm-list-line', () => {
    const doc = '> - a\n\notra';
    const ranges = computeDecorations(makeState(doc, doc.length), opts);
    assert.equal(withClass(ranges, 'cm-list-line').length, 0);
    const bullets = ranges.filter((range) => range.from === 2 && range.to === 3 && spec(range.value).widget !== undefined);
    assert.equal(bullets.length, 1);
  });

  it('párrafos, citas y código no la reciben', () => {
    assert.equal(listLines('párrafo\n\n> cita\n\n```\n- no\n```', 0).length, 0);
  });
});
