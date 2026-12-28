// Callouts de Obsidian: `> [!tipo] Título`, plegables con `+` (abierto) o `-` (cerrado).

import type { MarkdownIt, StateCore, Token } from 'markdown-it';
import type { IconNode } from 'lucide';
import { escapeAttr } from '../escape.ts';
import Pencil from 'lucide/dist/esm/icons/pencil.mjs';
import ClipboardList from 'lucide/dist/esm/icons/clipboard-list.mjs';
import Info from 'lucide/dist/esm/icons/info.mjs';
import CircleCheck from 'lucide/dist/esm/icons/circle-check.mjs';
import Flame from 'lucide/dist/esm/icons/flame.mjs';
import Check from 'lucide/dist/esm/icons/check.mjs';
import CircleQuestionMark from 'lucide/dist/esm/icons/circle-question-mark.mjs';
import TriangleAlert from 'lucide/dist/esm/icons/triangle-alert.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';
import Zap from 'lucide/dist/esm/icons/zap.mjs';
import Bug from 'lucide/dist/esm/icons/bug.mjs';
import List from 'lucide/dist/esm/icons/list.mjs';
import Quote from 'lucide/dist/esm/icons/quote.mjs';
import ChevronDown from 'lucide/dist/esm/icons/chevron-down.mjs';
import Copy from 'lucide/dist/esm/icons/copy.mjs';
import ArrowUpRight from 'lucide/dist/esm/icons/arrow-up-right.mjs';
import ImageOff from 'lucide/dist/esm/icons/image-off.mjs';
import { msg, t } from '../../i18n/index.ts';

/** Icono, título por defecto e identificador canónico por tipo de callout. */
const CALLOUTS: Record<string, { icon: IconNode; title: string }> = {
  note: { icon: Pencil, title: msg('Nota') },
  abstract: { icon: ClipboardList, title: msg('Resumen') },
  info: { icon: Info, title: msg('Información') },
  todo: { icon: CircleCheck, title: msg('Pendiente') },
  tip: { icon: Flame, title: msg('Consejo') },
  success: { icon: Check, title: msg('Hecho') },
  question: { icon: CircleQuestionMark, title: msg('Pregunta') },
  warning: { icon: TriangleAlert, title: msg('Aviso') },
  failure: { icon: X, title: msg('Fallo') },
  danger: { icon: Zap, title: msg('Peligro') },
  bug: { icon: Bug, title: msg('Error') },
  example: { icon: List, title: msg('Ejemplo') },
  quote: { icon: Quote, title: msg('Cita') },
};

/** Alias de Obsidian → tipo canónico. */
const ALIASES: Record<string, string> = {
  summary: 'abstract',
  tldr: 'abstract',
  hint: 'tip',
  important: 'tip',
  check: 'success',
  done: 'success',
  help: 'question',
  faq: 'question',
  caution: 'warning',
  attention: 'warning',
  fail: 'failure',
  missing: 'failure',
  error: 'danger',
  cite: 'quote',
};

interface CalloutMeta {
  kind: string;
  foldable: boolean;
  open: boolean;
  title: string;
  [key: string]: unknown;
}

/** Comprueba que `token.meta` trae los datos que dejó `parseTitle`. */
function isCalloutMeta(meta: unknown): meta is CalloutMeta {
  if (typeof meta !== 'object' || meta === null) return false;
  return (
    'kind' in meta &&
    typeof meta.kind === 'string' &&
    'foldable' in meta &&
    typeof meta.foldable === 'boolean' &&
    'open' in meta &&
    typeof meta.open === 'boolean' &&
    'title' in meta &&
    typeof meta.title === 'string'
  );
}

const TITLE_RE = /^\[!([\p{L}\p{N}_-]+)\]([+-]?)\s*(.*)$/u;

function kebabCase(key: string): string {
  return key.replace(/([A-Z])/g, '-$1').toLowerCase();
}

