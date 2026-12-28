// Análisis y conversión de colores CSS a sRGB de 8 bits, con matemática pura
// (sin canvas ni DOM).

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Los 148 nombres de color de CSS Color 4, como 0xRRGGBB. */
const NAMED_COLORS: Record<string, number> = {
  aliceblue: 0xf0f8ff,
  antiquewhite: 0xfaebd7,
  aqua: 0x00ffff,
  aquamarine: 0x7fffd4,
  azure: 0xf0ffff,
  beige: 0xf5f5dc,
  bisque: 0xffe4c4,
  black: 0x000000,
  blanchedalmond: 0xffebcd,
  blue: 0x0000ff,
  blueviolet: 0x8a2be2,
  brown: 0xa52a2a,
  burlywood: 0xdeb887,
  cadetblue: 0x5f9ea0,
  chartreuse: 0x7fff00,
  chocolate: 0xd2691e,
  coral: 0xff7f50,
  cornflowerblue: 0x6495ed,
  cornsilk: 0xfff8dc,
  crimson: 0xdc143c,
  cyan: 0x00ffff,
  darkblue: 0x00008b,
  darkcyan: 0x008b8b,
  darkgoldenrod: 0xb8860b,
  darkgray: 0xa9a9a9,
  darkgreen: 0x006400,
  darkgrey: 0xa9a9a9,
  darkkhaki: 0xbdb76b,
  darkmagenta: 0x8b008b,
  darkolivegreen: 0x556b2f,
  darkorange: 0xff8c00,
  darkorchid: 0x9932cc,
  darkred: 0x8b0000,
  darksalmon: 0xe9967a,
  darkseagreen: 0x8fbc8f,
  darkslateblue: 0x483d8b,
  darkslategray: 0x2f4f4f,
  darkslategrey: 0x2f4f4f,
  darkturquoise: 0x00ced1,
  darkviolet: 0x9400d3,
  deeppink: 0xff1493,
  deepskyblue: 0x00bfff,
  dimgray: 0x696969,
  dimgrey: 0x696969,
  dodgerblue: 0x1e90ff,
  firebrick: 0xb22222,
  floralwhite: 0xfffaf0,
  forestgreen: 0x228b22,
  fuchsia: 0xff00ff,
  gainsboro: 0xdcdcdc,
  ghostwhite: 0xf8f8ff,
  gold: 0xffd700,
  goldenrod: 0xdaa520,
  gray: 0x808080,
  green: 0x008000,
  greenyellow: 0xadff2f,
  grey: 0x808080,
  honeydew: 0xf0fff0,
  hotpink: 0xff69b4,
  indianred: 0xcd5c5c,
  indigo: 0x4b0082,
  ivory: 0xfffff0,
  khaki: 0xf0e68c,
  lavender: 0xe6e6fa,
  lavenderblush: 0xfff0f5,
  lawngreen: 0x7cfc00,
  lemonchiffon: 0xfffacd,
  lightblue: 0xadd8e6,
  lightcoral: 0xf08080,
  lightcyan: 0xe0ffff,
  lightgoldenrodyellow: 0xfafad2,
  lightgray: 0xd3d3d3,
  lightgreen: 0x90ee90,
  lightgrey: 0xd3d3d3,
  lightpink: 0xffb6c1,
  lightsalmon: 0xffa07a,
  lightseagreen: 0x20b2aa,
  lightskyblue: 0x87cefa,
  lightslategray: 0x778899,
  lightslategrey: 0x778899,
  lightsteelblue: 0xb0c4de,
  lightyellow: 0xffffe0,
  lime: 0x00ff00,
  limegreen: 0x32cd32,
  linen: 0xfaf0e6,
  magenta: 0xff00ff,
  maroon: 0x800000,
  mediumaquamarine: 0x66cdaa,
  mediumblue: 0x0000cd,
  mediumorchid: 0xba55d3,
  mediumpurple: 0x9370db,
  mediumseagreen: 0x3cb371,
  mediumslateblue: 0x7b68ee,
  mediumspringgreen: 0x00fa9a,
  mediumturquoise: 0x48d1cc,
  mediumvioletred: 0xc71585,
  midnightblue: 0x191970,
  mintcream: 0xf5fffa,
  mistyrose: 0xffe4e1,
  moccasin: 0xffe4b5,
  navajowhite: 0xffdead,
  navy: 0x000080,
  oldlace: 0xfdf5e6,
  olive: 0x808000,
  olivedrab: 0x6b8e23,
  orange: 0xffa500,
  orangered: 0xff4500,
  orchid: 0xda70d6,
  palegoldenrod: 0xeee8aa,
  palegreen: 0x98fb98,
  paleturquoise: 0xafeeee,
  palevioletred: 0xdb7093,
  papayawhip: 0xffefd5,
  peachpuff: 0xffdab9,
  peru: 0xcd853f,
  pink: 0xffc0cb,
  plum: 0xdda0dd,
  powderblue: 0xb0e0e6,
  purple: 0x800080,
  rebeccapurple: 0x663399,
  red: 0xff0000,
  rosybrown: 0xbc8f8f,
  royalblue: 0x4169e1,
  saddlebrown: 0x8b4513,
  salmon: 0xfa8072,
  sandybrown: 0xf4a460,
  seagreen: 0x2e8b57,
  seashell: 0xfff5ee,
  sienna: 0xa0522d,
  silver: 0xc0c0c0,
  skyblue: 0x87ceeb,
  slateblue: 0x6a5acd,
  slategray: 0x708090,
  slategrey: 0x708090,
  snow: 0xfffafa,
  springgreen: 0x00ff7f,
  steelblue: 0x4682b4,
  tan: 0xd2b48c,
  teal: 0x008080,
  thistle: 0xd8bfd8,
  tomato: 0xff6347,
  turquoise: 0x40e0d0,
  violet: 0xee82ee,
  wheat: 0xf5deb3,
  white: 0xffffff,
  whitesmoke: 0xf5f5f5,
  yellow: 0xffff00,
  yellowgreen: 0x9acd32,
};

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function byte(value: number): number {
  return clamp(Math.round(value), 0, 255);
}

