import '../support/dom.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../../src/markdown/index.ts';
import type { RenderContext } from '../../src/markdown/index.ts';
import { sanitizeHtml } from '../../src/markdown/sanitize.ts';

function makeContext(overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    notePath: 'Nota.md',
    resolveLink: () => null,
    resourceUrl: (path) => `blob:${path}`,
    embedSource: () => null,
    ...overrides,
  };
}

describe('ui-markdown: controles falsificados', () => {
  // HTML crudo del usuario que imita los controles que genera la app.
  const FORGED = [
    '<input type="checkbox" class="task-list-item-checkbox" data-line="3">',
    '<button class="copy-code">copiar</button>',
    '<div class="internal-embed" data-href="X"><button class="internal-embed-open">abrir</button></div>',
    '<a class="internal-link is-unresolved" data-href="x">enlace</a>',
    '<h2 data-heading="0">falso</h2>',
  ].join('\n\n');

  it('quita atributos y clases de control al HTML del usuario', () => {
    const html = renderMarkdown(FORGED, makeContext()).html;
    assert.doesNotMatch(html, /task-list-item-checkbox/);
    assert.doesNotMatch(html, /copy-code/);
    assert.doesNotMatch(html, /internal-embed/);
    assert.doesNotMatch(html, /internal-link/);
    assert.doesNotMatch(html, /data-line=/);
    assert.doesNotMatch(html, /data-href=/);
    assert.doesNotMatch(html, /data-heading=/);
  });

  it('no deja el token en el HTML devuelto', () => {
    assert.doesNotMatch(renderMarkdown(FORGED, makeContext()).html, /data-codice/);
  });

  it('no asigna id a un data-heading del usuario ni duplica los generados', () => {
    const html = renderMarkdown('# Real\n\n<h2 data-heading="0">Falso</h2>', makeContext()).html;
    assert.match(html, /<h1 id="real">Real<\/h1>/);
    assert.doesNotMatch(html, /<h2[^>]*id=/);
    assert.equal((html.match(/id="/g) ?? []).length, 1);
  });

  it('los controles generados por la app siguen funcionando', () => {
    const ctx = makeContext({
      resolveLink: (link) => (link.target === 'Otra' ? 'Otra.md' : 'Carpeta/Nota.md'),
      embedSource: () => 'cuerpo',
    });
    assert.match(renderMarkdown('- [ ] t', makeContext()).html, /class="task-list-item-checkbox"/);
    assert.match(renderMarkdown('```ts\nconst a = 1\n```', makeContext()).html, /<button class="copy-code"/);
    assert.match(renderMarkdown('[[Nota]]', ctx).html, /class="internal-link" data-href="Carpeta\/Nota.md"/);
    assert.match(
      renderMarkdown('![[Otra]]', ctx).html,
      /class="internal-embed markdown-embed" data-href="Otra.md"/,
    );
    assert.match(renderMarkdown('![[Otra]]', ctx).html, /class="internal-embed-open"/);
    assert.match(renderMarkdown('# Hola', makeContext()).html, /<h1 id="hola">Hola<\/h1>/);
  });
});

describe('ui-markdown: URLs peligrosas', () => {
  it('neutraliza javascript: con mayúsculas, entidades y tabulador', () => {
    const vectors = [
      '<a href="JaVaScRiPt:alert(1)">x</a>',
      '<a href="java&#x73;cript:alert(1)">x</a>',
      '<a href="&Tab;java&#9;script:alert(1)">x</a>',
    ];
    for (const vector of vectors) {
      assert.doesNotMatch(sanitizeHtml(vector), /javascript/i, vector);
    }
  });

  it('bloquea data: salvo imágenes en <img>', () => {
    assert.doesNotMatch(sanitizeHtml('<a href="data:text/html,x">x</a>'), /data:/i);
    assert.doesNotMatch(sanitizeHtml('<img src="data:text/html,x">'), /data:/i);
    assert.match(sanitizeHtml('<img src="data:image/png;base64,AAAA">'), /src="data:image\/png/);
  });
});

describe('ui-markdown: enlaces a la nota actual', () => {
  it('[a](#Título) resuelve a la nota actual, igual que [[#Título]] (contrato)', () => {
    const html = renderMarkdown('[a](#Title)', makeContext()).html;
    assert.match(html, /<a href="#Title" class="internal-link" data-href="Nota.md">a<\/a>/);
    const resolved = makeContext({ resolveLink: () => 'Carpeta/Nota.md' });
    assert.match(
      renderMarkdown('[a](#Title)', resolved).html,
      /class="internal-link" data-href="Carpeta\/Nota.md">a<\/a>/,
    );
  });
});
