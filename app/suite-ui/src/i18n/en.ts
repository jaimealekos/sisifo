// Inglés de @suite/ui, ordenado por fichero de origen.
import type { Messages } from './index.ts';

export const EN: Messages = {
  // components/Modal.tsx
  'Cerrar': 'Close',

  // components/Notice.tsx
  'Cerrar aviso': 'Close notification',

  // theme/sanitize.ts
  'Línea {line}: {name} no está permitido en un tema; el bloque se ignora.':
    'Line {line}: {name} is not allowed in a theme; the block is ignored.',
  'No se ha podido analizar el tema cerca de la línea {line}. Se usan los colores de Codice.':
    'Could not parse the theme near line {line}. Codice colours are used.',
  'Hay una llave «{» sin cerrar que empieza en la línea {line}. Se usan los colores de Codice.':
    'There is an unclosed “{” starting on line {line}. Codice colours are used.',
  'Línea {line}: el selector «{selector}» no está permitido. Solo valen .theme-dark y .theme-light; la regla se ignora.':
    'Line {line}: selector “{selector}” is not allowed. Only .theme-dark and .theme-light are valid; the rule is ignored.',
  'No se ha podido analizar una declaración en la línea {line}. Se usan los colores de Codice.':
    'Could not parse a declaration on line {line}. Codice colours are used.',
  'Línea {line}: «{prop}» no se puede cambiar desde un tema. Usa una de las variables de la lista de Ajustes → Apariencia.':
    'Line {line}: “{prop}” cannot be changed from a theme. Use one of the variables in the Settings → Appearance list.',
  'Línea {line}: !important no hace falta en un tema; se aplica sin él.':
    'Line {line}: !important is not needed in a theme; it is applied without it.',
  'Línea {line}: «{value}» no es un color válido para {prop}. Usa #rrggbb, rgb(), hsl(), oklch() o un nombre de color.':
    'Line {line}: “{value}” is not a valid colour for {prop}. Use #rrggbb, rgb(), hsl(), oklch() or a colour name.',
  'Línea {line}: --{token} no es un color de tema; se ignora. Un tema solo cambia colores.':
    'Line {line}: --{token} is not a theme colour; it is ignored. A theme only changes colours.',
  'Línea {line}: --{token} no existe. ¿Querías decir --{suggestion}?':
    'Line {line}: --{token} does not exist. Did you mean --{suggestion}?',
  'Línea {line}: --{token} no existe; se ignora.': 'Line {line}: --{token} does not exist; it is ignored.',
  'El comentario que empieza en la línea {line} no se cierra con «*/». Se usan los colores de Codice.':
    'The comment starting on line {line} is not closed with “*/”. Codice colours are used.',
  'El fichero ocupa {size} y el máximo para un tema es 256 KB. Un tema solo lleva colores: comprueba que es el fichero correcto.':
    'The file is {size} and the maximum for a theme is 256 KB. A theme only contains colours: check that it is the right file.',
};
