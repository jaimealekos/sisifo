import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeJson } from '../../src/merge/json.ts';
import { mergeText } from '../../src/merge/text.ts';

describe('mergeJson: claves', () => {
  it('añade las claves nuevas de cada lado, con las de local primero', () => {
    const result = mergeJson('{"a":1}', '{"a":1,"l":2}', '{"a":1,"r":3}');
    assert.equal(result.clean, true);
    assert.deepEqual(JSON.parse(result.text), { a: 1, l: 2, r: 3 });
  });

  it('borra en local una clave que remote no tocó', () => {
    const result = mergeJson('{"a":1,"b":2}', '{"a":1}', '{"a":1,"b":2}');
    assert.deepEqual(JSON.parse(result.text), { a: 1 });
  });

  it('misma clave con valores distintos es conflicto con text = remote', () => {
    const remote = '{"a":3}';
    const result = mergeJson('{"a":1}', '{"a":2}', remote);
    assert.deepEqual(result, { clean: false, text: remote });
  });

  it('arrays distintos en la misma clave es conflicto', () => {
    const remote = '{"a":[1,3]}';
    assert.deepEqual(mergeJson('{"a":[1,2]}', '{"a":[1,1]}', remote), { clean: false, text: remote });
  });

  it('edición frente a borrado es conflicto', () => {
    const remote = '{}';
    assert.deepEqual(mergeJson('{"a":1}', '{"a":2}', remote), { clean: false, text: remote });
  });

  it('fusiona objetos anidados', () => {
    const result = mergeJson(
      '{"o":{"a":1,"b":2}}',
      '{"o":{"a":1,"b":2,"l":9}}',
      '{"o":{"a":1,"b":5}}',
    );
    assert.deepEqual(JSON.parse(result.text), { o: { a: 1, b: 5, l: 9 } });
  });

  it('conserva una clave __proto__ como propiedad propia', () => {
    const result = mergeJson('{}', '{"__proto__":{"x":1}}', '{"__proto__":{"x":1}}');
    assert.equal(result.clean, true);
    assert.equal(Object.hasOwn(JSON.parse(result.text), '__proto__'), true);
    assert.equal(({} as { x?: unknown }).x, undefined);
  });
});

describe('mergeJson: formato', () => {
  it('conserva la sangría de 4 espacios de local', () => {
    const base = '{\n    "a": 1\n}';
    const local = '{\n    "a": 1,\n    "l": 2\n}';
    const remote = '{\n    "a": 5\n}';
    assert.equal(mergeJson(base, local, remote).text, '{\n    "a": 5,\n    "l": 2\n}');
  });

  it('detecta sangría con tabulador', () => {
    const base = '{\n\t"a": 1\n}';
    const local = '{\n\t"a": 1,\n\t"l": 2\n}';
    const remote = '{\n\t"a": 5\n}';
    assert.equal(mergeJson(base, local, remote).text, '{\n\t"a": 5,\n\t"l": 2\n}');
  });

  it('conserva el salto de línea final de local', () => {
    const result = mergeJson('{"a":1}\n', '{"a":1,"b":2}\n', '{"a":1}\n');
    assert.equal(result.text.endsWith('\n'), true);
    assert.deepEqual(JSON.parse(result.text), { a: 1, b: 2 });
  });

  it('reaplica CRLF si local lo usaba', () => {
    const base = '{\n  "a": 1\n}\n';
    const local = '{\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n';
    const remote = '{\n  "a": 1\n}\n';
    assert.equal(
      mergeJson(base, local, remote).text,
      '{\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n',
    );
  });

  it('conserva el BOM de local', () => {
    const result = mergeJson('{"a":1}', '\uFEFF{"a":1,"b":2}', '{"a":1}');
    assert.equal(result.clean, true);
    assert.equal(result.text.startsWith('\uFEFF'), true);
    assert.deepEqual(JSON.parse(result.text.slice(1)), { a: 1, b: 2 });
  });
});

describe('mergeJson: entradas inválidas', () => {
  it('delega en mergeText si alguna no es JSON válido', () => {
    const result = mergeJson('{no', 'texto local', 'texto remote');
    assert.deepEqual(result, mergeText('{no', 'texto local', 'texto remote'));
  });
});
