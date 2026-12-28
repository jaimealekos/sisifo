import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { composeUrl, parseMailto } from '../src/mailto.ts';

const FULL = 'mailto:ana+compras@example.com?cc=luis@example.com&subject=Cita%20%26%20caf%C3%A9&body=Hola%0D%0AAdi%C3%B3s';

describe('parseMailto', () => {
  it('lee destinatario y campos, con el + literal y los saltos de línea del texto', () => {
    assert.deepEqual(parseMailto(FULL), {
      to: 'ana+compras@example.com',
      cc: 'luis@example.com',
      bcc: '',
      subject: 'Cita & café',
      body: 'Hola\r\nAdiós',
    });
  });

  it('suma el campo to al destinatario e ignora los campos ajenos', () => {
    const draft = parseMailto('MAILTO:ana@example.com?to=luis@example.com&attach=C:/secreto');
    assert.equal(draft?.to, 'ana@example.com,luis@example.com');
    assert.equal(Object.values(draft ?? {}).some((value) => value.includes('secreto')), false);
  });

  it('devuelve null con otro esquema o mal codificada', () => {
    assert.equal(parseMailto('https://example.com'), null);
    assert.equal(parseMailto('mailto:ana@example.com?subject=%ZZ'), null);
  });
});

describe('composeUrl', () => {
  const draft = parseMailto(FULL)!;

  it('rellena la redacción de cada proveedor sin que un campo se cuele en otro', () => {
    for (const [provider, subjectName, host] of [
      ['gmail', 'su', 'mail.google.com'],
      ['outlook', 'subject', 'outlook.live.com'],
      ['office', 'subject', 'outlook.office.com'],
      ['fastmail', 'subject', 'app.fastmail.com'],
    ] as const) {
      const url = new URL(composeUrl(provider, draft)!);
      assert.equal(url.hostname, host);
      assert.equal(url.searchParams.get('to'), draft.to);
      assert.equal(url.searchParams.get(subjectName), draft.subject);
      assert.equal(url.searchParams.get('body'), draft.body);
      assert.equal(url.searchParams.has('bcc'), false);
    }
  });

  it('Proton no tiene dirección de redacción', () => {
    assert.equal(composeUrl('proton', draft), null);
  });
});
