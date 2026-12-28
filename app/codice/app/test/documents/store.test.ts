import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Clock } from '@codice/core';
import { FileNotFoundError } from '@codice/core';
import { DocumentStore, NotTextError, SAVE_DELAY_MS, SAVE_RETRY_MS } from '../../src/documents/store.ts';
import type { DocumentEvent } from '../../src/documents/store.ts';
import { MemoryHost } from '../support/memory-host.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const enc = (text: string): Uint8Array => encoder.encode(text);
const dec = (data: Uint8Array): string => decoder.decode(data);

function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

interface Timer {
  at: number;
  fn: () => void;
}

class FakeClock implements Clock {
  private time = 0;
  private seq = 1;
  private readonly timers = new Map<number, Timer>();

  now(): number {
    return this.time;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.seq;
    this.seq += 1;
    this.timers.set(id, { at: this.time + ms, fn });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.timers.delete(handle as number);
  }

  async advance(ms: number): Promise<void> {
    const target = this.time + ms;
    for (;;) {
      let picked: number | null = null;
      let pickedAt = Number.POSITIVE_INFINITY;
      for (const [id, timer] of this.timers) {
        if (timer.at <= target && timer.at < pickedAt) {
          picked = id;
          pickedAt = timer.at;
        }
      }
      if (picked === null) break;
      const timer = this.timers.get(picked);
      this.timers.delete(picked);
      if (timer === undefined) continue;
      this.time = Math.max(this.time, timer.at);
      timer.fn();
      await tick();
    }
    this.time = target;
  }
}

function makeStore(files: Record<string, string | Uint8Array>, clock: FakeClock): { host: MemoryHost; store: DocumentStore } {
  const host = new MemoryHost(files, undefined, () => clock.now());
  return { host, store: new DocumentStore(host, clock) };
}

function spyWrites(host: MemoryHost): { count: number } {
  const spy = { count: 0 };
  const real = host.write.bind(host);
  host.write = (path, data) => {
    spy.count += 1;
    return real(path, data);
  };
  return spy;
}

function spyReads(host: MemoryHost): { count: number } {
  const spy = { count: 0 };
  const real = host.read.bind(host);
  host.read = (path) => {
    spy.count += 1;
    return real(path);
  };
  return spy;
}

function collect(store: DocumentStore): { events: DocumentEvent[]; types: () => string[] } {
  const events: DocumentEvent[] = [];
  store.on((event) => events.push(event));
  return { events, types: () => events.map((event) => event.type) };
}

