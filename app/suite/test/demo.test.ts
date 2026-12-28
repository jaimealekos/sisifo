import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { demoArgs, demoRoot, resetDemo, seedDemoApps } from '../src/demo.ts';

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'sisifo-demo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('entrar y salir de la demostración no repite el argumento ni arranca oculto', () => {
  assert.deepEqual(demoArgs(['--hidden', '--demo', '--x'], true), ['--x', '--demo']);
  assert.deepEqual(demoArgs(['--demo', '--x'], false), ['--x']);
});

test('vaciar la demostración no toca la carpeta de datos real', (t) => {
  const real = join(tempDir(t), 'datos');
  mkdirSync(real);
  writeFileSync(join(real, 'mio.txt'), 'intacto');
  const root = demoRoot(real);
  resetDemo(root, 'Sisifo');
  writeFileSync(join(root, 'viejo.txt'), 'x');
  writeFileSync(join(root, 'Sisifo', 'settings.json'), '{}');
  writeFileSync(join(root, 'Sisifo', 'lockfile'), '');
  resetDemo(root, 'Sisifo');
  assert.deepEqual(readdirSync(root), ['Sisifo']);
  assert.deepEqual(readdirSync(join(root, 'Sisifo')), ['lockfile']);
  assert.equal(readFileSync(join(real, 'mio.txt'), 'utf8'), 'intacto');
});

test('el fallo al sembrar una app se registra y las demás se siembran', async (t) => {
  const root = tempDir(t);
  const log: string[] = [];
  await seedDemoApps(
    [
      { id: 'rota', dataDir: join(root, 'rota'), module: { seedDemo: () => Promise.reject(new Error('sin sitio')) } },
      {
        id: 'buena',
        dataDir: join(root, 'buena'),
        module: { seedDemo: async (dir, now) => writeFileSync(join(dir, 'hoy.txt'), String(now)) },
      },
      { id: 'sin-ejemplos', dataDir: join(root, 'sin'), module: {} },
    ],
    42,
    (line) => log.push(line),
  );
  assert.equal(readFileSync(join(root, 'buena', 'hoy.txt'), 'utf8'), '42');
  assert.ok(existsSync(join(root, 'sin')));
  assert.equal(log.length, 1);
  assert.match(log[0] ?? '', /rota.*sin sitio/);
});
