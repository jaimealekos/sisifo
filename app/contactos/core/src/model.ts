// Modelo común de contactos: tipos compartidos por todos los paquetes.

export type LabelKind = 'home' | 'work' | 'mobile' | 'other' | 'custom';

export interface Labeled {
  value: string;
  kind: LabelKind;
  label: string | null; // solo con 'custom'
}

export interface PostalAddress {
  street: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  kind: LabelKind;
  label: string | null;
}

export interface PartialDate {
  year: number | null; // año opcional
  month: number;
  day: number;
}

export interface ContactFields {
  givenName: string;
  familyName: string;
  displayName: string;
  nickname: string;
  company: string;
  department: string;
  jobTitle: string;
  emails: Labeled[];
  phones: Labeled[];
  urls: Labeled[];
  addresses: PostalAddress[];
  birthday: PartialDate | null;
  notes: string;
  groups: string[]; // nombres visibles, sin repetir
}

export interface StoredContact {
  bookId: string;
  remoteId: string; // href CardDAV, resourceName de Google, id de Graph
  version: string | null; // etag o changeKey
  raw: string; // original del servicio (vCard o JSON)
  fields: ContactFields;
  photo: string | null; // data: URL o URL https; null sin foto
}

export type FieldName = keyof ContactFields;

export interface Capabilities {
  readOnly: boolean;
  fields: readonly FieldName[]; // campos que el servicio guarda
  maxEmails: number | null; // null = sin límite
  emailLabels: boolean;
  phoneKinds: readonly LabelKind[];
  customLabels: boolean;
  birthdayWithoutYear: boolean;
}

/** Campos vacíos de un contacto nuevo. Cada llamada devuelve estructuras nuevas. */
export function emptyFields(): ContactFields {
  return {
    givenName: '',
    familyName: '',
    displayName: '',
    nickname: '',
    company: '',
    department: '',
    jobTitle: '',
    emails: [],
    phones: [],
    urls: [],
    addresses: [],
    birthday: null,
    notes: '',
    groups: [],
  };
}
