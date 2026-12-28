// Etiquetas traducibles de campos y tipos del modelo.
import type { FieldName, LabelKind } from '@contactos/core';
import { msg } from '../i18n/index.ts';

export const FIELD_LABELS: Readonly<Record<FieldName, string>> = {
  givenName: msg('Nombre'),
  familyName: msg('Apellidos'),
  displayName: msg('Nombre para mostrar'),
  nickname: msg('Apodo'),
  company: msg('Empresa'),
  department: msg('Departamento'),
  jobTitle: msg('Puesto'),
  emails: msg('Correo'),
  phones: msg('Teléfono'),
  urls: msg('Web'),
  addresses: msg('Dirección'),
  birthday: msg('Cumpleaños'),
  notes: msg('Notas'),
  groups: msg('Grupos'),
};

export const KIND_LABELS: Readonly<Record<LabelKind, string>> = {
  home: msg('Particular'),
  work: msg('Trabajo'),
  mobile: msg('Móvil'),
  other: msg('Otro'),
  custom: msg('Personalizada'),
};

export function fieldLabelKey(field: FieldName): string {
  return FIELD_LABELS[field];
}

export function kindLabelKey(kind: LabelKind): string {
  return KIND_LABELS[kind];
}
