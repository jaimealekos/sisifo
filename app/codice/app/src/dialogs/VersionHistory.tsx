// Historial de versiones.
import { useEffect, useMemo, useRef, useState } from 'react';
import { NetworkError, type FileVersion } from '@codice/core';
import type { VaultHost } from '../platform.ts';
import { Button, Icon, Modal, Notice } from '../components/index.ts';
import { diffLines, groupVersionsByDay, lineDelta, messageOf } from './logic.ts';
import { locale, msg, t } from '../i18n/index.ts';

const OFFLINE_MESSAGE = msg(
  'No se ha podido restaurar: el servidor no responde. Comprueba la conexión a la tailnet y vuelve a intentarlo.',
);

const decoder = new TextDecoder();

export function VersionHistory(p: {
  host: VaultHost;
  path: string;
  currentText: string;
  onRestore: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const [versions, setVersions] = useState<FileVersion[]>([]);
  const [selected, setSelected] = useState(-1);
  const [text, setText] = useState<string | null>(null);
  const [mode, setMode] = useState<'preview' | 'changes'>('preview');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requested = useRef(-1);

  useEffect(() => {
    let active = true;
    p.host
      .listVersions(p.path)
      .then((list) => {
        if (!active) return;
        setVersions(list);
        if (list.length > 0) void select(0, list);
      })
      .catch((cause: unknown) => {
        if (active) setError(messageOf(cause));
      });
    return () => {
      active = false;
    };
  }, [p.host, p.path]);

  const select = async (index: number, list: FileVersion[] = versions): Promise<void> => {
    const version = list[index];
    if (version === undefined) return;
    requested.current = index;
    setSelected(index);
    setText(null);
    setError(null);
    try {
      const bytes = await p.host.readVersion(version.hash);
      // Si mientras se leía se eligió otra versión, esta respuesta ya no vale.
      if (requested.current !== index) return;
      setText(decoder.decode(bytes));
    } catch (cause) {
      if (requested.current !== index) return;
      setError(cause instanceof NetworkError ? t(OFFLINE_MESSAGE) : messageOf(cause));
    }
  };

  const groups = useMemo(() => groupVersionsByDay(versions, new Date()), [versions]);
  const delta = useMemo(
    () => (text === null ? null : lineDelta(text, p.currentText)),
    [text, p.currentText],
  );
  const diff = useMemo(
    () => (text === null ? [] : diffLines(text, p.currentText)),
    [text, p.currentText],
  );

  const copy = async (): Promise<void> => {
    if (text === null || navigator.clipboard === undefined) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const restore = async (): Promise<void> => {
    if (text === null) return;
    setBusy(true);
    try {
      await p.onRestore(text);
      p.onClose();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  let index = -1;
  return (
    <Modal
      title={t('Historial de versiones')}
      width={1040}
      height={620}
      onClose={p.onClose}
      footer={
        <>
          <Button variant="secondary" disabled={text === null} onClick={() => void copy()}>
            {t('Copiar')}
          </Button>
          <Button
            variant="primary"
            disabled={text === null}
            loading={busy}
            loadingText={t('Restaurando…')}
            onClick={() => void restore()}
          >
            {t('Restaurar esta versión')}
          </Button>
        </>
      }
    >
      <div className="history">
        <div className="history-list">
          {groups.map((group) => (
            <div key={group.label}>
              <div className="history-day">{group.label}</div>
              {group.items.map((version) => {
                index += 1;
                const position = index;
                return (
                  <button
                    type="button"
                    key={`${version.hash}-${version.seq}`}
                    className={`history-row${position === selected ? ' is-selected' : ''}`}
                    onClick={() => void select(position)}
                  >
                    <span className="history-time">{formatTime(version.createdAt)}</span>
                    <span className="history-device">
                      <Icon name={version.device.toLowerCase().includes('iphone') ? 'smartphone' : 'monitor'} size={13} />
                      {version.device}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
          {versions.length === 0 && error === null ? <p className="field-help">{t('No hay versiones de esta nota.')}</p> : null}
        </div>
        <div className="history-view">
          <div className="history-toolbar">
            <span className="settings-row-description">{p.path}</span>
            <div className="segmented" role="radiogroup" aria-label={t('Vista')}>
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'preview'}
                className={`segmented-option${mode === 'preview' ? ' is-selected' : ''}`}
                onClick={() => setMode('preview')}
              >
                {t('Vista previa')}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'changes'}
                className={`segmented-option${mode === 'changes' ? ' is-selected' : ''}`}
                onClick={() => setMode('changes')}
              >
                {t('Cambios')}
              </button>
            </div>
          </div>
          {error !== null ? <Notice kind="error" message={error} /> : null}
          {text !== null && mode === 'preview' ? <pre className="history-text">{text}</pre> : null}
          {text !== null && mode === 'changes' ? (
            <div className="history-diff">
              <p className="settings-row-description">
                {delta === null ? '' : `+${delta.added} · −${delta.removed}`}
              </p>
              <div className="diff-lines">
                {diff.map((line, lineIndex) => (
                  <div key={lineIndex} className={`diff-line diff-${line.kind}`}>
                    <span className="diff-mark">
                      {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''}
                    </span>
                    <span className="diff-text">{line.text}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

function formatTime(createdAt: number): string {
  return new Date(createdAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
}
