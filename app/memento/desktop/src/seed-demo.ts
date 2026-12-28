// Datos de ejemplo de Memento para la demostración de Sísifo: dos calendarios locales
// con citas relativas a hoy, una repetida y una de todo el día. No sale a la red.

import { join } from 'node:path';
import {
  addDays,
  createIcs,
  startOfDay,
  systemTimeZone,
  zonedParts,
  zonedToUtc,
} from '@memento/core';
import type { CalendarConfig, EventDraft } from '@memento/core';
import { CacheStore, newResourceHref } from '@memento/core/node';
import { DEFAULT_WINDOW, SettingsStore, defaultSettings } from './host/settings-store.ts';
import { t } from './i18n/index.ts';

const PERSONAL_ID = 'demo-personal';
const WORK_ID = 'demo-work';
const HOUR_MS = 3_600_000;

export async function seedDemoData(dataDir: string, now: number): Promise<void> {
  const tz = systemTimeZone();
  const dayStart = startOfDay(now, tz);
  const stamp = dayStart;

  const dayAt = (offset: number, hour: number, minute: number): number => {
    const p = zonedParts(addDays(dayStart, offset, tz), tz);
    return zonedToUtc({ year: p.year, month: p.month, day: p.day, hour, minute }, tz);
  };
  const allDayAt = (offset: number): number => startOfDay(addDays(dayStart, offset, tz), tz);
  const draft = (
    calendarId: string,
    title: string,
    start: number,
    end: number,
    extra: Partial<EventDraft> = {},
  ): EventDraft => ({
    calendarId,
    title,
    allDay: false,
    start,
    end,
    timezone: tz,
    location: '',
    description: '',
    status: 'confirmed',
    alarms: [],
    recurrence: null,
    ...extra,
  });

  const personal: CalendarConfig = {
    id: PERSONAL_ID,
    accountId: null,
    kind: 'caldav',
    url: 'https://example.com/demo/casa/',
    name: t('Casa'),
    color: '#14d962',
    group: 'mine',
    readOnly: false,
    hidden: false,
    order: 0,
    highlighted: false,
    localOverrides: [],
  };
  const work: CalendarConfig = {
    id: WORK_ID,
    accountId: null,
    kind: 'caldav',
    url: 'https://example.com/demo/trabajo/',
    name: t('Trabajo'),
    color: '#005de0',
    group: 'mine',
    readOnly: false,
    hidden: false,
    order: 1,
    highlighted: false,
    localOverrides: [],
  };

  const events: Array<{ calendar: CalendarConfig; uid: string; draft: EventDraft }> = [
    {
      calendar: personal,
      uid: 'demo-personal-1@example.com',
      draft: draft(PERSONAL_ID, t('Dentista'), dayAt(1, 10, 0), dayAt(1, 11, 0), {
        location: t('Clínica Dental Sonrisa'),
      }),
    },
    {
      calendar: personal,
      uid: 'demo-personal-2@example.com',
      draft: draft(PERSONAL_ID, t('Comida con Ana'), dayAt(4, 14, 0), dayAt(4, 15, 30), {
        location: t('Cafetería Central'),
        description: t('Confirmar con ana.perez@example.com'),
      }),
    },
    {
      calendar: personal,
      uid: 'demo-personal-3@example.com',
      draft: draft(PERSONAL_ID, t('Cena con amigos'), dayAt(9, 21, 0), dayAt(9, 23, 0), {
        location: t('Restaurante El Faro'),
      }),
    },
    {
      calendar: personal,
      uid: 'demo-personal-4@example.com',
      draft: draft(PERSONAL_ID, t('Cumpleaños de Luis'), allDayAt(12), addDays(allDayAt(12), 1, tz), {
        allDay: true,
      }),
    },
    {
      calendar: work,
      uid: 'demo-work-1@example.com',
      draft: draft(WORK_ID, t('Reunión de equipo'), dayAt(2, 9, 0), dayAt(2, 10, 0), {
        location: t('Sala 1'),
        recurrence: {
          freq: 'WEEKLY',
          interval: 1,
          byDay: [],
          byMonthDay: null,
          bySetPos: null,
          until: null,
          count: 3,
          raw: null,
        },
      }),
    },
    {
      calendar: work,
      uid: 'demo-work-2@example.com',
      draft: draft(WORK_ID, t('Revisión del proyecto'), dayAt(3, 11, 0), dayAt(3, 12, 0), {
        description: t('Con el equipo de plataforma'),
      }),
    },
    {
      calendar: work,
      uid: 'demo-work-3@example.com',
      draft: draft(WORK_ID, t('Presentación al cliente'), dayAt(7, 16, 0), dayAt(7, 17, 0), {
        location: t('Sala 2'),
      }),
    },
    {
      calendar: work,
      uid: 'demo-work-4@example.com',
      draft: draft(WORK_ID, t('Taller de diseño'), dayAt(14, 9, 30), dayAt(14, 12, 30), {
        location: t('Sala 3'),
      }),
    },
    {
      calendar: work,
      uid: 'demo-work-5@example.com',
      draft: draft(WORK_ID, t('Entrega del informe'), dayAt(19, 17, 0), dayAt(19, 17, 0) + HOUR_MS, {
        description: t('Enviar a direccion@example.com'),
      }),
    },
  ];

  const settings = {
    ...defaultSettings(),
    defaultCalendarId: personal.id,
    startWithWindows: false,
  };
  const store = new SettingsStore(join(dataDir, 'settings.json'));
  await store.save({
    settings,
    accounts: [],
    calendars: [personal, work],
    window: { ...DEFAULT_WINDOW },
  });

  const cache = await CacheStore.open(join(dataDir, 'cache'));
  for (const event of events) {
    const ics = createIcs(event.draft, event.uid, stamp);
    await cache.putResource(event.calendar.id, {
      href: newResourceHref(event.calendar, event.uid),
      etag: 'demo',
      ics,
    });
  }
}
