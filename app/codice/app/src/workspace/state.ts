// Estado puro del espacio de trabajo (pestañas, paneles y carpetas desplegadas).
//

export type ViewMode = 'edit' | 'read';
export type LeftPanel = 'files' | 'search';
/** Única vista de la barra lateral derecha en la versión 1. */
export type RightPanel = 'outline';

export interface Tab {
  /** UUID v4, estable mientras la pestaña existe. */
  id: string;
  /** Ruta del vault del fichero abierto; null = pestaña vacía («Nueva pestaña»). */
  path: string | null;
  mode: ViewMode;
  /** Historial: rutas visitadas en esta pestaña; `historyIndex` apunta a la actual. */
  history: (string | null)[];
  historyIndex: number;
  /** Fijada: no la reutiliza «abrir en la misma pestaña» y va a la izquierda. */
  pinned: boolean;
}

export interface WorkspaceState {
  tabs: Tab[];
  activeTabId: string | null;
  leftOpen: boolean;
  leftPanel: LeftPanel;
  /** Ancho elegido de la barra lateral izquierda en px (de 200 a 480); null = por defecto según la ventana (288, o 240 entre 1024 y 1279 px; lo resuelve ui-shell). */
  leftWidth: number | null;
  rightOpen: boolean;
  rightPanel: RightPanel;
  /** Carpetas desplegadas del árbol (rutas). */
  expanded: string[];
  /** Pestañas cerradas, la última cerrada al final; máximo MAX_CLOSED_TABS. No se serializa (solo dura la sesión). */
  closedTabs: { path: string; mode: ViewMode }[];
}

export type WorkspaceAction =
  | { type: 'open'; path: string; mode: ViewMode; newTab: boolean } // abre en la activa (o nueva si newTab, si la activa está fijada o si no hay)
  | { type: 'new-tab' } // pestaña vacía, activa
  | { type: 'close'; tabId: string }
  | { type: 'close-others'; tabId: string }
  | { type: 'activate'; tabId: string }
  | { type: 'activate-offset'; offset: 1 | -1 } // Ctrl+Tab / Ctrl+Mayús+Tab, circular
  | { type: 'activate-index'; index: number } // Ctrl+1…8 → 0…7; -1 = la última (Ctrl+9)
  | { type: 'reopen' } // Ctrl+Mayús+T: reabre la última de closedTabs
  | { type: 'move'; tabId: string; toIndex: number } // arrastrar; las fijadas no pasan a la derecha de las no fijadas ni al revés
  | { type: 'toggle-pin'; tabId: string }
  | { type: 'set-mode'; tabId: string; mode: ViewMode }
  | { type: 'back' }
  | { type: 'forward' } // en la pestaña activa
  | { type: 'file-moved'; from: string; to: string } // también carpetas: prefijo `from/`
  | { type: 'file-deleted'; path: string } // también carpetas
  | { type: 'toggle-left' }
  | { type: 'set-left-panel'; panel: LeftPanel }
  | { type: 'set-left-width'; width: number | null } // null = por defecto (doble clic en el borde)
  | { type: 'toggle-right' }
  | { type: 'toggle-expanded'; path: string }
  | { type: 'collapse-all' };

export const MAX_HISTORY = 50;
/** Tope de la pila de pestañas cerradas para «Reabrir pestaña cerrada». */
export const MAX_CLOSED_TABS = 20;
/** Ancho mínimo y máximo, en px, de la barra lateral izquierda. */
export const MIN_LEFT_WIDTH = 200;
export const MAX_LEFT_WIDTH = 480;

export const DEFAULT_WORKSPACE: WorkspaceState = {
  tabs: [],
  activeTabId: null,
  leftOpen: true,
  leftPanel: 'files',
  leftWidth: null,
  rightOpen: false,
  rightPanel: 'outline',
  expanded: [],
  closedTabs: [],
};

