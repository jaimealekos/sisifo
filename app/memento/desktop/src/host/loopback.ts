// Servidor OAuth por loopback: escucha en 127.0.0.1 (puerto efímero), recibe la
// redirección de Google en `/oauth` y resuelve con la URL completa. Se cierra solo.

import { createServer } from 'node:http';
import { language, t } from '../i18n/index.ts';

/** Tiempo máximo de espera del código de autorización (5 min). */
const DEFAULT_TIMEOUT_MS = 5 * 60_000;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function page(appName: string): string {
  const lang = language() === 'en' ? 'en' : 'es';
  const message = t('Ya puedes volver a Memento.').replace(/Memento/g, appName);
  return '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8">'
    + '<title>' + escapeHtml(appName) + '</title></head><body><p>'
    + escapeHtml(message) + '</p></body></html>';
}

export interface LoopbackSession {
  /** URL de redirección registrada en Google (`http://127.0.0.1:<puerto>/oauth`). */
  redirectUri: string;
  /** URL completa recibida en `/oauth`, con `code` y `state`. */
  result: Promise<string>;
  /** Cierra el servidor; idempotente. */
  close(): Promise<void>;
}

export function startLoopback(
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  appName: string = 'Memento',
): Promise<LoopbackSession> {
  return new Promise((resolveSession, rejectSession) => {
    let port = 0;
    let closed = false;
    let settled = false;
    let resolveResult!: (url: string) => void;
    let rejectResult!: (error: Error) => void;
    const result = new Promise<string>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });

    const close = (): Promise<void> => new Promise((resolve) => {
      if (closed) {
        resolve();
        return;
      }
      closed = true;
      clearTimeout(timer);
      server.close(() => resolve());
    });

    const server = createServer((req, res) => {
      const raw = req.url ?? '';
      if (new URL(raw, `http://127.0.0.1:${port}`).pathname !== '/oauth') {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(t('No encontrado'));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page(appName));
      if (!settled) {
        settled = true;
        resolveResult(new URL(raw, `http://127.0.0.1:${port}`).toString());
        void close();
      }
    });

    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      if (settled) return;
      settled = true;
      rejectResult(new Error(t('Se agotó el tiempo para completar el acceso; vuelve a intentarlo.')));
      void close();
    }, timeoutMs);
    (timer as unknown as { unref?: () => void }).unref?.();

    server.on('error', (error) => {
      clearTimeout(timer);
      rejectSession(error);
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        rejectSession(new Error(t('No se pudo abrir el servidor de autorización.')));
        return;
      }
      port = address.port;
      resolveSession({ redirectUri: `http://127.0.0.1:${port}/oauth`, result, close });
    });
  });
}
