import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isColorValue, parseTheme } from '../../src/theme/index.ts';

const SEPIA = `/* Sepia: papel envejecido para leer de día y de noche. */

.theme-light {
  /* Superficies */
  --bg-primary: #f8f1e3;
  --bg-secondary: #f0e6d3;
  --bg-ribbon: #f0e6d3;
  --bg-elevated: #fbf7ee;
  --bg-hover: #ebe0ca;
  --bg-active: #e3d6bd;
  --bg-input: #fbf7ee;
  --control: #fbf7ee;
  --control-hover: #f3eadb;
  --border: #e0d3ba;
  --border-strong: #8c7c62;
  /* Texto y acento */
  --text-normal: #3b3128;
  --text-muted: #665647;
  --text-faint: #6f604c;
  --text-on-accent: #ffffff;
  --accent: #8a5526;
  --accent-hover: #774620;
  --accent-text: #7f4c1f;
  --focus: #8a5526;
  /* Paleta, más oscura para aguantar el fondo crema */
  --color-red: #ad2a36;
  --color-orange: #874800;
  --color-yellow: #6b5400;
  --color-green: #18662f;
  --color-cyan: #0a5f6b;
  --color-blue: #1757a8;
  --color-purple: #6c37ad;
  --color-gray: #665647;
  --highlight-bg: #f5df8f;
  /* Código */
  --code-bg: #f0e6d3;
  --code-text: #3b3128;
  --syn-comment: #6a5d4d;
  --syn-keyword: #93236d;
  --syn-string: #226435;
  --syn-func: #734d00;
  --syn-var: #095e6c;
  --syn-value: #7f4c1f;
  --syn-type: #8a3d00;
  --syn-operator: #4a3f34;
  --syn-punct: #665647;
  --syn-tag: #a3262f;
  --syn-attr: #734d00;
}

.theme-dark {
  /* Superficies */
  --bg-primary: #26211a;
  --bg-secondary: #1f1b15;
  --bg-ribbon: #1f1b15;
  --bg-elevated: #2d2720;
  --bg-hover: #2d2720;
  --bg-active: #373027;
  --bg-input: #1f1b15;
  --control: #332c23;
  --control-hover: #3b3329;
  --border: #352e24;
  --border-strong: #7c6d58;
  /* Texto y acento */
  --text-normal: #ebe0cc;
  --text-muted: #bcab8f;
  --text-faint: #a08f74;
  --text-on-accent: #ffffff;
  --accent: #94602f;
  --accent-hover: #85552a;
  --accent-text: #e2b47c;
  --focus: #e2b47c;
  /* Paleta: se queda la de B salvo el gris */
  --color-gray: #bcab8f;
  --highlight-bg: #5e4a1c;
  /* Código */
  --code-bg: #2d2720;
  --code-text: #ebe0cc;
  --syn-comment: #a39886;
  --syn-value: #e2b47c;
  --syn-punct: #bcab8f;
}
`;

test('un selector de un modo recoge solo ese modo', () => {
  const parsed = parseTheme('.theme-dark { --text-normal: #eee; }');
  assert.equal(parsed.fatal, null);
  assert.deepEqual(parsed.issues, []);
  assert.equal(parsed.dark['text-normal'], '#eeeeee');
  assert.deepEqual(parsed.light, {});
});

test('la lista de los dos selectores recoge los dos modos', () => {
  const parsed = parseTheme('.theme-dark, .theme-light { --accent: rgb(10 20 30); }');
  assert.equal(parsed.dark['accent'], '#0a141e');
  assert.equal(parsed.light['accent'], '#0a141e');
  assert.deepEqual(parsed.issues, []);
});

test('parseTheme guarda solo hex canónico, no el texto original', () => {
  const parsed = parseTheme(
    '.theme-dark { --accent: rgb(10 20 30); --text-normal: #eee; --overlay: rgba(0, 0, 0, 0.55); }',
  );
  assert.deepEqual(parsed.issues, []);
  assert.equal(parsed.dark['accent'], '#0a141e');
  assert.equal(parsed.dark['text-normal'], '#eeeeee');
  assert.equal(parsed.dark['overlay'], '#0000008c');
});

test('valor no válido y token desconocido se ignoran con su línea', () => {
  const parsed = parseTheme('.theme-dark {\n  --text-normal: url(x);\n  --width: #fff;\n}');
  assert.equal(parsed.dark['text-normal'], undefined);
  assert.equal(parsed.dark['width'], undefined);
  assert.deepEqual(parsed.issues.map((issue) => issue.line), [2, 3]);
  assert.match(parsed.issues[0]?.message ?? '', /url\(x\)/);
});

