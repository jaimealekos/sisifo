// Lista de ficheros que no se sincronizan, con su motivo, entre el mapa y el registro.
import type { FileSyncState } from '@codice/core';
import { t } from '../../../i18n/index.ts';

export function ExcludedList(p: { files: readonly FileSyncState[] }) {
  return (
    <section className="sync-excluded" aria-label={t('Ficheros excluidos')}>
      <h3 className="sync-excluded-title">
        {t('Excluidos')} <span className="sync-excluded-count">{p.files.length}</span>
      </h3>
      {p.files.length === 0 ? (
        <p className="sync-excluded-empty">{t('Ningún fichero se queda fuera de la sincronización.')}</p>
      ) : (
        <ul className="sync-excluded-list">
          {p.files.map((file) => (
            <li className="sync-excluded-row" key={file.path}>
              <span className="sync-excluded-path" title={file.path}>
                {file.path}
              </span>
              <span className="sync-excluded-reason">{file.detail ?? t('Excluido')}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
