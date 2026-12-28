// Bandeja del sistema: icono, clic para mostrar/ocultar, menú y tooltip con los eventos de hoy.
// El modelo del menú (`trayMenuModel`) es puro y se prueba con Node; Electron se carga en
// tiempo de ejecución dentro de `createTray` para que el módulo se pueda importar sin él.

import type { MenuItemConstructorOptions, Tray } from 'electron';
import { t } from './i18n/index.ts';
import type { TrayEntry } from './suite-contract.ts';

/** Elemento del menú de la bandeja; el separador no tiene ni id ni etiqueta. */
export type TrayMenuEntry = { id: string; label: string } | { separator: true };

/** Acciones que dispara el menú; `main` las conecta con la ventana, el módulo y el cierre. */
export interface TrayActions {
  showWindow(): void;
  toggleWindow(): void;
  /** Acción de la app (las entradas de `AppModule.trayEntries`). */
  command(id: string): void;
  quit(): void;
}

/** Bandeja viva: `refresh` recompone el tooltip y `destroy` la retira. */
export interface TrayHandle {
  refresh(): void;
  /** Vuelve a cargar el icono (cambio de tema de la barra de tareas). */
  updateIcon(): void;
  destroy(): void;
}

/** Intervalo de refresco del tooltip, en ms. */
export const TOOLTIP_REFRESH_MS = 60_000;

/** Menú de la bandeja: abrir, las acciones de la app, separador y salir, en este orden. */
export function trayMenuModel(entries: readonly TrayEntry[]): TrayMenuEntry[] {
  return [
    { id: 'open', label: t('Abrir Memento') },
    ...entries.map((entry) => ({ id: entry.id, label: entry.label })),
    { separator: true },
    { id: 'quit', label: t('Salir') },
  ];
}

function onMenuEntry(entry: TrayMenuEntry, actions: TrayActions): void {
  if ('separator' in entry) return;
  if (entry.id === 'open') actions.showWindow();
  else if (entry.id === 'quit') actions.quit();
  else actions.command(entry.id);
}

function menuTemplate(entries: readonly TrayEntry[], actions: TrayActions): MenuItemConstructorOptions[] {
  return trayMenuModel(entries).map((entry) => 'separator' in entry
    ? { type: 'separator' as const }
    : { label: entry.label, click: () => onMenuEntry(entry, actions) });
}

export interface CreateTrayOptions {
  /** Acciones que ofrece la app independientes de mostrar/ocultar y salir. */
  entries: readonly TrayEntry[];
  /** Ruta del icono según el tema de la barra de tareas; se vuelve a leer en `updateIcon`. */
  iconPath(): string;
  fallbackIconPath: string;
  tooltip(): string;
  actions: TrayActions;
}

/** Crea la bandeja; usa `fallbackIconPath` si falta el icono de `iconPath()`. */
export async function createTray(options: CreateTrayOptions): Promise<TrayHandle> {
  const { Tray: TrayClass, Menu, nativeImage } = await import('electron');
  const loadIcon = () => {
    const icon = nativeImage.createFromPath(options.iconPath());
    return icon.isEmpty() ? nativeImage.createFromPath(options.fallbackIconPath) : icon;
  };
  const tray: Tray = new TrayClass(loadIcon());

  const refresh = (): void => {
    tray.setToolTip(options.tooltip());
  };
  refresh();
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate(options.entries, options.actions)));
  tray.on('click', () => options.actions.toggleWindow());

  const timer = setInterval(refresh, TOOLTIP_REFRESH_MS);
  return {
    refresh,
    updateIcon: () => tray.setImage(loadIcon()),
    destroy: () => {
      clearInterval(timer);
      tray.destroy();
    },
  };
}
