// Errores compartidos del núcleo. Mensajes traducibles: qué falló y cómo corregirlo.

import { t } from './i18n/index.ts';

/** La ruta no cumple las reglas del contrato. */
export class InvalidPathError extends Error {
  readonly path: string;
  readonly reason: string;
  constructor(path: string, reason: string) {
    super(t('Ruta no válida «{path}»: {reason}. Cambia el nombre del fichero o carpeta.', { path, reason }));
    this.name = 'InvalidPathError';
    this.path = path;
    this.reason = reason;
  }
}

/** El fichero pedido no existe en la carpeta del vault. */
export class FileNotFoundError extends Error {
  readonly path: string;
  constructor(path: string) {
    super(t('No existe el fichero «{path}» en el vault.', { path }));
    this.name = 'FileNotFoundError';
    this.path = path;
  }
}

/** La carpeta del vault no está accesible o aparece vacía con el índice lleno. Nunca se borra nada. */
export class VaultUnavailableError extends Error {
  readonly detail: string;
  constructor(detail: string) {
    super(t('El vault no está disponible ({detail}). Comprueba que la carpeta existe y es accesible; no se ha sincronizado nada.', { detail }));
    this.name = 'VaultUnavailableError';
    this.detail = detail;
  }
}

/** Fallo de red o tiempo de espera agotado: el servidor no respondió. */
export class NetworkError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(t('Sin conexión con el servidor de Codice: {message}. Comprueba Tailscale y que el NAS está encendido.', { message }), options);
    this.name = 'NetworkError';
  }
}

/** El servidor respondió con un error del protocolo (docs/protocolo.md, sección Errores). */
export class ServerError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, serverMessage: string) {
    super(t('El servidor respondió {status} {code}: {message}', { status, code, message: serverMessage }));
    this.name = 'ServerError';
    this.status = status;
    this.code = code;
  }
}
