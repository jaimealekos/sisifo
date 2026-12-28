// Registro de comandos y atajos del shell.
// Puro: no toca el DOM ni los módulos; recibe el contexto que implementa AppState.

import { msg, t } from '../i18n/index.ts';

/** Acciones de formato del editor que la paleta puede invocar. */
export type FormatCommand =
  | 'bold'
  | 'italic'
  | 'strikethrough'
  | 'highlight'
  | 'inline-code'
  | 'link'
  | 'task'
  | 'bullet-list'
  | 'numbered-list'
  | 'quote'
  | 'indent'
  | 'outdent'
  | 'heading-0'
  | 'heading-1'
  | 'heading-2'
  | 'heading-3'
  | 'heading-4'
  | 'heading-5'
  | 'heading-6';

/** Acceso al estado y las acciones del shell; lo implementa AppState. */
export interface CommandContext {
  openPalette(): void;
  openSwitcher(): void;
  newNote(): void;
  newFolder(): void;
  toggleMode(): void;
  openSearch(): void;
  openHistory(): void;
  exportPdf(): void;
  closeTab(): void;
  newTab(): void;
  toggleLeftSidebar(): void;
  toggleRightSidebar(): void;
  switchVault(): void;
  manageVaults(): void;
  closeVault(): void;
  syncNow(): void;
  /** Abre o enfoca la pestaña «Sincronización». */
  openSyncView(): void;
  openSettings(): void;
  setDarkMode(): void;
  setLightMode(): void;
  reloadTheme(): void;
  copyActivePath(): void;
  deleteActive(): void;
  activateNextTab(): void;
  activatePreviousTab(): void;
  reopenTab(): void;
  activateIndex(index: number): void;
  navigateBack(): void;
  navigateForward(): void;
  renameFocused(): void;
  revealFocused(): void;
  zoomIn(): void;
  zoomOut(): void;
  resetZoom(): void;
  editorFocused(): boolean;
  applyFormat(command: FormatCommand): void;
}

export interface Command {
  id: string;
  name: string;
  shortcut?: string;
  icon?: string;
  /** true: solo por atajo o menú, no aparece en la paleta. */
  hidden?: boolean;
  when?: (ctx: CommandContext) => boolean;
  run: (ctx: CommandContext) => void | Promise<void>;
}

/** Los formatos con atajo del editor. */
const FORMAT_COMMANDS: { id: string; name: string; shortcut?: string; action: FormatCommand }[] = [
  { id: 'format:bold', name: msg('Negrita'), shortcut: 'Ctrl+B', action: 'bold' },
  { id: 'format:italic', name: msg('Cursiva'), shortcut: 'Ctrl+I', action: 'italic' },
  { id: 'format:strikethrough', name: msg('Tachado'), action: 'strikethrough' },
  { id: 'format:highlight', name: msg('Resaltado'), action: 'highlight' },
  { id: 'format:inline-code', name: msg('Código en línea'), action: 'inline-code' },
  { id: 'format:link', name: msg('Enlace interno'), shortcut: 'Ctrl+K', action: 'link' },
  { id: 'format:task', name: msg('Casilla'), shortcut: 'Ctrl+L', action: 'task' },
  { id: 'format:bullet-list', name: msg('Lista con viñetas'), action: 'bullet-list' },
  { id: 'format:numbered-list', name: msg('Lista numerada'), action: 'numbered-list' },
  { id: 'format:quote', name: msg('Cita'), action: 'quote' },
  { id: 'format:indent', name: msg('Sangrar'), action: 'indent' },
  { id: 'format:outdent', name: msg('Quitar sangría'), action: 'outdent' },
  { id: 'format:heading-1', name: msg('Título 1'), action: 'heading-1' },
  { id: 'format:heading-2', name: msg('Título 2'), action: 'heading-2' },
  { id: 'format:heading-3', name: msg('Título 3'), action: 'heading-3' },
  { id: 'format:heading-4', name: msg('Título 4'), action: 'heading-4' },
  { id: 'format:heading-5', name: msg('Título 5'), action: 'heading-5' },
  { id: 'format:heading-6', name: msg('Título 6'), action: 'heading-6' },
];

