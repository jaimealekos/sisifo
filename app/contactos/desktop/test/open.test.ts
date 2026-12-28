// Búsqueda de la suite, `.vcf` abiertos desde Windows y datos de la demostración.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { emptyFields } from '@contactos/core';
import { Host } from '../src/host/host.ts';
import { seedDemoData } from '../src/seed-demo.ts';
import { makeEnv, tempDataDir } from './support.ts';

const CARD = (name: string): string => `BEGIN:VCARD\r\nVERSION:3.0\r\nN:;${name};;;\r\nFN:${name}\r\nEND:VCARD\r\n`;

test('demostración: doce personas, dos grupos, sin red y sin cambios por subir', async (t) => {
  const dataDir = await tempDataDir(t);
  await seedDemoData(dataDir);
  let requests = 0;
  const host = await Host.create(makeEnv(dataDir, {
    http: async () => {
      requests += 1;
      return { status: 500, headers: {}, body: '' };
    },
  }));
  t.after(() => host.stop());
  host.start();
  await host.api.syncNow();
  const before = await host.api.getSnapshot();
  assert.equal(before.contacts.length, 12);
  assert.equal(new Set(before.contacts.flatMap((contact) => contact.fields.groups)).size, 2);

  await host.api.createContact('demo-book', { ...emptyFields(), givenName: 'Nueva' });
  await host.api.syncNow();
  const after = await host.api.getSnapshot() as typeof before & { pendingCount: number };
  assert.equal(after.contacts.length, 13);
  assert.equal(after.pendingCount, 0);
  assert.ok(after.contacts.every((contact) => contact.pending === null));
  assert.equal(after.accounts[0]?.state, 'idle');
  assert.equal(requests, 0);
});

test('búsqueda: sin acentos, primero por nombre, con límite y solo en libretas visibles', async (t) => {
  const dataDir = await tempDataDir(t);
  await seedDemoData(dataDir);
  const host = await Host.create(makeEnv(dataDir));
  t.after(() => host.stop());
  assert.equal(host.search('inigo', 10)[0]?.title, 'Íñigo Salas');
  assert.equal(host.search('estudio', 10).length, 4);
  assert.equal(host.search('estudio', 2).length, 2);
  assert.deepEqual(host.search('  ', 10), []);

  await host.api.createContact('demo-book', { ...emptyFields(), givenName: 'Aarón', company: 'Sara e hijos' });
  assert.equal(host.search('sara', 10)[0]?.title, 'Sara Lozano');

  await host.api.setBookVisible('demo-book', false);
  assert.deepEqual(host.search('inigo', 10), []);
});

test('abrir: un resultado y dos .vcf esperan por orden; importar no repite y solo vale una vez', async (t) => {
  const dataDir = await tempDataDir(t);
  await seedDemoData(dataDir);
  const host = await Host.create(makeEnv(dataDir));
  t.after(() => host.stop());
  const first = join(dataDir, 'uno.vcf');
  const second = join(dataDir, 'dos.vcf');
  await writeFile(first, CARD('Olga') + CARD('Raúl'));
  await writeFile(second, CARD('Olga'));

  host.requestContact(host.search('inigo', 1)[0]!.id);
  await host.requestVcf(first);
  await host.requestVcf(second);
  assert.deepEqual(await host.api.takeOpenRequest(), { type: 'contact', bookId: 'demo-book', remoteId: 'demo-4' });
  const one = await host.api.takeOpenRequest();
  const two = await host.api.takeOpenRequest();
  assert.equal(await host.api.takeOpenRequest(), null);
  assert.ok(one?.type === 'vcf' && two?.type === 'vcf');
  assert.deepEqual([one.file, one.names, two.file], ['uno.vcf', ['Olga', 'Raúl'], 'dos.vcf']);

  assert.deepEqual(await host.api.importOpened(one.id, 'demo-book'), { added: 2, skipped: 0 });
  assert.deepEqual(await host.api.importOpened(two.id, 'demo-book'), { added: 0, skipped: 1 });
  await assert.rejects(host.api.importOpened(one.id, 'demo-book'), /ya se importó/);
});

test('abrir un .vcf vacío, ausente o sin ninguna cuenta: mensaje claro y nada en la cola', async (t) => {
  const dataDir = await tempDataDir(t);
  const host = await Host.create(makeEnv(dataDir));
  t.after(() => host.stop());
  const empty = join(dataDir, 'vacio.vcf');
  const full = join(dataDir, 'lleno.vcf');
  await writeFile(empty, 'esto no es una tarjeta');
  await writeFile(full, CARD('Olga'));
  await assert.rejects(host.requestVcf(empty), /no contiene contactos/);
  await assert.rejects(host.requestVcf(join(dataDir, 'nada.vcf')), /No se pudo leer/);
  await assert.rejects(host.requestVcf(full), /añade antes una cuenta/);
  assert.equal(await host.api.takeOpenRequest(), null);
});
