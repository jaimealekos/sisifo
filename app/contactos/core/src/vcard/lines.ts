// Primitivas de líneas vCard: desplegado, parámetros, escapes y quoted-printable.

import { t } from '../i18n/index.ts';

export class VCardError extends Error {}

export interface Param {
  name: string;
  values: string[];
}

export interface ParsedLine {
  group: string | null;
  name: string;
  params: Param[];
  value: string;
}

export interface Entry {
  /** Texto original exacto, incluidos finales de línea y continuaciones. */
  raw: string;
  /** Línea lógica desplegada, sin final de línea. */
  logical: string;
  parsed: ParsedLine | null;
  /** Final de línea de la última línea física de la entrada. */
  ending: string;
}

interface PhysicalLine {
  text: string;
  ending: string;
}

function splitPhysical(text: string): PhysicalLine[] {
  const out: PhysicalLine[] = [];
  let i = 0;
  while (i < text.length) {
    let j = i;
    while (j < text.length && text[j] !== '\r' && text[j] !== '\n') j++;
    const lineText = text.slice(i, j);
    let ending = '';
    if (j < text.length) {
      if (text[j] === '\r' && text[j + 1] === '\n') {
        ending = '\r\n';
        j += 2;
      } else {
        ending = text[j] ?? '';
        j += 1;
      }
    }
    out.push({ text: lineText, ending });
    i = j;
  }
  return out;
}

/** Separa un texto por un delimitador que no esté entre comillas dobles. */
export function splitOutsideQuotes(text: string, sep: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;
  for (const ch of text) {
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === sep && !inQuotes) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

function indexOutsideQuotes(text: string, target: string): number {
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === target && !inQuotes) return i;
  }
  return -1;
}

export function unquote(text: string): string {
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1);
  }
  return text;
}

/** Separa una línea lógica en cabecera y valor. */
export function splitContentLine(logical: string): { head: string; value: string } | null {
  const line = logical.replace(/^\uFEFF/, '');
  const colon = indexOutsideQuotes(line, ':');
  if (colon === -1) return null;
  return { head: line.slice(0, colon), value: line.slice(colon + 1) };
}

/** Convierte cabecera + valor en nombre, grupo, parámetros y valor crudo. */
export function parseContentLine(logical: string): ParsedLine | null {
  const line = logical.replace(/^\uFEFF/, '');
  if (line.trim() === '') return null;
  const split = splitContentLine(line);
  if (split === null) return null;
  const { head, value } = split;
  const segments = splitOutsideQuotes(head, ';');
  const namePart = (segments[0] ?? '').trim();
  if (namePart === '') return null;
  let group: string | null = null;
  let name = namePart;
  const dot = namePart.indexOf('.');
  if (dot !== -1) {
    group = namePart.slice(0, dot);
    name = namePart.slice(dot + 1);
  }
  name = name.toUpperCase();
  const params: Param[] = [];
  for (let i = 1; i < segments.length; i++) {
    const seg = (segments[i] ?? '').trim();
    if (seg === '') continue;
    const eq = indexOutsideQuotes(seg, '=');
    if (eq !== -1) {
      const pname = seg.slice(0, eq).trim().toUpperCase();
      const values = splitOutsideQuotes(seg.slice(eq + 1), ',').map(unquote);
      params.push({ name: pname, values });
    } else {
      params.push({ name: 'TYPE', values: [unquote(seg).toUpperCase()] });
    }
  }
  return { group, name, params, value };
}

/** ¿El texto lógico termina en continuación blanda de quoted-printable? */
function qpContinues(logical: string): boolean {
  if (!logical.endsWith('=')) return false;
  const colon = indexOutsideQuotes(logical, ':');
  if (colon === -1) return false;
  return /QUOTED-PRINTABLE/i.test(logical.slice(0, colon));
}