/** Función pura: nunca muta `state`. `newId` genera ids de pestaña (inyectable en pruebas). */
export function reduce(state: WorkspaceState, action: WorkspaceAction, newId: () => string): WorkspaceState {
  switch (action.type) {
    case 'open':
      return openTab(state, action.path, action.mode, action.newTab, newId);
    case 'new-tab':
      return newTab(state, newId);
    case 'close':
      return closeTab(state, action.tabId);
    case 'close-others':
      return closeOthers(state, action.tabId);
    case 'activate':
      return activate(state, action.tabId);
    case 'activate-offset':
      return activateOffset(state, action.offset);
    case 'activate-index':
      return activateIndex(state, action.index);
    case 'reopen':
      return reopen(state, newId);
    case 'move':
      return moveTab(state, action.tabId, action.toIndex);
    case 'toggle-pin':
      return togglePin(state, action.tabId);
    case 'set-mode':
      return setMode(state, action.tabId, action.mode);
    case 'back':
      return navigate(state, -1);
    case 'forward':
      return navigate(state, 1);
    case 'file-moved':
      return fileMoved(state, action.from, action.to);
    case 'file-deleted':
      return fileDeleted(state, action.path);
    case 'toggle-left':
      return { ...state, leftOpen: !state.leftOpen };
    case 'set-left-panel':
      if (state.leftPanel === action.panel) return state;
      return { ...state, leftPanel: action.panel };
    case 'set-left-width':
      return setLeftWidth(state, action.width);
    case 'toggle-right':
      return { ...state, rightOpen: !state.rightOpen };
    case 'toggle-expanded':
      return toggleExpanded(state, action.path);
    case 'collapse-all':
      if (state.expanded.length === 0) return state;
      return { ...state, expanded: [] };
    default:
      return state;
  }
}

export function activeTab(state: WorkspaceState): Tab | null {
  if (state.activeTabId === null) return null;
  return state.tabs.find((tab) => tab.id === state.activeTabId) ?? null;
}

/* --- Ayudas internas --- */

function tabIndex(state: WorkspaceState, tabId: string): number {
  return state.tabs.findIndex((tab) => tab.id === tabId);
}

function replaceTab(tabs: Tab[], index: number, tab: Tab): Tab[] {
  const next = tabs.slice();
  next[index] = tab;
  return next;
}

function sameOrder(a: Tab[], b: Tab[]): boolean {
  return a.length === b.length && a.every((tab, i) => tab === b[i]);
}

