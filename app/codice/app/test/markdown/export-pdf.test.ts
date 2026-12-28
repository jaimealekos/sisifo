import '../support/dom.ts';
import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { exportNoteToPdf, type PdfNote } from '../../src/markdown/export-pdf.ts';
import type { Platform } from '../../src/platform.ts';

const originalComplete = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, 'complete');

afterEach(() => {
  if (originalComplete !== undefined) Object.defineProperty(window.HTMLImageElement.prototype, 'complete', originalComplete);
  document.body.innerHTML = '';
  document.body.className = '';
});

/** Imágenes que aún no han terminado de cargar. */
function pendingImages(): void {
  Object.defineProperty(window.HTMLImageElement.prototype, 'complete', { configurable: true, get: () => false });
}

function note(text: string): PdfNote {
  return {
    name: 'Mi nota',
    text,
    context: { notePath: 'Mi nota.md', resolveLink: () => 'foto.png', resourceUrl: (path) => path, embedSource: () => null },
    readEmbed: async () => null,
  };
}

/** Plataforma que prepara y «guarda»; `onPrint` ve la página tal como se imprimiría. */
function printingPlatform(onPrint: (root: Element | null) => void): Platform {
  return {
    exportPdf: async (_name: string, prepare: () => Promise<void>) => {
      await prepare();
      onPrint(document.querySelector('body > .print-root'));
      return 'D:/salida.pdf';
    },
  } as unknown as Platform;
}

async function printedHtml(text: string): Promise<string> {
  let html = '';
  await exportNoteToPdf(printingPlatform((root) => (html = root?.innerHTML ?? '')), note(text));
  return html;
}

describe('exportNoteToPdf', () => {
  test('monta la nota con las clases del lector en claro, devuelve la ruta y retira el nodo', async () => {
    let classes = '';
    const saved = await exportNoteToPdf(printingPlatform((root) => (classes = root?.className ?? '')), note('hola'));
    assert.equal(saved, 'D:/salida.pdf');
    assert.equal(classes, 'print-root reader markdown-reader theme-light');
    assert.ok(document.querySelector('.print-root') === null, 'la copia de impresión sigue montada');
  });

  test('con la app en claro no pisa el tema del vault', async () => {
    document.body.classList.add('theme-light');
    let classes = '';
    await exportNoteToPdf(printingPlatform((root) => (classes = root?.className ?? '')), note('hola'));
    assert.equal(classes, 'print-root reader markdown-reader');
  });

  test('pone el nombre como título solo si la nota no empieza por un título de primer nivel', async () => {
    assert.match(await printedHtml('## Sección'), /^<h1>Mi nota<\/h1>/);
    assert.doesNotMatch(await printedHtml('\n# Propio\n'), /Mi nota/);
    assert.doesNotMatch(await printedHtml('---\na: 1\n---\n# Propio\n'), /Mi nota/);
  });

  test('cancelar no monta nada', async () => {
    let mounted = 0;
    const observer = new window.MutationObserver(() => (mounted += 1));
    observer.observe(document.body as never, { childList: true });
    const platform = { exportPdf: async () => null } as unknown as Platform;
    assert.equal(await exportNoteToPdf(platform, note('hola')), null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    observer.disconnect();
    assert.equal(mounted, 0);
  });

  test('un fallo al imprimir retira el nodo y conserva la causa', async () => {
    const platform = printingPlatform(() => {
      throw new Error('disco lleno');
    });
    await assert.rejects(exportNoteToPdf(platform, note('hola')), /disco lleno/);
    assert.ok(document.querySelector('.print-root') === null, 'la copia de impresión sigue montada');
  });

  test('lee las notas incrustadas, también las anidadas, y dice cuál no pudo leer', async () => {
    const files: Record<string, string> = { A: 'texto de A\n\n![[B]]', B: 'texto de B\n\n![[C]]' };
    const base = note('![[A]]');
    let html = '';
    await exportNoteToPdf(printingPlatform((root) => (html = root?.innerHTML ?? '')), {
      ...base,
      context: { ...base.context, resolveLink: (link) => link.target },
      readEmbed: async (path) => files[path] ?? null,
    });
    assert.match(html, /texto de A/);
    assert.match(html, /texto de B/);
    assert.match(html, /No se ha podido leer «C»/);
    assert.doesNotMatch(html, /Cargando/);
  });

  test('una imagen que falla deja imprimir sin agotar el tope', { timeout: 2000 }, async () => {
    pendingImages();
    let printed = false;
    const running = exportNoteToPdf(printingPlatform(() => (printed = true)), note('![[foto.png]]'), 60_000);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(printed, false, 'debe esperar a la imagen');
    document.querySelector('.print-root img')?.dispatchEvent(new window.Event('error') as never);
    await running;
    assert.equal(printed, true);
  });

  test('una imagen que no responde no bloquea pasado el tope', { timeout: 2000 }, async () => {
    pendingImages();
    let printed = false;
    await exportNoteToPdf(printingPlatform(() => (printed = true)), note('![[foto.png]]'), 30);
    assert.equal(printed, true);
  });
});
