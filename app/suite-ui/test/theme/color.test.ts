import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toRgba } from '../../src/theme/color.ts';
import { isColorValue } from '../../src/theme/sanitize.ts';

test('toRgba: hex de 3 y de 8 cifras', () => {
  assert.deepEqual(toRgba('#abc'), { r: 170, g: 187, b: 204, a: 1 });
  const long = toRgba('#aabbccdd');
  assert.ok(long);
  assert.equal(long.r, 170);
  assert.equal(long.g, 187);
  assert.equal(long.b, 204);
  assert.equal(long.a, 221 / 255);
});

test('toRgba: hsl() por CSS Color 4', () => {
  assert.deepEqual(toRgba('hsl(0 100% 50%)'), { r: 255, g: 0, b: 0, a: 1 });
  const half = toRgba('hsl(200 50% 40% / .5)');
  assert.ok(half);
  assert.equal(half.a, 0.5);
  assert.ok(half.r >= 0 && half.r <= 255 && half.g >= 0 && half.g <= 255 && half.b >= 0 && half.b <= 255);
});

test('toRgba: oklch() pasa por Oklab y recorta', () => {
  const red = toRgba('oklch(62.8% 0.2577 29.23)');
  assert.ok(red);
  assert.ok(Math.abs(red.r - 255) <= 1 && Math.abs(red.g - 0) <= 1 && Math.abs(red.b - 0) <= 1);
  const out = toRgba('oklch(90% 0.4 150)');
  assert.ok(out);
  for (const channel of [out.r, out.g, out.b]) assert.ok(channel >= 0 && channel <= 255);
});

test('toRgba: rgb con alfa y nombre de color', () => {
  const half = toRgba('rgb(0 0 0 / 50%)');
  assert.ok(half);
  assert.deepEqual({ r: half.r, g: half.g, b: half.b, a: half.a }, { r: 0, g: 0, b: 0, a: 0.5 });
  assert.deepEqual(toRgba('rebeccapurple'), { r: 102, g: 51, b: 153, a: 1 });
  assert.deepEqual(toRgba('transparent'), { r: 0, g: 0, b: 0, a: 0 });
});

test('toRgba: null para lo no admitido', () => {
  assert.equal(toRgba('var(--a)'), null);
  assert.equal(toRgba('#ab'), null);
  assert.equal(toRgba('currentcolor'), null);
  assert.equal(toRgba('no-es-color'), null);
  assert.equal(toRgba('rgb(0 0 0) }'), null);
  assert.equal(toRgba('rgb(0 0 0) x'), null);
});

test('toRgba: canales r,g,b redondeados en hsl y oklch', () => {
  const hsl = toRgba('hsl(200 50% 40%)');
  assert.ok(hsl);
  for (const channel of [hsl.r, hsl.g, hsl.b]) assert.equal(channel, Math.round(channel));
  const oklch = toRgba('oklch(70% 0.1 200)');
  assert.ok(oklch);
  for (const channel of [oklch.r, oklch.g, oklch.b]) assert.equal(channel, Math.round(channel));
});

test('toRgba: rechaza notación numérica no admitida', () => {
  for (const value of ['rgb(0x10 0 0)', 'rgb(1e2 0 0)', 'rgb(Infinity 0 0)', 'hsl(0x10 50% 50%)', 'oklch(50% 1e2 0)']) {
    assert.equal(toRgba(value), null, value);
  }
});

test('isColorValue: acepta los formatos admitidos', () => {
  for (const value of ['#abc', '#aabbccdd', 'hsl(200 50% 40% / .5)', 'oklch(70% 0.1 200)', 'rebeccapurple', 'transparent']) {
    assert.equal(isColorValue(value), true, value);
  }
});

test('isColorValue: rechaza var, system, globales y basura', () => {
  for (const value of ['#ab', 'red;x', 'var(--a)', 'color-mix(in srgb, red, blue)', 'currentcolor', 'Canvas', 'inherit']) {
    assert.equal(isColorValue(value), false, value);
  }
});

test('isColorValue: usa supports cuando se pasa', () => {
  assert.equal(isColorValue('#fff', () => true), true);
  assert.equal(isColorValue('#fff', () => false), false);
});
