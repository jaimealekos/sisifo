// Reglas del editor según las capacidades de la libreta (sin React).
import type { Capabilities, ContactFields, FieldName, LabelKind } from '@contactos/core';

export const ALL_FIELDS: readonly FieldName[] = [
  'givenName',
  'familyName',
  'displayName',
  'nickname',
  'company',
  'department',
  'jobTitle',
  'emails',
  'phones',
  'urls',
  'addresses',
  'birthday',
  'notes',
  'groups',
];

export function hasFieldValue(fields: ContactFields, field: FieldName): boolean {
  const value = fields[field];
  if (value === null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** Campos que el editor deja modificar y campos con valor que la libreta no guarda (se muestran sin tocar). */
export function editorFields(
  caps: Capabilities,
  fields: ContactFields,
): { editable: FieldName[]; preserved: FieldName[] } {
  const editable: FieldName[] = [];
  const preserved: FieldName[] = [];
  for (const field of ALL_FIELDS) {
    if (caps.fields.includes(field)) editable.push(field);
    else if (hasFieldValue(fields, field)) preserved.push(field);
  }
  return { editable, preserved };
}

export function canAddEmail(caps: Capabilities, count: number): boolean {
  return caps.maxEmails === null || count < caps.maxEmails;
}

export function emailLabelAllowed(caps: Capabilities): boolean {
  return caps.emailLabels;
}

export function emailKindOptions(caps: Capabilities, current?: LabelKind): LabelKind[] {
  if (!caps.emailLabels) return [];
  const options: LabelKind[] = ['home', 'work', 'other'];
  if (caps.customLabels) options.push('custom');
  if (current !== undefined && !options.includes(current)) options.push(current);
  return options;
}

export function phoneKindOptions(caps: Capabilities, current?: LabelKind): LabelKind[] {
  const options = caps.phoneKinds.filter((kind) => kind !== 'custom' || caps.customLabels);
  if (current !== undefined && !options.includes(current)) return [...options, current];
  return [...options];
}

export function defaultPhoneKind(caps: Capabilities): LabelKind {
  const options = phoneKindOptions(caps);
  if (options.includes('mobile')) return 'mobile';
  return options[0] ?? 'other';
}

export function defaultEmailKind(caps: Capabilities): LabelKind {
  const options = emailKindOptions(caps);
  return options[0] ?? 'other';
}

/**
 * Webs: Graph solo admite una web de trabajo y anuncia que no guarda etiquetas; el resto admite
 * las habituales. No hay un campo de capacidades específico para los tipos de web.
 */
export function urlKindOptions(caps: Capabilities, current?: LabelKind): LabelKind[] {
  const labelled = caps.emailLabels || caps.customLabels;
  const options: LabelKind[] = labelled
    ? ['home', 'work', 'other', ...(caps.customLabels ? ['custom' as const] : [])]
    : ['work'];
  if (current !== undefined && !options.includes(current)) options.push(current);
  return options;
}

export function defaultUrlKind(caps: Capabilities): LabelKind {
  const options = urlKindOptions(caps);
  return options.includes('work') ? 'work' : (options[0] ?? 'other');
}

/** Direcciones: casa, trabajo u otra; nunca móvil (Graph la rechaza y no es un tipo postal). */
export function addressKindOptions(caps: Capabilities, current?: LabelKind): LabelKind[] {
  const options: LabelKind[] = ['home', 'work', 'other', ...(caps.customLabels ? ['custom' as const] : [])];
  if (current !== undefined && !options.includes(current)) options.push(current);
  return options;
}

export function defaultAddressKind(caps: Capabilities): LabelKind {
  const options = addressKindOptions(caps);
  return options.includes('home') ? 'home' : (options[0] ?? 'other');
}

export function showCustomLabel(caps: Capabilities, kind: LabelKind): boolean {
  return caps.customLabels && kind === 'custom';
}

/** Campos con valor que se perderían al pasar a una libreta con estas capacidades. */
export function lostFields(caps: Capabilities, fields: ContactFields): FieldName[] {
  const lost: FieldName[] = [];
  for (const field of ALL_FIELDS) {
    if (!hasFieldValue(fields, field)) continue;
    if (!caps.fields.includes(field)) {
      lost.push(field);
      continue;
    }
    if (field === 'emails' && caps.maxEmails !== null && fields.emails.length > caps.maxEmails) {
      lost.push('emails');
    }
  }
  return lost;
}

/** El editor no ofrece opciones que la libreta no guarde: quita lo sobrante al crear en otra libreta. */
export function trimToCapabilities(caps: Capabilities, fields: ContactFields): ContactFields {
  const next = structuredClone(fields);
  for (const field of ALL_FIELDS) {
    if (!caps.fields.includes(field)) {
      if (Array.isArray(next[field])) {
        (next as unknown as Record<string, unknown>)[field] = [];
      } else if (field === 'birthday') {
        next.birthday = null;
      } else if (typeof next[field] === 'string') {
        (next as unknown as Record<string, unknown>)[field] = '';
      }
    }
  }
  if (caps.maxEmails !== null && next.emails.length > caps.maxEmails) {
    next.emails = next.emails.slice(0, caps.maxEmails);
  }
  return next;
}
