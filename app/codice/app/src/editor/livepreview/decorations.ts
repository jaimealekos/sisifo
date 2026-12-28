// Recorrido del árbol Lezer del editor a decoraciones de la vista previa en vivo
//.

import type { EditorState, Range } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import type { LinkTarget, RenderContext } from '../../markdown/index.ts';
import { parseWikilink } from '../../markdown/index.ts';
import { msg, t } from '../../i18n/index.ts';
import { CheckboxWidget } from './widgets/checkbox.ts';
import { HrWidget } from './widgets/hr.ts';
import { ImageWidget } from './widgets/image.ts';
import { TableWidget } from './widgets/table.ts';
import { CalloutTitleWidget } from './widgets/callout.ts';
import {
  frontmatterBlock,
  frontmatterData,
  PropertiesWidget,
  PropertiesTextToggleWidget,
  propertiesTextField,
} from './widgets/properties.ts';

export interface LivePreviewOptions {
  /** Para resolver enlaces e imágenes, como el lector. */
  context: () => RenderContext;
  /** Clic en un enlace con el cursor fuera de él; `newTab` con Ctrl. */
  onOpenLink(target: string, external: boolean, newTab: boolean): void;
  /** Clic en una etiqueta. */
  onOpenTag(tag: string): void;
}

/** Rango de documento que la extensión considera visible (lo inyecta el plugin de vista). */
export interface VisibleRange {
  from: number;
  to: number;
}

/** Margen en caracteres que se decora alrededor de cada rango visible (documentos grandes). */
export const VIEWPORT_MARGIN = 500;

/** Alcance de una pasada: todo, solo decoraciones en línea o solo decoraciones de bloque. */
type DecorationMode = 'all' | 'inline' | 'block';

/** Marcador de viñeta `•` que sustituye a `-`, `*` o `+` fuera de la línea del cursor. */
class BulletWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-list-bullet';
    span.textContent = '•';
    return span;
  }
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif']);

const CALLOUT_ALIASES: Record<string, string> = {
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

const CALLOUT_TITLES: Record<string, string> = {
  note: msg('Nota'),
  abstract: msg('Resumen'),
  info: msg('Información'),
  todo: msg('Pendiente'),
  tip: msg('Consejo'),
  success: msg('Hecho'),
  question: msg('Pregunta'),
  warning: msg('Aviso'),
  failure: msg('Fallo'),
  danger: msg('Peligro'),
  bug: msg('Error'),
  example: msg('Ejemplo'),
  quote: msg('Cita'),
};

interface Plan {
  state: EditorState;
  opts: LivePreviewOptions;
  doc: string;
  revealed: Set<number>;
  out: Range<Decoration>[];
  covered: [number, number][];
  skipInline: Set<number>;
  frontmatterEnd: number;
  frontmatterLines: number;
  propertiesText: boolean;
  mode: DecorationMode;
}

/**
 * Decoraciones puras para el estado dado. Sin `ranges` recorre el documento entero;
 * con ellos decora esos rangos más `VIEWPORT_MARGIN` caracteres a cada lado.
 */
export function computeDecorations(
  state: EditorState,
  opts: LivePreviewOptions,
  ranges?: readonly VisibleRange[],
): Range<Decoration>[] {
  return computeForRanges(state, opts, ranges ?? [{ from: 0, to: state.doc.length }], 'all');
}

/** Decoraciones de línea y en línea (nunca de bloque) para los rangos dados. */
export function computeInlineDecorations(
  state: EditorState,
  opts: LivePreviewOptions,
  ranges: readonly VisibleRange[],
): Range<Decoration>[] {
  return computeForRanges(state, opts, ranges, 'inline');
}

/** Decoraciones de bloque (widgets `block: true` y reemplazos multilínea) del documento. */
export function computeBlockDecorations(state: EditorState, opts: LivePreviewOptions): Range<Decoration>[] {
  return computeForRanges(state, opts, [{ from: 0, to: state.doc.length }], 'block');
}

/** Líneas (0-based) que toca alguna selección. */
export function revealedLines(state: EditorState): Set<number> {
  const lines = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let number = first; number <= last; number++) lines.add(number - 1);
  }
  return lines;
}

