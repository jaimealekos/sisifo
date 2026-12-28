// Operaciones del vault y su índice de ficheros.

import { useCallback, useState } from 'react';
import type { FileStat } from '@codice/core';
import type { DeviceSettings, VaultHost } from '../../platform.ts';
import type { NoticeKind } from '../../components/index.ts';
import { parseConflictCopy, type ConflictCopy, type DocumentStore } from '../../documents/index.ts';
import { VaultConfig, VaultOps, type FolderConfig, type SortOrder } from '../../vault/index.ts';
import type { WorkspaceAction } from '../../workspace/index.ts';
import { t } from '../../i18n/index.ts';

export interface UseVaultActionsDeps {
  hostRef: { current: VaultHost | null };
  configRef: { current: VaultConfig | null };
  settingsRef: { current: DeviceSettings | null };
  documentsRef: { current: DocumentStore | null };
  notify(message: string, kind?: NoticeKind): void;
  dispatch(action: WorkspaceAction): void;
  openCreated(path: string): void;
}

export interface VaultActionsApi {
  files: Map<string, FileStat>;
  folders: FolderConfig;
  conflicts: ConflictCopy[];
  sortOrder: SortOrder;
  setSortOrder(order: SortOrder): void;
  applyFileList(list: Map<string, FileStat>): void;
  setFolders(config: FolderConfig): void;
  refreshFiles(): Promise<Map<string, FileStat>>;
  createNote(folder: string, name?: string): Promise<void>;
  createFolder(parent: string, name: string): Promise<string>;
  rename(path: string, newName: string): Promise<string>;
  move(path: string, target: string): Promise<void>;
  duplicate(path: string): Promise<void>;
  trash(path: string): Promise<void>;
  setIcon(folder: string, icon: string | null): Promise<void>;
}

export function useVaultActions(deps: UseVaultActionsDeps): VaultActionsApi {
  const [files, setFiles] = useState<Map<string, FileStat>>(() => new Map());
  const [folders, setFolders] = useState<FolderConfig>({ icons: {}, folders: [] });
  const [conflicts, setConflicts] = useState<ConflictCopy[]>([]);
  const [sortOrder, setSortOrder] = useState<SortOrder>('name-asc');

  const applyFileList = useCallback((list: Map<string, FileStat>) => {
    setFiles(list);
    setConflicts(
      [...list.keys()].map((path) => parseConflictCopy(path)).filter((copy): copy is ConflictCopy => copy !== null),
    );
  }, []);

  const refreshFiles = useCallback(async (): Promise<Map<string, FileStat>> => {
    const host = deps.hostRef.current;
    if (host === null) return new Map();
    const list = await host.list();
    applyFileList(list);
    return list;
  }, [deps.hostRef, applyFileList]);

  const withOps = useCallback(
    async <T,>(run: (ops: VaultOps, host: VaultHost, config: VaultConfig) => Promise<T>): Promise<T> => {
      const host = deps.hostRef.current;
      const config = deps.configRef.current;
      if (host === null || config === null) {
        throw new Error(t('No hay ningún vault abierto; abre uno antes de operar.'));
      }
      return run(new VaultOps(host, config), host, config);
    },
    [deps.hostRef, deps.configRef],
  );

  const createNote = useCallback(
    async (folder: string, name?: string) => {
      try {
        const path = await withOps((ops) => ops.createNote(folder, name));
        await refreshFiles();
        deps.openCreated(path);
      } catch (error) {
        deps.notify(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [deps, withOps, refreshFiles],
  );

  const createFolder = useCallback(
    async (parent: string, name: string): Promise<string> => {
      try {
        const path = await withOps((ops) => ops.createFolder(parent, name));
        await refreshFiles();
        const config = deps.configRef.current;
        if (config !== null) setFolders(await config.loadFolders());
        return path;
      } catch (error) {
        deps.notify(error instanceof Error ? error.message : String(error), 'error');
        throw error;
      }
    },
    [deps, withOps, refreshFiles],
  );

  const rename = useCallback(
    async (path: string, newName: string): Promise<string> => {
      try {
        const next = await withOps((ops) => ops.rename(path, newName));
        const store = deps.documentsRef.current;
        if (store !== null) {
          try {
            store.rename(path, next);
          } catch (error) {
            console.error('No se ha podido renombrar el documento abierto', error);
            deps.notify(
              t('No se ha podido renombrar el documento abierto: {detail}', {
                detail: error instanceof Error ? error.message : String(error),
              }),
              'error',
            );
          }
        }
        deps.dispatch({ type: 'file-moved', from: path, to: next });
        await refreshFiles();
        return next;
      } catch (error) {
        deps.notify(error instanceof Error ? error.message : String(error), 'error');
        throw error;
      }
    },
    [deps, withOps, refreshFiles],
  );

  const move = useCallback(
    async (path: string, target: string) => {
      try {
        const next = await withOps((ops) => ops.move(path, target));
        deps.dispatch({ type: 'file-moved', from: path, to: next });
        await refreshFiles();
      } catch (error) {
        deps.notify(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [deps, withOps, refreshFiles],
  );

  const duplicate = useCallback(
    async (path: string) => {
      try {
        await withOps((ops) => ops.duplicate(path));
        await refreshFiles();
      } catch (error) {
        deps.notify(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [deps, withOps, refreshFiles],
  );

  const trash = useCallback(
    async (path: string) => {
      try {
        await withOps((ops) => ops.trash(path));
        deps.dispatch({ type: 'file-deleted', path });
        await refreshFiles();
      } catch (error) {
        deps.notify(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [deps, withOps, refreshFiles],
  );

  const setIcon = useCallback(
    async (folder: string, icon: string | null) => {
      try {
        const config = deps.configRef.current;
        if (config === null) return;
        setFolders({ ...(await config.setIcon(folder, icon)) });
      } catch (error) {
        deps.notify(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [deps],
  );

  return {
    files,
    folders,
    conflicts,
    sortOrder,
    setSortOrder,
    applyFileList,
    setFolders,
    refreshFiles,
    createNote,
    createFolder,
    rename,
    move,
    duplicate,
    trash,
    setIcon,
  };
}
