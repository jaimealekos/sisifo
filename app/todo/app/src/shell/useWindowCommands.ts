// Cabecera, ajustes, tema y comandos del sistema.
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { CommandName, TodoApi, TodoSettings, TodoState } from '../platform.ts';

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export interface WindowCommands {
  maximized: boolean;
  menuOpen: boolean;
  setMenuOpen(open: boolean): void;
  settingsOpen: boolean;
  setSettingsOpen(open: boolean): void;
  actionError: string | null;
  changeFolder(): void;
  updateSettings(patch: Partial<TodoSettings>): void;
}

export function useWindowCommands(p: {
  api: TodoApi;
  state: TodoState;
  onState: Dispatch<SetStateAction<TodoState | null>>;
  onNewTask(): void;
  onFolderChanged(next: TodoState): void;
}): WindowCommands {
  const [maximized, setMaximized] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => p.api.onMaximizedChange(setMaximized), [p.api]);

  useEffect(
    () =>
      p.api.onCommand((command: CommandName) => {
        if (command === 'new-task') p.onNewTask();
      }),
    [p],
  );

  // El modo lo fija Sísifo con `prefers-color-scheme`; se sigue en vivo.
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = media === undefined ? true : media.matches;
      document.documentElement.classList.toggle('theme-dark', dark);
      document.documentElement.classList.toggle('theme-light', !dark);
    };
    apply();
    if (media === undefined) return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);

  const changeFolder = useCallback(() => {
    setActionError(null);
    p.api.pickFolder().then(
      (next) => {
        if (next !== null) p.onFolderChanged(next);
      },
      (cause: unknown) => setActionError(messageOf(cause)),
    );
  }, [p]);

  const updateSettings = useCallback(
    (patch: Partial<TodoSettings>) => {
      p.api.updateSettings(patch).then(
        (settings) =>
          p.onState((previous) => (previous === null ? previous : { ...previous, settings })),
        (cause: unknown) => setActionError(messageOf(cause)),
      );
    },
    [p],
  );

  return { maximized, menuOpen, setMenuOpen, settingsOpen, setSettingsOpen, actionError, changeFolder, updateSettings };
}
