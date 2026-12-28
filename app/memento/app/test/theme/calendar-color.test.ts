import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CALENDAR_SWATCHES, calendarPalette, isDarkBackground } from '../../src/theme/calendarColor.ts';
import { resolveTokens, toRgba } from '../../src/theme/index.ts';

interface Row {
  color: string;
  expected: [string, string, string, string, string];
}

// Tablas del diseño: mark, bg, bgHover, bgPast, ink. Las claras, recalculadas con
// la paleta «Papel» (2026-12-03).
const LIGHT_ROWS: Row[] = [
  { color: '#EDAEB6', expected: ['#b47981', '#e8dad3', '#e3d0cb', '#ede4dc', '#7c464e'] },
  { color: '#14D962', expected: ['#08a84a', '#d4e2cb', '#c5dcbf', '#e3e8d8', '#036b2c'] },
  { color: '#EAAE0D', expected: ['#b28409', '#e7dcc7', '#e1d3b7', '#ece5d6', '#715202'] },
  { color: '#7C777E', expected: ['#7c777e', '#e0dcd6', '#d8d4cf', '#e9e5de', '#5b565d'] },
  { color: '#EB0000', expected: ['#eb0000', '#f9d4c7', '#fbc7b7', '#f6e1d6', '#9e241a'] },
  { color: '#005DE0', expected: ['#005de0', '#d4deec', '#c5d6ef', '#e3e6e9', '#1952af'] },
  { color: '#EC4098', expected: ['#e93d95', '#f4d4d7', '#f4c7d0', '#f3e1de', '#96225e'] },
  { color: '#00A5E0', expected: ['#0b98ce', '#d4e0e1', '#c5d8df', '#e3e7e3', '#026084'] },
];

const DARK_ROWS: Row[] = [
  { color: '#EDAEB6', expected: ['#edaeb6', '#3c3132', '#473839', '#2e2829', '#f7b7bf'] },
  { color: '#14D962', expected: ['#14d962', '#263a2a', '#28442d', '#242d25', '#97dfa3'] },
  { color: '#EAAE0D', expected: ['#eaae0d', '#3b3324', '#463b25', '#2d2a22', '#edc473'] },
  { color: '#7C777E', expected: ['#959097', '#353435', '#3d3c3d', '#2a2a2a', '#cec8d0'] },
  { color: '#EB0000', expected: ['#ff4233', '#4c2924', '#5c2c25', '#362522', '#ffb5a9'] },
  { color: '#005DE0', expected: ['#4c8efe', '#27354c', '#293c5c', '#242a35', '#adccfe'] },
  { color: '#EC4098', expected: ['#f0449c', '#482a36', '#572d3f', '#34252b', '#ffb0cf'] },
  { color: '#00A5E0', expected: ['#00a5e0', '#263741', '#27404d', '#232b30', '#8ad5fe'] },
];

function channels(hex: string): number[] {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
}

function assertHexClose(got: string, expected: string, message: string): void {
  const a = channels(got);
  const b = channels(expected);
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(a[i]! - b[i]!) <= 1, `${message}: «${got}» ≠ «${expected}» (canal ${i})`);
  }
}

test('§1.4: las 16 filas dan sus hexadecimales (±1 por canal)', () => {
  for (const [mode, rows] of [['light', LIGHT_ROWS], ['dark', DARK_ROWS]] as const) {
    const tokens = resolveTokens(mode, {});
    for (const row of rows) {
      const palette = calendarPalette(row.color, tokens);
      const got = [palette.mark, palette.bg, palette.bgHover, palette.bgPast, palette.ink];
      row.expected.forEach((expected, index) => {
        assertHexClose(got[index]!, expected, `${mode} ${row.color}`);
      });
    }
  }
});

test('CALENDAR_SWATCHES son los 12 colores de §1.4, en orden', () => {
  assert.equal(CALENDAR_SWATCHES.length, 12);
  assert.deepEqual(CALENDAR_SWATCHES.slice(0, 8), [
    '#005DE0', '#00A5E0', '#14D962', '#EAAE0D', '#EB0000', '#EC4098', '#EDAEB6', '#7C777E',
  ]);
});

test('isDarkBackground decide por el fondo real', () => {
  assert.equal(isDarkBackground(resolveTokens('dark', {})), true);
  assert.equal(isDarkBackground(resolveTokens('light', {})), false);
});

