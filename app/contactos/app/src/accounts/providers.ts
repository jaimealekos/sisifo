// Catálogo de proveedores de contactos y validación de sus campos (sin React).
import { msg } from '../i18n/index.ts';
import type { ContactosSettings, ProviderId } from '../platform.ts';

export type ProviderKind = 'oauth' | 'carddav';
export type ProviderField = 'server' | 'username' | 'password';

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  description: string;
  kind: ProviderKind;
  fields: readonly ProviderField[];
  askServer: boolean;
  server: string | null;
  userLabel: string;
  passwordLabel: string;
  help: string;
  helpUrl?: string;
  usesEmail: boolean;
}

export const PROVIDERS: readonly ProviderInfo[] = [
  {
    id: 'google',
    name: 'Google',
    description: msg('Gmail y Google Contacts.'),
    kind: 'oauth',
    fields: [],
    askServer: false,
    server: null,
    userLabel: msg('Correo'),
    passwordLabel: msg('Contraseña'),
    help: msg('Se abre el navegador para autorizar el acceso a tus contactos.'),
    usesEmail: true,
  },
  {
    id: 'microsoft',
    name: 'Microsoft',
    description: msg('Outlook y Microsoft 365.'),
    kind: 'oauth',
    fields: [],
    askServer: false,
    server: null,
    userLabel: msg('Correo'),
    passwordLabel: msg('Contraseña'),
    help: msg('Se abre el navegador para autorizar el acceso a tus contactos.'),
    usesEmail: true,
  },
  {
    id: 'icloud',
    name: 'iCloud',
    description: msg('Apple'),
    kind: 'carddav',
    fields: ['username', 'password'],
    askServer: false,
    server: 'https://contacts.icloud.com/',
    userLabel: msg('Correo'),
    passwordLabel: msg('Contraseña'),
    help: msg('Usa una contraseña de aplicación, no la de tu cuenta: appleid.apple.com → Inicio de sesión y seguridad → Contraseñas de apps.'),
    helpUrl: 'https://account.apple.com',
    usesEmail: true,
  },
  {
    id: 'fastmail',
    name: 'Fastmail',
    description: msg('Contactos de Fastmail.'),
    kind: 'carddav',
    fields: ['username', 'password'],
    askServer: false,
    server: 'https://carddav.fastmail.com/dav/',
    userLabel: msg('Correo'),
    passwordLabel: msg('Contraseña'),
    help: msg('Usa una contraseña de aplicación en Settings → Privacy & Security → App passwords.'),
    usesEmail: true,
  },
  {
    id: 'nextcloud',
    name: 'Nextcloud',
    description: msg('Tus contactos en tu servidor Nextcloud.'),
    kind: 'carddav',
    fields: ['server', 'username', 'password'],
    askServer: true,
    server: null,
    userLabel: msg('Usuario'),
    passwordLabel: msg('Contraseña'),
    help: msg('Usa una contraseña de aplicación en Ajustes → Seguridad.'),
    usesEmail: false,
  },
  {
    id: 'zoho',
    name: 'Zoho',
    description: msg('Zoho Contacts.'),
    kind: 'carddav',
    fields: ['server', 'username', 'password'],
    askServer: true,
    server: 'https://contacts.zoho.eu/',
    userLabel: msg('Correo'),
    passwordLabel: msg('Contraseña'),
    help: msg('Si tienes la verificación en dos pasos, usa una contraseña de aplicación de Zoho (Mi cuenta → Seguridad).'),
    usesEmail: true,
  },
  {
    id: 'synology',
    name: 'Synology',
    description: msg('Contactos en un NAS Synology.'),
    kind: 'carddav',
    fields: ['server', 'username', 'password'],
    askServer: true,
    server: null,
    userLabel: msg('Usuario'),
    passwordLabel: msg('Contraseña'),
    help: msg('Usa la dirección de CardDAV de tu NAS, por ejemplo https://nas.ejemplo.com:5006/ y una contraseña de aplicación si tienes verificación en dos pasos.'),
    usesEmail: false,
  },
  {
    id: 'carddav',
    name: msg('Otro servidor CardDAV'),
    description: msg('Cualquier servidor compatible con CardDAV.'),
    kind: 'carddav',
    fields: ['server', 'username', 'password'],
    askServer: true,
    server: null,
    userLabel: msg('Usuario'),
    passwordLabel: msg('Contraseña'),
    help: msg('Pega la dirección de tu servidor CardDAV.'),
    usesEmail: false,
  },
];

/** Paso para crear el ID de cliente; `link` lleva a la página donde se hace. */
export interface ClientStep {
  title: string;
  text: string;
  link?: { label: string; url: string };
}

/** Error del proveedor durante la conexión, tal como sale en el navegador, y su arreglo. */
export interface ClientProblem {
  code: string;
  fix: string;
}

