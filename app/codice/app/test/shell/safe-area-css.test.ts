import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shell = readFileSync(new URL('../../src/shell/shell.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Cuerpo de la primera regla con exactamente ese selector. */
function rule(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  assert.notEqual(start, -1, `falta la regla ${selector}`);
  return css.slice(start, css.indexOf('}', start));
}

test('iPhone: la interfaz móvil empieza debajo del notch y deja sitio a la barra de inicio', () => {
  assert.match(rule(shell, '.mobile'), /padding: var\(--safe-top/);
  assert.match(rule(shell, '.mobile-bottom-bar'), /padding-bottom: env\(safe-area-inset-bottom/);
  assert.match(rule(shell, '.mobile-drawer'), /padding-top: var\(--safe-top/);
  assert.match(rule(shell, '.tab-switcher'), /var\(--safe-top/);
});

test('iPhone: la píldora de reanudación no desenfoca el fondo (Safari deja un fantasma sobre la barra superior)', () => {
  assert.doesNotMatch(rule(shell, '.resume-pill'), /backdrop-filter/);
});
