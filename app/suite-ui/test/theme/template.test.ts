import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DERIVED_TOKENS,
  THEME_TOKENS,
  parseTheme,
  resolveTokens,
  themeTemplate,
} from '../../src/theme/index.ts';

test('themeTemplate con «Mi tema» en claro usa la cabecera de §2.5 y un solo bloque', () => {
  const css = themeTemplate('Mi tema', 'light', {});
  assert.ok(css.startsWith('/* Tema «Mi tema» para Codice.'));
  assert.match(css, /Para el modo claro, copia el bloque y cambia \.theme-dark por \.theme-light\. \*\//);
  assert.equal((css.match(/^\.theme-light \{/gm) ?? []).length, 1);
  assert.equal((css.match(/^\.theme-dark \{/gm) ?? []).length, 0);
  assert.match(css, /--overlay: rgba\(/);
});

test('themeTemplate respeta el orden de grupos de §1.3', () => {
  const css = themeTemplate('X', 'dark', {});
  const markers = ['/* Superficies */', '/* Texto */', '/* Acento */', '/* Paleta */', '/* Resaltado */', '/* Código */', '/* Derivados */'];
  const positions = markers.map((marker) => css.indexOf(marker));
  for (let i = 1; i < positions.length; i++) {
    assert.ok((positions[i] ?? -1) > (positions[i - 1] ?? -1), markers[i] ?? `grupo ${i}`);
  }
});

test('la plantilla se vuelve a analizar sin issues y con todos los primitivos', () => {
  const parsed = parseTheme(themeTemplate('X', 'dark', {}));
  assert.equal(parsed.fatal, null);
  assert.deepEqual(parsed.issues, []);
  assert.deepEqual(parsed.light, {});

  const derived = new Set(DERIVED_TOKENS);
  const primitives = THEME_TOKENS.filter((token) => !derived.has(token));
  assert.equal(Object.keys(parsed.dark).length, primitives.length);
  for (const token of primitives) assert.ok(Object.hasOwn(parsed.dark, token), token);
  for (const token of DERIVED_TOKENS) assert.equal(Object.hasOwn(parsed.dark, token), false, token);

  assert.deepEqual(resolveTokens('dark', parsed.dark), resolveTokens('dark', {}));
});

test('un derivado fijado por el tema sale sin comentar', () => {
  const css = themeTemplate('X', 'dark', { 'accent-soft': '#112233' });
  assert.match(css, /^  --accent-soft: #112233;$/m);
  const parsed = parseTheme(css);
  assert.equal(parsed.dark['accent-soft'], '#112233');
  assert.deepEqual(parsed.issues, []);
});
