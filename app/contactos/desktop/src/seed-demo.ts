// Datos de ejemplo de Contactos para la demostración de Sísifo: doce personas inventadas en
// dos grupos, en una cuenta local que nunca se sincroniza. No sale a la red.

import { join } from 'node:path';
import { emptyFields } from '@contactos/core';
import type { ContactFields, FieldName, StoredContact } from '@contactos/core';
import { CacheStore } from '../../core/src/store/cache.ts';
import { AccountsStore } from './host/accounts-store.ts';
import { t } from './i18n/index.ts';

const ACCOUNT_ID = 'demo-account';
const BOOK_ID = 'demo-book';

interface DemoPerson {
  given: string;
  family: string;
  /** Usuario del correo, en example.com. */
  user: string;
  group: 'friends' | 'work' | null;
  company?: string;
  jobTitle?: string;
  birthday?: { month: number; day: number };
}

function people(): DemoPerson[] {
  const company = t('Estudio Ejemplo');
  return [
    { given: 'Ana', family: 'Pérez', user: 'ana.perez', group: 'friends', birthday: { month: 4, day: 12 } }, // sin traducir
    { given: 'Luis', family: 'Romero', user: 'luis.romero', group: 'friends', birthday: { month: 9, day: 30 } },
    { given: 'Carmen', family: 'Vidal', user: 'carmen.vidal', group: 'friends' },
    { given: 'Íñigo', family: 'Salas', user: 'inigo.salas', group: 'friends' }, // sin traducir
    { given: 'Marta', family: 'Gil', user: 'marta.gil', group: 'work', company, jobTitle: t('Dirección') },
    { given: 'Pablo', family: 'Nieto', user: 'pablo.nieto', group: 'work', company, jobTitle: t('Diseño') },
    { given: 'Sara', family: 'Lozano', user: 'sara.lozano', group: 'work', company, jobTitle: t('Administración') },
    { given: 'Tomás', family: 'Ferrer', user: 'tomas.ferrer', group: 'work', company, jobTitle: t('Diseño') }, // sin traducir
    { given: 'Elena', family: 'Bravo', user: 'elena.bravo', group: null },
    { given: 'Hugo', family: 'Campos', user: 'hugo.campos', group: null },
    { given: 'Nuria', family: 'Ortega', user: 'nuria.ortega', group: null },
    { given: '', family: '', user: 'clinica', group: null, company: t('Clínica Dental Sonrisa') },
  ];
}

function fieldsOf(person: DemoPerson, index: number): ContactFields {
  const groups = { friends: t('Amigos'), work: t('Trabajo') };
  return {
    ...emptyFields(),
    givenName: person.given,
    familyName: person.family,
    company: person.company ?? '',
    jobTitle: person.jobTitle ?? '',
    emails: [{ value: `${person.user}@example.com`, kind: person.group === 'work' ? 'work' : 'home', label: null }],
    phones: [{ value: `+34 600 000 0${String(index + 1).padStart(2, '0')}`, kind: 'mobile', label: null }],
    birthday: person.birthday === undefined ? null : { year: null, ...person.birthday },
    groups: person.group === null ? [] : [groups[person.group]],
  };
}

export async function seedDemoData(dataDir: string): Promise<void> {
  await new AccountsStore(dataDir).saveAccounts({
    accounts: [{
      id: ACCOUNT_ID,
      provider: 'carddav',
      label: t('Cuenta de ejemplo'),
      username: 'demo@example.com',
      server: 'https://example.com/',
      local: true,
    }],
    books: [{
      id: BOOK_ID,
      accountId: ACCOUNT_ID,
      visible: true,
      remote: {
        remoteId: 'demo',
        name: t('Contactos'),
        capabilities: {
          readOnly: false,
          fields: Object.keys(emptyFields()) as FieldName[],
          maxEmails: null,
          emailLabels: true,
          phoneKinds: ['home', 'work', 'mobile', 'other', 'custom'],
          customLabels: true,
          birthdayWithoutYear: true,
        },
      },
    }],
  });
  const contacts: Record<string, StoredContact> = {};
  for (const [index, person] of people().entries()) {
    const remoteId = `demo-${index + 1}`;
    contacts[remoteId] = {
      bookId: BOOK_ID, remoteId, version: null, raw: '', fields: fieldsOf(person, index), photo: null,
    };
  }
  const cache = await CacheStore.open(join(dataDir, 'store', 'books'));
  await cache.replace(BOOK_ID, contacts, 0);
}
