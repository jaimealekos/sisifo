// Editor de contacto en la columna de la ficha, guiado por las capacidades de la libreta.
import { useCallback, useEffect, useRef, useState } from 'react';
import { changedFields, emptyFields, type Capabilities, type ContactFields, type FieldName } from '@contactos/core';
import { Button, Notice, TextField } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { AccountView, BookView } from '../platform.ts';
import type { ContactEntry } from '../list/grouping.ts';
import { formatAddress, formatBirthday } from '../card/actions.ts';
import { ConfirmDialog } from '../shell/ConfirmDialog.tsx';
import { fieldLabelKey } from '../shell/labels.ts';
import { errorMessage } from '../shell/messages.ts';
import { AddressEditor } from './AddressEditor.tsx';
import { BirthdayEditor } from './BirthdayEditor.tsx';
import { LabeledListEditor } from './LabeledListEditor.tsx';
import { editorFields, lostFields, trimToCapabilities } from './rules.ts';

function setField(draft: ContactFields, field: FieldName, value: unknown): ContactFields {
  return { ...draft, [field]: value } as ContactFields;
}

function splitGroups(text: string): string[] {
  return text
    .split(',')
    .map((group) => group.trim())
    .filter((group, index, list) => group !== '' && list.indexOf(group) === index);
}

function birthdayError(caps: Capabilities, birthday: ContactFields['birthday']): string | null {
  if (birthday === null) return null;
  if (
    !Number.isInteger(birthday.day)
    || birthday.day < 1
    || birthday.day > 31
    || !Number.isInteger(birthday.month)
    || birthday.month < 1
    || birthday.month > 12
  ) {
    return t('El cumpleaños necesita día y mes.');
  }
  const year = birthday.year ?? 2000;
  if (!Number.isInteger(year) || year < 1 || year > 9999) {
    return t('El año del cumpleaños no es válido.');
  }
  const daysInMonth = new Date(Date.UTC(year, birthday.month, 0)).getUTCDate();
  if (birthday.day > daysInMonth) return t('El cumpleaños no tiene una fecha válida.');
  if (!caps.birthdayWithoutYear && birthday.year === null) {
    return t('Esta libreta necesita el año del cumpleaños.');
  }
  return null;
}

function preservedText(field: FieldName, fields: ContactFields): string {
  const value = fields[field];
  if (field === 'emails' || field === 'phones' || field === 'urls') {
    return (value as ContactFields['emails']).map((item) => item.value).filter((text) => text !== '').join(', ');
  }
  if (field === 'addresses') return (value as ContactFields['addresses']).map(formatAddress).filter((text) => text !== '').join('; ');
  if (field === 'birthday' && value !== null) return formatBirthday(value as NonNullable<ContactFields['birthday']>);
  if (Array.isArray(value)) return value.join(', ');
  return String(value ?? '');
}

