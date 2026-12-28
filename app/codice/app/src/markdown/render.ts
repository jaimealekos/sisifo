// Renderizado de markdown a HTML seguro para el lector.
// Interfaz pública en el contrato.

import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import { parseFrontmatter, type Frontmatter } from './frontmatter.ts';
import { sanitizeHtml } from './sanitize.ts';
import { highlightCode } from './highlight.ts';
import { escapeAttr, escapeHtml, escapeText } from './escape.ts';
import { wikilinkPlugin, parseWikilink } from './plugins/wikilink.ts';
import { calloutPlugin, iconSvg, ICON_COPY, ICON_ARROW_UP_RIGHT, ICON_IMAGE_OFF } from './plugins/callout.ts';
import { tagPlugin } from './plugins/tag.ts';
import { highlightMarkPlugin } from './plugins/highlight-mark.ts';
import { taskPlugin } from './plugins/task.ts';
import { commentPlugin } from './plugins/comment.ts';
import { t } from '../i18n/index.ts';

export interface LinkTarget {
  /** Texto tal cual dentro de [[ ]] antes de `|` y `#`: «Nota», «Carpeta/Nota», «foto.png». */
  target: string;
  /** Encabezado tras `#`, o null. */
  heading: string | null;
  /** Alias tras `|`, o null. */
  alias: string | null;
  /** true si va precedido de `!` (incrustado). */
  embed: boolean;
}

export interface RenderContext {
  /** Ruta del vault de la nota que se pinta (para resolver enlaces relativos). */
  notePath: string;
  /** Devuelve la ruta del vault a la que apunta un enlace, o null si no existe (enlace sin resolver). */
  resolveLink(link: LinkTarget, fromPath: string): string | null;
  /** URL que se puede poner en <img src> para un fichero del vault (blob: o codice-vault:). */
  resourceUrl(vaultPath: string): string;
  /**
   * Texto de una nota para incrustarla con `![[Nota]]`, o null si aún no está cargado (se pinta «Cargando…»
   * y ui-shell vuelve a pintar cuando lo tiene). Síncrono: ui-shell lo sirve desde su caché de textos.
   */
  embedSource(vaultPath: string): string | null;
}

export interface Heading {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  line: number;
  slug: string;
}

export interface RenderResult {
  /** HTML ya saneado, listo para innerHTML dentro de <div class="markdown-reader">. */
  html: string;
  frontmatter: Frontmatter;
  headings: Heading[];
  /** Enlaces internos encontrados (para precargar imágenes). */
  links: LinkTarget[];
}

/** Contexto que los plugins leen de `state.env` durante el renderizado. */
export interface RenderEnv {
  ctx: RenderContext;
  notePath: string;
  lineOffset: number;
  links: LinkTarget[];
  headings: Heading[];
  usedSlugs: Set<string>;
  depth: number;
  stack: string[];
  /** Marca aleatoria de esta pasada; distingue los controles que genera la app de los del usuario. */
  token: string;
  renderWikilink: (link: LinkTarget) => string;
  [key: string | symbol]: unknown;
}

interface EmbedState {
  depth: number;
  stack: string[];
  token: string;
}

/** Al menos un elemento con estos atributos o clases es un control con significado para la interfaz. */
const FORGED_CONTROL_SELECTOR =
  '[data-line],[data-href],[data-heading],.task-list-item-checkbox,.copy-code,.internal-embed,.internal-embed-open,.internal-link';
const CONTROL_ATTRIBUTES = ['data-line', 'data-href', 'data-heading'];
const CONTROL_CLASSES = ['task-list-item-checkbox', 'copy-code', 'internal-embed', 'internal-embed-open', 'internal-link'];

