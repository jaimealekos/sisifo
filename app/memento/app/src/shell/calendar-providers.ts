// Catálogo de proveedores de calendario y reglas puras de validación de sus datos
//.
import { msg, t } from '../i18n/index.ts';
import { ZOHO_CALDAV_URL } from './constants.ts';

export type CalendarProviderId = 'google' | 'icloud' | 'nextcloud' | 'zoho' | 'fastmail' | 'caldav' | 'ics';

export interface CalendarProvider {
  id: CalendarProviderId;
  name: string;
  description?: string;
  kind: 'caldav' | 'google' | 'ics';
  server: string | null;
  askServer: boolean;
  userLabel: string;
  passwordLabel: string;
  help: string;
  helpUrl?: string;
}

export const CALENDAR_PROVIDERS: readonly CalendarProvider[] = [
  {
    id: 'google',
    name: 'Google Calendar',
    kind: 'google',
    server: null,
    askServer: false,
    userLabel: msg('Correo'),
    passwordLabel: msg('Contraseña'),
    help: msg('Con un ID de cliente de Google puedes ver y editar; sin él, puedes ver un calendario en formato iCal.'),
  },
  {
    id: 'icloud',
    name: 'iCloud',
    description: msg('Apple'),
    kind: 'caldav',
    server: 'https://caldav.icloud.com/',
    askServer: false,
    userLabel: msg('Correo'),
    passwordLabel: msg('Contraseña'),
    help: msg('Usa una contraseña de app, no la de tu cuenta: account.apple.com → Inicio de sesión y seguridad → Contraseñas de apps.'),
    helpUrl: 'https://account.apple.com',
  },
  {
    id: 'nextcloud',
    name: 'Nextcloud',
    kind: 'caldav',
    server: null,
    askServer: true,
    userLabel: msg('Usuario'),
    passwordLabel: msg('Contraseña'),
    help: msg('Usa una contraseña de aplicación en Ajustes → Seguridad.'),
  },
  {
    id: 'zoho',
    name: 'Zoho Calendar',
    kind: 'caldav',
    server: ZOHO_CALDAV_URL,
    askServer: true,
    userLabel: msg('Correo'),
    passwordLabel: msg('Contraseña'),
    help: msg('Si tienes la verificación en dos pasos, usa una contraseña de aplicación de Zoho (Mi cuenta → Seguridad).'),
  },
  {
    id: 'fastmail',
    name: 'Fastmail',
    kind: 'caldav',
    server: 'https://caldav.fastmail.com/dav/',
    askServer: false,
    userLabel: msg('Correo'),
    passwordLabel: msg('Contraseña'),
    help: msg('Usa una contraseña de aplicación en Settings → Privacy & Security.'),
  },
  {
    id: 'caldav',
    name: msg('Otro servidor CalDAV'),
    description: msg('Cualquier servidor compatible con CalDAV.'),
    kind: 'caldav',
    server: null,
    askServer: true,
    userLabel: msg('Usuario'),
    passwordLabel: msg('Contraseña'),
    help: msg('Pega la dirección de tu servidor CalDAV.'),
  },
  {
    id: 'ics',
    name: msg('Solo ver un calendario (.ics)'),
    description: msg('Suscripción de solo lectura a una dirección .ics.'),
    kind: 'ics',
    server: null,
    askServer: false,
    userLabel: msg('Dirección'),
    passwordLabel: msg('Nombre'),
    help: msg('Las suscripciones son de solo lectura.'),
  },
];

