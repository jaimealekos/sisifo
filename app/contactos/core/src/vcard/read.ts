// Lectura de tarjetas vCard 2.1, 3.0 y 4.0 al modelo de contactos.

import type { ContactFields, LabelKind, Labeled, PartialDate, PostalAddress } from '../model.ts';
import { emptyFields } from '../model.ts';
import {
  cardBody,
  decodeTextValue,
  isQuotedPrintable,
  paramValues,
  parseEntries,
  splitUnescaped,
  structuredComponents,
  type ParsedLine,
} from './lines.ts';

export interface ReadCardResult {
  uid: string | null;
  isGroup: boolean;
  fields: ContactFields;
  photo: string | null;
}

const BEGIN = /^BEGIN:VCARD$/i;
const END = /^END:VCARD$/i;

/** Separa un .vcf con varias tarjetas; quita el BOM. */
export function splitCards(text: string): string[] {
  const cards: string[] = [];
  const lines = text.split(/\r\n|\n|\r/);
  let current: string[] | null = null;
  for (const original of lines) {
    const line = original.replace(/^\uFEFF/, '');
    if (BEGIN.test(line.trimEnd())) {
      if (current !== null) cards.push(current.join('\r\n'));
      current = [line];
      continue;
    }
    if (current === null) continue;
    current.push(line);
    if (END.test(line.trimEnd())) {
      cards.push(current.join('\r\n'));
      current = null;
    }
  }
  if (current !== null) cards.push(current.join('\r\n'));
  return cards;
}

function kindFromTypes(prop: ParsedLine): LabelKind {
  const types = [
    ...paramValues(prop, 'TYPE'),
  ].flatMap((v) => v.split(',')).map((v) => v.trim().toUpperCase());
  if (types.includes('CELL')) return 'mobile';
  if (types.includes('HOME')) return 'home';
  if (types.includes('WORK')) return 'work';
  return 'other';
}

/** Etiquetas X-ABLabel de la tarjeta por grupo (en mayúsculas). */
export function collectLabels(props: ParsedLine[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const prop of props) {
    if (prop.name === 'X-ABLABEL' && prop.group !== null) {
      labels.set(prop.group.toUpperCase(), decodeTextValue(prop, prop.value));
    }
  }
  return labels;
}

function labelOf(prop: ParsedLine, labels: Map<string, string>): { kind: LabelKind; label: string | null } {
  if (prop.group !== null) {
    const abLabel = labels.get(prop.group.toUpperCase());
    if (abLabel !== undefined) {
      const key = abLabel.trim().toUpperCase();
      if (key === '_$!<HOME>!$_') return { kind: 'home', label: null };
      if (key === '_$!<WORK>!$_') return { kind: 'work', label: null };
      if (key === '_$!<MOBILE>!$_') return { kind: 'mobile', label: null };
      if (key === '_$!<OTHER>!$_') return { kind: 'other', label: null };
      return { kind: 'custom', label: abLabel.trim() };
    }
  }
  return { kind: kindFromTypes(prop), label: null };
}

function parseBirthday(prop: ParsedLine): PartialDate | null {
  let text = decodeTextValue(prop, prop.value).trim();
  const timeIndex = text.search(/[Tt\s]/);
  if (timeIndex !== -1) text = text.slice(0, timeIndex);
  let year: number | null = null;
  let month = 0;
  let day = 0;
  const withoutYear = /^--(\d{2})-?(\d{2})$/.exec(text);
  if (withoutYear !== null) {
    month = Number(withoutYear[1]);
    day = Number(withoutYear[2]);
  } else {
    const withYear = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(text);
    if (withYear === null) return null;
    year = Number(withYear[1]);
    month = Number(withYear[2]);
    day = Number(withYear[3]);
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (paramValues(prop, 'X-APPLE-OMIT-YEAR').length > 0) year = null;
  return { year, month, day };
}

const IMAGE_SUBTYPES: Record<string, string> = {
  JPEG: 'jpeg',
  JPG: 'jpeg',
  PNG: 'png',
  GIF: 'gif',
  WEBP: 'webp',
  BMP: 'bmp',
  TIFF: 'tiff',
  TIF: 'tiff',
  SVG: 'svg+xml',
};

function imageSubtype(prop: ParsedLine): string {
  const types = paramValues(prop, 'TYPE')
    .flatMap((v) => v.split(','))
    .map((v) => v.trim().toUpperCase())
    .filter((v) => v !== '');
  for (const type of types) {
    if (type === 'BASE64' || type === 'B' || type === '8BIT' || type === '7BIT' || type === 'BINARY' || type === 'URI') {
      continue;
    }
    if (type.includes('/')) {
      const sub = type.slice(type.indexOf('/') + 1).toLowerCase();
      if (sub !== '') return sub;
    }
    const mapped = IMAGE_SUBTYPES[type];
    if (mapped !== undefined) return mapped;
  }
  return 'jpeg';
}

function isBase64Photo(prop: ParsedLine): boolean {
  for (const param of prop.params) {
    if (param.name === 'BASE64') return true;
    if (param.name === 'ENCODING') {
      if (param.values.some((v) => {
        const up = v.trim().toUpperCase();
        return up === 'BASE64' || up === 'B';
      })) return true;
    }
    if (param.values.some((v) => v.trim().toUpperCase() === 'BASE64')) return true;
  }
  return false;
}

function readPhoto(prop: ParsedLine): string | null {
  const raw = prop.value.trim().replace(/\\,/g, ',');
  if (raw === '') return null;
  if (isBase64Photo(prop)) {
    const clean = raw.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/=]+$/.test(clean)) return null;
    return `data:image/${imageSubtype(prop)};base64,${clean}`;
  }
  if (raw.startsWith('https:')) return raw;
  if (raw.startsWith('data:image/')) return raw;
  return null;
}

