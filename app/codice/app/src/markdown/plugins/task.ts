// Listas de tareas GFM: `- [ ]` y `- [x]` con casilla clicable.
// En notas incrustadas (depth > 0) la casilla no lleva `data-line`: no es clicable.

import type { MarkdownIt, StateCore, Token } from 'markdown-it';
import { escapeAttr } from '../escape.ts';

/** Quita `[x] ` del primer texto del elemento para que no se pinte la marca. */
function stripCheckbox(children: Token[] | null): void {
  if (children === null || children.length === 0) return;
  const first = children[0];
  if (first === undefined || first.type !== 'text') return;
  first.content = first.content.replace(/^\[[^\]]\]\s?/, '');
  if (first.content === '') children.shift();
}

function taskRule(state: StateCore): void {
  const tokens = state.tokens;
  const env = state.env as { lineOffset?: number; depth?: number; token?: string };
  const lineOffset = env.lineOffset ?? 0;
  const interactive = (env.depth ?? 0) === 0;

  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline === undefined || inline.type !== 'inline') continue;
    if (tokens[i - 1]?.type !== 'paragraph_open') continue;
    const item = tokens[i - 2];
    if (item === undefined || item.type !== 'list_item_open') continue;

    const match = /^\[([^\]])\]\s/.exec(inline.content);
    if (match === null) continue;

    const mark = match[1] ?? ' ';
    const checked = mark.trim() !== '';
    const line = (item.map?.[0] ?? 0) + lineOffset;
    const rest = inline.content.replace(/^\[[^\]]\]\s/, '').replace(/\n/g, ' ').trim();
    const dataLine = interactive ? ` data-line="${line}"` : '';

    stripCheckbox(inline.children);
    const checkbox = new state.Token('html_inline', '', 0);
    checkbox.content =
      `<input type="checkbox" class="task-list-item-checkbox"${checked ? ' checked' : ''}` +
      `${dataLine} data-codice="${escapeAttr(env.token ?? '')}" aria-label="${escapeAttr(rest)}">`;
    inline.children = [checkbox, ...(inline.children ?? [])];

    item.attrJoin('class', 'task-list-item');
    if (checked) item.attrJoin('class', 'is-checked');
  }
}

export function taskPlugin(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'task', taskRule);
}