function translateProvider(provider: CalendarProvider): CalendarProvider {
  return {
    ...provider,
    name: t(provider.name),
    description: provider.description && t(provider.description),
    userLabel: t(provider.userLabel),
    passwordLabel: t(provider.passwordLabel),
    help: t(provider.help),
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
const EMAIL_PROVIDERS: readonly CalendarProviderId[] = ['icloud', 'zoho', 'fastmail'];

export function providerById(id: CalendarProviderId): CalendarProvider {
  const provider = CALENDAR_PROVIDERS.find((candidate) => candidate.id === id);
  if (provider === undefined) throw new Error(t('Proveedor de calendario desconocido: «{id}».', { id }));
  return translateProvider(provider);
}

/** Completa la dirección de Nextcloud: https si falta y /remote.php/dav/ si no aparece. */
export function completeNextcloudServer(input: string): string {
  let value = input.trim();
  if (value === '') return '';
  if (!SCHEME_RE.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  if (!url.pathname.includes('/remote.php/dav')) {
    const base = url.pathname.replace(/\/+$/, '');
    url.pathname = `${base}/remote.php/dav/`;
  } else if (!url.pathname.endsWith('/')) {
    url.pathname = `${url.pathname}/`;
  }
  return url.toString();
}

/** Dirección final que se envía al descubrir según el proveedor. */
export function resolveProviderServer(provider: CalendarProvider, input: string): string {
  const value = input.trim();
  if (provider.id === 'nextcloud') return completeNextcloudServer(value);
  if (provider.id === 'zoho') return value === '' ? (provider.server ?? ZOHO_CALDAV_URL) : value;
  if (provider.askServer) return value;
  return provider.server ?? '';
}

/** Error si la dirección usa http:// fuera de localhost o 127.0.0.1. */
export function serverHttpError(url: string): string | null {
  if (!/^http:\/\//i.test(url)) return null;
  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return t('La dirección del servidor no es válida.');
  }
  if (hostname === 'localhost' || hostname === '127.0.0.1') return null;
  return t('La dirección debe usar https://. Solo se admite http:// en localhost o 127.0.0.1.');
}

export function providerUsesEmail(provider: CalendarProvider): boolean {
  return EMAIL_PROVIDERS.includes(provider.id);
}

/** Valida la dirección de una suscripción .ics o webcal. */
export function validateIcsUrl(url: string): string | null {
  const value = url.trim();
  if (!value.startsWith('https://') && !value.startsWith('webcal://')) {
    return t('La dirección no es válida. Debe empezar por https:// o webcal://.');
  }
  return null;
}

export interface ProviderFormFields {
  username: string;
  password: string;
  server: string;
}

/** Valida los campos del formulario de un proveedor; null si son correctos. */
export function validateProviderFields(provider: CalendarProvider, fields: ProviderFormFields): string | null {
  if (provider.kind === 'ics') return validateIcsUrl(fields.username);
  if (provider.kind === 'google') return null;

  const user = fields.username.trim();
  const emailOnly = providerUsesEmail(provider);
  if (user === '') return emailOnly ? t('Escribe tu correo.') : t('Escribe el usuario.');
  if (emailOnly && !EMAIL_RE.test(user)) {
    return t('Ese correo no es válido. Revisa que sea como nombre@dominio.com.');
  }
  if (fields.password === '') return t('Escribe la contraseña.');
  if (provider.askServer) {
    const raw = fields.server.trim();
    if (raw === '' && provider.id !== 'zoho') return t('Escribe el servidor.');
    const server = resolveProviderServer(provider, raw);
    const httpError = serverHttpError(server);
    if (httpError !== null) return httpError;
  }
  return null;
}

/** Mensaje cuando el descubrimiento no devuelve calendarios. */
export function emptySearchMessage(provider: CalendarProvider): string {
  if (provider.id === 'zoho') {
    return t('No se encontraron calendarios en Zoho Calendar. Pega la URL de un calendario en «Servidor» (Zoho no permite descubrirlos).');
  }
  if (provider.id === 'caldav') {
    return t('No se encontraron calendarios en el servidor. Comprueba la dirección y los datos de acceso.');
  }
  return t('No se encontraron calendarios en {name}. Comprueba los datos y vuelve a intentarlo.', {
    name: t(provider.name),
  });
}
