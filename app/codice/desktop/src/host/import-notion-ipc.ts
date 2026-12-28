// Canales de «Importar notas…». La interfaz solo dice en qué vault:
// el ZIP se elige aquí con el diálogo y la carpeta sale de la sesión abierta.

import { asString } from '../ipc-validate.ts';
import type { CodiceDialog } from '../module-ports.ts';
import type { AppContext } from '../suite-contract.ts';
import { importNotion } from './import-notion.ts';
import { t } from '../i18n/index.ts';

/** Lo que la importación usa de un vault abierto. */
export interface ImportTarget {
  readonly folder: string | null;
  notifyLocalChange(): void;
}

type Handle = (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => void;

/** Registra los canales; `handle` ya valida el remitente. Devuelve la función que corta la importación en curso. */
export function registerNotionIpc(
  handle: Handle,
  ctx: AppContext,
  dialog: CodiceDialog,
  sessionFor: (localId: string) => ImportTarget,
): () => void {
  let running: AbortController | null = null;
  const cancel = (): void => running?.abort();

  // Devuelve null si se cancela, en el diálogo o a mitad.
  handle('vault:import-notion', async (_event, rawLocalId) => {
    const session = sessionFor(asString(rawLocalId, 'vault:import-notion', 'localId'));
    const { folder } = session;
    if (folder === null) throw new Error(t('Este vault no tiene carpeta donde importar.'));
    if (running !== null) throw new Error(t('Ya hay una importación en marcha.'));
    const controller = new AbortController();
    running = controller;
    try {
      const picked = await dialog.showOpenDialog(ctx.window() ?? undefined, {
        properties: ['openFile'],
        filters: [{ name: 'ZIP', extensions: ['zip'] }],
      });
      const zip = picked.filePaths[0];
      if (picked.canceled || zip === undefined) return null;
      const report = await importNotion(zip, folder, new Date(), controller.signal, (progress) => {
        ctx.webContents()?.send('vault:import-progress', { done: progress.done, total: progress.total });
      });
      session.notifyLocalChange();
      return { name: report.name, notes: report.notes, files: report.files, unreadable: report.unreadable };
    } catch (error) {
      if (controller.signal.aborted && error instanceof Error && error.name === 'AbortError') return null;
      throw error;
    } finally {
      running = null;
    }
  });

  handle('vault:import-cancel', cancel);
  return cancel;
}
