// Resumen previo a aplicar una importación de tareas: listas, tareas
// y lo que se descarta. Confirmar aplica; cancelar no toca `tareas.md`.
import { Button, Modal } from '@suite/ui';
import type { ImportResult } from '@todo/core';
import { t } from '../i18n/index.ts';

export interface ImportDialogProps {
  preview: ImportResult;
  onConfirm(): void;
  onCancel(): void;
}

export function ImportDialog(p: ImportDialogProps) {
  const { summary } = p.preview;
  return (
    <Modal
      title={t('Importar tareas')}
      width={440}
      onClose={p.onCancel}
      footer={
        <>
          <Button variant="secondary" onClick={p.onCancel}>
            {t('Cancelar')}
          </Button>
          <Button variant="primary" onClick={p.onConfirm}>
            {t('Importar')}
          </Button>
        </>
      }
    >
      <div className="import-summary">
        <p>{t('Listas: {count}', { count: summary.lists })}</p>
        <p>{t('Tareas: {count}', { count: summary.tasks })}</p>
        <p>{t('Fechas descartadas: {count}', { count: summary.discarded.dates })}</p>
        <p>{t('Notas descartadas: {count}', { count: summary.discarded.notes })}</p>
        <p className="import-note">
          {t('Las listas nuevas se añaden al final; las existentes no se modifican.')}
        </p>
      </div>
    </Modal>
  );
}
