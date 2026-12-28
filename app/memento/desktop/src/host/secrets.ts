// Secretos por cuenta en `secrets.json` (caldav: contraseña; google: tokens OAuth en JSON).
// El cifrado lo inyecta `main` (ver file-crypto.ts). Sin cifrado disponible el secreto se guarda
// solo en memoria (nunca en disco): la cuenta sincroniza esta sesión y la contraseña se vuelve a
// pedir en cada arranque.

import { readFile } from 'node:fs/promises';
import { writeAtomic } from '@memento/core/node';

/** Cifrado de textos (p. ej. safeStorage en Electron). */
export interface TextCrypto {
  available(): boolean;
  encrypt(text: string): string; // base64
  decrypt(b64: string): string;
}

/** Cifrado de los secretos con sus dos modos: protegido por Windows o portátil. */
export interface HostCrypto extends TextCrypto {
  portable(): boolean;
  /** Cambia con qué se cifra desde ahora; lo ya cifrado se sigue pudiendo leer. */
  setPortable(portable: boolean): Promise<void>;
  /** Borra la clave portátil: lo cifrado con ella deja de poder leerse. */
  discardKey(): Promise<void>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export class Secrets {
  private readonly file: string;
  private readonly crypto: HostCrypto;
  private values = new Map<string, string>();
  private enabled: boolean;
  /** Cola de cambios: guardar un token no se cruza con un cambio de modo. */
  private chain: Promise<void> = Promise.resolve();

  private constructor(file: string, crypto: HostCrypto, enabled: boolean) {
    this.file = file;
    this.crypto = crypto;
    this.enabled = enabled;
  }

  static async open(file: string, crypto: HostCrypto): Promise<Secrets> {
    if (!crypto.available()) return new Secrets(file, crypto, false);
    const secrets = new Secrets(file, crypto, true);
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      if (error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
        return secrets;
      }
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return secrets; // fichero dañado: se arranca sin secretos y se reescribe al guardar
    }
    const record = asRecord(parsed);
    if (record === null) return secrets;
    for (const [id, value] of Object.entries(record)) {
      if (typeof value === 'string') secrets.values.set(id, value);
    }
    return secrets;
  }

  /** true si el sistema puede cifrar (y por tanto persistir en disco). */
  available(): boolean {
    return this.enabled;
  }

  /** Secreto en claro o null si falta (o si el fichero no se pudo descifrar). */
  get(accountId: string): string | null {
    const stored = this.values.get(accountId);
    if (stored === undefined) return null;
    if (!this.enabled) return stored; // sin cifrado se guardó en claro, solo en memoria
    try {
      return this.crypto.decrypt(stored);
    } catch {
      return null;
    }
  }

  has(accountId: string): boolean {
    return this.get(accountId) !== null;
  }

  set(accountId: string, value: string): Promise<void> {
    return this.enqueue(() => this.store(accountId, value));
  }

  remove(accountId: string): Promise<void> {
    return this.enqueue(() => this.drop(accountId));
  }

  /** Cambia el modo de cifrado y recifra lo guardado; si falla, todo queda como estaba. */
  setPortable(portable: boolean): Promise<void> {
    return this.enqueue(async () => {
      if (portable === this.crypto.portable()) return;
      const previous = this.values;
      const plain = [...previous.keys()].map((id) => [id, this.get(id)] as const);
      await this.crypto.setPortable(portable);
      try {
        this.enabled = this.crypto.available();
        // Lo que no se puede descifrar no se conserva: se volverá a pedir la contraseña.
        this.values = new Map(
          plain.flatMap(([id, value]) => (value === null ? [] : [[id, this.crypto.encrypt(value)]])),
        );
        await this.persist();
      } catch (error) {
        this.values = previous;
        await this.crypto.setPortable(!portable);
        this.enabled = this.crypto.available();
        if (portable) await this.crypto.discardKey();
        throw error;
      }
      if (!portable) await this.crypto.discardKey();
    });
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.chain.then(task);
    this.chain = run.catch(() => {}); // el error lo recibe quien pidió el cambio
    return run;
  }

  private async store(accountId: string, value: string): Promise<void> {
    if (!this.enabled) {
      // Sin cifrado no se escribe en disco; el secreto vive solo esta sesión.
      this.values.set(accountId, value);
      return;
    }
    this.values.set(accountId, this.crypto.encrypt(value));
    await this.persist();
  }

  private async drop(accountId: string): Promise<void> {
    if (!this.enabled) {
      this.values.delete(accountId);
      return;
    }
    if (this.values.delete(accountId)) await this.persist();
  }

  private async persist(): Promise<void> {
    await writeAtomic(this.file, JSON.stringify(Object.fromEntries(this.values)));
  }
}
