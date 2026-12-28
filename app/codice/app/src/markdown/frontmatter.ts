// Frontmatter YAML de una nota: lectura y reescritura.
// Interfaz fija en el contrato.

import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { t } from '../i18n/index.ts';

export interface Frontmatter {
  /** Propiedades en el orden del YAML; null si no hay frontmatter o no es un mapa. */
  data: Record<string, unknown> | null;
  /** Texto sin el bloque de frontmatter. */
  body: string;
  /** Líneas que ocupa el bloque (0 si no hay), incluidos los `---`. */
  lines: number;
  /** Mensaje en castellano si el YAML no es válido (el bloque se muestra entonces como código). */
  error: string | null;
}

/** `---` inicial, cuerpo y `---` final, con salto después del cierre. */
const FRONTMATTER_RE = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Cuenta las líneas de un bloque sin contar el salto final. */
function countLines(block: string): number {
  return block.replace(/\r?\n$/, '').split(/\r?\n/).length;
}

export function parseFrontmatter(source: string): Frontmatter {
  const match = FRONTMATTER_RE.exec(source);
  if (match === null) return { data: null, body: source, lines: 0, error: null };

  const block = match[0];
  const lines = countLines(block);
  const body = source.slice(block.length);
  const yamlText = match[1] ?? '';
  let parsed: unknown;
  try {
    parsed = parseYaml(yamlText);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      data: null,
      body,
      lines,
      error: t('El frontmatter no es YAML válido: {detail}', { detail }),
    };
  }
  return { data: isMap(parsed) ? parsed : null, body, lines, error: null };
}

/**
 * Devuelve `source` con el bloque de frontmatter sustituido por `data` (YAML de `yaml`,
 * claves en el orden del objeto) y el cuerpo intacto; `data` vacío quita el bloque.
 */
export function updateFrontmatter(source: string, data: Record<string, unknown>): string {
  const { body } = parseFrontmatter(source);
  if (Object.keys(data).length === 0) return body;

  const yamlText = stringifyYaml(data, { lineWidth: 0 });
  return `---\n${yamlText}---\n${body}`;
}
