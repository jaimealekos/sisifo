// Escritura y modificación de tarjetas vCard 2.1, 3.0 y 4.0.

import type { ContactFields, Labeled, LabelKind, PartialDate, PostalAddress } from '../model.ts';
import { changedFields, visibleName } from '../person.ts';
import {
  cardBody,
  decodeTextValue,
  encodeQuotedPrintable,
  escapeText,
  foldContentLine,
  isLatin1,
  isQuotedPrintable,
  paramFirst,
  paramValues,
  parseContentLine,
  parseEntries,
  rawComponents,
  splitContentLine,
  splitOutsideQuotes,
  splitUnescaped,
  unquote,
  type Entry,
  type ParsedLine,
} from './lines.ts';
import { collectLabels, readAddress, readLabeled } from './read.ts';

/** Tarjeta en edición: las líneas se identifican por objeto. */
interface Draft {
  entries: Entry[];
  /** Líneas de tarjetas anidadas, que no son del contacto. */
  foreign: Set<Entry>;
  end: Entry;
  eol: string;
  version: string;
}

/** Componente de un valor: con `text` se codifica de nuevo; sin él se conserva crudo. */
interface Part {
  raw: string;
  text: string | null;
}

/** Líneas que solo acompañan a otra de su grupo. */
const COMPANIONS = new Set(['X-ABLABEL', 'X-ABADR']);
const TYPE_BY_KIND: Partial<Record<LabelKind, string>> = { home: 'HOME', work: 'WORK', mobile: 'CELL' };
const KIND_TYPES = new Set(Object.values(TYPE_BY_KIND));

