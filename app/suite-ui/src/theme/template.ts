// Plantilla del fichero de «Crear tema».
//

import { toRgba } from './color.ts';
import { DERIVED_TOKENS, PRIMITIVE_GROUPS, resolveTokens, type ThemeMode } from './whitelist.ts';

/** Fichero de «Crear tema» con el formato exacto del diseño. */
export function themeTemplate(name: string, mode: ThemeMode, tokens: Record<string, string>): string {
  const resolved = resolveTokens(mode, tokens);
  const selector = mode === 'dark' ? '.theme-dark' : '.theme-light';
  const lines: string[] = [
    `/* Tema «${name}» para Codice.`, // sin traducir
    '   Solo se aplican variables de color de la lista de Ajustes → Apariencia.', // sin traducir
    '   Formas admitidas: #rgb, #rrggbb, #rrggbbaa, rgb(), hsl(), oklch() o un nombre de color.', // sin traducir
    '   Las líneas comentadas son colores derivados: se calculan solos a partir de los demás.', // sin traducir
    '   Para fijar uno, quita el comentario y pon un color.', // sin traducir
    '   Para el modo claro, copia el bloque y cambia .theme-dark por .theme-light. */', // sin traducir
    '',
    `${selector} {`,
  ];
  for (const group of PRIMITIVE_GROUPS) {
    lines.push(`  /* ${group.title} */`);
    for (const token of group.tokens) {
      lines.push(`  --${token}: ${cssValue(resolved[token] ?? '#000000')};`);
    }
    lines.push('');
  }
  lines.push('  /* Derivados */');
  for (const token of DERIVED_TOKENS) {
    const value = cssValue(resolved[token] ?? '#000000');
    if (Object.hasOwn(tokens, token)) lines.push(`  --${token}: ${value};`);
    else lines.push(`  /* --${token}: ${value}; */`);
  }
  lines.push('}');
  lines.push('');
  return lines.join('\n');
}

function cssValue(hex: string): string {
  const color = toRgba(hex);
  if (color === null || color.a >= 1) return hex;
  const alpha = String(Number(color.a.toFixed(2)));
  return `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${alpha})`;
}
