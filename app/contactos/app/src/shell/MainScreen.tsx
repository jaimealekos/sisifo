// Pantalla principal: lateral, lista virtual, ficha/editor y atajos.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { rebaseFields, type ContactFields } from '@contactos/core';
import { Notice } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { AccountView, ContactosApi, OpenRequest, Snapshot, WindowAction } from '../platform.ts';
import { AddAccount } from '../accounts/AddAccount.tsx';
import { providerById } from '../accounts/providers.ts';
import { ContactCard } from '../card/ContactCard.tsx';
import { ContactEditor } from '../editor/ContactEditor.tsx';
import { ContactList } from '../list/ContactList.tsx';
import { buildEntries, contactKey, filterEntries, groupsOf, type ContactEntry } from '../list/grouping.ts';
import { edgeSelection, moveSelection, selectByLetter } from '../list/virtual.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { Header } from './Header.tsx';
import { ImportOpened } from './ImportOpened.tsx';
import { fieldLabelKey } from './labels.ts';
import { errorMessage } from './messages.ts';
import { Notices } from './Notices.tsx';
import { PasswordPrompt } from './PasswordPrompt.tsx';
import { Settings } from './Settings.tsx';
import { Sidebar } from './Sidebar.tsx';
import { useShortcuts } from './useShortcuts.ts';

type EditorState =
  | { mode: 'new'; id: number }
  | { mode: 'edit'; id: number; key: string; entry: ContactEntry; base: ContactFields };

type LeaveAction = { kind: 'new' } | { kind: 'select'; key: string | null };