function hexPair(value: number): string {
  return byte(value).toString(16).padStart(2, '0');
}

/** Color CSS admitido (hex, rgb, hsl, oklch, nombre o transparent) a sRGB de 8 bits; null si no lo es. */
export function toRgba(value: string): Rgba | null {
  const text = value.trim();
  if (text === '') return null;
  const lower = text.toLowerCase();
  if (lower === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (lower.startsWith('#')) return parseHex(lower);
  if (lower.startsWith('rgb(') || lower.startsWith('rgba(')) return parseRgb(text);
  if (lower.startsWith('hsl(') || lower.startsWith('hsla(')) return parseHsl(text);
  if (lower.startsWith('oklch(')) return parseOklch(text);
  const named = NAMED_COLORS[lower];
  if (named === undefined) return null;
  return { r: (named >> 16) & 0xff, g: (named >> 8) & 0xff, b: named & 0xff, a: 1 };
}

function parseHex(text: string): Rgba | null {
  const hex = text.slice(1);
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  if (hex.length === 3 || hex.length === 4) {
    const r = parseInt(hex.charAt(0) + hex.charAt(0), 16);
    const g = parseInt(hex.charAt(1) + hex.charAt(1), 16);
    const b = parseInt(hex.charAt(2) + hex.charAt(2), 16);
    const a = hex.length === 4 ? parseInt(hex.charAt(3) + hex.charAt(3), 16) / 255 : 1;
    return { r, g, b, a };
  }
  if (hex.length === 6 || hex.length === 8) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }
  return null;
}

interface FunctionParts {
  channels: string[];
  alpha: string | null;
}

function splitFunctionBody(body: string): FunctionParts | null {
  const slash = body.indexOf('/');
  if (slash !== -1) {
    const main = body.slice(0, slash);
    const alpha = body.slice(slash + 1).trim();
    const channels = (main.includes(',') ? main.split(',') : main.trim().split(/\s+/))
      .map((part) => part.trim())
      .filter((part) => part !== '');
    return { channels, alpha };
  }
  const parts = (body.includes(',') ? body.split(',') : body.trim().split(/\s+/))
    .map((part) => part.trim())
    .filter((part) => part !== '');
  // Sintaxis con comas y alfa al final: `rgba(r, g, b, a)` o `hsla(h, s, l, a)`.
  if (parts.length === 4) return { channels: parts.slice(0, 3), alpha: parts[3] ?? null };
  return { channels: parts, alpha: null };
}

function functionBody(text: string): string | null {
  const trimmed = text.trim();
  // El valor debe acabar exactamente en ')': nada detrás (ni basura ni inyección).
  if (!trimmed.endsWith(')')) return null;
  const open = trimmed.indexOf('(');
  const close = trimmed.length - 1;
  if (open === -1 || close < open) return null;
  return trimmed.slice(open + 1, close);
}

type NumericUnit = 'number' | 'percent' | 'deg';

const NUMERIC_RE = /^[+-]?(\d+\.?\d*|\.\d+)(%|deg)?$/;

interface NumericToken {
  value: number;
  unit: NumericUnit;
}

/** Valida la sintaxis numérica antes de `Number()`: rechaza 0x10, 1e2, Infinity, etc. */
function parseNumericToken(text: string, allowed: readonly NumericUnit[]): NumericToken | null {
  const value = text.trim();
  if (!NUMERIC_RE.test(value.toLowerCase())) return null;
  if (value.endsWith('%')) {
    if (!allowed.includes('percent')) return null;
    const n = Number(value.slice(0, -1));
    return Number.isFinite(n) ? { value: n, unit: 'percent' } : null;
  }
  if (/deg$/i.test(value)) {
    if (!allowed.includes('deg')) return null;
    const n = Number(value.slice(0, -3));
    return Number.isFinite(n) ? { value: n, unit: 'deg' } : null;
  }
  if (!allowed.includes('number')) return null;
  const n = Number(value);
  return Number.isFinite(n) ? { value: n, unit: 'number' } : null;
}

