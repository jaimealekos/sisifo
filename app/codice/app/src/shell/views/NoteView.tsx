// Vista de nota: editor o lector según el modo, más imágenes y tipos no soportados
//.
import { useEffect, useRef } from 'react';
import { livePreview } from '../../editor/livepreview/index.ts';
import { mountEditor } from '../../editor/index.ts';
import { Button } from '../../components/index.ts';
import { useShell, type Shell } from '../AppState.ts';
import { EmptyTab } from './EmptyTab.tsx';
import { ImageView } from './ImageView.tsx';
import { InlineTitle } from './InlineTitle.tsx';
import { PropertiesCard } from './PropertiesCard.tsx';
import { ReaderView } from './ReaderView.tsx';
import { SyncView } from './sync/SyncView.tsx';
import { SYNC_VIEW_PATH } from './sync/sync-model.ts';
import { t } from '../../i18n/index.ts';

export function NoteView() {
  const shell = useShell();
  const shellRef = useRef<Shell>(shell);
  shellRef.current = shell;
  const hostRef = useRef<HTMLDivElement>(null);

  const path = shell.activePath;
  const tab = shell.activeTab;
  const mode = tab?.mode ?? 'edit';
  const kind = shell.activeKind;
  const loaded = path !== null && shell.loadedPath === path;

  useEffect(() => {
    if (path === null || kind === null || kind === 'image' || kind === 'other') return;
    if (mode !== 'edit' || !loaded) return;
    const parent = hostRef.current;
    if (parent === null) return;

    const current = shellRef.current;
    const view = mountEditor(parent, {
      kind: kind === 'text' ? 'text' : 'markdown',
      text: current.activeText,
      extensions:
        kind === 'markdown'
          ? [
              livePreview({
                context: () => {
                  const live = shellRef.current;
                  return {
                    notePath: live.activePath ?? '',
                    resolveLink: live.resolveLink,
                    resourceUrl: live.resourceUrl,
                    embedSource: live.embedSource,
                  };
                },
                onOpenLink: (target, external, newTab) => {
                  if (external) void shellRef.current.platform.openExternal(target);
                  else shellRef.current.onInternalLink(target, newTab);
                },
                onOpenTag: (tag) => shellRef.current.onTag(tag),
              }),
            ]
          : [],
      onChange: (text) => shellRef.current.updateActiveText(path, text),
      linkCandidates: () =>
        [...shellRef.current.files.keys()]
          .filter((candidate) => candidate.toLowerCase().endsWith('.md'))
          .map((candidate) => candidate.replace(/\.md$/i, '')),
      onOpenLink: (target, external, newTab) => {
        if (external) void shellRef.current.platform.openExternal(target);
        else shellRef.current.onInternalLink(target, newTab);
      },
      readableLineLength: current.settings.readableLineLength,
      spellcheck: current.settings.spellcheck,
    });
    current.registerEditorView(view);
    return () => {
      current.registerEditorView(null);
      view.destroy();
    };
    // Se remonta solo al cambiar de fichero, tipo, modo o al terminar la carga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, kind, mode, loaded]);

  // Pestaña reservada de sincronización: no es un fichero.
  if (path === SYNC_VIEW_PATH) return <SyncView />;

  if (path === null) return <EmptyTab />;

  if (kind === 'image') {
    return (
      <div className="note-view">
        <div className="note-scroll">
          <ImageView />
        </div>
      </div>
    );
  }

  if (kind === 'other') {
    return (
      <div className="note-view">
        <div className="note-scroll note-unsupported">
          <p className="note-unsupported-text">{t('Codice no puede abrir este tipo de fichero')}</p>
          {shell.platform.revealInSystem !== undefined ? (
            <Button
              variant="secondary"
              icon="folder-open"
              onClick={() => {
                void shell.platform.revealInSystem?.(shell.host, path);
              }}
            >
              {t('Mostrar en el Explorador')}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="note-view">
      <div className="note-scroll">
        {kind === 'markdown' ? <InlineTitle path={path} /> : null}
        {mode === 'read' && shell.frontmatter !== null ? <PropertiesCard frontmatter={shell.frontmatter} /> : null}
        {mode === 'read' ? (
          <ReaderView />
        ) : loaded ? (
          <div className="editor-host" ref={hostRef} />
        ) : (
          <div className="editor-loading" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}
