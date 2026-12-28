// Opciones base para las pruebas de ui-editor.

import type { EditorOptions } from '../../src/editor/index.ts';

export function makeOptions(overrides: Partial<EditorOptions> = {}): EditorOptions {
  return {
    kind: 'markdown',
    text: '',
    onChange: () => {},
    linkCandidates: () => [],
    onOpenLink: () => {},
    readableLineLength: true,
    spellcheck: true,
    ...overrides,
  };
}
