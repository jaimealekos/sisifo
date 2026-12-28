import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render } from '@testing-library/react';
import { FolderIcon } from '../../src/components/index.ts';

afterEach(cleanup);

test('FolderIcon pinta un emoji como texto de 16 px', () => {
  const { container } = render(<FolderIcon value="📑" />);
  const emoji = container.querySelector('.folder-emoji');
  assert.ok(emoji);
  assert.equal(emoji.textContent, '📑');
});

test('FolderIcon pinta Lucide con su color', () => {
  const { container } = render(<FolderIcon value="network:red" />);
  const svg = container.querySelector('svg');
  assert.ok(svg);
  assert.equal(svg.style.color, 'var(--color-red)');
});

test('FolderIcon cae al icono folder sin color si el nombre o el color no valen', () => {
  const { container: badColor } = render(<FolderIcon value="network:chartreuse" />);
  const svgColor = badColor.querySelector('svg');
  assert.ok(svgColor);
  assert.equal(svgColor.classList.contains('lucide-folder'), true);
  assert.equal(svgColor.style.color, 'var(--text-muted)');

  const { container: unknown } = render(<FolderIcon value="no-existe" />);
  const svgUnknown = unknown.querySelector('svg');
  assert.ok(svgUnknown);
  assert.equal(svgUnknown.classList.contains('lucide-folder'), true);
  assert.equal(svgUnknown.style.color, 'var(--text-muted)');
});
