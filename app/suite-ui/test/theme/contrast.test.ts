import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkContrast, resolveTokens } from '../../src/theme/index.ts';

test('los tokens de B cumplen las 70 parejas en los dos modos', () => {
  assert.deepEqual(checkContrast('dark', {}), []);
  assert.deepEqual(checkContrast('light', {}), []);
});

test('un texto oscuro en modo oscuro baja de 4,5:1 en bg-primary', () => {
  const issues = checkContrast('dark', { 'text-normal': '#333' });
  const pair = issues.find((issue) => issue.foreground === 'text-normal' && issue.background === 'bg-primary');
  assert.ok(pair);
  assert.ok(pair.ratio < 4.5);
  assert.equal(pair.minimum, 4.5);
  assert.equal(pair.ratio, Math.round(pair.ratio * 100) / 100);
});

test('el derivado accent-soft se mide ya resuelto con accent-text', () => {
  const overrides = { 'accent-text': '#ffff00' };
  const issues = checkContrast('light', overrides);
  const pair = issues.find((issue) => issue.foreground === 'accent-text' && issue.background === 'accent-soft');
  assert.ok(pair, 'debería avisar de accent-text/accent-soft');
  assert.ok(pair.ratio < 4.5);
  // El fondo medido es el accent-soft resuelto, no la fórmula cruda.
  assert.match(resolveTokens('light', overrides)['accent-soft'] ?? '', /^#[0-9a-f]{6}$/);
});

test('cambiar un primitivo arrastra el derivado y su pareja', () => {
  const base = resolveTokens('dark', {})['accent-soft'];
  const changed = resolveTokens('dark', { accent: '#ff0000' })['accent-soft'];
  assert.notEqual(changed, base);
});

test('checkContrast recorre todas las parejas', () => {
  const issues = checkContrast('dark', { 'bg-primary': '#808080' });
  assert.ok(issues.length > 0);
  for (const issue of issues) assert.equal(typeof issue.minimum, 'number');
});
