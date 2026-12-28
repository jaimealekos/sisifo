// Criterio 4 del contrato: guion de no leídos probado con DOM y el validador estricto.
import './support/dom.ts';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { UNREAD_HOOK, parseUnreadMessage } from '../../desktop/src/unread-hook.ts';

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function setLocation(url: string): void {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
}

function addInboxLink(href: string, ariaLabel: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.setAttribute('href', href);
  link.setAttribute('aria-label', ariaLabel);
  document.body.append(link);
  return link;
}

beforeEach(() => {
  setLocation('https://mail.google.com/mail/u/0/');
});

afterEach(() => {
  delete (window as unknown as { __sisifoUnreadHook?: boolean }).__sisifoUnreadHook;
  const fresh = document.createElement('body');
  document.documentElement.replaceChild(fresh, document.body);
});

test('parseUnreadMessage acepta solo el formato estricto', () => {
  assert.equal(parseUnreadMessage('__sisifo_unread__:0'), 0);
  assert.equal(parseUnreadMessage('__sisifo_unread__:1234567'), 1234567);
  assert.equal(parseUnreadMessage('__sisifo_unread__:12345678'), null);
  assert.equal(parseUnreadMessage('__sisifo_unread__:-1'), null);
  assert.equal(parseUnreadMessage('__sisifo_unread__:abc'), null);
  assert.equal(parseUnreadMessage('otra cosa'), null);
});

test('salta el logo, recorre todos los enlaces y usa el primero con etiqueta de bandeja', async () => {
  const emitted: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => emitted.push(args.map(String).join(' '));
  try {
    new Function(UNREAD_HOOK)();
    await wait(150);
    assert.deepEqual(emitted, []);

    addInboxLink('/mail/u/0/#inbox', 'Google');
    const link = addInboxLink('/mail/u/0/#inbox', 'Recibidos 1.234 sin leer');
    await wait(150);
    assert.deepEqual(emitted, ['__sisifo_unread__:1234']);

    link.setAttribute('aria-label', 'Recibidos 3 sin leer');
    await wait(150);
    assert.deepEqual(emitted, ['__sisifo_unread__:1234', '__sisifo_unread__:3']);
  } finally {
    console.info = original;
  }
});

test('acepta las etiquetas de bandeja en todos los idiomas del contrato y U+00A0', async () => {
  const emitted: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => emitted.push(args.map(String).join(' '));
  try {
    const link = addInboxLink('#inbox', 'Recibidos 1');
    new Function(UNREAD_HOOK)();
    await wait(150);
    const labels = [
      'Bandeja de entrada 2',
      'Inbox 3',
      "Safata d'entrada 4",
      'Caixa de entrada 5',
      'Boîte de réception 6',
      'Posteingang 7',
      'Posta in arrivo 8',
      'Inbox 1\u00a0234 unread',
    ];
    for (const label of labels) {
      link.setAttribute('aria-label', label);
      await wait(150);
    }
    assert.deepEqual(emitted, [
      '__sisifo_unread__:1',
      '__sisifo_unread__:2',
      '__sisifo_unread__:3',
      '__sisifo_unread__:4',
      '__sisifo_unread__:5',
      '__sisifo_unread__:6',
      '__sisifo_unread__:7',
      '__sisifo_unread__:8',
      '__sisifo_unread__:1234',
    ]);
  } finally {
    console.info = original;
  }
});

test('sin ninguna etiqueta de bandeja válida no emite nada', async () => {
  const emitted: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => emitted.push(args.map(String).join(' '));
  try {
    addInboxLink('#inbox', 'Google');
    addInboxLink('#inbox', 'Correo 3');
    new Function(UNREAD_HOOK)();
    await wait(150);
    assert.deepEqual(emitted, []);
  } finally {
    console.info = original;
  }
});

test('sin número en la etiqueta emite 0 y solo una vez por página', async () => {
  const emitted: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => emitted.push(args.map(String).join(' '));
  try {
    addInboxLink('#inbox', 'Recibidos');
    new Function(UNREAD_HOOK)();
    new Function(UNREAD_HOOK)();
    await wait(150);
    assert.deepEqual(emitted, ['__sisifo_unread__:0']);
  } finally {
    console.info = original;
  }
});

test('fuera de mail.google.com el guion inyectado no hace nada', async () => {
  setLocation('https://ejemplo.org/');
  const emitted: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => emitted.push(args.map(String).join(' '));
  try {
    addInboxLink('#inbox', 'Recibidos 3 sin leer');
    new Function(UNREAD_HOOK)();
    await wait(150);
    assert.deepEqual(emitted, []);
  } finally {
    console.info = original;
  }
});
