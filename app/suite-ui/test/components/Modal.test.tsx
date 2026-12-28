import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Modal } from '../../src/components/index.ts';

afterEach(cleanup);

test('Modal: Tab desde el último elemento vuelve al primero', () => {
  render(
    <Modal
      title="Prueba"
      onClose={() => {}}
      footer={<button type="button">Aceptar</button>}
    >
      <button type="button">Uno</button>
    </Modal>,
  );
  const dialog = screen.getByRole('dialog');
  const focusables = Array.from(dialog.querySelectorAll('button'));
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  last.focus();
  fireEvent.keyDown(last, { key: 'Tab' });
  assert.equal(document.activeElement, first);
});

test('Modal: Esc llama a onClose', () => {
  let closed = 0;
  render(
    <Modal title="Prueba" onClose={() => (closed += 1)}>
      <p>contenido</p>
    </Modal>,
  );
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  assert.equal(closed, 1);
});

test('Modal: al desmontar el foco vuelve al elemento previo', () => {
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();

  const { unmount } = render(
    <Modal title="Prueba" onClose={() => {}}>
      <p>contenido</p>
    </Modal>,
  );
  assert.notEqual(document.activeElement, opener);

  unmount();
  assert.equal(document.activeElement, opener);
  opener.remove();
});
