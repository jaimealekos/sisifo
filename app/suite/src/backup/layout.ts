// Formato de la copia de seguridad y nombres en disco.
// Solo módulos de Node: lo usa también el cambio de carpetas del arranque.

import { isAbsolute, relative, sep } from 'node:path';

export const FORMAT_VERSION = 1;
export const MANIFEST_NAME = 'sisifo-copia.json';
/** Raíz, dentro del ZIP, de la carpeta de datos. */
export const ZIP_DATA = 'datos';
/** Raíz, dentro del ZIP, de las carpetas de trabajo de fuera de los datos. */
export const ZIP_FOLDERS = 'carpetas';
/** Carpeta propia de Sísifo dentro de los datos (el userData de Electron). */
export const SUITE_DIR = 'Sisifo';
export const STAGING_SUFFIX = '.restaurando';
export const PREVIOUS_INFIX = '.anterior-';
export const PARTIAL_SUFFIX = '.parcial';
/** Marca de extracción completa; lleva el nombre de la carpeta donde se guarda lo actual. */
export const READY_MARKER = 'listo';
/** Carpetas de trabajo de la restauración en curso (`TargetsRecord`). */
export const TARGETS_FILE = 'listo.carpetas';
/**
 * Del navegador, en la carpeta de Sísifo: cifrado por Windows. No entra en la copia y al restaurar
 * se recupera de los datos anteriores.
 */
export const KEPT_BROWSER_ITEMS = ['Partitions', 'Local State'] as const;

export interface TargetsRecord {
  /** A medio extraer, con nombre provisional: se borran tras un corte. */
  provisional: string[];
  /** Ya colocadas en otra ruta: nunca se borran. */
  placed: string[];
  /** Ya colocadas en su ruta original, la que usan los ajustes de antes: nunca se borran. */
  original: string[];
}

export interface ManifestFolder {
  /** Ruta que tenía la carpeta en el equipo donde se hizo la copia. */
  path: string;
  /** Carpeta de datos de la app que la usa. */
  app: string;
  /** Sitio de su contenido dentro del ZIP. */
  entry: string;
}

export interface Manifest {
  format: number;
  suiteVersion: string;
  /** ms de época. */
  createdAt: number;
  includesSecrets: boolean;
  apps: string[];
  folders: ManifestFolder[];
}

/** Fecha local `AAAA-MM-DD`. */
export function dateStamp(time: number): string {
  const date = new Date(time);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** true si `child` es `parent` o está dentro. */
export function isInside(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}