/** Token de 128 bits en hex; no sale nunca del render (se retira antes de devolver el HTML). */
function randomToken(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Quita atributos y clases de control a lo que no generó la app y retira el token del árbol. */
function stripForgedControls(html: string, token: string): string {
  const doc = globalThis.document;
  if (doc === undefined) return html;

  const container = doc.createElement('div');
  container.innerHTML = html;
  for (const element of Array.from(container.querySelectorAll(FORGED_CONTROL_SELECTOR))) {
    if (element.getAttribute('data-codice') === token) continue;
    for (const attr of CONTROL_ATTRIBUTES) element.removeAttribute(attr);
    for (const cls of CONTROL_CLASSES) element.classList.remove(cls);
  }
  for (const element of Array.from(container.querySelectorAll('[data-codice]'))) {
    element.removeAttribute('data-codice');
  }
  return container.innerHTML;
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif']);

const md = new MarkdownIt({ html: true, linkify: true, breaks: true });
md.use(footnote);
md.use(calloutPlugin);
md.use(tagPlugin);
md.use(highlightMarkPlugin);
md.use(taskPlugin);
md.use(wikilinkPlugin);
md.use(commentPlugin);

function decodeSafe(text: string): string {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

/** Slugs como Obsidian: minúsculas, espacios a guiones, sin signos; repetidos con -1, -2. */
export function slugify(text: string, used: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'sin-titulo';

  let slug = base;
  let counter = 1;
  while (used.has(slug)) {
    slug = `${base}-${counter}`;
    counter++;
  }
  used.add(slug);
  return slug;
}

function extensionOf(target: string): string {
  const base = target.slice(target.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot + 1).toLowerCase();
}

function noteName(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return base.replace(/\.md$/i, '');
}

function normalizePath(path: string): string {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.join('/');
}

function resolveVaultPath(target: string, notePath: string): string {
  const clean = target.replace(/^\/+/, '');
  const dir = notePath.includes('/') ? notePath.slice(0, notePath.lastIndexOf('/')) : '';
  return normalizePath(dir === '' ? clean : `${dir}/${clean}`);
}

function normalLink(link: LinkTarget, env: RenderEnv, resolved?: string | null): string {
  const currentOnly = link.target === '' && link.heading !== null;
  let target: string | null;
  if (resolved !== undefined) {
    target = resolved;
  } else if (currentOnly) {
    const effective: LinkTarget = { ...link, target: noteName(env.notePath) };
    target = env.ctx.resolveLink(effective, env.notePath) ?? env.notePath;
  } else {
    target = env.ctx.resolveLink(link, env.notePath);
  }
  const href = target ?? link.target;
  const classes = target === null ? 'internal-link is-unresolved' : 'internal-link';
  const text =
    link.alias ??
    (link.heading !== null ? (link.target === '' ? link.heading : `${link.target} › ${link.heading}`) : link.target);
  return `<a class="${classes}" data-href="${escapeHtml(href)}" data-codice="${escapeAttr(env.token)}">${escapeText(text)}</a>`;
}

function imageMissing(target: string): string {
  return (
    `<div class="image-missing">` +
    `<span class="image-missing-icon">${iconSvg(ICON_IMAGE_OFF)}</span>` +
    `<span>${escapeText(t('No se encuentra {target}', { target }))}</span>` +
    `</div>`
  );
}

function renderWikilink(link: LinkTarget, env: RenderEnv): string {
  if (!link.embed) return normalLink(link, env);

  if (IMAGE_EXTENSIONS.has(extensionOf(link.target))) {
    const resolved = env.ctx.resolveLink(link, env.notePath);
    if (resolved === null) return imageMissing(link.target);
    const isWidth = link.alias !== null && /^\d+$/.test(link.alias);
    const width = isWidth ? ` width="${link.alias}"` : '';
    const alt = link.alias !== null && !isWidth ? link.alias : link.target;
    return `<img src="${escapeHtml(env.ctx.resourceUrl(resolved))}" alt="${escapeHtml(alt)}"${width}>`;
  }

  const resolved = env.ctx.resolveLink(link, env.notePath);
  if (resolved === null) return normalLink(link, env);
  if (env.depth >= 3 || env.stack.includes(resolved)) return normalLink(link, env, resolved);

  const name = noteName(resolved);
  const header =
    `<div class="internal-embed-header">` +
    `<span class="internal-embed-name">${escapeText(name)}</span>` +
    `<button class="internal-embed-open" type="button" data-codice="${escapeAttr(env.token)}" aria-label="${escapeHtml(t('Abrir «{name}»', { name }))}">${iconSvg(ICON_ARROW_UP_RIGHT)}</button>` +
    `</div>`;
  const source = env.ctx.embedSource(resolved);
  const body =
    source === null
      ? `<p class="internal-embed-loading">${escapeText(t('Cargando…'))}</p>`
      : renderSource(source, env.ctx, { depth: env.depth + 1, stack: [...env.stack, resolved], token: env.token }).html;
  return `<div class="internal-embed markdown-embed" data-href="${escapeHtml(resolved)}" data-codice="${escapeAttr(env.token)}">${header}${body}</div>`;
}

/**
 * Asigna los `id` de los encabezados tras sanear, para que no los borre DOMPurify.
 * Solo atiende a los elementos con el token de esta pasada: un `data-heading` del usuario no cuenta.
 */
function applyHeadingIds(html: string, headings: Heading[], idPrefix: string, token: string): string {
  if (headings.length === 0) return html;
  const doc = globalThis.document;
  if (doc === undefined) return html;

  const container = doc.createElement('div');
  container.innerHTML = html;
  for (const element of container.querySelectorAll('[data-heading]')) {
    if (element.getAttribute('data-codice') !== token) continue;
    const index = Number(element.getAttribute('data-heading'));
    element.removeAttribute('data-heading');
    const heading = headings[index];
    if (heading !== undefined) element.setAttribute('id', idPrefix + heading.slug);
  }
  return container.innerHTML;
}

/** Desplaza los `id` de notas al pie de una nota incrustada para que no choquen con la exterior. */
function prefixFootnotes(html: string, prefix: string): string {
  return html.replace(/(id|href)="(#?)fn/g, `$1="$2${prefix}fn`);
}

function renderSource(source: string, ctx: RenderContext, state: EmbedState): RenderResult {
  const frontmatter = parseFrontmatter(source);
  const rawBlock =
    frontmatter.lines > 0
      ? source.replace(/\r\n/g, '\n').split('\n').slice(0, frontmatter.lines).join('\n')
      : '';
  const frozen = frontmatter.lines > 0 && frontmatter.data === null;
  const body = frontmatter.body;
  const bodyForRender = frozen ? `\`\`\`yaml\n${rawBlock}\n\`\`\`\n${body}` : body;
  // Al pintar el frontmatter roto como valla se añaden dos líneas de cerca al cuerpo:
  // el desplazamiento debe descontarlas para que data-line y headings.line sigan siendo fieles.
  const prefixLines = frozen ? frontmatter.lines + 2 : 0;
  const lineOffset = frontmatter.lines - prefixLines;
  const idPrefix = state.depth > 0 ? `embed-${state.depth}-` : '';

  const env: RenderEnv = {
    ctx,
    notePath: ctx.notePath,
    lineOffset,
    links: [],
    headings: [],
    usedSlugs: new Set<string>(),
    depth: state.depth,
    stack: state.stack,
    token: state.token,
    renderWikilink: (link) => renderWikilink(link, env),
  };

  const html = md.render(bodyForRender, env);
  let sanitized = sanitizeHtml(html);
  sanitized = applyHeadingIds(sanitized, env.headings, idPrefix, state.token);
  if (idPrefix !== '') sanitized = prefixFootnotes(sanitized, idPrefix);
  return { html: sanitized, frontmatter, headings: env.headings, links: env.links };
}

export function renderMarkdown(source: string, ctx: RenderContext): RenderResult {
  const token = randomToken();
  const result = renderSource(source, ctx, { depth: 0, stack: [], token });
  return { ...result, html: stripForgedControls(result.html, token) };
}

/** Reexportado aquí para que la interfaz pública quede en un solo sitio. */
export { parseWikilink };

md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  if (token === undefined) return '';
  const renderEnv = env as RenderEnv;
  const level = Number(token.tag.slice(1));
  const text = tokens[idx + 1]?.content ?? '';
  const slug = slugify(text, renderEnv.usedSlugs);
  token.attrSet('data-heading', String(renderEnv.headings.length));
  token.attrSet('data-codice', renderEnv.token);
  renderEnv.headings.push({
    level: (level >= 1 && level <= 6 ? level : 1) as Heading['level'],
    text,
    line: (token.map?.[0] ?? 0) + renderEnv.lineOffset,
    slug,
  });
  return self.renderToken(tokens, idx, options);
};

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  if (token === undefined) return '';
  const href = String(token.attrGet('href') ?? '');
  if (/^(https?:|mailto:)/i.test(href)) {
    token.attrSet('class', 'external-link');
    token.attrSet('rel', 'noopener noreferrer');
    token.attrSet('target', '_blank');
    return self.renderToken(tokens, idx, options);
  }
  const renderEnv = env as RenderEnv;
  const link = parseWikilink(decodeSafe(href), false);
  renderEnv.links.push(link);
  // `[a](#Título)` apunta a la nota actual, igual que `[[#Título]]` (contrato, enlaces relativos).
  const currentOnly = link.target === '' && link.heading !== null;
  let resolved: string | null;
  if (currentOnly) {
    const effective: LinkTarget = { ...link, target: noteName(renderEnv.notePath) };
    resolved = renderEnv.ctx.resolveLink(effective, renderEnv.notePath) ?? renderEnv.notePath;
  } else {
    resolved = renderEnv.ctx.resolveLink(link, renderEnv.notePath);
  }
  token.attrSet('class', resolved === null ? 'internal-link is-unresolved' : 'internal-link');
  token.attrSet('data-href', resolved ?? link.target);
  token.attrSet('data-codice', renderEnv.token);
  return self.renderToken(tokens, idx, options);
};

md.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  if (token === undefined) return '';
  const renderEnv = env as RenderEnv;
  const altIndex = token.attrIndex('alt');
  if (altIndex >= 0 && token.attrs !== null) {
    const attr = token.attrs[altIndex];
    if (attr !== undefined) attr[1] = self.renderInlineAsText(token.children ?? [], options, env);
  }
  const src = decodeSafe(String(token.attrGet('src') ?? ''));
  if (!/^(https?:|data:)/i.test(src)) {
    token.attrSet('src', renderEnv.ctx.resourceUrl(resolveVaultPath(src, renderEnv.notePath)));
  } else {
    token.attrSet('src', src);
  }
  return self.renderToken(tokens, idx, options);
};

md.renderer.rules.fence = (tokens, idx, _options, env) => {
  const token = tokens[idx];
  if (token === undefined) return '';
  const renderEnv = env as RenderEnv;
  const info = token.info.trim();
  const language = info.split(/\s+/)[0] ?? '';
  const code = token.content;
  const highlighted = language === '' ? escapeText(code) : highlightCode(code, language);
  const label = language === '' ? '' : `<span class="code-language">${escapeText(language)}</span>`;
  const copy = `<button class="copy-code" type="button" data-codice="${escapeAttr(renderEnv.token)}" aria-label="${escapeAttr(t('Copiar código'))}">${iconSvg(ICON_COPY)}</button>`;
  const cls = language === '' ? '' : ` class="language-${escapeHtml(language)}"`;
  return `<pre class="code-block">${label}${copy}<code${cls}>${highlighted}</code></pre>`;
};

md.renderer.rules.footnote_anchor = (tokens, idx) => {
  const meta = tokens[idx]?.meta as { id: number; subId: number } | undefined;
  if (meta === undefined) return '';
  let id = String(meta.id + 1);
  if (meta.subId > 0) id += `:${meta.subId}`;
  const n = (meta.id + 1).toString();
  return ` <a href="#fnref${id}" class="footnote-backref" aria-label="${escapeAttr(t('Volver a la referencia {n}', { n }))}">↩︎</a>`;
};