function computeForRanges(
  state: EditorState,
  opts: LivePreviewOptions,
  ranges: readonly VisibleRange[],
  mode: DecorationMode,
): Range<Decoration>[] {
  const docLength = state.doc.length;
  const visible =
    ranges.length > 0
      ? ranges.map((range) => ({
          from: Math.max(0, range.from - VIEWPORT_MARGIN),
          to: Math.min(docLength, range.to + VIEWPORT_MARGIN),
        }))
      : [{ from: 0, to: docLength }];
  const from = Math.max(0, visible.reduce((min, range) => Math.min(min, range.from), docLength));
  const to = Math.min(docLength, visible.reduce((max, range) => Math.max(max, range.to), 0));
  const doc = state.doc.toString();
  const frontmatter = frontmatterBlock(doc);
  const plan: Plan = {
    state,
    opts,
    doc,
    revealed: revealedLines(state),
    out: [],
    covered: [],
    skipInline: new Set<number>(),
    frontmatterEnd: frontmatter === null ? -1 : frontmatter.length,
    frontmatterLines: frontmatter === null ? 0 : frontmatter.lines,
    propertiesText: state.field(propertiesTextField, false) ?? false,
    mode,
  };

  handleFrontmatter(plan);

  const tree = syntaxTree(state);
  tree.iterate({
    from,
    to,
    enter: (ref) => handleNode(plan, ref.name, ref.from, ref.to, ref.node),
  });

  if (mode !== 'block') handleInline(plan, from, to);

  return plan.out.sort((a, b) => a.from - b.from || a.value.startSide - b.value.startSide);
}

function pushLine(plan: Plan, pos: number, className: string, attributes?: Record<string, string>): void {
  if (plan.mode === 'block') return;
  plan.out.push({ from: pos, to: pos, value: Decoration.line({ class: className, ...(attributes ? { attributes } : {}) }) });
}

function pushReplace(plan: Plan, from: number, to: number): void {
  if (plan.mode === 'block') return;
  if (to > from) plan.out.push({ from, to, value: Decoration.replace({}) });
}

function pushWidgetReplace(plan: Plan, from: number, to: number, widget: WidgetType): void {
  if (plan.mode === 'inline') return;
  if (to > from) plan.out.push({ from, to, value: Decoration.replace({ widget, block: true }) });
}

function pushWidget(plan: Plan, pos: number, widget: WidgetType, block: boolean): void {
  if (block ? plan.mode === 'inline' : plan.mode === 'block') return;
  plan.out.push({ from: pos, to: pos, value: Decoration.widget({ widget, block, side: 1 }) });
}

function pushMark(plan: Plan, from: number, to: number, className: string, attributes?: Record<string, string>): void {
  if (plan.mode === 'block') return;
  if (to > from) {
    plan.out.push({ from, to, value: Decoration.mark({ class: className, ...(attributes ? { attributes } : {}) }) });
  }
}

function isCovered(plan: Plan, from: number, to: number): boolean {
  return plan.covered.some(([start, end]) => from < end && to > start);
}

function blockRevealed(plan: Plan, firstLine: number, lastLine: number): boolean {
  for (let number = firstLine; number <= lastLine; number++) {
    if (plan.revealed.has(number - 1)) return true;
  }
  return false;
}

/** El cursor toca el elemento (bordes incluidos) o está justo antes/después. */
function touchesElement(plan: Plan, from: number, to: number): boolean {
  for (const range of plan.state.selection.ranges) {
    if (range.from <= to && range.to >= from - 1) return true;
  }
  return false;
}