export function MainScreen(p: {
  api: ContactosApi;
  snapshot: Snapshot;
  maximized: boolean;
  onWindowControl(action: WindowAction): void;
  refresh(): Promise<void>;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [leaveAction, setLeaveAction] = useState<LeaveAction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReturnType<typeof buildEntries>[number] | null>(null);
  const [removeAccountTarget, setRemoveAccountTarget] = useState<AccountView | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [showCardOnNarrow, setShowCardOnNarrow] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionWarning, setActionWarning] = useState<string | null>(null);
  const [actionInfo, setActionInfo] = useState<string | null>(null);
  const [lastBookId, setLastBookId] = useState<string | null>(null);
  const [reconnectAccount, setReconnectAccount] = useState<AccountView | null>(null);
  const [openedFiles, setOpenedFiles] = useState<Array<Extract<OpenRequest, { type: 'vcf' }>>>([]);
  const editorIdRef = useRef(0);
  const previousSnapshot = useRef<Snapshot | null>(null);

  const nextEditorId = useCallback(() => {
    editorIdRef.current += 1;
    return editorIdRef.current;
  }, []);

  const allEntries = useMemo(
    () =>
      buildEntries(
        p.snapshot.contacts,
        p.snapshot.books,
        p.snapshot.accounts,
        p.snapshot.settings.sortBy,
      ),
    [p.snapshot],
  );
  const entries = useMemo(() => filterEntries(allEntries, query, group), [allEntries, query, group]);
  const groups = useMemo(() => groupsOf(allEntries), [allEntries]);
  const selectedEntry = allEntries.find((entry) => entry.key === selectedKey) ?? null;
  const writableBooks = p.snapshot.books.filter((book) => !book.capabilities.readOnly);
  const canCreate = writableBooks.length > 0;
  const accountLabel = (account: AccountView | null) => account?.label ?? '';
  const syncing = p.snapshot.accounts.some((account) => account.state === 'syncing');

  const select = useCallback(
    (key: string | null) => {
      if (editor !== null) {
        if (editor.mode === 'edit' && key === editor.key) return;
        if (editorDirty) {
          setLeaveAction({ kind: 'select', key });
          return;
        }
        setEditor(null);
        setEditorDirty(false);
      }
      setSelectedKey(key);
      if (key !== null) setShowCardOnNarrow(true);
    },
    [editor, editorDirty],
  );

  const startNew = useCallback(() => {
    setEditor({ mode: 'new', id: nextEditorId() });
    setEditorDirty(false);
    setShowCardOnNarrow(true);
    setSidebarOpen(false);
    setActionError(null);
  }, [nextEditorId]);

  const openNew = useCallback(() => {
    if (!canCreate) return;
    if (editor !== null && editorDirty) {
      setLeaveAction({ kind: 'new' });
      return;
    }
    startNew();
  }, [canCreate, editor, editorDirty, startNew]);

  const openEdit = useCallback(() => {
    if (selectedEntry === null || selectedEntry.book.capabilities.readOnly) return;
    setEditor({
      mode: 'edit',
      id: nextEditorId(),
      key: selectedEntry.key,
      entry: selectedEntry,
      base: structuredClone(selectedEntry.contact.fields),
    });
    setEditorDirty(false);
    setShowCardOnNarrow(true);
  }, [nextEditorId, selectedEntry]);

  const openDelete = useCallback(() => {
    if (selectedEntry === null || selectedEntry.book.capabilities.readOnly) return;
    setDeleteTarget(selectedEntry);
  }, [selectedEntry]);

  const syncNow = useCallback(() => {
    setActionError(null);
    p.api.syncNow().then(p.refresh, (cause: unknown) => setActionError(errorMessage(cause)));
  }, [p]);

  const focusSearch = useCallback(() => {
    document.getElementById('contacts-search')?.focus();
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<Snapshot['settings']>) => {
      await p.api.updateSettings(patch);
      await p.refresh();
    },
    [p],
  );

  const saveEditor = useCallback(
    async (bookId: string, fields: ContactFields) => {
      if (editor === null) return;
      if (editor.mode === 'edit') {
        const { bookId: targetBookId, remoteId } = editor.entry.contact;
        const targetBook = p.snapshot.books.find((item) => item.id === targetBookId);
        const latestContact = p.snapshot.contacts.find(
          (item) => item.bookId === targetBookId && item.remoteId === remoteId,
        );
        if (targetBook === undefined || (targetBook.visible && latestContact === undefined)) {
          throw new Error(t('El contacto ya no existe.'));
        }
        const latest = latestContact?.fields ?? editor.entry.contact.fields;
        const rebased = rebaseFields(editor.base, fields, latest);
        const clashWarning =
          rebased.clashes.length === 0
            ? null
            : t('Se guardaron los cambios, pero estos campos también cambiaron en el servidor: {fields}.', {
              fields: rebased.clashes.map((field) => t(fieldLabelKey(field))).join(', '),
            });
        await p.api.updateContact(targetBookId, remoteId, rebased.fields);
        if (clashWarning !== null) setActionWarning(clashWarning);
      } else {
        const remoteId = await p.api.createContact(bookId, fields);
        setLastBookId(bookId);
        setSelectedKey(contactKey(bookId, remoteId));
      }
      setEditor(null);
      setEditorDirty(false);
      await p.refresh();
    },
    [editor, p],
  );

  const reconnect = useCallback(
    (account: AccountView) => {
      const provider = providerById(account.provider);
      if (provider.kind === 'carddav') {
        setReconnectAccount(account);
        return;
      }
      setActionError(null);
      p.api.reconnect(account.id, null).then(p.refresh, (cause: unknown) => setActionError(errorMessage(cause)));
    },
    [p],
  );

  const runAction = useCallback(
    (action: () => Promise<void>) => {
      setActionError(null);
      action().then(p.refresh, (cause: unknown) => setActionError(errorMessage(cause)));
    },
    [p],
  );

  const shortcutsEnabled =
    editor === null &&
    deleteTarget === null &&
    !settingsOpen &&
    !addAccountOpen &&
    reconnectAccount === null &&
    openedFiles.length === 0;

  useShortcuts({
    enabled: shortcutsEnabled,
    onCreate: openNew,
    onSearch: focusSearch,
    onEdit: openEdit,
    onDelete: openDelete,
    onSync: syncNow,
    onMove: (delta) => {
      const next = moveSelection(entries, selectedKey, delta);
      if (next !== null) select(next);
    },
    onEdge: (edge) => {
      const next = edgeSelection(entries, edge);
      if (next !== null) select(next);
    },
    onLetter: (letter) => {
      const next = selectByLetter(entries, selectedKey, letter);
      if (next !== null) select(next);
    },
  });

  const openContact = useCallback(
    (bookId: string, remoteId: string) => {
      const key = contactKey(bookId, remoteId);
      if (!allEntries.some((entry) => entry.key === key)) {
        setActionError(t('El contacto ya no existe.'));
        return;
      }
      setQuery('');
      setGroup(null);
      select(key);
    },
    [allEntries, select],
  );
  const openContactRef = useRef(openContact);
  openContactRef.current = openContact;

  /** Recoge todo lo que la suite ha pedido abrir, también antes de montarse esta pantalla. */
  const takeOpenRequests = useCallback(async () => {
    try {
      for (;;) {
        const request = await p.api.takeOpenRequest();
        if (request === null) return;
        if (request.type === 'contact') openContactRef.current(request.bookId, request.remoteId);
        else setOpenedFiles((current) => [...current, request]);
      }
    } catch (cause) {
      setActionError(errorMessage(cause));
    }
  }, [p.api]);

  useEffect(() => {
    void takeOpenRequests();
  }, [takeOpenRequests]);

  useEffect(
    () =>
      p.api.onCommand((command) => {
        if (command === 'new-contact') openNew();
        else if (command === 'add-account') setAddAccountOpen(true);
        else if (command === 'sync') syncNow();
        else if (command === 'search') focusSearch();
        else if (command === 'open') void takeOpenRequests();
      }),
    [p.api, openNew, syncNow, focusSearch, takeOpenRequests],
  );

  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 899px)');
    if (media === undefined) return;
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const previous = previousSnapshot.current;
    previousSnapshot.current = p.snapshot;
    if (previous === null) return;
    const previousKeys = new Set(
      previous.contacts.map((item) => contactKey(item.bookId, item.remoteId)),
    );
    const findMoved = (oldKey: string, oldContact: ContactEntry | null) => {
      const old = oldContact?.contact
        ?? previous.contacts.find((item) => contactKey(item.bookId, item.remoteId) === oldKey);
      if (old === undefined) return null;
      if (p.snapshot.contacts.some((item) => contactKey(item.bookId, item.remoteId) === oldKey)) {
        return null;
      }
      const appeared = p.snapshot.contacts.filter(
        (item) =>
          item.bookId === old.bookId
          && !previousKeys.has(contactKey(item.bookId, item.remoteId)),
      );
      const sameFields = appeared.filter(
        (item) => JSON.stringify(item.fields) === JSON.stringify(old.fields),
      );
      const candidates = sameFields.length > 0 ? sameFields : appeared;
      if (candidates.length !== 1) return null;
      const next = candidates[0]!;
      return { old, next, key: contactKey(next.bookId, next.remoteId) };
    };
    setSelectedKey((current) => {
      if (current === null) return current;
      const moved = findMoved(current, null);
      return moved === null ? current : moved.key;
    });
    setEditor((current) => {
      if (current === null || current.mode !== 'edit') return current;
      const moved = findMoved(current.key, current.entry);
      if (moved === null) return current;
      return {
        ...current,
        key: moved.key,
        entry: { ...current.entry, key: moved.key, contact: moved.next },
      };
    });
  }, [p.snapshot]);

  const confirmLeave = useCallback(() => {
    const action = leaveAction;
    setLeaveAction(null);
    if (action === null) return;
    setEditor(null);
    setEditorDirty(false);
    if (action.kind === 'new') {
      startNew();
      return;
    }
    setSelectedKey(action.key);
    if (action.key !== null) setShowCardOnNarrow(true);
  }, [leaveAction, startNew]);

  const defaultBookId =
    lastBookId !== null && writableBooks.some((book) => book.id === lastBookId)
      ? lastBookId
      : (writableBooks[0]?.id ?? null);

  return (
    <div
      className={`contacts-shell${showCardOnNarrow ? ' is-card' : ''}${sidebarOpen ? ' is-sidebar-open' : ''}`}
    >
      <Header
        maximized={p.maximized}
        canCreate={canCreate}
        syncing={syncing}
        sidebarOpen={sidebarOpen}
        onMenu={() => setSidebarOpen((value) => !value)}
        onNew={openNew}
        onSync={syncNow}
        onSettings={() => setSettingsOpen(true)}
        onWindowControl={p.onWindowControl}
      />
      {sidebarOpen ? (
        <button
          type="button"
          className="contacts-veil"
          aria-label={t('Cerrar menú')}
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}
      <div className="contacts-columns">
        <Sidebar
          accounts={p.snapshot.accounts}
          books={p.snapshot.books}
          groups={groups}
          activeGroup={group}
          inert={narrow && !sidebarOpen}
          onSelectGroup={(next) => {
            setGroup(next);
            setSidebarOpen(false);
          }}
          onBookVisible={(bookId, visible) => {
            runAction(() => p.api.setBookVisible(bookId, visible));
          }}
          onRemoveAccount={setRemoveAccountTarget}
          onAddAccount={() => {
            setAddAccountOpen(true);
            setSidebarOpen(false);
          }}
        />

        <ContactList
          entries={entries}
          selectedKey={selectedKey}
          showAccount={p.snapshot.accounts.length > 1}
          query={query}
          onQueryChange={setQuery}
          onSelect={select}
        />

        <section className="contacts-card-pane" aria-label={t('Ficha de contacto')}>
          <div className="contacts-banners">
            <Notices
              snapshot={p.snapshot}
              onReconnect={reconnect}
              onRetry={syncNow}
              onReapply={(id) => runAction(() => p.api.reapplyConflict(id))}
              onDismiss={(id) => runAction(() => p.api.dismissConflict(id))}
              onRetryContact={(contact) =>
                runAction(() => p.api.updateContact(contact.bookId, contact.remoteId, contact.fields))
              }
              onOpenContact={(contact) => select(contactKey(contact.bookId, contact.remoteId))}
            />
            {actionInfo !== null ? (
              <Notice kind="info" message={actionInfo} onDismiss={() => setActionInfo(null)} />
            ) : null}
            {actionWarning !== null ? (
              <Notice kind="warning" message={actionWarning} onDismiss={() => setActionWarning(null)} />
            ) : null}
            {actionError !== null ? (
              <Notice kind="error" message={actionError} onDismiss={() => setActionError(null)} />
            ) : null}
          </div>

          {editor !== null ? (
            <ContactEditor
              key={`${editor.mode}-${editor.id}`}
              mode={editor.mode}
              contact={editor.mode === 'edit' ? editor.entry : null}
              books={p.snapshot.books}
              accounts={p.snapshot.accounts}
              initialBookId={defaultBookId}
              onSave={saveEditor}
              onCancel={() => {
                setEditor(null);
                setEditorDirty(false);
              }}
              onDirtyChange={setEditorDirty}
            />
          ) : selectedEntry !== null ? (
            <ContactCard
              api={p.api}
              entry={selectedEntry}
              onEdit={openEdit}
              onDelete={openDelete}
              onBack={() => setShowCardOnNarrow(false)}
            />
          ) : (
            <p className="contacts-empty">{t('Elige un contacto.')}</p>
          )}
        </section>
      </div>

      {deleteTarget !== null ? (
        <ConfirmDialog
          title={t('Eliminar contacto')}
          message={t('Se borrará «{name}» de la cuenta «{account}» ({book}).', {
            name: deleteTarget.name === '' ? t('Sin nombre') : deleteTarget.name,
            account: accountLabel(deleteTarget.account),
            book: deleteTarget.book.name,
          })}
          confirmLabel={t('Eliminar')}
          danger
          onConfirm={() => {
            const { bookId, remoteId } = deleteTarget.contact;
            return p.api
              .removeContact(bookId, remoteId)
              .then(() => {
                setDeleteTarget(null);
                setSelectedKey(null);
                setShowCardOnNarrow(false);
                return p.refresh();
              });
          }}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}

      {removeAccountTarget !== null ? (
        <ConfirmDialog
          title={t('Quitar cuenta')}
          message={t(
            'Se quitará la cuenta «{account}» de este equipo y se borrará su copia local, incluidas las libretas y los cambios sin subir. No se borra nada del servicio.',
            { account: removeAccountTarget.label },
          )}
          confirmLabel={t('Quitar cuenta')}
          danger
          onConfirm={() => {
            const target = removeAccountTarget;
            return p.api.removeAccount(target.id).then(() => {
              if (selectedEntry?.book.accountId === target.id) {
                setSelectedKey(null);
                setShowCardOnNarrow(false);
              }
              if (editor?.mode === 'edit' && editor.entry.book.accountId === target.id) {
                setEditor(null);
                setEditorDirty(false);
              }
              setRemoveAccountTarget(null);
              return p.refresh();
            });
          }}
          onClose={() => setRemoveAccountTarget(null)}
        />
      ) : null}

      {leaveAction !== null ? (
        <ConfirmDialog
          title={t('¿Descartar cambios?')}
          message={t('Los cambios sin guardar se perderán.')}
          confirmLabel={t('Descartar')}
          danger
          onConfirm={confirmLeave}
          onClose={() => setLeaveAction(null)}
        />
      ) : null}

      {settingsOpen ? (
        <Settings
          api={p.api}
          settings={p.snapshot.settings}
          books={p.snapshot.books}
          secretsPersist={p.snapshot.secretsPersist}
          onUpdate={updateSettings}
          onRefresh={p.refresh}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}

      {addAccountOpen ? (
        <AddAccount
          api={p.api}
          settings={p.snapshot.settings}
          onClose={() => setAddAccountOpen(false)}
          onRefresh={p.refresh}
        />
      ) : null}

      {openedFiles[0] !== undefined ? (
        <ImportOpened
          key={openedFiles[0].id}
          request={openedFiles[0]}
          books={writableBooks}
          onImport={async (bookId) => {
            const { id } = openedFiles[0]!;
            const result = await p.api.importOpened(id, bookId);
            setOpenedFiles((current) => current.slice(1));
            setActionInfo(t('{added} añadidos, {skipped} omitidos.', result));
            await p.refresh();
          }}
          onClose={() => setOpenedFiles((current) => current.slice(1))}
        />
      ) : null}

      {reconnectAccount !== null ? (
        <PasswordPrompt
          accountLabel={reconnectAccount.label}
          onConnect={async (password) => {
            await p.api.reconnect(reconnectAccount.id, password);
            await p.refresh();
            setReconnectAccount(null);
          }}
          onClose={() => setReconnectAccount(null)}
        />
      ) : null}
    </div>
  );
}
