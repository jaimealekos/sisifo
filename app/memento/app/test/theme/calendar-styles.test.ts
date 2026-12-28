import '../support/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCalendarStyles, calendarClass, calendarCss } from '../../src/theme/calendarStyles.ts';
import { resolveTokens } from '../../src/theme/index.ts';

const ZOHO_IDS = [
  'zoho-calendar-1',
  'zoho-calendar-2',
  'zoho-calendar-3',
  'zoho-calendar-4',
  'zoho-calendar-5',
  'zoho-calendar-6',
  'zoho-calendar-7',
  'zoho-calendar-8',
];

test('calendarClass es estable, válida y distinta para 8 calendarios', () => {
  const classes = ZOHO_IDS.map(calendarClass);
  assert.equal(new Set(classes).size, 8);
  for (const className of classes) {
    assert.match(className, /^cal-[0-9a-f]{8}$/);
    assert.equal(calendarClass('zoho-calendar-1'), calendarClass('zoho-calendar-1'));
  }
});

test('calendarCss emite una regla por calendario con los tokens de su paleta', () => {
  const tokens = resolveTokens('light', {});
  const css = calendarCss(
    [
      { id: 'uno', color: '#005DE0' },
      { id: 'dos', color: '#EB0000' },
    ],
    tokens,
    'theme-light',
  );
  assert.ok(css.includes(`body.theme-light .${calendarClass('uno')} {`));
  assert.ok(css.includes('--cal: #005DE0;'));
  assert.ok(css.includes('--ev-mark: #005de0;'));
  assert.ok(css.includes('--ev-bg: #d4deec;'));
  assert.ok(css.includes('--ev-bg-hover: #c5d6ef;'));
  assert.ok(css.includes('--ev-bg-past: #e3e6e9;'));
  assert.ok(css.includes('--ev-ink: #1952af;'));
  assert.ok(css.includes('--ev-check: #ffffff;'));
  assert.ok(css.includes(`body.theme-light .${calendarClass('dos')} {`));
  assert.equal((css.match(/body\.theme-light/g) ?? []).length, 2);
});

test('applyCalendarStyles se inserta antes de la skin (#codice-theme)', () => {
  const doc = document.implementation.createHTMLDocument('orden');
  const skin = doc.createElement('style');
  skin.id = 'codice-theme';
  doc.head.appendChild(skin);

  applyCalendarStyles(doc, 'body.theme-light .cal-00000000 { --cal: #000000; }');
  const style = doc.getElementById('memento-calendars');
  assert.ok(style);
  assert.equal(style.previousElementSibling, null);
  assert.equal(style.nextElementSibling, skin);
});

test('applyCalendarStyles crea y luego reemplaza un único style', () => {
  applyCalendarStyles(document, 'body.theme-light .cal-00000000 { --cal: #000000; }');
  const first = document.getElementById('memento-calendars');
  assert.ok(first);
  assert.equal(first.textContent, 'body.theme-light .cal-00000000 { --cal: #000000; }');

  applyCalendarStyles(document, 'body.theme-dark .cal-00000000 { --cal: #ffffff; }');
  assert.equal(document.querySelectorAll('#memento-calendars').length, 1);
  assert.equal(first.textContent, 'body.theme-dark .cal-00000000 { --cal: #ffffff; }');

  first.remove();
});