export const GOOGLE_CLIENT_STEPS: readonly ClientStep[] = [
  {
    title: msg('Elige un proyecto'),
    text: msg('Entra en Google Cloud con tu cuenta y crea un proyecto, o usa uno que ya tengas. Todos los pasos van en ese mismo proyecto: comprueba su nombre arriba en cada página.'),
    link: { label: msg('Crear un proyecto'), url: 'https://console.cloud.google.com/projectcreate' },
  },
  {
    title: msg('Habilita People API'),
    text: msg('Pulsa «Habilitar» y espera unos minutos. Sin ella, la cuenta se conecta pero no llega ningún contacto.'),
    link: { label: msg('Abrir People API'), url: 'https://console.cloud.google.com/apis/library/people.googleapis.com' },
  },
  {
    title: msg('Di quién puede entrar'),
    text: msg('En Público, elige «Personal» si solo vas a conectar la cuenta con la que has entrado (no se puede cambiar después), o «Interno» si es de Google Workspace. Con «Externo», añade tu correo en «Usuarios de prueba»; el permiso caduca a los 7 días.'),
    link: { label: msg('Abrir Público'), url: 'https://console.developers.google.com/auth/audience' },
  },
  {
    title: msg('Crea el cliente'),
    text: msg('Pulsa «Crear cliente» y elige el tipo «Aplicación de escritorio». Uno de tipo «Aplicación web» no sirve.'),
    link: { label: msg('Abrir Clientes'), url: 'https://console.developers.google.com/auth/clients' },
  },
  {
    title: msg('Copia el ID y el secreto'),
    text: msg('Los dos tienen que ser del mismo cliente. Google solo enseña el secreto entero al crearlo. Pégalos aquí abajo y pulsa «Guardar ID de cliente».'),
  },
  {
    title: msg('Autoriza el acceso'),
    text: msg('Pulsa «Continuar en el navegador» y elige tu cuenta. Si aparece una casilla para los contactos, márcala.'),
  },
];

export const MICROSOFT_CLIENT_STEPS: readonly ClientStep[] = [
  {
    title: msg('Registra una aplicación'),
    text: msg('En Microsoft Entra, abre «Registros de aplicaciones» y pulsa «Nuevo registro». El nombre es libre.'),
    link: { label: msg('Abrir Microsoft Entra'), url: 'https://entra.microsoft.com' },
  },
  {
    title: msg('Elige los tipos de cuenta'),
    text: msg('Marca «Cualquier inquilino de Entra ID + cuentas personales de Microsoft». Con otra opción pueden fallar las cuentas de Outlook.com.'),
  },
  {
    title: msg('Añade la dirección de vuelta'),
    text: msg('En Autenticación, pulsa «Agregar URI de redirección», elige «Aplicaciones móviles y de escritorio» y escribe http://localhost/oauth. Las otras plataformas no sirven.'),
  },
  {
    title: msg('Copia el ID'),
    text: msg('En Información general, copia el «Identificador de aplicación (cliente)». No hace falta ningún secreto. Pégalo aquí abajo y pulsa «Guardar ID de cliente».'),
  },
  {
    title: msg('Autoriza el acceso'),
    text: msg('Pulsa «Continuar en el navegador», elige tu cuenta y acepta los permisos.'),
  },
];

const GOOGLE_CLIENT_PROBLEMS: readonly ClientProblem[] = [
  { code: 'redirect_uri_mismatch', fix: msg('El cliente no es de tipo «Aplicación de escritorio». Crea otro (paso 4).') },
  { code: 'access_denied', fix: msg('Tu correo no está entre los usuarios de prueba, o cancelaste el permiso (paso 3).') },
  { code: 'invalid_client', fix: msg('El ID y el secreto no son del mismo cliente, o falta algún carácter (paso 5).') },
];

export function providerById(id: ProviderId): ProviderInfo {
  const provider = PROVIDERS.find((candidate) => candidate.id === id);
  if (provider === undefined) throw new Error(`Unknown provider: ${id}`);
  return provider;
}

export function isOAuth(provider: ProviderInfo): boolean {
  return provider.kind === 'oauth';
}

export function clientIdField(provider: ProviderInfo): 'googleClientId' | 'microsoftClientId' | null {
  if (provider.id === 'google') return 'googleClientId';
  if (provider.id === 'microsoft') return 'microsoftClientId';
  return null;
}

export function clientIdConfigured(provider: ProviderInfo, settings: ContactosSettings): boolean {
  const field = clientIdField(provider);
  return field !== null && settings[field].trim() !== '';
}

export function clientIdSteps(provider: ProviderInfo): readonly ClientStep[] {
  if (provider.id === 'google') return GOOGLE_CLIENT_STEPS;
  if (provider.id === 'microsoft') return MICROSOFT_CLIENT_STEPS;
  return [];
}

export function clientIdProblems(provider: ProviderInfo): readonly ClientProblem[] {
  return provider.id === 'google' ? GOOGLE_CLIENT_PROBLEMS : [];
}

export interface CardDavInput {
  server: string;
  username: string;
  password: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Valida los campos de un proveedor CardDAV; devuelve la clave del mensaje o null. */
export function validateCardDav(provider: ProviderInfo, input: CardDavInput): string | null {
  if (provider.askServer) {
    const server = input.server.trim();
    if (server === '' && provider.server === null) return msg('Escribe el servidor.');
    if (server !== '' && !/^https?:\/\//i.test(server)) return msg('La dirección del servidor debe empezar por https://.');
  }
  const user = input.username.trim();
  if (user === '') return provider.usesEmail ? msg('Escribe el correo.') : msg('Escribe el usuario.');
  if (provider.usesEmail && !EMAIL_RE.test(user)) return msg('Ese correo no es válido. Revisa que sea como nombre@dominio.com.');
  if (input.password === '') return msg('Escribe la contraseña.');
  return null;
}

export function resolveServer(provider: ProviderInfo, input: string): string {
  if (provider.askServer && input.trim() !== '') return input.trim();
  return provider.server ?? input.trim();
}
