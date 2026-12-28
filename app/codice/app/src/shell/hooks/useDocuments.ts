// Documentos abiertos: carga de la pestaña activa, cambios externos y edición
//. El editor solo se monta cuando `loadedPath` coincide con la pestaña.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import { applyExternalText, toggleTaskInText } from '../../editor/index.ts';
import type { DocumentStore } from '../../documents/index.ts';
import type { NoticeKind } from '../../components/index.ts';
import { fileKind } from '../../vault/index.ts';
import type { WorkspaceAction } from '../../workspace/index.ts';
import { runSafely } from './safely.ts';
import { t } from '../../i18n/index.ts';

export type DocumentKind = 'markdown' | 'text' | 'image' | 'other' | null;

export interface UseDocumentsDeps {
  notify(message: string, kind?: NoticeKind): void;
  dispatch(action: WorkspaceAction): void;
  refreshFiles(): Promise<unknown>;
  activePath: string | null;
  documentsRef: { current: DocumentStore | null };
}

export interface DocumentsApi {
  documents: DocumentStore | null;
  setDocuments(store: DocumentStore | null): void;
  documentsRef: { current: DocumentStore | null };
  editorViewRef: { current: EditorView | null };
  activeText: string;
  activeKind: DocumentKind;
  loadedPath: string | null;
  updateActiveText(path: string, text: string): void;
  applyText(path: string, text: string): void;
  toggleTask(line: number): void;
  registerEditorView(view: EditorView | null): void;
  attachStore(store: DocumentStore): () => void;
}

export function useDocuments(deps: UseDocumentsDeps): DocumentsApi {
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const [documents, setDocuments] = useState<DocumentStore | null>(null);
  const [activeText, setActiveText] = useState('');
  const [activeKind, setActiveKind] = useState<DocumentKind>(null);
  const [loadedPath, setLoadedPath] = useState<string | null>(null);

  const editorViewRef = useRef<EditorView | null>(null);
  const activePathRef = useRef<string | null>(null);
  const loadedPathRef = useRef<string | null>(null);
  const activeTextRef = useRef('');
  activePathRef.current = deps.activePath;
  activeTextRef.current = activeText;

  const applyExternalToView = useCallback((text: string) => {
    const view = editorViewRef.current;
    if (view !== null) applyExternalText(view, text);
  }, []);

  const applyText = useCallback(
    (path: string, text: string) => {
      if (path === activePathRef.current && loadedPathRef.current === path) {
        setActiveText(text);
        applyExternalToView(text);
      }
    },
    [applyExternalToView],
  );

  const attachStore = useCallback(
    (store: DocumentStore): (() => void) => {
      const off = store.on((event) => {
        const current = depsRef.current;
        if (event.type === 'external') {
          if (event.path === activePathRef.current) {
            setActiveText(event.text);
            applyExternalToView(event.text);
          }
        } else if (event.type === 'merge-conflict') {
          current.notify(
            t('Otra versión de esta nota llegó mientras escribías; se ha guardado la tuya y la otra quedará como copia de conflicto.'),
            'warning',
          );
        } else if (event.type === 'deleted') {
          if (event.path === activePathRef.current) {
            setActiveText('');
            loadedPathRef.current = null;
            setLoadedPath(null);
            current.notify(
              t('La nota «{path}» se ha eliminado. La pestaña queda vacía.', { path: event.path }),
              'warning',
            );
          }
          current.dispatch({ type: 'file-deleted', path: event.path });
          runSafely(current.refreshFiles(), t('No se ha podido actualizar la lista de ficheros'), current.notify);
        } else if (event.type === 'moved') {
          current.dispatch({ type: 'file-moved', from: event.from, to: event.to });
          runSafely(current.refreshFiles(), t('No se ha podido actualizar la lista de ficheros'), current.notify);
        } else if (event.type === 'error') {
          current.notify(event.message, 'error');
        }
      });
      const offHost = store.attach();
      return () => {
        off();
        offHost();
      };
    },
    [applyExternalToView],
  );

  // Carga el documento de la pestaña activa y marca `loadedPath` solo con su texto ya leído.
  useEffect(() => {
    const current = depsRef.current;
    const store = current.documentsRef.current;
    loadedPathRef.current = null;
    setLoadedPath(null);
    if (store === null) return;
    if (current.activePath === null) {
      setActiveText('');
      setActiveKind(null);
      return;
    }
    let cancelled = false;
    const path = current.activePath;
    const kind = fileKind(path);
    setActiveKind(kind);
    if (kind === 'image' || kind === 'other') {
      setActiveText('');
      loadedPathRef.current = path;
      setLoadedPath(path);
      return;
    }
    void (async () => {
      try {
        const doc = await store.open(path);
        if (cancelled || activePathRef.current !== path) return;
        setActiveText(doc.text);
        loadedPathRef.current = path;
        setLoadedPath(path);
      } catch (error) {
        if (!cancelled) current.notify(error instanceof Error ? error.message : String(error), 'error');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deps.activePath, documents]);

  const updateActiveText = useCallback((path: string, text: string) => {
    if (path !== activePathRef.current || loadedPathRef.current !== path) return;
    setActiveText(text);
    depsRef.current.documentsRef.current?.update(path, text);
  }, []);

  const toggleTask = useCallback((line: number) => {
    const path = activePathRef.current;
    if (path === null || loadedPathRef.current !== path) return;
    const next = toggleTaskInText(activeTextRef.current, line);
    if (next === null) return;
    setActiveText(next);
    depsRef.current.documentsRef.current?.update(path, next);
  }, []);

  const registerEditorView = useCallback((view: EditorView | null) => {
    editorViewRef.current = view;
  }, []);

  return {
    documents,
    setDocuments(store) {
      depsRef.current.documentsRef.current = store;
      setDocuments(store);
    },
    documentsRef: deps.documentsRef,
    editorViewRef,
    activeText,
    activeKind,
    loadedPath,
    updateActiveText,
    applyText,
    toggleTask,
    registerEditorView,
    attachStore,
  };
}
