import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/components/components.css', import.meta.url), 'utf8');

/** Cuerpo de la primera regla con exactamente ese selector. */
function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  assert.notEqual(start, -1, `falta la regla ${selector}`);
  return css.slice(start, css.indexOf('}', start));
}

test('components.css no contiene colores literales', () => {
  assert.equal(/#/.test(css), false, 'no debe haber hexadecimales ni selectores de id');
  assert.equal(/rgb\(/.test(css), false, 'no debe haber rgb(');
  assert.equal(/hsl\(/.test(css), false, 'no debe haber hsl(');
});

test('components.css: guías de sangría de 1 px con --indent', () => {
  assert.match(css, /\.tree-branch\s*\{[^}]*border-left:\s*1px solid var\(--border\)/s);
  assert.match(css, /\.tree-branch\s*\{[^}]*var\(--indent\)/s);
});

test('components.css: arrastre y renombrado del árbol', () => {
  assert.match(css, /\.tree-row\.is-dragging\s*\{[^}]*opacity:\s*0\.5/s);
  assert.match(css, /\.tree-row\.is-drop-target\s*\{[^}]*background:\s*var\(--accent-soft\)/s);
  assert.match(css, /\.tree-rename \.text-field-input\s*\{[^}]*height:\s*26px/s);
});

test('components.css: forced-colors cubre campos, interruptor y aviso', () => {
  assert.match(css, /\.text-field-input:focus[\s\S]*\.select-input:focus[\s\S]*\.toggle-input:focus-visible[\s\S]*\.notice-action:focus-visible[\s\S]*outline:\s*2px solid Highlight/);
});

test('iPhone: ventanas y avisos respetan la zona segura', () => {
  assert.match(rule('.modal-overlay'), /var\(--safe-top/);
  assert.match(rule('.notice-host'), /var\(--safe-top/);
});
