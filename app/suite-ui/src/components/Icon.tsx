// Icono Lucide por nombre.
// `icons` de lucide-react es el único sitio donde se carga el catálogo; el resto de
// componentes solo pasan nombres, así que el catálogo no se duplica por componente.
import type { CSSProperties } from 'react';
import { icons, type LucideIcon } from 'lucide-react';
import tags from 'lucide-static/tags.json' with { type: 'json' };

export type IconName = string;

/**
 * Nombres retirados en Lucide 1.52.0 que la especificación de Memento todavía usa;
 * se resuelven al nombre vigente equivalente.
 */
const ICON_ALIASES: Readonly<Record<string, string>> = {
  'alert-triangle': 'triangle-alert',
  'align-left': 'text-align-start',
  'trash-2': 'trash',
};

/** Nombres vigentes de Lucide 1.52.0 (`lucide-static/tags.json`) más los alias de arriba. */
export const ICON_NAMES: readonly string[] = [...Object.keys(tags), ...Object.keys(ICON_ALIASES)];

/** Etiquetas de búsqueda de cada icono (`lucide-static/tags.json`). */
export const ICON_TAGS: Readonly<Record<string, readonly string[]>> = {
  ...tags,
  ...Object.fromEntries(Object.entries(ICON_ALIASES).map(([alias, target]) => [alias, tags[target as keyof typeof tags] ?? []])),
};

/** Traduce un nombre (alias incluidos) al nombre vigente de Lucide. */
function resolvedName(name: string): string {
  return ICON_ALIASES[name] ?? name;
}

const ICONS = icons as Record<string, LucideIcon | undefined>;
const FALLBACK_NAME = 'file-question-mark';
const warned = new Set<string>();

/** Convierte un nombre kebab-case en la clave PascalCase del mapa `icons`. */
function componentKey(name: string): string {
  return name
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

export function Icon(p: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  label?: string;
  style?: CSSProperties;
}) {
  const requested = ICONS[componentKey(resolvedName(p.name))];
  if (requested === undefined && !warned.has(p.name)) {
    warned.add(p.name);
    console.warn(`[@suite/ui] No existe el icono «${p.name}»; se usa «${FALLBACK_NAME}».`);
  }
  const Glyph = requested ?? ICONS[componentKey(FALLBACK_NAME)]!;
  return (
    <Glyph
      size={p.size ?? 16}
      strokeWidth={p.strokeWidth ?? 2}
      className={p.className}
      style={p.style}
      aria-hidden={p.label === undefined ? true : undefined}
      role={p.label === undefined ? undefined : 'img'}
      aria-label={p.label}
    />
  );
}
