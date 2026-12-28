// Datos de ejemplo de To-do para la demostración de Sísifo: tres listas con una tarea urgente,
// tareas hechas y una tarea con roca; fechas relativas a hoy en `ages.json`. No sale a la red.

import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ROCK_DAYS, localDate, serializeLists } from '@todo/core';
import type { TodoList } from '@todo/core';
import { AGES_FILE, AgesStore } from './host/ages-store.ts';
import { DEFAULT_WINDOW, SettingsStore, defaultSettings } from './host/settings-store.ts';
import { writeTasks } from './host/tasks-file.ts';
import { t } from './i18n/index.ts';

const DEMO_FOLDER = 'tareas';
const ROCK_TASK_ID = 'demo-rock';

function dateDaysBefore(now: number, days: number): string {
  const date = new Date(now);
  date.setDate(date.getDate() - days);
  return localDate(date);
}

export async function seedDemoData(dataDir: string, now: number): Promise<void> {
  const folder = join(dataDir, DEMO_FOLDER);
  await mkdir(folder, { recursive: true });

  const rockText = t('Revisar el plan del trimestre');
  const lists: TodoList[] = [
    {
      id: 'demo-home',
      title: t('Casa'),
      tasks: [
        { id: 'demo-home-1', text: t('Comprar pan'), done: false, urgent: true },
        { id: 'demo-home-2', text: t('Llamar a Ana'), done: false, urgent: false },
      ],
    },
    {
      id: 'demo-work',
      title: t('Trabajo'),
      tasks: [
        { id: 'demo-work-1', text: t('Preparar la reunión'), done: false, urgent: false },
        { id: 'demo-work-2', text: t('Enviar el informe'), done: true, urgent: false },
        { id: 'demo-work-3', text: t('Actualizar la agenda'), done: false, urgent: false },
      ],
    },
    {
      id: 'demo-project',
      title: t('Proyecto'),
      tasks: [{ id: ROCK_TASK_ID, text: rockText, done: false, urgent: false }],
    },
  ];

  await writeTasks(folder, serializeLists(lists));

  const today = localDate(new Date(now));
  const since: Record<string, string> = {};
  for (const list of lists) {
    for (const task of list.tasks) {
      if (!task.done && !Object.hasOwn(since, task.text)) since[task.text] = today;
    }
  }
  since[rockText] = dateDaysBefore(now, ROCK_DAYS);
  await new AgesStore(join(dataDir, AGES_FILE)).save(folder, since);

  const store = new SettingsStore(join(dataDir, 'settings.json'));
  await store.save({
    folder,
    settings: { ...defaultSettings(), startWithWindows: false },
    window: { ...DEFAULT_WINDOW },
  });
}
