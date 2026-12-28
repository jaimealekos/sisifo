// Ajustes: orden, IDs de cliente, contraseñas portátiles e importar/exportar .vcf.
import { useRef, useState } from 'react';
import { Button, Modal, Notice, Select, Toggle } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { BookView, ContactosApi, ContactosSettings } from '../platform.ts';
import { errorMessage } from './messages.ts';

export function Settings(p: {
  api: ContactosApi;
  settings: ContactosSettings;
  books: BookView[];
  secretsPersist: boolean;
  onUpdate(patch: Partial<ContactosSettings>): Promise<void>;
  onRefresh(): void;
  onClose(): void;
}) {
  const writableBooks = p.books.filter((book) => !book.capabilities.readOnly);
  const [googleClientId, setGoogleClientId] = useState(p.settings.googleClientId);
  const [googleClientSecret, setGoogleClientSecret] = useState(p.settings.googleClientSecret);
  const [microsoftClientId, setMicrosoftClientId] = useState(p.settings.microsoftClientId);
  const [bookId, setBookId] = useState(writableBooks[0]?.id ?? p.books[0]?.id ?? '');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const workingRef = useRef(false);

  const update = (patch: Partial<ContactosSettings>) => {
    setError(null);
    p.onUpdate(patch).catch((cause: unknown) => setError(errorMessage(cause)));
  };

  const importVcf = () => {
    if (bookId === '' || workingRef.current) return;
    workingRef.current = true;
    setWorking(true);
    setError(null);
    setMessage(null);
    p.api
      .importVcf(bookId)
      .then(
        (result) => {
          if (result === null) {
            setMessage(t('Importación cancelada.'));
            return;
          }
          setMessage(t('{added} añadidos, {skipped} omitidos.', { added: result.added, skipped: result.skipped }));
          p.onRefresh();
        },
        (cause: unknown) => setError(errorMessage(cause)),
      )
      .finally(() => {
        workingRef.current = false;
        setWorking(false);
      });
  };

  const exportVcf = () => {
    if (workingRef.current) return;
    workingRef.current = true;
    setWorking(true);
    const ids = p.books.filter((book) => book.visible).map((book) => book.id);
    setError(null);
    setMessage(null);
    p.api
      .exportVcf(ids)
      .then(
        (count) => {
          if (count === null) {
            setMessage(t('Exportación cancelada.'));
            return;
          }
          setMessage(t('{count} contactos exportados.', { count }));
        },
        (cause: unknown) => setError(errorMessage(cause)),
      )
      .finally(() => {
        workingRef.current = false;
        setWorking(false);
      });
  };

  return (
    <Modal
      title={t('Ajustes')}
      width={640}
      onClose={p.onClose}
      footer={
        <Button variant="secondary" onClick={p.onClose}>
          {t('Cerrar')}
        </Button>
      }
    >
      <div className="contacts-settings">
        <Select
          label={t('Ordenar por')}
          value={p.settings.sortBy}
          options={[
            { value: 'given', label: t('Nombre') },
            { value: 'family', label: t('Apellido') },
          ]}
          onChange={(value) => update({ sortBy: value as ContactosSettings['sortBy'] })}
        />

        <label className="shell-field">
          <span>{t('ID de cliente de Google')}</span>
          <input
            type="text"
            value={googleClientId}
            onChange={(event) => setGoogleClientId(event.target.value)}
            onBlur={() => update({ googleClientId: googleClientId.trim() })}
          />
        </label>
        <label className="shell-field">
          <span>{t('Secreto de cliente de Google')}</span>
          <input
            type="password"
            value={googleClientSecret}
            onChange={(event) => setGoogleClientSecret(event.target.value)}
            onBlur={() => update({ googleClientSecret: googleClientSecret.trim() })}
          />
        </label>
        <label className="shell-field">
          <span>{t('ID de cliente de Microsoft')}</span>
          <input
            type="text"
            value={microsoftClientId}
            onChange={(event) => setMicrosoftClientId(event.target.value)}
            onBlur={() => update({ microsoftClientId: microsoftClientId.trim() })}
          />
        </label>

        <Toggle
          label={t('Contraseñas portátiles')}
          description={t('Las contraseñas de tus cuentas siguen valiendo si copias la carpeta de Sísifo a otro equipo, pero quien tenga la carpeta puede leerlas. Desactivado, las protege Windows y solo valen en este equipo.')}
          checked={p.settings.portableSecrets}
          onChange={(value) => update({ portableSecrets: value })}
        />
        {!p.secretsPersist ? (
          <Notice
            kind="warning"
            message={t('Windows no puede cifrar las contraseñas en este equipo; se pedirán en cada arranque.')}
          />
        ) : null}

        <div className="settings-vcf">
          <Select
            label={t('Libreta para importar')}
            value={bookId}
            options={(writableBooks.length > 0 ? writableBooks : p.books).map((book) => ({
              value: book.id,
              label: book.name,
            }))}
            onChange={setBookId}
          />
          <div className="settings-vcf-actions">
            <Button
              variant="secondary"
              disabled={working || bookId === '' || writableBooks.length === 0}
              onClick={importVcf}
            >
              {t('Importar .vcf')}
            </Button>
            <Button
              variant="secondary"
              disabled={working || p.books.every((book) => !book.visible)}
              onClick={exportVcf}
            >
              {t('Exportar .vcf')}
            </Button>
          </div>
          {message !== null ? <p className="shell-hint" role="status">{message}</p> : null}
          {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}
        </div>
      </div>
    </Modal>
  );
}
