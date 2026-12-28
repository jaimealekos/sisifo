// Wikilinks `[[Nota]]` y sus incrustaciones `![[Nota]]`, `![[foto.png|300]]`.

import type { MarkdownIt, StateInline } from 'markdown-it';
import type { LinkTarget, RenderEnv } from '../render.ts';

/** Separa el interior de un `[[…]]` en destino, encabezado, alias e incrustación. */
export function parseWikilink(inner: string, embed: boolean): LinkTarget {
  let rest = inner;
  let alias: string | null = null;
  const pipe = rest.indexOf('|');
  if (pipe >= 0) {
    const raw = rest.slice(pipe + 1).trim();
    alias = raw === '' ? null : raw;
    rest = rest.slice(0, pipe);
  }
  let heading: string | null = null;
  const hash = rest.indexOf('#');
  if (hash >= 0) {
    const raw = rest.slice(hash + 1).trim();
    heading = raw === '' ? null : raw;
    rest = rest.slice(0, hash);
  }
  return { target: rest.trim(), heading, alias, embed };
}

function wikilinkRule(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  let open = start;
  let embed = false;
  if (src.charCodeAt(start) === 0x21) {
    if (src.slice(start, start + 3) !== '![[') return false;
    embed = true;
    open = start + 1;
  } else if (src.slice(start, start + 2) !== '[[') {
    return false;
  }
  const close = src.indexOf(']]', open + 2);
  if (close < 0) return false;
  const inner = src.slice(open + 2, close);
  if (inner.includes('\n')) return false;

  state.pos = close + 2;
  if (silent) return true;

  const env = state.env as RenderEnv;
  const link = parseWikilink(inner, embed);
  env.links.push(link);
  const token = state.push('html_inline', '', 0);
  token.content = env.renderWikilink(link);
  return true;
}

export function wikilinkPlugin(md: MarkdownIt): void {
  md.inline.ruler.before('link', 'wikilink', wikilinkRule);
}
