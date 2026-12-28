// Creación del editor CodeMirror 6.
// La interfaz pública vive en app/src/editor/index.ts.

import { EditorState, Transaction, type Extension } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  keymap,
  type KeyBinding,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { bracketMatching } from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import {
  indentList,
  insertLink,
  outdentList,
  toggleBold,
  toggleItalic,
  toggleTask,
} from './commands.ts';
import { linkCompletionSource } from './link-complete.ts';
import { editorTheme } from './theme.ts';

export type EditorKind = 'markdown' | 'text';

export interface EditorOptions {
  kind: EditorKind;
  text: string;
  /** Extensiones extra (p. ej. livePreview() de ui-livepreview). */
  extensions?: Extension[];
  /** Se llama tras cada cambio del usuario (no tras applyExternalText). */
  onChange(text: string): void;
  /** Candidatos para `[[`: rutas del vault (se muestran sin .md). */
  linkCandidates(): string[];
  /** Clic en un enlace interno o externo; `newTab` con Ctrl. */
  onOpenLink(target: string, external: boolean, newTab: boolean): void;
  /** Ajustes visuales. */
  readableLineLength: boolean;
  spellcheck: boolean;
}

interface FoundLink {
  from: number;
  to: number;
  target: string;
  external: boolean;
}

/** Enlace (wiki, markdown o URL suelta) que contiene `pos`, o null. */
function findLinkAt(state: EditorState, pos: number): FoundLink | null {
  const line = state.doc.lineAt(pos);
  const local = pos - line.from;
  const text = line.text;

  const wiki = /!?\[\[([^\]\n]+)\]\]/g;
  for (let match = wiki.exec(text); match !== null; match = wiki.exec(text)) {
    const start = match.index;
    const end = start + match[0].length;
    if (local >= start && local <= end) {
      const inner = (match[1] ?? '').split('|')[0] ?? '';
      const target = inner.split('#')[0] ?? inner;
      return { from: line.from + start, to: line.from + end, target, external: false };
    }
  }

  const md = /!?\[([^\]\n]*)\]\(([^)\n]+)\)/g;
  for (let match = md.exec(text); match !== null; match = md.exec(text)) {
    const start = match.index;
    const end = start + match[0].length;
    if (local >= start && local <= end) {
      const target = match[2] ?? '';
      return { from: line.from + start, to: line.from + end, target, external: /^[a-z][a-z0-9+.-]*:/i.test(target) };
    }
  }

  const url = /https?:\/\/[^\s)]+/g;
  for (let match = url.exec(text); match !== null; match = url.exec(text)) {
    const start = match.index;
    const end = start + match[0].length;
    if (local >= start && local <= end) {
      return { from: line.from + start, to: line.from + end, target: match[0], external: true };
    }
  }
  return null;
}

function formatKeymap(): KeyBinding[] {
  return [
    { key: 'Mod-b', run: toggleBold },
    { key: 'Mod-i', run: toggleItalic },
    { key: 'Mod-k', run: insertLink },
    { key: 'Mod-l', run: toggleTask },
    { key: 'Tab', run: indentList },
    { key: 'Shift-Tab', run: outdentList },
  ];
}

function linkClickHandler(onOpenLink: EditorOptions['onOpenLink']): Extension {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0) return false;
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null) return false;
      const link = findLinkAt(view.state, pos);
      if (link === null) return false;
      const range = view.state.selection.main;
      const cursorInside = range.from <= link.to && range.to >= link.from;
      if (cursorInside) return false;
      onOpenLink(link.target, link.external, event.ctrlKey || event.metaKey);
      event.preventDefault();
      return true;
    },
  });
}

/** Estado del editor para los ajustes dados, sin vista (usable en pruebas). */
export function createEditorState(opts: EditorOptions): EditorState {
  const extensions: Extension[] = [
    history(),
    drawSelection(),
    bracketMatching(),
    closeBrackets(),
    autocompletion({ override: [linkCompletionSource(() => opts.linkCandidates())] }),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ spellcheck: opts.spellcheck ? 'true' : 'false' }),
    linkClickHandler(opts.onOpenLink),
    search({ top: true }),
    keymap.of([
      ...formatKeymap(),
      { key: 'Mod-h', run: openSearchPanel },
      ...completionKeymap,
      ...closeBracketsKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...defaultKeymap,
    ]),
    editorTheme(opts.readableLineLength, opts.kind),
    EditorView.updateListener.of((update) => {
      if (!update.docChanged) return;
      const external = update.transactions.some(
        (tr) =>
          tr.annotation(Transaction.addToHistory) === false ||
          tr.annotation(Transaction.remote) === true,
      );
      if (external) return;
      opts.onChange(update.state.doc.toString());
    }),
  ];

  if (opts.kind === 'text') {
    extensions.push(highlightActiveLine());
  } else {
    // Sin la regla `:nombre:` de emojis: Codice no los convierte y teñía las horas (`00:04:30`).
    extensions.push(markdown({ base: markdownLanguage, codeLanguages: languages, extensions: { remove: ['Emoji'] } }));
  }
  extensions.push(...(opts.extensions ?? []));

  return EditorState.create({ doc: opts.text, extensions });
}

/** Monta el editor en `parent` y devuelve la vista. */
export function mountEditor(parent: HTMLElement, opts: EditorOptions): EditorView {
  return new EditorView({ state: createEditorState(opts), parent });
}
