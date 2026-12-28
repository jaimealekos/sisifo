// Proveedores de correo que puede alojar la app: datos puros sin Electron ni estado.
// Cada cuenta usa el proveedor que elige aquí; `policy.ts` aplica sus hosts.

import type { ProviderId } from '@gmail/app/platform';
import { msg } from './i18n/index.ts';

export type { ProviderId };

export interface Provider {
  id: ProviderId;
  name: string;
  description: string;
  home: string;
  compose: string | null;
  mailHosts: readonly string[];
  loginHosts: readonly string[];
  internalHosts: readonly string[];
}

const MICROSOFT_LOGIN_HOSTS: readonly string[] = [
  'login.live.com',
  'login.microsoftonline.com',
  'account.live.com',
  'signup.live.com',
  'login.microsoft.com',
];

/** Tabla de proveedores en el orden en que se ofrecen en la interfaz. */
export const PROVIDERS: readonly Provider[] = [
  {
    id: 'gmail',
    name: 'Gmail',
    description: msg('Cuentas de Google y Google Workspace'),
    home: 'https://mail.google.com/mail/u/0/',
    compose: 'https://mail.google.com/mail/u/0/#inbox?compose=new',
    mailHosts: ['mail.google.com'],
    loginHosts: ['accounts.google.com', 'accounts.youtube.com'],
    internalHosts: [
      'myaccount.google.com',
      'gds.google.com',
      'consent.google.com',
      'ogs.google.com',
      'contacts.google.com',
      'ssl.gstatic.com',
      'www.gstatic.com',
    ],
  },
  {
    id: 'outlook',
    name: 'Outlook',
    description: msg('Outlook.com, Hotmail y Live'),
    home: 'https://outlook.live.com/mail/0/',
    compose: 'https://outlook.live.com/mail/0/deeplink/compose',
    mailHosts: ['outlook.live.com'],
    loginHosts: MICROSOFT_LOGIN_HOSTS,
    internalHosts: ['account.microsoft.com', 'www.microsoft.com'],
  },
  {
    id: 'office',
    name: 'Microsoft 365',
    description: msg('Correo de empresa o estudios'),
    home: 'https://outlook.office.com/mail/',
    compose: 'https://outlook.office.com/mail/deeplink/compose',
    mailHosts: ['outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft'],
    loginHosts: MICROSOFT_LOGIN_HOSTS,
    internalHosts: ['account.microsoft.com', 'www.microsoft.com'],
  },
  {
    id: 'proton',
    name: 'Proton Mail',
    description: msg('Correo cifrado de Proton'),
    home: 'https://mail.proton.me/',
    compose: null,
    mailHosts: ['mail.proton.me'],
    loginHosts: ['account.proton.me'],
    internalHosts: [],
  },
  {
    id: 'fastmail',
    name: 'Fastmail',
    description: msg('Cuentas de Fastmail'),
    home: 'https://app.fastmail.com/',
    compose: 'https://app.fastmail.com/mail/compose',
    mailHosts: ['app.fastmail.com'],
    loginHosts: ['www.fastmail.com'],
    internalHosts: [],
  },
];

const PROVIDER_BY_ID: Readonly<Record<ProviderId, Provider>> = {
  gmail: PROVIDERS[0]!,
  outlook: PROVIDERS[1]!,
  office: PROVIDERS[2]!,
  proton: PROVIDERS[3]!,
  fastmail: PROVIDERS[4]!,
};

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PROVIDER_BY_ID, value);
}

/** Proveedor por id; el llamador garantiza que el id es válido. */
export function providerById(id: ProviderId): Provider {
  return PROVIDER_BY_ID[id];
}
