import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FileNotFoundError, InvalidPathError, VaultUnavailableError } from '@codice/core';
import { errorResult, isErrorResult, reviveError, serializeError } from '../src/ipc-errors.ts';

describe('ipc-errors', () => {
  it('serializa y reconstruye FileNotFoundError conservando name y path', () => {
    const original = new FileNotFoundError('notas/a.md');
    const serialized = serializeError(original);
    assert.deepEqual(serialized, {
      name: 'FileNotFoundError',
      message: original.message,
      path: 'notas/a.md',
    });

    const revived = reviveError(serialized);
    assert.ok(revived instanceof FileNotFoundError);
    assert.equal(revived.name, 'FileNotFoundError');
    assert.equal(revived.path, 'notas/a.md');
    assert.equal(revived.message, original.message);
  });

  it('serializa y reconstruye InvalidPathError con su reason', () => {
    const original = new InvalidPathError('a/../b', 'el segmento «..» no está permitido');
    const revived = reviveError(serializeError(original));
    assert.ok(revived instanceof InvalidPathError);
    assert.equal(revived.name, 'InvalidPathError');
    assert.equal(revived.reason, original.reason);
    assert.equal(revived.path, 'a/../b');
  });

  it('serializa, clona y revive VaultUnavailableError con su detail', () => {
    const original = new VaultUnavailableError('la carpeta no está accesible');
    const serialized = serializeError(original);
    assert.deepEqual(serialized, {
      name: 'VaultUnavailableError',
      message: original.message,
      detail: 'la carpeta no está accesible',
    });

    const cloned = structuredClone(errorResult(original));
    assert.equal(isErrorResult(cloned), true);
    if (!isErrorResult(cloned)) return;
    const revived = reviveError(cloned.__error);
    assert.ok(revived instanceof VaultUnavailableError);
    assert.equal(revived.detail, original.detail);
    assert.equal(revived.message, original.message);
  });

  it('no reconstruye VaultUnavailableError si falta el detail', () => {
    const revived = reviveError({
      name: 'VaultUnavailableError',
      message: 'El vault no está disponible. Comprueba la carpeta.',
    });
    assert.equal(revived instanceof VaultUnavailableError, false);
    assert.equal(revived.name, 'VaultUnavailableError');
    assert.equal(revived.message, 'El vault no está disponible. Comprueba la carpeta.');
  });

  it('reconstruye un Error genérico con su name', () => {
    const error = new Error('algo falló');
    error.name = 'ServerError';
    const revived = reviveError(serializeError(error));
    assert.equal(revived.name, 'ServerError');
    assert.equal(revived.message, 'algo falló');
    assert.equal(revived instanceof Error, true);
  });

  it('serializa valores que no son Error sin lanzar', () => {
    const serialized = serializeError('vaya');
    assert.equal(serialized.name, 'Error');
    assert.equal(serialized.message, 'vaya');
  });

  it('errorResult cruza el clonado estructurado y se reconoce', () => {
    const result = errorResult(new InvalidPathError('x', 'motivo'));
    const cloned = structuredClone(result);
    assert.equal(isErrorResult(cloned), true);
    if (!isErrorResult(cloned)) return;
    assert.ok(reviveError(cloned.__error) instanceof InvalidPathError);
  });

  it('isErrorResult distingue un resultado normal', () => {
    assert.equal(isErrorResult({ ok: true }), false);
    assert.equal(isErrorResult(null), false);
  });
});