function isV21(version: string): boolean {
  return version.startsWith('2.1');
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function formatBirthday(birthday: PartialDate, version: string): string {
  const month = pad(birthday.month, 2);
  const day = pad(birthday.day, 2);
  const dash = version.startsWith('4') ? '' : '-';
  if (birthday.year === null) return `--${month}${dash}${day}`;
  return `${pad(birthday.year, 4)}${dash}${month}${dash}${day}`;
}

// --- Líneas nuevas ---

function canonicalHead(name: string, version: string, extra = ''): string {
  const base = `${name}${extra}`;
  return isV21(version) ? `${base};CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE` : base;
}

function encodeValue(text: string, version: string): string {
  return isV21(version) ? encodeQuotedPrintable(text) : escapeText(text);
}

function typeParam(kind: LabelKind): string {
  const type = TYPE_BY_KIND[kind];
  return type === undefined ? '' : `;TYPE=${type}`;
}

function labelLine(group: string, label: string | null, version: string): string {
  return `${canonicalHead(`${group}.X-ABLabel`, version)}:${encodeValue(label ?? '', version)}`;
}

function newItemLines(
  name: string,
  item: Labeled | PostalAddress,
  value: string,
  allocate: () => string,
  version: string,
): string[] {
  if (item.kind !== 'custom') return [`${canonicalHead(name, version, typeParam(item.kind))}:${value}`];
  const group = allocate();
  return [`${canonicalHead(`${group}.${name}`, version)}:${value}`, labelLine(group, item.label, version)];
}

function newLabeledLines(name: string, item: Labeled, allocate: () => string, version: string): string[] {
  return newItemLines(name, item, encodeValue(item.value, version), allocate, version);
}

function newAddressLines(item: PostalAddress, allocate: () => string, version: string): string[] {
  const parts = ['', '', item.street, item.city, item.region, item.postalCode, item.country];
  const value = parts.map((part) => encodeValue(part, version)).join(';');
  return newItemLines('ADR', item, value, allocate, version);
}

/** Crea una tarjeta vCard 3.0 nueva. */
export function createCard(uid: string, fields: ContactFields): string {
  let next = 1;
  const allocate = (): string => `item${next++}`;
  const version = '3.0';
  const lines: string[] = [];
  lines.push('BEGIN:VCARD');
  lines.push('VERSION:3.0');
  lines.push(`UID:${escapeText(uid)}`);

  const fn = visibleName(fields) || 'Sin nombre'; // sin traducir: va dentro de la tarjeta
  lines.push(`FN:${escapeText(fn)}`);
  lines.push(`N:${escapeText(fields.familyName)};${escapeText(fields.givenName)};;;`);

  if (fields.nickname !== '') lines.push(`NICKNAME:${escapeText(fields.nickname)}`);
  if (fields.company !== '' || fields.department !== '') {
    lines.push(`ORG:${escapeText(fields.company)};${escapeText(fields.department)}`);
  }
  if (fields.jobTitle !== '') lines.push(`TITLE:${escapeText(fields.jobTitle)}`);
  for (const email of fields.emails) lines.push(...newLabeledLines('EMAIL', email, allocate, version));
  for (const phone of fields.phones) lines.push(...newLabeledLines('TEL', phone, allocate, version));
  for (const url of fields.urls) lines.push(...newLabeledLines('URL', url, allocate, version));
  for (const address of fields.addresses) lines.push(...newAddressLines(address, allocate, version));
  if (fields.birthday !== null) lines.push(`BDAY:${formatBirthday(fields.birthday, version)}`);
  if (fields.notes !== '') lines.push(`NOTE:${escapeText(fields.notes)}`);
  if (fields.groups.length > 0) lines.push(`CATEGORIES:${fields.groups.map(escapeText).join(',')}`);
  lines.push('END:VCARD');

  return lines.map((line) => foldContentLine(line, '\r\n')).join('\r\n') + '\r\n';
}

// --- Cabeceras ---

function headOf(entry: Entry): string {
  return splitContentLine(entry.logical)!.head;
}

function setGroup(head: string, group: string | null): string {
  const [name = '', ...params] = splitOutsideQuotes(head, ';');
  const bare = name.slice(name.indexOf('.') + 1);
  return [group === null ? bare : `${group}.${bare}`, ...params].join(';');
}

/** Cambia la codificación declarada a UTF-8 con quoted-printable. */
function utf8Head(head: string): string {
  const [name = '', ...params] = splitOutsideQuotes(head, ';');
  const kept = params.filter((param) => !/^\s*((CHARSET|ENCODING)\s*=|(QUOTED-PRINTABLE|8BIT|7BIT)\s*$)/i.test(param));
  return [name, ...kept, 'CHARSET=UTF-8', 'ENCODING=QUOTED-PRINTABLE'].join(';');
}

/** Sustituye solo HOME, WORK y CELL; el resto de parámetros queda igual. */
function retypeHead(head: string, kind: LabelKind, version: string): string {
  const isKindType = (value: string): boolean => KIND_TYPES.has(value.trim().toUpperCase());
  const [name = '', ...params] = splitOutsideQuotes(head, ';');
  const kept = params.flatMap((param) => {
    const typed = /^(\s*TYPE\s*=)(.*)$/i.exec(param);
    if (typed === null) return isKindType(param) ? [] : [param];
    const values = unquote(typed[2]!).split(',');
    const rest = values.filter((value) => !isKindType(value));
    if (rest.length === values.length) return [param];
    return rest.length === 0 ? [] : [`${typed[1]}${rest.join(',')}`];
  });
  const type = TYPE_BY_KIND[kind];
  if (type !== undefined) kept.push(isV21(version) ? type : `TYPE=${type}`);
  return [name, ...kept].join(';');
}

// --- Valores ---

/** ¿Cabe el texto en la codificación que declara la línea? */
function fits(prop: ParsedLine, text: string, version: string): boolean {
  const charset = paramFirst(prop, 'CHARSET');
  const unicode = charset !== null && /UTF-?8/i.test(charset);
  const ascii = /^[\x00-\x7F]*$/.test(text);
  if (isQuotedPrintable(prop)) {
    if (charset === null || unicode) return true;
    return isLatin1(charset) ? /^[\x00-\x7F\xA0-\xFF]*$/.test(text) : ascii;
  }
  // 2.1 sin quoted-printable: no admite saltos ni separadores dentro de un valor.
  return !isV21(version) || (!/[\r\n;,\\]/.test(text) && (ascii || unicode));
}

function encodeFor(prop: ParsedLine, text: string, version: string): string {
  if (isQuotedPrintable(prop)) {
    return encodeQuotedPrintable(text, paramFirst(prop, 'CHARSET') ?? 'UTF-8');
  }
  if (isV21(version)) return text;
  const isUri = paramValues(prop, 'VALUE').some((v) => v.trim().toUpperCase() === 'URI');
  return isUri ? text.replace(/[\r\n]/g, '') : escapeText(text);
}

function makeEntry(logical: string, eol: string, ending: string): Entry {
  return { raw: foldContentLine(logical, eol) + ending, logical, parsed: parseContentLine(logical), ending };
}

/**
 * Reescribe el valor de una línea según su propia cabecera. Si algún texto nuevo no cabe
 * en ella, pasa a UTF-8 con quoted-printable y recodifica todos los componentes.
 */
function rewriteValue(draft: Draft, entry: Entry, parts: Part[], separator: string): Entry {
  const prop = entry.parsed!;
  let head = headOf(entry);
  let values: string[];
  if (parts.every((part) => part.text === null || fits(prop, part.text, draft.version))) {
    values = parts.map((part) => (part.text === null ? part.raw : encodeFor(prop, part.text, draft.version)));
    const addsUnicode = isQuotedPrintable(prop) && paramFirst(prop, 'CHARSET') === null
      && parts.some((part) => part.text !== null && /[^\x00-\x7F]/.test(part.text));
    if (addsUnicode) head += ';CHARSET=UTF-8';
  } else {
    head = utf8Head(head);
    values = parts.map((part) => encodeQuotedPrintable(part.text ?? decodeTextValue(prop, part.raw)));
  }
  return makeEntry(`${head}:${values.join(separator)}`, draft.eol, entry.ending);
}

// --- Operaciones sobre la tarjeta ---

function ownEntries(draft: Draft, name?: string): Entry[] {
  return draft.entries.filter(
    (entry) => entry.parsed !== null && !draft.foreign.has(entry) && (name === undefined || entry.parsed.name === name),
  );
}

function groupOf(entry: Entry): string | null {
  return entry.parsed?.group?.toUpperCase() ?? null;
}

function groupEntries(draft: Draft, group: string): Entry[] {
  return ownEntries(draft).filter((entry) => groupOf(entry) === group);
}

function replaceEntry(draft: Draft, old: Entry, next: Entry): void {
  draft.entries[draft.entries.indexOf(old)] = next;
}

function insertAt(draft: Draft, index: number, logicals: string[]): void {
  draft.entries.splice(index, 0, ...logicals.map((logical) => makeEntry(logical, draft.eol, draft.eol)));
}

function append(draft: Draft, logicals: string[]): void {
  insertAt(draft, draft.entries.indexOf(draft.end), logicals);
}

/** Quita líneas; las de su grupo se van con ellas si nadie más lo usa. */
function removeEntries(draft: Draft, removed: Entry[]): void {
  const doomed = new Set(removed);
  for (const entry of removed) {
    const group = groupOf(entry);
    if (group === null) continue;
    const members = groupEntries(draft, group);
    const inUse = members.some((member) => !doomed.has(member) && !COMPANIONS.has(member.parsed!.name));
    if (!inUse) for (const member of members) doomed.add(member);
  }
  draft.entries = draft.entries.filter((entry) => !doomed.has(entry));
}

function groupAllocator(draft: Draft): () => string {
  const used = new Set(draft.entries.map(groupOf));
  let next = 1;
  return () => {
    while (used.has(`ITEM${next}`)) next++;
    used.add(`ITEM${next}`);
    return `item${next}`;
  };
}

// --- Campos simples y estructurados ---

/**
 * Cambia componentes de la propiedad que lee `readCard` (la última con ese nombre).
 * `length` 1 es un valor simple; más, un valor estructurado separado por punto y coma.
 */
function patchProperty(draft: Draft, name: string, edits: Map<number, string>, length: number): void {
  if (edits.size === 0) return;
  const target = ownEntries(draft, name).at(-1);
  if (target === undefined) {
    if (name !== 'N' && [...edits.values()].every((text) => text === '')) return;
    const value = Array.from({ length }, (_, i) => encodeValue(edits.get(i) ?? '', draft.version)).join(';');
    append(draft, [`${canonicalHead(name, draft.version)}:${value}`]);
    return;
  }
  const prop = target.parsed!;
  const raws = length === 1 ? [prop.value] : rawComponents(prop);
  // No se añaden componentes vacíos a los que ya tenía la línea.
  const count = Math.max(raws.length, ...[...edits.keys()].map((i) => i + 1));
  const parts = Array.from({ length: count }, (_, i): Part => {
    const raw = raws[i] ?? '';
    const text = edits.get(i);
    return { raw, text: text === undefined || text === decodeTextValue(prop, raw) ? null : text };
  });
  if (parts.every((part) => part.text === null)) return;
  replaceEntry(draft, target, rewriteValue(draft, target, parts, ';'));
}

function patchBirthday(draft: Draft, birthday: PartialDate | null): void {
  const lines = ownEntries(draft, 'BDAY');
  if (birthday === null) {
    removeEntries(draft, lines);
    return;
  }
  const target = lines.at(-1);
  if (target === undefined) {
    append(draft, [`BDAY:${formatBirthday(birthday, draft.version)}`]);
    return;
  }
  let head = headOf(target);
  let value = formatBirthday(birthday, draft.version);
  const omittedYear = paramFirst(target.parsed!, 'X-APPLE-OMIT-YEAR');
  if (omittedYear !== null) {
    // Apple marca «sin año» con un año ficticio declarado en el parámetro.
    if (birthday.year === null) value = `${omittedYear}-${pad(birthday.month, 2)}-${pad(birthday.day, 2)}`;
    else head = splitOutsideQuotes(head, ';').filter((p) => !/^\s*X-APPLE-OMIT-YEAR\s*=/i.test(p)).join(';');
  }
  replaceEntry(draft, target, makeEntry(`${head}:${value}`, draft.eol, target.ending));
}

function patchGroups(draft: Draft, groups: string[]): void {
  const [first, ...others] = ownEntries(draft, 'CATEGORIES');
  if (groups.length === 0) {
    removeEntries(draft, first === undefined ? [] : [first, ...others]);
    return;
  }
  if (first === undefined) {
    const value = groups.map((group) => encodeValue(group, draft.version)).join(',');
    append(draft, [`${canonicalHead('CATEGORIES', draft.version)}:${value}`]);
    return;
  }
  const prop = first.parsed!;
  const raws = isQuotedPrintable(prop) ? prop.value.split(',') : splitUnescaped(prop.value, ',');
  const parts = groups.map((group): Part => {
    const raw = raws.find((candidate) => decodeTextValue(prop, candidate).trim() === group);
    return raw === undefined ? { raw: '', text: group } : { raw, text: null };
  });
  replaceEntry(draft, first, rewriteValue(draft, first, parts, ','));
  removeEntries(draft, others);
}

// --- Listas ---

function differences<T extends object>(a: T, b: T): number {
  return (Object.keys(a) as Array<keyof T>).filter((key) => a[key] !== b[key]).length;
}

/** Empareja en orden minimizando diferencias; devuelve, por cada `after`, su índice en `before`. */
function align<T extends object>(before: T[], after: T[]): Array<number | null> {
  const CHANGE = 2;
  const dp: number[][] = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
  for (let i = 1; i <= before.length; i++) dp[i]![0] = i * CHANGE;
  for (let j = 1; j <= after.length; j++) dp[0]![j] = j * CHANGE;
  for (let i = 1; i <= before.length; i++) {
    for (let j = 1; j <= after.length; j++) {
      const pair = dp[i - 1]![j - 1]! + differences(before[i - 1]!, after[j - 1]!);
      dp[i]![j] = Math.min(pair, dp[i - 1]![j]! + CHANGE, dp[i]![j - 1]! + CHANGE);
    }
  }
  const mapping = new Array<number | null>(after.length).fill(null);
  let i = before.length;
  let j = after.length;
  while (i > 0 && j > 0) {
    if (dp[i]![j] === dp[i - 1]![j - 1]! + differences(before[i - 1]!, after[j - 1]!)) {
      mapping[j - 1] = i - 1;
      i--;
      j--;
    } else if (dp[i]![j] === dp[i - 1]![j]! + CHANGE) {
      i--;
    } else {
      j--;
    }
  }
  return mapping;
}

/** Primero empareja los elementos idénticos y solo el resto por orden. */
function matchItems<T extends object>(before: T[], after: T[]): Array<number | null> {
  const used = new Set<number>();
  const mapping = after.map((item): number | null => {
    const index = before.findIndex((old, i) => !used.has(i) && differences(old, item) === 0);
    if (index === -1) return null;
    used.add(index);
    return index;
  });
  const oldRest = before.map((_, i) => i).filter((i) => !used.has(i));
  const newRest = after.map((_, j) => j).filter((j) => mapping[j] === null);
  align(oldRest.map((i) => before[i]!), newRest.map((j) => after[j]!)).forEach((origin, k) => {
    if (origin !== null) mapping[newRest[k]!] = oldRest[origin]!;
  });
  return mapping;
}

/** Ajusta el grupo y la X-ABLabel de una línea cuya etiqueta ha cambiado. */
function applyLabel(draft: Draft, entry: Entry, item: Labeled | PostalAddress, allocate: () => string): Entry {
  let line = entry;
  let group = groupOf(line);
  const members = group === null ? [] : groupEntries(draft, group);
  const labels = members.filter((member) => member.parsed!.name === 'X-ABLABEL');
  const shared = members.some((member) => member !== line && !COMPANIONS.has(member.parsed!.name));

  const regroup = (next: string | null): void => {
    const moved = makeEntry(`${setGroup(headOf(line), next)}:${line.parsed!.value}`, draft.eol, line.ending);
    replaceEntry(draft, line, moved);
    line = moved;
  };

  if (item.kind !== 'custom') {
    if (labels.length === 0) return line;
    if (shared) regroup(null);
    else removeEntries(draft, labels.filter((label) => label !== line));
    return line;
  }
  const current = labels.at(-1);
  if (current !== undefined && !shared) {
    const part = { raw: current.parsed!.value, text: item.label ?? '' };
    replaceEntry(draft, current, rewriteValue(draft, current, [part], ''));
    return line;
  }
  if (group === null || shared) {
    group = allocate();
    regroup(group);
  }
  insertAt(draft, draft.entries.indexOf(line) + 1, [labelLine(line.parsed!.group!, item.label, draft.version)]);
  return line;
}

interface ListSpec<T> {
  name: string;
  read: (prop: ParsedLine, labels: Map<string, string>) => T;
  /** Línea con el valor del elemento nuevo, sin tocar su etiqueta. */
  editValue: (draft: Draft, entry: Entry, old: T, item: T) => Entry;
  newLines: (item: T, allocate: () => string, version: string) => string[];
}

function patchList<T extends Labeled | PostalAddress>(
  draft: Draft,
  spec: ListSpec<T>,
  after: T[],
  allocate: () => string,
): void {
  const labels = collectLabels(ownEntries(draft).map((entry) => entry.parsed!));
  const records = ownEntries(draft, spec.name).map((entry) => ({ entry, item: spec.read(entry.parsed!, labels) }));
  const mapping = matchItems(records.map((record) => record.item), after);

  // Los emparejados ocupan, en el orden nuevo, los huecos que ya tenían entre todos.
  const kept = mapping.flatMap((origin, j) => (origin === null ? [] : [{ record: records[origin]!, item: after[j]!, j }]));
  const slots = kept.map(({ record }) => draft.entries.indexOf(record.entry)).sort((a, b) => a - b);
  const lines = new Map<number, Entry>();
  kept.forEach(({ record, item, j }, k) => {
    const line = spec.editValue(draft, record.entry, record.item, item);
    draft.entries[slots[k]!] = line;
    lines.set(j, line);
  });

  for (const { record, item, j } of kept) {
    const old = record.item;
    if (old.kind === item.kind && old.label === item.label) continue;
    let line = lines.get(j)!;
    if (old.kind !== item.kind) {
      const head = retypeHead(headOf(line), item.kind, draft.version);
      const retyped = makeEntry(`${head}:${line.parsed!.value}`, draft.eol, line.ending);
      replaceEntry(draft, line, retyped);
      line = retyped;
    }
    lines.set(j, applyLabel(draft, line, item, allocate));
  }

  const removed = records.filter((_, i) => !mapping.includes(i)).map((record) => record.entry);
  let previous: Entry | null = null;
  after.forEach((item, j) => {
    if (mapping[j] !== null) {
      previous = lines.get(j)!;
      return;
    }
    let index: number;
    if (previous === null) {
      const next = [...lines.entries()].find(([k]) => k > j)?.[1] ?? removed[0] ?? draft.end;
      index = draft.entries.indexOf(next);
    } else {
      // Detrás de la línea anterior y de las que acompañan a su grupo.
      const group = groupOf(previous);
      index = draft.entries.indexOf(previous) + 1;
      while (group !== null && groupOf(draft.entries[index]!) === group) index++;
    }
    const logicals = spec.newLines(item, allocate, draft.version);
    insertAt(draft, index, logicals);
    previous = draft.entries[index + logicals.length - 1]!;
  });
  removeEntries(draft, removed);
}

function editLabeledValue(draft: Draft, entry: Entry, old: Labeled, item: Labeled): Entry {
  if (old.value === item.value) return entry;
  const prop = entry.parsed!;
  const isTelUri = prop.name === 'TEL'
    && paramValues(prop, 'VALUE').some((v) => v.trim().toUpperCase() === 'URI')
    && /^tel:/i.test(decodeTextValue(prop, prop.value).trim());
  const text = isTelUri ? `tel:${item.value.replace(/^tel:/i, '')}` : item.value;
  return rewriteValue(draft, entry, [{ raw: prop.value, text }], '');
}

function editAddressValue(draft: Draft, entry: Entry, old: PostalAddress, item: PostalAddress): Entry {
  const keys = ['street', 'city', 'region', 'postalCode', 'country'] as const;
  if (keys.every((key) => old[key] === item[key])) return entry;
  const raws = rawComponents(entry.parsed!);
  const count = Math.max(raws.length, ...keys.map((key, i) => (old[key] === item[key] ? 0 : i + 3)));
  const parts = Array.from({ length: count }, (_, i): Part => {
    const key = keys[i - 2];
    return { raw: raws[i] ?? '', text: key === undefined || old[key] === item[key] ? null : item[key] };
  });
  return rewriteValue(draft, entry, parts, ';');
}

function labeledSpec(name: 'EMAIL' | 'TEL' | 'URL'): ListSpec<Labeled> {
  return {
    name,
    read: readLabeled,
    editValue: editLabeledValue,
    newLines: (item, allocate, version) => newLabeledLines(name, item, allocate, version),
  };
}

const ADDRESS_SPEC: ListSpec<PostalAddress> = {
  name: 'ADR',
  read: readAddress,
  editValue: editAddressValue,
  newLines: newAddressLines,
};

/** Reescribe solo las propiedades de los campos cambiados de una tarjeta. */
export function patchCard(card: string, before: ContactFields, after: ContactFields): string {
  const entries = parseEntries(card);
  const { body, end } = cardBody(entries);
  const changed = new Set(changedFields(before, after));
  if (changed.size === 0) return card;

  const own = new Set(body);
  const draft: Draft = {
    foreign: new Set(entries.filter((entry) => entry.parsed !== null && !own.has(entry))),
    entries: [...entries],
    end,
    eol: /\r\n|\n|\r/.exec(card)?.[0] ?? '\r\n',
    version: body.find((entry) => entry.parsed!.name === 'VERSION')?.parsed!.value.trim() ?? '3.0',
  };
  const allocate = groupAllocator(draft);
  const edits = (...fields: Array<[number, keyof ContactFields]>): Map<number, string> =>
    new Map(fields.filter(([, field]) => changed.has(field)).map(([index, field]) => [index, after[field] as string]));

  if (changed.has('displayName')) {
    const fn = after.displayName.trim() !== '' ? after.displayName : (visibleName(after) || 'Sin nombre'); // sin traducir
    patchProperty(draft, 'FN', new Map([[0, fn]]), 1);
  }
  patchProperty(draft, 'N', edits([0, 'familyName'], [1, 'givenName']), 5);
  patchProperty(draft, 'NICKNAME', edits([0, 'nickname']), 1);
  patchProperty(draft, 'ORG', edits([0, 'company'], [1, 'department']), 2);
  patchProperty(draft, 'TITLE', edits([0, 'jobTitle']), 1);
  patchProperty(draft, 'NOTE', edits([0, 'notes']), 1);
  if (changed.has('birthday')) patchBirthday(draft, after.birthday);
  if (changed.has('groups')) patchGroups(draft, after.groups);
  if (changed.has('emails')) patchList(draft, labeledSpec('EMAIL'), after.emails, allocate);
  if (changed.has('phones')) patchList(draft, labeledSpec('TEL'), after.phones, allocate);
  if (changed.has('urls')) patchList(draft, labeledSpec('URL'), after.urls, allocate);
  if (changed.has('addresses')) patchList(draft, ADDRESS_SPEC, after.addresses, allocate);

  return draft.entries.map((entry) => entry.raw).join('');
}
