// Espacio de trabajo: reducer, guardado diferido y volcado al cerrar.

import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeText, encodeText, FileNotFoundError } from '@codice/core';
import type { DeviceSettings, Platform, VaultHost } from '../../platform.ts';
import type { DocumentStore } from '../../documents/index.ts';
import type { NoticeKind } from '../../components/index.ts';
import { t } from '../../i18n/index.ts';
import {
  DEFAULT_WORKSPACE,
  activeTab,
  parseWorkspace,
  reduce,
  serializeWorkspace,
  type Tab,
  type WorkspaceAction,
  type WorkspaceState,
} from '../../workspace/index.ts';

/** Retardo del guardado del workspace. */
const WORKSPACE_SAVE_DELAY_MS = 500;

export interface UseWorkspaceDeps {
  platform: Platform;
  hostRef: { current: VaultHost | null };
  settingsRef: { current: DeviceSettings | null };
  documentsRef: { current: DocumentStore | null };
  notify(message: string, kind?: NoticeKind): void;
}

export interface WorkspaceApi {
  workspace: WorkspaceState;
  setWorkspace(state: WorkspaceState): void;
  workspaceRef: { current: WorkspaceState };
  dispatch(action: WorkspaceAction): void;
  activeTab: Tab | null;
  activePath: string | null;
  markLoaded(): void;
}

function newId(): string {
  return globalThis.crypto.randomUUID();
}

export function workspacePath(deviceName: string): string {
  return `.codice/workspace-${deviceName}.json`;
}

/** Lee el workspace guardado del vault, o el de por defecto si no existe. */
export async function readWorkspace(host: VaultHost, deviceName: string): Promise<WorkspaceState> {
  try {
    const text = decodeText(await host.read(workspacePath(deviceName)));
    return text === null ? structuredClone(DEFAULT_WORKSPACE) : parseWorkspace(text);
  } catch (error) {
    if (error instanceof FileNotFoundError) return structuredClone(DEFAULT_WORKSPACE);
    throw error;
  }
}

export function useWorkspace(deps: UseWorkspaceDeps): WorkspaceApi {
  const [workspace, setWorkspace] = useState<WorkspaceState>(DEFAULT_WORKSPACE);
  const [loaded, setLoaded] = useState(false);
  const workspaceRef = useRef<WorkspaceState>(DEFAULT_WORKSPACE);
  const dispatchRef = useRef<(action: WorkspaceAction) => void>(() => {});

  const dispatch = useCallback((action: WorkspaceAction) => {
    setWorkspace((previous) => {
      const next = reduce(previous, action, newId);
      workspaceRef.current = next;
      return next;
    });
  }, []);
  dispatchRef.current = dispatch;

  // Guarda el workspace 500 ms después de cada cambio (no se sincroniza).
  useEffect(() => {
    if (!loaded) return;
    const host = deps.hostRef.current;
    const settings = deps.settingsRef.current;
    if (host === null || settings === null) return;
    const timer = globalThis.setTimeout(() => {
      void host
        .write(workspacePath(settings.deviceName), encodeText(serializeWorkspace(workspaceRef.current)))
        .catch((error: unknown) => {
          console.error('No se ha podido guardar el espacio de trabajo', error);
          deps.notify(
            t('No se ha podido guardar el espacio de trabajo: {detail}', {
              detail: error instanceof Error ? error.message : String(error),
            }),
            'error',
          );
        });
    }, WORKSPACE_SAVE_DELAY_MS);
    return () => globalThis.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace, loaded]);

  // Al cerrar, vuelca documentos y workspace.
  useEffect(() => {
    return deps.platform.onBeforeQuit(async () => {
      const store = deps.documentsRef.current;
      const host = deps.hostRef.current;
      const settings = deps.settingsRef.current;
      if (store !== null) await store.flush();
      if (host !== null && settings !== null) {
        await host.write(workspacePath(settings.deviceName), encodeText(serializeWorkspace(workspaceRef.current)));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deps.platform]);

  const active = activeTab(workspace);
  return {
    workspace,
    setWorkspace(state) {
      workspaceRef.current = state;
      setWorkspace(state);
    },
    workspaceRef,
    dispatch,
    activeTab: active,
    activePath: active?.path ?? null,
    markLoaded: () => setLoaded(true),
  };
}
