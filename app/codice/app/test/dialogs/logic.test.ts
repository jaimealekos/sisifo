import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ICON_NAMES, ICON_TAGS } from '../../src/components/index.ts';
import {
  diffLines,
  emojiArrow,
  failureText,
  filterEmojis,
  filterIcons,
  groupEmojis,
  groupVersionsByDay,
  isVaultExistsError,
  isVaultNotFoundError,
  lineDelta,
  mergeShortcodes,
  messageOf,
  proposeVaultName,
  successText,
  vaultFilesText,
  type EmojiEntry,
} from '../../src/dialogs/logic.ts';
import { ServerError } from '@codice/core';
import type { FileVersion } from '@codice/core';

function version(createdAt: number, over: Partial<FileVersion> = {}): FileVersion {
  return {
    version: 1,
    path: 'nota.md',
    hash: 'h',
    size: 1,
    deleted: false,
    mtime: createdAt,
    device: 'EQUIPO',
    seq: 1,
    createdAt,
    ...over,
  };
}

const day = 86_400_000;

test('groupVersionsByDay separa hoy, ayer y la fecha larga', () => {
  const now = new Date(2026, 9, 6, 22, 41);
  const versions = [
    version(now.getTime()),
    version(now.getTime() - day),
    version(now.getTime() - 3 * day),
  ];
  const groups = groupVersionsByDay(versions, now);
  assert.deepEqual(
    groups.map((group) => group.label),
    ['Hoy', 'Ayer', '3 de octubre de 2026'],
  );
  assert.deepEqual(
    groups.map((group) => group.items.length),
    [1, 1, 1],
  );
});

test('groupVersionsByDay junta en un grupo las versiones del mismo día', () => {
  const now = new Date(2026, 9, 6, 12, 0);
  const groups = groupVersionsByDay([version(now.getTime()), version(now.getTime() - 3600_000)], now);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]!.items.length, 2);
  assert.equal(groups[0]!.label, 'Hoy');
});

test('filterIcons: nombre exacto, prefijos por nombre y etiquetas después', () => {
  const result = filterIcons(ICON_NAMES, ICON_TAGS, 'calendar');
  assert.equal(result[0], 'calendar');
  assert.ok(result.includes('calendar-check'));
  assert.ok(result.every((name) => name.startsWith('calendar')));

  const names = ['alpha', 'alphabet', 'zeta'];
  const tags = { zeta: ['alpha'] };
  assert.deepEqual(filterIcons(names, tags, 'alpha'), ['alpha', 'alphabet', 'zeta']);
});

test('filterIcons normaliza espacios y mayúsculas/acentos', () => {
  assert.equal(filterIcons(ICON_NAMES, ICON_TAGS, 'book open')[0], 'book-open');
  assert.ok(filterIcons(ICON_NAMES, ICON_TAGS, 'birthday').includes('calendar'));
  assert.doesNotThrow(() => filterIcons(ICON_NAMES, ICON_TAGS, 'LIBRO'));
});

