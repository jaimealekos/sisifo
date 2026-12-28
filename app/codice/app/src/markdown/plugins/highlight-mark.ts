// Resaltado `==texto==` → `<mark>`, procesando el inline interior (`==**b**==`).

import type { MarkdownIt, StateInline } from 'markdown-it';

function highlightMarkRule(state: StateInline, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x3d || state.src.charCodeAt(state.pos + 1) !== 0x3d) return false;
  const start = state.pos + 2;
  const close = state.src.indexOf('==', start);
  if (close < 0) return false;
  const content = state.src.slice(start, close);
  if (content === '' || content.includes('\n')) return false;

  if (!silent) {
    // El interior se procesa en este mismo estado, como hace markdown-it con los enlaces. Un
    // `inline.parse` aparte sobre `state.tokens` fusiona textos ya emitidos y descoloca las
    // posiciones que guardan los delimitadores de fuera (`**a** ==b==` no se podía pintar).
    const outerMax = state.posMax;
    state.push('mark_open', 'mark', 1).markup = '==';
    state.pos = start;
    state.posMax = close;
    state.md.inline.tokenize(state);
    state.posMax = outerMax;
    state.push('mark_close', 'mark', -1).markup = '==';
  }
  state.pos = close + 2;
  return true;
}

export function highlightMarkPlugin(md: MarkdownIt): void {
  md.inline.ruler.before('link', 'highlight_mark', highlightMarkRule);
}