test('selectores no admitidos y reglas @ se ignoran con issue', () => {
  const parsed = parseTheme(':root { --text-normal: #fff }\nbody { color: red }\n@import "x.css";');
  assert.deepEqual(parsed.dark, {});
  assert.equal(parsed.issues.length, 3);
  assert.deepEqual(parsed.issues.map((issue) => issue.line), [1, 2, 3]);
  assert.match(parsed.issues[0]?.message ?? '', /:root/);
  assert.match(parsed.issues[2]?.message ?? '', /@import/);
});

test('!important se quita, se aplica y se informa', () => {
  const parsed = parseTheme('.theme-dark {\n  --accent: #123 !important;\n}');
  assert.equal(parsed.dark['accent'], '#112233');
  assert.equal(parsed.issues.length, 1);
  assert.equal(parsed.issues[0]?.line, 2);
  assert.match(parsed.issues[0]?.message ?? '', /!important/);
});

test('declaración repetida: gana la última', () => {
  const parsed = parseTheme('.theme-dark { --accent: #111; --accent: #222; }');
  assert.equal(parsed.dark['accent'], '#222222');
  assert.deepEqual(parsed.issues, []);
});

test('token desconocido con sugerencia por distancia', () => {
  const parsed = parseTheme('.theme-dark {\n  --bg-primari: #fff;\n}');
  assert.equal(parsed.dark['bg-primari'], undefined);
  assert.match(parsed.issues[0]?.message ?? '', /¿Querías decir --bg-primary\?/);
});

test('token que no es color usa el mensaje de §2.7', () => {
  const parsed = parseTheme('.theme-dark {\n  --font-text: #fff;\n}');
  assert.match(parsed.issues[0]?.message ?? '', /no es un color de tema/);
});

test('el aviso de valor no válido acorta el valor citado a 60 caracteres', () => {
  const long = 'red'.repeat(30);
  const parsed = parseTheme(`.theme-dark { --accent: ${long}; }`);
  assert.equal(parsed.dark['accent'], undefined);
  const quoted = /«(.*)»/.exec(parsed.issues[0]?.message ?? '')?.[1] ?? '';
  assert.equal(quoted.length, 61);
  assert.equal(quoted.endsWith('…'), true);
});

test('llave sin cerrar, comentario sin cerrar y fichero grande son fatales', () => {
  for (const bad of ['.theme-dark { --accent: #fff;', '.theme-dark { /* sin cerrar', 'a'.repeat(256 * 1024 + 1)]) {
    const parsed = parseTheme(bad);
    assert.notEqual(parsed.fatal, null);
    assert.deepEqual(parsed.dark, {});
    assert.deepEqual(parsed.light, {});
  }
});

test('el ejemplo «Sepia» de §2.4 se analiza sin issues', () => {
  const parsed = parseTheme(SEPIA);
  assert.equal(parsed.fatal, null);
  assert.deepEqual(parsed.issues, []);
  assert.equal(parsed.dark['accent'], '#94602f');
  assert.equal(parsed.light['accent'], '#8a5526');
});

const HOSTILE_VALUES = [
  '}',
  '{',
  '<',
  '</style>',
  '\\75 rl(x)',
  'rgb(0 0 0) }',
  "rgb(0 0 0) '",
  'rgb(0 0 0)\\',
  'rgb(0\n0 0)',
  'rgb(0 /* x */ 0)',
  'rgb(0x10 0 0)',
  'rgb(1e2 0 0)',
];

test('isColorValue rechaza valores de inyección', () => {
  for (const value of HOSTILE_VALUES) {
    assert.equal(isColorValue(value), false, JSON.stringify(value));
  }
});

test('parseTheme rechaza todos los valores de inyección', () => {
  for (const value of HOSTILE_VALUES) {
    const parsed = parseTheme(`.theme-dark { --accent: ${value}; }`);
    assert.equal(parsed.dark['accent'], undefined, JSON.stringify(value));
    assert.equal(parsed.light['accent'], undefined, JSON.stringify(value));
  }
});

test('parseTheme nunca guarda texto ajeno en los tokens admitidos', () => {
  const parsed = parseTheme('.theme-dark {\n  --accent: rgb(0x10 0 0);\n  --text-normal: rgb(1e2 0 0);\n}');
  for (const value of Object.values(parsed.dark)) {
    assert.match(value, /^#[0-9a-f]{6,8}$/);
  }
});
