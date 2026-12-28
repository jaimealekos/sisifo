// Tarjeta de propiedades editable de la vista previa en vivo.
// Cada cambio de un valor, una propiedad o su tipo despacha una transacción que sustituye
// solo el bloque de frontmatter; la edición se hace sobre el documento YAML para conservar
// comentarios, nulos, orden y estilo de las claves que el usuario no tocó. «Editar como
// texto» revela el YAML y deja volver a la tarjeta.

import { StateEffect, StateField } from '@codemirror/state';
import { WidgetType, type EditorView } from '@codemirror/view';
import { isMap, parseDocument, Scalar, stringify } from 'yaml';
import type { IconNode } from 'lucide';
import TextAlignStart from 'lucide/dist/esm/icons/text-align-start.mjs';
import List from 'lucide/dist/esm/icons/list.mjs';
import Binary from 'lucide/dist/esm/icons/binary.mjs';
import SquareCheckBig from 'lucide/dist/esm/icons/square-check-big.mjs';
import Calendar from 'lucide/dist/esm/icons/calendar.mjs';
import Clock from 'lucide/dist/esm/icons/clock.mjs';
import Trash from 'lucide/dist/esm/icons/trash.mjs';
import { parseFrontmatter } from '../../../markdown/index.ts';
import { msg, t } from '../../../i18n/index.ts';

/** Modo de la tarjeta: `false` tarjeta, `true` YAML visible. Se recuerda por nota. */
export const setPropertiesText = StateEffect.define<boolean>();

export const propertiesTextField = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setPropertiesText)) return effect.value;
    }
    return value;
  },
});

/** Bloque de frontmatter al principio del documento (admite el bloque vacío `---\n---`). */
export interface FrontmatterBlock {
  /** Texto YAML interior, sin las cercas. */
  yaml: string;
  /** Longitud total del bloque, cercas incluidas. */
  length: number;
  /** Líneas del bloque, cercas incluidas. */
  lines: number;
  /** Texto posterior al bloque. */
  body: string;
}

const FRONTMATTER_BLOCK_RE = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?:\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** Detecta el bloque de frontmatter inicial, incluido el vacío. */
export function frontmatterBlock(source: string): FrontmatterBlock | null {
  const match = FRONTMATTER_BLOCK_RE.exec(source);
  if (match === null) return null;
  const block = match[0];
  return {
    yaml: match[1] ?? '',
    length: block.length,
    lines: block.replace(/\r?\n$/, '').split(/\r?\n/).length,
    body: source.slice(block.length),
  };
}

/** Datos del bloque: `{}` si está vacío, `null` si no hay bloque o no es un mapa. */
export function frontmatterData(source: string): Record<string, unknown> | null {
  const block = frontmatterBlock(source);
  if (block === null) return null;
  if (block.yaml.trim() === '') return {};
  return parseFrontmatter(source).data;
}

/** Operación de edición sobre una sola clave del frontmatter. */
export type FrontmatterEdit =
  | { kind: 'set'; key: string; value: unknown }
  | { kind: 'delete'; key: string }
  | { kind: 'rename'; from: string; to: string };

/**
 * Devuelve `source` con la operación aplicada al YAML, conservando comentarios, nulos,
 * orden y estilo del resto de claves, y el cuerpo intacto.
 */
export function editFrontmatter(source: string, edit: FrontmatterEdit): string {
  const block = frontmatterBlock(source);
  if (block === null) return source;
  const document = parseDocument(block.yaml);
  const map = document.contents !== null && isMap(document.contents) ? document.contents : null;
  if (document.contents !== null && map === null) return source;

  switch (edit.kind) {
    case 'set':
      document.set(edit.key, edit.value);
      break;
    case 'delete':
      if (map !== null) document.delete(edit.key);
      break;
    case 'rename': {
      const item = map?.items.find((pair) => String(pair.key) === edit.from);
      if (item !== undefined && item.key instanceof Scalar) item.key.value = edit.to;
      break;
    }
  }

  const contents = document.contents;
  const empty = contents === null || (isMap(contents) && contents.items.length === 0);
  const yamlText = empty ? '' : document.toString();
  return `---\n${yamlText}---\n${block.body}`;
}

/** Tipos que ofrece el desplegable de una propiedad. */
const PROPERTY_TYPES = ['texto', 'número', 'casilla', 'lista', 'fecha', 'fecha y hora'] as const; // sin traducir

/** Etiquetas visibles de los tipos; los identificadores no cambian. */
const PROPERTY_TYPE_LABELS: Record<string, string> = {
  texto: msg('texto'),
  'número': msg('número'), // sin traducir
  casilla: msg('casilla'),
  lista: msg('lista'),
  fecha: msg('fecha'),
  'fecha y hora': msg('fecha y hora'), // sin traducir
};

