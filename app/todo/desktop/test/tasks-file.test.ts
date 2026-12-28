// Criterios de aceptación 2–5: lectura, escritura atómica, comprobación de carpeta y vigilancia
// de `<carpeta>/tareas.md`, con un vigilante falso para no depender del sistema de ficheros.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import {
  EMPTY_TASKS,
  TASKS_FILE,
  WATCH_DEBOUNCE_MS,
  checkFolder,
  readTasks,
  watchTasks,
  writeTasks,
} from '../src/host/tasks-file.ts';
import type { WatchFn, WatchListener } from '../src/host/tasks-file.ts';

async function tempDir(t: TestContext): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'todo-tasks-'));
  t.after(async () => {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return folder;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Silencia `console.error` durante la prueba (los caminos de error avisan a propósito). */
function silenceConsoleError(t: TestContext): void {
  const original = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = original;
  });
}

describe('readTasks', () => {
  it('crea el fichero con EMPTY_TASKS si no existe', async (t) => {
    const dir = await tempDir(t);
    assert.equal(await readTasks(dir), EMPTY_TASKS);
    assert.equal(await readFile(join(dir, TASKS_FILE), 'utf8'), EMPTY_TASKS);
  });

  it('devuelve el contenido existente sin tocarlo', async (t) => {
    const dir = await tempDir(t);
    const text = '# Tareas\n\n- [ ] una\n- [x] otra\n';
    await writeFile(join(dir, TASKS_FILE), text, 'utf8');
    assert.equal(await readTasks(dir), text);
  });
});

describe('writeTasks', () => {
  it('deja el contenido exacto y no deja tareas.md.todo-tmp', async (t) => {
    const dir = await tempDir(t);
    await writeTasks(dir, '# Tareas\n\n- [x] hecha\n');
    assert.equal(await readFile(join(dir, TASKS_FILE), 'utf8'), '# Tareas\n\n- [x] hecha\n');
    assert.deepEqual(await readdir(dir), [TASKS_FILE]);
  });
});

describe('checkFolder', () => {
  it('null en una carpeta existente', async (t) => {
    const dir = await tempDir(t);
    assert.equal(await checkFolder(dir), null);
  });

  it('mensaje en una ruta inexistente', async (t) => {
    const dir = await tempDir(t);
    const missing = join(dir, 'no-existe');
    silenceConsoleError(t);
    assert.match(await checkFolder(missing) ?? '', /no existe o no está disponible/);
  });

  it('mensaje cuando la ruta es un fichero', async (t) => {
    const dir = await tempDir(t);
    const file = join(dir, 'archivo.txt');
    await writeFile(file, 'hola', 'utf8');
    assert.match(await checkFolder(file) ?? '', /no existe o no está disponible/);
  });
});

describe('watchTasks', () => {
  interface FakeWatch {
    watch: WatchFn;
    emit(filename: string | null): void;
    closed(): boolean;
  }

  function fakeWatch(): FakeWatch {
    let listener: WatchListener | null = null;
    let closed = false;
    const watch: WatchFn = (_folder, onChange) => {
      listener = onChange;
      return {
        close: () => {
          closed = true;
        },
      };
    };
    return {
      watch,
      emit: (filename) => {
        if (!closed) listener?.('change', filename);
      },
      closed: () => closed,
    };
  }

  it('agrupa dos avisos de tareas.md en un solo onChange', async (t) => {
    const fake = fakeWatch();
    let calls = 0;
    const stop = watchTasks('carpeta', () => {
      calls += 1;
    }, fake.watch);
    t.after(stop);

    fake.emit(TASKS_FILE);
    fake.emit(TASKS_FILE);
    await sleep(WATCH_DEBOUNCE_MS + 120);
    assert.equal(calls, 1);
  });

  it('ignora los avisos de otro nombre', async (t) => {
    const fake = fakeWatch();
    let calls = 0;
    const stop = watchTasks('carpeta', () => {
      calls += 1;
    }, fake.watch);
    t.after(stop);

    fake.emit('otro.md');
    fake.emit(null);
    await sleep(WATCH_DEBOUNCE_MS + 120);
    assert.equal(calls, 0);
  });

  it('la función devuelta deja de vigilar', async (t) => {
    const fake = fakeWatch();
    let calls = 0;
    const stop = watchTasks('carpeta', () => {
      calls += 1;
    }, fake.watch);

    stop();
    assert.equal(fake.closed(), true);
    fake.emit(TASKS_FILE);
    await sleep(WATCH_DEBOUNCE_MS + 120);
    assert.equal(calls, 0);
  });
});