describe('DocumentStore: guardado', () => {
  it('update tres veces en 100 ms produce una sola escritura 300 ms después de la última', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const writes = spyWrites(host);

    store.update('a.md', 'uno');
    await clock.advance(100);
    store.update('a.md', 'dos');
    await clock.advance(100);
    store.update('a.md', 'tres');
    await clock.advance(SAVE_DELAY_MS - 1);
    await tick();
    assert.equal(writes.count, 0);

    await clock.advance(1);
    await tick();
    assert.equal(writes.count, 1);
    assert.equal(dec(await host.read('a.md')), 'tres');
    assert.deepEqual(host.notifications, ['a.md']);
  });

  it('flush escribe al momento y cancela el temporizador; sin cambios no escribe', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const writes = spyWrites(host);

    await store.flush('a.md');
    assert.equal(writes.count, 0);

    store.update('a.md', 'nuevo');
    await store.flush('a.md');
    assert.equal(writes.count, 1);

    await clock.advance(SAVE_DELAY_MS + 10);
    await tick();
    assert.equal(writes.count, 1);
  });

  it('flush sin argumento escribe lo pendiente de todos los documentos', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'a', 'b.md': 'b' }, clock);
    await store.open('a.md');
    await store.open('b.md');
    store.update('a.md', 'A');
    store.update('b.md', 'B');
    await store.flush();
    assert.equal(dec(await host.read('a.md')), 'A');
    assert.equal(dec(await host.read('b.md')), 'B');
  });

  it('release con cambios pendientes escribe antes de olvidar; dos open y un release mantienen el documento', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    await store.open('a.md');

    store.update('a.md', 'nuevo');
    await store.release('a.md');
    assert.ok(store.get('a.md'));

    await store.release('a.md');
    assert.equal(store.get('a.md'), null);
    assert.equal(dec(await host.read('a.md')), 'nuevo');
  });

  it('una escritura fallida emite error con el mensaje y reintenta a los 5 s', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const events = collect(store);

    const real = host.write.bind(host);
    let fail = true;
    host.write = (path, data) => {
      if (fail) {
        fail = false;
        return Promise.reject(new Error('disco lleno'));
      }
      return real(path, data);
    };

    store.update('a.md', 'nuevo');
    await store.flush('a.md');
    assert.deepEqual(events.types(), ['error']);
    const first = events.events[0];
    assert.equal(first?.type, 'error');
    if (first?.type === 'error') {
      assert.equal(first.path, 'a.md');
      assert.match(first.message, /No se ha podido guardar «a\.md»: disco lleno\./);
      assert.match(first.message, /se reintentará en 5 s/);
    }

    await clock.advance(SAVE_RETRY_MS - 1);
    await tick();
    assert.equal(dec(await host.read('a.md')), 'inicial');

    await clock.advance(1);
    await tick();
    assert.equal(dec(await host.read('a.md')), 'nuevo');
  });

  it('update durante una escritura en curso: la segunda empieza al terminar la primera', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');

    const real = host.write.bind(host);
    let inFlight = 0;
    let maxConcurrent = 0;
    let writeCount = 0;
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let first = true;
    host.write = async (path, data) => {
      writeCount += 1;
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      if (first) {
        first = false;
        await gate;
      }
      const result = await real(path, data);
      inFlight -= 1;
      return result;
    };

    store.update('a.md', 'v1');
    await clock.advance(SAVE_DELAY_MS);
    await tick();
    store.update('a.md', 'v2');
    await clock.advance(SAVE_DELAY_MS);
    await tick();
    release();
    await tick();
    await tick();

    assert.equal(maxConcurrent, 1);
    assert.equal(writeCount, 2);
    assert.equal(dec(await host.read('a.md')), 'v2');
  });

  it('release con un update durante la escritura en vuelo guarda el último texto', { timeout: 2000 }, async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');

    const real = host.write.bind(host);
    let openGate = (): void => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let first = true;
    host.write = async (path, data) => {
      if (first) {
        first = false;
        // La escritura de release ya está en vuelo: el update llega en ese preciso instante.
        store.update('a.md', 'v2');
        await gate;
      }
      return real(path, data);
    };

    store.update('a.md', 'v1');
    const released = store.release('a.md');
    await tick();
    openGate();
    await released;
    await tick();

    assert.equal(dec(await host.read('a.md')), 'v2');
    assert.equal(store.get('a.md'), null);
  });

  it('release no se cuelga si el fichero se borra durante la escritura en vuelo', { timeout: 2000 }, async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();

    const real = host.write.bind(host);
    let openGate = (): void => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let first = true;
    host.write = async (path, data) => {
      if (first) {
        first = false;
        // Con la escritura de release en vuelo, llegan un update y el borrado externo.
        store.update('a.md', 'v2');
        host.emit({ type: 'file-deleted', path: 'a.md' });
        await gate;
      }
      return real(path, data);
    };

    store.update('a.md', 'v1');
    const released = store.release('a.md');
    await tick();
    openGate();
    await released;
    await tick();

    assert.equal(store.get('a.md'), null);
    assert.ok(events.types().includes('deleted'));
    detach();
  });

  it('open durante release: el documento se conserva y un update posterior llega al disco', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');

    const real = host.write.bind(host);
    let openGate = (): void => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let first = true;
    let reopened: Promise<unknown> = Promise.resolve();
    host.write = async (path, data) => {
      if (first) {
        first = false;
        // Alguien vuelve a abrir el documento mientras release está escribiendo.
        reopened = store.open('a.md');
        await gate;
      }
      return real(path, data);
    };

    store.update('a.md', 'v1');
    const released = store.release('a.md');
    await tick();
    openGate();
    await released;
    await reopened;

    assert.ok(store.get('a.md'));
    store.update('a.md', 'v2');
    await clock.advance(SAVE_DELAY_MS);
    await tick();
    assert.equal(dec(await host.read('a.md')), 'v2');
  });

  it('release con escritura fallida conserva el documento y reintenta', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const events = collect(store);

    const real = host.write.bind(host);
    let fail = true;
    host.write = (path, data) => {
      if (fail) {
        fail = false;
        return Promise.reject(new Error('disco lleno'));
      }
      return real(path, data);
    };

    store.update('a.md', 'nuevo');
    await store.release('a.md');

    assert.ok(store.get('a.md'));
    assert.deepEqual(events.types(), ['error']);

    await clock.advance(SAVE_RETRY_MS);
    await tick();
    assert.equal(dec(await host.read('a.md')), 'nuevo');
  });

  it('tras un reintento con éxito y sin referencias, el documento se olvida', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');

    const real = host.write.bind(host);
    let fail = true;
    host.write = (path, data) => {
      if (fail) {
        fail = false;
        return Promise.reject(new Error('disco lleno'));
      }
      return real(path, data);
    };

    store.update('a.md', 'nuevo');
    await store.release('a.md');
    assert.ok(store.get('a.md'));

    await clock.advance(SAVE_RETRY_MS);
    await tick();
    await tick();

    assert.equal(dec(await host.read('a.md')), 'nuevo');
    assert.equal(store.get('a.md'), null);
  });
});

