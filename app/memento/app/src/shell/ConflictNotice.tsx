// Conflictos de sincronización: elegir qué versión se queda.
import type { Conflict } from '@memento/core';
import { Button, Modal } from '../components/index.ts';
import { t } from '../i18n/index.ts';

export function ConflictNotice(p: {
  conflicts: Conflict[];
  onReapply(conflictId: string): void;
  onDismiss(conflictId: string): void;
  onClose(): void;
}) {
  return (
    <Modal
      title={t('Este evento cambió en dos sitios')}
      width={640}
      onClose={p.onClose}
      footer={
        <Button variant="secondary" onClick={p.onClose}>
          {t('Cerrar')}
        </Button>
      }
    >
      <div className="shell-conflicts">
        {p.conflicts.map((conflict) => (
          <div className="shell-conflict" key={conflict.id}>
            <p className="shell-conflict-title">
              {t('«{title}» se modificó en este equipo y en el servidor a la vez.', { title: conflict.title })}
            </p>
            <div className="shell-conflict-actions">
              <Button variant="secondary" onClick={() => p.onReapply(conflict.id)}>
                {t('Reaplicar mi cambio')}
              </Button>
              <Button variant="danger" onClick={() => p.onDismiss(conflict.id)}>
                {t('Descartar')}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
