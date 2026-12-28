// Paleta derivada del color de un calendario.
// Trabaja en OKLCH para que todos los calendarios pesen lo mismo a la vista y
// escribe hexadecimales concretos, sin depender del recorte de canales de Chromium.

import { toRgba } from '@suite/ui';

export interface CalendarPalette {
  cal: string;
  mark: string;
  bg: string;
  bgHover: string;
  bgPast: string;
  ink: string;
  check: string;
}

/** Los 12 colores del selector de color §1.4, en orden de lectura. */
export const CALENDAR_SWATCHES: readonly string[] = [
  '#005DE0',
  '#00A5E0',
  '#14D962',
  '#EAAE0D',
  '#EB0000',
  '#EC4098',
  '#EDAEB6',
  '#7C777E',
  '#8E5BD8',
  '#F57C00',
  '#2BA197',
  '#8C6E5D',
];

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const HEX_RE = /^#[0-9a-f]{6}$/i;
const DARK_BG_LUMINANCE = 0.18;
const CONTRAST_MIN = 4.5;
const GAMUT_EPSILON = 1e-6;
const CHROMA_STEP = 0.002;

const BLACK: Rgb = { r: 0, g: 0, b: 0 };
const WHITE: Rgb = { r: 1, g: 1, b: 1 };

function invalidColor(calHex: string): Error {
  return new Error(`Color de calendario no válido: «${calHex}». Usa #rrggbb.`);
}

function parseHex(calHex: string): Rgb {
  if (!HEX_RE.test(calHex)) throw invalidColor(calHex);
  return {
    r: parseInt(calHex.slice(1, 3), 16) / 255,
    g: parseInt(calHex.slice(3, 5), 16) / 255,
    b: parseInt(calHex.slice(5, 7), 16) / 255,
  };
}

/** Color de un token (`#rrggbb`/`#rrggbbaa`) a canales 0–1; lanza si no es válido. */
function tokenRgb(tokens: Record<string, string>, token: string): Rgb {
  const value = tokens[token];
  const rgba = value === undefined ? null : toRgba(value);
  if (rgba === null) throw new Error(`No se ha podido convertir a color el token --${token}: «${value ?? ''}».`);
  return { r: rgba.r / 255, g: rgba.g / 255, b: rgba.b / 255 };
}

/** Luminancia relativa WCAG 2.x (misma fórmula que `contrast.ts`). */
function luminance({ r, g, b }: Rgb): number {
  const channel = (value: number): number => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
}

type Oklab = [number, number, number];

