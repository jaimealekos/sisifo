import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rgbaToHex, toRgba } from '../../src/theme/color.ts';
import {
  CONTRAST_PAIRS,
  DEFAULT_TOKENS,
  DERIVED_TOKENS,
  THEME_TOKENS,
  resolveTokens,
  type ThemeMode,
} from '../../src/theme/index.ts';

test('THEME_TOKENS tiene los 113 tokens de §2.3 y §5.6', () => {
  assert.equal(THEME_TOKENS.length, 113);
  assert.equal(new Set(THEME_TOKENS).size, 113);
  assert.equal(DERIVED_TOKENS.length, 67);
  assert.equal(new Set(DERIVED_TOKENS).size, 67);
});

test('cada token tiene valor en los dos modos y está en tokens.css', () => {
  const css = readFileSync(new URL('../../src/theme/tokens.css', import.meta.url), 'utf8');
  for (const token of THEME_TOKENS) {
    assert.equal(typeof DEFAULT_TOKENS.dark[token], 'string', `dark ${token}`);
    assert.equal(typeof DEFAULT_TOKENS.light[token], 'string', `light ${token}`);
    assert.ok(new RegExp(`--${token}\\s*:`).test(css), `tokens.css ${token}`);
  }
});

test('los valores de tokens.css coinciden con DEFAULT_TOKENS (normalizados a hex)', () => {
  const css = readFileSync(new URL('../../src/theme/tokens.css', import.meta.url), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    ' ',
  );
  const declared: Record<ThemeMode, Record<string, string>> = { dark: {}, light: {} };
  const blockRe = /([^{}]+)\{([^{}]*)\}/g;
  let block: RegExpExecArray | null;
  while ((block = blockRe.exec(css)) !== null) {
    const selectors = (block[1] ?? '').split(',').map((part) => part.trim());
    const body = block[2] ?? '';
    for (const selector of selectors) {
      if (selector === '.theme-dark') collectDeclarations(body, declared.dark);
      else if (selector === '.theme-light') collectDeclarations(body, declared.light);
    }
  }
  for (const mode of ['dark', 'light'] as const) {
    for (const token of THEME_TOKENS) {
      const fromCss = declared[mode][token];
      assert.notEqual(fromCss, undefined, `${mode} ${token} no está en tokens.css`);
      assert.equal(normalizeValue(fromCss ?? ''), normalizeValue(DEFAULT_TOKENS[mode][token] ?? ''), `${mode} ${token}`);
    }
  }
});

function collectDeclarations(body: string, target: Record<string, string>): void {
  const declarationRe = /--([a-z0-9-]+)\s*:\s*([^;]+)/g;
  let declaration: RegExpExecArray | null;
  while ((declaration = declarationRe.exec(body)) !== null) {
    target[declaration[1] ?? ''] = (declaration[2] ?? '').trim();
  }
}

function normalizeValue(value: string): string {
  const collapsed = value.trim().replace(/\s+/g, ' ');
  const color = toRgba(collapsed);
  return color === null ? collapsed : rgbaToHex(color);
}

test('resolveTokens devuelve colores concretos para los 113 tokens', () => {
  for (const mode of ['dark', 'light'] as const) {
    const tokens = resolveTokens(mode, {});
    assert.equal(Object.keys(tokens).length, 113);
    for (const token of THEME_TOKENS) {
      assert.match(tokens[token] ?? '', /^#[0-9a-f]{6}([0-9a-f]{2})?$/, `${mode} ${token}`);
    }
  }
});

test('resolveTokens coincide con los derivados de B de §1.5', () => {
  const dark = resolveTokens('dark', {});
  assert.equal(dark['accent-soft'], '#2b293b');
  assert.equal(dark['selection'], '#37335b');
  const light = resolveTokens('light', {});
  assert.equal(light['accent-soft'], '#dddeda');
  assert.equal(light['selection'], '#c8cece');
});

test('resolveTokens recalcula los derivados sobre los primitivos sustituidos', () => {
  const dark = resolveTokens('dark', { accent: '#ff0000', 'bg-primary': '#000000' });
  // 30% de #ff0000 sobre #000000.
  assert.equal(dark['selection'], '#4d0000');
  assert.equal(dark['info'], dark['color-blue']);
});

test('las parejas de contraste usan tokens de la lista blanca', () => {
  assert.equal(CONTRAST_PAIRS.length, 70);
  const known = new Set(THEME_TOKENS);
  for (const pair of CONTRAST_PAIRS) {
    assert.ok(known.has(pair.foreground), pair.foreground);
    assert.ok(known.has(pair.background), pair.background);
  }
});

test('los menús quedan por encima de los modales (hay menús que se abren dentro de una ventana)', () => {
  const css = readFileSync(new URL('../../src/theme/tokens.css', import.meta.url), 'utf8');
  const layer = (name: string): number => Number(new RegExp(String.raw`--z-${name}:\s*(\d+)`).exec(css)?.[1]);
  assert.ok(layer('menu') > layer('modal'), `--z-menu (${layer('menu')}) debe superar a --z-modal (${layer('modal')})`);
  assert.ok(layer('menu') < layer('toast'), 'los avisos siguen por encima de los menús');
});
