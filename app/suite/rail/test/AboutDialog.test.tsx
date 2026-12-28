// Pruebas de «Acerca de Sísifo».
import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render, screen } from '@testing-library/react';
import { AboutDialog, formatBuiltAt, parseBuild, type BuildInfo } from '../src/AboutDialog.tsx';
import { REPOSITORY_URL, SINOPSIS_PROGRAMA } from '../src/program.ts';

afterEach(cleanup);

const BUILD: BuildInfo = { builtAt: '2026-10-10T18:42:00', commit: 'abcdef1' };

function renderAbout(version: string, build: BuildInfo | null): void {
  render(<AboutDialog version={version} build={build} onOverlay={() => {}} onClose={() => {}} />);
}

test('AboutDialog: versión, sinopsis, créditos, repositorio y compilación', () => {
  renderAbout('0.5.0', BUILD);
  assert.ok(screen.getByRole('dialog', { name: 'Acerca de Sísifo' }));
  assert.ok(screen.getByRole('img', { name: 'Sísifo' }));
  assert.ok(screen.getByText('Sísifo 0.5.0'));
  assert.ok(screen.getByText(SINOPSIS_PROGRAMA));
  assert.ok(screen.getByText('Jaime Alekos Miralles'));
  assert.ok(screen.getByText('Idea, diseño y dirección'));
  assert.ok(screen.getByText('Compilada el 10/10/2026 (abcdef1)'));
  const link = screen.getByRole('link', { name: REPOSITORY_URL });
  assert.equal(link.getAttribute('href'), REPOSITORY_URL);
  assert.equal(link.getAttribute('target'), '_blank');
});

test('AboutDialog: sin versión ni versions.json lo dice, sin inventar datos', () => {
  renderAbout('', null);
  assert.ok(screen.getByText('Sísifo (versión desconocida)'));
  assert.ok(screen.getByText('Compilación sin identificar'));
});

test('parseBuild: valida la forma y toma el commit del primer repositorio', () => {
  for (const raw of [null, 'x', {}]) assert.equal(parseBuild(raw), null);
  assert.deepEqual(parseBuild({ builtAt: '2026-01-01', repos: [] }), { builtAt: '2026-01-01', commit: null });
  assert.deepEqual(parseBuild({ builtAt: '2026-01-01', repos: [{ name: 'sisifo', commit: 'abc1234' }] }), {
    builtAt: '2026-01-01',
    commit: 'abc1234',
  });
});

test('formatBuiltAt: fecha inválida se devuelve tal cual', () => {
  assert.equal(formatBuiltAt('no-es-fecha'), 'no-es-fecha');
});