describe('DocumentStore: cambios externos', () => {
  it('cambio externo con documento limpio actualiza el texto y emite external', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();

    await host.fs.write('a.md', enc('externo'));
    host.emit({ type: 'file-changed', path: 'a.md' });
    await tick();

    assert.equal(store.get('a.md')?.text, 'externo');
    assert.deepEqual(events.types(), ['external']);
    detach();
  });

  it('eco de la propia escritura: ningún evento', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();

    store.update('a.md', 'mio');
    await store.flush('a.md');
    host.emit({ type: 'external-change', path: 'a.md' });
    await tick();

    assert.deepEqual(events.types(), []);
    detach();
  });

  it('sucio + cambio externo en otra línea: fusión limpia, evento external y escritura posterior', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'l1\nl2\nl3' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();

    store.update('a.md', 'l1\nL2\nl3');
    await host.fs.write('a.md', enc('l1\nl2\nl3\nr4'));
    host.emit({ type: 'file-changed', path: 'a.md' });
    await tick();

    assert.equal(store.get('a.md')?.text, 'l1\nL2\nl3\nr4');
    assert.deepEqual(events.types(), ['external']);

    await clock.advance(SAVE_DELAY_MS);
    await tick();
    assert.equal(dec(await host.read('a.md')), 'l1\nL2\nl3\nr4');
    detach();
  });

  it('sucio + cambio externo en la misma línea: merge-conflict y texto local intacto', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'El gato come' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();

    store.update('a.md', 'El perro come');
    await host.fs.write('a.md', enc('El conejo come'));
    host.emit({ type: 'file-changed', path: 'a.md' });
    await tick();

    assert.equal(store.get('a.md')?.text, 'El perro come');
    assert.equal(store.get('a.md')?.dirty, true);
    assert.deepEqual(events.types(), ['merge-conflict']);
    detach();
  });

  it('file-moved cambia la ruta y emite moved; file-deleted cierra sin escribir', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'hola' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();
    const writes = spyWrites(host);

    store.update('a.md', 'editado');
    host.emit({ type: 'file-moved', from: 'a.md', to: 'b.md' });
    await tick();
    assert.equal(store.get('a.md'), null);
    assert.equal(store.get('b.md')?.text, 'editado');
    assert.deepEqual(events.types(), ['moved']);

    host.emit({ type: 'file-deleted', path: 'b.md' });
    await tick();
    assert.equal(store.get('b.md'), null);
    assert.deepEqual(events.types(), ['moved', 'deleted']);

    await clock.advance(SAVE_DELAY_MS * 2);
    await tick();
    assert.equal(writes.count, 0);
    assert.equal(await host.stat('b.md'), null);
    detach();
  });

  it('file-deleted con una escritura encolada no recrea el fichero', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const detach = store.attach();
    const writes = spyWrites(host);

    const real = host.write.bind(host);
    let openGate = (): void => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let first = true;
    host.write = async (path, data) => {
      if (first) {
        first = false;
        await gate;
      }
      return real(path, data);
    };

    store.update('a.md', 'v1');
    await clock.advance(SAVE_DELAY_MS);
    await tick();
    store.update('a.md', 'v2');
    const flushed = store.flush('a.md');
    host.emit({ type: 'file-deleted', path: 'a.md' });
    await tick();
    openGate();
    await flushed;
    await tick();

    assert.equal(writes.count, 1);
    assert.equal(store.get('a.md'), null);
    detach();
  });

  it('cambio externo mientras hay una escritura en vuelo no pierde la fusión', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'l1\nl2\nl3' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();

    const real = host.write.bind(host);
    let openGate = (): void => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let first = true;
    host.write = async (path, data) => {
      if (first) {
        first = false;
        await gate;
      }
      return real(path, data);
    };

    store.update('a.md', 'l1\nL2\nl3');
    await clock.advance(SAVE_DELAY_MS);
    await tick();

    await host.fs.write('a.md', enc('l1\nL2\nl3\nr4'));
    host.emit({ type: 'file-changed', path: 'a.md' });
    await tick();

    assert.deepEqual(events.types(), ['external']);
    assert.equal(store.get('a.md')?.text, 'l1\nL2\nl3\nr4');

    openGate();
    await tick();
    await tick();
    await clock.advance(SAVE_DELAY_MS);
    await tick();

    assert.equal(dec(await host.read('a.md')), 'l1\nL2\nl3\nr4');
    detach();
  });

  it('tras guardar, la fusión usa lastSaved como base', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'l1\nl2\nl3' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();

    store.update('a.md', 'l1\nL2\nl3');
    await store.flush('a.md');

    store.update('a.md', 'l1\nL2\nL3');
    await host.fs.write('a.md', enc('l1\nL2\nl3\nr4'));
    host.emit({ type: 'file-changed', path: 'a.md' });
    await tick();

    assert.equal(store.get('a.md')?.text, 'l1\nL2\nL3\nr4');
    assert.deepEqual(events.types(), ['external']);

    await clock.advance(SAVE_DELAY_MS);
    await tick();
    assert.equal(dec(await host.read('a.md')), 'l1\nL2\nL3\nr4');
    detach();
  });

  it('la fusión externa conserva el CRLF del texto local', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'l1\r\nl2\r\nl3' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();

    store.update('a.md', 'l1\r\nL2\r\nl3');
    await host.fs.write('a.md', enc('l1\r\nl2\r\nl3\r\nr4'));
    host.emit({ type: 'file-changed', path: 'a.md' });
    await tick();

    assert.equal(store.get('a.md')?.text, 'l1\r\nL2\r\nl3\r\nr4');
    assert.deepEqual(events.types(), ['external']);
    detach();
  });

  it('attach devuelve la función que desconecta', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();
    detach();

    await host.fs.write('a.md', enc('externo'));
    host.emit({ type: 'file-changed', path: 'a.md' });
    await tick();

    assert.deepEqual(events.types(), []);
    assert.equal(store.get('a.md')?.text, 'inicial');
  });
});