function parseAlpha(text: string | null): number | null {
  if (text === null) return 1;
  const parsed = parseNumericToken(text, ['number', 'percent']);
  if (parsed === null) return null;
  const n = parsed.unit === 'percent' ? parsed.value / 100 : parsed.value;
  return clamp(n, 0, 1);
}

function parseRgb(text: string): Rgba | null {
  const body = functionBody(text);
  if (body === null) return null;
  const parts = splitFunctionBody(body);
  if (parts === null || parts.channels.length !== 3) return null;
  const channels: number[] = [];
  for (const channel of parts.channels) {
    const value = parseChannel(channel, 255);
    if (value === null) return null;
    channels.push(value);
  }
  const a = parseAlpha(parts.alpha);
  if (a === null) return null;
  return { r: channels[0]!, g: channels[1]!, b: channels[2]!, a };
}

function parseChannel(text: string, max: number): number | null {
  const parsed = parseNumericToken(text, ['number', 'percent']);
  if (parsed === null) return null;
  if (parsed.unit === 'percent') return (clamp(parsed.value, 0, 100) / 100) * max;
  return clamp(parsed.value, 0, max);
}

function parseHsl(text: string): Rgba | null {
  const body = functionBody(text);
  if (body === null) return null;
  const parts = splitFunctionBody(body);
  if (parts === null || parts.channels.length !== 3) return null;
  const hue = parseNumericToken(parts.channels[0]!, ['number', 'deg']);
  const saturation = percent(parts.channels[1]!);
  const lightness = percent(parts.channels[2]!);
  const a = parseAlpha(parts.alpha);
  if (hue === null || saturation === null || lightness === null || a === null) return null;
  const rgb = hslToRgb(hue.value, saturation, lightness);
  return { r: Math.round(rgb[0]), g: Math.round(rgb[1]), b: Math.round(rgb[2]), a };
}

function percent(text: string): number | null {
  const parsed = parseNumericToken(text, ['percent']);
  if (parsed === null) return null;
  return clamp(parsed.value, 0, 100) / 100;
}

function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hp = (((hue % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) {
    r = c;
    g = x;
  } else if (hp < 2) {
    r = x;
    g = c;
  } else if (hp < 3) {
    g = c;
    b = x;
  } else if (hp < 4) {
    g = x;
    b = c;
  } else if (hp < 5) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const m = lightness - c / 2;
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function parseOklch(text: string): Rgba | null {
  const body = functionBody(text);
  if (body === null) return null;
  const parts = splitFunctionBody(body);
  if (parts === null || parts.channels.length !== 3) return null;
  const lightness = parseOklchLightness(parts.channels[0]!);
  const chroma = parseNumericToken(parts.channels[1]!, ['number']);
  const hue = parseNumericToken(parts.channels[2]!, ['number', 'deg']);
  const a = parseAlpha(parts.alpha);
  if (lightness === null || chroma === null || chroma.value < 0 || hue === null || a === null) return null;
  const rgb = oklchToRgb(lightness, chroma.value, hue.value);
  return { r: Math.round(rgb[0]), g: Math.round(rgb[1]), b: Math.round(rgb[2]), a };
}

function parseOklchLightness(text: string): number | null {
  const parsed = parseNumericToken(text, ['number', 'percent']);
  if (parsed === null) return null;
  const n = parsed.unit === 'percent' ? parsed.value / 100 : parsed.value;
  return clamp(n, 0, 1);
}

/** Oklch → Oklab → sRGB lineal → sRGB, con cada canal recortado a 0–1. */
function oklchToRgb(lightness: number, chroma: number, hue: number): [number, number, number] {
  const radians = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(radians);
  const b = chroma * Math.sin(radians);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linearR = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const linearG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const linearB = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [gamma(linearR), gamma(linearG), gamma(linearB)];
}

function gamma(value: number): number {
  const clamped = clamp(value, 0, 1);
  const encoded = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return clamp(encoded, 0, 1) * 255;
}

/**
 * Mezcla dos colores como `color-mix(in srgb, a weightA, b)` (interpolación con alfa
 * premultiplicado). `weightA` va de 0 a 1.
 */
export function mixSrgb(a: Rgba, b: Rgba, weightA: number): Rgba {
  const weightB = 1 - weightA;
  const alpha = a.a * weightA + b.a * weightB;
  if (alpha <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  const r = (a.r * a.a * weightA + b.r * b.a * weightB) / alpha;
  const g = (a.g * a.a * weightA + b.g * b.a * weightB) / alpha;
  const bl = (a.b * a.a * weightA + b.b * b.a * weightB) / alpha;
  return { r, g, b: bl, a: alpha };
}

/** Color a `#rrggbb` o `#rrggbbaa`, con los canales recortados. */
export function rgbaToHex(color: Rgba): string {
  const base = `#${hexPair(color.r)}${hexPair(color.g)}${hexPair(color.b)}`;
  const alpha = clamp(color.a, 0, 1);
  if (alpha >= 1) return base;
  return base + hexPair(alpha * 255);
}
