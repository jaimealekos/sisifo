// Validación de nombres de nota y carpeta. Los textos exactos salen de
// el diseño (carácter no válido, vacío y repetido).

import { checkPath, pathKey, splitPath } from '@codice/core';
import { t } from '../i18n/index.ts';

/** El nombre no vale para crear o renombrar. `message` es el texto que se enseña al usuario. */
export class InvalidNameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidNameError';
  }
}

const FORBIDDEN_CHARS = ['\\', '/', ':', '*', '?', '"', '<', '>', '|'];

/**
 * null si `name` vale como último segmento de una ruta; si no, el mensaje que se enseña.
 * `siblingsKeys` son los hermanos (nombre o ruta completa); se comparan con `pathKey`.
 */
export function validateName(name: string, siblingsKeys: Set<string>, kind: 'note' | 'folder'): string | null {
  if (name === '') return emptyMessage(kind);
  if (FORBIDDEN_CHARS.some((char) => name.includes(char))) {
    return t('El nombre no puede contener \\ / : * ? " < > |. Quítalo y vuelve a intentarlo.');
  }

  const failure = checkPath(name);
  if (failure !== null) return failureMessage(failure.rule, name);

  const key = pathKey(name);
  for (const sibling of siblingsKeys) {
    if (pathKey(splitPath(sibling).name) === key) return repeatedMessage(splitPath(sibling).name, kind);
  }
  return null;
}

function emptyMessage(kind: 'note' | 'folder'): string {
  return kind === 'note'
    ? t('Escribe un nombre para la nota.')
    : t('Escribe un nombre para la carpeta.');
}

function repeatedMessage(existing: string, kind: 'note' | 'folder'): string {
  return kind === 'note'
    ? t('Ya existe una nota «{existing}» aquí. Elige otro nombre.', { existing })
    : t('Ya existe una carpeta «{existing}» aquí. Elige otro nombre.', { existing });
}

function failureMessage(rule: string, name: string): string {
  switch (rule) {
    case 'trailing_dot_space':
      return t('El nombre no puede acabar con «.» ni con espacio. Quítalo y vuelve a intentarlo.');
    case 'dot_segment':
      return t('El nombre no puede ser «.» ni «..». Cambia el nombre.');
    case 'control_char':
      return t('El nombre contiene un carácter de control. Quítalo y vuelve a intentarlo.');
    case 'reserved_name':
      return t('El nombre «{name}» está reservado en Windows. Cambia el nombre.', { name });
    case 'segment_too_long':
      return t('El nombre supera los 255 bytes. Acórtalo y vuelve a intentarlo.');
    default:
      return t('El nombre «{name}» no es válido. Cambia el nombre.', { name });
  }
}
