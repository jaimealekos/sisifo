// Casilla de tarea de la vista previa en vivo.
// Al pulsarla despacha `toggleTaskAtLine` de ui-editor sobre la línea fuente.

import { WidgetType, type EditorView } from '@codemirror/view';
import { toggleTaskAtLine } from '../../commands.ts';
import { t } from '../../../i18n/index.ts';

export class CheckboxWidget extends WidgetType {
  line: number;
  checked: boolean;

  constructor(line: number, checked: boolean) {
    super();
    this.line = line;
    this.checked = checked;
  }

  eq(other: CheckboxWidget): boolean {
    return other.line === this.line && other.checked === this.checked;
  }

  toDOM(view: EditorView): HTMLElement {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'cm-task-checkbox';
    input.checked = this.checked;
    input.setAttribute('aria-label', t('Casilla de tarea'));
    input.addEventListener('change', () => {
      const transaction = toggleTaskAtLine(view.state, this.line);
      if (transaction !== null) view.dispatch(transaction);
    });
    return input;
  }

  ignoreEvent(): boolean {
    return true;
  }
}
