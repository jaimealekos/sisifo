// Fila de contacto de la lista: avatar, nombre y una línea (empresa o correo).
import { t } from '../i18n/index.ts';
import type { ContactEntry } from './grouping.ts';
import { Avatar } from './Avatar.tsx';

export function ContactRow(p: {
  entry: ContactEntry;
  selected: boolean;
  showAccount: boolean;
  rowId: string;
  onSelect(): void;
}) {
  const { entry } = p;
  const name = entry.name === '' ? t('Sin nombre') : entry.name;
  const subtitle = p.showAccount && entry.account !== null
    ? [entry.subtitle, entry.account.label].filter((part) => part !== '').join(' · ')
    : entry.subtitle;
  return (
    <div
      id={p.rowId}
      role="option"
      aria-selected={p.selected}
      aria-label={subtitle === '' ? name : `${name}, ${subtitle}`}
      tabIndex={-1}
      className={`contact-row${p.selected ? ' is-selected' : ''}`}
      onClick={p.onSelect}
    >
      <Avatar photo={entry.contact.photo} name={name} />
      <span className="contact-row-text">
        <span className="contact-row-name">{name}</span>
        {subtitle !== '' ? <span className="contact-row-subtitle">{subtitle}</span> : null}
      </span>
    </div>
  );
}
