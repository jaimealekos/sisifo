// Aviso breve del proceso principal: abajo a la izquierda, seis segundos y superpuesto
// mientras se ve. Como superpuesto tapa los clics de la app, el primero lo cierra.

import { useEffect, useState } from 'react';

export const NOTICE_DURATION_MS = 6000;

export interface NoticeProps {
  message: string | null;
  onOverlay?: (on: boolean) => void;
  onDone?: () => void;
  durationMs?: number;
}

export function Notice({ message, onOverlay, onDone, durationMs = NOTICE_DURATION_MS }: NoticeProps) {
  const active = message !== null && message !== '';
  const [shown, setShown] = useState(active);

  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    setShown(true);
    const finish = (): void => {
      setShown(false);
      onDone?.();
    };
    const timer = setTimeout(finish, durationMs);
    window.addEventListener('mousedown', finish);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousedown', finish);
    };
  }, [active, message, durationMs, onDone]);

  useEffect(() => {
    if (!shown) return;
    onOverlay?.(true);
    return () => onOverlay?.(false);
  }, [shown, onOverlay]);

  if (!shown || message === null) return null;
  return (
    <div className="suite-notice" role="status">
      {message}
    </div>
  );
}