/** Trocea una tarjeta o texto en entradas lógicas conservando el texto crudo. */
export function parseEntries(text: string): Entry[] {
  const entries: Entry[] = [];
  let current: {
    raw: string;
    logical: string;
    ending: string;
  } | null = null;

  const flush = (): void => {
    if (current === null) return;
    entries.push({
      raw: current.raw,
      logical: current.logical,
      parsed: parseContentLine(current.logical),
      ending: current.ending,
    });
    current = null;
  };

  for (const line of splitPhysical(text)) {
    // Tras un «=» final de quoted-printable, el espacio inicial es dato y no plegado.
    if (current !== null && qpContinues(current.logical)) {
      current.raw += line.text + line.ending;
      current.logical = current.logical.slice(0, -1) + line.text;
      current.ending = line.ending;
      continue;
    }
    const startsFold = line.text.startsWith(' ') || line.text.startsWith('\t');
    if (current !== null && startsFold) {
      current.raw += line.text + line.ending;
      current.logical += line.text.slice(1);
      current.ending = line.ending;
      continue;
    }
    flush();
    current = {
      raw: line.text + line.ending,
      logical: line.text.replace(/^\uFEFF/, ''),
      ending: line.ending,
    };
  }
  flush();
  return entries;
}

export function paramValues(prop: ParsedLine, name: string): string[] {
  const wanted = name.toUpperCase();
  const out: string[] = [];
  for (const param of prop.params) {
    if (param.name === wanted) out.push(...param.values);
  }
  return out;
}

export function paramFirst(prop: ParsedLine, name: string): string | null {
  const values = paramValues(prop, name);
  return values.length > 0 ? (values[0] ?? null) : null;
}

export function isQuotedPrintable(prop: ParsedLine): boolean {
  for (const param of prop.params) {
    if (param.name === 'QUOTED-PRINTABLE') return true;
    for (const value of param.values) {
      if (value.trim().toUpperCase() === 'QUOTED-PRINTABLE') return true;
    }
  }
  return false;
}

function hexValue(ch: string | undefined): number {
  if (ch === undefined) return -1;
  const code = ch.charCodeAt(0);
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

export function isLatin1(charset: string): boolean {
  const norm = charset.trim().toUpperCase().replace(/_/g, '-');
  return norm.includes('8859-1') || norm.includes('LATIN1') || norm.includes('LATIN-1') || norm.includes('1252');
}

/** Decodifica un valor quoted-printable según el CHARSET indicado. */
export function decodeQuotedPrintable(raw: string, charset: string): string {
  const bytes: number[] = [];
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i] ?? '';
    if (ch === '=') {
      const hi = hexValue(raw[i + 1]);
      const lo = hexValue(raw[i + 2]);
      if (hi >= 0 && lo >= 0) {
        bytes.push(hi * 16 + lo);
        i += 3;
        continue;
      }
      bytes.push(61);
      i += 1;
      continue;
    }
    const cp = raw.codePointAt(i) ?? 0;
    const str = String.fromCodePoint(cp);
    if (cp <= 0x7f) bytes.push(cp);
    else if (isLatin1(charset) && cp <= 0xff) bytes.push(cp);
    else {
      for (const b of Buffer.from(str, 'utf8')) bytes.push(b);
    }
    i += str.length;
  }
  const buf = Buffer.from(bytes);
  const norm = charset.trim().toUpperCase().replace(/_/g, '-');
  if (norm === '' || norm.includes('UTF-8') || norm.includes('UTF8')) return buf.toString('utf8');
  if (isLatin1(charset)) return buf.toString('latin1');
  return buf.toString('utf8');
}

/** Divide un texto por un separador no escapado con barra invertida. */
export function splitUnescaped(text: string, sep: string): string[] {
  const out: string[] = [];
  let current = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (ch === '\\' && i + 1 < text.length) {
      current += ch + (text[i + 1] ?? '');
      i += 1;
    } else if (ch === sep) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}

/** Quita los escapes propios de un texto vCard. */
export function unescapeText(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1] ?? '';
      if (next === 'n' || next === 'N') out += '\n';
      else out += next;
      i += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

/** Escapa un texto para escribirlo en una propiedad vCard 3.0. */
export function escapeText(text: string): string {
  let out = '';
  for (const ch of text) {
    if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') continue;
    else if (ch === ',') out += '\\,';
    else if (ch === ';') out += '\\;';
    else out += ch;
  }
  return out;
}

