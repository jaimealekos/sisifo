// Dónde viven los datos de Sísifo y sus apps:
// - Portátil (carpeta suelta, por defecto): en `<carpeta de Sísifo>\datos`, junto a Sisifo.exe.
//   Si se conserva la carpeta, tras formatear Windows todo sigue igual. La primera vez se
//   copian los datos que hubiera en %APPDATA%.
// - Instalado (con el instalador): en `%LOCALAPPDATA%\Sisifo\datos`. El instalador borra su
//   carpeta entera en cada actualización, así que ahí no puede haber datos.
// Sin Electron: el sistema de ficheros es el de Node y las rutas se pasan.

import { cpSync, existsSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/** Nombre de la carpeta de datos junto al ejecutable. */
export const DATA_DIR_NAME = 'datos';

/** Fichero que deja el instalador junto a Sisifo.exe (suite/resources/installer.nsh). */
export const INSTALLED_MARKER = 'instalado.txt';

/** Carpetas regenerables o atadas al proceso que no merece la pena migrar. */
const SKIPPED = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GPUPersistentCache',
  'GrShaderCache',
  'ShaderCache',
  'blob_storage',
  'Crashpad',
  'lockfile',
  'app.lock',
  'SingletonLock',
]);

/** `<carpeta del ejecutable>\datos`. */
export function portableDataRoot(execPath: string): string {
  return join(dirname(execPath), DATA_DIR_NAME);
}

export interface DataLocation {
  root: string;
  /** true si Sísifo se puso con el instalador y no es una carpeta portátil. */
  installed: boolean;
}

/** Carpeta de datos según haya o no marca del instalador. Lanza si falta %LOCALAPPDATA%. */
export function resolveDataLocation(execPath: string, localAppData: string | undefined): DataLocation {
  if (!existsSync(join(dirname(execPath), INSTALLED_MARKER))) {
    return { root: portableDataRoot(execPath), installed: false };
  }
  if (localAppData === undefined || localAppData === '') {
    throw new Error('Windows no define %LOCALAPPDATA%: no se sabe dónde guardar los datos de Sísifo.');
  }
  return { root: join(localAppData, 'Sisifo', DATA_DIR_NAME), installed: true };
}

export interface MigrationResult {
  /** Carpetas copiadas desde %APPDATA% (vacío si no hacía falta o no había nada). */
  copied: string[];
}

/**
 * Si `dataRoot` aún no existe, copia desde `legacyAppData` las carpetas `names` que haya
 * (sin cachés ni bloqueos). Copia primero a `<dataRoot>.migrando` y renombra al final: una
 * copia a medias no deja una carpeta de datos incompleta. Lanza si la copia falla.
 */
export function migrateLegacyData(legacyAppData: string, dataRoot: string, names: readonly string[]): MigrationResult {
  if (existsSync(dataRoot)) return { copied: [] };
  const present = names.filter((name) => existsSync(join(legacyAppData, name)));
  if (present.length === 0) return { copied: [] };
  const staging = `${dataRoot}.migrando`;
  rmSync(staging, { recursive: true, force: true });
  for (const name of present) {
    cpSync(join(legacyAppData, name), join(staging, name), {
      recursive: true,
      filter: (source) => !SKIPPED.has(basename(source)),
    });
  }
  renameSync(staging, dataRoot);
  return { copied: present };
}