test('una skin oscura sobre theme-light produce paleta oscura', () => {
  const skin = resolveTokens('light', { 'bg-primary': '#202020' });
  assert.equal(isDarkBackground(skin), true);
  const palette = calendarPalette('#005DE0', skin);
  const dark = DARK_ROWS.find((row) => row.color === '#005DE0')!.expected;
  assertHexClose(palette.mark, dark[0], 'mark');
  assertHexClose(palette.bg, dark[1], 'bg');
  assertHexClose(palette.bgHover, dark[2], 'bgHover');
  assertHexClose(palette.bgPast, dark[3], 'bgPast');
  assertHexClose(palette.ink, dark[4], 'ink');
});

test('hex inválido lanza el error del contrato', () => {
  const tokens = resolveTokens('light', {});
  assert.throws(() => calendarPalette('x', tokens), /^Error: Color de calendario no válido: «x»\. Usa #rrggbb\.$/);
  assert.throws(() => calendarPalette('#abc', tokens), /Usa #rrggbb\./);
  assert.throws(() => calendarPalette('#gggggg', tokens), /Usa #rrggbb\./);
});

// --- Criterio 2: 200 colores aleatorios y ambos modos ---

function linear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb: { r: number; g: number; b: number }): number {
  const c = (value: number): number => linear(value / 255);
  return 0.2126 * c(rgb.r) + 0.7152 * c(rgb.g) + 0.0722 * c(rgb.b);
}

function contrast(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function oklch(hex: string): { L: number; C: number; H: number } {
  const [r, g, b] = channels(hex).map((value) => linear(value / 255));
  const l = Math.cbrt(0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!);
  const m = Math.cbrt(0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!);
  const s = Math.cbrt(0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!);
  const oa = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const ob = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C: Math.hypot(oa, ob), H: ((Math.atan2(ob, oa) * 180) / Math.PI + 360) % 360 };
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
}

test('la tinta mantiene AA con fondos que fuerzan el fin del recorrido de L', () => {
  for (const mode of ['light', 'dark'] as const) {
    for (const bg of ['#fdf6e3', '#767676', '#757575']) {
      const tokens = resolveTokens(mode, { 'bg-primary': bg });
      for (const color of CALENDAR_SWATCHES) {
        const palette = calendarPalette(color, tokens);
        const ink = toRgba(palette.ink);
        assert.ok(ink);
        for (const background of [palette.bg, palette.bgHover, bg]) {
          const bgRgb = toRgba(background);
          assert.ok(bgRgb);
          assert.ok(
            contrast(ink, bgRgb) >= 4.5,
            `${mode} ${bg} ${color}: ink ${palette.ink} / ${background} = ${contrast(ink, bgRgb)}`,
          );
        }
      }
    }
  }
});

test('200 colores aleatorios por modo: AA garantizado y sin recorte de canales', () => {
  let seed = 0x12345678;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (const mode of ['light', 'dark'] as const) {
    const tokens = resolveTokens(mode, {});
    const bgPrimary = toRgba(tokens['bg-primary']!);
    assert.ok(bgPrimary);
    for (let i = 0; i < 200; i++) {
      const value = Math.floor(random() * 0x1000000);
      const color = `#${value.toString(16).padStart(6, '0')}`;
      const palette = calendarPalette(color, tokens);
      const ink = toRgba(palette.ink);
      assert.ok(ink);
      for (const background of [palette.bg, palette.bgHover]) {
        const bg = toRgba(background);
        assert.ok(bg);
        assert.ok(contrast(ink, bg) >= 4.5, `${mode} ${color}: ink/bg = ${contrast(ink, bg)}`);
      }
      assert.ok(contrast(ink, bgPrimary) >= 4.5, `${mode} ${color}: ink/bg-primary`);

      const source = oklch(color);
      const mark = oklch(palette.mark);
      const expectedLightness = mode === 'dark' ? Math.max(source.L, 0.66) : Math.min(source.L, 0.64);
      assert.ok(Math.abs(mark.L - expectedLightness) < 0.01, `${mode} ${color}: mark L ${mark.L} ≠ ${expectedLightness}`);
      assert.ok(hueDistance(mark.H, source.H) < 2, `${mode} ${color}: mark H ${mark.H} ≠ ${source.H}`);
    }
  }
});
