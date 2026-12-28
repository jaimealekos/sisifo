// Regla horizontal `---` de la vista previa en vivo.

import { WidgetType } from '@codemirror/view';

export class HrWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const hr = document.createElement('hr');
    hr.className = 'cm-hr';
    return hr;
  }
}