/** Añade la ruta al historial tras `index`, corta lo posterior y limita a MAX_HISTORY. */
function pushHistory(history: (string | null)[], index: number, path: string | null): (string | null)[] {
  const next = history.slice(0, index + 1);
  next.push(path);
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

/** Inserta una pestaña nueva a la derecha de la activa, respetando el bloque de fijadas. */
function insertAfterActive(tabs: Tab[], tab: Tab, activeTabId: string | null): Tab[] {
  const pinnedCount = tabs.filter((item) => item.pinned).length;
  const index = activeTabId === null ? -1 : tabs.findIndex((item) => item.id === activeTabId);
  let at = index === -1 ? tabs.length : index + 1;
  at = tab.pinned ? Math.max(0, Math.min(at, pinnedCount)) : Math.max(pinnedCount, Math.min(at, tabs.length));
  const next = tabs.slice();
  next.splice(at, 0, tab);
  return next;
}

function openTab(
  state: WorkspaceState,
  path: string,
  mode: ViewMode,
  newTab: boolean,
  newId: () => string,
): WorkspaceState {
  const active = activeTab(state);
  // La pestaña destino ya muestra la ruta: solo cambia el modo.
  if (!newTab) {
    const existing = state.tabs.find((tab) => tab.path === path);
    if (existing !== undefined) {
      const index = tabIndex(state, existing.id);
      const updated = existing.mode === mode ? existing : { ...existing, mode };
      if (updated === existing && state.activeTabId === existing.id) return state;
      const tabs = updated === existing ? state.tabs : replaceTab(state.tabs, index, updated);
      return { ...state, tabs, activeTabId: existing.id };
    }
  }
  // Pestaña nueva cuando se pide, no hay activa o está fijada.
  if (newTab || active === null || active.pinned) {
    const tab: Tab = { id: newId(), path, mode, history: [path], historyIndex: 0, pinned: false };
    return { ...state, tabs: insertAfterActive(state.tabs, tab, state.activeTabId), activeTabId: tab.id };
  }
  // Reutiliza la activa y añade la ruta al historial.
  const index = tabIndex(state, active.id);
  const history = pushHistory(active.history, active.historyIndex, path);
  const tab: Tab = { ...active, path, mode, history, historyIndex: history.length - 1 };
  return { ...state, tabs: replaceTab(state.tabs, index, tab) };
}

function newTab(state: WorkspaceState, newId: () => string): WorkspaceState {
  const tab: Tab = { id: newId(), path: null, mode: 'edit', history: [null], historyIndex: 0, pinned: false };
  return { ...state, tabs: insertAfterActive(state.tabs, tab, state.activeTabId), activeTabId: tab.id };
}

function closeTab(state: WorkspaceState, tabId: string): WorkspaceState {
  const index = tabIndex(state, tabId);
  if (index === -1) return state;
  const closing = state.tabs[index];
  if (closing === undefined) return state;

  let closedTabs = state.closedTabs;
  if (closing.path !== null) {
    closedTabs = [...state.closedTabs, { path: closing.path, mode: closing.mode }];
    if (closedTabs.length > MAX_CLOSED_TABS) closedTabs = closedTabs.slice(closedTabs.length - MAX_CLOSED_TABS);
  }

  const tabs = state.tabs.filter((tab) => tab.id !== tabId);
  let activeTabId = state.activeTabId;
  if (activeTabId === tabId) {
    const neighbor = tabs[index] ?? tabs[index - 1];
    activeTabId = neighbor === undefined ? null : neighbor.id;
  }
  return { ...state, tabs, activeTabId, closedTabs };
}

function closeOthers(state: WorkspaceState, tabId: string): WorkspaceState {
  const index = tabIndex(state, tabId);
  if (index === -1) return state;
  const kept = state.tabs[index];
  if (kept === undefined) return state;

  const others = state.tabs.filter((tab) => tab.id !== tabId);
  const toClose = others.filter((tab): tab is Tab & { path: string } => tab.path !== null);
  let closedTabs = state.closedTabs;
  if (toClose.length > 0) {
    closedTabs = [...state.closedTabs, ...toClose.map((tab) => ({ path: tab.path, mode: tab.mode }))];
    if (closedTabs.length > MAX_CLOSED_TABS) closedTabs = closedTabs.slice(closedTabs.length - MAX_CLOSED_TABS);
  }
  if (others.length === 0 && state.activeTabId === tabId) return state;
  return { ...state, tabs: [kept], activeTabId: tabId, closedTabs };
}

function activate(state: WorkspaceState, tabId: string): WorkspaceState {
  if (tabId === state.activeTabId) return state;
  if (tabIndex(state, tabId) === -1) return state;
  return { ...state, activeTabId: tabId };
}

function activateOffset(state: WorkspaceState, offset: 1 | -1): WorkspaceState {
  const count = state.tabs.length;
  if (count === 0) return state;
  // Sin pestaña activa, el ciclo empieza por la primera.
  if (state.activeTabId === null) {
    const first = state.tabs[0];
    return first === undefined ? state : { ...state, activeTabId: first.id };
  }
  let current = state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  if (current === -1) current = 0;
  const target = (current + offset + count) % count;
  if (target === current) return state;
  const tab = state.tabs[target];
  return tab === undefined ? state : { ...state, activeTabId: tab.id };
}

function activateIndex(state: WorkspaceState, index: number): WorkspaceState {
  const count = state.tabs.length;
  if (count === 0 || !Number.isInteger(index)) return state;
  const resolved = index === -1 ? count - 1 : index;
  if (resolved < 0 || resolved >= count) return state;
  const tab = state.tabs[resolved];
  if (tab === undefined || tab.id === state.activeTabId) return state;
  return { ...state, activeTabId: tab.id };
}

function reopen(state: WorkspaceState, newId: () => string): WorkspaceState {
  const last = state.closedTabs[state.closedTabs.length - 1];
  if (last === undefined) return state;
  const closedTabs = state.closedTabs.slice(0, -1);
  const tab: Tab = { id: newId(), path: last.path, mode: last.mode, history: [last.path], historyIndex: 0, pinned: false };
  return {
    ...state,
    tabs: insertAfterActive(state.tabs, tab, state.activeTabId),
    activeTabId: tab.id,
    closedTabs,
  };
}

function moveTab(state: WorkspaceState, tabId: string, toIndex: number): WorkspaceState {
  const from = tabIndex(state, tabId);
  if (from === -1) return state;
  const tab = state.tabs[from];
  if (tab === undefined) return state;

  const rest = state.tabs.slice();
  rest.splice(from, 1);
  const pinnedCount = rest.filter((item) => item.pinned).length;
  const at = tab.pinned
    ? Math.max(0, Math.min(toIndex, pinnedCount))
    : Math.max(pinnedCount, Math.min(toIndex, rest.length));
  const next = rest.slice();
  next.splice(at, 0, tab);
  if (sameOrder(next, state.tabs)) return state;
  return { ...state, tabs: next };
}

function togglePin(state: WorkspaceState, tabId: string): WorkspaceState {
  const index = tabIndex(state, tabId);
  if (index === -1) return state;
  const tab = state.tabs[index];
  if (tab === undefined) return state;

  const rest = state.tabs.slice();
  rest.splice(index, 1);
  const updated: Tab = { ...tab, pinned: !tab.pinned };
  // Al fijar va al final del bloque fijado; al desfijar, al principio del no fijado.
  const pinnedCount = rest.filter((item) => item.pinned).length;
  const next = rest.slice();
  next.splice(pinnedCount, 0, updated);
  if (sameOrder(next, state.tabs)) return state;
  return { ...state, tabs: next };
}

function setMode(state: WorkspaceState, tabId: string, mode: ViewMode): WorkspaceState {
  const index = tabIndex(state, tabId);
  if (index === -1) return state;
  const tab = state.tabs[index];
  if (tab === undefined || tab.mode === mode) return state;
  return { ...state, tabs: replaceTab(state.tabs, index, { ...tab, mode }) };
}

function navigate(state: WorkspaceState, step: 1 | -1): WorkspaceState {
  const tab = activeTab(state);
  if (tab === null) return state;
  const target = tab.historyIndex + step;
  if (target < 0 || target >= tab.history.length) return state;
  const index = tabIndex(state, tab.id);
  const path = tab.history[target] ?? null;
  return { ...state, tabs: replaceTab(state.tabs, index, { ...tab, path, historyIndex: target }) };
}

function under(path: string | null, base: string): boolean {
  return path !== null && (path === base || path.startsWith(`${base}/`));
}

function fileMoved(state: WorkspaceState, from: string, to: string): WorkspaceState {
  const renamePath = (path: string): string => {
    if (path === from) return to;
    if (path.startsWith(`${from}/`)) return to + path.slice(from.length);
    return path;
  };
  const rename = (path: string | null): string | null => (path === null ? null : renamePath(path));

  let changed = false;
  const tabs = state.tabs.map((tab) => {
    const path = rename(tab.path);
    const history = tab.history.map(rename);
    if (path === tab.path && history.every((entry, i) => entry === tab.history[i])) return tab;
    changed = true;
    return { ...tab, path, history };
  });
  const expanded = state.expanded.map(renamePath);
  const closedTabs = state.closedTabs.map((tab) => ({ path: renamePath(tab.path), mode: tab.mode }));
  if (expanded.some((path, i) => path !== state.expanded[i]) || closedTabs.some((tab, i) => tab.path !== state.closedTabs[i]?.path)) {
    changed = true;
  }
  if (!changed) return state;
  return { ...state, tabs, expanded, closedTabs };
}

function fileDeleted(state: WorkspaceState, path: string): WorkspaceState {
  let changed = false;
  const tabs = state.tabs.map((tab) => {
    const pathMatched = under(tab.path, path);
    const kept: (string | null)[] = [];
    let removed = 0;
    let removedAtOrBefore = 0;
    tab.history.forEach((entry, i) => {
      if (under(entry, path)) {
        removed += 1;
        if (i <= tab.historyIndex) removedAtOrBefore += 1;
        return;
      }
      kept.push(entry);
    });
    if (!pathMatched && removed === 0) return tab;

    let history = kept;
    let historyIndex = tab.historyIndex - removedAtOrBefore;
    if (history.length === 0) {
      history = [null];
      historyIndex = 0;
    } else {
      historyIndex = Math.max(0, Math.min(historyIndex, history.length - 1));
    }
    changed = true;
    return { ...tab, path: pathMatched ? null : tab.path, history, historyIndex };
  });
  const expanded = state.expanded.filter((entry) => !under(entry, path));
  const closedTabs = state.closedTabs.filter((tab) => !under(tab.path, path));
  if (expanded.length !== state.expanded.length || closedTabs.length !== state.closedTabs.length) changed = true;
  if (!changed) return state;
  return { ...state, tabs, expanded, closedTabs };
}

function setLeftWidth(state: WorkspaceState, width: number | null): WorkspaceState {
  if (width === null) {
    if (state.leftWidth === null) return state;
    return { ...state, leftWidth: null };
  }
  if (!Number.isFinite(width)) return state;
  const clamped = Math.min(MAX_LEFT_WIDTH, Math.max(MIN_LEFT_WIDTH, width));
  if (clamped === state.leftWidth) return state;
  return { ...state, leftWidth: clamped };
}

function toggleExpanded(state: WorkspaceState, path: string): WorkspaceState {
  if (state.expanded.includes(path)) {
    return { ...state, expanded: state.expanded.filter((entry) => entry !== path) };
  }
  return { ...state, expanded: [...state.expanded, path] };
}
