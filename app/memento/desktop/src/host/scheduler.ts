// Recordatorios: cada 30 s mira las alarmas vencidas y muestra una notificación por
// clave aún no disparada. Las claves disparadas se persisten para no repetirlas.

import { zonedParts } from '@memento/core';
import type { OccurrenceRef } from '@memento/core';
import type { DueAlarm } from '@memento/core/node';
import { t } from '../i18n/index.ts';

/** Periodo de comprobación. */
const CHECK_INTERVAL_MS = 30_000;
/** Margen tras un salto de reloj: solo se notifican las alarmas de los últimos 10 min. */
const WAKE_GAP_MS = 10 * 60_000;
/** Antigüedad máxima de una clave disparada antes de purgarla. */
const PURGE_AFTER_MS = 48 * 60 * 60_000;

export interface SchedulerDeps {
  notifications(): boolean;
  now(): number;
  timeZone(): string;
  dueAlarms(from: number, to: number): DueAlarm[];
  /** Claves ya disparadas (mutada) con su instante de disparo. */
  fired: Map<string, number>;
  persistFired(): Promise<void>;
  notify(n: { title: string; body: string; onClick: () => void }): void;
  showWindow(): void;
  /** Abre el evento de la ocurrencia en el renderer (comando `open-event`). */
  openEvent(ref: OccurrenceRef): void;
  intervalMs?: number;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

export class Scheduler {
  readonly #deps: SchedulerDeps;
  #last: number;
  #timer: ReturnType<typeof setInterval> | null = null;

  constructor(deps: SchedulerDeps) {
    this.#deps = deps;
    // La primera comprobación mira hacia atrás una ventana para no perder la alarma de este instante.
    this.#last = deps.now() - (deps.intervalMs ?? CHECK_INTERVAL_MS);
  }

  start(): void {
    if (this.#timer !== null) return;
    this.#timer = setInterval(() => {
      this.#checkSafely();
    }, this.#deps.intervalMs ?? CHECK_INTERVAL_MS);
  }

  stop(): void {
    if (this.#timer === null) return;
    clearInterval(this.#timer);
    this.#timer = null;
  }

  #checkSafely(): void {
    this.check().catch((error: unknown) => {
      console.error(
        `Memento: fallo al comprobar los recordatorios: `
        + `${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  async check(): Promise<void> {
    const now = this.#deps.now();
    const from = now - this.#last > WAKE_GAP_MS ? now - WAKE_GAP_MS : this.#last;
    this.#last = now;
    if (!this.#deps.notifications()) return;

    let dirty = false;
    for (const alarm of this.#deps.dueAlarms(from, now)) {
      if (this.#deps.fired.has(alarm.key)) continue;
      this.#deps.fired.set(alarm.key, now);
      dirty = true;
      this.#deps.notify({
        title: `${this.#clock(alarm.occurrence.start)} · ${alarm.occurrence.title}`,
        body: this.#body(alarm),
        onClick: () => {
          this.#deps.showWindow();
          this.#deps.openEvent({
            calendarId: alarm.occurrence.calendarId,
            href: alarm.occurrence.href,
            recurrenceId: alarm.occurrence.recurrenceId,
          });
        },
      });
    }

    const limit = now - PURGE_AFTER_MS;
    for (const [key, at] of this.#deps.fired) {
      if (at < limit) {
        this.#deps.fired.delete(key);
        dirty = true;
      }
    }
    if (dirty) await this.#deps.persistFired();
  }

  #body(alarm: DueAlarm): string {
    const minutes = Math.round((alarm.occurrence.start - alarm.fireAt) / 60_000);
    const location = alarm.occurrence.location;
    if (minutes <= 0) {
      return location === '' ? t('Ahora') : t('Ahora · {location}', { location });
    }
    return location === ''
      ? t('En {minutes} min', { minutes })
      : t('En {minutes} min · {location}', { minutes, location });
  }

  #clock(t: number): string {
    const parts = zonedParts(t, this.#deps.timeZone());
    return `${twoDigits(parts.hour)}:${twoDigits(parts.minute)}`;
  }
}
