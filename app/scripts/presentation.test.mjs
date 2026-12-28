// El README guarda la sinopsis, el desarrollo y el letrero de forma que se puedan extraer.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const program = new URL('../', import.meta.url);
/** El README está junto al programa o, si este vive en `app/`, una carpeta más arriba. */
const root = ['./', '../'].map((up) => new URL(up, program)).find((url) => existsSync(fileURLToPath(new URL('README.md', url))));
assert.ok(root, 'No se encuentra README.md');

const read = (path, base = root) => readFileSync(new URL(path, base), 'utf8');

/** Texto entre las marcas `name` del README, sin los cortes de línea de la maquetación. */
function readmeField(name) {
  const match = read('README.md').match(new RegExp(`<!-- ${name} -->([\\s\\S]*?)<!-- /${name} -->`));
  assert.ok(match, `Falta ${name} en el README`);
  return match[1].replace(/<br\/?><br\/?>/g, '. ').replace(/<br\/?>|&nbsp;/g, ' ');
}

test('la sinopsis y el desarrollo del README son los del código', () => {
  const source = read('suite/rail/src/program.ts', program);
  const constant = (name) => source.match(new RegExp(`${name} = msg\\(\\s*'([^']*)'`))?.[1];
  assert.equal(readmeField('SINOPSIS_PROGRAMA'), constant('SINOPSIS_PROGRAMA'));
  assert.equal(`${readmeField('DESARROLLO_PROGRAMA')}.`, constant('DESARROLLO_PROGRAMA'));
});

test('la versión del README es la del programa', () => {
  const { version } = JSON.parse(read('suite/package.json', program));
  assert.match(read('README.md'), new RegExp(`badge/version-${version}-`));
  assert.match(read('docs/CHANGELOG.md'), new RegExp(`## \\[${version}\\]`));
});

for (const file of ['docs/assets/wordmark.svg', 'docs/assets/wordmark-dark.svg']) {
  test(`${file} se puede insertar en otra página: autónomo y con nombres propios`, () => {
    const svg = read(file);
    assert.doesNotMatch(svg, /<image|<script|@import|url\((?!#sisifo-)|href=/);
    // Lienzo común a todos los programas: 1000 unidades por em, línea base en 0 y alto de 1300.
    const [, width] = svg.match(/^<svg [^>]*viewBox="0 -1000 ([\d.]+) 1300"/) ?? [];
    assert.ok(Number(width) <= 10000, 'viewBox fuera del formato común');
    assert.match(read('README.md'), new RegExp(`wordmark\\.svg" width="${Math.round(width * 0.08)}"`));
    const names = [...svg.matchAll(/(?:class="|id="|@keyframes )([\w-]+)/g)].map((match) => match[1]);
    assert.ok(names.length > 0);
    for (const name of names) assert.match(name, /^sisifo-/);
  });
}
