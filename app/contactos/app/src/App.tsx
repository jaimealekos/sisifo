// Aplicación del renderer: bienvenida sin cuentas o pantalla principal.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Notice } from '@suite/ui';
import { t } from './i18n/index.ts';
import type { ContactosApi, Snapshot } from './platform.ts';
import { AccountsWelcome } from './accounts/AccountsWelcome.tsx';
import { PhotoContext, photoIds } from './list/photos.ts';
import { MainScreen } from './shell/MainScreen.tsx';
import { useTheme } from './shell/useTheme.ts';

declare global {
  interface Window {
    contactos?: ContactosApi;
  }
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function MissingApi() {
  return (
    <div className="contacts-missing">
      <Notice
        kind="error"
        message={t('No se pudo conectar con la aplicación de escritorio. Abre Contactos desde su acceso directo.')}
      />
    </div>
  );
}

export function App() {
  useTheme();
  const api = window.contactos;
  if (api === undefined) return <MissingApi />;
  return <ContactosApp api={api} />;
}

function ContactosApp({ api }: { api: ContactosApi }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  const snapshotRef = useRef<Snapshot | null>(null);
  const photosRef = useRef<Record<string, string>>({});
  const requestedRef = useRef<Set<string>>(new Set());
  const initialLoadingRef = useRef(false);
  const queuedRef = useRef<Snapshot | null>(null);
  const aliveRef = useRef(true);

  /** Pide las fotos que faltan; si falla, el siguiente snapshot vuelve a pedirlas. */
  const loadPhotos = useCallback(
    async (next: Snapshot) => {
      const missing = photoIds(next.contacts).filter((id) => !requestedRef.current.has(id));
      if (missing.length === 0) return;
      for (const id of missing) requestedRef.current.add(id);
      try {
        const loaded = await api.getPhotos(missing);
        photosRef.current = { ...photosRef.current, ...loaded };
        if (aliveRef.current) setPhotos(photosRef.current);
      } catch (cause) {
        for (const id of missing) requestedRef.current.delete(id);
        console.warn(`Contactos: no se pudieron cargar las fotos guardadas: ${messageOf(cause)}`);
      }
    },
    [api],
  );

  const show = useCallback((next: Snapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
    setError(null);
  }, []);

  /** El primer dibujo espera a sus fotos, también si llega otro snapshot mientras tanto. */
  const showFirst = useCallback(async () => {
    initialLoadingRef.current = true;
    let next = queuedRef.current;
    while (queuedRef.current !== null) {
      next = queuedRef.current;
      queuedRef.current = null;
      await loadPhotos(next);
    }
    initialLoadingRef.current = false;
    if (aliveRef.current && next !== null) show(next);
  }, [loadPhotos, show]);

  const adopt = useCallback(
    (next: Snapshot) => {
      if (snapshotRef.current !== null) {
        show(next);
        void loadPhotos(next);
        return;
      }
      queuedRef.current = next;
      if (!initialLoadingRef.current) void showFirst();
    },
    [loadPhotos, show, showFirst],
  );

  const refresh = useCallback(
    () =>
      api.getSnapshot().then(
        (next) => {
          adopt(next);
        },
        (cause: unknown) => {
          setError(messageOf(cause));
        },
      ),
    [adopt],
  );

  useEffect(() => {
    aliveRef.current = true;
    void refresh();
    const detach = api.onSnapshot((next) => {
      adopt(next);
    });
    return () => {
      aliveRef.current = false;
      detach();
    };
  }, [api, refresh, adopt]);

  useEffect(() => api.onMaximizedChange(setMaximized), [api]);

  if (snapshot === null) {
    if (error === null) return null;
    return (
      <div className="contacts-missing">
        <Notice kind="error" message={error} action={{ label: t('Reintentar'), onClick: () => void refresh() }} />
      </div>
    );
  }

  const content = snapshot.accounts.length === 0 ? (
    <AccountsWelcome
      api={api}
      settings={snapshot.settings}
      maximized={maximized}
      onWindowControl={(action) => api.windowControl(action)}
      onRefresh={() => void refresh()}
    />
  ) : (
    <MainScreen
      api={api}
      snapshot={snapshot}
      maximized={maximized}
      onWindowControl={(action) => api.windowControl(action)}
      refresh={refresh}
    />
  );
  return <PhotoContext.Provider value={photos}>{content}</PhotoContext.Provider>;
}
