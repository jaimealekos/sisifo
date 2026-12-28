import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render } from '@testing-library/react';
import { Icon, ICON_NAMES, ICON_TAGS } from '../../src/components/index.ts';

afterEach(cleanup);

test('ICON_NAMES e ICON_TAGS salen de lucide-static', () => {
  // 1866 de `lucide-static/tags.json` más los 3 alias retirados de ICON_ALIASES.
  assert.equal(ICON_NAMES.length, 1869);
  assert.ok(ICON_NAMES.includes('folder-open'));
  assert.deepEqual(ICON_TAGS['folder-open'], ['directory']);
});

test('Icon pinta un icono conocido y es decorativo sin label', () => {
  const { container } = render(<Icon name="folder-open" />);
  const svg = container.querySelector('svg');
  assert.ok(svg);
  assert.equal(svg.getAttribute('aria-hidden'), 'true');
});

test('Icon con label no es decorativo', () => {
  const { container } = render(<Icon name="search" label="Buscar" />);
  const svg = container.querySelector('svg');
  assert.ok(svg);
  assert.equal(svg.getAttribute('aria-hidden'), null);
});

test('Icon con nombre desconocido pinta el sustituto sin lanzar', () => {
  const { container } = render(<Icon name="no-existe" />);
  assert.ok(container.querySelector('svg'));
});

test('Icon resuelve los alias retirados de Lucide', () => {
  for (const name of ['alert-triangle', 'trash-2', 'align-left']) {
    const { container, unmount } = render(<Icon name={name} />);
    assert.ok(container.querySelector('svg'), `${name} debería pintar un svg`);
    unmount();
  }
});
