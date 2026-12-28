// Menú contextual de la invitada como función pura: recibe lo que describe Electron y las
// acciones a ejecutar, y devuelve las entradas del menú. Sin Electron en tiempo de ejecución.

import type { MenuItemConstructorOptions } from 'electron';
import { t } from './i18n/index.ts';
import { classifyNavigation } from './policy.ts';

export interface ContextMenuParams {
  misspelledWord: string;
  dictionarySuggestions: readonly string[];
  linkURL: string;
  mediaType: string;
  srcURL: string;
  hasImageContents: boolean;
  isEditable: boolean;
  selectionText: string;
  editFlags: {
    canUndo: boolean;
    canRedo: boolean;
    canCut: boolean;
    canCopy: boolean;
    canPaste: boolean;
    canSelectAll: boolean;
  };
  x: number;
  y: number;
}

export interface ContextMenuActions {
  replaceMisspelling(word: string): void;
  addToDictionary(word: string): void;
  openExternal(url: string): void;
  copyText(text: string): void;
  copyImageAt(x: number, y: number): void;
  downloadURL(url: string): void;
  undo(): void;
  redo(): void;
  cut(): void;
  copy(): void;
  paste(): void;
  selectAll(): void;
}

/** Entradas del menú contextual; grupos separados por un único separador, sin colgantes. */
export function contextMenuTemplate(
  params: ContextMenuParams,
  actions: ContextMenuActions,
): MenuItemConstructorOptions[] {
  const groups: MenuItemConstructorOptions[][] = [];

  if (params.misspelledWord !== '') {
    const spelling: MenuItemConstructorOptions[] = params.dictionarySuggestions
      .slice(0, 5)
      .map((word) => ({ label: word, click: () => actions.replaceMisspelling(word) }));
    if (spelling.length === 0) spelling.push({ label: t('Sin sugerencias'), enabled: false });
    spelling.push({ label: t('Añadir al diccionario'), click: () => actions.addToDictionary(params.misspelledWord) });
    groups.push(spelling);
  }

  const linkDecision = params.linkURL === '' ? null : classifyNavigation(params.linkURL);
  if (linkDecision !== null && linkDecision.kind !== 'block') {
    const target = linkDecision.kind === 'external' ? linkDecision.url : params.linkURL;
    groups.push([
      { label: t('Abrir enlace en el navegador'), click: () => actions.openExternal(target) },
      { label: t('Copiar dirección del enlace'), click: () => actions.copyText(params.linkURL) },
    ]);
  }

  if (params.mediaType === 'image' && params.srcURL !== '') {
    groups.push([
      { label: t('Copiar imagen'), click: () => actions.copyImageAt(params.x, params.y) },
      { label: t('Guardar imagen…'), click: () => actions.downloadURL(params.srcURL) },
    ]);
  }

  if (params.isEditable) {
    groups.push([
      { label: t('Deshacer'), enabled: params.editFlags.canUndo, click: () => actions.undo() },
      { label: t('Rehacer'), enabled: params.editFlags.canRedo, click: () => actions.redo() },
      { type: 'separator' },
      { label: t('Cortar'), enabled: params.editFlags.canCut, click: () => actions.cut() },
      { label: t('Copiar'), enabled: params.editFlags.canCopy, click: () => actions.copy() },
      { label: t('Pegar'), enabled: params.editFlags.canPaste, click: () => actions.paste() },
      { label: t('Seleccionar todo'), enabled: params.editFlags.canSelectAll, click: () => actions.selectAll() },
    ]);
  } else if (params.selectionText !== '') {
    groups.push([{ label: t('Copiar'), click: () => actions.copy() }]);
  }

  return groups.flatMap((group, index) => (index === 0 ? group : [{ type: 'separator' as const }, ...group]));
}
