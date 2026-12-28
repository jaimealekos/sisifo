// Pregunta en qué libreta guardar los contactos de un `.vcf` abierto desde Windows.
import { useState } from 'react';
import { Button, Modal, Select } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { BookView, OpenRequest } from '../platform.ts';
import { errorMessage } from './messages.ts';

/** Nombres que se enseñan antes de resumir el resto. */
const SHOWN_NAMES = 8;

export function ImportOpened(p: {
  request: Extract<OpenRequest, { type: 'vcf' }>;
  /** Libretas en las que se puede escribir; al menos una. */
  books: BookView[];
  onImport(bookId: string): Promise<void>;
  onClose(): void;
}) {
  const [bookId, setBookId] = useState(p.books[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { names, skipped, file } = p.request;
  const rest = names.length - SHOWN_NAMES;

  const run = () => {
    setBusy(true);
    setError(null);
    p.onImport(bookId).catch((cause: unknown) => {
      setBusy(false);
      setError(errorMessage(cause));
    });
  };

  return (
    <Modal
      title={t('Importar contactos')}
      width={440}
      onClose={busy ? () => {} : p.onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={p.onClose}>
            {t('Cancelar')}
          </Button>
          <Button variant="primary" loading={busy} loadingText={t('Guardando…')} disabled={bookId === ''} onClick={run}>
            {t('Importar')}
          </Button>
        </>
      }
    >
      <div className="confirm-dialog">
        <p className="confirm-message">
          {names.length === 1 ? t('«{file}» trae 1 contacto.', { file }) : t('«{file}» trae {count} contactos.', { file, count: names.length })}
        </p>
        <ul className="import-names">
          {names.slice(0, SHOWN_NAMES).map((name, index) => (
            <li key={index}>{name === '' ? t('Sin nombre') : name}</li>
          ))}
          {rest > 0 ? <li>{t('y {count} más', { count: rest })}</li> : null}
        </ul>
        {skipped > 0 ? <p className="confirm-message">{t('No se pudieron leer: {count}.', { count: skipped })}</p> : null}
        <Select
          label={t('Libreta')}
          value={bookId}
          options={p.books.map((book) => ({ value: book.id, label: book.name }))}
          onChange={setBookId}
        />
        {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}
      </div>
    </Modal>
  );
}
