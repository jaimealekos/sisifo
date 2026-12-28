// Guion inyectado en el Gmail web para avisar al instante del recuento de no leídos.
// Observa el enlace de Recibidos de la barra lateral y lo comunica por `console.info`.
// Sin Electron ni estado: se prueba con DOM y temporizadores falsos.

/** Prefijo del mensaje que emite el guion por `console.info`. */
export const UNREAD_MARKER = '__sisifo_unread__';

const UNREAD_MESSAGE_PATTERN = /^__sisifo_unread__:(\d{1,7})$/;

/** Recuento de un mensaje del guion; `null` si el texto no tiene la forma estricta. */
export function parseUnreadMessage(message: string): number | null {
  const match = UNREAD_MESSAGE_PATTERN.exec(message);
  if (match === null) return null;
  const count = Number.parseInt(match[1]!, 10);
  return Number.isSafeInteger(count) ? count : null;
}

const LABELS = JSON.stringify([
  'Recibidos', // sin traducir
  'Bandeja de entrada', // sin traducir
  'Inbox', // sin traducir
  "Safata d'entrada", // sin traducir
  'Caixa de entrada', // sin traducir
  'Boîte de réception', // sin traducir
  'Posteingang', // sin traducir
  'Posta in arrivo', // sin traducir
]);

/** Guion autoejecutable; se inyecta una vez por página y no emite si no hay enlace válido. */
export const UNREAD_HOOK = `(() => {
  if (String(location.hostname).toLowerCase() !== 'mail.google.com') return;
  if (window.__sisifoUnreadHook) return;
  window.__sisifoUnreadHook = true;
  const PREFIX = ${JSON.stringify(`${UNREAD_MARKER}:`)};
  const LABELS = ${LABELS};
  const hasLabel = (label) => {
    const text = String(label || '').trim().toLocaleLowerCase();
    return LABELS.some((prefix) => text.startsWith(prefix.toLocaleLowerCase()));
  };
  const parseCount = (label) => {
    const match = /(\\d[\\d.,\\u2009\\u202f\\u00a0]*)/.exec(label || '');
    if (match === null) return 0;
    const digits = match[1].replace(/[^\\d]/g, '');
    const value = parseInt(digits, 10);
    return Number.isFinite(value) ? value : 0;
  };
  let last = null;
  let emitted = false;
  let timer = null;
  const check = () => {
    timer = null;
    let label = null;
    for (const link of document.querySelectorAll('a[href$="#inbox"]')) {
      const candidate = link.getAttribute('aria-label') || '';
      if (hasLabel(candidate)) {
        label = candidate;
        break;
      }
    }
    if (label === null) return;
    const count = parseCount(label);
    if (emitted && last === count) return;
    emitted = true;
    last = count;
    console.info(PREFIX + count);
  };
  const schedule = () => {
    if (timer !== null) return;
    timer = setTimeout(check, 100);
  };
  if (document.body === null) return;
  const observer = new MutationObserver(() => schedule());
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-label', 'href'],
  });
  schedule();
})();`;
