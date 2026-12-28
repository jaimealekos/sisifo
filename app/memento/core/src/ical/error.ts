// Error de lectura o edición de un recurso iCalendar.
// `href` es el recurso afectado; null cuando la operación no procede de uno.

export class IcsError extends Error {
  readonly href: string | null;

  constructor(message: string, href: string | null = null) {
    super(message);
    this.name = 'IcsError';
    this.href = href;
  }
}