describe('DocumentStore: apertura', () => {
  it('open de un fichero inexistente propaga FileNotFoundError', async () => {
    const clock = new FakeClock();
    const { store } = makeStore({}, clock);
    await assert.rejects(store.open('no-existe.md'), FileNotFoundError);
  });

  it('open de un fichero que no decodifica como UTF-8 lanza NotTextError', async () => {
    const clock = new FakeClock();
    const { store } = makeStore({ 'imagen.png': new Uint8Array([0xff, 0xfe, 0x00]) }, clock);
    await assert.rejects(store.open('imagen.png'), NotTextError);
  });

  it('open concurrente de la misma ruta comparte un solo documento con dos referencias', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'uno' }, clock);
    const reads = spyReads(host);

    const [first, second] = await Promise.all([store.open('a.md'), store.open('a.md')]);
    assert.equal(first.text, 'uno');
    assert.equal(second.text, 'uno');
    assert.equal(reads.count, 1);

    await store.release('a.md');
    assert.ok(store.get('a.md'));
    await store.release('a.md');
    assert.equal(store.get('a.md'), null);
  });
});

describe('DocumentStore: coherencia de estado', () => {
  it('un cambio externo cuyo documento se cierra durante la lectura no aplica nada', async () => {
    const clock = new FakeClock();
    const { host, store } = makeStore({ 'a.md': 'inicial' }, clock);
    await store.open('a.md');
    const events = collect(store);
    const detach = store.attach();

    const real = host.read.bind(host);
    let openGate = (): void => {};
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let first = true;
    host.read = async (path) => {
      if (first) {
        first = false;
        await gate;
      }
      return real(path);
    };

    host.emit({ type: 'file-changed', path: 'a.md' });
    await tick();
    await store.release('a.md');
    openGate();
    await tick();
    await tick();

    assert.deepEqual(events.types(), []);
    assert.equal(store.get('a.md'), null);
    detach();
  });

  it('rename lanza un error explicativo si ya hay un documento abierto en el destino', async () => {
    const clock = new FakeClock();
    const { store } = makeStore({ 'a.md': 'a', 'b.md': 'b' }, clock);
    await store.open('a.md');
    await store.open('b.md');

    assert.throws(() => store.rename('a.md', 'b.md'), /ya hay un documento abierto en esa ruta/);
    assert.equal(store.get('a.md')?.text, 'a');
    assert.equal(store.get('b.md')?.text, 'b');
  });
});