/** SVG en línea de un icono Lucide, reutilizable por el resto del módulo. */
export function iconSvg(name: IconNode): string {
  const inner = name
    .map(([tag, attrs]) => {
      const rendered = Object.entries(attrs)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => `${kebabCase(key)}="${escapeAttr(String(value))}"`)
        .join(' ');
      return `<${tag}${rendered === '' ? '' : ` ${rendered}`}></${tag}>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

/** Iconos que usa el render fuera de los callouts (copiar, incrustar, imagen ausente). */
export const ICON_COPY = Copy;
export const ICON_ARROW_UP_RIGHT = ArrowUpRight;
export const ICON_IMAGE_OFF = ImageOff;

function parseTitle(content: string): CalloutMeta | null {
  const firstLine = content.split('\n')[0] ?? '';
  const match = TITLE_RE.exec(firstLine);
  if (match === null) return null;
  const rawKind = (match[1] ?? '').toLowerCase();
  const canonical = ALIASES[rawKind] ?? rawKind;
  const entry = CALLOUTS[canonical] ?? CALLOUTS.note;
  if (entry === undefined) return null;
  const written = (match[3] ?? '').trim();
  const marker = match[2] ?? '';
  return {
    kind: CALLOUTS[canonical] === undefined ? 'note' : canonical,
    foldable: marker === '+' || marker === '-',
    open: marker === '+',
    title: written === '' ? t(entry.title) : written,
  };
}

/** Convierte los bloques cita con sintaxis de callout, recursivamente para los anidados. */
function transformCallouts(tokens: Token[], state: StateCore): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token === undefined || token.type !== 'blockquote_open') {
      if (token !== undefined) out.push(token);
      i++;
      continue;
    }

    let depth = 0;
    let closeIndex = -1;
    for (let j = i; j < tokens.length; j++) {
      const candidate = tokens[j];
      if (candidate === undefined) continue;
      if (candidate.type === 'blockquote_open') depth++;
      else if (candidate.type === 'blockquote_close') {
        depth--;
        if (depth === 0) {
          closeIndex = j;
          break;
        }
      }
    }
    if (closeIndex < 0) {
      out.push(token);
      i++;
      continue;
    }

    let titleIndex = -1;
    for (let j = i + 1; j < closeIndex; j++) {
      if (tokens[j]?.type === 'inline') {
        titleIndex = j;
        break;
      }
    }
    const titleToken = titleIndex < 0 ? undefined : tokens[titleIndex];
    const parsed = titleToken === undefined ? null : parseTitle(titleToken.content);
    if (parsed === null || titleToken === undefined) {
      out.push(token);
      i++;
      continue;
    }

    const meta = parsed;
    const open = new state.Token('callout_open', '', 1);
    open.meta = meta;
    const title = new state.Token('callout_title', '', 0);
    title.meta = meta;
    const contentOpen = new state.Token('callout_content_open', '', 1);
    const contentClose = new state.Token('callout_content_close', '', -1);
    const close = new state.Token('callout_close', '', -1);
    close.meta = meta;

    // La primera línea del primer párrafo es el título; el resto es contenido.
    const newline = titleToken.content.indexOf('\n');
    let contentTokens: Token[];
    if (newline >= 0) {
      const bodyText = titleToken.content.slice(newline + 1);
      titleToken.content = bodyText;
      titleToken.children = [];
      state.md.inline.parse(bodyText, state.md, state.env, titleToken.children);
      contentTokens = tokens.slice(titleIndex - 1, closeIndex);
    } else {
      contentTokens = tokens.slice(titleIndex + 2, closeIndex);
    }

    out.push(open, title, contentOpen, ...transformCallouts(contentTokens, state), contentClose, close);
    i = closeIndex + 1;
  }
  return out;
}

function calloutRule(state: StateCore): void {
  state.tokens = transformCallouts(state.tokens, state);
}

function renderOpen(tokens: Token[], idx: number): string {
  const meta = tokens[idx]?.meta;
  if (!isCalloutMeta(meta)) return '';
  const tag = meta.foldable ? 'details' : 'div';
  const openAttr = meta.foldable && meta.open ? ' open' : '';
  return `<${tag} class="callout" data-callout="${escapeAttr(meta.kind)}"${openAttr}>`;
}

function renderClose(tokens: Token[], idx: number): string {
  const meta = tokens[idx]?.meta;
  if (!isCalloutMeta(meta)) return '';
  return meta.foldable ? '</details>' : '</div>';
}

function renderTitle(tokens: Token[], idx: number): string {
  const meta = tokens[idx]?.meta;
  if (!isCalloutMeta(meta)) return '';
  const entry = CALLOUTS[meta.kind] ?? CALLOUTS.note;
  const icon = entry === undefined ? '' : iconSvg(entry.icon);
  const chevron = meta.foldable ? `<span class="callout-fold">${iconSvg(ChevronDown)}</span>` : '';
  const inner = `<span class="callout-icon">${icon}</span><span class="callout-title-text">${escapeAttr(meta.title)}</span>${chevron}`;
  return meta.foldable
    ? `<summary class="callout-title">${inner}</summary>`
    : `<div class="callout-title">${inner}</div>`;
}

export function calloutPlugin(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'callout', calloutRule);
  md.renderer.rules.callout_open = renderOpen;
  md.renderer.rules.callout_close = renderClose;
  md.renderer.rules.callout_title = renderTitle;
  md.renderer.rules.callout_content_open = (): string => '<div class="callout-content">';
  md.renderer.rules.callout_content_close = (): string => '</div>';
}
