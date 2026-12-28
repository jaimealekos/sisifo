// Bandeja única de Sísifo: «Mostrar Sísifo», un submenú por app y «Salir».
// `buildMenuTemplate` es pura y se prueba sin Electron; `createSuiteTray` carga Electron
// en caliente para que las pruebas puedan importar este módulo sin el runtime.

import type { Menu, MenuItemConstructorOptions, Tray } from 'electron';
import type { TrayEntry } from './suite-contract.ts';
import { t } from './i18n/index.ts';

export interface SuiteTrayApp {
  id: string;
  name: string;
  trayEntries: readonly TrayEntry[];
}

export interface SuiteTrayDeps {
  apps: readonly SuiteTrayApp[];
  iconPath: string; // resources/sisifo.ico (lo genera suite-build a partir del icono de Memento con la letra S)
  toggleWindow(): void; // clic izquierdo
  activate(id: string): void;
  command(appId: string, entryId: string): void;
  quit(): void;
}

/** Plantilla del menú de la bandeja; pura para poder probarla sin Electron. */
export function buildMenuTemplate(deps: SuiteTrayDeps): MenuItemConstructorOptions[] {
  const template: MenuItemConstructorOptions[] = [
    { label: t('Mostrar Sísifo'), click: () => deps.toggleWindow() },
  ];
  for (const app of deps.apps) {
    template.push({
      label: app.name,
      submenu: [
        { label: t('Abrir {name}', { name: app.name }), click: () => deps.activate(app.id) },
        ...app.trayEntries.map((entry) => ({
          label: entry.label,
          click: () => deps.command(app.id, entry.id),
        })),
      ],
    });
  }
  template.push({ type: 'separator' }, { label: t('Salir'), click: () => deps.quit() });
  return template;
}

export interface SuiteTrayHandle {
  destroy(): void;
  /** Vuelve a montar el menú con las apps vigentes en `deps`. */
  setMenu(): void;
}

/** Crea la bandeja real. Devuelve el asa al momento; el icono se monta en cuanto Electron carga. */
export function createSuiteTray(deps: SuiteTrayDeps): SuiteTrayHandle {
  let tray: Tray | null = null;
  let buildMenu: ((template: MenuItemConstructorOptions[]) => Menu) | null = null;
  let destroyed = false;

  const applyMenu = (): void => {
    if (destroyed || tray === null || buildMenu === null) return;
    tray.setContextMenu(buildMenu(buildMenuTemplate(deps)));
  };

  void import('electron')
    .then(({ Tray: TrayClass, Menu: MenuClass }) => {
      if (destroyed) return;
      tray = new TrayClass(deps.iconPath);
      tray.setToolTip('Sísifo'); // sin traducir
      buildMenu = (template) => MenuClass.buildFromTemplate(template);
      tray.on('click', () => deps.toggleWindow());
      applyMenu();
    })
    .catch((error: unknown) => {
      console.error('No se pudo crear la bandeja de Sísifo:', error);
    });

  return {
    destroy(): void {
      destroyed = true;
      tray?.destroy();
      tray = null;
      buildMenu = null;
    },
    setMenu(): void {
      applyMenu();
    },
  };
}
