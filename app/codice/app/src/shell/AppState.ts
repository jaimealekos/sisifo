// Composición del estado y contexto React del shell.
// Reúne vault, ajustes, workspace, documentos, configuración y tema, y expone las acciones
// que usan las vistas. La lógica vive en hooks con una responsabilidad cada uno (./hooks).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { FileStat } from '@codice/core';
import { decodeText, encodeText, FileNotFoundError } from '@codice/core';
import type { DeviceSettings, Platform, VaultHost, VaultRef } from '../platform.ts';
import type { NoticeKind } from '../components/index.ts';
import { useNotices } from '../components/index.ts';
import { DocumentStore } from '../documents/index.ts';
import {
  indentList,
  insertLink,
  outdentList,
  setHeading,
  toggleBold,
  toggleBulletList,
  toggleHighlight,
  toggleInlineCode,
  toggleItalic,
  toggleNumberedList,
  toggleQuote,
  toggleStrikethrough,
  toggleTask as editorToggleTask,
} from '../editor/index.ts';
import type { StateCommand } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import {
  renderMarkdown,
  type Frontmatter,
  type Heading,
  type LinkTarget,
  type RenderContext,
} from '../markdown/index.ts';
import { buildTree, type SortOrder, type TreeNode } from '../vault/index.ts';
import { VaultConfig } from '../vault/index.ts';
import type { ViewMode } from '../workspace/index.ts';
import { createCommands, matchShortcut, type Command, type CommandContext, type FormatCommand } from './commands.ts';
import { SYNC_VIEW_PATH } from './views/sync/sync-model.ts';
import { runSafely } from './hooks/safely.ts';
import { t } from '../i18n/index.ts';
import { useWorkspace } from './hooks/useWorkspace.ts';
import { usePdfExport } from './hooks/usePdfExport.ts';
import { useTheme, type ThemeSummary } from './hooks/useTheme.ts';
import { useVaultActions } from './hooks/useVaultActions.ts';
import { useDocuments } from './hooks/useDocuments.ts';
import { useVaultSession, type SyncSummary } from './hooks/useVaultSession.ts';

export type { SyncSummary } from './hooks/useVaultSession.ts';
export type { ThemeSummary } from './hooks/useTheme.ts';

const MOBILE_MAX_WIDTH = 768;
const DEFAULT_WINDOW_WIDTH = 1280;
const ZOOM_DEFAULT = 100;
const ZOOM_STEP = 10;

export type SwitcherMode = 'file' | 'folder';
export type SettingsSectionKind = 'appearance' | 'editor' | 'sync' | 'about';

