import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const fonts = readFileSync(new URL('../../src/theme/fonts.css', import.meta.url), 'utf8');
const tokens = readFileSync(new URL('../../src/theme/tokens.css', import.meta.url), 'utf8');

test('fonts.css declara los @font-face empaquetados de iA Writer (§1.4)', () => {
  assert.equal(/@import\s+"@fontsource-variable\/inter/.test(fonts), false, 'Inter no debe importarse');
  const quattro = fonts.match(/@font-face\s*\{[^}]*iA Writer Quattro S[^}]*\}/g) ?? [];
  assert.equal(quattro.length, 4, 'iA Writer Quattro S necesita 4 caras');
  for (const weight of ['400', '700']) {
    assert.match(fonts, new RegExp(`font-family: "iA Writer Quattro S";[^}]*font-weight: ${weight}`, 's'));
  }
  assert.match(fonts, /iAWriterQuattroS-Italic\.ttf/);
  assert.match(fonts, /iAWriterQuattroS-BoldItalic\.ttf/);
  assert.match(fonts, /@font-face\s*\{[^}]*font-family: "iA Writer Mono V";[^}]*iAWriterMonoV-Regular\.woff2/s);
  assert.equal((fonts.match(/font-display: swap/g) ?? []).length, 5);
});

test('fonts.css usa url relativas a los ficheros empaquetados, sin red', () => {
  const urls = [...fonts.matchAll(/url\("(\.\/[^"]+)"\)/g)].map((m) => m[1] as string);
  assert.equal(urls.filter((u) => u.includes('iAWriter')).length, 5);
  for (const url of urls) {
    assert.ok(existsSync(new URL(url, new URL('../../src/theme/fonts.css', import.meta.url))), `${url} no existe junto a fonts.css`);
  }
  assert.equal(/url\("(https?:)?\/\//.test(fonts), false);
});

test('tokens.css define --font-editor con iA Writer Mono V (§1.4)', () => {
  assert.match(tokens, /--font-editor:\s*"iA Writer Mono V", "iA Writer Quattro S"/);
  assert.match(tokens, /--font-ui:\s*"iA Writer Quattro S"/);
  assert.match(tokens, /--font-text:\s*"iA Writer Quattro S"/);
  assert.equal(/--font-ui:[^;]*Inter/.test(tokens), false, 'Inter ya no se usa');
});

test('tokens.css fija la tipografía de §1.4', () => {
  assert.match(tokens, /--fs-text:\s*15px/);
  assert.match(tokens, /--lh-text:\s*1\.5/);
  assert.match(tokens, /--p-spacing:\s*1rem/);
  assert.match(tokens, /--fs-code:\s*0\.813em/);
  assert.match(tokens, /--line-width:\s*700px/);
  assert.match(tokens, /--fs-ui:\s*13px/);
  assert.match(tokens, /--lh-ui:\s*1\.3/);
  assert.match(tokens, /--fs-h1:\s*1\.618em/);
  assert.match(tokens, /--lh-h1:\s*1\.2/);
  assert.match(tokens, /--ls-h1:\s*-0\.015em/);
  assert.match(tokens, /--fs-table:\s*1em/);
});
