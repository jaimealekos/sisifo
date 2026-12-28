// Criterio 8: fotos en el primer dibujo, iniciales si falla y solo ids nuevos después.

import './support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.tsx';
import { contact, makeApi, snapshot } from './support.ts';

afterEach(() => {
  cleanup();
  delete window.contactos;
});

const PHOTO_1 = 'data:image/png;base64,AAAA';
const PHOTO_2 = 'data:image/png;base64,BBBB';

test('criterio 8: el primer dibujo espera a las fotos y ya muestra <img> sin iniciales', async () => {
  const fake = makeApi(snapshot({
    contacts: [contact('book1', 'c1', { givenName: 'Ana', familyName: 'Gómez' }, { photo: 'p1' })],
  }));
  window.contactos = fake.api;
  const calls: string[][] = [];
  let resolvePhotos!: (value: Record<string, string>) => void;
  fake.api.getPhotos = (ids) => {
    calls.push([...ids]);
    return new Promise((resolve) => {
      resolvePhotos = resolve;
    });
  };
  render(<App />);
  await act(async () => {});

  assert.equal(screen.queryByRole('option', { name: /Ana Gómez/ }), null);
  assert.equal(screen.queryByText('AG'), null, 'no debe pintar iniciales antes de las fotos');
  await act(async () => {
    resolvePhotos({ p1: PHOTO_1 });
  });

  const option = await screen.findByRole('option', { name: /Ana Gómez/ });
  const img = option.querySelector('img');
  assert.ok(img !== null, 'el primer dibujo con contactos ya tiene <img>');
  assert.equal(img.getAttribute('src'), PHOTO_1);
  assert.equal(img.getAttribute('decoding'), 'sync');
  assert.equal(option.querySelector('.avatar:not(.avatar-photo)'), null);
  assert.deepEqual(calls, [['p1']]);
});

test('criterio 8: si getPhotos falla, el primer dibujo sale con iniciales', async () => {
  const fake = makeApi(snapshot({
    contacts: [contact('book1', 'c1', { givenName: 'Ana', familyName: 'Gómez' }, { photo: 'p1' })],
  }));
  window.contactos = fake.api;
  const calls: string[][] = [];
  fake.api.getPhotos = async (ids) => {
    calls.push([...ids]);
    throw new Error('sin fotos');
  };
  render(<App />);

  const option = await screen.findByRole('option', { name: /Ana Gómez/ });
  assert.equal(option.querySelector('img'), null);
  assert.equal(option.querySelector('.avatar')?.textContent, 'AG');
  assert.deepEqual(calls, [['p1']]);

  fake.api.getPhotos = async (ids) => {
    calls.push([...ids]);
    return { p1: PHOTO_1 };
  };
  await act(async () => {
    fake.emitSnapshot(snapshot({
      contacts: [contact('book1', 'c1', { givenName: 'Ana', familyName: 'Gómez' }, { photo: 'p1' })],
    }));
  });
  assert.deepEqual(calls, [['p1'], ['p1']], 'el siguiente snapshot vuelve a pedirlas');
  assert.equal(screen.getByRole('option', { name: /Ana Gómez/ }).querySelector('img')?.getAttribute('src'), PHOTO_1);
});

test('criterio 8: los siguientes snapshots pintan al momento y piden solo los ids nuevos', async () => {
  const fake = makeApi(snapshot({
    contacts: [contact('book1', 'c1', { givenName: 'Ana', familyName: 'Gómez' }, { photo: 'p1' })],
  }));
  fake.setPhoto('p1', PHOTO_1);
  window.contactos = fake.api;
  render(<App />);
  const first = await screen.findByRole('option', { name: /Ana Gómez/ });
  assert.equal(first.querySelector('img')?.getAttribute('src'), PHOTO_1);
  assert.deepEqual(fake.photoCalls, [['p1']]);

  const calls: string[][] = [];
  let resolvePhotos!: (value: Record<string, string>) => void;
  fake.api.getPhotos = (ids) => {
    calls.push([...ids]);
    return new Promise((resolve) => {
      resolvePhotos = resolve;
    });
  };
  act(() => {
    fake.emitSnapshot(snapshot({
      contacts: [
        contact('book1', 'c1', { givenName: 'Ana', familyName: 'Gómez' }, { photo: 'p1' }),
        contact('book1', 'c2', { givenName: 'Bea', familyName: 'Ruiz' }, { photo: 'p2' }),
      ],
    }));
  });

  assert.ok(screen.getByRole('option', { name: /Bea Ruiz/ }), 'se pinta al momento sin esperar a getPhotos');
  assert.deepEqual(calls, [['p2']], 'solo se pide el identificador nuevo');

  await act(async () => {
    resolvePhotos({ p2: PHOTO_2 });
  });
  await waitFor(() => {
    const second = screen.getByRole('option', { name: /Bea Ruiz/ });
    assert.equal(second.querySelector('img')?.getAttribute('src'), PHOTO_2);
  });
});
