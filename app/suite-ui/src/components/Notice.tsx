// Avisos: recuadro y cola global de avisos flotantes.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Icon, type IconName } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import { t } from '../i18n/ui.ts';

export type NoticeKind = 'info' | 'warning' | 'error' | 'success';

export interface NoticeAction {
  label: string;
  onClick: () => void;
}

const KIND_ICONS: Record<NoticeKind, IconName> = {
  info: 'info',
  warning: 'triangle-alert',
  error: 'octagon-alert',
  success: 'check',
};

interface NoticeEntry {
  id: number;
  kind: NoticeKind;
  message: string;
  action?: NoticeAction;
}

interface NotifyInput {
  kind: NoticeKind;
  message: string;
  action?: NoticeAction;
}

let nextId = 1;
const notices: NoticeEntry[] = [];
const listeners = new Set<() => void>();
let snapshot: readonly NoticeEntry[] = [];

function emit(): void {
  snapshot = notices.slice();
  for (const listener of listeners) listener();
}

function addNotice(input: NotifyInput): void {
  notices.push({ id: nextId, ...input });
  nextId += 1;
  emit();
}

function removeNotice(id: number): void {
  const index = notices.findIndex((notice) => notice.id === id);
  if (index >= 0) {
    notices.splice(index, 1);
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): readonly NoticeEntry[] {
  return snapshot;
}

const noticesApi = { notify: addNotice };

/** Cola global de avisos flotantes. */
export function useNotices(): { notify(n: NotifyInput): void } {
  return noticesApi;
}

function NoticeItem(p: { notice: NoticeEntry }) {
  const [paused, setPaused] = useState(false);
  const { notice } = p;

  useEffect(() => {
    if (notice.kind === 'error' || paused) return;
    const delay = notice.action !== undefined ? 8000 : 4000;
    const timer = setTimeout(() => removeNotice(notice.id), delay);
    return () => clearTimeout(timer);
  }, [notice, paused]);

  return (
    <div
      className={`notice notice-${notice.kind}`}
      role={notice.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setPaused(false);
      }}
    >
      <Icon name={KIND_ICONS[notice.kind]} size={16} className="notice-icon" />
      <span className="notice-message">{notice.message}</span>
      {notice.action !== undefined ? (
        <button type="button" className="notice-action" onClick={notice.action.onClick}>
          {notice.action.label}
        </button>
      ) : null}
      <IconButton icon="x" label={t('Cerrar aviso')} size="sm" onClick={() => removeNotice(notice.id)} />
    </div>
  );
}

/** Pila de avisos flotantes: arriba a la derecha y como mucho tres visibles. */
export function NoticeHost() {
  const list = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return (
    <div className="notice-host">
      {list.slice(0, 3).map((notice) => (
        <NoticeItem key={notice.id} notice={notice} />
      ))}
    </div>
  );
}

/** Recuadro de aviso dentro de una pantalla. */
export function Notice(p: {
  kind: NoticeKind;
  message: string;
  action?: NoticeAction;
  onDismiss?: () => void;
}) {
  return (
    <div className={`notice notice-${p.kind}`} role={p.kind === 'error' ? 'alert' : 'status'}>
      <Icon name={KIND_ICONS[p.kind]} size={16} className="notice-icon" />
      <span className="notice-message">{p.message}</span>
      {p.action !== undefined ? (
        <button type="button" className="notice-action" onClick={p.action.onClick}>
          {p.action.label}
        </button>
      ) : null}
      {p.onDismiss !== undefined ? <IconButton icon="x" label={t('Cerrar aviso')} size="sm" onClick={p.onDismiss} /> : null}
    </div>
  );
}
