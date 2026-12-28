// Guiones y constantes del tema de Sísifo.
// Se evalúan con `new Function` sobre un `window`/`document` falsos; sin Electron ni red.

import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLASSIC_BACKGROUNDS,
  DEFAULT_CONTENT_THEME,
  GOOGLE_DARK_SURFACE,
  PANE_STYLE_ID,
  SYS_COLORS,
  THEME_CSS,
  THEME_PROBE_SCRIPT,
  THEME_SCRIPT,
  parseContentTheme,
} from '../src/content-theme.ts';

interface FakeStyle {
  getPropertyValue(name: string): string;
  setProperty(name: string, value: string, priority?: string): void;
  getPropertyPriority(name: string): string;
}

interface FakeRule {
  selectorText?: string;
  style?: FakeStyle;
  cssRules?: FakeRule[];
}

interface FakeSheet {
  readonly cssRules: FakeRule[];
  ownerNode?: { id: string };
}

interface FakeNode {
  tagName: string;
  id: string;
  textContent: string;
}

interface FakeObserver {
  callback(records: Array<{ addedNodes: unknown[] }>): void;
  observable: unknown;
  options: unknown;
}

interface Env {
  window: Record<string, unknown>;
  document: { styleSheets: FakeSheet[]; head: Record<string, unknown> };
  appended: FakeNode[];
  observers: FakeObserver[];
  frames: Array<() => void>;
  runFrame(): void;
}

const GLOBALS = ['window', 'document', 'MutationObserver', 'requestAnimationFrame'] as const;
const ORIGINALS = new Map<string, { present: boolean; value: unknown }>();
for (const name of GLOBALS) {
  ORIGINALS.set(name, {
    present: name in globalThis,
    value: (globalThis as Record<string, unknown>)[name],
  });
}

afterEach(() => {
  for (const name of GLOBALS) {
    const original = ORIGINALS.get(name)!;
    if (original.present) (globalThis as Record<string, unknown>)[name] = original.value;
    else delete (globalThis as Record<string, unknown>)[name];
  }
});

function makeStyle(values: Record<string, string>, priorities: Record<string, string> = {}): FakeStyle {
  const props = new Map(Object.entries(values));
  const prio = new Map(Object.entries(priorities));
  return {
    getPropertyValue: (name) => props.get(name) ?? '',
    setProperty: (name, value, priority) => {
      props.set(name, value);
      if (priority !== undefined) prio.set(name, priority);
    },
    getPropertyPriority: (name) => prio.get(name) ?? '',
  };
}

function darkStyle(withBackground = false): FakeStyle {
  const values: Record<string, string> = {};
  for (const key of Object.keys(SYS_COLORS)) {
    values[`--gm3-sys-color-${key}`] = '#111111';
    values[`--gm3-sys-color-${key}-rgb`] = '1,1,1';
  }
  values['--gm3-sys-color-surface'] = GOOGLE_DARK_SURFACE;
  if (withBackground) values['background-color'] = 'rgb(17, 17, 17)';
  return makeStyle(values, { 'background-color': 'important' });
}

function surfaceOnlyStyle(): FakeStyle {
  return makeStyle({ '--gm3-sys-color-surface': GOOGLE_DARK_SURFACE });
}

function clearStyle(): FakeStyle {
  return makeStyle({
    '--gm3-sys-color-surface': '#fff',
    '--gm3-sys-color-primary': '#000000',
    'background-color': '#ffffff',
  });
}

function rule(style?: FakeStyle, nested?: FakeRule[]): FakeRule {
  return nested === undefined ? { style } : { cssRules: nested };
}

function install(sheets: FakeSheet[]): Env {
  const frames: Array<() => void> = [];
  const observers: FakeObserver[] = [];
  const appended: FakeNode[] = [];
  const document = {
    styleSheets: sheets,
    head: { append: (node: FakeNode) => appended.push(node) },
    getElementById: (id: string) => appended.find((node) => node.id === id) ?? null,
    createElement: (tag: string): FakeNode => ({ tagName: tag.toUpperCase(), id: '', textContent: '' }),
  };
  const window: Record<string, unknown> = {};
  class Observer {
    callback: FakeObserver['callback'];
    observable: unknown = null;
    options: unknown = null;
    constructor(callback: FakeObserver['callback']) {
      this.callback = callback;
      observers.push(this as unknown as FakeObserver);
    }
    observe(observable: unknown, options: unknown): void {
      this.observable = observable;
      this.options = options;
    }
  }
  (globalThis as Record<string, unknown>)['window'] = window;
  (globalThis as Record<string, unknown>)['document'] = document;
  (globalThis as Record<string, unknown>)['MutationObserver'] = Observer;
  (globalThis as Record<string, unknown>)['requestAnimationFrame'] = (callback: () => void): number => {
    frames.push(callback);
    return frames.length;
  };
  return {
    window,
    document,
    appended,
    observers,
    frames,
    runFrame() {
      const pending = frames.splice(0);
      for (const callback of pending) callback();
    },
  };
}