/** Lista completa de comandos: 20 visibles en la paleta y el resto solo por atajo o menú. */
export function createCommands(): Command[] {
  const visible: Command[] = [
    { id: 'switcher:open', name: t('Abrir selector rápido'), shortcut: 'Ctrl+O', run: (c) => c.openSwitcher() },
    { id: 'note:new', name: t('Nota nueva'), shortcut: 'Ctrl+N', run: (c) => c.newNote() },
    { id: 'folder:new', name: t('Carpeta nueva'), run: (c) => c.newFolder() },
    {
      id: 'view:toggle-mode',
      name: t('Cambiar entre edición y lectura'),
      shortcut: 'Ctrl+E',
      run: (c) => c.toggleMode(),
    },
    { id: 'search:open', name: t('Buscar en el vault'), shortcut: t('Ctrl+Mayús+F'), run: (c) => c.openSearch() },
    {
      id: 'file:history',
      name: t('Historial de versiones de esta nota'),
      run: (c) => c.openHistory(),
    },
    { id: 'file:export-pdf', name: t('Exportar a PDF'), run: (c) => c.exportPdf() },
    { id: 'tab:close', name: t('Cerrar pestaña'), shortcut: 'Ctrl+W', run: (c) => c.closeTab() },
    { id: 'tab:new', name: t('Pestaña nueva'), shortcut: 'Ctrl+T', run: (c) => c.newTab() },
    {
      id: 'sidebar:toggle-left',
      name: t('Plegar barra lateral izquierda'),
      shortcut: t('Ctrl+Mayús+L'),
      run: (c) => c.toggleLeftSidebar(),
    },
    {
      id: 'sidebar:toggle-right',
      name: t('Mostrar barra lateral derecha'),
      run: (c) => c.toggleRightSidebar(),
    },
    { id: 'vault:switch', name: t('Cambiar de vault'), run: (c) => c.switchVault() },
    { id: 'vault:manage', name: t('Gestionar vaults'), run: (c) => c.manageVaults() },
    { id: 'vault:close', name: t('Cerrar vault'), run: (c) => c.closeVault() },
    { id: 'sync:now', name: t('Sincronizar ahora'), run: (c) => c.syncNow() },
    { id: 'sync:view', name: t('Abrir estado de sincronización'), icon: 'refresh-cw', run: (c) => c.openSyncView() },
    { id: 'settings:open', name: t('Abrir ajustes'), shortcut: 'Ctrl+,', run: (c) => c.openSettings() },
    { id: 'mode:dark', name: t('Modo oscuro'), run: (c) => c.setDarkMode() },
    { id: 'mode:light', name: t('Modo claro'), run: (c) => c.setLightMode() },
    { id: 'theme:reload', name: t('Recargar tema'), run: (c) => c.reloadTheme() },
    { id: 'file:copy-path', name: t('Copiar ruta de la nota'), run: (c) => c.copyActivePath() },
    { id: 'file:delete', name: t('Eliminar nota'), run: (c) => c.deleteActive() },
  ];

  const hidden: Command[] = [
    { id: 'palette:open', name: t('Abrir paleta de comandos'), shortcut: 'Ctrl+P', hidden: true, run: (c) => c.openPalette() },
    { id: 'tab:next', name: t('Pestaña siguiente'), shortcut: 'Ctrl+Tab', hidden: true, run: (c) => c.activateNextTab() },
    { id: 'tab:prev', name: t('Pestaña anterior'), shortcut: t('Ctrl+Mayús+Tab'), hidden: true, run: (c) => c.activatePreviousTab() },
    { id: 'tab:reopen', name: t('Reabrir pestaña cerrada'), shortcut: t('Ctrl+Mayús+T'), hidden: true, run: (c) => c.reopenTab() },
    { id: 'tab:goto-last', name: t('Ir a la última pestaña'), shortcut: 'Ctrl+9', hidden: true, run: (c) => c.activateIndex(-1) },
    { id: 'nav:back', name: t('Atrás'), shortcut: 'Alt+←', hidden: true, run: (c) => c.navigateBack() },
    { id: 'nav:forward', name: t('Adelante'), shortcut: 'Alt+→', hidden: true, run: (c) => c.navigateForward() },
    { id: 'file:rename', name: t('Renombrar'), shortcut: 'F2', hidden: true, run: (c) => c.renameFocused() },
    { id: 'file:reveal', name: t('Mostrar en el Explorador de Windows'), hidden: true, run: (c) => c.revealFocused() },
    { id: 'zoom:in', name: t('Ampliar'), shortcut: 'Ctrl+=', hidden: true, run: (c) => c.zoomIn() },
    { id: 'zoom:out', name: t('Reducir'), shortcut: 'Ctrl+-', hidden: true, run: (c) => c.zoomOut() },
    { id: 'zoom:reset', name: t('Restablecer zoom'), shortcut: 'Ctrl+0', hidden: true, run: (c) => c.resetZoom() },
  ];

  for (let index = 0; index < 8; index += 1) {
    hidden.push({
      id: `tab:goto-${index + 1}`,
      name: t('Ir a la pestaña {number}', { number: index + 1 }),
      shortcut: `Ctrl+${index + 1}`,
      hidden: true,
      run: (c) => c.activateIndex(index),
    });
  }

  for (const format of FORMAT_COMMANDS) {
    hidden.push({
      id: format.id,
      name: t(format.name),
      shortcut: format.shortcut,
      hidden: true,
      when: (c) => c.editorFocused(),
      run: (c) => c.applyFormat(format.action),
    });
  }

  return [...visible, ...hidden];
}

const KEY_ALIASES: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Enter: '↵',
  Escape: 'Esc',
};

function normalizeKey(key: string): string {
  if (key === ' ') return t('Espacio');
  const alias = KEY_ALIASES[key];
  if (alias !== undefined) return alias;
  return key.length === 1 ? key.toUpperCase() : key;
}

/** Normaliza un evento de teclado a «Ctrl+Mayús+P» y busca el comando; null si no hay. */
export function matchShortcut(
  e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean },
  commands: Command[],
): Command | null {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push(t('Mayús'));
  parts.push(normalizeKey(e.key));
  const combo = parts.join('+');
  return commands.find((command) => command.shortcut === combo) ?? null;
}