function handleFrontmatter(plan: Plan): void {
  if (plan.frontmatterLines <= 0 || plan.frontmatterEnd <= 0) return;
  for (let number = 0; number < plan.frontmatterLines; number++) plan.skipInline.add(number);
  plan.covered.push([0, plan.frontmatterEnd]);

  if (plan.propertiesText) {
    for (let number = 0; number < plan.frontmatterLines; number++) {
      pushLine(plan, plan.state.doc.line(number + 1).from, 'cm-properties');
    }
    pushWidget(plan, plan.frontmatterEnd, new PropertiesTextToggleWidget(), true);
    return;
  }

  const data = frontmatterData(plan.doc);
  if (data === null) return;
  // El reemplazo no se come el salto de línea final: si acabara justo donde
  // empieza la línea siguiente, esa línea perdería sus decoraciones (títulos,
  // callouts) al pintarse.
  const replaceEnd = plan.doc[plan.frontmatterEnd - 1] === '\n' ? plan.frontmatterEnd - 1 : plan.frontmatterEnd;
  pushWidgetReplace(plan, 0, replaceEnd, new PropertiesWidget(data));
}

function handleNode(plan: Plan, name: string, from: number, to: number, node: SyntaxNode): void {
  if (name.startsWith('ATXHeading')) {
    handleHeading(plan, name, from);
  } else if (name === 'FencedCode') {
    handleFence(plan, node);
  } else if (name === 'Table') {
    handleTable(plan, from, to);
  } else if (name === 'HorizontalRule') {
    handleHr(plan, from, to);
  } else if (name === 'Blockquote') {
    handleBlockquote(plan, from, to);
  } else if (name === 'Task') {
    handleTask(plan, node);
  } else if (name === 'ListMark') {
    handleListMark(plan, from, to, node);
  } else if (name === 'StrongEmphasis') {
    handleEmphasis(plan, node, 'EmphasisMark', 'cm-strong');
  } else if (name === 'Emphasis') {
    handleEmphasis(plan, node, 'EmphasisMark', 'cm-em');
  } else if (name === 'Strikethrough') {
    handleEmphasis(plan, node, 'StrikethroughMark', 'cm-strikethrough');
  } else if (name === 'InlineCode') {
    handleInlineCode(plan, node);
  } else if (name === 'Link') {
    handleLink(plan, node);
  } else if (name === 'Image') {
    handleImage(plan, node);
  }
}

function handleHeading(plan: Plan, name: string, from: number): void {
  const line = plan.state.doc.lineAt(from);
  pushLine(plan, line.from, `cm-header-${name.slice(-1)}`);
  if (plan.revealed.has(line.number - 1)) return;
  const match = /^(#{1,6})(\s+)/.exec(line.text);
  if (match !== null) pushReplace(plan, line.from, line.from + match[1]!.length + match[2]!.length);
}

function handleFence(plan: Plan, node: SyntaxNode): void {
  const firstLine = plan.state.doc.lineAt(node.from).number;
  const lastLine = plan.state.doc.lineAt(node.to).number;
  for (let number = firstLine; number <= lastLine; number++) {
    pushLine(plan, plan.state.doc.line(number).from, 'cm-codeblock');
    plan.skipInline.add(number - 1);
  }
  if (blockRevealed(plan, firstLine, lastLine)) return;
  for (const mark of node.getChildren('CodeMark')) {
    const line = plan.state.doc.lineAt(mark.from);
    pushReplace(plan, line.from, line.to);
  }
}

function handleTable(plan: Plan, from: number, to: number): void {
  const firstLine = plan.state.doc.lineAt(from).number;
  const lastLine = plan.state.doc.lineAt(to).number;
  for (let number = firstLine; number <= lastLine; number++) plan.skipInline.add(number - 1);
  if (blockRevealed(plan, firstLine, lastLine)) return;
  pushWidgetReplace(plan, from, to, new TableWidget(plan.doc.slice(from, to), plan.opts.context));
}

function handleHr(plan: Plan, from: number, to: number): void {
  if (from < plan.frontmatterEnd) return;
  const line = plan.state.doc.lineAt(from).number;
  plan.skipInline.add(line - 1);
  if (plan.revealed.has(line - 1)) return;
  pushWidgetReplace(plan, from, to, new HrWidget());
}

/**
 * Niveles de anidación de un marcador de lista: 0 en la lista raíz. Las listas ordenadas
 * cuentan como contenedor, aunque sus propios marcadores (`1.`) no se decoran.
 */
function listLevel(node: SyntaxNode): number {
  let depth = 0;
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.name === 'BulletList' || parent.name === 'OrderedList') depth++;
  }
  return Math.max(0, depth - 1);
}

