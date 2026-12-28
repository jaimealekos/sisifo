import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { App } from '../../src/App.tsx';
import { createMemoryPlatform, testVaultRef } from '../support/memory-platform.ts';

afterEach(cleanup);

test('el tema activo se aplica y, al borrarlo, vuelve al de por defecto con aviso', async () => {
  const ref = testVaultRef('v1', 'Cuaderno');
  const platform = createMemoryPlatform({
    settings: { recentVaults: [ref] },
    vaults: [
      {
        ref,
        files: {
          'Nota.md': 'hola',
          '.codice/appearance.json': JSON.stringify({ theme: 'Sepia' }),
          '.codice/themes/Sepia.css': '.theme-dark { --text-normal: #123456; }',
        },
      },
    ],
  });
  render(<App platform={platform} />);

  await waitFor(() => {
    assert.match(document.getElementById('codice-theme')?.textContent ?? '', /#123456/);
  });

  const host = platform.hosts.get('v1');
  assert.ok(host !== undefined);
  host.fs.files.delete('.codice/themes/Sepia.css');
  platform.emit('v1', { type: 'file-changed', path: '.codice/themes/Sepia.css' });

  await waitFor(() => {
    assert.equal(document.getElementById('codice-theme')?.textContent, '');
  });
  await screen.findByText(/El tema «Sepia» ya no existe/);
});
