// Confirmación de borrado.
import { useRef } from 'react';
import { Modal } from '../components/index.ts';
import { t } from '../i18n/index.ts';

export function ConfirmDelete(p: {
  name: string;
  kind: 'file' | 'folder';
  noteCount?: number;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const count = p.noteCount ?? 0;
  const title =
    p.kind === 'folder'
      ? count === 1
        ? t('¿Eliminar la carpeta «{name}» y su 1 nota?', { name: p.name })
        : t('¿Eliminar la carpeta «{name}» y sus {count} notas?', { name: p.name, count })
      : t('¿Eliminar «{name}»?', { name: p.name });
  return (
    <Modal
      title={title}
      width={440}
      onClose={p.onClose}
      initialFocus={cancel}
      footer={
        <>
          <button ref={cancel} type="button" className="btn btn-secondary" onClick={p.onClose}>
            {t('Cancelar')}
          </button>
          <button type="button" className="btn btn-danger" onClick={p.onConfirm}>
            {t('Eliminar')}
          </button>
        </>
      }
    >
      <p className="dialog-text">
        {t(
          'Se moverá a la papelera del vault (.trash) en este dispositivo y se borrará en los demás al sincronizar. Puedes recuperarla desde el historial de versiones.',
        )}
      </p>
    </Modal>
  );
}
