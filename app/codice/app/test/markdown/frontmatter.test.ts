import '../support/dom.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter, updateFrontmatter, renderMarkdown } from '../../src/markdown/index.ts';
import type { RenderContext } from '../../src/markdown/index.ts';

function makeContext(): RenderContext {
  return {
    notePath: 'Nota.md',
    resolveLink: () => null,
    resourceUrl: (path) => `blob:${path}`,
    embedSource: () => null,
  };
}

describe('frontmatter', () => {
  it('lee las propiedades y no las pinta (criterio 10)', () => {
    const source = '---\ntitle: A\ntags: [x]\n---\ntexto';
    const fm = parseFrontmatter(source);
    assert.equal(fm.lines, 4);
    assert.equal(fm.body, 'texto');
    assert.equal(fm.error, null);
    assert.deepEqual(fm.data, { title: 'A', tags: ['x'] });

    const html = renderMarkdown(source, makeContext()).html;
    assert.doesNotMatch(html, /title: A/);
    assert.match(html, /texto/);
  });

  it('YAML roto da error y se pinta como código yaml (criterio 10)', () => {
    const fm = parseFrontmatter('---\ntitle: [\n---\ntexto');
    assert.notEqual(fm.error, null);
    const html = renderMarkdown('---\ntitle: [\n---\ntexto', makeContext()).html;
    assert.match(html, /class="language-yaml"/);
  });

  it('updateFrontmatter sustituye, quita y añade (criterio 15)', () => {
    const source = '---\na: 1\n---\ncuerpo';
    assert.equal(updateFrontmatter(source, { a: 2, b: 'x' }), '---\na: 2\nb: x\n---\ncuerpo');
    assert.equal(updateFrontmatter(source, {}), 'cuerpo');
    assert.equal(updateFrontmatter('hola', { a: 2 }), '---\na: 2\n---\nhola');
  });
});
