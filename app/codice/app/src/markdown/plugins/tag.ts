// Etiquetas `#etiqueta` y `#a/b` (no en títulos, ni en código, ni solo cifras,
// ni pegadas a una palabra).

import type { MarkdownIt, StateInline } from 'markdown-it';
import { escapeAttr } from '../escape.ts';

const TAG_RE = /^#([\p{L}\p{N}_/-]+)/u;

function isBoundary(src: string, pos: number): boolean {
  if (pos === 0) return true;
  const before = src.charCodeAt(pos - 1);
  return before === 0x20 || before === 0x09 || before === 0x0a || before === 0x0d;
}

function tagRule(state: StateInline, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x23) return false;
  if (!isBoundary(state.src, state.pos)) return false;
  const match = TAG_RE.exec(state.src.slice(state.pos));
  if (match === null) return false;
  const name = match[1] ?? '';
  if (name === '' || /^\d+$/.test(name)) return false;

  state.pos += match[0].length;
  if (silent) return true;

  const token = state.push('html_inline', '', 0);
  token.content = `<a class="tag" data-tag="${escapeAttr(name)}">#${escapeAttr(name)}</a>`;
  return true;
}

export function tagPlugin(md: MarkdownIt): void {
  md.inline.ruler.before('link', 'tag', tagRule);
}