/**
 * Sangría francesa: la línea del elemento lleva `cm-list-line` y su nivel en `--list-level`;
 * el CSS da a viñeta y casilla un ancho fijo y a cada nivel otro, así las líneas visuales
 * siguientes alinean con el texto sin conocer el ancho real de la fuente. La sangría
 * inicial del fichero se oculta fuera de la línea del cursor (el nivel ya la aporta). En la
 * línea del cursor la sangría en bruto se ve, así que el nivel baja a 0 para no sumarla dos
 * veces. Si el marcador no abre la línea (`> - a`) no hay sangría colgante, pero la viñeta
 * se sustituye igual.
 */
function handleListMark(plan: Plan, from: number, to: number, node: SyntaxNode): void {
  const text = plan.doc.slice(from, to);
  if (text !== '-' && text !== '*' && text !== '+') return;
  const lineInfo = plan.state.doc.lineAt(from);
  const line = lineInfo.number;
  const opensLine = plan.doc.slice(lineInfo.from, from).trim() === '';
  const revealed = plan.revealed.has(line - 1);
  if (opensLine) {
    const level = revealed ? 0 : listLevel(node);
    pushLine(plan, lineInfo.from, 'cm-list-line', { style: `--list-level: ${level}` });
  }
  if (revealed) return;
  if (opensLine) pushReplace(plan, lineInfo.from, from);
  // Las tareas no llevan viñeta: se oculta «- » entero y la casilla es el único marcador.
  if (/^\s*[-*+]\s+\[[^\]\n]\]/.test(lineInfo.text)) {
    const gap = /^\s+/.exec(plan.doc.slice(to, lineInfo.to));
    pushReplace(plan, from, to + (gap?.[0].length ?? 0));
    return;
  }
  plan.out.push({ from, to, value: Decoration.replace({ widget: new BulletWidget(), block: false }) });
}

function handleBlockquote(plan: Plan, from: number, to: number): void {
  const firstLine = plan.state.doc.lineAt(from).number;
  const lastLine = plan.state.doc.lineAt(to).number;
  const first = plan.state.doc.line(firstLine);
  const match = /^\s*>\s*\[!([\p{L}\p{N}_-]+)\][+-]?\s*(.*)$/u.exec(first.text);

  if (match === null) {
    for (let number = firstLine; number <= lastLine; number++) {
      const line = plan.state.doc.line(number);
      pushLine(plan, line.from, 'cm-quote');
      if (plan.revealed.has(number - 1)) continue;
      const mark = /^\s*>\s?/.exec(line.text);
      if (mark !== null) pushReplace(plan, line.from, line.from + mark[0].length);
    }
    return;
  }

  const raw = (match[1] ?? '').toLowerCase();
  const type = CALLOUT_ALIASES[raw] ?? raw;
  const written = (match[2] ?? '').trim();
  const title = written === '' ? t(CALLOUT_TITLES[type] ?? msg('Nota')) : written;
  for (let number = firstLine; number <= lastLine; number++) {
    pushLine(plan, plan.state.doc.line(number).from, 'cm-callout', { 'data-callout': type });
  }
  // Esquinas de la caja redondeada del callout.
  pushLine(plan, first.from, 'cm-callout-start');
  pushLine(plan, plan.state.doc.line(lastLine).from, 'cm-callout-end');
  if (blockRevealed(plan, firstLine, lastLine)) return;
  // Reemplazo en línea (no de bloque): así la línea conserva fondo y esquinas.
  if (plan.mode !== 'block' && first.to > first.from) {
    plan.out.push({
      from: first.from,
      to: first.to,
      value: Decoration.replace({ widget: new CalloutTitleWidget(type, title), block: false }),
    });
  }
  plan.skipInline.add(firstLine - 1);
  for (let number = firstLine + 1; number <= lastLine; number++) {
    const line = plan.state.doc.line(number);
    const mark = /^\s*>\s?/.exec(line.text);
    if (mark !== null) pushReplace(plan, line.from, line.from + mark[0].length);
  }
}

