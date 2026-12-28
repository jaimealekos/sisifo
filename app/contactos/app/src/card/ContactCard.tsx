// Ficha de un contacto: solo los campos con valor, con acciones y «Copiar».
import { useEffect, useState, type ReactNode } from 'react';
import type { FieldName, Labeled } from '@contactos/core';
import { Button, Notice } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { ContactosApi } from '../platform.ts';
import type { ContactEntry } from '../list/grouping.ts';
import { Avatar } from '../list/Avatar.tsx';
import { fieldLabelKey, kindLabelKey } from '../shell/labels.ts';
import { errorMessage } from '../shell/messages.ts';
import {
  formatAddress,
  formatBirthday,
  mailtoUrl,
  mapUrl,
  telUrl,
  webUrl,
} from './actions.ts';

function labelOf(item: Labeled): string {
  return item.kind === 'custom' && item.label !== null && item.label.trim() !== ''
    ? item.label
    : t(kindLabelKey(item.kind));
}

export function ContactCard(p: {
  api: ContactosApi;
  entry: ContactEntry;
  onEdit(): void;
  onDelete(): void;
  onBack(): void;
}) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { entry } = p;

  useEffect(() => {
    setFeedback(null);
    setError(null);
  }, [entry.contact.bookId, entry.contact.remoteId]);
  const f = entry.contact.fields;
  const readOnly = entry.book.capabilities.readOnly;
  const name = entry.name === '' ? t('Sin nombre') : entry.name;

  const copy = (text: string) => {
    setError(null);
    const write = navigator.clipboard?.writeText(text);
    if (write === undefined) {
      setError(t('No se pudo copiar.'));
      return;
    }
    write.then(
      () => setFeedback(t('Copiado.')),
      (cause: unknown) => setError(errorMessage(cause)),
    );
  };

  const open = (url: string) => {
    setError(null);
    p.api.openLink(url).catch((cause: unknown) => setError(errorMessage(cause)));
  };

  const textField = (field: FieldName, value: string) =>
    value.trim() === '' ? null : (
      <div className="card-field" key={field}>
        <span className="card-field-label">{t(fieldLabelKey(field))}</span>
        <span className="card-field-value">{value}</span>
      </div>
    );

  const actionRow = (key: string, label: string, value: string, actions: ReactNode) => (
    <div className="card-field" key={key}>
      {label !== '' ? <span className="card-field-label">{label}</span> : null}
      <div className="card-action-row">
        <span className="card-field-value">{value}</span>
        <span className="card-actions">{actions}</span>
      </div>
    </div>
  );

  return (
    <article className="contact-card" aria-label={t('Ficha de {name}', { name })}>
      <button type="button" className="contactos-back" onClick={p.onBack}>
        {t('Atrás')}
      </button>
      <header className="contact-card-header">
        <Avatar photo={entry.contact.photo} name={name} size="lg" />
        <div className="contact-card-title">
          <h2>{name}</h2>
          {f.jobTitle.trim() !== '' || f.company.trim() !== '' ? (
            <p className="contact-card-subtitle">{[f.jobTitle.trim(), f.company.trim()].filter((s) => s !== '').join(' · ')}</p>
          ) : null}
          {entry.account !== null ? (
            <p className="contact-card-meta">
              {t('{book} · {account}', { book: entry.book.name, account: entry.account.label })}
            </p>
          ) : null}
        </div>
        {readOnly ? null : (
          <div className="contact-card-buttons">
            <Button variant="secondary" icon="pencil" onClick={p.onEdit}>
              {t('Editar')}
            </Button>
            <Button variant="danger" icon="trash" onClick={p.onDelete}>
              {t('Eliminar')}
            </Button>
          </div>
        )}
      </header>

      {readOnly ? (
        <p className="contact-readonly">{t('Esta libreta es de solo lectura')}</p>
      ) : null}

      {entry.contact.pending?.state === 'failed' ? (
        <Notice kind="warning" message={t('No se pudo subir este contacto: {message}', { message: entry.contact.pending.message })} />
      ) : null}

      {feedback !== null ? <p className="card-feedback" role="status">{feedback}</p> : null}
      {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}

      <div className="card-fields">
        {textField('nickname', f.nickname)}
        {textField('department', f.department)}
        {textField('company', f.company)}
        {textField('jobTitle', f.jobTitle)}

        {f.emails.map((email, index) =>
          actionRow(
            `email-${index}`,
            labelOf(email),
            email.value,
            <>
              <button
                type="button"
                className="contact-action"
                aria-label={t('Escribir a {value}', { value: email.value })}
                onClick={() => open(mailtoUrl(email.value))}
              >
                {t('Escribir')}
              </button>
              <button
                type="button"
                className="contact-action"
                aria-label={t('Copiar {value}', { value: email.value })}
                onClick={() => copy(email.value)}
              >
                {t('Copiar')}
              </button>
            </>,
          ),
        )}

        {f.phones.map((phone, index) =>
          actionRow(
            `phone-${index}`,
            labelOf(phone),
            phone.value,
            <>
              <button
                type="button"
                className="contact-action"
                aria-label={t('Llamar a {value}', { value: phone.value })}
                onClick={() => open(telUrl(phone.value))}
              >
                {t('Llamar')}
              </button>
              <button
                type="button"
                className="contact-action"
                aria-label={t('Copiar {value}', { value: phone.value })}
                onClick={() => copy(phone.value)}
              >
                {t('Copiar')}
              </button>
            </>,
          ),
        )}

        {f.urls.map((url, index) =>
          actionRow(
            `url-${index}`,
            labelOf(url),
            url.value,
            <>
              <button
                type="button"
                className="contact-action"
                aria-label={t('Abrir {value}', { value: url.value })}
                onClick={() => open(webUrl(url.value))}
              >
                {t('Abrir')}
              </button>
              <button
                type="button"
                className="contact-action"
                aria-label={t('Copiar {value}', { value: url.value })}
                onClick={() => copy(url.value)}
              >
                {t('Copiar')}
              </button>
            </>,
          ),
        )}

        {f.addresses.map((address, index) => {
          const formatted = formatAddress(address);
          return actionRow(
            `address-${index}`,
            labelOf({ value: '', kind: address.kind, label: address.label }),
            formatted,
            <>
              <button
                type="button"
                className="contact-action"
                aria-label={t('Abrir mapa de {value}', { value: formatted })}
                onClick={() => open(mapUrl(formatted))}
              >
                {t('Mapa')}
              </button>
              <button
                type="button"
                className="contact-action"
                aria-label={t('Copiar {value}', { value: formatted })}
                onClick={() => copy(formatted)}
              >
                {t('Copiar')}
              </button>
            </>,
          );
        })}

        {f.birthday !== null ? (
          <div className="card-field">
            <span className="card-field-label">{t(fieldLabelKey('birthday'))}</span>
            <span className="card-field-value">{formatBirthday(f.birthday)}</span>
          </div>
        ) : null}

        {f.groups.length > 0 ? (
          <div className="card-field">
            <span className="card-field-label">{t(fieldLabelKey('groups'))}</span>
            <span className="card-field-value">{f.groups.join(', ')}</span>
          </div>
        ) : null}

        {f.notes.trim() !== '' ? (
          <div className="card-field">
            <span className="card-field-label">{t(fieldLabelKey('notes'))}</span>
            <span className="card-field-value card-notes">{f.notes}</span>
          </div>
        ) : null}
      </div>
    </article>
  );
}