function evaluate(source: string): unknown {
  return new Function('return ' + source)() as unknown;
}

function darkSheet(): FakeSheet {
  return {
    cssRules: [
      rule(darkStyle(true)),
      rule(clearStyle()),
      rule(undefined, [rule(surfaceOnlyStyle())]),
      rule(makeStyle({ 'background-color': 'rgba(51, 51, 51, 0.8)' })),
      rule(makeStyle({ 'background-color': 'rgba(0, 0, 0, 0.5)' }), undefined),
      rule(makeStyle({ 'background-color': 'rgba(255, 255, 255, 0.16)' })),
      rule(makeStyle({ 'background-color': 'rgba(241, 243, 244, 0.24)' })),
    ],
  };
}

function blockedSheet(): FakeSheet {
  return {
    get cssRules(): FakeRule[] {
      throw new Error('SecurityError');
    },
  };
}

describe('constantes', () => {
  it('publica la paleta, los fondos clásicos, la hoja y el tema por defecto', () => {
    assert.equal(DEFAULT_CONTENT_THEME, 'sisifo');
    assert.equal(GOOGLE_DARK_SURFACE, '#131314');
    assert.deepEqual(SYS_COLORS['surface'], '#202020');
    assert.deepEqual(SYS_COLORS['on-surface'], '#e2e2e2');
    assert.deepEqual(SYS_COLORS['primary'], '#b0a4fa');
    assert.deepEqual(CLASSIC_BACKGROUNDS['rgb(17, 17, 17)'], '#202020');
    assert.deepEqual(CLASSIC_BACKGROUNDS['rgba(0, 0, 0, 0.5)'], 'rgba(0, 0, 0, 0.08)');
    const lines = THEME_CSS.split('\n');
    assert.equal(
      lines[0],
      'header[role=banner] form[role=search]:not(:focus-within) { background-color: #333333 !important; }',
    );
    assert.ok(lines[1]!.startsWith('.nH.iY { background-color: #2b2b2b !important; color-scheme: dark;'));
    assert.ok(lines[1]!.includes('--gm3-sys-color-on-surface: #e2e2e2 !important;'));
    assert.ok(lines[1]!.includes('--gm3-sys-color-surface-rgb: 43,43,43 !important;'));
    assert.equal(lines[2], '.nH.iY .a3s { background-color: #ffffff; color: #222222; color-scheme: light; }');
    assert.equal(lines.length, 5);
  });

  it('parseContentTheme acepta solo los dos temas', () => {
    assert.equal(parseContentTheme('sisifo'), 'sisifo');
    assert.equal(parseContentTheme('google'), 'google');
    assert.equal(parseContentTheme('x'), null);
    assert.equal(parseContentTheme(1), null);
    assert.equal(parseContentTheme(null), null);
  });
});

describe('THEME_SCRIPT', () => {
  it('cambia la regla oscura, sus -rgb y los fondos clásicos; respeta la clara y el bloqueo', () => {
    const env = install([darkSheet(), blockedSheet()]);
    const changes = evaluate(THEME_SCRIPT);
    assert.equal(changes, 28);

    const sheet = env.document.styleSheets[0]!;
    const dark = sheet.cssRules[0]!.style!;
    assert.equal(dark.getPropertyValue('--gm3-sys-color-surface'), '#202020');
    assert.equal(dark.getPropertyValue('--gm3-sys-color-surface-rgb'), '32,32,32');
    assert.equal(dark.getPropertyValue('--gm3-sys-color-primary'), '#b0a4fa');
    assert.equal(dark.getPropertyValue('--gm3-sys-color-primary-rgb'), '176,164,250');

    const clear = sheet.cssRules[1]!.style!;
    assert.equal(clear.getPropertyValue('--gm3-sys-color-surface'), '#fff');
    assert.equal(clear.getPropertyValue('--gm3-sys-color-primary'), '#000000');
    assert.equal(clear.getPropertyValue('background-color'), '#ffffff');

    const media = sheet.cssRules[2]!.cssRules![0]!.style!;
    assert.equal(media.getPropertyValue('--gm3-sys-color-surface'), '#202020');

    const important = sheet.cssRules[0]!.style!;
    assert.equal(important.getPropertyValue('background-color'), '#202020');
    assert.equal(important.getPropertyPriority('background-color'), 'important');
    assert.equal(sheet.cssRules[4]!.style!.getPropertyValue('background-color'), 'rgba(0, 0, 0, 0.08)');

    assert.equal(env.observers.length, 1);
    assert.equal(env.observers[0]!.observable, env.document.head);
    assert.deepEqual(env.observers[0]!.options, { childList: true });
  });

  it('es idempotente y no instala un segundo observador', () => {
    const env = install([darkSheet()]);
    assert.equal(evaluate(THEME_SCRIPT), 28);
    assert.equal(evaluate(THEME_SCRIPT), 0);
    assert.equal(env.observers.length, 1);
  });

  it('procesa tras el fotograma una hoja nueva añadida al head', () => {
    const env = install([darkSheet()]);
    evaluate(THEME_SCRIPT);

    const added = darkSheet();
    env.document.styleSheets.push(added);
    env.observers[0]!.callback([{ addedNodes: [{ nodeType: 1, tagName: 'STYLE' }] }]);
    assert.equal(env.frames.length, 1);
    env.runFrame();

    assert.equal(added.cssRules[0]!.style!.getPropertyValue('--gm3-sys-color-surface'), '#202020');
  });

  it('agrupa varios STYLE del mismo fotograma en un solo requestAnimationFrame', () => {
    const env = install([darkSheet()]);
    evaluate(THEME_SCRIPT);
    env.observers[0]!.callback([{ addedNodes: [{ nodeType: 1, tagName: 'STYLE' }] }]);
    env.observers[0]!.callback([{ addedNodes: [{ nodeType: 1, tagName: 'STYLE' }, { nodeType: 1, tagName: 'STYLE' }] }]);
    assert.equal(env.frames.length, 1);
    env.runFrame();
    assert.equal(env.frames.length, 0);
  });

  it('aplica en la carga de un LINK rel=stylesheet añadido', () => {
    const env = install([darkSheet()]);
    evaluate(THEME_SCRIPT);
    const added = darkSheet();
    env.document.styleSheets.push(added);
    const listener: { load: (() => void) | null } = { load: null };
    const link = {
      nodeType: 1,
      tagName: 'LINK',
      rel: 'stylesheet',
      addEventListener: (event: string, callback: () => void) => {
        if (event === 'load') listener.load = callback;
      },
    };
    env.observers[0]!.callback([{ addedNodes: [link] }]);
    assert.equal(env.frames.length, 0);
    assert.ok(listener.load !== null);
    if (listener.load === null) assert.fail('sin listener de load');
    listener.load();
    assert.equal(added.cssRules[0]!.style!.getPropertyValue('--gm3-sys-color-surface'), '#202020');
  });
});

