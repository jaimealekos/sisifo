// Utilidades de fecha con zona horaria basadas en Intl. Sin dependencias.
// Los instantes son milisegundos desde época; las zonas son nombres IANA.

const DAY_MS = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();
const zoneValidity = new Map<string, boolean>();

/** Un nombre IANA lleva «/» (p. ej. 'Europe/Madrid'), o es 'UTC' o 'Etc/…'. Un desfase como '+01:00' no lo es. */
function looksLikeIana(tz: string): boolean {
  if (typeof tz !== 'string') return false;
  return tz === 'UTC' || tz.startsWith('Etc/') || tz.includes('/');
}

// Un acierto de caché no vuelve a validar: la zona ya se comprobó al construir el formatter.
function formatterFor(tz: string): Intl.DateTimeFormat {
  const cached = formatters.get(tz);
  if (cached !== undefined) return cached;
  if (!looksLikeIana(tz) || tz.trim() === '') {
    throw new RangeError(`Zona horaria desconocida: "${tz}".`);
  }
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    // Intl lanza RangeError para zonas IANA desconocidas: se cambia por el mensaje del contrato.
    throw new RangeError(`Zona horaria desconocida: "${tz}".`);
  }
  formatters.set(tz, formatter);
  zoneValidity.set(tz, true);
  return formatter;
}

export function isValidTimeZone(tz: string): boolean {
  if (!looksLikeIana(tz) || tz.trim() === '') return false;
  const cached = zoneValidity.get(tz);
  if (cached !== undefined) return cached;
  try {
    formatterFor(tz);
    return true;
  } catch {
    zoneValidity.set(tz, false);
    return false;
  }
}

export function systemTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function zonedParts(
  t: number,
  tz: string,
): { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number } {
  formatterFor(tz);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of formatterFor(tz).formatToParts(new Date(t))) {
    switch (part.type) {
      case 'year': year = Number(part.value); break;
      case 'month': month = Number(part.value); break;
      case 'day': day = Number(part.value); break;
      case 'hour': hour = Number(part.value); break;
      case 'minute': minute = Number(part.value); break;
      case 'second': second = Number(part.value); break;
      default: break;
    }
  }
  // 0 = domingo en Date; el contrato usa 1 = lunes … 7 = domingo.
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const weekday = dow === 0 ? 7 : dow;
  return { year, month, day, hour, minute, second, weekday };
}

/** Desfase de la zona en milisegundos (positivo al este de UTC) en el instante dado. */
function offsetMs(utc: number, tz: string): number {
  const p = zonedParts(utc, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utc / 1000) * 1000;
}

function partsMatch(
  utc: number,
  expected: { year: number; month: number; day: number; hour: number; minute: number; second: number },
  tz: string,
): boolean {
  const p = zonedParts(utc, tz);
  return p.year === expected.year && p.month === expected.month && p.day === expected.day
    && p.hour === expected.hour && p.minute === expected.minute && p.second === expected.second;
}

export function zonedToUtc(
  p: { year: number; month: number; day: number; hour?: number; minute?: number; second?: number },
  tz: string,
): number {
  const hour = p.hour ?? 0;
  const minute = p.minute ?? 0;
  const second = p.second ?? 0;
  const expected = { year: p.year, month: p.month, day: p.day, hour, minute, second };
  const local = Date.UTC(p.year, p.month - 1, p.day, hour, minute, second);
  // Con transición de horario hay dos candidatos posibles. Se eligen los desfases
  // del día anterior y posterior para hallarlos en un único paso.
  const before = offsetMs(local - DAY_MS, tz);
  const after = offsetMs(local + DAY_MS, tz);
  const candidateBefore = local - before;
  // Sin transición en la ventana, el único candidato es correcto: atajo barato.
  if (before === after) return candidateBefore;
  const candidateAfter = local - after;
  const matchesBefore = partsMatch(candidateBefore, expected, tz);
  const matchesAfter = partsMatch(candidateAfter, expected, tz);
  // Hora repetida (cambio a invierno): la primera ocurrencia es la de menor UTC.
  if (matchesBefore && matchesAfter) return Math.min(candidateBefore, candidateAfter);
  if (matchesBefore) return candidateBefore;
  if (matchesAfter) return candidateAfter;
  // Hora inexistente (cambio a verano): se desplaza hacia delante con el menor desfase.
  return local - Math.min(before, after);
}

export function startOfDay(t: number, tz: string): number {
  const p = zonedParts(t, tz);
  return zonedToUtc({ year: p.year, month: p.month, day: p.day }, tz);
}

// Conserva la hora local aunque cambie el horario de verano. `addDays(t, 0)` reconstruye el instante
// a partir de la hora local: en una hora repetida (cambio a invierno) devuelve la primera ocurrencia.
export function addDays(t: number, n: number, tz: string): number {
  const p = zonedParts(t, tz);
  const shifted = new Date(Date.UTC(p.year, p.month - 1, p.day + n, p.hour, p.minute, p.second));
  return zonedToUtc({
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  }, tz);
}

export function addMonths(t: number, n: number, tz: string): number {
  const p = zonedParts(t, tz);
  const total = p.month - 1 + n;
  const year = p.year + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(p.day, lastDay);
  return zonedToUtc({ year, month: month + 1, day, hour: p.hour, minute: p.minute, second: p.second }, tz);
}

export function startOfWeek(t: number, tz: string): number {
  const p = zonedParts(t, tz);
  const monday = new Date(Date.UTC(p.year, p.month - 1, p.day - (p.weekday - 1)));
  return zonedToUtc({ year: monday.getUTCFullYear(), month: monday.getUTCMonth() + 1, day: monday.getUTCDate() }, tz);
}

export function startOfMonth(t: number, tz: string): number {
  const p = zonedParts(t, tz);
  return zonedToUtc({ year: p.year, month: p.month, day: 1 }, tz);
}

export function dayKey(t: number, tz: string): string {
  const p = zonedParts(t, tz);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${String(p.year).padStart(4, '0')}-${pad(p.month)}-${pad(p.day)}`;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const lastDay = daysInMonth[month - 1] ?? 0;
  return day <= lastDay;
}

export function fromDayKey(key: string, tz: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  const year = match === null ? 0 : Number(match[1]);
  const month = match === null ? 0 : Number(match[2]);
  const day = match === null ? 0 : Number(match[3]);
  if (match === null || !isRealDate(year, month, day)) {
    throw new RangeError(`Fecha no válida: "${key}". Formato esperado AAAA-MM-DD.`);
  }
  return zonedToUtc({ year, month, day }, tz);
}

export function isoWeek(t: number, tz: string): number {
  const p = zonedParts(t, tz);
  const date = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const day = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
  // El jueves de esa semana determina el año y la semana ISO.
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
}
