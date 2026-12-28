// Serialización y lectura tolerante del espacio de trabajo en .codice/workspace-<dispositivo>.json.
//

import {
  DEFAULT_WORKSPACE,
  MAX_HISTORY,
  MAX_LEFT_WIDTH,
  MIN_LEFT_WIDTH,
  type LeftPanel,
  type RightPanel,
  type Tab,
  type ViewMode,
  type WorkspaceState,
} from './state.ts';

/** JSON con sangría de 2 y `\n` final. `closedTabs` no se serializa (solo dura la sesión). */
export function serializeWorkspace(state: WorkspaceState): string {
  const plain = {
    tabs: state.tabs.map((tab) => ({
      id: tab.id,
      path: tab.path,
      mode: tab.mode,
      history: tab.history,
      historyIndex: tab.historyIndex,
      pinned: tab.pinned,
    })),
    activeTabId: state.activeTabId,
    leftOpen: state.leftOpen,
    leftPanel: state.leftPanel,
    leftWidth: state.leftWidth,
    rightOpen: state.rightOpen,
    rightPanel: state.rightPanel,
    expanded: state.expanded,
  };
  return `${JSON.stringify(plain, null, 2)}\n`;
}

/** Tolerante: campos ausentes o de tipo erróneo toman el valor por defecto; JSON inválido → DEFAULT_WORKSPACE. Nunca lanza. */
export function parseWorkspace(json: string): WorkspaceState {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return structuredClone(DEFAULT_WORKSPACE);
  }
  if (!isPlainObject(value)) return structuredClone(DEFAULT_WORKSPACE);

  const parsed: Tab[] = [];
  const seen = new Set<string>();
  if (Array.isArray(value.tabs)) {
    for (const raw of value.tabs) {
      const tab = parseTab(raw);
      if (tab === null || seen.has(tab.id)) continue;
      seen.add(tab.id);
      parsed.push(tab);
    }
  }
  // Las fijadas van primero; el orden dentro de cada bloque se conserva.
  const tabs: Tab[] = [...parsed.filter((tab) => tab.pinned), ...parsed.filter((tab) => !tab.pinned)];

  const ids = new Set(tabs.map((tab) => tab.id));
  let activeTabId: string | null = null;
  if (typeof value.activeTabId === 'string' && ids.has(value.activeTabId)) {
    activeTabId = value.activeTabId;
  } else if (tabs.length > 0) {
    activeTabId = tabs[0]?.id ?? null;
  }

  const leftOpen = typeof value.leftOpen === 'boolean' ? value.leftOpen : DEFAULT_WORKSPACE.leftOpen;
  const leftPanel: LeftPanel = value.leftPanel === 'search' ? 'search' : 'files';
  let leftWidth: number | null = null;
  if (typeof value.leftWidth === 'number' && Number.isFinite(value.leftWidth)) {
    leftWidth = Math.min(MAX_LEFT_WIDTH, Math.max(MIN_LEFT_WIDTH, value.leftWidth));
  }
  const rightOpen = typeof value.rightOpen === 'boolean' ? value.rightOpen : DEFAULT_WORKSPACE.rightOpen;
  const rightPanel: RightPanel = 'outline';

  const expanded: string[] = [];
  if (Array.isArray(value.expanded)) {
    for (const entry of value.expanded) {
      if (typeof entry === 'string') expanded.push(entry);
    }
  }

  return { tabs, activeTabId, leftOpen, leftPanel, leftWidth, rightOpen, rightPanel, expanded, closedTabs: [] };
}

function parseTab(value: unknown): Tab | null {
  if (!isPlainObject(value)) return null;
  const id = value.id;
  if (typeof id !== 'string' || id === '') return null;

  const fallbackPath = typeof value.path === 'string' ? value.path : null;
  const mode: ViewMode = value.mode === 'read' ? 'read' : 'edit';

  let history: (string | null)[] = [];
  if (Array.isArray(value.history)) {
    for (const entry of value.history) {
      if (typeof entry === 'string') history.push(entry);
      else if (entry === null) history.push(null);
    }
  }
  if (history.length === 0) history = [fallbackPath];

  // Recorta a MAX_HISTORY descartando lo más antiguo.
  if (history.length > MAX_HISTORY) history = history.slice(history.length - MAX_HISTORY);

  const rawIndex =
    typeof value.historyIndex === 'number' && Number.isInteger(value.historyIndex)
      ? value.historyIndex
      : history.length - 1;
  const historyIndex = Math.max(0, Math.min(rawIndex, history.length - 1));

  // `path` siempre refleja la entrada actual del historial.
  const path = history[historyIndex] ?? null;

  return { id, path, mode, history, historyIndex, pinned: value.pinned === true };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
