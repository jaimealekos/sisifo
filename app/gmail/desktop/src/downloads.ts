// Descargas de la invitada: nombre libre en disco y registro de las terminadas para poder
// mostrarlas en el Explorador. Sin Electron ni red: se prueba con Node a secas.

import { extname, join } from 'node:path';

/** Máximo de descargas terminadas que se recuerdan. */
export const MAX_REMEMBERED_DOWNLOADS = 50;

/** Caracteres que Windows no admite en un nombre de fichero. */
const INVALID_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;

function cleanFileName(fileName: string): string {
  const cleaned = fileName.replace(INVALID_CHARS, '').trim();
  return cleaned === '' ? 'descarga' : cleaned;
}

/** Ruta libre dentro de `dir` para `fileName`, con sufijo « (n)» si ya existe. */
export function uniqueDownloadPath(dir: string, fileName: string, exists: (path: string) => boolean): string {
  const base = cleanFileName(fileName);
  const extension = extname(base);
  const stem = extension === '' ? base : base.slice(0, base.length - extension.length);
  let candidate = join(dir, base);
  for (let index = 1; exists(candidate); index += 1) {
    candidate = join(dir, `${stem} (${index})${extension}`);
  }
  return candidate;
}

/** Registro acotado de descargas terminadas: id opaco → ruta en disco. */
export class DownloadRegistry {
  private readonly paths = new Map<string, string>();

  /** Guarda una descarga completada; descarta las más viejas al pasar del tope. */
  add(id: string, path: string): void {
    this.paths.set(id, path);
    while (this.paths.size > MAX_REMEMBERED_DOWNLOADS) {
      const oldest = this.paths.keys().next().value;
      if (oldest === undefined) break;
      this.paths.delete(oldest);
    }
  }

  /** Ruta de una descarga recordada, o null si ya no está. */
  get(id: string): string | null {
    return this.paths.get(id) ?? null;
  }
}
