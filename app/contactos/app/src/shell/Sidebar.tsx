// Columna lateral: «Todos», grupos y cuentas con sus libretas (casilla de visible).
import { Button, IconButton } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { AccountView, BookView } from '../platform.ts';

export function Sidebar(p: {
  accounts: AccountView[];
  books: BookView[];
  groups: string[];
  activeGroup: string | null;
  inert?: boolean;
  onSelectGroup(group: string | null): void;
  onBookVisible(bookId: string, visible: boolean): void;
  onRemoveAccount(account: AccountView): void;
  onAddAccount(): void;
}) {
  return (
    <aside
      className="contacts-sidebar"
      aria-label={t('Lateral')}
      inert={p.inert === true ? true : undefined}
      aria-hidden={p.inert === true ? true : undefined}
    >
      <nav className="sidebar-nav" aria-label={t('Grupos')}>
        <button
          type="button"
          className={`sidebar-item${p.activeGroup === null ? ' is-active' : ''}`}
          aria-current={p.activeGroup === null ? 'true' : undefined}
          onClick={() => p.onSelectGroup(null)}
        >
          {t('Todos')}
        </button>
        {p.groups.map((group) => (
          <button
            key={group}
            type="button"
            className={`sidebar-item${p.activeGroup === group ? ' is-active' : ''}`}
            aria-current={p.activeGroup === group ? 'true' : undefined}
            onClick={() => p.onSelectGroup(group)}
          >
            {group}
          </button>
        ))}
      </nav>

      <div className="sidebar-accounts">
        <p className="sidebar-heading">{t('Cuentas')}</p>
        {p.accounts.map((account) => {
          const books = p.books.filter((book) => book.accountId === account.id);
          return (
            <div className="sidebar-account" key={account.id}>
              <div className="sidebar-account-head">
                <p className="sidebar-account-label">{account.label}</p>
                <IconButton
                  icon="trash"
                  size="sm"
                  label={t('Quitar cuenta {account}', { account: account.label })}
                  onClick={() => p.onRemoveAccount(account)}
                />
              </div>
              <ul className="sidebar-books" aria-label={t('Libretas de {account}', { account: account.label })}>
                {books.map((book) => (
                  <li key={book.id}>
                    <label className="sidebar-book">
                      <input
                        type="checkbox"
                        checked={book.visible}
                        onChange={(event) => p.onBookVisible(book.id, event.target.checked)}
                      />
                      <span>{book.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <div className="sidebar-footer">
        <Button variant="secondary" icon="plus" onClick={p.onAddAccount}>
          {t('Añadir cuenta')}
        </Button>
      </div>
    </aside>
  );
}
