// Superficie pública del módulo ui-livepreview.

import type { Extension } from '@codemirror/state';
import { StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import {
  computeBlockDecorations,
  computeInlineDecorations,
  type LivePreviewOptions,
} from './decorations.ts';
import { propertiesTextField, setPropertiesText } from './widgets/properties.ts';

export type { LivePreviewOptions } from './decorations.ts';
export { computeDecorations, revealedLines } from './decorations.ts';

/** true si el modo «Editar como texto» de propiedades cambió en esta actualización. */
function propertiesModeChanged(update: ViewUpdate): boolean {
  return update.startState.field(propertiesTextField, false) !== update.state.field(propertiesTextField, false);
}

/**
 * Extensión de CodeMirror con la vista previa en vivo. Las decoraciones de línea y en
 * línea viven en un `ViewPlugin` que lee `view.visibleRanges` sin despachar; las de
 * bloque (widgets `block: true` y reemplazos multilínea) van en un `StateField`, como
 * exige CodeMirror. Los clics de enlace y etiqueta se recogen con manejadores de eventos.
 */
export function livePreview(opts: LivePreviewOptions): Extension {
  const blocks = StateField.define<DecorationSet>({
    create: (state) => Decoration.set(computeBlockDecorations(state, opts), true),
    update(value, transaction) {
      const propertiesMode = transaction.effects.some((effect) => effect.is(setPropertiesText));
      if (transaction.docChanged || transaction.selection !== undefined || propertiesMode) {
        return Decoration.set(computeBlockDecorations(transaction.state, opts), true);
      }
      return value.map(transaction.changes);
    },
    provide: (field) => EditorView.decorations.from(field),
  });

  const inline = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = Decoration.set(computeInlineDecorations(view.state, opts, view.visibleRanges), true);
      }

      update(update: ViewUpdate): void {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          propertiesModeChanged(update)
        ) {
          this.decorations = Decoration.set(
            computeInlineDecorations(update.state, opts, update.view.visibleRanges),
            true,
          );
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );

  const clicks = EditorView.domEventHandlers({
    mousedown(event, view) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return false;
      const link = target.closest('.cm-link');
      if (link instanceof HTMLElement && link.dataset.target !== undefined) {
        const pos = view.posAtDOM(link);
        const end = pos + (link.textContent?.length ?? 0);
        const inside = view.state.selection.ranges.some((range) => range.from <= end && range.to >= pos);
        if (inside) return false;
        opts.onOpenLink(link.dataset.target, link.dataset.external === 'true', event.ctrlKey || event.metaKey);
        event.preventDefault();
        return true;
      }
      const tag = target.closest('.cm-tag');
      if (tag instanceof HTMLElement && tag.dataset.tag !== undefined) {
        opts.onOpenTag(tag.dataset.tag);
        event.preventDefault();
        return true;
      }
      return false;
    },
  });

  return [propertiesTextField, blocks, inline, clicks];
}
