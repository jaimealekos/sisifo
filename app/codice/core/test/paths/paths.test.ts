import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizePath,
  toVaultPath,
  checkPath,
  validatePath,
  pathKey,
  isSyncExcluded,
  splitPath,
} from '../../src/paths/paths.ts';
import { InvalidPathError } from '../../src/errors.ts';

interface ValidCase {
  input: string;
  normalized: string;
  key: string;
}
interface InvalidCase {
  input: string;
  rule: string;
}

const cases = JSON.parse(
  readFileSync(new URL('../../../spec/paths-cases.json', import.meta.url), 'utf8'),
) as { valid: ValidCase[]; invalid: InvalidCase[] };

describe('normalizePath', () => {
  it('compone en NFC', () => {
    assert.equal(normalizePath('cafe\u0301'), 'café');
  });
  it('no cambia una ruta ya compuesta', () => {
    assert.equal(normalizePath('Nota.md'), 'Nota.md');
  });
});

describe('checkPath y validatePath (casos compartidos)', () => {
  for (const c of cases.valid) {
    it(`acepta «${c.input}»`, () => {
      assert.equal(checkPath(c.input), null);
      assert.equal(validatePath(c.input), c.normalized);
    });
  }
  for (const c of cases.invalid) {
    it(`rechaza «${c.input}» con ${c.rule}`, () => {
      assert.equal(checkPath(c.input)?.rule, c.rule);
      assert.throws(() => validatePath(c.input), InvalidPathError);
    });
  }
});

describe('pathKey', () => {
  for (const c of cases.valid) {
    it(`en minúsculas para «${c.input}»`, () => {
      assert.equal(pathKey(c.input), c.key);
    });
  }
});

describe('toVaultPath', () => {
  it('cambia barras invertidas por barras', () => {
    assert.equal(toVaultPath('Proyectos\\Codice\\nota.md'), 'Proyectos/Codice/nota.md');
  });
  it('normaliza a NFC', () => {
    assert.equal(toVaultPath('cafe\u0301.md'), 'café.md');
  });
});

describe('isSyncExcluded', () => {
  const excluded = [
    '.codice/workspace-equipo.json',
    '.codice/local/index.json',
    '.trash/a.md',
    'a/b.md.codice-tmp',
    'Fotos/Thumbs.db',
    '.DS_Store',
    'DESKTOP.INI',
  ];
  const included = [
    '.codice/icons.json',
    '.codice/workspace/x.json',
    'notas/trash/a.md',
    'Diario/2026.md',
  ];
  for (const p of excluded) {
    it(`excluye «${p}»`, () => {
      assert.equal(isSyncExcluded(p), true);
    });
  }
  for (const p of included) {
    it(`no excluye «${p}»`, () => {
      assert.equal(isSyncExcluded(p), false);
    });
  }
});

describe('splitPath', () => {
  it('separa carpeta, nombre y extensión en minúsculas', () => {
    assert.deepEqual(splitPath('Proyectos/Codice.MD'), { dir: 'Proyectos', name: 'Codice.MD', ext: 'md' });
  });
  it('sin carpeta y sin extensión', () => {
    assert.deepEqual(splitPath('Nota'), { dir: '', name: 'Nota', ext: '' });
  });
  it('un punto inicial no es extensión', () => {
    assert.deepEqual(splitPath('.codice'), { dir: '', name: '.codice', ext: '' });
  });
});

describe('detalles adicionales', () => {
  it('no excluye una subcarpeta de .codice/workspace-*', () => {
    assert.equal(isSyncExcluded('.codice/workspace-x/y.json'), false);
  });
  it('InvalidPathError lleva el detalle en reason', () => {
    assert.throws(() => validatePath('a:b.md'), (err: unknown) => {
      assert.ok(err instanceof InvalidPathError);
      assert.ok(err.reason.length > 0);
      assert.equal(err.reason, checkPath('a:b.md')?.detail);
      return true;
    });
  });
});
