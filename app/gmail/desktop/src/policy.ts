// Reglas puras de correo: agente de usuario, navegación dentro o fuera, no leídos,
// cuenta desde el título, permisos y zoom. Sin Electron, sin red y sin estado; no lanza nunca.

import { t } from './i18n/index.ts';
import type { AppStatus } from './suite-contract.ts';
import { providerById } from './providers.ts';
import type { Provider, ProviderId } from './providers.ts';

/** URL inicial de Gmail (proveedor por defecto). */
export const GMAIL_HOME = 'https://mail.google.com/mail/u/0/';
/** URL de redacción nueva de Gmail (orden de bandeja «compose»). */
export const GMAIL_COMPOSE = 'https://mail.google.com/mail/u/0/#inbox?compose=new';
/** Límites del nivel de zoom de Chromium (0 = 100 %; cada paso ≈ 20 %). */
export const ZOOM_MIN = -3;
export const ZOOM_MAX = 4;
export const ZOOM_STEP = 0.5;

const DEFAULT_PROVIDER: ProviderId = 'gmail';

export type NavigationDecision =
  | { kind: 'in-app' } // se navega dentro de la invitada
  | { kind: 'external'; url: string } // se cancela y se abre `url` en el navegador del sistema
  | { kind: 'block' }; // se cancela sin más

/** Tokens de agente de usuario que se conservan; el resto se elimina. */
const KEPT_UA_TOKENS = new Set(['Mozilla', 'AppleWebKit', 'Chrome', 'Safari', 'Gecko']);

/** Permisos que una invitada puede pedir a la sesión de su cuenta. */
const ALLOWED_PERMISSIONS = new Set([
  'notifications',
  'clipboard-sanitized-write',
  'clipboard-read',
  'fullscreen',
]);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UNREAD_LABELS = 'Recibidos|Bandeja de entrada|Inbox'; // sin traducir
const UNREAD_WITH_COUNT = new RegExp(`^(?:${UNREAD_LABELS})\\s+\\((\\d[\\d.,\\u00a0\\u2009\\u202f]*)\\)`, 'i');
const UNREAD_WITHOUT_COUNT = new RegExp(`^(?:${UNREAD_LABELS})\\s+[–-](?:\\s|$)`, 'i');
const LEADING_COUNT = /^\((\d[\d.,\u00a0\u2009\u202f]*)\)/;
const LABEL_WITH_COUNT = new RegExp(`^(?:${UNREAD_LABELS})\\s*\\((\\d[\\d.,\\u00a0\\u2009\\u202f]*)\\)`, 'i');
const LABEL_WITHOUT_COUNT = new RegExp(`^(?:${UNREAD_LABELS})(?:\\s+[-–—]|\\s*:|$)`, 'i');

/** Quita del agente de usuario los tokens ajenos a Chrome (Electron, Sisifo…). */
export function chromeUserAgent(electronUa: string): string {
  const cleaned = electronUa.replace(/\b([A-Za-z][A-Za-z0-9._-]*)\/[^\s()]+/g, (token, name: string) =>
    KEPT_UA_TOKENS.has(name) ? token : '',
  );
  return cleaned.replace(/\s{2,}/g, ' ').trim();
}

function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function isHttpUrl(url: string): boolean {
  const parsed = parseUrl(url);
  return parsed !== null && (parsed.protocol === 'https:' || parsed.protocol === 'http:');
}

function hostIn(host: string, hosts: readonly string[]): boolean {
  return hosts.includes(host);
}

function isMailHostOf(host: string, provider: Provider): boolean {
  return hostIn(host, provider.mailHosts);
}

/** true solo si la URL pertenece a un host de correo del proveedor (comparación exacta). */
export function isMailHostUrl(url: string, provider: ProviderId = DEFAULT_PROVIDER): boolean {
  const parsed = parseUrl(url);
  if (parsed === null) return false;
  return isMailHostOf(parsed.hostname.toLowerCase(), providerById(provider));
}

