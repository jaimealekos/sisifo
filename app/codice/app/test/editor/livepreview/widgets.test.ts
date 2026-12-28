import '../../support/dom.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { livePreview, revealedLines, type LivePreviewOptions } from '../../../src/editor/livepreview/index.ts';
import type { LinkTarget, RenderContext } from '../../../src/markdown/index.ts';

const context: RenderContext = {
  notePath: 'Nota.md',
  resolveLink: (link: LinkTarget) => `${link.target}.md`,
  resourceUrl: (vaultPath) => `codice-vault://vault/${vaultPath}`,
  embedSource: () => null,
};

const defaultOpts: LivePreviewOptions = {
  context: () => context,
  onOpenLink: () => {},
  onOpenTag: () => {},
};

function options(overrides: Partial<LivePreviewOptions>): LivePreviewOptions {
  return { ...defaultOpts, ...overrides };
}

function rect(top: number, height: number, width = 600): DOMRect {
  return {
    x: 0,
    y: top,
    top,
    left: 0,
    right: width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

function mount(doc: string, anchor = 0, opts: LivePreviewOptions = defaultOpts): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor },
      extensions: [markdown({ base: markdownLanguage }), livePreview(opts)],
    }),
  });
}

describe('widgets de la vista previa en vivo', () => {
  it('la casilla marcada se pinta y al pulsarla despacha toggleTaskAtLine', () => {
    const view = mount('texto\n- [x] hecho', 0);
    try {
      const input = view.dom.querySelector<HTMLInputElement>('input.cm-task-checkbox');
      assert.ok(input);
      assert.equal(input.checked, true);
      assert.ok(view.dom.querySelector('.cm-line.cm-task-checked'));

      input.checked = false;
      input.dispatchEvent(new Event('change'));
      assert.equal(view.state.doc.toString(), 'texto\n- [ ] hecho');
    } finally {
      view.destroy();
    }
  });

  it('la tabla se pinta como HTML del lector y al pulsarla se revela', () => {
    const doc = ['| a | b |', '| --- | --- |', '| 1 | 2 |', '', 'otra'].join('\n');
    const view = mount(doc, doc.indexOf('otra'));
    try {
      const wrapper = view.dom.querySelector<HTMLElement>('.cm-table-widget');
      assert.ok(wrapper);
      assert.ok(view.dom.querySelector('.cm-table-widget table'));
      assert.match(view.dom.textContent ?? '', /a/);

      wrapper.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      assert.ok(revealedLines(view.state).has(0));
      assert.equal(
        view.dom.querySelector('.cm-table-widget') === null,
        true,
        'no debería quedar la tabla plegada tras revelar la fuente',
      );
    } finally {
      view.destroy();
    }
  });

  it('una regla `---` se pinta como hr', () => {
    const doc = '---\n\notra';
    const view = mount(doc, doc.indexOf('otra'));
    try {
      assert.ok(view.dom.querySelector('hr.cm-hr'));
    } finally {
      view.destroy();
    }
  });

  it('una imagen markdown se pinta con la URL del vault', () => {
    const doc = '![foto](foto.png)\notra';
    const view = mount(doc, doc.indexOf('otra'));
    try {
      const img = view.dom.querySelector<HTMLImageElement>('img.cm-embed-image');
      assert.ok(img);
      assert.equal(img.getAttribute('src'), 'codice-vault://vault/foto.png');
      assert.equal(img.getAttribute('alt'), 'foto');
    } finally {
      view.destroy();
    }
  });

  it('la viñeta se sustituye por un punto', () => {
    const doc = '- item\notra';
    const view = mount(doc, doc.indexOf('otra'));
    try {
      const bullet = view.dom.querySelector('.cm-list-bullet');
      assert.ok(bullet);
      assert.equal(bullet.textContent, '•');
    } finally {
      view.destroy();
    }
  });

  it('el clic en un enlace avisa a onOpenLink con el modificador', () => {
    const calls: [string, boolean, boolean][] = [];
    const doc = '[texto](https://x.y)\notra';
    const view = mount(
      doc,
      doc.indexOf('otra'),
      options({ onOpenLink: (target, external, newTab) => calls.push([target, external, newTab]) }),
    );
    try {
      const link = view.dom.querySelector<HTMLElement>('.cm-link');
      assert.ok(link);
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ctrlKey: true }));
      assert.deepEqual(calls, [['https://x.y', true, true]]);
    } finally {
      view.destroy();
    }
  });

  it('el clic en una etiqueta avisa a onOpenTag', () => {
    const tags: string[] = [];
    const doc = '#nas nota\notra';
    const view = mount(doc, doc.indexOf('otra'), options({ onOpenTag: (tag) => tags.push(tag) }));
    try {
      const tag = view.dom.querySelector<HTMLElement>('.cm-tag');
      assert.ok(tag);
      tag.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      assert.deepEqual(tags, ['nas']);
    } finally {
      view.destroy();
    }
  });

  it('añade una propiedad nueva con el botón', () => {
    const view = mount('---\na: 1\n---\ncuerpo', 11);
    try {
      const add = view.dom.querySelector<HTMLButtonElement>('button.cm-properties-add');
      assert.ok(add);
      add.click();
      assert.match(view.state.doc.toString(), /nueva:/);
    } finally {
      view.destroy();
    }
  });

  it('quita una propiedad', () => {
    const doc = '---\na: 1\nb: 2\n---\ncuerpo';
    const view = mount(doc, doc.indexOf('cuerpo'));
    try {
      const row = view.dom.querySelector<HTMLElement>('.cm-properties-row[data-key="a"]');
      assert.ok(row);
      row.querySelector<HTMLButtonElement>('button.cm-properties-remove')?.click();
      const result = view.state.doc.toString();
      assert.match(result, /b: 2/);
      assert.doesNotMatch(result, /a:/);
    } finally {
      view.destroy();
    }
  });

  it('cambia el tipo de una propiedad desde el menú', () => {
    const view = mount('---\na: 1\n---\ncuerpo', 11);
    try {
      const typeButton = view.dom.querySelector<HTMLButtonElement>('button.cm-properties-type');
      assert.ok(typeButton);
      typeButton.click();
      const option = [...view.dom.querySelectorAll<HTMLButtonElement>('.cm-properties-type-option')].find(
        (item) => item.textContent === 'casilla',
      );
      assert.ok(option);
      option.click();
      assert.match(view.state.doc.toString(), /a: true/);
    } finally {
      view.destroy();
    }
  });

  it('cada propiedad es una fila con icono de tipo, clave y valor, sin controles nativos', () => {
    const doc = '---\na: 1\nb: 2\n---\ncuerpo';
    const view = mount(doc, doc.indexOf('cuerpo'));
    try {
      const rows = view.dom.querySelectorAll('.cm-properties-row');
      assert.equal(rows.length, 2);
      const row = view.dom.querySelector<HTMLElement>('.cm-properties-row[data-key="a"]');
      assert.ok(row);
      assert.ok(row.querySelector('.cm-properties-type svg'));
      assert.ok(row.querySelector('input.cm-properties-key'));
      assert.ok(row.querySelector('input.cm-properties-value'));
      assert.ok(row.querySelector('button.cm-properties-remove svg'));
      assert.equal(row.querySelector('select') === null, true, 'la fila no debería llevar selector de tipo');
    } finally {
      view.destroy();
    }
  });

  it('una tarea no lleva viñeta y su casilla no es la nativa', () => {
    const doc = '- [x] hecho\notra';
    const view = mount(doc, doc.indexOf('otra'));
    try {
      assert.equal(
        view.dom.querySelector('.cm-list-bullet') === null,
        true,
        'la tarea no debería llevar viñeta',
      );
      const input = view.dom.querySelector<HTMLInputElement>('input.cm-task-checkbox');
      assert.ok(input);
      assert.equal(input.checked, true);
    } finally {
      view.destroy();
    }
  });

  it('un booleano solo cambia con «true» o «false»', () => {
    const doc = '---\nflag: true\n---\ncuerpo';
    const view = mount(doc, doc.indexOf('cuerpo'));
    try {
      const input = view.dom.querySelector<HTMLInputElement>('input.cm-properties-value');
      assert.ok(input);
      input.value = 'quizá';
      input.dispatchEvent(new Event('change'));
      assert.match(view.state.doc.toString(), /flag: true/);
    } finally {
      view.destroy();
    }
  });

  it('la tarjeta de propiedades edita el valor y «Editar como texto» muestra el YAML', () => {
    const view = mount('---\na: 1\n---\ncuerpo', 11);
    try {
      assert.ok(view.dom.querySelector('.cm-properties-card'));
      const input = view.dom.querySelector<HTMLInputElement>('input.cm-properties-value');
      assert.ok(input);
      assert.equal(input.value, '1');

      input.value = '2';
      input.dispatchEvent(new Event('change'));
      assert.match(view.state.doc.toString(), /^---\na: 2\n---/);

      const toggle = view.dom.querySelector<HTMLButtonElement>('button.cm-properties-edit-text');
      assert.ok(toggle);
      toggle.click();
      assert.ok(view.dom.textContent?.includes('a: 2'));
    } finally {
      view.destroy();
    }
  });

  it('editar un valor conserva comentarios, nulos y orden del resto', () => {
    const doc = '---\n# c\na:\nb: 1\n---\ncuerpo';
    const view = mount(doc, doc.indexOf('cuerpo'));
    try {
      const input = view.dom.querySelector<HTMLInputElement>(
        '.cm-properties-row[data-key="b"] input.cm-properties-value',
      );
      assert.ok(input);
      assert.equal(input.value, '1');
      input.value = '2';
      input.dispatchEvent(new Event('change'));
      assert.equal(view.state.doc.toString(), '---\n# c\na:\nb: 2\n---\ncuerpo');
    } finally {
      view.destroy();
    }
  });

  it('añadir una propiedad conserva comentarios y nulos', () => {
    const doc = '---\n# c\na:\n---\ncuerpo';
    const view = mount(doc, doc.indexOf('cuerpo'));
    try {
      view.dom.querySelector<HTMLButtonElement>('button.cm-properties-add')?.click();
      assert.equal(view.state.doc.toString(), '---\n# c\na:\nnueva: ""\n---\ncuerpo');
    } finally {
      view.destroy();
    }
  });

  it('un valor de lista se edita dividiendo por comas y recortando', () => {
    const doc = '---\ntags:\n  - a\n  - b\n---\ncuerpo';
    const view = mount(doc, doc.indexOf('cuerpo'));
    try {
      const input = view.dom.querySelector<HTMLInputElement>('input.cm-properties-value[data-key="tags"]');
      assert.ok(input);
      assert.equal(input.value, 'a, b');
      input.value = 'a, c , d';
      input.dispatchEvent(new Event('change'));
      assert.equal(view.state.doc.toString(), '---\ntags:\n  - a\n  - c\n  - d\n---\ncuerpo');
    } finally {
      view.destroy();
    }
  });

  it('quitar la última propiedad deja el bloque vacío y la tarjeta con el botón de añadir', () => {
    const doc = '---\na: 1\n---\ncuerpo';
    const view = mount(doc, doc.indexOf('cuerpo'));
    try {
      const remove = view.dom.querySelector<HTMLButtonElement>(
        '.cm-properties-row[data-key="a"] button.cm-properties-remove',
      );
      assert.ok(remove);
      remove.click();
      assert.equal(view.state.doc.toString(), '---\n---\ncuerpo');
      assert.ok(view.dom.querySelector('.cm-properties-card'));

      const add = view.dom.querySelector<HTMLButtonElement>('button.cm-properties-add');
      assert.ok(add);
      add.click();
      assert.equal(view.state.doc.toString(), '---\nnueva: ""\n---\ncuerpo');
    } finally {
      view.destroy();
    }
  });

  it('renombrar una propiedad conserva comentarios y orden', () => {
    const doc = '---\n# c\na: 1\nb: 2\n---\ncuerpo';
    const view = mount(doc, doc.indexOf('cuerpo'));
    try {
      const name = view.dom.querySelector<HTMLInputElement>(
        '.cm-properties-row[data-key="a"] input.cm-properties-key',
      );
      assert.ok(name);
      name.value = 'z';
      name.dispatchEvent(new Event('change'));
      assert.equal(view.state.doc.toString(), '---\n# c\nz: 1\nb: 2\n---\ncuerpo');
    } finally {
      view.destroy();
    }
  });

  it('un valor objeto se muestra como YAML de solo lectura y se edita como texto', () => {
    const doc = '---\nmeta:\n  autor: ana\n  año: 2024\n---\ncuerpo';
    const view = mount(doc, doc.indexOf('cuerpo'));
    try {
      const preview = view.dom.querySelector<HTMLElement>('.cm-properties-object');
      assert.ok(preview);
      assert.doesNotMatch(preview.textContent ?? '', /\[object Object\]/);
      assert.match(preview.textContent ?? '', /autor: ana/);

      const editAsText = view.dom.querySelector<HTMLButtonElement>('button.cm-properties-object-edit');
      assert.ok(editAsText);
      editAsText.click();

      const input = view.dom.querySelector<HTMLInputElement>('input.cm-properties-value[data-key="meta"]');
      assert.ok(input);
      assert.match(input.value, /autor: ana/);
      input.value = 'autor: luis';
      input.dispatchEvent(new Event('change'));
      assert.match(view.state.doc.toString(), /meta: "autor: luis"/);
    } finally {
      view.destroy();
    }
  });

  it('el clic dentro de un enlace con el cursor dentro no lo abre', () => {
    const calls: [string, boolean, boolean][] = [];
    const doc = '[texto](https://x.y)\notra';
    const view = mount(doc, 3, options({ onOpenLink: (target, external, newTab) => calls.push([target, external, newTab]) }));
    try {
      const link = view.dom.querySelector<HTMLElement>('.cm-link');
      assert.ok(link);
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      assert.deepEqual(calls, []);
    } finally {
      view.destroy();
    }
  });

  it('al desplazarse cambia el viewport y se repintan las marcas sin errores', async (t) => {
    const error = t.mock.method(console, 'error');
    const proto = Element.prototype as unknown as { getBoundingClientRect(): DOMRect };
    const original = proto.getBoundingClientRect;
    proto.getBoundingClientRect = function getBoundingClientRect(this: Element): DOMRect {
      if (this.classList?.contains('cm-content')) {
        const scrollTop = (this.parentElement as HTMLElement | null)?.scrollTop ?? 0;
        return rect(-scrollTop, 7000);
      }
      return rect(0, 400);
    };
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    try {
      const doc = Array.from({ length: 500 }, (_, i) => `línea ${i} **x**`).join('\n');
      const view = new EditorView({
        parent,
        state: EditorState.create({
          doc,
          selection: { anchor: 0 },
          extensions: [markdown({ base: markdownLanguage }), livePreview(defaultOpts)],
        }),
      });
      try {
        assert.ok(view.dom.querySelector('.cm-strong'));
        const before = view.viewport.from;
        view.scrollDOM.scrollTop = 3000;
        view.scrollDOM.dispatchEvent(new Event('scroll'));
        view.requestMeasure();
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.notEqual(view.viewport.from, before);
        assert.ok(view.dom.querySelector('.cm-strong'));
        assert.equal(error.mock.calls.length, 0);
      } finally {
        view.destroy();
      }
    } finally {
      proto.getBoundingClientRect = original;
      parent.remove();
    }
  });

  it('un documento largo cambia de selección y se desplaza sin lanzar', () => {
    const doc = Array.from({ length: 2000 }, (_, i) => `línea ${i} **x** #tag`).join('\n');
    const view = mount(doc, 0);
    try {
      view.dispatch({ selection: { anchor: doc.length } });
      view.dispatch({ selection: { anchor: 0 } });
      view.dispatch({ effects: EditorView.scrollIntoView(Math.floor(doc.length / 2)) });
      view.requestMeasure();
      assert.ok(view.visibleRanges.length > 0);
    } finally {
      view.destroy();
    }
  });
});
