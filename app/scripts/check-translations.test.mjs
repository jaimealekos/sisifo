import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkPackage, inspectSource } from './check-translations.mjs';

const problems = (source, name = 'a.tsx') => inspectSource(name, source).problems;

test('un texto visible sin t() se señala; dentro de t(), no', () => {
  assert.equal(problems('const f = () => <p>Hola</p>;').length, 1);
  assert.equal(problems('const f = () => <p title="Abrir">{t("Hola")}</p>;').length, 1);
  assert.equal(problems('const f = () => "No se pudo abrir";').length, 1);
  assert.equal(problems('const f = (n) => `Quedan ${n} días`;').length, 1);
  assert.deepEqual(problems('const f = () => <p title={t("Abrir")}>{t("Hola")}</p>;'), []);
});

test('registro, marcas y texto técnico no cuentan; los errores van aparte', () => {
  assert.deepEqual(problems('const f = () => { log("No se pudo abrir"); console.error(`Falló ${1}`); };'), []);
  assert.deepEqual(problems('const f = () => "día"; // sin traducir'), []);
  assert.deepEqual(problems('const f = () => "flex-row utf8";'), []);
  const result = inspectSource('a.ts', 'const f = () => { throw new Error("No se pudo abrir"); };');
  assert.deepEqual([result.problems.length, result.errors.length], [0, 1]);
});

test('t() al cargar el módulo o con plantilla se señala; msg() en una tabla, no', () => {
  assert.match(problems('const A = t("Hola");')[0], /al cargar/);
  assert.match(problems('const f = (n) => t(`Hay ${n}`);')[0], /literal/);
  const table = inspectSource('a.ts', 'const T = { a: msg("Hola") }; const f = () => t(T.a);');
  assert.deepEqual([table.problems, [...table.used.keys()]], [[], ['Hola']]);
});

test('el diccionario se cruza: faltan, sobran, repetidas y parámetros', (context) => {
  const root = mkdtempSync(path.join(tmpdir(), 'sisifo-idioma-'));
  context.after(() => rmSync(root, { recursive: true }));
  mkdirSync(path.join(root, 'p', 'i18n'), { recursive: true });
  writeFileSync(path.join(root, 'p', 'a.ts'), 'const f = () => [t("Uno"), t("Van {n}"), t("Dos")];');
  writeFileSync(path.join(root, 'p', 'i18n', 'en.ts'), "export const EN = { Dos: 'Two', Dos: 'Two', 'Van {n}': '{m} so far', Tres: 'Three' };");
  const found = checkPackage('p', root).problems.join('\n');
  for (const expected of [/repetida: «Dos»/, /falta en en.ts: «Uno»/, /parámetros distintos: «Van/, /sobra.*«Tres»/]) {
    assert.match(found, expected);
  }
  assert.equal(found.split('\n').length, 4);
});
