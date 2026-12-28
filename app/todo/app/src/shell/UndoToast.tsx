// Aviso temporal para deshacer un borrado.
import { useEffect } from 'react';
import { Notice } from '@suite/ui';
import { t } from '../i18n/index.ts';

/** Tiempo que el aviso ofrece «Deshacer» antes de irse (`--dur-undo`, 6 s). */
export const UNDO_TOAST_MS = 6000;

export interface UndoToastProps {
  message: string;
  onUndo(): void;
  onClose(): void;
}

/** Aviso flotante con el botón «Deshacer». */
export function UndoToast(p: UndoToastProps) {
  useEffect(() => {
    const timer = setTimeout(p.onClose, UNDO_TOAST_MS);
    return () => clearTimeout(timer);
  }, [p.onClose]);

  return (
    <div className="todo-undo">
      <Notice kind="info" message={p.message} action={{ label: t('Deshacer'), onClick: p.onUndo }} />
    </div>
  );
}
