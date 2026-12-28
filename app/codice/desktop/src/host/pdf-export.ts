// Exportar a PDF en el proceso principal. La interfaz nunca
// manda una ruta: se elige aquí con el diálogo y solo se escribe en la elegida.

import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { asString } from '../ipc-validate.ts';
import type { CodicePdfPorts, CodiceShell } from '../module-ports.ts';
import type { AppContext } from '../suite-contract.ts';
import { t } from '../i18n/index.ts';

/** Caracteres que Windows no admite en un nombre de fichero. */
const FORBIDDEN_RE = /[<>:"/\\|?*\u0000-\u001f]/g;
/** Nombres de dispositivo reservados por Windows, con o sin extensión. */
const RESERVED_RE = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

const PRINT_OPTIONS = { pageSize: 'A4', printBackground: true, preferCSSPageSize: true } as const;

/** Nombre de fichero `.pdf` válido en Windows a partir del nombre de la nota. */
export function pdfFileName(noteName: string): string {
  let name = noteName.replace(FORBIDDEN_RE, '-').replace(/[. ]+$/, '').trim();
  if (name === '') name = t('Nota');
  if (RESERVED_RE.test(name)) name = `_${name}`;
  return `${name}.pdf`;
}

/** Explica los fallos de escritura habituales; el resto conserva su mensaje. */
function writeError(error: unknown, path: string): Error {
  const code = (error as NodeJS.ErrnoException).code;
  const file = basename(path);
  if (code === 'EBUSY') {
    return new Error(t('«{file}» está abierto en otro programa. Ciérralo y vuelve a intentarlo.', { file }));
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return new Error(
      t('Sin permiso para escribir «{file}», o está abierto en otro programa. Ciérralo o elige otra carpeta.', { file }),
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

/** Escritura atómica: temporal propio en la misma carpeta y renombrado. */
async function writeAtomic(path: string, data: Uint8Array): Promise<void> {
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, data, { flag: 'wx' });
    await rename(tmp, path);
  } catch (error) {
    // Si ni el temporal se puede borrar, se anota y prevalece la causa original.
    await rm(tmp, { force: true }).catch((cleanupError) => {
      console.error(`No se pudo borrar el temporal «${tmp}»:`, cleanupError);
    });
    throw writeError(error, path);
  }
}

type Handle = (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => void;

/** Registra los canales de exportación. `handle` ya valida el remitente. */
export function registerPdfIpc(handle: Handle, ctx: AppContext, shell: CodiceShell, pdf: () => CodicePdfPorts): void {
  /** Ruta elegida pendiente de escribir; se consume al escribir. */
  let chosen: string | null = null;
  let saved: string | null = null;

  handle('note:export-pdf-path', async (_event, rawName) => {
    const name = asString(rawName, 'note:export-pdf-path', 'name');
    chosen = null;
    const result = await pdf().showSaveDialog(ctx.window() ?? undefined, {
      defaultPath: pdfFileName(name),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || result.filePath === '') return false;
    chosen = result.filePath;
    return true;
  });

  handle('note:export-pdf', async () => {
    const path = chosen;
    chosen = null;
    if (path === null) throw new Error(t('No se ha elegido dónde guardar el PDF.'));
    const webContents = ctx.webContents();
    await writeAtomic(path, await pdf().printToPDF(webContents, PRINT_OPTIONS));
    saved = path;
    return path;
  });

  handle('note:reveal-pdf', () => {
    if (saved === null) throw new Error(t('No hay ningún PDF exportado que mostrar.'));
    shell.showItemInFolder(saved);
  });
}
