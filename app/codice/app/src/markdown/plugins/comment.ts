// Comentarios `%% … %%` (en línea y en bloque): no se pintan.
// Al ser reglas de markdown-it, las vallas y los fragmentos de código quedan intactos.

import type { MarkdownIt, StateBlock, StateInline } from 'markdown-it';

const PERCENT = 0x25;

function commentInlineRule(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  if (src.charCodeAt(start) !== PERCENT || src.charCodeAt(start + 1) !== PERCENT) return false;
  const close = src.indexOf('%%', start + 2);
  if (close < 0) return false;
  state.pos = close + 2;
  return true;
}

function commentBlockRule(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const start = (state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0);
  if (state.src.slice(start, start + 2) !== '%%') return false;
  const close = state.src.indexOf('%%', start + 2);
  if (close < 0) return false;
  if (silent) return true;

  let line = startLine;
  while (line < endLine && (state.eMarks[line] ?? 0) <= close) line++;
  state.line = line + 1;
  return true;
}

export function commentPlugin(md: MarkdownIt): void {
  md.block.ruler.before('paragraph', 'comment', commentBlockRule);
  md.inline.ruler.before('link', 'comment', commentInlineRule);
}