/** Todo lo que las vistas del shell necesitan del contenedor. */
export interface Shell {
  platform: Platform;
  settings: DeviceSettings;
  host: VaultHost;
  ref: VaultRef;
  documents: DocumentStore;
  config: VaultConfig;
  workspace: import('../workspace/index.ts').WorkspaceState;
  dispatch(action: import('../workspace/index.ts').WorkspaceAction): void;
  activeTab: import('../workspace/index.ts').Tab | null;
  activePath: string | null;
  activeText: string;
  loadedPath: string | null;
  activeKind: 'markdown' | 'text' | 'image' | 'other' | null;
  readerHtml: string;
  headings: Heading[];
  frontmatter: Frontmatter | null;
  files: Map<string, FileStat>;
  tree: TreeNode;
  folders: import('../vault/index.ts').FolderConfig;
  sortOrder: SortOrder;
  setSortOrder(order: SortOrder): void;
  sync: SyncSummary;
  conflicts: import('../documents/index.ts').ConflictCopy[];
  theme: ThemeSummary;
  settingsSection: SettingsSectionKind | null;
  openSettings(section?: SettingsSectionKind): void;
  closeSettings(): void;
  managerOpen: boolean;
  missing: VaultRef | null;
  closeManager(): void;
  openManager(): void;
  vaultMenuAnchor: HTMLElement | null;
  openVaultMenu(anchor: HTMLElement): void;
  closeVaultMenu(): void;
  paletteOpen: boolean;
  openPalette(): void;
  closePalette(): void;
  switcher: { mode: SwitcherMode; source: string | null } | null;
  openSwitcher(): void;
  openFolderSwitcher(source: string): void;
  closeSwitcher(): void;
  historyPath: string | null;
  openHistory(): void;
  closeHistory(): void;
  /** Hay una nota de Markdown abierta y la plataforma exporta a PDF. */
  canExportPdf: boolean;
  exportPdf(): Promise<void>;
  conflict: import('../documents/index.ts').ConflictCopy | null;
  openConflict(copy: import('../documents/index.ts').ConflictCopy): void;
  closeConflict(): void;
  iconPicker: { folder: string; current: string | null } | null;
  openIconPicker(folder: string, current: string | null): void;
  closeIconPicker(): void;
  searchQuery: string | null;
  openSearch(query?: string): void;
  closeSearch(): void;
  newFolderPrompt: boolean;
  openNewFolder(): void;
  closeNewFolder(): void;
  deleteTarget: string | null;
  requestDelete(path: string): void;
  closeDelete(): void;
  renameRequest: number;
  requestRename(): void;
  activateTreeItem(id: string, ctrl: boolean): void;
  toggleExpanded(path: string): void;
  openPath(path: string, opts?: { newTab?: boolean; mode?: ViewMode }): void;
  createNote(folder: string, name?: string): Promise<void>;
  createFolder(parent: string, name: string): Promise<string>;
  rename(path: string, newName: string): Promise<string>;
  move(path: string, target: string): Promise<void>;
  duplicate(path: string): Promise<void>;
  trash(path: string): Promise<void>;
  setIcon(folder: string, icon: string | null): Promise<void>;
  restore(path: string, text: string): Promise<void>;
  updateActiveText(path: string, text: string): void;
  toggleTask(line: number): void;
  onInternalLink(target: string, newTab: boolean): void;
  onTag(tag: string): void;
  syncNow(): Promise<void>;
  /** Abre o enfoca la pestaña «Sincronización» (ruta reservada `:sync`). */
  openSyncView(): void;
  confirmDeletes(): void;
  setTheme(name: string | null): Promise<void>;
  reloadThemes(): Promise<void>;
  createTheme(name: string): Promise<void>;
  importTheme(): Promise<void>;
  switchVault(target: VaultRef): Promise<void>;
  reopenVault(target: VaultRef): Promise<void>;
  closeVault(): Promise<void>;
  forgetVault(target: VaultRef): Promise<void>;
  setColorMode(mode: DeviceSettings['colorMode']): void;
  setZoom(zoom: number): void;
  applySettings(next: DeviceSettings): void;
  registerEditorView(view: EditorView | null): void;
  notify(message: string, kind?: NoticeKind): void;
  resolveLink(link: LinkTarget, fromPath: string): string | null;
  resourceUrl(path: string): string;
  embedSource(path: string): string | null;
  headingScroll: string | null;
  scrollToHeading(line: number): void;
  commands: Command[];
  runCommand(command: Command): void;
}

export interface ShellRuntime {
  phase: 'loading' | 'welcome' | 'manager' | 'ready';
  shell: Shell | null;
  mobile: boolean;
  settings: DeviceSettings | null;
  missing: VaultRef | null;
  currentRef: VaultRef | null;
  onSettingsChange(settings: DeviceSettings): void;
  onOpened(ref: VaultRef, host?: VaultHost): void;
  closeManager(): void;
  openManager(): void;
}

const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  const value = useContext(ShellContext);
  if (value === null) throw new Error('useShell se ha usado fuera de <ShellContext.Provider>; envuelve la vista en <App>.');
  return value;
}

export const ShellProvider = ShellContext.Provider;

function prefersDark(): boolean {
  return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-color-scheme: dark)').matches;
}

async function readText(host: VaultHost, path: string): Promise<string | null> {
  try {
    return decodeText(await host.read(path));
  } catch (error) {
    if (error instanceof FileNotFoundError) return null;
    throw error;
  }
}

