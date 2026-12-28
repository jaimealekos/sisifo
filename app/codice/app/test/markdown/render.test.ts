import '../support/dom.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../../src/markdown/index.ts';
import type { LinkTarget, RenderContext } from '../../src/markdown/index.ts';

function makeContext(overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    notePath: 'Nota.md',
    resolveLink: () => null,
    resourceUrl: (path) => `blob:${path}`,
    embedSource: () => null,
    ...overrides,
  };
}

describe('renderMarkdown', () => {
  it('pinta encabezados con id de slug y los recoge (criterio 1)', () => {
    const result = renderMarkdown('# Hola', makeContext());
    assert.match(result.html, /<h1 id="hola">Hola<\/h1>/);
    assert.deepEqual(result.headings, [{ level: 1, text: 'Hola', line: 0, slug: 'hola' }]);
  });

  it('alinea las columnas de una tabla GFM (criterio 2)', () => {
    const result = renderMarkdown('| a | b |\n| :--: | --: |\n| 1 | 2 |', makeContext());
    assert.match(result.html, /<th style="text-align:center">a<\/th>/);
  });

  it('pinta tareas con data-line relativo al frontmatter (criterio 3)', () => {
    const result = renderMarkdown('- [x] hecho', makeContext());
    assert.match(result.html, /<li class="task-list-item is-checked">/);
    assert.match(result.html, /<input type="checkbox"[^>]*checked[^>]*data-line="0"/);
    assert.doesNotMatch(result.html, /task-list-item-checkbox[^>]*disabled/);

    const withFrontmatter = renderMarkdown('---\ntitle: A\ntags: [x]\n---\n- [x] hecho', makeContext());
    assert.match(withFrontmatter.html, /data-line="4"/);
  });

  it('resuelve wikilinks y marca los que no existen (criterio 4)', () => {
    const ctx = makeContext({ resolveLink: () => 'Carpeta/Nota.md' });
    assert.match(renderMarkdown('[[Nota|alias]]', ctx).html, /<a class="internal-link" data-href="Carpeta\/Nota.md">alias<\/a>/);
    assert.match(renderMarkdown('[[Nota]]', makeContext()).html, /<a class="internal-link is-unresolved" data-href="Nota">Nota<\/a>/);
  });

  it('incrusta imágenes con ancho (criterio 5)', () => {
    const ctx = makeContext({ resolveLink: () => 'foto.png' });
    const html = renderMarkdown('![[foto.png|300]]', ctx).html;
    assert.match(html, /<img src="blob:foto\.png"[^>]*width="300">/);
  });

  it('pinta callouts y sus alias (criterio 6)', () => {
    const closed = renderMarkdown('> [!warning]- Cuidado\n> texto', makeContext()).html;
    assert.match(closed, /<details class="callout" data-callout="warning">/);
    assert.doesNotMatch(closed, /<details[^>]*\bopen\b/);
    assert.match(closed, /Cuidado/);
    assert.match(renderMarkdown('> [!faq] ¿?', makeContext()).html, /data-callout="question"/);
    assert.match(renderMarkdown('> [!raro] x', makeContext()).html, /data-callout="note"/);
  });

  it('pinta etiquetas y descarta las que no lo son (criterio 7)', () => {
    const html = renderMarkdown('#idea\n\n`#no`\n\n#2026\n\n#a/b', makeContext()).html;
    assert.match(html, /data-tag="idea"/);
    assert.match(html, /data-tag="a\/b"/);
    assert.doesNotMatch(html, /data-tag="no"/);
    assert.doesNotMatch(html, /data-tag="2026"/);
  });

  it('pinta resaltado y oculta comentarios (criterio 8)', () => {
    const html = renderMarkdown('==x== y %%oculto%% fin', makeContext()).html;
    assert.match(html, /<mark>x<\/mark>/);
    assert.doesNotMatch(html, /oculto/);
  });

  it('sanea HTML y enlaces peligrosos (criterio 9)', () => {
    const html = renderMarkdown('<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1))', makeContext()).html;
    assert.doesNotMatch(html, /onerror/i);
    assert.doesNotMatch(html, /<a[^>]*javascript:/i);
  });

  it('respeta los saltos de línea simples (criterio 13)', () => {
    assert.match(renderMarkdown('uno\ndos', makeContext()).html, /<br\s*\/?>/);
  });

  it('incrusta notas y corta los ciclos (criterio 14)', () => {
    const ctx = makeContext({
      resolveLink: () => 'Otra.md',
      embedSource: () => 'texto **x**',
    });
    const html = renderMarkdown('![[Otra]]', ctx).html;
    assert.match(html, /internal-embed markdown-embed/);
    assert.match(html, /<strong>x<\/strong>/);

    const looping = makeContext({ resolveLink: () => 'Otra.md', embedSource: () => '![[Otra]]' });
    const loopHtml = renderMarkdown('![[Otra]]', looping).html;
    assert.match(loopHtml, /internal-link/);
  });

  it('no descarta el cuerpo del callout', () => {
    const html = renderMarkdown('> [!warning]- Cuidado\n> texto', makeContext()).html;
    assert.match(html, /<details class="callout" data-callout="warning">/);
    assert.match(html, /<summary class="callout-title">[\s\S]*Cuidado[\s\S]*<\/summary>/);
    assert.match(html, /<div class="callout-content">[\s\S]*texto[\s\S]*<\/div>/);
  });

  it('anida callouts', () => {
    const html = renderMarkdown('> [!note] A\n> > [!warning] B', makeContext()).html;
    assert.equal((html.match(/class="callout"/g) ?? []).length, 2);
  });

  it('corrige data-line y headings.line con frontmatter roto', () => {
    const result = renderMarkdown('---\ntitle: [\n---\n# H\n\n- [ ] t', makeContext());
    assert.match(result.html, /data-line="5"/);
    assert.equal(result.headings[0]?.line, 3);
  });

  it('oculta comentarios %% en línea y en bloque sin tocar el código', () => {
    assert.doesNotMatch(renderMarkdown('a %%oculto%% b', makeContext()).html, /oculto/);
    assert.doesNotMatch(renderMarkdown('%%\noculto\n%%', makeContext()).html, /oculto/);
    assert.match(renderMarkdown('```\n%%no%%\n```', makeContext()).html, /%%no%%/);
    assert.match(renderMarkdown('`%%no%%`', makeContext()).html, /%%no%%/);
  });

  it('restringe style y conserva los controles generados', () => {
    assert.doesNotMatch(renderMarkdown('<div style="color:red">x</div>', makeContext()).html, /color:red/i);
    assert.match(renderMarkdown('| a |\n| :-: |\n| 1 |', makeContext()).html, /text-align:center/);
    assert.doesNotMatch(renderMarkdown('<form>x</form><textarea>y</textarea>', makeContext()).html, /<(form|textarea)/i);
    assert.match(renderMarkdown('```ts\nconst a = 1\n```', makeContext()).html, /<button class="copy-code"/);
    const external = renderMarkdown('[a](https://example.com)', makeContext()).html;
    assert.match(external, /class="external-link"/);
    assert.match(external, /rel="noopener noreferrer"/);
    assert.match(external, /target="_blank"/);
  });

  it('conserva los id de encabezados que DOMPurify borraría', () => {
    assert.match(renderMarkdown('# Title', makeContext()).html, /<h1 id="title">Title<\/h1>/);
    assert.match(renderMarkdown('# Forms', makeContext()).html, /<h1 id="forms">Forms<\/h1>/);
    const linked = renderMarkdown('[[Nota#Title]]', makeContext({ resolveLink: () => 'Nota.md' })).html;
    assert.match(linked, /data-href="Nota.md"/);
    assert.match(linked, /Nota › Title/);
  });

  it('usa el texto alternativo y decodifica el src de las imágenes', () => {
    const html = renderMarkdown('![Hola **mundo**](foto.png)', makeContext()).html;
    assert.match(html, /alt="Hola mundo"/);
    const decoded = renderMarkdown('![a](foto%20x.png)', makeContext()).html;
    assert.match(decoded, /blob:foto x\.png/);
  });

  it('en notas incrustadas las tareas no llevan data-line', () => {
    const ctx = makeContext({ resolveLink: () => 'Otra.md', embedSource: () => '- [ ] t' });
    const html = renderMarkdown('![[Otra]]', ctx).html;
    assert.match(html, /task-list-item-checkbox/);
    assert.doesNotMatch(html, /data-line=/);
  });

  it('aplica las reglas menores de la revisión 10', () => {
    assert.doesNotMatch(renderMarkdown('abc#def', makeContext()).html, /data-tag/);
    assert.match(renderMarkdown('abc #def', makeContext()).html, /data-tag="def"/);
    assert.match(renderMarkdown('==**b**==', makeContext()).html, /<mark><strong>b<\/strong><\/mark>/);
    const current = renderMarkdown('[[#Enc]]', makeContext()).html;
    assert.match(current, /class="internal-link"/);
    assert.match(current, />Enc<\/a>/);
    assert.match(current, /data-href="Nota.md"/);
    const embedded = makeContext({
      resolveLink: () => 'Otra.md',
      embedSource: () => 'texto[^1]\n\n[^1]: nota',
    });
    const footnoteHtml = renderMarkdown('![[Otra]]', embedded).html;
    assert.match(footnoteHtml, /id="embed-1-fn1"/);
    assert.match(footnoteHtml, /href="#embed-1-fn1"/);
  });

  it('resaltado y negrita en la misma línea', () => {
    const html = (text: string): string => renderMarkdown(text, makeContext()).html;
    assert.match(html('**a** ==b=='), /<strong>a<\/strong> <mark>b<\/mark>/);
    assert.match(html('- [ ] **01:29:56** — quitar ==«del b» (x; y)==.'), /<strong>01:29:56<\/strong> — quitar <mark>«del b» \(x; y\)<\/mark>\./);
    assert.match(html('a? **||b 1 -> 2** ==¿c?=='), /<strong>\|\|b 1 -&gt; 2<\/strong> <mark>¿c\?<\/mark>/);
    assert.match(html('**a ==b *c*== d** ~~e~~'), /<strong>a <mark>b <em>c<\/em><\/mark> d<\/strong> <s>e<\/s>/);
  });
});
