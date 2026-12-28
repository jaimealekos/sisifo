// Comprobación de contraste WCAG 2.x sobre los tokens resueltos.
// e el diseño.

import { toRgba, type Rgba } from './color.ts';
import { CONTRAST_PAIRS, resolveTokens, type ThemeMode } from './whitelist.ts';

export interface ContrastIssue {
  foreground: string;
  background: string;
  ratio: number;
  minimum: number;
}

/** Parejas de CONTRAST_PAIRS que no llegan al mínimo con los tokens resueltos del modo. */
export function checkContrast(mode: ThemeMode, overrides: Record<string, string>): ContrastIssue[] {
  const tokens = resolveTokens(mode, overrides);
  const page = colorOf(tokens, 'bg-primary');
  const issues: ContrastIssue[] = [];
  for (const pair of CONTRAST_PAIRS) {
    const background = compose(colorOf(tokens, pair.background), page);
    const foreground = compose(colorOf(tokens, pair.foreground), background);
    const ratio = round2(contrastRatio(foreground, background));
    if (ratio < pair.minimum) {
      issues.push({ foreground: pair.foreground, background: pair.background, ratio, minimum: pair.minimum });
    }
  }
  return issues;
}

function colorOf(tokens: Record<string, string>, token: string): Rgba {
  const value = tokens[token];
  const color = value === undefined ? null : toRgba(value);
  if (color === null) {
    throw new Error(`No se ha podido convertir a color el token --${token}: «${value ?? ''}».`);
  }
  return color;
}

/** Compone `foreground` (con alfa) sobre `background` (ya opaco). */
function compose(foreground: Rgba, background: Rgba): Rgba {
  if (foreground.a >= 1) return foreground;
  const alpha = foreground.a;
  return {
    r: foreground.r * alpha + background.r * (1 - alpha),
    g: foreground.g * alpha + background.g * (1 - alpha),
    b: foreground.b * alpha + background.b * (1 - alpha),
    a: 1,
  };
}

function luminance(color: Rgba): number {
  const channel = (value: number): number => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

function contrastRatio(a: Rgba, b: Rgba): number {
  const la = luminance(a);
  const lb = luminance(b);
  const lighter = la >= lb ? la : lb;
  const darker = la >= lb ? lb : la;
  return (lighter + 0.05) / (darker + 0.05);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
