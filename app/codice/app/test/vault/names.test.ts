import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateName } from '../../src/vault/index.ts';

describe('validateName', () => {
  it('acepta un nombre normal', () => {
    assert.equal(validateName('Recetas', new Set(), 'folder'), null);
    assert.equal(validateName('Mi nota.md', new Set(['Otra.md']), 'note'), null);
  });

  it('rechaza los caracteres no válidos con el texto del diseño', () => {
    assert.equal(
      validateName('a:b', new Set(), 'note'),
      'El nombre no puede contener \\ / : * ? " < > |. Quítalo y vuelve a intentarlo.',
    );
    assert.equal(
      validateName('a/b', new Set(), 'note'),
      'El nombre no puede contener \\ / : * ? " < > |. Quítalo y vuelve a intentarlo.',
    );
  });

  it('rechaza el nombre vacío', () => {
    assert.equal(validateName('', new Set(), 'note'), 'Escribe un nombre para la nota.');
    assert.equal(validateName('', new Set(), 'folder'), 'Escribe un nombre para la carpeta.');
  });

  it('detecta el repetido sin distinguir mayúsculas y usa el nombre que ya existe', () => {
    assert.equal(
      validateName('RECETAS', new Set(['Recetas']), 'note'),
      'Ya existe una nota «Recetas» aquí. Elige otro nombre.',
    );
    assert.equal(
      validateName('recetas', new Set(['Recetas']), 'folder'),
      'Ya existe una carpeta «Recetas» aquí. Elige otro nombre.',
    );
    assert.equal(
      validateName('Nota.md', new Set(['carpeta/nota.md']), 'note'),
      'Ya existe una nota «nota.md» aquí. Elige otro nombre.',
    );
  });

  it('rechaza los nombres reservados de Windows', () => {
    assert.match(validateName('CON', new Set(), 'note') ?? '', /reservado en Windows/);
    assert.match(validateName('aux.txt', new Set(), 'note') ?? '', /reservado en Windows/);
  });

  it('rechaza el punto o el espacio final', () => {
    assert.match(validateName('nota ', new Set(), 'note') ?? '', /acabar con «.» ni con espacio/);
    assert.match(validateName('nota.', new Set(), 'note') ?? '', /acabar con «.» ni con espacio/);
  });
});