/** Icono Lucide por tipo de propiedad. */
const PROPERTY_TYPE_ICONS: Record<string, IconNode> = {
  texto: TextAlignStart,
  lista: List,
  número: Binary,
  casilla: SquareCheckBig,
  fecha: Calendar,
  'fecha y hora': Clock, // sin traducir
};

function kebabCase(key: string): string {
  return key.replace(/([A-Z])/g, '-$1').toLowerCase();
}

/** SVG en línea de un icono Lucide, decorativo (la etiqueta lleva el texto). */
function svgMarkup(icon: IconNode | undefined): string {
  const inner = (icon ?? [])
    .map(([tag, attrs]) => {
      const rendered = Object.entries(attrs)
        .filter(([, renderedValue]) => renderedValue !== undefined)
        .map(([key, renderedValue]) => `${kebabCase(key)}="${String(renderedValue)}"`)
        .join(' ');
      return `<${tag}${rendered === '' ? '' : ` ${rendered}`}></${tag}>`;
    })
    .join('');
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" ' +
    `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ` +
    `stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
  );
}

function typeIconMarkup(type: string): string {
  return svgMarkup(PROPERTY_TYPE_ICONS[type]);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ');
  if (value === null || value === undefined) return '';
  if (isPlainObject(value)) return stringify(value, { flow: true, lineWidth: 0 }).trim();
  return String(value);
}

/** Tipo con el que se representa el valor actual. */
function detectType(value: unknown): string {
  if (Array.isArray(value)) return 'lista';
  if (typeof value === 'boolean') return 'casilla';
  if (typeof value === 'number') return 'número'; // sin traducir
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return 'fecha'; // sin traducir
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}[T ]/.test(value)) return 'fecha y hora'; // sin traducir
  return 'texto';
}

/** Convierte el valor al tipo elegido en el desplegable. */
function convertType(value: unknown, type: string): unknown {
  if (type === 'lista') {
    return formatValue(value)
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
  }
  if (type === 'casilla') {
    if (typeof value === 'boolean') return value;
    const text = formatValue(value).trim().toLowerCase();
    return text === 'true' || text === '1' || text === 'sí' || text === 'si'; // sin traducir
  }
  if (type === 'número') { // sin traducir
    const parsed = Number(formatValue(value));
    return formatValue(value).trim() !== '' && Number.isFinite(parsed) ? parsed : 0;
  }
  return formatValue(value);
}

/** Conserva el tipo del valor previo cuando el texto se puede leer como ese tipo. */
function coerce(raw: string, previous: unknown): unknown {
  if (Array.isArray(previous)) {
    return raw
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
  }
  if (typeof previous === 'number') {
    const parsed = Number(raw);
    return raw.trim() !== '' && Number.isFinite(parsed) ? parsed : raw;
  }
  if (typeof previous === 'boolean') {
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return previous;
  }
  return raw;
}

/** Aplica una edición al frontmatter sustituyendo solo ese bloque del documento. */
function applyEdit(view: EditorView, edit: FrontmatterEdit): void {
  const source = view.state.doc.toString();
  const block = frontmatterBlock(source);
  if (block === null) return;
  const updated = editFrontmatter(source, edit);
  const newBlock = updated.slice(0, updated.length - block.body.length);
  if (newBlock === source.slice(0, block.length)) return;
  view.dispatch({ changes: { from: 0, to: block.length, insert: newBlock } });
}

/** Nombre libre para una propiedad nueva. */
function nextKey(data: Record<string, unknown>): string {
  let key = 'nueva';
  let suffix = 2;
  while (key in data) {
    key = `nueva${suffix}`;
    suffix++;
  }
  return key;
}

export class PropertiesWidget extends WidgetType {
  data: Record<string, unknown>;
  /** Cierre del menú de tipo abierto, para no dejar oyentes colgando. */
  private activeMenuClose: (() => void) | null = null;

  constructor(data: Record<string, unknown>) {
    super();
    this.data = data;
  }

  eq(other: PropertiesWidget): boolean {
    return JSON.stringify(other.data) === JSON.stringify(this.data);
  }

  toDOM(view: EditorView): HTMLElement {
    const card = document.createElement('div');
    card.className = 'cm-properties-card';

    const header = document.createElement('div');
    header.className = 'cm-properties-header';
    const heading = document.createElement('span');
    heading.className = 'cm-properties-heading';
    heading.textContent = t('Propiedades');
    const editText = document.createElement('button');
    editText.type = 'button';
    editText.className = 'cm-properties-edit-text';
    editText.textContent = t('Editar como texto');
    editText.setAttribute('aria-label', t('Editar como texto'));
    editText.addEventListener('click', () => {
      view.dispatch({ effects: setPropertiesText.of(true) });
    });
    header.append(heading, editText);
    card.appendChild(header);

    for (const [key, value] of Object.entries(this.data)) {
      card.appendChild(this.buildRow(view, key, value));
    }

    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'cm-properties-add';
    add.textContent = t('+ Añadir propiedad');
    add.addEventListener('click', () => {
      applyEdit(view, { kind: 'set', key: nextKey(this.data), value: '' });
    });
    card.appendChild(add);
    return card;
  }

  private buildRow(view: EditorView, key: string, value: unknown): HTMLElement {
    const row = document.createElement('div');
    row.className = 'cm-properties-row';
    row.setAttribute('data-key', key);

    // Columna fija: icono del tipo + nombre editable.
    const keyCell = document.createElement('div');
    keyCell.className = 'cm-properties-key-cell';

    const currentType = detectType(value);
    const typeButton = document.createElement('button');
    typeButton.type = 'button';
    typeButton.className = 'cm-properties-type';
    const typeLabel = t('Tipo de {name}', { name: key });
    typeButton.setAttribute('aria-label', typeLabel);
    typeButton.setAttribute('aria-haspopup', 'menu');
    typeButton.setAttribute('aria-expanded', 'false');
    typeButton.title = typeLabel;
    typeButton.innerHTML = typeIconMarkup(currentType);

    const name = document.createElement('input');
    name.type = 'text';
    name.className = 'cm-properties-key';
    name.value = key;
    name.setAttribute('aria-label', t('Nombre de {name}', { name: key }));
    name.addEventListener('change', () => {
      const next = name.value.trim();
      if (next === '' || next === key || next in this.data) {
        name.value = key;
        return;
      }
      applyEdit(view, { kind: 'rename', from: key, to: next });
    });
    keyCell.append(typeButton, name);

    // Valor editable + acciones (visibles con el puntero o el foco).
    const valueCell = document.createElement('div');
    valueCell.className = 'cm-properties-value-cell';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'cm-properties-value';
    input.value = formatValue(value);
    input.setAttribute('data-key', key);
    input.setAttribute('aria-label', key);
    input.title = key;
    input.addEventListener('change', () => {
      applyEdit(view, { kind: 'set', key, value: coerce(input.value, this.data[key]) });
    });

    if (isPlainObject(value)) {
      const preview = document.createElement('code');
      preview.className = 'cm-properties-object';
      preview.textContent = formatValue(value);
      const editAsText = document.createElement('button');
      editAsText.type = 'button';
      editAsText.className = 'cm-properties-object-edit';
      editAsText.textContent = t('Editar como texto');
      editAsText.addEventListener('click', () => {
        preview.replaceWith(input);
        editAsText.remove();
      });
      valueCell.append(preview, editAsText);
    } else {
      valueCell.append(input);
    }

    const actions = document.createElement('div');
    actions.className = 'cm-properties-actions';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'cm-properties-remove';
    remove.innerHTML = svgMarkup(Trash);
    const removeLabel = t('Eliminar {name}', { name: key });
    remove.setAttribute('aria-label', removeLabel);
    remove.title = removeLabel;
    remove.addEventListener('click', () => {
      applyEdit(view, { kind: 'delete', key });
    });
    actions.appendChild(remove);
    valueCell.appendChild(actions);

    const menu = this.buildTypeMenu(view, key, value, currentType);
    typeButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (menu.hidden) this.openTypeMenu(menu, typeButton);
      else this.closeTypeMenu();
    });

    row.append(keyCell, valueCell, menu);
    return row;
  }

  /** Menú de tipos en el sitio, sin controles nativos. */
  private buildTypeMenu(view: EditorView, key: string, value: unknown, current: string): HTMLElement {
    const menu = document.createElement('div');
    menu.className = 'cm-properties-type-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', t('Tipo de {name}', { name: key }));
    menu.hidden = true;
    for (const option of PROPERTY_TYPES) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'cm-properties-type-option';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(option === current));
      item.textContent = t(PROPERTY_TYPE_LABELS[option] ?? option);
      item.addEventListener('click', () => {
        this.closeTypeMenu();
        applyEdit(view, { kind: 'set', key, value: convertType(value, option) });
      });
      menu.appendChild(item);
    }
    return menu;
  }

  private openTypeMenu(menu: HTMLElement, anchor: HTMLElement): void {
    this.closeTypeMenu();
    menu.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target;
      if (target instanceof Node && (menu.contains(target) || anchor.contains(target))) return;
      this.closeTypeMenu();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') this.closeTypeMenu();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    this.activeMenuClose = () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      menu.hidden = true;
      anchor.setAttribute('aria-expanded', 'false');
    };
  }

  private closeTypeMenu(): void {
    const close = this.activeMenuClose;
    this.activeMenuClose = null;
    if (close !== null) close();
  }

  destroy(): void {
    this.closeTypeMenu();
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** En modo texto, botón para volver a la tarjeta. */
export class PropertiesTextToggleWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-properties-view-card';
    button.textContent = t('Ver como tarjeta');
    button.addEventListener('click', () => {
      view.dispatch({ effects: setPropertiesText.of(false) });
    });
    return button;
  }
}