function handleTask(plan: Plan, node: SyntaxNode): void {
  const marker = node.getChild('TaskMarker');
  if (marker === null) return;
  const text = plan.doc.slice(marker.from, marker.to);
  const checked = !/^\[ \]$/.test(text);
  const line = plan.state.doc.lineAt(marker.from).number;
  if (checked) pushLine(plan, plan.state.doc.line(line).from, 'cm-task-checked');
  if (plan.revealed.has(line - 1)) return;
  plan.out.push({
    from: marker.from,
    to: marker.to,
    value: Decoration.replace({ widget: new CheckboxWidget(line - 1, checked), block: false }),
  });
}

function handleEmphasis(plan: Plan, node: SyntaxNode, markName: string, className: string): void {
  const marks = node.getChildren(markName);
  const first = marks[0];
  const second = marks[1];
  if (first === undefined || second === undefined) return;
  pushMark(plan, first.to, second.from, className);
  if (touchesElement(plan, node.from, node.to)) return;
  pushReplace(plan, first.from, first.to);
  pushReplace(plan, second.from, second.to);
}

function handleInlineCode(plan: Plan, node: SyntaxNode): void {
  const marks = node.getChildren('CodeMark');
  const first = marks[0];
  const second = marks[1];
  if (first === undefined || second === undefined) return;
  plan.covered.push([node.from, node.to]);
  pushMark(plan, first.to, second.from, 'cm-inline-code');
  if (touchesElement(plan, node.from, node.to)) return;
  pushReplace(plan, first.from, first.to);
  pushReplace(plan, second.from, second.to);
}

function handleLink(plan: Plan, node: SyntaxNode): void {
  const before = node.from > 0 ? plan.doc[node.from - 1] : '';
  if (before === '[') {
    handleWikilink(plan, node);
    return;
  }
  if (node.parent?.name === 'Image') return;
  handleMarkdownLink(plan, node);
}

function handleWikilink(plan: Plan, node: SyntaxNode): void {
  const embed = plan.doc[node.from - 2] === '!';
  const fullFrom = embed ? node.from - 2 : node.from - 1;
  const fullTo = node.to + 1;
  if (isCovered(plan, fullFrom, fullTo)) return;
  plan.covered.push([fullFrom, fullTo]);

  const inner = plan.doc.slice(node.from + 1, node.to - 1);
  const link = parseWikilink(inner, embed);
  const context = plan.opts.context();
  const resolved = context.resolveLink(link, context.notePath);

  if (embed && IMAGE_EXTENSIONS.has(extensionOf(link.target))) {
    const width = link.alias !== null && /^\d+$/.test(link.alias) ? Number(link.alias) : null;
    const src = resolved === null ? link.target : context.resourceUrl(resolved);
    const alt = link.alias !== null && width === null ? link.alias : link.target;
    hideImage(plan, fullFrom, fullTo, src, alt, width);
    return;
  }

  const className = resolved === null ? 'cm-link is-unresolved' : 'cm-link';
  const attributes = {
    'data-target': resolved ?? link.target,
    'data-external': 'false',
    'data-unresolved': String(resolved === null),
  };
  const touched = touchesElement(plan, fullFrom, fullTo);
  if (link.alias !== null) {
    const aliasStart = fullFrom + 2 + inner.indexOf('|') + 1;
    const aliasEnd = aliasStart + link.alias.length;
    pushMark(plan, aliasStart, aliasEnd, className, attributes);
    if (!touched) {
      pushReplace(plan, fullFrom, aliasStart);
      pushReplace(plan, aliasEnd, fullTo);
    }
    return;
  }
  pushMark(plan, fullFrom + 2, fullTo - 2, className, attributes);
  if (!touched) {
    pushReplace(plan, fullFrom, fullFrom + 2);
    pushReplace(plan, fullTo - 2, fullTo);
  }
}

