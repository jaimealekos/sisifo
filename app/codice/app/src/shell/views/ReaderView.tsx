// Lector de markdown: pinta el HTML ya saneado y conecta casillas, enlaces y etiquetas
//.
import type { MouseEvent as ReactMouseEvent } from 'react';
import { useShell } from '../AppState.ts';

export function ReaderView() {
  const shell = useShell();

  const onClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    const checkbox = target.closest('input.task-list-item-checkbox');
    if (checkbox instanceof HTMLInputElement) {
      const line = checkbox.dataset.line;
      if (line !== undefined) {
        event.preventDefault();
        shell.toggleTask(Number(line));
      }
      return;
    }

    const link = target.closest('a.internal-link');
    if (link instanceof HTMLAnchorElement) {
      event.preventDefault();
      const href = link.getAttribute('data-href') ?? '';
      shell.onInternalLink(href, event.ctrlKey || event.metaKey);
      return;
    }

    const tag = target.closest('.tag, a[href^="#"]');
    if (tag instanceof HTMLElement) {
      event.preventDefault();
      shell.onTag((tag.textContent ?? '').trim());
    }
  };

  return (
    <div
      className="reader markdown-reader"
      onClick={onClick}
      // El HTML viene de renderMarkdown, ya saneado con DOMPurify.
      dangerouslySetInnerHTML={{ __html: shell.readerHtml }}
    />
  );
}