export function ContactEditor(p: {
  mode: 'new' | 'edit';
  contact: ContactEntry | null;
  books: BookView[];
  accounts: AccountView[];
  initialBookId: string | null;
  onSave(bookId: string, fields: ContactFields): Promise<void>;
  onCancel(): void;
  onDirtyChange?(dirty: boolean): void;
}) {
  const writableBooks = p.books.filter((book) => !book.capabilities.readOnly);
  const startBookId =
    p.mode === 'edit' && p.contact !== null
      ? p.contact.book.id
      : (p.initialBookId ?? writableBooks[0]?.id ?? '');
  const [bookId, setBookId] = useState(startBookId);
  const [initial] = useState<ContactFields>(() =>
    p.contact !== null ? structuredClone(p.contact.contact.fields) : emptyFields(),
  );
  const [draft, setDraft] = useState<ContactFields>(() =>
    p.contact !== null ? structuredClone(p.contact.contact.fields) : emptyFields(),
  );
  const [groupsText, setGroupsText] = useState(() => initial.groups.join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askDiscard, setAskDiscard] = useState(false);
  const alive = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const first = formRef.current?.querySelector<HTMLElement>('input, select, textarea');
    first?.focus();
  }, []);

  const selectedBook =
    p.books.find((book) => book.id === bookId) ??
    (p.contact !== null && p.contact.book.id === bookId ? p.contact.book : null);

  const currentDraft: ContactFields = { ...draft, groups: splitGroups(groupsText) };
  const dirty = changedFields(initial, currentDraft).length > 0;

  useEffect(() => {
    p.onDirtyChange?.(dirty);
  }, [dirty, p.onDirtyChange]);

  const cancel = useCallback(() => {
    if (dirty) setAskDiscard(true);
    else p.onCancel();
  }, [dirty, p]);

  const save = useCallback(() => {
    if (saving || selectedBook === null) return;
    const problem = birthdayError(selectedBook.capabilities, currentDraft.birthday);
    if (problem !== null) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    const payload =
      p.mode === 'new' ? trimToCapabilities(selectedBook.capabilities, currentDraft) : currentDraft;
    p.onSave(bookId, payload).then(
      () => {
        if (alive.current) setSaving(false);
      },
      (cause: unknown) => {
        if (!alive.current) return;
        setSaving(false);
        setError(errorMessage(cause));
      },
    );
  }, [bookId, currentDraft, p, saving, selectedBook]);

  if (selectedBook === null) return null;
  const caps = selectedBook.capabilities;
  const { editable, preserved } = editorFields(caps, currentDraft);
  const lost = p.mode === 'new' ? lostFields(caps, currentDraft) : [];
  const accountOf = (book: BookView) => p.accounts.find((account) => account.id === book.accountId)?.label ?? '';
  const has = (field: FieldName) => editable.includes(field);

  return (
    <form
      ref={formRef}
      className="contact-editor"
      aria-label={p.mode === 'new' ? t('Nuevo contacto') : t('Editar contacto')}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        if (
          askDiscard
          || (event.target instanceof Element && event.target.closest('[role="dialog"]') !== null)
        ) {
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
        } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault();
          save();
        }
      }}
    >
      <header className="editor-header">
        <h2>{p.mode === 'new' ? t('Nuevo contacto') : t('Editar contacto')}</h2>
      </header>

      {p.mode === 'new' ? (
        <label className="editor-field">
          <span>{t('Libreta')}</span>
          <select
            className="editor-select"
            value={bookId}
            onChange={(event) => setBookId(event.target.value)}
          >
            {writableBooks.map((book) => (
              <option key={book.id} value={book.id}>
                {t('{book} · {account}', { book: book.name, account: accountOf(book) })}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="editor-hint">
          {t('{book} · {account}', { book: selectedBook.name, account: accountOf(selectedBook) })}
        </p>
      )}

      {lost.length > 0 ? (
        <Notice
          kind="warning"
          message={t('Al cambiar de libreta se perderían estos campos: {fields}.', {
            fields: lost.map((field) => t(fieldLabelKey(field))).join(', '),
          })}
        />
      ) : null}

      <div className="editor-grid">
        {has('givenName') ? (
          <TextField
            label={t(fieldLabelKey('givenName'))}
            value={draft.givenName}
            onChange={(value) => setDraft((current) => setField(current, 'givenName', value))}
          />
        ) : null}
        {has('familyName') ? (
          <TextField
            label={t(fieldLabelKey('familyName'))}
            value={draft.familyName}
            onChange={(value) => setDraft((current) => setField(current, 'familyName', value))}
          />
        ) : null}
        {has('displayName') ? (
          <TextField
            label={t(fieldLabelKey('displayName'))}
            value={draft.displayName}
            onChange={(value) => setDraft((current) => setField(current, 'displayName', value))}
          />
        ) : null}
        {has('nickname') ? (
          <TextField
            label={t(fieldLabelKey('nickname'))}
            value={draft.nickname}
            onChange={(value) => setDraft((current) => setField(current, 'nickname', value))}
          />
        ) : null}
        {has('company') ? (
          <TextField
            label={t(fieldLabelKey('company'))}
            value={draft.company}
            onChange={(value) => setDraft((current) => setField(current, 'company', value))}
          />
        ) : null}
        {has('department') ? (
          <TextField
            label={t(fieldLabelKey('department'))}
            value={draft.department}
            onChange={(value) => setDraft((current) => setField(current, 'department', value))}
          />
        ) : null}
        {has('jobTitle') ? (
          <TextField
            label={t(fieldLabelKey('jobTitle'))}
            value={draft.jobTitle}
            onChange={(value) => setDraft((current) => setField(current, 'jobTitle', value))}
          />
        ) : null}
      </div>

      {has('emails') ? (
        <div className="editor-section">
          <span className="editor-section-title">{t(fieldLabelKey('emails'))}</span>
          <LabeledListEditor
            caps={caps}
            field="emails"
            label={t(fieldLabelKey('emails'))}
            addLabel={t('Añadir correo')}
            value={draft.emails}
            onChange={(value) => setDraft((current) => setField(current, 'emails', value))}
          />
        </div>
      ) : null}

      {has('phones') ? (
        <div className="editor-section">
          <span className="editor-section-title">{t(fieldLabelKey('phones'))}</span>
          <LabeledListEditor
            caps={caps}
            field="phones"
            label={t(fieldLabelKey('phones'))}
            addLabel={t('Añadir teléfono')}
            value={draft.phones}
            onChange={(value) => setDraft((current) => setField(current, 'phones', value))}
          />
        </div>
      ) : null}

      {has('urls') ? (
        <div className="editor-section">
          <span className="editor-section-title">{t(fieldLabelKey('urls'))}</span>
          <LabeledListEditor
            caps={caps}
            field="urls"
            label={t(fieldLabelKey('urls'))}
            addLabel={t('Añadir web')}
            value={draft.urls}
            onChange={(value) => setDraft((current) => setField(current, 'urls', value))}
          />
        </div>
      ) : null}

      {has('addresses') ? (
        <div className="editor-section">
          <span className="editor-section-title">{t(fieldLabelKey('addresses'))}</span>
          <AddressEditor
            caps={caps}
            value={draft.addresses}
            onChange={(value) => setDraft((current) => setField(current, 'addresses', value))}
          />
        </div>
      ) : null}

      {has('birthday') ? (
        <div className="editor-section">
          <span className="editor-section-title">{t(fieldLabelKey('birthday'))}</span>
          <BirthdayEditor
            caps={caps}
            value={draft.birthday}
            onChange={(value) => setDraft((current) => setField(current, 'birthday', value))}
          />
        </div>
      ) : null}

      {has('groups') ? (
        <label className="editor-field">
          <span>{t(fieldLabelKey('groups'))}</span>
          <input
            className="editor-input"
            type="text"
            value={groupsText}
            onChange={(event) => setGroupsText(event.target.value)}
            onBlur={() => {
              const groups = splitGroups(groupsText);
              setGroupsText(groups.join(', '));
              setDraft((current) => setField(current, 'groups', groups));
            }}
          />
        </label>
      ) : null}

      {has('notes') ? (
        <label className="editor-field">
          <span>{t(fieldLabelKey('notes'))}</span>
          <textarea
            className="editor-textarea"
            rows={4}
            value={draft.notes}
            onChange={(event) => setDraft((current) => setField(current, 'notes', event.target.value))}
          />
        </label>
      ) : null}

      {p.mode === 'edit' && preserved.length > 0 ? (
        <section className="editor-preserved" aria-label={t('Valores que esta libreta no guarda')}>
          <p className="editor-section-title">{t('Valores que esta libreta no guarda')}</p>
          {preserved.map((field) => (
            <div className="editor-preserved-row" key={field}>
              <span className="editor-preserved-label">{t(fieldLabelKey(field))}</span>
              <span className="editor-preserved-value">{preservedText(field, currentDraft)}</span>
              <span className="editor-hint">{t('Se conserva sin cambios')}</span>
            </div>
          ))}
        </section>
      ) : null}

      {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}

      <footer className="editor-footer">
        <Button variant="secondary" disabled={saving} onClick={cancel}>
          {t('Cancelar')}
        </Button>
        <Button variant="primary" type="submit" loading={saving} loadingText={t('Guardando…')} disabled={saving}>
          {t('Guardar')}
        </Button>
      </footer>

      {askDiscard ? (
        <ConfirmDialog
          title={t('¿Descartar cambios?')}
          message={t('Los cambios sin guardar se perderán.')}
          confirmLabel={t('Descartar')}
          danger
          onConfirm={() => {
            setAskDiscard(false);
            p.onCancel();
          }}
          onClose={() => setAskDiscard(false)}
        />
      ) : null}
    </form>
  );
}
