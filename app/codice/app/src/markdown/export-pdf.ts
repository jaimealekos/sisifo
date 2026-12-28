// Exportar la nota activa a PDF: monta la copia de impresión,
// espera a fuentes e imágenes y la retira siempre.

import type { Platform } from '../platform.ts';
import { t } from '../i18n/index.ts';
import { parseFrontmatter } from './frontmatter.ts';
import { renderMarkdown, type RenderContext } from './render.ts';

/** Tope de espera de fuentes e imágenes antes de imprimir, en ms. */
const CONTENT_TIMEOUT_MS = 10000;
/** El cuerpo empieza (tras líneas en blanco) por un título de primer nivel. */
const TOP_HEADING_RE = /^(?:[ \t]*\r?\n)* {0,3}#(?!#)[ \t]/;

export interface PdfNote {
  /** Nombre de la nota, sin extensión. */
  name: string;
  /** Texto del editor, guardado o no. */
  text: string;
  context: RenderContext;
  /** Texto de una nota incrustada; null si no se puede leer. */
  readEmbed(path: string): Promise<string | null>;
}

/** HTML de la nota con todas sus incrustaciones ya leídas, también las anidadas. */
async function renderWithEmbeds(note: PdfNote): Promise<string> {
  const texts = new Map<string, string>();
  for (;;) {
    const missing = new Set<string>();
    const embedSource = (path: string): string | null => {
      const text = texts.get(path);
      if (text === undefined) missing.add(path);
      return text ?? null;
    };
    const { html } = renderMarkdown(note.text, { ...note.context, embedSource });
    if (missing.size === 0) return html;
    await Promise.all(
      [...missing].map(async (path) => {
        const text = await note.readEmbed(path).catch(() => null);
        texts.set(path, text ?? t('No se ha podido leer «{path}»', { path }));
      }),
    );
  }
}

/** Rellena el nodo de impresión con el título (si la nota no trae uno) y el HTML de la nota. */
async function fill(root: HTMLElement, note: PdfNote): Promise<void> {
  root.innerHTML = await renderWithEmbeds(note);
  if (TOP_HEADING_RE.test(parseFrontmatter(note.text).body)) return;
  const title = document.createElement('h1');
  title.textContent = note.name;
  root.prepend(title);
}

/** Resuelve cuando la imagen carga o falla. */
function imageSettled(image: HTMLImageElement): Promise<void> {
  // Una imagen diferida no se cargaría nunca dentro de un nodo que no se ve.
  image.loading = 'eager';
  if (image.complete) return Promise.resolve();
  return new Promise((resolve) => {
    image.addEventListener('load', () => resolve(), { once: true });
    image.addEventListener('error', () => resolve(), { once: true });
  });
}

/** Espera a las fuentes y a las imágenes del nodo, como mucho `timeoutMs`. */
async function contentReady(root: HTMLElement, timeoutMs: number): Promise<void> {
  // Fuerza el cálculo de la disposición para que se pidan las fuentes que aún no se usaban.
  root.getBoundingClientRect();
  const images = [...root.querySelectorAll('img')].map(imageSettled);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cap = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  try {
    await Promise.race([Promise.all([document.fonts?.ready, ...images]), cap]);
  } finally {
    clearTimeout(timer);
  }
}

/** Devuelve la ruta del PDF guardado; null si se cancela o la plataforma no puede exportar. */
export async function exportNoteToPdf(
  platform: Platform,
  note: PdfNote,
  timeoutMs: number = CONTENT_TIMEOUT_MS,
): Promise<string | null> {
  if (platform.exportPdf === undefined) return null;
  const root = document.createElement('div');
  root.className = 'print-root reader markdown-reader';
  // El papel va siempre en claro; si la app ya está en claro se respeta el tema del vault.
  if (!document.body.classList.contains('theme-light')) root.classList.add('theme-light');
  try {
    return await platform.exportPdf(note.name, async () => {
      await fill(root, note);
      document.body.append(root);
      await contentReady(root, timeoutMs);
    });
  } finally {
    root.remove();
  }
}
