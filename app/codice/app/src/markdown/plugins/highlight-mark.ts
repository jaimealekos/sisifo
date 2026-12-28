// Resaltado `==texto==` → `<mark>`, procesando el inline interior (`==**b**==`).

import type { MarkdownIt, StateInline } from 'markdown-it';

function highlightMarkRule(state: StateInline, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x3d || state.src.charCodeAt(state.pos + 1) !== 0x3d) return false;
  const close = state.src.indexOf('==', state.pos + 2);
  if (close < 0) return false;
  const content = state.src.slice(state.pos + 2, close);
  if (content === '' || content.includes('\n')) return false;

  state.pos = close + 2;
  if (silent) return true;

  const open = state.push('mark_open', 'mark', 1);
  open.markup = '==';
  state.md.inline.parse(content, state.md, state.env, state.tokens);
  const closeToken = state.push('mark_close', 'mark', -1);
  closeToken.markup = '==';
  return true;
}

export function highlightMarkPlugin(md: MarkdownIt): void {
  md.inline.ruler.before('link', 'highlight_mark', highlightMarkRule);
}
