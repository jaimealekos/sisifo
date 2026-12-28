import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeText } from '../../src/merge/text.ts';

describe('mergeText: atajos', () => {
  it('local y remote iguales devuelven local', () => {
    assert.deepEqual(mergeText('a\nb', 'a\nB', 'a\nB'), { clean: true, text: 'a\nB' });
  });
  it('solo cambió local', () => {
    assert.deepEqual(mergeText('a\nb', 'a\nB', 'a\nb'), { clean: true, text: 'a\nB' });
  });
  it('solo cambió remote', () => {
    assert.deepEqual(mergeText('a\nb', 'a\nb', 'a\nC'), { clean: true, text: 'a\nC' });
  });
});

describe('mergeText: cambios compatibles', () => {
  it('local edita una línea y remote añade otra distinta', () => {
    const base = 'l1\nl2\nl3';
    const local = 'l1\nL2\nl3';
    const remote = 'l1\nl2\nl3\nr4';
    assert.deepEqual(mergeText(base, local, remote), { clean: true, text: 'l1\nL2\nl3\nr4' });
  });

  it('misma línea editada en sitios distintos se resuelve por caracteres', () => {
    const base = 'El gato come pescado hoy';
    const local = 'La gata come pescado hoy';
    const remote = 'El gato come pescado ayer';
    assert.deepEqual(mergeText(base, local, remote), {
      clean: true,
      text: 'La gata come pescado ayer',
    });
  });

  it('conserva el salto de línea final', () => {
    assert.deepEqual(mergeText('a\nb\n', 'a\nB\n', 'a\nb\n'), { clean: true, text: 'a\nB\n' });
  });

  it('no inventa un salto de línea final', () => {
    assert.deepEqual(mergeText('a\nb', 'a\nB', 'a\nb'), { clean: true, text: 'a\nB' });
  });
});

describe('mergeText: conflictos', () => {
  it('la misma palabra cambiada a valores distintos es conflicto con text = remote', () => {
    const base = 'El gato come';
    const local = 'El perro come';
    const remote = 'El conejo come';
    assert.deepEqual(mergeText(base, local, remote), { clean: false, text: remote });
  });

  it('dos añadidos distintos al final son conflicto con text = remote', () => {
    const base = 'a\n';
    const local = 'a\nlocal\n';
    const remote = 'a\nremote\n';
    assert.deepEqual(mergeText(base, local, remote), { clean: false, text: remote });
  });

  it('dos inserciones solapadas en la misma línea son conflicto', () => {
    assert.deepEqual(mergeText('ab', 'aXb', 'aXXb'), { clean: false, text: 'aXXb' });
  });

  it('dos líneas nuevas distintas en el mismo punto son conflicto', () => {
    assert.deepEqual(mergeText('a\nb\n', 'a\nfoo\nb\n', 'a\nfoobar\nb\n'), {
      clean: false,
      text: 'a\nfoobar\nb\n',
    });
  });
});

describe('mergeText: BOM y fin de línea', () => {
  it('reaplica CRLF y BOM de local sobre una fusión limpia', () => {
    const base = 'l1\nl2\n';
    const local = '\uFEFFl1\r\nL2\r\n';
    const remote = 'l1\nl2\nr3\n';
    assert.deepEqual(mergeText(base, local, remote), {
      clean: true,
      text: '\uFEFFl1\r\nL2\r\nr3\r\n',
    });
  });

  it('en conflicto devuelve remote sin tocar su estilo', () => {
    const base = 'El gato come';
    const local = 'El perro come';
    const remote = 'El conejo come\n';
    assert.deepEqual(mergeText(base, local, remote), { clean: false, text: remote });
  });

  it('con CRLF solo en remote mantiene el LF de local', () => {
    const base = 'l1\nl2\n';
    const local = 'l1\nL2\n';
    const remote = 'l1\r\nl2\r\nr3\r\n';
    assert.deepEqual(mergeText(base, local, remote), { clean: true, text: 'l1\nL2\nr3\n' });
  });
});