/** Codifica un texto en quoted-printable, en UTF-8 o en ISO-8859-1. */
export function encodeQuotedPrintable(text: string, charset = 'UTF-8'): string {
  let out = '';
  for (const byte of Buffer.from(text, isLatin1(charset) ? 'latin1' : 'utf8')) {
    const safe = byte === 32
      || (byte >= 33 && byte <= 126 && byte !== 44 && byte !== 59 && byte !== 61);
    if (safe) out += String.fromCharCode(byte);
    else out += `=${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

/** Decodifica un componente o valor de propiedad según su codificación. */
export function decodeTextValue(prop: ParsedLine, raw: string): string {
  if (isQuotedPrintable(prop)) {
    const charset = paramFirst(prop, 'CHARSET') ?? 'UTF-8';
    return decodeQuotedPrintable(raw, charset);
  }
  return unescapeText(raw);
}

/** Componentes crudos de un valor estructurado separado por punto y coma. */
export function rawComponents(prop: ParsedLine): string[] {
  return isQuotedPrintable(prop) ? prop.value.split(';') : splitUnescaped(prop.value, ';');
}

/** Componentes decodificados de un valor estructurado separado por punto y coma. */
export function structuredComponents(prop: ParsedLine): string[] {
  return rawComponents(prop).map((part) => decodeTextValue(prop, part));
}

const LINE_LIMIT = 75;

/** Parte una línea quoted-printable con «=» final, sin cortar secuencias «=XX». */
function foldQuotedPrintable(line: string, eol: string): string {
  // La cabecera va entera: sin los dos puntos no se reconoce la continuación.
  const headLength = (splitContentLine(line)?.head.length ?? 0) + 1;
  const tokens = [line.slice(0, headLength), ...(line.slice(headLength).match(/=[0-9A-Fa-f]{2}|./gu) ?? [])];
  const parts: string[] = [];
  let current = '';
  for (const token of tokens) {
    // Se reserva un octeto para el «=» de continuación.
    if (current !== '' && Buffer.byteLength(current + token, 'utf8') > LINE_LIMIT - 1) {
      parts.push(`${current}=`);
      current = token;
    } else {
      current += token;
    }
  }
  parts.push(current);
  return parts.join(eol);
}

/** Pliega una línea lógica a 75 octetos según su codificación. */
export function foldContentLine(line: string, eol: string): string {
  const parsed = parseContentLine(line);
  return parsed !== null && isQuotedPrintable(parsed) ? foldQuotedPrintable(line, eol) : foldLine(line, eol);
}

/** Pliega con espacio inicial sin partir caracteres UTF-8. */
function foldLine(line: string, eol: string): string {
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > LINE_LIMIT && current.length > 0) {
      parts.push(current);
      current = ' ' + ch;
      bytes = 1 + size;
    } else {
      current += ch;
      bytes += size;
    }
  }
  parts.push(current);
  return parts.join(eol);
}

function isCardLine(entry: Entry, name: 'BEGIN' | 'END'): boolean {
  return entry.parsed?.name === name && entry.parsed.value.trim().toUpperCase() === 'VCARD';
}

/**
 * Valida la tarjeta y devuelve sus propiedades propias (sin las de tarjetas anidadas,
 * como el AGENT de 2.1) y la línea END que la cierra.
 */
export function cardBody(entries: Entry[]): { body: Entry[]; end: Entry } {
  const begin = entries.findIndex((entry) => isCardLine(entry, 'BEGIN'));
  const end = entries.findLastIndex((entry) => isCardLine(entry, 'END'));
  if (begin === -1 || end <= begin) {
    throw new VCardError(t('La tarjeta no tiene BEGIN:VCARD o END:VCARD válidos'));
  }
  const body: Entry[] = [];
  let depth = 0;
  for (const entry of entries.slice(begin + 1, end)) {
    if (isCardLine(entry, 'BEGIN')) depth++;
    else if (isCardLine(entry, 'END')) depth--;
    else if (depth === 0 && entry.parsed !== null) body.push(entry);
  }
  return { body, end: entries[end]! };
}