/** Elemento de EMAIL, TEL o URL. */
export function readLabeled(prop: ParsedLine, labels: Map<string, string>): Labeled {
  let value = decodeTextValue(prop, prop.value).trim();
  const isUri = paramValues(prop, 'VALUE').some((v) => v.trim().toUpperCase() === 'URI');
  if (prop.name === 'TEL' && isUri) value = value.replace(/^tel:/i, '');
  return { value, ...labelOf(prop, labels) };
}

/** Elemento de ADR. */
export function readAddress(prop: ParsedLine, labels: Map<string, string>): PostalAddress {
  const parts = structuredComponents(prop);
  return {
    street: parts[2] ?? '',
    city: parts[3] ?? '',
    region: parts[4] ?? '',
    postalCode: parts[5] ?? '',
    country: parts[6] ?? '',
    ...labelOf(prop, labels),
  };
}

/** Lee una tarjeta vCard completa. */
export function readCard(card: string): ReadCardResult {
  const body = cardBody(parseEntries(card)).body.map((entry) => entry.parsed!);
  const fields = emptyFields();
  let uid: string | null = null;
  let isGroup = false;
  let photo: string | null = null;

  const labels = collectLabels(body);

  for (const prop of body) {
    switch (prop.name) {
      case 'UID': {
        if (uid === null) {
          const value = decodeTextValue(prop, prop.value).trim();
          uid = value === '' ? null : value;
        }
        break;
      }
      case 'KIND':
      case 'X-ADDRESSBOOKSERVER-KIND': {
        if (prop.value.trim().toLowerCase() === 'group') isGroup = true;
        break;
      }
      case 'FN': {
        fields.displayName = decodeTextValue(prop, prop.value);
        break;
      }
      case 'N': {
        const parts = structuredComponents(prop);
        fields.familyName = parts[0] ?? '';
        fields.givenName = parts[1] ?? '';
        break;
      }
      case 'NICKNAME': {
        fields.nickname = decodeTextValue(prop, prop.value);
        break;
      }
      case 'ORG': {
        const parts = structuredComponents(prop);
        fields.company = parts[0] ?? '';
        fields.department = parts[1] ?? '';
        break;
      }
      case 'TITLE': {
        fields.jobTitle = decodeTextValue(prop, prop.value);
        break;
      }
      case 'NOTE': {
        fields.notes = decodeTextValue(prop, prop.value);
        break;
      }
      case 'EMAIL': {
        fields.emails.push(readLabeled(prop, labels));
        break;
      }
      case 'TEL': {
        fields.phones.push(readLabeled(prop, labels));
        break;
      }
      case 'URL': {
        fields.urls.push(readLabeled(prop, labels));
        break;
      }
      case 'ADR': {
        fields.addresses.push(readAddress(prop, labels));
        break;
      }
      case 'BDAY': {
        fields.birthday = parseBirthday(prop);
        break;
      }
      case 'CATEGORIES': {
        const parts = isQuotedPrintable(prop)
          ? prop.value.split(',')
          : splitUnescaped(prop.value, ',');
        for (const part of parts) {
          const name = decodeTextValue(prop, part).trim();
          if (name !== '' && !fields.groups.includes(name)) fields.groups.push(name);
        }
        break;
      }
      case 'PHOTO': {
        if (photo === null) {
          const candidate = readPhoto(prop);
          if (candidate !== null) photo = candidate;
        }
        break;
      }
      default:
        break;
    }
  }

  return { uid, isGroup, fields, photo };
}
