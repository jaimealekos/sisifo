// Direcciones `mailto:` que Windows pasa a Sísifo: se leen y se convierten en la dirección de
// redacción de cada proveedor. Puro: sin Electron, sin red y sin estado.

import { providerById } from './providers.ts';
import type { ProviderId } from './providers.ts';

/** Campos que se pasan a la redacción; cualquier otro se ignora. */
export interface MailDraft {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
}

const SCHEME = /^mailto:/i;

function isDraftField(name: string): name is keyof MailDraft {
  return name === 'to' || name === 'cc' || name === 'bcc' || name === 'subject' || name === 'body';
}

/**
 * Lee una dirección `mailto:`; null si no lo es o está mal codificada. No usa `URLSearchParams`:
 * en `mailto:` el signo `+` es literal (ana+compras@…), no un espacio.
 */
export function parseMailto(url: string): MailDraft | null {
  if (!SCHEME.test(url)) return null;
  const rest = url.replace(SCHEME, '');
  const queryAt = rest.indexOf('?');
  const draft: MailDraft = { to: '', cc: '', bcc: '', subject: '', body: '' };
  try {
    draft.to = decodeURIComponent(queryAt === -1 ? rest : rest.slice(0, queryAt));
    const query = queryAt === -1 ? '' : rest.slice(queryAt + 1);
    for (const pair of query.split('&')) {
      const equalsAt = pair.indexOf('=');
      if (equalsAt === -1) continue;
      const name = pair.slice(0, equalsAt).toLowerCase();
      if (!isDraftField(name)) continue;
      const value = decodeURIComponent(pair.slice(equalsAt + 1));
      draft[name] = name === 'to' && draft.to !== '' ? `${draft.to},${value}` : value;
    }
  } catch {
    return null; // porcentaje mal codificado: decodeURIComponent no puede leerlo
  }
  return draft;
}

function queryOf(fields: readonly (readonly [string, string])[]): string {
  return fields
    .filter(([, value]) => value !== '')
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&');
}

/** Dirección de redacción ya rellena; null si el proveedor no tiene ninguna. */
export function composeUrl(provider: ProviderId, draft: MailDraft): string | null {
  const info = providerById(provider);
  if (info.compose === null) return null;
  const { to, cc, bcc, subject, body } = draft;
  if (provider === 'gmail') {
    const query = queryOf([['to', to], ['cc', cc], ['bcc', bcc], ['su', subject], ['body', body]]);
    return `${info.home}?view=cm&fs=1&${query}`;
  }
  return `${info.compose}?${queryOf([['to', to], ['cc', cc], ['bcc', bcc], ['subject', subject], ['body', body]])}`;
}
