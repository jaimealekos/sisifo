// Título de callout de la vista previa en vivo.
// Sustituye `> [!tipo] Título` por el icono del tipo y el título cuando la línea
// no está revelada.

import { WidgetType } from '@codemirror/view';
import type { IconNode } from 'lucide';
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

/** Icono Lucide por tipo canónico de callout, igual que el lector. */
const CALLOUT_ICONS: Record<string, IconNode> = {
  note: Pencil,
  abstract: ClipboardList,
  info: Info,
  todo: CircleCheck,
  tip: Flame,
  success: Check,
  question: CircleQuestionMark,
  warning: TriangleAlert,
  failure: X,
  danger: Zap,
  bug: Bug,
  example: List,
  quote: Quote,
};

function kebabCase(key: string): string {
  return key.replace(/([A-Z])/g, '-$1').toLowerCase();
}

/** SVG en línea del icono del tipo; decorativo (el título lleva el texto). */
function iconMarkup(type: string): string {
  const icon = CALLOUT_ICONS[type] ?? CALLOUT_ICONS.note;
  const inner = (icon ?? [])
    .map(([tag, attrs]) => {
      const rendered = Object.entries(attrs)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => `${kebabCase(key)}="${String(value)}"`)
        .join(' ');
      return `<${tag}${rendered === '' ? '' : ` ${rendered}`}></${tag}>`;
    })
    .join('');
  return (
    '<svg class="cm-callout-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" ' +
    `viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
  );
}

export class CalloutTitleWidget extends WidgetType {
  type: string;
  title: string;

  constructor(type: string, title: string) {
    super();
    this.type = type;
    this.title = title;
  }

  eq(other: CalloutTitleWidget): boolean {
    return other.type === this.type && other.title === this.title;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-callout-title';
    span.setAttribute('data-callout', this.type);
    span.innerHTML = iconMarkup(this.type);
    const text = document.createElement('span');
    text.className = 'cm-callout-title-text';
    text.textContent = this.title;
    span.appendChild(text);
    return span;
  }
}