/** Decide si una URL se navega dentro, se abre fuera o se bloquea. */
export function classifyNavigation(
  url: string,
  provider: ProviderId = DEFAULT_PROVIDER,
  currentUrl?: string,
): NavigationDecision {
  const parsed = parseUrl(url);
  if (parsed === null) return { kind: 'block' };

  if (parsed.protocol === 'mailto:') return { kind: 'external', url };
  const isHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
  if (!isHttp) return { kind: 'block' };

  const info = providerById(provider);
  const host = parsed.hostname.toLowerCase();

  if (provider === 'gmail' && (host === 'www.google.com' || host === 'google.com')) {
    if (parsed.pathname === '/url' || parsed.pathname.startsWith('/url/')) {
      const wrapped = parsed.searchParams.get('q') ?? parsed.searchParams.get('url');
      if (wrapped !== null && isHttpUrl(wrapped)) return { kind: 'external', url: wrapped };
      return { kind: 'external', url };
    }
  }

  const current = currentUrl === undefined ? null : parseUrl(currentUrl);
  const currentIsMail = current !== null && isMailHostOf(current.hostname.toLowerCase(), info);

  // Desde una página que no es de correo (login, SSO de empresa) la navegación https se queda dentro.
  if (current !== null && !currentIsMail && parsed.protocol === 'https:') return { kind: 'in-app' };

  if (isMailHostOf(host, info) || hostIn(host, info.loginHosts)) return { kind: 'in-app' };
  if (provider === 'gmail') {
    if (host === 'www.google.com' && (parsed.pathname === '/accounts' || parsed.pathname.startsWith('/accounts/'))) {
      return { kind: 'in-app' };
    }
    if (hostIn(host, info.internalHosts)) return { kind: 'in-app' };
  } else if (!currentIsMail && hostIn(host, info.internalHosts)) {
    return { kind: 'in-app' };
  }
  return { kind: 'external', url };
}

/** true para las pantallas de inicio de sesión del proveedor. */
export function isLoginUrl(url: string, provider: ProviderId = DEFAULT_PROVIDER): boolean {
  const parsed = parseUrl(url);
  if (parsed === null) return false;
  return hostIn(parsed.hostname.toLowerCase(), providerById(provider).loginHosts);
}

/** true solo para una invitada del proveedor sobre https. */
export function isAllowedWebviewSrc(src: string, provider: ProviderId = DEFAULT_PROVIDER): boolean {
  const parsed = parseUrl(src);
  if (parsed === null || parsed.protocol !== 'https:') return false;
  const info = providerById(provider);
  const host = parsed.hostname.toLowerCase();
  return isMailHostOf(host, info) || hostIn(host, info.loginHosts);
}

function parseCount(raw: string): number | null {
  const digits = raw.replace(/[.,\u00a0\u2009\u202f]/g, '');
  const count = Number.parseInt(digits, 10);
  return Number.isNaN(count) ? null : count;
}

/** Recuento de no leídos a partir del título; conserva el anterior si no aplica. */
export function unreadFromTitle(
  title: string,
  previous: number | null,
  provider: ProviderId = DEFAULT_PROVIDER,
): number | null {
  const text = title.trim();
  if (provider === 'gmail') {
    const withCount = UNREAD_WITH_COUNT.exec(text);
    if (withCount !== null) return parseCount(withCount[1] ?? '') ?? previous;
    if (UNREAD_WITHOUT_COUNT.test(text)) return 0;
    return previous;
  }
  const leading = LEADING_COUNT.exec(text);
  if (leading !== null) return parseCount(leading[1] ?? '') ?? previous;
  const labelled = LABEL_WITH_COUNT.exec(text);
  if (labelled !== null) return parseCount(labelled[1] ?? '') ?? previous;
  if (LABEL_WITHOUT_COUNT.test(text)) return 0;
  return previous;
}

/** Estado del rail para un recuento de no leídos. */
export function unreadStatus(count: number | null): AppStatus {
  if (count === null || count <= 0) return { badge: 'none', detail: '' };
  return { badge: 'pending', detail: t('{count} sin leer', { count }) };
}

/** Primera cuenta de correo que aparece como segmento del título. */
export function accountFromTitle(title: string): string | null {
  for (const segment of title.split(/\s+[–-]\s+/)) {
    const candidate = segment.trim();
    if (EMAIL_PATTERN.test(candidate)) return candidate;
  }
  return null;
}

/** true solo para los permisos permitidos en un host de correo del proveedor. */
export function isAllowedPermission(
  permission: string,
  origin: string,
  provider: ProviderId = DEFAULT_PROVIDER,
): boolean {
  const parsed = parseUrl(origin);
  if (parsed === null) return false;
  const info = providerById(provider);
  if (!isMailHostOf(parsed.hostname.toLowerCase(), info)) return false;
  return ALLOWED_PERMISSIONS.has(permission);
}

/** Ajusta el nivel de zoom al paso más cercano y a los límites de Chromium. */
export function clampZoom(level: number): number {
  if (!Number.isFinite(level)) return 0;
  const rounded = Math.round(level / ZOOM_STEP) * ZOOM_STEP;
  const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, rounded));
  return clamped === 0 ? 0 : clamped;
}
