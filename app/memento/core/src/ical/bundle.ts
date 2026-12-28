// División y unión de calendarios iCalendar.

import ICAL from 'ical.js';
import { isValidTimeZone } from '../time.ts';
import {
  type ICalComponent,
  baseCalendarProps,
  buildVtimezone,
  cloneComponent,
  findVtimezone,
  rootFromIcs,
  serialize,
  timeOf,
  tzidsOf,
} from './internal.ts';

function yearForTzid(root: ICalComponent): number {
  for (const vevent of root.getAllSubcomponents('vevent')) {
    const time = timeOf(vevent.getFirstProperty('dtstart'));
    if (time !== null && !time.isDate) return time.year;
  }
  return new Date().getUTCFullYear();
}

function vtimezoneFor(root: ICalComponent, tzid: string): ICalComponent | null {
  const found = findVtimezone(root, tzid);
  if (found !== null) return cloneComponent(found);
  if (!isValidTimeZone(tzid)) return null;
  return buildVtimezone(tzid, yearForTzid(root));
}

/** Resumen corto y estable de un texto (FNV-1a de 32 bits, con dos semillas). */
function digest(text: string): string {
  const FNV_PRIME = 0x01000193;
  return [0x811c9dc5, 0x9e3779b9]
    .map((seed) => {
      let hash = seed;
      for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), FNV_PRIME);
      return (hash >>> 0).toString(16).padStart(8, '0');
    })
    .join('');
}

/**
 * UID de un evento. A los que no lo traen se les pone uno sacado de su contenido, para no
 * fundirlos en uno solo y para que importar dos veces el mismo fichero no los duplique.
 */
function ensureUid(vevent: ICalComponent): string {
  const own = String(vevent.getFirstPropertyValue('uid') ?? '').trim();
  if (own !== '') return own;
  const content = vevent.toString().replace(/^DTSTAMP.*\r?\n/gm, '');
  const uid = `sin-uid-${digest(content)}@memento`;
  vevent.updatePropertyWithValue('uid', uid);
  return uid;
}

/** Divide un VCALENDAR en un texto por UID, cada uno con los VTIMEZONE que usa. */
export function splitCalendar(ics: string): Array<{ uid: string; ics: string }> {
  const root = rootFromIcs(ics, null);
  const groups = new Map<string, ICalComponent[]>();
  for (const vevent of root.getAllSubcomponents('vevent')) {
    const uid = ensureUid(vevent);
    const list = groups.get(uid);
    if (list === undefined) groups.set(uid, [vevent]);
    else list.push(vevent);
  }

  const result: Array<{ uid: string; ics: string }> = [];
  for (const [uid, events] of groups) {
    const shell = new ICAL.Component(['vcalendar', baseCalendarProps(), []]);
    const tzids = new Set<string>();
    for (const event of events) {
      for (const tzid of tzidsOf(event)) tzids.add(tzid);
    }
    for (const tzid of tzids) {
      const vtimezone = vtimezoneFor(root, tzid);
      if (vtimezone !== null) shell.addSubcomponent(vtimezone);
    }
    for (const event of events) shell.addSubcomponent(cloneComponent(event));
    result.push({ uid, ics: serialize(shell) });
  }
  return result;
}

/** Une recursos en un único VCALENDAR (un solo VTIMEZONE por TZID, X-WR-CALNAME = name). */
export function joinCalendar(resources: string[], name: string): string {
  const vtimezones = new Map<string, ICalComponent>();
  const events: ICalComponent[] = [];
  for (const text of resources) {
    const root = rootFromIcs(text, null);
    for (const vtimezone of root.getAllSubcomponents('vtimezone')) {
      const tzid = String(vtimezone.getFirstPropertyValue('tzid') ?? '');
      if (!vtimezones.has(tzid)) vtimezones.set(tzid, cloneComponent(vtimezone));
    }
    for (const tzid of tzidsOf(root)) {
      if (!vtimezones.has(tzid) && isValidTimeZone(tzid)) {
        vtimezones.set(tzid, buildVtimezone(tzid, yearForTzid(root)));
      }
    }
    for (const vevent of root.getAllSubcomponents('vevent')) events.push(cloneComponent(vevent));
  }

  const out = new ICAL.Component(['vcalendar', baseCalendarProps(name), []]);
  for (const vtimezone of vtimezones.values()) out.addSubcomponent(vtimezone);
  for (const event of events) out.addSubcomponent(event);
  return serialize(out);
}