/** Resuelve un enlace interno contra la lista de ficheros del vault. */
function resolveLinkIn(files: Map<string, FileStat>, link: LinkTarget, fromPath: string): string | null {
  const target = link.target.trim();
  if (target === '') return fromPath;
  const dir = fromPath.includes('/') ? fromPath.slice(0, fromPath.lastIndexOf('/')) : '';
  const withMd = target.toLowerCase().endsWith('.md') ? target : `${target}.md`;
  const candidates = dir === '' ? [withMd, target] : [`${dir}/${withMd}`, withMd, target];
  for (const candidate of candidates) {
    if (files.has(candidate)) return candidate;
  }
  const wanted = withMd.toLowerCase();
  for (const path of files.keys()) {
    const base = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
    if (base === wanted) return path;
  }
  return null;
}

export function useShellState(platform: Platform): ShellRuntime {
  const notices = useNotices();
  const notify = useCallback(
    (message: string, kind: NoticeKind = 'info') => {
      notices.notify({ kind, message });
    },
    [notices],
  );

  // Refs compartidos entre los hooks.
  const hostRef = useRef<VaultHost | null>(null);
  const configRef = useRef<VaultConfig | null>(null);
  const settingsRef = useRef<DeviceSettings | null>(null);
  const documentsRef = useRef<DocumentStore | null>(null);
  const textsRef = useRef<Map<string, string>>(new Map());
  const commandsRef = useRef<Command[] | null>(null);
  const commandContextRef = useRef<CommandContext | null>(null);
  if (commandsRef.current === null) commandsRef.current = createCommands();

  const workspaceApi = useWorkspace({ platform, hostRef, settingsRef, documentsRef, notify });

  const openCreated = useCallback(
    (path: string) => {
      workspaceApi.dispatch({ type: 'open', path, mode: settingsRef.current?.defaultView ?? 'edit', newTab: false });
    },
    [workspaceApi],
  );

  const vaultActions = useVaultActions({
    hostRef,
    configRef,
    settingsRef,
    documentsRef,
    notify,
    dispatch: workspaceApi.dispatch,
    openCreated,
  });

  const documentsApi = useDocuments({
    notify,
    dispatch: workspaceApi.dispatch,
    refreshFiles: vaultActions.refreshFiles,
    activePath: workspaceApi.activePath,
    documentsRef,
  });

  const onThemeCreated = useCallback(
    (path: string) => {
      workspaceApi.dispatch({ type: 'open', path, mode: 'edit', newTab: true });
    },
    [workspaceApi],
  );

  const themeApi = useTheme({
    platform,
    notify,
    configRef,
    settingsRef,
    refreshFiles: vaultActions.refreshFiles,
    onThemeCreated,
  });

  const session = useVaultSession({
    platform,
    notify,
    dispatch: workspaceApi.dispatch,
    refreshFiles: vaultActions.refreshFiles,
    applyFileList: vaultActions.applyFileList,
    setFolders: vaultActions.setFolders,
    setDocuments: documentsApi.setDocuments,
    attachStore: documentsApi.attachStore,
    setWorkspace: workspaceApi.setWorkspace,
    markWorkspaceLoaded: workspaceApi.markLoaded,
    loadTheme: themeApi.loadTheme,
    reloadThemeInternal: themeApi.reloadThemeInternal,
    applyMode: themeApi.applyMode,
    setCurrentMode: themeApi.setCurrentMode,
    hostRef,
    configRef,
    settingsRef,
  });

  // Estado de la interfaz (overlays y ancho).
  const [settingsSection, setSettingsSection] = useState<SettingsSectionKind | null>(null);
  const [vaultMenuAnchor, setVaultMenuAnchor] = useState<HTMLElement | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [switcher, setSwitcher] = useState<{ mode: SwitcherMode; source: string | null } | null>(null);
  const [historyPath, setHistoryPath] = useState<string | null>(null);
  const [conflict, setConflict] = useState<import('../documents/index.ts').ConflictCopy | null>(null);
  const [iconPicker, setIconPicker] = useState<{ folder: string; current: string | null } | null>(null);
  const [searchQuery, setSearchQuery] = useState<string | null>(null);
  const [headingScroll, setHeadingScroll] = useState<string | null>(null);
  const [newFolderPrompt, setNewFolderPrompt] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [renameRequest, setRenameRequest] = useState(0);
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? DEFAULT_WINDOW_WIDTH : window.innerWidth || DEFAULT_WINDOW_WIDTH));

  useEffect(() => {
    const onResize = (): void => setWidth(window.innerWidth || DEFAULT_WINDOW_WIDTH);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Reaplica el tema si el sistema cambia con colorMode = 'system'.
  useEffect(() => {
    if (session.settings?.colorMode !== 'system' || typeof globalThis.matchMedia !== 'function') return;
    const media = globalThis.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => themeApi.applyMode('system');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [session.settings?.colorMode, themeApi.applyMode]);

  const resourceUrl = useCallback((path: string): string => hostRef.current?.resourceUrl(path) ?? path, []);

  const resolveLink = useCallback(
    (link: LinkTarget, fromPath: string): string | null => resolveLinkIn(vaultActions.files, link, fromPath),
    [vaultActions.files],
  );

  const embedSource = useCallback((path: string): string | null => {
    const cached = textsRef.current.get(path);
    if (cached !== undefined) return cached;
    const host = hostRef.current;
    if (host === null) return null;
    runSafely(
      readText(host, path).then((text) => {
        if (text !== null) textsRef.current.set(path, text);
      }),
      t('No se ha podido leer «{path}»', { path }),
      notify,
    );
    return null;
  }, [notify]);

  const reader = useMemo(() => {
    if (documentsApi.activeKind !== 'markdown' || documentsApi.activeText === '') return null;
    const context: RenderContext = {
      notePath: workspaceApi.activePath ?? '',
      resolveLink,
      resourceUrl,
      embedSource,
    };
    try {
      const result = renderMarkdown(documentsApi.activeText, context);
      return { html: result.html, headings: result.headings, frontmatter: result.frontmatter };
    } catch (error) {
      console.error('No se ha podido representar la nota:', error);
      return null;
    }
  }, [documentsApi.activeKind, documentsApi.activeText, workspaceApi.activePath, resolveLink, resourceUrl, embedSource]);

  const openPath = useCallback(
    (path: string, opts?: { newTab?: boolean; mode?: ViewMode }) => {
      const mode = opts?.mode ?? settingsRef.current?.defaultView ?? 'edit';
      workspaceApi.dispatch({ type: 'open', path, mode, newTab: opts?.newTab ?? false });
    },
    [workspaceApi],
  );

  // Abre la vista de sincronización o enfoca la pestaña que ya la muestra.
  const openSyncView = useCallback(() => {
    const existing = workspaceApi.workspaceRef.current.tabs.find((tab) => tab.path === SYNC_VIEW_PATH);
    if (existing !== undefined) {
      workspaceApi.dispatch({ type: 'activate', tabId: existing.id });
      return;
    }
    workspaceApi.dispatch({ type: 'open', path: SYNC_VIEW_PATH, mode: 'edit', newTab: true });
  }, [workspaceApi]);

  const activateTreeItem = useCallback(
    (id: string, ctrl: boolean) => openPath(id, { newTab: ctrl }),
    [openPath],
  );

  const toggleExpanded = useCallback(
    (path: string) => workspaceApi.dispatch({ type: 'toggle-expanded', path }),
    [workspaceApi],
  );

  const restore = useCallback(
    async (path: string, text: string) => {
      const host = hostRef.current;
      if (host === null) return;
      try {
        await host.write(path, encodeText(text));
        host.notifyLocalChange(path);
        documentsRef.current?.update(path, text);
        documentsApi.applyText(path, text);
        await vaultActions.refreshFiles();
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [documentsApi, notify, vaultActions],
  );

  const onInternalLink = useCallback(
    (target: string, newTab: boolean) => {
      const path = resolveLink({ target, heading: null, alias: null, embed: false }, workspaceApi.activePath ?? '');
      if (path !== null) {
        openPath(path, { newTab });
        return;
      }
      const current = workspaceApi.activePath ?? '';
      const folder = current.includes('/') ? current.slice(0, current.lastIndexOf('/')) : '';
      void vaultActions.createNote(folder, target);
    },
    [openPath, resolveLink, vaultActions, workspaceApi.activePath],
  );

  const onTag = useCallback(
    (tag: string) => {
      setSearchQuery(tag);
      workspaceApi.dispatch({ type: 'set-left-panel', panel: 'search' });
      if (!workspaceApi.workspaceRef.current.leftOpen) workspaceApi.dispatch({ type: 'toggle-left' });
    },
    [workspaceApi],
  );

  const runCommandFormat = useCallback((command: FormatCommand) => {
    const view = documentsApi.editorViewRef.current;
    if (view === null) return;
    const formats: Partial<Record<FormatCommand, StateCommand>> = {
      bold: toggleBold,
      italic: toggleItalic,
      strikethrough: toggleStrikethrough,
      highlight: toggleHighlight,
      'inline-code': toggleInlineCode,
      link: insertLink,
      task: editorToggleTask,
      'bullet-list': toggleBulletList,
      'numbered-list': toggleNumberedList,
      quote: toggleQuote,
      indent: indentList,
      outdent: outdentList,
    };
    if (command.startsWith('heading-')) {
      const level = Number(command.slice('heading-'.length));
      const headingCommand = setHeading(level as 0 | 1 | 2 | 3 | 4 | 5 | 6);
      view.focus();
      headingCommand({ state: view.state, dispatch: (transaction) => view.dispatch(transaction) });
      return;
    }
    const run = formats[command];
    if (run === undefined) return;
    view.focus();
    run({ state: view.state, dispatch: (transaction) => view.dispatch(transaction) });
  }, [documentsApi.editorViewRef]);

  const editorFocused = useCallback((): boolean => {
    const view = documentsApi.editorViewRef.current;
    if (view === null) return false;
    const activeElement = document.activeElement;
    return activeElement !== null && view.dom.contains(activeElement);
  }, [documentsApi.editorViewRef]);

  const copyPath = useCallback(
    (path: string) => {
      if (navigator.clipboard === undefined) return;
      runSafely(navigator.clipboard.writeText(path), t('No se ha podido copiar al portapapeles'), notify);
    },
    [notify],
  );

  const revealPath = useCallback(
    (path: string) => {
      if (platform.revealInSystem === undefined) return;
      const host = hostRef.current;
      if (host === null) return;
      runSafely(platform.revealInSystem(host, path), t('No se ha podido mostrar «{path}»', { path }), notify);
    },
    [notify, platform],
  );

  const { activePath } = workspaceApi;
  const pdf = usePdfExport({
    platform,
    notePath:
      documentsApi.activeKind === 'markdown' && activePath !== SYNC_VIEW_PATH && documentsApi.loadedPath === activePath
        ? activePath
        : null,
    text: () => documentsApi.documents?.get(activePath ?? '')?.text ?? documentsApi.activeText,
    context: (notePath) => ({ notePath, resolveLink, resourceUrl, embedSource }),
    readEmbed: async (path) => {
      const host = hostRef.current;
      return textsRef.current.get(path) ?? (host === null ? null : readText(host, path));
    },
  });

  commandContextRef.current = {
    exportPdf: () => void pdf.exportPdf(),
    openPalette: () => setPaletteOpen(true),
    openSwitcher: () => setSwitcher({ mode: 'file', source: null }),
    newNote: () => void vaultActions.createNote(''),
    newFolder: () => setNewFolderPrompt(true),
    toggleMode: () => {
      const tab = workspaceApi.activeTab;
      if (tab === null) return;
      workspaceApi.dispatch({ type: 'set-mode', tabId: tab.id, mode: tab.mode === 'edit' ? 'read' : 'edit' });
    },
    openSearch: () => {
      setSearchQuery('');
      workspaceApi.dispatch({ type: 'set-left-panel', panel: 'search' });
      if (!workspaceApi.workspaceRef.current.leftOpen) workspaceApi.dispatch({ type: 'toggle-left' });
    },
    openHistory: () => {
      if (workspaceApi.activePath !== null && workspaceApi.activePath !== SYNC_VIEW_PATH) {
        setHistoryPath(workspaceApi.activePath);
      }
    },
    closeTab: () => {
      const tab = workspaceApi.activeTab;
      if (tab !== null) workspaceApi.dispatch({ type: 'close', tabId: tab.id });
    },
    newTab: () => workspaceApi.dispatch({ type: 'new-tab' }),
    toggleLeftSidebar: () => workspaceApi.dispatch({ type: 'toggle-left' }),
    toggleRightSidebar: () => workspaceApi.dispatch({ type: 'toggle-right' }),
    switchVault: () => session.openManager(),
    manageVaults: () => session.openManager(),
    closeVault: () => void session.closeVault(),
    syncNow: () => void session.syncNow(),
    openSyncView,
    openSettings: () => setSettingsSection('appearance'),
    setDarkMode: () => session.setColorMode('dark'),
    setLightMode: () => session.setColorMode('light'),
    reloadTheme: () => void themeApi.reloadThemes(),
    copyActivePath: () => {
      if (workspaceApi.activePath !== null && workspaceApi.activePath !== SYNC_VIEW_PATH) copyPath(workspaceApi.activePath);
    },
    deleteActive: () => {
      if (workspaceApi.activePath !== null && workspaceApi.activePath !== SYNC_VIEW_PATH) {
        setDeleteTarget(workspaceApi.activePath);
      }
    },
    activateNextTab: () => workspaceApi.dispatch({ type: 'activate-offset', offset: 1 }),
    activatePreviousTab: () => workspaceApi.dispatch({ type: 'activate-offset', offset: -1 }),
    reopenTab: () => workspaceApi.dispatch({ type: 'reopen' }),
    activateIndex: (index: number) => workspaceApi.dispatch({ type: 'activate-index', index }),
    navigateBack: () => workspaceApi.dispatch({ type: 'back' }),
    navigateForward: () => workspaceApi.dispatch({ type: 'forward' }),
    renameFocused: () => setRenameRequest((current) => current + 1),
    revealFocused: () => {
      if (workspaceApi.activePath !== null && workspaceApi.activePath !== SYNC_VIEW_PATH) revealPath(workspaceApi.activePath);
    },
    zoomIn: () => session.setZoom((settingsRef.current?.zoom ?? ZOOM_DEFAULT) + ZOOM_STEP),
    zoomOut: () => session.setZoom((settingsRef.current?.zoom ?? ZOOM_DEFAULT) - ZOOM_STEP),
    resetZoom: () => session.setZoom(ZOOM_DEFAULT),
    editorFocused,
    applyFormat: runCommandFormat,
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = matchShortcut(
        { key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, altKey: event.altKey },
        commandsRef.current ?? [],
      );
      if (command === null) return;
      const context = commandContextRef.current;
      if (context === null) return;
      if (command.when !== undefined && !command.when(context)) return;
      event.preventDefault();
      void command.run(context);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const shell: Shell | null =
    session.phase === 'ready' &&
    session.host !== null &&
    session.ref !== null &&
    documentsApi.documents !== null &&
    session.config !== null &&
    session.settings !== null
      ? {
          platform,
          settings: session.settings,
          host: session.host,
          ref: session.ref,
          documents: documentsApi.documents,
          config: session.config,
          workspace: workspaceApi.workspace,
          dispatch: workspaceApi.dispatch,
          activeTab: workspaceApi.activeTab,
          activePath: workspaceApi.activePath,
          activeText: documentsApi.activeText,
          loadedPath: documentsApi.loadedPath,
          activeKind: documentsApi.activeKind,
          readerHtml: reader?.html ?? '',
          headings: reader?.headings ?? [],
          frontmatter: reader?.frontmatter ?? null,
          files: vaultActions.files,
          tree: buildTree(vaultActions.files, vaultActions.folders, vaultActions.sortOrder),
          folders: vaultActions.folders,
          sortOrder: vaultActions.sortOrder,
          setSortOrder: vaultActions.setSortOrder,
          sync: session.sync,
          conflicts: vaultActions.conflicts,
          theme: themeApi.theme,
          settingsSection,
          openSettings: (section = 'appearance') => setSettingsSection(section),
          closeSettings: () => setSettingsSection(null),
          managerOpen: session.managerOpen,
          missing: session.missing,
          closeManager: session.closeManager,
          openManager: session.openManager,
          vaultMenuAnchor,
          openVaultMenu: (anchor) => setVaultMenuAnchor(anchor),
          closeVaultMenu: () => setVaultMenuAnchor(null),
          paletteOpen,
          openPalette: () => setPaletteOpen(true),
          closePalette: () => setPaletteOpen(false),
          switcher,
          openSwitcher: () => setSwitcher({ mode: 'file', source: null }),
          openFolderSwitcher: (source) => setSwitcher({ mode: 'folder', source }),
          closeSwitcher: () => setSwitcher(null),
          historyPath,
          openHistory: () => {
            if (workspaceApi.activePath !== null && workspaceApi.activePath !== SYNC_VIEW_PATH) {
              setHistoryPath(workspaceApi.activePath);
            }
          },
          closeHistory: () => setHistoryPath(null),
          canExportPdf: pdf.canExportPdf,
          exportPdf: pdf.exportPdf,
          conflict,
          openConflict: (copy) => setConflict(copy),
          closeConflict: () => setConflict(null),
          iconPicker,
          openIconPicker: (folder, current) => setIconPicker({ folder, current }),
          closeIconPicker: () => setIconPicker(null),
          searchQuery,
          openSearch: (query = '') => {
            setSearchQuery(query);
            workspaceApi.dispatch({ type: 'set-left-panel', panel: 'search' });
          },
          closeSearch: () => setSearchQuery(null),
          newFolderPrompt,
          openNewFolder: () => setNewFolderPrompt(true),
          closeNewFolder: () => setNewFolderPrompt(false),
          deleteTarget,
          requestDelete: (path) => setDeleteTarget(path),
          closeDelete: () => setDeleteTarget(null),
          renameRequest,
          requestRename: () => setRenameRequest((current) => current + 1),
          activateTreeItem,
          toggleExpanded,
          openPath,
          createNote: vaultActions.createNote,
          createFolder: vaultActions.createFolder,
          rename: vaultActions.rename,
          move: vaultActions.move,
          duplicate: vaultActions.duplicate,
          trash: vaultActions.trash,
          setIcon: vaultActions.setIcon,
          restore,
          updateActiveText: documentsApi.updateActiveText,
          toggleTask: documentsApi.toggleTask,
          onInternalLink,
          onTag,
          syncNow: session.syncNow,
          openSyncView,
          confirmDeletes: session.confirmDeletes,
          setTheme: themeApi.setTheme,
          reloadThemes: themeApi.reloadThemes,
          createTheme: themeApi.createTheme,
          importTheme: themeApi.importTheme,
          switchVault: session.switchVault,
          reopenVault: session.reopenVault,
          closeVault: session.closeVault,
          forgetVault: session.forgetVault,
          setColorMode: session.setColorMode,
          setZoom: session.setZoom,
          applySettings: session.applySettings,
          registerEditorView: documentsApi.registerEditorView,
          notify,
          resolveLink,
          resourceUrl,
          embedSource,
          headingScroll,
          scrollToHeading: (line) => setHeadingScroll(`heading-${line}`),
          commands: (commandsRef.current ?? []).filter((command) => command.id !== 'file:export-pdf' || pdf.canExportPdf),
          runCommand: (command) => {
            const context = commandContextRef.current;
            if (context !== null) void command.run(context);
          },
        }
      : null;

  const onOpened = useCallback(
    (target: VaultRef, providedHost?: VaultHost) => {
      const current = settingsRef.current;
      if (current === null) return;
      void session.openVault(target, current, providedHost).catch((error: unknown) => {
        notify(error instanceof Error ? error.message : String(error), 'error');
      });
    },
    [notify, session],
  );

  return {
    phase: session.phase,
    shell,
    mobile: width < MOBILE_MAX_WIDTH,
    settings: session.settings,
    missing: session.missing,
    currentRef: session.ref,
    onSettingsChange: session.applySettings,
    onOpened,
    closeManager: session.closeManager,
    openManager: session.openManager,
  };
}