function handleMarkdownLink(plan: Plan, node: SyntaxNode): void {
  const url = node.getChild('URL');
  if (url === null) return;
  const marks = node.getChildren('LinkMark');
  const open = marks.find((mark) => plan.doc.slice(mark.from, mark.to) === '[');
  const close = marks.find((mark) => plan.doc.slice(mark.from, mark.to) === ']');
  if (open === undefined || close === undefined) return;
  const target = plan.doc.slice(url.from, url.to);
  const external = /^[a-z][a-z0-9+.-]*:/i.test(target);
  plan.covered.push([url.from, url.to]);
  const context = plan.opts.context();
  const resolved = external ? null : context.resolveLink({ target, heading: null, alias: null, embed: false }, context.notePath);
  const unresolved = !external && resolved === null;
  pushMark(plan, open.to, close.from, unresolved ? 'cm-link is-unresolved' : 'cm-link', {
    'data-target': external ? target : (resolved ?? target),
    'data-external': String(external),
    'data-unresolved': String(unresolved),
  });
  if (touchesElement(plan, node.from, node.to)) return;
  pushReplace(plan, node.from, open.to);
  pushReplace(plan, close.from, node.to);
}

function handleImage(plan: Plan, node: SyntaxNode): void {
  if (isCovered(plan, node.from, node.to)) return;
  const text = plan.doc.slice(node.from, node.to);
  if (text.includes('[[')) return;
  const url = node.getChild('URL');
  if (url === null) return;
  const src = plan.doc.slice(url.from, url.to);
  const external = /^[a-z][a-z0-9+.-]*:/i.test(src);
  const label = /^!\[([^\]]*)\]/.exec(text);
  const alt = label?.[1] ?? '';
  const context = plan.opts.context();
  hideImage(plan, node.from, node.to, external ? src : context.resourceUrl(src), alt, null);
}

function hideImage(plan: Plan, from: number, to: number, src: string, alt: string, width: number | null): void {
  if (isCovered(plan, from, to)) return;
  plan.covered.push([from, to]);
  const line = plan.state.doc.lineAt(from);
  pushReplace(plan, from, to);
  pushWidget(plan, line.to, new ImageWidget(src, alt, width), true);
}

function handleInline(plan: Plan, from: number, to: number): void {
  const firstLine = plan.state.doc.lineAt(from).number;
  const lastLine = plan.state.doc.lineAt(to).number;
  for (let number = firstLine; number <= lastLine; number++) {
    if (plan.skipInline.has(number - 1)) continue;
    if (number - 1 < plan.frontmatterLines) continue;
    const line = plan.state.doc.line(number);
    handleComments(plan, line);
    handleHighlights(plan, line);
    handleTags(plan, line);
  }
}

function handleComments(plan: Plan, line: { from: number; text: string }): void {
  const pattern = /%%([\s\S]*?)%%/g;
  for (let match = pattern.exec(line.text); match !== null; match = pattern.exec(line.text)) {
    const start = line.from + match.index;
    const end = start + match[0].length;
    if (isCovered(plan, start, end)) continue;
    plan.covered.push([start, end]);
    pushMark(plan, start + 2, end - 2, 'cm-comment');
    if (touchesElement(plan, start, end)) continue;
    pushReplace(plan, start, start + 2);
    pushReplace(plan, end - 2, end);
  }
}

function handleHighlights(plan: Plan, line: { from: number; text: string }): void {
  const pattern = /==([^=\n]+)==/g;
  for (let match = pattern.exec(line.text); match !== null; match = pattern.exec(line.text)) {
    const start = line.from + match.index;
    const end = start + match[0].length;
    if (isCovered(plan, start, end)) continue;
    plan.covered.push([start, end]);
    pushMark(plan, start + 2, end - 2, 'cm-highlight');
    if (touchesElement(plan, start, end)) continue;
    pushReplace(plan, start, start + 2);
    pushReplace(plan, end - 2, end);
  }
}

function handleTags(plan: Plan, line: { from: number; text: string }): void {
  const pattern = /(^|[\s(])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;
  for (let match = pattern.exec(line.text); match !== null; match = pattern.exec(line.text)) {
    const name = match[2] ?? '';
    const start = line.from + match.index + (match[1]?.length ?? 0);
    const end = start + 1 + name.length;
    if (isCovered(plan, start, end)) continue;
    pushMark(plan, start, end, 'cm-tag', { 'data-tag': name });
  }
}

function extensionOf(target: string): string {
  const base = target.slice(target.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot + 1).toLowerCase();
}
