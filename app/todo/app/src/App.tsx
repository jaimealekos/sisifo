// Aplicación del renderer: bienvenida o pantalla principal.
import { useCallback, useEffect, useState } from 'react';
import { Notice } from '@suite/ui';
import { t } from './i18n/index.ts';
import type { TodoApi, TodoState } from './platform.ts';
import { MainScreen } from './shell/MainScreen.tsx';
import { Welcome } from './shell/Welcome.tsx';

declare global {
  interface Window {
    todo?: TodoApi;
  }
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function MissingApi() {
  return (
    <div className="todo-missing">
      <Notice
        kind="error"
        message={t('No se pudo conectar con la aplicación de escritorio. Abre To-do desde su acceso directo.')}
      />
    </div>
  );
}

export function App() {
  const api = window.todo;
  if (api === undefined) return <MissingApi />;
  return <TodoApp api={api} />;
}

function TodoApp({ api }: { api: TodoApi }) {
  const [state, setState] = useState<TodoState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoImport, setAutoImport] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api.getState().then(setState, (cause: unknown) => setError(messageOf(cause)));
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  if (state === null) {
    if (error === null) return null;
    return (
      <div className="todo-missing">
        <Notice kind="error" message={error} action={{ label: t('Reintentar'), onClick: load }} />
      </div>
    );
  }
  if (state.folder === null || state.folderError !== null) {
    return (
      <WelcomeScreen
        api={api}
        state={state}
        onState={(next) => {
          setAutoImport(false);
          setState(next);
        }}
        onImport={(next) => {
          setAutoImport(true);
          setState(next);
        }}
      />
    );
  }
  return (
    <MainScreen
      api={api}
      state={state}
      onState={setState}
      autoImport={autoImport}
      onAutoImportDone={() => setAutoImport(false)}
    />
  );
}

function WelcomeScreen(p: {
  api: TodoApi;
  state: TodoState;
  onState(next: TodoState): void;
  onImport(next: TodoState): void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => p.api.onMaximizedChange(setMaximized), [p.api]);

  const open = useCallback(() => {
    if (retrying || importBusy) return;
    setBusy(true);
    setError(null);
    p.api.pickFolder().then(
      (next) => {
        setBusy(false);
        if (next !== null) p.onState(next);
      },
      (cause: unknown) => {
        setBusy(false);
        setError(messageOf(cause));
      },
    );
  }, [p.api, p.onState, retrying, importBusy]);

  const importTasks = useCallback(() => {
    if (retrying || busy) return;
    setImportBusy(true);
    setError(null);
    p.api.pickFolder().then(
      (next) => {
        setImportBusy(false);
        if (next !== null) p.onImport(next);
      },
      (cause: unknown) => {
        setImportBusy(false);
        setError(messageOf(cause));
      },
    );
  }, [p.api, p.onImport, retrying, busy]);

  const retry = useCallback(() => {
    if (busy || importBusy) return;
    setRetrying(true);
    setError(null);
    p.api.getState().then(
      (next) => {
        setRetrying(false);
        p.onState(next);
      },
      (cause: unknown) => {
        setRetrying(false);
        setError(messageOf(cause));
      },
    );
  }, [p.api, p.onState, busy, importBusy]);

  return (
    <Welcome
      appVersion={p.state.appVersion}
      warning={p.state.folderError}
      error={error}
      busy={busy}
      importBusy={importBusy}
      maximized={maximized}
      onOpen={open}
      onImport={importTasks}
      onRetry={retry}
      retrying={retrying}
      onWindowControl={(action) => p.api.windowControl(action)}
    />
  );
}