test('filterIcons sin consulta devuelve todos por nombre', () => {
  const result = filterIcons(ICON_NAMES, ICON_TAGS, '');
  assert.equal(result.length, ICON_NAMES.length);
  // 1866 de `lucide-static/tags.json` más los 3 alias retirados que añade @suite/ui.
  assert.equal(result.length, 1869);
  assert.deepEqual(result, [...ICON_NAMES].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
});

const EMOJIS: EmojiEntry[] = [
  { label: 'cámara de fotos', unicode: '📷', tags: ['foto'], group: 7 },
  { label: 'cámara', unicode: '📸', tags: ['camara'], shortcodes: ['camera_flash'], group: 7 },
  { label: 'libro abierto', unicode: '📖', tags: ['lectura', 'cine'], group: 7 },
  { label: 'bandera de España', unicode: '🇪🇸', group: 9 },
];

test('filterEmojis busca en español sin tildes y ordena exactas, prefijos y etiquetas', () => {
  assert.deepEqual(
    filterEmojis(EMOJIS, 'camara').map((emoji) => emoji.unicode),
    ['📸', '📷'],
  );
  assert.deepEqual(
    filterEmojis(EMOJIS, 'CAMARA').map((emoji) => emoji.unicode),
    ['📸', '📷'],
  );
  assert.deepEqual(
    filterEmojis(EMOJIS, 'cine').map((emoji) => emoji.unicode),
    ['📖'],
  );
  assert.deepEqual(
    filterEmojis(EMOJIS, 'camera_flash').map((emoji) => emoji.unicode),
    ['📸'],
  );
  assert.deepEqual(filterEmojis(EMOJIS, 'no-existe'), []);
  assert.equal(filterEmojis(EMOJIS, '').length, EMOJIS.length);
});

test('groupEmojis respeta el orden y omite componentes y sin categoría', () => {
  const groups = groupEmojis([
    { label: 'globo', unicode: '🎈', group: 6 },
    { label: 'sin grupo', unicode: '❓' },
    { label: 'cara', unicode: '😀', group: 0 },
    { label: 'piel', unicode: '🏻', group: 2 },
    { label: 'bandera', unicode: '🇪🇸', group: 9 },
  ]);
  assert.deepEqual(
    groups.map((group) => group.label),
    ['Caras y emociones', 'Actividades', 'Banderas'],
  );
  assert.deepEqual(groups[0]!.items.map((emoji) => emoji.unicode), ['😀']);
  assert.deepEqual(groups[1]!.items.map((emoji) => emoji.unicode), ['🎈']);
});

test('filterEmojis solo mira las categorías de §5.6 (ni componentes ni sin grupo)', () => {
  const withExtras: EmojiEntry[] = [
    ...EMOJIS,
    { label: 'piel clara', unicode: '🏻', group: 2 },
    { label: 'sin grupo', unicode: '❓' },
  ];
  assert.deepEqual(filterEmojis(withExtras, '').map((emoji) => emoji.unicode), EMOJIS.map((emoji) => emoji.unicode));
  assert.deepEqual(filterEmojis(withExtras, 'piel'), []);
  assert.deepEqual(filterEmojis(withExtras, 'sin grupo'), []);
});

test('mergeShortcodes añade el shortcode cldr por hexcode sin repetir los existentes', () => {
  const emojis: EmojiEntry[] = [
    { label: 'cámara', unicode: '📸', hexcode: '1F4F8', group: 7 },
    { label: 'libro', unicode: '📖', hexcode: '1F4D6', shortcodes: ['book'], group: 7 },
    { label: 'sin hex', unicode: '❓', group: 7 },
  ];
  const merged = mergeShortcodes(emojis, { '1F4F8': 'camera_flash', '1F4D6': ['libro', 'book'] });
  assert.deepEqual(merged[0]!.shortcodes, ['camera_flash']);
  assert.deepEqual(merged[1]!.shortcodes, ['book', 'libro']);
  assert.equal(merged[2]!.shortcodes, undefined);
  assert.deepEqual(filterEmojis(merged, 'camera_flash').map((emoji) => emoji.unicode), ['📸']);
});

test('emojiArrow conserva la columna y no cruza de grupo en la última fila incompleta', () => {
  const a: EmojiEntry[] = Array.from({ length: 12 }, (_, i) => ({ label: `a${i}`, unicode: `a${i}` }));
  const b: EmojiEntry[] = Array.from({ length: 12 }, (_, i) => ({ label: `b${i}`, unicode: `b${i}` }));
  const groups = [{ items: a }, { items: b }];
  assert.equal(emojiArrow(groups, 'a11', 'ArrowUp'), 'a1');
  assert.equal(emojiArrow(groups, 'a11', 'ArrowDown'), 'a11');
  assert.equal(emojiArrow(groups, 'a9', 'ArrowDown'), 'a11');
  assert.equal(emojiArrow(groups, 'b0', 'ArrowUp'), 'b0');
  assert.equal(emojiArrow(groups, 'a0', 'ArrowRight'), 'a1');
  assert.equal(emojiArrow(groups, null, 'ArrowDown'), 'a0');
});

test('lineDelta cuenta líneas añadidas y quitadas', () => {
  assert.deepEqual(lineDelta('a\nb', 'a\nc\nd'), { added: 2, removed: 1 });
  assert.deepEqual(lineDelta('', 'a\nb'), { added: 2, removed: 0 });
  assert.deepEqual(lineDelta('a\nb', ''), { added: 0, removed: 2 });
  assert.deepEqual(lineDelta('igual', 'igual'), { added: 0, removed: 0 });
});

test('diffLines marca líneas añadidas, quitadas e iguales', () => {
  assert.deepEqual(diffLines('a\nb', 'a\nc\nd'), [
    { kind: 'same', text: 'a' },
    { kind: 'del', text: 'b' },
    { kind: 'add', text: 'c' },
    { kind: 'add', text: 'd' },
  ]);
  assert.deepEqual(diffLines('igual', 'igual'), [{ kind: 'same', text: 'igual' }]);
  assert.deepEqual(diffLines('', 'nueva'), [{ kind: 'add', text: 'nueva' }]);
});

test('successText y failureText dan los textos del diseño', () => {
  assert.equal(
    successText({ ok: true, info: { user: 'usuario', device: 'equipo', mode: 'tsnet' } }),
    'Conectado con el servidor como usuario@ (este equipo: equipo).',
  );
  assert.equal(
    successText({ ok: true, info: { user: 'dev', device: 'x', mode: 'dev' } }),
    'Conectado con el servidor de pruebas.',
  );
  assert.match(failureText('forbidden', 'https://x'), /usuario de Tailscale/);
  assert.match(failureText('unreachable', 'https://x'), /No se puede conectar con https:\/\/x/);
});

test('messageOf usa el mensaje del Error o el texto por defecto', () => {
  assert.equal(messageOf(new Error('algo falló')), 'algo falló');
  assert.equal(messageOf('texto suelto'), 'Ha ocurrido un error inesperado.');
  assert.equal(messageOf(undefined, 'sin conexión'), 'sin conexión');
});

test('proposeVaultName salta los nombres ocupados', () => {
  assert.equal(proposeVaultName('Cuaderno', []), 'Cuaderno');
  assert.equal(proposeVaultName('Cuaderno', ['Otro']), 'Cuaderno');
  assert.equal(proposeVaultName('Cuaderno', ['Cuaderno']), 'Cuaderno 2');
  assert.equal(proposeVaultName('Cuaderno', ['Cuaderno', 'Cuaderno 2', 'Cuaderno 3']), 'Cuaderno 4');
  assert.equal(proposeVaultName('Cuaderno', ['Cuaderno 2']), 'Cuaderno');
});

test('vaultFilesText usa singular y plural', () => {
  assert.equal(vaultFilesText(1), '1 fichero');
  assert.equal(vaultFilesText(0), '0 ficheros');
  assert.equal(vaultFilesText(5), '5 ficheros');
  assert.match(vaultFilesText(1204), /204 ficheros$/);
});

test('isVaultExistsError solo reconoce el código vault_exists', () => {
  assert.equal(isVaultExistsError(new ServerError(409, 'vault_exists', 'ya existe')), true);
  assert.equal(isVaultExistsError({ code: 'vault_exists' }), true);
  assert.equal(isVaultExistsError(new Error('otra cosa')), false);
  assert.equal(isVaultExistsError(null), false);
});

test('isVaultNotFoundError solo reconoce el código vault_not_found', () => {
  assert.equal(isVaultNotFoundError(new ServerError(404, 'vault_not_found', 'no existe')), true);
  assert.equal(isVaultNotFoundError({ code: 'vault_not_found' }), true);
  assert.equal(isVaultNotFoundError(new Error('otra cosa')), false);
  assert.equal(isVaultNotFoundError(null), false);
});
