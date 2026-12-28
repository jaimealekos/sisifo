// Aviso de descargas de la invitada.
import { useEffect, useRef, useState } from 'react';
import { Icon, IconButton } from '@suite/ui';
import { t } from './i18n/index.ts';
import type { DownloadEvent } from './platform.ts';

const HIDE_MS = 15_000;

export function DownloadToast(p: {
  event: DownloadEvent;
  onOpen(id: string): void;
  onShow(id: string): void;
  onClose(): void;
}) {
  const [paused, setPaused] = useState(false);
  const remaining = useRef(HIDE_MS);
  const shownKey = useRef('');
  const progressing = p.event.state === 'progressing';
  const completed = p.event.state === 'completed';
  const hideable = !progressing;

  // Cada aviso nuevo (o cada cambio de estado) empieza de cero; la pausa no reinicia la cuenta.
  useEffect(() => {
    const key = `${p.event.id}:${p.event.state}`;
    if (shownKey.current === key) return;
    shownKey.current = key;
    remaining.current = HIDE_MS;
  }, [p.event.id, p.event.state]);

  useEffect(() => {
    if (!hideable || paused) return;
    const started = Date.now();
    const timer = setTimeout(p.onClose, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [hideable, paused, p.onClose, p.event.id, p.event.state]);

  const title = progressing ? t('Descargando…') : completed ? t('Descargado') : t('No se pudo descargar');
  const icon = progressing ? 'download' : completed ? 'file-check' : 'triangle-alert';

  return (
    <div
      className="gmail-download"
      role="status"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
    >
      <div className="gmail-download-row">
        <Icon name={icon} size={20} className={`gmail-download-icon gmail-download-icon-${p.event.state}`} />
        <div className="gmail-download-body">
          <div className="gmail-download-heading">
            <span className="gmail-download-title">{title}</span>
            <IconButton icon="x" label={t('Cerrar aviso')} size="sm" onClick={p.onClose} />
          </div>
          <span className="gmail-download-file" title={p.event.fileName}>
            {p.event.fileName}
          </span>
          {completed ? (
            <div className="gmail-download-actions">
              <button type="button" className="gmail-download-primary" onClick={() => p.onOpen(p.event.id)}>
                {t('Abrir')}
              </button>
              <button type="button" className="gmail-download-secondary" onClick={() => p.onShow(p.event.id)}>
                {t('Mostrar en carpeta')}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
