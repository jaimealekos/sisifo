import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render, screen } from '@testing-library/react';
import { Welcome } from '../../src/dialogs/index.ts';
import { makePlatform, makeSettings } from './support.ts';

afterEach(cleanup);

test('Welcome en PWA: sin «Abrir carpeta» y con «Conectar vault» primero', () => {
  const { container } = render(
    <Welcome
      platform={makePlatform({ kind: 'pwa' })}
      settings={makeSettings()}
      onSettingsChange={() => {}}
      onOpened={() => {}}
    />,
  );
  assert.equal(
    screen.queryByText('Abrir una carpeta como vault') === null,
    true,
    'no debería ofrecerse abrir una carpeta en PWA',
  );
  const titles = Array.from(container.querySelectorAll('.welcome-option-title')).map(
    (node) => node.textContent,
  );
  assert.deepEqual(titles, ['Conectar un vault del servidor', 'Crear un vault nuevo']);
});
