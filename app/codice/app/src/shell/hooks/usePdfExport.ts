// Orden «Exportar a PDF»: cuándo se ofrece y qué avisos da.

import { useCallback, useRef } from 'react';
import { useNotices } from '../../components/index.ts';
import { exportNoteToPdf } from '../../markdown/export-pdf.ts';
import type { RenderContext } from '../../markdown/index.ts';
import type { Platform } from '../../platform.ts';
import { t } from '../../i18n/index.ts';

export interface PdfExportDeps {
  platform: Platform;
  /** Ruta de la nota de Markdown cargada en la pestaña activa; null si no hay. */
  notePath: string | null;
  /** Texto actual del editor. */
  text(): string;
  context(notePath: string): RenderContext;
  readEmbed(path: string): Promise<string | null>;
}

export function usePdfExport(deps: PdfExportDeps): { canExportPdf: boolean; exportPdf(): Promise<void> } {
  const notices = useNotices();
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const running = useRef(false);

  const exportPdf = useCallback(async () => {
    const { platform, notePath, text, context, readEmbed } = depsRef.current;
    if (platform.exportPdf === undefined || notePath === null || running.current) return;
    running.current = true;
    const fail = (error: unknown): void => {
      const detail = error instanceof Error ? error.message : String(error);
      notices.notify({ kind: 'error', message: t('No se ha podido exportar a PDF: {detail}', { detail }) });
    };
    try {
      const name = notePath.slice(notePath.lastIndexOf('/') + 1).replace(/\.md$/i, '');
      const saved = await exportNoteToPdf(platform, { name, text: text(), context: context(notePath), readEmbed });
      if (saved === null) return;
      const reveal = platform.revealExportedPdf;
      notices.notify({
        kind: 'success',
        message: t('PDF guardado'),
        action:
          reveal === undefined
            ? undefined
            : { label: t('Mostrar en la carpeta'), onClick: () => void reveal().catch(fail) },
      });
    } catch (error) {
      console.error('No se ha podido exportar a PDF:', error);
      fail(error);
    } finally {
      running.current = false;
    }
  }, [notices]);

  return { canExportPdf: deps.platform.exportPdf !== undefined && deps.notePath !== null, exportPdf };
}
