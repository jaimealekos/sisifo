// Nombre de la copia de conflicto: misma carpeta, mismo nombre y fecha local, sin colisiones.

import { checkPath, splitPath } from '../paths/paths.ts';

const MAX_DEVICE_LENGTH = 32;

/** Quita del nombre del dispositivo los caracteres no válidos en rutas y lo recorta a 32. */
function cleanDevice(device: string): string {
  let clean = '';
  for (const char of device) {
    if (char === '/') continue;
    if (checkPath(`x${char}y`) === null) clean += char;
  }
  return [...clean].slice(0, MAX_DEVICE_LENGTH).join('');
}

/** Fecha local de `date` como AAAA-MM-DD HHmm. */
function formatDate(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}${pad(date.getMinutes())}`;
}

/**
 * Ruta para la copia de conflicto: misma carpeta, «<nombre> (conflicto <dispositivo> <AAAA-MM-DD HHmm>).<ext>».
 * Fecha en hora local de `date`. Dispositivo: se quitan los caracteres no válidos en rutas (core-paths) y se recorta a 32.
 * Si `exists(ruta)` es true, prueba « 2», « 3»... antes del cierre del paréntesis.
 */
export function conflictCopyPath(
  path: string,
  device: string,
  date: Date,
  exists: (p: string) => boolean,
): string {
  const { dir, name } = splitPath(path);
  const dot = name.lastIndexOf('.');
  const hasExtension = dot > 0;
  const base = hasExtension ? name.slice(0, dot) : name;
  const extension = hasExtension ? name.slice(dot) : '';
  const prefix = dir === '' ? '' : `${dir}/`;
  const label = `(conflicto ${cleanDevice(device)} ${formatDate(date)}`;

  let candidate = `${prefix}${base} ${label})${extension}`;
  if (!exists(candidate)) return candidate;

  let counter = 2;
  do {
    candidate = `${prefix}${base} ${label} ${counter})${extension}`;
    counter += 1;
  } while (exists(candidate));
  return candidate;
}
