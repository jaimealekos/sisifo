// Saneado del HTML del lector con DOMPurify 3 (perfil HTML), en una sola pasada.
// En la app se usa `window`; en Node, la ventana de happy-dom que instala la prueba.

import DOMPurify from 'dompurify';
import type { DOMPurify as Purify, WindowLike } from 'dompurify';

/** Esquemas de URL de la app además de los del perfil por defecto de DOMPurify. */
const ALLOWED_URI_REGEXP =
  /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|blob|codice-vault):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i;

/** Atributos propios del renderizado que no están en el perfil por defecto. */
const ADD_ATTR = [
  'checked',
  'width',
  'open',
  'target',
  'rel',
  'data-line',
  'data-href',
  'data-callout',
  'data-tag',
  'data-codice',
];

/** URLs `data:`: solo imágenes incrustadas en un `<img>`; el resto no es de fiar. */
const DATA_URI_RE = /^\s*data:/i;
const DATA_IMAGE_RE = /^\s*data:image\//i;
const URL_ATTRIBUTES = new Set(['src', 'href', 'xlink:href']);

/** Solo se admite alineación en el atributo `style` (tablas GFM). */
const ALIGN_STYLE_RE = /^\s*text-align\s*:\s*(left|center|right)\s*;?\s*$/i;

/** Etiquetas interactivas que solo puede generar el propio renderizado. */
const FORBID_TAGS = ['form', 'textarea', 'select'];

/** Controles que sí produce el lector; el resto de `button`/`input` se descarta. */
function isGeneratedControl(element: Element): boolean {
  const tag = element.tagName.toLowerCase();
  if (tag === 'button') {
    return element.classList.contains('copy-code') || element.classList.contains('internal-embed-open');
  }
  if (tag === 'input') {
    return element.getAttribute('type') === 'checkbox' && element.classList.contains('task-list-item-checkbox');
  }
  return true;
}

function installHooks(purify: Purify): void {
  purify.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName !== 'button' && data.tagName !== 'input') return;
    const element = node as Element;
    if (!isGeneratedControl(element)) element.remove();
  });

  purify.addHook('uponSanitizeAttribute', (node, data) => {
    if (data.attrName === 'style' && !ALIGN_STYLE_RE.test(data.attrValue)) {
      data.keepAttr = false;
      return;
    }
    if (!URL_ATTRIBUTES.has(data.attrName.toLowerCase())) return;
    if (!DATA_URI_RE.test(data.attrValue)) return;
    const element = node as Element;
    if (element.tagName === 'IMG' && DATA_IMAGE_RE.test(data.attrValue)) return;
    data.keepAttr = false;
  });

  purify.addHook('afterSanitizeAttributes', (node) => {
    const element = node as Element;
    if (element.tagName === 'A' && element.getAttribute('target') === '_blank') {
      element.setAttribute('rel', 'noopener noreferrer');
    }
  });
}

let instance: Purify | null = null;

function getInstance(): Purify {
  if (instance === null) {
    const win = (globalThis as { window?: WindowLike }).window;
    instance = win === undefined ? DOMPurify() : DOMPurify(win);
    installHooks(instance);
  }
  return instance;
}

/** Devuelve el HTML saneado; ya se puede asignar a `innerHTML`. */
export function sanitizeHtml(html: string): string {
  return getInstance().sanitize(html, { ADD_ATTR, ALLOWED_URI_REGEXP, FORBID_TAGS });
}
