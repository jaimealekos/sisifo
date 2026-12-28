import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Outbox, type OutboxOp } from '../../src/store/index.ts';

type PutOp = Extract<OutboxOp, { kind: 'put' }>;
type DeleteOp = Extract<OutboxOp, { kind: 'delete' }>;

let sequence = 0;

const put = (over: Partial<PutOp> = {}): PutOp => ({
  id: `op-${(sequence += 1)}`,
  kind: 'put',
  calendarId: 'cal',
  href: 'a.ics',
  ics: 'ICS',
  baseEtag: null,
  title: 'Título',
  createdAt: 1,
  attempts: 0,
  lastError: null,
  force: false,
  ...over,
});

const del = (over: Partial<DeleteOp> = {}): DeleteOp => ({
  id: `op-${(sequence += 1)}`,
  kind: 'delete',
  calendarId: 'cal',
  href: 'a.ics',
  baseEtag: null,
  title: 'Título',
  createdAt: 1,
  attempts: 0,
  lastError: null,
  force: false,
  ...over,
});

const tempFile = async (): Promise<{ dir: string; file: string }> => {
  const dir = await mkdtemp(join(tmpdir(), 'memento-outbox-'));
  return { dir, file: join(dir, 'outbox.json') };
};

describe('Outbox', () => {
  it('5a. put + put: una sola put con el ics nuevo y el baseEtag de la primera', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      const first = put({ baseEtag: 'e0', ics: 'VIEJO' });
      await outbox.enqueue(first);
      await outbox.enqueue(put({ baseEtag: 'e1', ics: 'NUEVO' }));

      const ops = outbox.list();
      assert.equal(ops.length, 1);
      assert.equal(ops[0]!.id, first.id);
      assert.equal(ops[0]!.kind, 'put');
      assert.equal((ops[0] as PutOp).ics, 'NUEVO');
      assert.equal(ops[0]!.baseEtag, 'e0');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('5b. put de creación (baseEtag null) + delete: se anulan las dos', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      await outbox.enqueue(put({ baseEtag: null }));
      await outbox.enqueue(del());

      assert.equal(outbox.size(), 0);
      assert.equal(outbox.hasPending('cal', 'a.ics'), false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('5c. put con baseEtag + delete: una delete con el baseEtag de la put', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      await outbox.enqueue(put({ baseEtag: 'e0' }));
      await outbox.enqueue(del({ baseEtag: 'ignorado' }));

      const ops = outbox.list();
      assert.equal(ops.length, 1);
      assert.equal(ops[0]!.kind, 'delete');
      assert.equal(ops[0]!.baseEtag, 'e0');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('5d. delete + put: una put con el baseEtag de la delete (recreación)', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      await outbox.enqueue(del({ baseEtag: 'e0' }));
      await outbox.enqueue(put({ baseEtag: null, ics: 'RECREADO' }));

      const ops = outbox.list();
      assert.equal(ops.length, 1);
      assert.equal(ops[0]!.kind, 'put');
      assert.equal(ops[0]!.baseEtag, 'e0');
      assert.equal((ops[0] as PutOp).ics, 'RECREADO');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('5e. force es el OR de las dos operaciones fusionadas', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      await outbox.enqueue(put({ force: false }));
      await outbox.enqueue(put({ force: true }));
      assert.equal(outbox.list()[0]!.force, true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('5f. hasPending y size son coherentes y enqueue solo fusiona el mismo recurso', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      await outbox.enqueue(put({ calendarId: 'cal-1', href: 'a.ics' }));
      await outbox.enqueue(put({ calendarId: 'cal-2', href: 'a.ics' }));
      await outbox.enqueue(put({ calendarId: 'cal-1', href: 'b.ics' }));

      assert.equal(outbox.size(), 3);
      assert.equal(outbox.hasPending('cal-1', 'a.ics'), true);
      assert.equal(outbox.hasPending('cal-1', 'b.ics'), true);
      assert.equal(outbox.hasPending('cal-1', 'z.ics'), false);
      assert.equal(outbox.hasPending('cal-3', 'a.ics'), false);
      assert.equal(outbox.list('cal-1').length, 2);

      await outbox.remove(outbox.list('cal-2')[0]!.id);
      assert.equal(outbox.size(), 2);
      assert.equal(outbox.hasPending('cal-2', 'a.ics'), false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('6. al reabrir conserva el orden, attempts y lastError', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      await outbox.enqueue(put({ href: 'a.ics', createdAt: 1 }));
      await outbox.enqueue(put({ href: 'b.ics', createdAt: 2 }));
      await outbox.enqueue(put({ href: 'c.ics', createdAt: 3 }));
      await outbox.markFailed(outbox.list()[1]!.id, 'servidor caído');

      const reopened = await Outbox.open(file);
      const ops = reopened.list();
      assert.deepEqual(ops.map((op) => op.href), ['a.ics', 'b.ics', 'c.ics']);
      assert.equal(ops[1]!.attempts, 1);
      assert.equal(ops[1]!.lastError, 'servidor caído');
      assert.equal(ops[0]!.attempts, 0);
      assert.equal(ops[0]!.lastError, null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('remove y markFailed con un id desconocido no cambian la cola', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      await outbox.enqueue(put());
      await outbox.remove('no-existe');
      await outbox.markFailed('no-existe', 'x');
      assert.equal(outbox.size(), 1);
      assert.equal(outbox.list()[0]!.attempts, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('3b. una outbox dañada se aparta y arranca vacía', async () => {
    const { dir, file } = await tempFile();
    try {
      await writeFile(file, '{ esto no es json', 'utf8');
      const outbox = await Outbox.open(file);
      assert.equal(outbox.size(), 0);

      const names = await readdir(dir);
      assert.ok(names.some((name) => name.startsWith('outbox.json.corrupt-')));
      assert.ok(!names.includes('outbox.json'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('4. un JSON válido que no es array se aparta igual que uno inválido', async () => {
    const { dir, file } = await tempFile();
    try {
      await writeFile(file, JSON.stringify({ no: 'es un array' }), 'utf8');
      const outbox = await Outbox.open(file);
      assert.equal(outbox.size(), 0);

      const names = await readdir(dir);
      assert.ok(names.some((name) => name.startsWith('outbox.json.corrupt-')));
      assert.ok(!names.includes('outbox.json'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('avisa por consola de cuántas operaciones con formato inválido descarta', async () => {
    const { dir, file } = await tempFile();
    try {
      await writeFile(file, JSON.stringify([put(), { basura: true }, del()]), 'utf8');
      const messages: string[] = [];
      const original = console.error;
      console.error = (...args: unknown[]): void => {
        messages.push(args.map(String).join(' '));
      };
      try {
        const outbox = await Outbox.open(file);
        assert.equal(outbox.size(), 2);
      } finally {
        console.error = original;
      }
      assert.ok(messages.some((message) => /1 operación/.test(message)));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('la fusión se persiste: al reabrir queda una sola operación ya combinada', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      await outbox.enqueue(put({ baseEtag: 'e0', ics: 'VIEJO' }));
      await outbox.enqueue(put({ baseEtag: 'e1', ics: 'NUEVO' }));

      const reopened = await Outbox.open(file);
      const ops = reopened.list();
      assert.equal(ops.length, 1);
      assert.equal((ops[0] as PutOp).ics, 'NUEVO');
      assert.equal(ops[0]!.baseEtag, 'e0');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('8. al reabrir con dos ops de la misma clave, enqueue fusiona con la última', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      const first = put({ baseEtag: 'e0', ics: 'A' });
      await outbox.enqueue(first);
      outbox.beginSend(first.id);
      await outbox.enqueue(put({ baseEtag: 'e1', ics: 'A2' }));

      const reopened = await Outbox.open(file);
      assert.equal(reopened.list().length, 2);

      await reopened.enqueue(put({ baseEtag: 'e2', ics: 'A3' }));

      const ops = reopened.list();
      assert.equal(ops.length, 2);
      assert.equal((ops[0] as PutOp).ics, 'A');
      assert.equal((ops[1] as PutOp).ics, 'A3');
      assert.equal(ops[1]!.baseEtag, 'e1'); // conserva el baseEtag de la última, no el de la vieja
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('Outbox: envíos en vuelo', () => {
  it('7a. beginSend devuelve una copia y enqueue encola una op nueva detrás en vez de fusionar', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      const first = put({ baseEtag: 'e0', ics: 'VIEJO' });
      await outbox.enqueue(first);

      const sent = outbox.beginSend(first.id);
      assert.equal(sent.id, first.id);
      assert.notEqual(sent, outbox.list()[0]);

      await outbox.enqueue(put({ baseEtag: 'e0', ics: 'NUEVO' }));

      const ops = outbox.list();
      assert.equal(ops.length, 2);
      assert.equal(ops[0]!.id, first.id);
      assert.equal((ops[0] as PutOp).ics, 'VIEJO');
      assert.equal((ops[1] as PutOp).ics, 'NUEVO');

      // La copia no es la operación encolada: mutarla no altera la cola.
      (sent as PutOp).ics = 'MUTADO';
      assert.equal((outbox.list()[0] as PutOp).ics, 'VIEJO');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('7b. la marca de en vuelo no se persiste: al reabrir, enqueue vuelve a fusionar', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      const first = put({ baseEtag: 'e0', ics: 'VIEJO' });
      await outbox.enqueue(first);
      outbox.beginSend(first.id);

      const reopened = await Outbox.open(file);
      await reopened.enqueue(put({ baseEtag: 'e0', ics: 'NUEVO' }));

      const ops = reopened.list();
      assert.equal(ops.length, 1);
      assert.equal((ops[0] as PutOp).ics, 'NUEVO');
      assert.equal(ops[0]!.baseEtag, 'e0');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('7c. completeSend quita la op y pone el etag nuevo en una put siguiente (pasa a actualización)', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      const created = put({ baseEtag: null, ics: 'CREADO' });
      await outbox.enqueue(created);
      outbox.beginSend(created.id);
      await outbox.enqueue(put({ baseEtag: null, ics: 'EDITADO' }));

      await outbox.completeSend(created.id, 'e9');

      const ops = outbox.list();
      assert.equal(ops.length, 1);
      assert.equal(ops[0]!.kind, 'put');
      assert.equal(ops[0]!.baseEtag, 'e9');
      assert.equal((ops[0] as PutOp).ics, 'EDITADO');

      const reopened = await Outbox.open(file);
      assert.equal(reopened.list()[0]!.baseEtag, 'e9');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('7c-bis. completeSend pone el etag en un delete siguiente (borra lo recién creado)', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      const created = put({ baseEtag: null, ics: 'CREADO' });
      await outbox.enqueue(created);
      outbox.beginSend(created.id);
      await outbox.enqueue(del({ baseEtag: null }));

      await outbox.completeSend(created.id, 'e9');

      const ops = outbox.list();
      assert.equal(ops.length, 1);
      assert.equal(ops[0]!.kind, 'delete');
      assert.equal(ops[0]!.baseEtag, 'e9');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('7d. abortSend quita la marca y fusiona con la op siguiente como siempre', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      const first = put({ baseEtag: 'e0', ics: 'VIEJO' });
      await outbox.enqueue(first);
      outbox.beginSend(first.id);
      await outbox.enqueue(put({ baseEtag: 'e0', ics: 'NUEVO' }));

      await outbox.abortSend(first.id);

      const ops = outbox.list();
      assert.equal(ops.length, 1);
      assert.equal((ops[0] as PutOp).ics, 'NUEVO');
      assert.equal(ops[0]!.baseEtag, 'e0');

      // Sin marca de en vuelo, un nuevo enqueue vuelve a fusionar.
      await outbox.enqueue(put({ baseEtag: 'e0', ics: 'ÚLTIMO' }));
      assert.equal(outbox.size(), 1);
      assert.equal((outbox.list()[0] as PutOp).ics, 'ÚLTIMO');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('7e. dropSend quita la op sin propagar ningún etag a la siguiente', async () => {
    const { dir, file } = await tempFile();
    try {
      const outbox = await Outbox.open(file);
      const sent = put({ baseEtag: 'e0', ics: 'A' });
      await outbox.enqueue(sent);
      outbox.beginSend(sent.id);
      await outbox.enqueue(del({ baseEtag: 'e5' }));

      await outbox.dropSend(sent.id);

      const ops = outbox.list();
      assert.equal(ops.length, 1);
      assert.equal(ops[0]!.kind, 'delete');
      assert.equal(ops[0]!.baseEtag, 'e5');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
