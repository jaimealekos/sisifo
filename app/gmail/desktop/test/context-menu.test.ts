// Menú contextual puro: grupos, separadores y límites del contrato.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { contextMenuTemplate } from '../src/context-menu.ts';
import type { ContextMenuActions, ContextMenuParams } from '../src/context-menu.ts';

function makeParams(overrides: Partial<ContextMenuParams> = {}): ContextMenuParams {
  return {
    misspelledWord: '',
    dictionarySuggestions: [],
    linkURL: '',
    mediaType: 'none',
    srcURL: '',
    hasImageContents: false,
    isEditable: false,
    selectionText: '',
    editFlags: {
      canUndo: false,
      canRedo: false,
      canCut: false,
      canCopy: false,
      canPaste: false,
      canSelectAll: false,
    },
    x: 10,
    y: 20,
    ...overrides,
  };
}

function makeActions(): { actions: ContextMenuActions; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    actions: {
      replaceMisspelling: (word) => calls.push(`replace:${word}`),
      addToDictionary: (word) => calls.push(`dictionary:${word}`),
      openExternal: (url) => calls.push(`open:${url}`),
      copyText: (text) => calls.push(`text:${text}`),
      copyImageAt: (x, y) => calls.push(`image:${x},${y}`),
      downloadURL: (url) => calls.push(`download:${url}`),
      undo: () => calls.push('undo'),
      redo: () => calls.push('redo'),
      cut: () => calls.push('cut'),
      copy: () => calls.push('copy'),
      paste: () => calls.push('paste'),
      selectAll: () => calls.push('selectAll'),
    },
  };
}

function labels(template: ReturnType<typeof contextMenuTemplate>): string[] {
  return template.map((item) => String(item.label ?? item.type ?? ''));
}

function separatorsAtEnds(items: Array<{ type?: string }>): boolean {
  return items[0]?.type === 'separator' || items.at(-1)?.type === 'separator';
}

describe('contextMenuTemplate', () => {
  it('limita las sugerencias a 5 y añade el diccionario', () => {
    const params = makeParams({
      misspelledWord: 'hla',
      dictionarySuggestions: ['hola', 'ala', 'ola', 'bla', 'cla', 'dla', 'ela'],
    });
    const { actions } = makeActions();
    const menu = contextMenuTemplate(params, actions);
    assert.deepEqual(labels(menu), ['hola', 'ala', 'ola', 'bla', 'cla', 'Añadir al diccionario']);
  });

  it('sin sugerencias muestra una entrada deshabilitada', () => {
    const menu = contextMenuTemplate(makeParams({ misspelledWord: 'hla' }), makeActions().actions);
    assert.deepEqual(labels(menu), ['Sin sugerencias', 'Añadir al diccionario']);
    assert.equal(menu[0]?.enabled, false);
  });

  it('agrupa enlace externo y selección no editable con un separador', () => {
    const menu = contextMenuTemplate(
      makeParams({ linkURL: 'https://ejemplo.org/', selectionText: 'texto' }),
      makeActions().actions,
    );
    assert.deepEqual(labels(menu), [
      'Abrir enlace en el navegador',
      'Copiar dirección del enlace',
      'separator',
      'Copiar',
    ]);
    assert.equal(separatorsAtEnds(menu), false);
    assert.equal(menu.filter((item) => item.type === 'separator').length, 1);
  });

  it('deshabilita Pegar cuando canPaste es false', () => {
    const menu = contextMenuTemplate(makeParams({ isEditable: true }), makeActions().actions);
    const paste = menu.find((item) => item.label === 'Pegar');
    assert.ok(paste !== undefined);
    assert.equal(paste.enabled, false);
    assert.equal(separatorsAtEnds(menu), false);
  });

  it('sin grupos devuelve una lista vacía', () => {
    assert.deepEqual(contextMenuTemplate(makeParams(), makeActions().actions), []);
  });
});
