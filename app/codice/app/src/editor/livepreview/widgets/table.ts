// Tabla GFM de la vista previa en vivo: fuera de la línea del
// cursor se pinta con el mismo HTML que el lector; al pulsarla se revela.

import { WidgetType, type EditorView } from '@codemirror/view';
import { renderMarkdown, type RenderContext } from '../../../markdown/index.ts';

export class TableWidget extends WidgetType {
  source: string;
  context: () => RenderContext;

  constructor(source: string, context: () => RenderContext) {
    super();
    this.source = source;
    this.context = context;
  }

  eq(other: TableWidget): boolean {
    return other.source === this.source;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-table-widget markdown-reader';
    wrapper.innerHTML = renderMarkdown(this.source, this.context()).html;
    wrapper.addEventListener('mousedown', (event) => {
      event.preventDefault();
      view.dispatch({ selection: { anchor: view.posAtDOM(wrapper) } });
    });
    return wrapper;
  }

  ignoreEvent(): boolean {
    return true;
  }
}
