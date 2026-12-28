// Imagen o incrustación `![[…]]` / `![alt](…)` de la vista previa en vivo.

import { WidgetType } from '@codemirror/view';

export class ImageWidget extends WidgetType {
  src: string;
  alt: string;
  width: number | null;

  constructor(src: string, alt: string, width: number | null) {
    super();
    this.src = src;
    this.alt = alt;
    this.width = width;
  }

  eq(other: ImageWidget): boolean {
    return other.src === this.src && other.alt === this.alt && other.width === this.width;
  }

  toDOM(): HTMLElement {
    const img = document.createElement('img');
    img.className = 'cm-embed-image';
    img.src = this.src;
    img.alt = this.alt;
    if (this.width !== null) img.width = this.width;
    return img;
  }
}