describe('THEME_PROBE_SCRIPT', () => {
  it('reconoce la regla oscura de Google y el tema ya aplicado', () => {
    install([{ cssRules: [rule(darkStyle(false))] }]);
    assert.equal(evaluate(THEME_PROBE_SCRIPT), true);

    evaluate(THEME_SCRIPT);
    assert.equal(evaluate(THEME_PROBE_SCRIPT), true);
  });

  it('da false con solo reglas claras', () => {
    install([{ cssRules: [rule(clearStyle())] }]);
    assert.equal(evaluate(THEME_PROBE_SCRIPT), false);
  });
});

describe('THEME_SCRIPT · panel del correo abierto', () => {
  function paneSheet(): FakeSheet {
    return {
      cssRules: [
        { selectorText: '.gD', style: makeStyle({ color: 'rgb(31, 31, 31)' }) },
        { selectorText: '.go, .g3', style: makeStyle({ color: 'rgb(94, 94, 94)' }) },
        { selectorText: '.nr', style: makeStyle({ 'background-color': 'rgb(255, 255, 255)' }) },
        { selectorText: '.gD::before', style: makeStyle({ color: 'rgb(31, 31, 31)' }) },
        { selectorText: '.otro', style: makeStyle({ color: 'rgb(1, 2, 3)' }) },
        rule(undefined, [{ selectorText: '.hb', style: makeStyle({ color: 'rgb(32, 33, 36)' }) }]),
      ],
    };
  }

  it('reescribe por valor los colores claros, solo en el panel y fuera del cuerpo', () => {
    const env = install([paneSheet()]);
    evaluate(THEME_SCRIPT);
    assert.equal(env.appended.length, 1);
    const style = env.appended[0]!;
    assert.equal(style.tagName, 'STYLE');
    assert.equal(style.id, PANE_STYLE_ID);
    assert.deepEqual(style.textContent.split('\n'), [
      '.nH.iY :is(.gD, .hb):not(.a3s, .a3s *) { color: #e2e2e2 !important; }',
      '.nH.iY :is(.go, .g3):not(.a3s, .a3s *) { color: #a8a8a8 !important; }',
      '.nH.iY :is(.nr):not(.a3s, .a3s *) { background-color: #2b2b2b !important; }',
    ]);
    assert.equal(env.document.styleSheets[0]!.cssRules[0]!.style!.getPropertyValue('color'), 'rgb(31, 31, 31)');
  });

  it('no duplica la hoja, no lee la suya y no se despierta con ella', () => {
    const env = install([paneSheet()]);
    evaluate(THEME_SCRIPT);
    const first = env.appended[0]!.textContent;
    env.document.styleSheets.push({
      ownerNode: { id: PANE_STYLE_ID },
      cssRules: [{ selectorText: '.propia', style: makeStyle({ color: 'rgb(31, 31, 31)' }) }],
    });
    evaluate(THEME_SCRIPT);
    assert.equal(env.appended.length, 1);
    assert.equal(env.appended[0]!.textContent, first);

    env.observers[0]!.callback([{ addedNodes: [{ nodeType: 1, tagName: 'STYLE', id: PANE_STYLE_ID }] }]);
    assert.equal(env.frames.length, 0);
  });
});