function rgbToOklab({ r, g, b }: Rgb): Oklab {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinear([L, a, b]: Oklab): Oklab {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function oklabToRgb(lab: Oklab): Rgb {
  const [r, g, b] = oklabToLinear(lab);
  return { r: linearToSrgb(r), g: linearToSrgb(g), b: linearToSrgb(b) };
}

interface Lch {
  L: number;
  C: number;
  H: number;
}

function rgbToLch(rgb: Rgb): Lch {
  const [L, a, b] = rgbToOklab(rgb);
  return { L, C: Math.hypot(a, b), H: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

function lchToOklab({ L, C, H }: Lch): Oklab {
  const radians = (H * Math.PI) / 180;
  return [L, C * Math.cos(radians), C * Math.sin(radians)];
}

function inGamut(lab: Oklab): boolean {
  return oklabToLinear(lab).every((channel) => channel >= -GAMUT_EPSILON && channel <= 1 + GAMUT_EPSILON);
}

/**
 * Devuelve el color en sRGB. Si `lch` no cabe, baja el croma en pasos de 0,002
 * manteniendo L y H; nunca recorta canales.
 *
 * Nota: §1.4 paso 7 pide bisección con tolerancia 0,001, pero eso mueve los
 * hexadecimales de las tablas del propio §1.4 (criterio de aceptación 1) más
 * de ±1 por canal; hasta que se regeneren esas tablas se conserva el paso.
 */
function gamut(lch: Lch): Rgb {
  if (inGamut(lchToOklab(lch))) return oklabToRgb(lchToOklab(lch));
  let chroma = lch.C;
  for (;;) {
    chroma -= CHROMA_STEP;
    if (chroma <= 0) return oklabToRgb(lchToOklab({ L: lch.L, C: 0, H: lch.H }));
    const candidate = { L: lch.L, C: chroma, H: lch.H };
    if (inGamut(lchToOklab(candidate))) return oklabToRgb(lchToOklab(candidate));
  }
}

function mixOklab(a: Oklab, fractionOfA: number, b: Oklab): Oklab {
  return [
    a[0] * fractionOfA + b[0] * (1 - fractionOfA),
    a[1] * fractionOfA + b[1] * (1 - fractionOfA),
    a[2] * fractionOfA + b[2] * (1 - fractionOfA),
  ];
}

function toHex({ r, g, b }: Rgb): string {
  const pair = (value: number): string =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${pair(r)}${pair(g)}${pair(b)}`;
}

/** Cuantiza un color a los 8 bits que `toHex` escribe, para medir el contraste real. */
function snap({ r, g, b }: Rgb): Rgb {
  const quantize = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 255) / 255;
  return { r: quantize(r), g: quantize(g), b: quantize(b) };
}

/** `true` si el fondo real de la skin es oscuro (luminancia de --bg-primary < 0,18). */
export function isDarkBackground(tokens: Record<string, string>): boolean {
  return luminance(tokenRgb(tokens, 'bg-primary')) < DARK_BG_LUMINANCE;
}

/** Paleta de un calendario a partir de su hex y los tokens resueltos de la skin activa. */
export function calendarPalette(calHex: string, tokens: Record<string, string>): CalendarPalette {
  const cal = parseHex(calHex);
  const bgPrimary = tokenRgb(tokens, 'bg-primary');
  const dark = isDarkBackground(tokens);

  const { L, C, H } = rgbToLch(cal);
  const mark = gamut({ L: dark ? Math.max(L, 0.66) : Math.min(L, 0.64), C, H });
  const vivid = gamut({ L: 0.62, C, H });
  const vividLab = rgbToOklab(vivid);
  const bgLab = rgbToOklab(bgPrimary);
  const p = dark ? 0.22 : 0.16;
  const mix = (fraction: number): Rgb => oklabToRgb(mixOklab(vividLab, fraction, bgLab));
  const bg = mix(p);
  const bgHover = mix(p + 0.08);
  const bgPast = mix(p / 2);

  // Tinta: se busca en un sentido y, si L sale de [0,1] sin alcanzar 4,5, en el
  // contrario; si tampoco, se usa #000 o #fff, el que más contraste dé (peor fondo).
  const backgrounds: Rgb[] = [snap(bgHover), snap(bg), snap(bgPrimary)];
  const chromaInk = Math.min(C, dark ? 0.11 : 0.16);
  const startInk = dark ? 0.84 : 0.46;
  const inkAt = (lightness: number): Rgb => snap(gamut({ L: lightness, C: chromaInk, H }));
  const meetsContrast = (candidate: Rgb): boolean =>
    backgrounds.every((background) => contrastRatio(candidate, background) >= CONTRAST_MIN);
  const searchInk = (direction: number): Rgb | null => {
    for (let index = 0; ; index++) {
      const lightness = startInk + index * direction;
      if (lightness < 0 || lightness > 1) return null;
      const candidate = inkAt(lightness);
      if (meetsContrast(candidate)) return candidate;
    }
  };
  const minContrast = (candidate: Rgb): number =>
    Math.min(...backgrounds.map((background) => contrastRatio(candidate, background)));

  const stepInk = dark ? 0.02 : -0.02;
  let ink = searchInk(stepInk) ?? searchInk(-stepInk);
  if (ink === null) ink = minContrast(WHITE) >= minContrast(BLACK) ? WHITE : BLACK;

  const check = contrastRatio(WHITE, mark) >= contrastRatio(BLACK, mark) ? '#ffffff' : '#000000';

  return {
    cal: calHex,
    mark: toHex(mark),
    bg: toHex(bg),
    bgHover: toHex(bgHover),
    bgPast: toHex(bgPast),
    ink: toHex(ink),
    check,
  };
}
