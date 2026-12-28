// Utilidades compartidas para errores del sistema de ficheros de Node.

/** true si el error trae un código errno de la lista (p. ej. 'ENOENT'). */
export function isErrno(error: unknown, ...codes: string[]): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code !== undefined && codes.includes(code);
}
