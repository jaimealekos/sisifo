// Pruebas de la sección «Abrir desde otros programas».
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SuiteOptions } from '../../src/suite-preload.ts';
import { OpenWithSection } from '../src/OpenWithSection.tsx';

afterEach(cleanup);

test('OpenWithSection: interruptor y botón «Elegir en Windows» solo encendido', () => {
  const patches: Partial<SuiteOptions>[] = [];
  let opened = 0;
  const { rerender } = render(
    <OpenWithSection
      openWith={false}
      onChange={(patch) => patches.push(patch)}
      onOpenDefaultApps={() => {
        opened += 1;
      }}
    />,
  );
  assert.equal(screen.getByRole('heading', { name: 'Abrir desde otros programas' }).textContent, 'Abrir desde otros programas');
  const toggle = screen.getByRole('switch', {
    name: 'Ofrecer Sísifo para citas, contactos y direcciones de correo',
  }) as HTMLInputElement;
  assert.equal(toggle.checked, false);
  assert.equal(screen.queryByRole('button', { name: 'Elegir en Windows' }), null);

  fireEvent.click(toggle);
  assert.deepEqual([...patches], [{ openWith: true }]);

  rerender(
    <OpenWithSection
      openWith
      onChange={(patch) => patches.push(patch)}
      onOpenDefaultApps={() => {
        opened += 1;
      }}
    />,
  );
  const button = screen.getByRole('button', { name: 'Elegir en Windows' });
  fireEvent.click(button);
  assert.equal(opened, 1);
});
