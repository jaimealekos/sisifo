// Criterio 1: el editor sale de Capabilities (máximo de correos y etiquetas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fields, carddavCaps, graphCaps } from './support.ts';
import {
  canAddEmail,
  defaultPhoneKind,
  editorFields,
  emailKindOptions,
  emailLabelAllowed,
  lostFields,
  phoneKindOptions,
  trimToCapabilities,
} from '../src/editor/rules.ts';

test('Graph permite tres correos como máximo y sin etiqueta de correo', () => {
  const caps = graphCaps();
  assert.equal(canAddEmail(caps, 0), true);
  assert.equal(canAddEmail(caps, 2), true);
  assert.equal(canAddEmail(caps, 3), false);
  assert.equal(emailLabelAllowed(caps), false);
  assert.deepEqual(emailKindOptions(caps), []);
});

test('CardDAV no tiene límite de correos y sí etiquetas', () => {
  const caps = carddavCaps();
  assert.equal(canAddEmail(caps, 100), true);
  assert.equal(emailLabelAllowed(caps), true);
  assert.deepEqual(emailKindOptions(caps), ['home', 'work', 'other', 'custom']);
});

test('los tipos de teléfono salen de phoneKinds y customLabels', () => {
  const caps = graphCaps();
  assert.deepEqual(phoneKindOptions(caps), ['home', 'work', 'mobile', 'other']);
  assert.equal(defaultPhoneKind(caps), 'mobile');
  assert.deepEqual(phoneKindOptions(caps, 'custom'), ['home', 'work', 'mobile', 'other', 'custom']);
});

test('campos no guardados con valor se muestran preservados y no como editables', () => {
  const caps = graphCaps({ fields: ['givenName', 'familyName', 'emails'] });
  const result = editorFields(caps, fields({ givenName: 'Ana', nickname: 'Anita', notes: 'nota' }));
  assert.deepEqual(result.editable, ['givenName', 'familyName', 'emails']);
  assert.deepEqual(result.preserved, ['nickname', 'notes']);
});

test('al cambiar de libreta se avisa de los campos que se perderían', () => {
  const draft = fields({
    givenName: 'Ana',
    nickname: 'Anita',
    emails: [
      { value: 'a@example.com', kind: 'home', label: null },
      { value: 'b@example.com', kind: 'work', label: null },
      { value: 'c@example.com', kind: 'work', label: null },
      { value: 'd@example.com', kind: 'work', label: null },
    ],
  });
  const lost = lostFields(graphCaps({ fields: ['givenName', 'emails'] }), draft);
  assert.deepEqual(lost, ['nickname', 'emails']);
  const trimmed = trimToCapabilities(graphCaps({ fields: ['givenName', 'emails'] }), draft);
  assert.equal(trimmed.nickname, '');
  assert.equal(trimmed.emails.length, 3);
});
