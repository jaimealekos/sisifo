// Aplicación del renderer: estado global, composición de columna y vistas, atajos,
// ajustes, añadir calendario, primer arranque, avisos, conflictos y deshacer
//. No lanza: todo error se muestra como aviso.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addMonths, startOfDay } from '@memento/core';
import type {
  Account,
  CalendarConfig,
  EditMode,
  EventDraft,
  Occurrence,
  OccurrenceRef,
  Settings as SettingsData,
  UndoInfo,
} from '@memento/core';
import { Button, Modal, NoticeHost, useNotices } from './components/index.ts';
import { CalendarView, Header } from './views/index.ts';
import { Sidebar } from './sidebar/index.ts';
import {
  DeleteDialog,
  EventCard,
  EventEditor,
  ScopeDialog,
  SearchPalette,
  recurrenceText,
} from './event/index.ts';
import { stepAnchor, type ViewKind } from './layout/index.ts';
import { calendarClass } from './theme/index.ts';
import { useMemento } from './shell/useMemento.ts';
import { useCalendarTheme } from './shell/useCalendarTheme.ts';
import { useShortcuts } from './shell/useShortcuts.ts';
import { Settings } from './shell/Settings.tsx';
import { AddCalendar } from './shell/AddCalendar.tsx';
import { FirstRun } from './shell/FirstRun.tsx';
import { PasswordPrompt } from './shell/PasswordPrompt.tsx';
import { ConflictNotice } from './shell/ConflictNotice.tsx';
import { OpenTargetDialog } from './shell/OpenTargetDialog.tsx';
import { errorMessage } from './shell/messages.ts';
import type { OpenTargetPreview } from './platform.ts';
import { t } from './i18n/index.ts';

interface CardState {
  occurrence: Occurrence;
  rect: DOMRect;
  recurrence: string | null;
}

interface EditorState {
  initial: EventDraft;
  isNew: boolean;
  ref: OccurrenceRef | null;
  recurring: boolean;
  originalCalendarId: string;
  rect: DOMRect;
}

interface ScopeState {
  action: 'edit' | 'move' | 'delete';
  run(mode: EditMode): void;
}

function refOf(occurrence: Occurrence): OccurrenceRef {
  return { calendarId: occurrence.calendarId, href: occurrence.href, recurrenceId: occurrence.recurrenceId };
}

/** Hora siguiente en punto, para la creación rápida con N. */
function nextHour(now: number): number {
  return Math.ceil(now / 3_600_000) * 3_600_000;
}

export function App() {
  const api = window.memento;
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const { notify } = useNotices();
  const onError = useCallback((message: string) => notify({ kind: 'error', message }), [notify]);

  const [view, setView] = useState<ViewKind>('month');
  const [anchor, setAnchor] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [miniAnchor, setMiniAnchor] = useState(() => Date.now());
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [card, setCard] = useState<CardState | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [scope, setScope] = useState<ScopeState | null>(null);
  const [removeOccurrence, setRemoveOccurrence] = useState<Occurrence | null>(null);
  const [removeCalendarId, setRemoveCalendarId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [openTarget, setOpenTarget] = useState<OpenTargetPreview | null>(null);
  // Escape llega dos veces (diálogo y atajos globales): solo se avisa del primer cierre, o el
  // siguiente .ics en espera se daría por visto.
  const openTargetPending = useRef(false);
  const openTargetImporting = useRef(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addCalendarOpen, setAddCalendarOpen] = useState(false);
  const [pendingAddCalendar, setPendingAddCalendar] = useState(false);
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [reauthId, setReauthId] = useState<string | null>(null);
  const [dismissedPassword, setDismissedPassword] = useState<string[]>([]);
  const [selected, setSelected] = useState<OccurrenceRef | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const initialized = useRef(false);

  const { snapshot, setSnapshot, occurrences, density, refresh } = useMemento(
    api,
    view,
    anchor,
    miniAnchor,
    tz,
    onError,
  );

  const calendars = useMemo(() => snapshot?.calendars ?? [], [snapshot]);
  const writableCalendars = useMemo(() => calendars.filter((calendar) => !calendar.readOnly), [calendars]);
  const calendarMap = useMemo(() => new Map(calendars.map((calendar) => [calendar.id, calendar])), [calendars]);
  const visibleOccurrences = useMemo(() => {
    const visible = new Set(calendars.filter((calendar) => !calendar.hidden).map((calendar) => calendar.id));
    return occurrences.filter((occurrence) => visible.has(occurrence.calendarId));
  }, [occurrences, calendars]);

  const skin = snapshot?.settings.skin ?? null;
  useCalendarTheme(api, skin, calendars, onError);

  // Primera carga: vista y columna según los ajustes guardados.
  useEffect(() => {
    if (snapshot === null || initialized.current) return;
    initialized.current = true;
    setView(snapshot.settings.defaultView);
    setSidebarHidden(snapshot.settings.sidebarCollapsed);
  }, [snapshot]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Estado de la ventana: controles de la cabecera y del primer arranque.
  useEffect(() => api.onMaximizedChange(setMaximized), [api]);

  // Por debajo de 1024 px la columna pasa a cajón superpuesto (§12).
  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 1023px)');
    if (media === undefined) return;
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const refreshSnapshot = useCallback(() => {
    api.getSnapshot().then(
      (next) => setSnapshot(() => next),
      (cause: unknown) => onError(errorMessage(cause)),
    );
  }, [api, onError, setSnapshot]);

  const changeSettings = useCallback(
    (patch: Partial<SettingsData>) => {
      setSnapshot((current) => (current === null ? current : { ...current, settings: { ...current.settings, ...patch } }));
      api.updateSettings(patch).catch((cause: unknown) => {
        onError(errorMessage(cause));
        refreshSnapshot(); // el cambio no se aplicó: se vuelve a mostrar lo que hay de verdad
      });
    },
    [api, onError, refreshSnapshot, setSnapshot],
  );

  const toggleSidebar = useCallback(() => {
    if (narrow) {
      setDrawerOpen((open) => !open);
      return;
    }
    setSidebarHidden((hidden) => {
      const next = !hidden;
      changeSettings({ sidebarCollapsed: next });
      return next;
    });
  }, [changeSettings, narrow]);

  const goToday = useCallback(() => setAnchor(Date.now()), []);
  const step = useCallback((delta: number) => setAnchor((current) => stepAnchor(view, current, delta, tz)), [view, tz]);
  const syncNow = useCallback(() => {
    api.syncNow().catch((cause: unknown) => onError(errorMessage(cause)));
  }, [api, onError]);

  const notifyDone = useCallback(
    (info: UndoInfo) => {
      refresh();
      notify({
        kind: 'info',
        message: info.label,
        action:
          info.canUndo
            ? {
                label: t('Deshacer'),
                onClick: () => {
                  api.undo().then(
                    (undone) => {
                      if (undone !== null) notify({ kind: 'info', message: undone.label });
                      refresh();
                    },
                    (cause: unknown) => onError(errorMessage(cause)),
                  );
                },
              }
            : undefined,
      });
    },
    [api, notify, onError, refresh],
  );

  const newDraft = useCallback(
    (start: number, end: number, allDay: boolean): EventDraft => ({
      calendarId: snapshot?.settings.defaultCalendarId ?? writableCalendars[0]?.id ?? '',
      title: '',
      allDay,
      start,
      end,
      timezone: tz,
      location: '',
      description: '',
      status: 'confirmed',
      alarms: [],
      recurrence: null,
    }),
    [snapshot, tz, writableCalendars],
  );

  const openNew = useCallback(() => {
    const start = nextHour(Date.now());
    const draft = newDraft(start, start + 3_600_000, false);
    // «Nuevo» se ancla al botón de la cabecera (§4.3).
    const rect = document.querySelector('.header-new')?.getBoundingClientRect() ?? new DOMRect();
    setEditor({ initial: draft, isNew: true, ref: null, recurring: false, originalCalendarId: draft.calendarId, rect });
  }, [newDraft]);

  const openCreate = useCallback(
    (start: number, end: number, allDay: boolean, rect: DOMRect) => {
      const draft = newDraft(start, end, allDay);
      setEditor({ initial: draft, isNew: true, ref: null, recurring: false, originalCalendarId: draft.calendarId, rect });
    },
    [newDraft],
  );

  const revealOccurrence = useCallback(
    (occurrence: Occurrence) => {
      setAnchor(startOfDay(occurrence.start, tz));
      setCard({ occurrence, rect: new DOMRect(), recurrence: null });
      setSelected(refOf(occurrence));
    },
    [tz],
  );

  // `open-event` de la bandeja: lleva la vista al día de la ocurrencia y abre su ficha.
  const openEventRef = useCallback(
    (ref: OccurrenceRef) => {
      const sameRef = (occurrence: Occurrence) =>
        occurrence.calendarId === ref.calendarId && occurrence.href === ref.href && occurrence.recurrenceId === ref.recurrenceId;
      const match = occurrences.find(sameRef);
      if (match !== undefined) {
        revealOccurrence(match);
        return;
      }
      api.getDraft(ref).then(
        (draft) => {
          const dayStart = startOfDay(draft.start, tz);
          api.getOccurrences({ start: dayStart, end: dayStart + 86_400_000 }).then(
            (list) => {
              const found = list.find(sameRef);
              if (found !== undefined) revealOccurrence(found);
              else onError(t('No se ha encontrado el evento.'));
            },
            (cause: unknown) => onError(errorMessage(cause)),
          );
        },
        (cause: unknown) => onError(errorMessage(cause)),
      );
    },
    [api, occurrences, onError, revealOccurrence, tz],
  );

  const openOccurrence = useCallback((occurrence: Occurrence, rect: DOMRect) => {
    setCard({ occurrence, rect, recurrence: null });
    setSelected(refOf(occurrence));
  }, []);

  // La ficha de un evento repetido obtiene la regla del evento completo.
  const cardOccurrence = card?.occurrence ?? null;
  useEffect(() => {
    if (cardOccurrence === null || !cardOccurrence.isRecurring) return;
    let alive = true;
    api.getDraft(refOf(cardOccurrence)).then(
      (draft) => {
        if (!alive) return;
        const text = draft.recurrence !== null ? recurrenceText(draft.recurrence, cardOccurrence.start, tz) : null;
        setCard((current) => (current === null ? current : { ...current, recurrence: text }));
      },
      (cause: unknown) => {
        if (alive) onError(errorMessage(cause));
      },
    );
    return () => {
      alive = false;
    };
  }, [api, cardOccurrence, tz, onError]);

  const openEditor = useCallback(
    (occurrence: Occurrence, rect: DOMRect) => {
      api.getDraft(refOf(occurrence)).then(
        (draft) =>
          setEditor({
            initial: draft,
            isNew: false,
            ref: refOf(occurrence),
            recurring: occurrence.isRecurring,
            originalCalendarId: draft.calendarId,
            rect,
          }),
        (cause: unknown) => onError(errorMessage(cause)),
      );
    },
    [api, onError],
  );

  const duplicate = useCallback(
    (occurrence: Occurrence, rect: DOMRect) => {
      api.getDraft(refOf(occurrence)).then(
        (draft) =>
          setEditor({
            initial: { ...draft },
            isNew: true,
            ref: null,
            recurring: false,
            originalCalendarId: draft.calendarId,
            rect,
          }),
        (cause: unknown) => onError(errorMessage(cause)),
      );
    },
    [api, onError],
  );

  const requestDelete = useCallback(
    (occurrence: Occurrence) => {
      const ref = refOf(occurrence);
      if (occurrence.isRecurring) {
        setScope({
          action: 'delete',
          run: (mode) => api.deleteEvent(ref, mode).then(notifyDone, (cause: unknown) => onError(errorMessage(cause))),
        });
      } else {
        setRemoveOccurrence(occurrence);
      }
    },
    [api, notifyDone, onError],
  );

  const confirmRemove = useCallback(() => {
    if (removeOccurrence === null) return;
    const ref = refOf(removeOccurrence);
    setRemoveOccurrence(null);
    api.deleteEvent(ref, 'single').then(notifyDone, (cause: unknown) => onError(errorMessage(cause)));
  }, [api, notifyDone, onError, removeOccurrence]);

  const handleMove = useCallback(
    (occurrence: Occurrence, start: number, end: number) => {
      const ref = refOf(occurrence);
      const run = (mode: EditMode) =>
        api.moveEvent(ref, start, end, mode).then(notifyDone, (cause: unknown) => onError(errorMessage(cause)));
      if (occurrence.isRecurring) setScope({ action: 'move', run });
      else run('single');
    },
    [api, notifyDone, onError],
  );

  const saveEditor = useCallback(
    (draft: EventDraft) => {
      if (editor === null) return;
      const finish = (info: UndoInfo) => {
        const moved = editor.ref !== null && draft.calendarId !== editor.originalCalendarId;
        if (moved && editor.ref !== null) {
          api.moveToCalendar(editor.ref, draft.calendarId).then(
            (movedInfo) => {
              setEditor(null);
              notifyDone(movedInfo);
            },
            (cause: unknown) => onError(errorMessage(cause)),
          );
          return;
        }
        setEditor(null);
        notifyDone(info);
      };
      if (editor.isNew) {
        api.createEvent(draft).then(finish, (cause: unknown) => onError(errorMessage(cause)));
        return;
      }
      const ref = editor.ref;
      if (ref === null) return;
      const update = (mode: EditMode) =>
        api.updateEvent(ref, draft, mode).then(finish, (cause: unknown) => onError(errorMessage(cause)));
      if (editor.recurring) setScope({ action: 'edit', run: update });
      else update('single');
    },
    [api, notifyDone, editor, onError],
  );

  const pickSearch = useCallback(
    (occurrence: Occurrence) => {
      setSearchOpen(false);
      revealOccurrence(occurrence);
    },
    [revealOccurrence],
  );

  // --- Columna -------------------------------------------------------------
  const patchCalendar = useCallback(
    (id: string, patch: Parameters<typeof api.updateCalendar>[1]) => {
      setSnapshot((current) =>
        current === null
          ? current
          : { ...current, calendars: current.calendars.map((calendar) => (calendar.id === id ? { ...calendar, ...patch } : calendar)) },
      );
      api.updateCalendar(id, patch).catch((cause: unknown) => onError(errorMessage(cause)));
    },
    [api, onError, setSnapshot],
  );

  const toggleCalendar = useCallback(
    (id: string) => {
      const calendar = calendars.find((item) => item.id === id);
      if (calendar !== undefined) patchCalendar(id, { hidden: !calendar.hidden });
    },
    [calendars, patchCalendar],
  );

  const showAll = useCallback(() => {
    for (const calendar of calendars) if (calendar.hidden) patchCalendar(calendar.id, { hidden: false });
  }, [calendars, patchCalendar]);

  const showOnly = useCallback(
    (id: string) => {
      api.showOnly(id).catch((cause: unknown) => onError(errorMessage(cause)));
    },
    [api, onError],
  );

  const importIcs = useCallback(
    (id: string, filePath: string | null = null) => {
      api.importIcs(id, filePath).then(
        (count) => notify({
          kind: 'success',
          message: count === 1
            ? t('1 evento importado.')
            : t('{count} eventos importados.', { count }),
        }),
        (cause: unknown) => onError(errorMessage(cause)),
      );
    },
    [api, notify, onError],
  );

  const exportIcs = useCallback(
    (id: string) => {
      api.exportIcs(id).then(
        (path) => {
          if (path !== null) notify({ kind: 'success', message: t('Exportado en {path}.', { path }) });
        },
        (cause: unknown) => onError(errorMessage(cause)),
      );
    },
    [api, notify, onError],
  );

  const removeCalendar = useCallback(() => {
    if (removeCalendarId === null) return;
    const id = removeCalendarId;
    setRemoveCalendarId(null);
    api.removeCalendar(id).then(
      () => refreshSnapshot(),
      (cause: unknown) => onError(errorMessage(cause)),
    );
  }, [api, onError, refreshSnapshot, removeCalendarId]);

  const requestReauth = useCallback(() => {
    setReauthId(snapshot?.needsPassword[0] ?? snapshot?.accounts[0]?.id ?? null);
  }, [snapshot]);

  // Comandos de la bandeja.
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  useEffect(() => {
    return api.onCommand((command) => {
      if (command === 'new-event') openNew();
      else if (command === 'today') goToday();
      else if (command === 'sync') syncNow();
      else if (command === 'add-calendar') {
        const current = snapshotRef.current;
        if (current === null) setPendingAddCalendar(true);
        else if (!(current.calendars.length === 0 && current.needsPassword.length === 0)) setAddCalendarOpen(true);
      } else if (command.type === 'open-event') openEventRef(command.ref);
      else if (command.type === 'open-target') {
        openTargetPending.current = true;
        setOpenTarget(command.preview);
      }
    });
  }, [api, goToday, openNew, openEventRef, syncNow]);

  useEffect(() => {
    api.rendererReady().catch((cause: unknown) => onError(errorMessage(cause)));
  }, [api, onError]);

  // `add-calendar` recibido antes de cargar los datos: se atiende cuando llega el snapshot.
  useEffect(() => {
    if (!pendingAddCalendar || snapshot === null) return;
    setPendingAddCalendar(false);
    if (!(snapshot.calendars.length === 0 && snapshot.needsPassword.length === 0)) setAddCalendarOpen(true);
  }, [pendingAddCalendar, snapshot]);

  // Arrastrar .ics sobre la ventana: sobre una fila de calendario, a ese calendario;
  // en otro sitio, al predeterminado. Se captura para no duplicar la gestión de la fila.
  useEffect(() => {
    const onDrop = (event: DragEvent) => {
      const file = event.dataTransfer?.files[0];
      if (file === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      const path = api.pathForFile(file);
      const row = event.target instanceof Element ? event.target.closest('.cal-row') : null;
      if (row !== null) {
        const target = calendars.find((calendar) => !calendar.readOnly && row.classList.contains(calendarClass(calendar.id)));
        if (target !== undefined) importIcs(target.id, path);
        return;
      }
      const writable = calendars.find((calendar) => !calendar.readOnly);
      const id = snapshot?.settings.defaultCalendarId ?? writable?.id;
      if (id === null || id === undefined) return;
      importIcs(id, path);
    };
    const onDragOver = (event: DragEvent) => event.preventDefault();
    window.addEventListener('dragover', onDragOver, true);
    window.addEventListener('drop', onDrop, true);
    return () => {
      window.removeEventListener('dragover', onDragOver, true);
      window.removeEventListener('drop', onDrop, true);
    };
  }, [api, calendars, importIcs, snapshot]);

  const finishOpenTarget = useCallback(() => {
    if (!openTargetPending.current) return;
    openTargetPending.current = false;
    setOpenTarget(null);
    api.openTargetDone().catch((cause: unknown) => onError(errorMessage(cause)));
  }, [api, onError]);

  const onImportingTarget = useCallback((importing: boolean) => {
    openTargetImporting.current = importing;
  }, []);

  const importedOpenTarget = useCallback(
    (count: number) => {
      notify({
        kind: count === 0 ? 'info' : 'success',
        message: count === 0
          ? t('No se importó ningún evento.')
          : count === 1
            ? t('1 evento importado.')
            : t('{count} eventos importados.', { count }),
      });
      finishOpenTarget();
    },
    [finishOpenTarget, notify],
  );

  const closeTop = useCallback(() => {
    if (searchOpen) setSearchOpen(false);
    else if (openTarget !== null) {
      if (!openTargetImporting.current) finishOpenTarget();
    }
    else if (scope !== null) setScope(null);
    else if (editor !== null) setEditor(null);
    else if (removeOccurrence !== null) setRemoveOccurrence(null);
    else if (removeCalendarId !== null) setRemoveCalendarId(null);
    else if (card !== null) setCard(null);
    else if (addCalendarOpen) setAddCalendarOpen(false);
    else if (conflictsOpen) setConflictsOpen(false);
    else if (settingsOpen) setSettingsOpen(false);
    else if (drawerOpen) setDrawerOpen(false);
    else setSelected(null);
  }, [searchOpen, openTarget, finishOpenTarget, scope, editor, removeOccurrence, removeCalendarId, card, addCalendarOpen, conflictsOpen, settingsOpen, drawerOpen]);

  useShortcuts({
    onView: setView,
    onStep: step,
    onToday: goToday,
    onNew: openNew,
    onSearch: () => setSearchOpen(true),
    onUndo: () => {
      api.undo().then(
        (info) => {
          if (info !== null) notify({ kind: 'info', message: info.label });
          refresh();
        },
        (cause: unknown) => onError(errorMessage(cause)),
      );
    },
    onSettings: () => setSettingsOpen(true),
    onSync: syncNow,
    onToggleSidebar: toggleSidebar,
    onEscape: closeTop,
  });

  if (snapshot === null) {
    return <div className="app" />;
  }

  const settings = snapshot.settings;
  const cardCalendar = card === null ? undefined : calendars.find((calendar) => calendar.id === card.occurrence.calendarId);
  const removeCalendarTarget = removeCalendarId === null ? undefined : calendars.find((calendar) => calendar.id === removeCalendarId);
  const reauthAccount: Account | undefined =
    reauthId === null ? undefined : snapshot.accounts.find((account) => account.id === reauthId);
  const pendingPasswordId = snapshot.needsPassword.find((id) => !dismissedPassword.includes(id));
  const needsPasswordAccount = pendingPasswordId === undefined ? undefined : snapshot.accounts.find((a) => a.id === pendingPasswordId);
  const promptAccount = reauthAccount ?? needsPasswordAccount;
  const sidebarVisible = !sidebarHidden && (!narrow || drawerOpen);

  const headerProps: Parameters<typeof Header>[0] = {
    view,
    anchor,
    now,
    tz,
    sync: snapshot.sync,
    pendingCount: snapshot.sync.pending,
    onView: setView,
    onStep: step,
    onToday: goToday,
    onJump: setAnchor,
    onSearch: () => setSearchOpen(true),
    onSync: syncNow,
    onNew: openNew,
    onToggleSidebar: toggleSidebar,
    onWindow: (action) => api.windowControl(action),
    sidebarHidden: !sidebarVisible,
    maximized,
  };

  const viewProps: Parameters<typeof CalendarView>[0] = {
    view,
    anchor,
    now,
    tz,
    occurrences: visibleOccurrences,
    calendars: calendarMap,
    weekNumbers: settings.weekNumbers,
    selected,
    onOpen: openOccurrence,
    onCreate: openCreate,
    onMove: handleMove,
    onPickDay: (day) => {
      setAnchor(day);
      setView('day');
    },
    onPickWeek: (day) => {
      setAnchor(day);
      setView('week');
    },
  };

  const cardProps: Parameters<typeof EventCard>[0] | null =
    card === null || cardCalendar === undefined
      ? null
      : {
          occurrence: card.occurrence,
          calendar: cardCalendar,
          tz,
          anchorRect: card.rect,
          onEdit: () => {
            setCard(null);
            openEditor(card.occurrence, card.rect);
          },
          onDuplicate: () => {
            setCard(null);
            duplicate(card.occurrence, card.rect);
          },
          onDelete: () => {
            setCard(null);
            requestDelete(card.occurrence);
          },
          onClose: () => setCard(null),
          recurrenceText: card.recurrence ?? undefined,
        };

  const firstRun = snapshot.calendars.length === 0 && snapshot.needsPassword.length === 0;

  return (
    <div className="app">
      {!firstRun ? (
        <a className="skip-link" href="#calendar-nav">
          {t('Ir al calendario')}
        </a>
      ) : null}
      {firstRun ? (
        <FirstRun
          api={api}
          maximized={maximized}
          googleClientConfigured={settings.googleClientId !== null}
          onDone={refreshSnapshot}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <div className={`shell${!sidebarVisible ? ' is-sidebar-hidden' : ''}${narrow && drawerOpen ? ' is-drawer-open' : ''}`}>
          {sidebarVisible ? (
            <div className="sidebar-slot" id="calendar-nav" tabIndex={-1}>
              <Sidebar
                calendars={calendars}
                sync={snapshot.sync}
                anchor={anchor}
                now={now}
                tz={tz}
                density={density}
                weekNumbers={settings.weekNumbers}
                onToggle={toggleCalendar}
                onShowOnly={showOnly}
                onPatch={patchCalendar}
                onRemove={(id) => setRemoveCalendarId(id)}
                onImport={importIcs}
                onExport={exportIcs}
                onAddCalendar={() => setAddCalendarOpen(true)}
                onPickDay={(day) => {
                  setAnchor(day);
                  if (narrow) setDrawerOpen(false);
                }}
                onMiniMonthStep={(delta) => setMiniAnchor((current) => addMonths(current, delta, tz))}
                onReauth={requestReauth}
                onResolveConflicts={() => setConflictsOpen(true)}
                onRetrySync={() => syncNow()}
                onShowAll={showAll}
                onHideSidebar={toggleSidebar}
                onOpenSettings={() => setSettingsOpen(true)}
                miniAnchor={miniAnchor}
              />
            </div>
          ) : null}
          <main className="main">
            <Header {...headerProps} />
            <CalendarView {...viewProps} />
          </main>
        </div>
      )}

      {!firstRun && narrow && drawerOpen ? <div className="shell-veil" onClick={() => setDrawerOpen(false)} /> : null}

      {cardProps !== null ? <EventCard {...cardProps} /> : null}

      {editor !== null ? (
        <EventEditor
          initial={editor.initial}
          isNew={editor.isNew}
          anchorRect={editor.rect}
          calendars={writableCalendars}
          tz={tz}
          now={now}
          onSave={saveEditor}
          onClose={() => setEditor(null)}
        />
      ) : null}

      {removeOccurrence !== null ? (
        <DeleteDialog title={removeOccurrence.title} onConfirm={confirmRemove} onCancel={() => setRemoveOccurrence(null)} />
      ) : null}

      {scope !== null ? (
        <ScopeDialog
          action={scope.action}
          onPick={(mode) => {
            const run = scope.run;
            setScope(null);
            run(mode);
          }}
          onCancel={() => setScope(null)}
        />
      ) : null}

      {searchOpen ? (
        <SearchPalette
          search={(query) => api.search(query)}
          calendars={calendarMap}
          tz={tz}
          now={now}
          onPick={pickSearch}
          onClose={() => setSearchOpen(false)}
        />
      ) : null}

      {openTarget !== null ? (
        <OpenTargetDialog
          api={api}
          preview={openTarget}
          calendars={calendars}
          defaultCalendarId={settings.defaultCalendarId}
          tz={tz}
          onError={onError}
          onImported={importedOpenTarget}
          onImporting={onImportingTarget}
          onClose={finishOpenTarget}
        />
      ) : null}

      {settingsOpen ? (
        <Settings
          api={api}
          settings={settings}
          accounts={snapshot.accounts}
          sync={snapshot.sync}
          onChange={changeSettings}
          onSync={syncNow}
          onError={onError}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}

      {addCalendarOpen ? (
        <AddCalendar
          api={api}
          calendars={calendars}
          googleClientConfigured={settings.googleClientId !== null}
          onOpenSettings={() => {
            setAddCalendarOpen(false);
            setSettingsOpen(true);
          }}
          onClose={() => setAddCalendarOpen(false)}
          onDone={refreshSnapshot}
        />
      ) : null}

      {conflictsOpen && snapshot.sync.conflicts.length > 0 ? (
        <ConflictNotice
          conflicts={snapshot.sync.conflicts}
          onReapply={(id) => api.reapplyConflict(id).then(refresh, (cause: unknown) => onError(errorMessage(cause)))}
          onDismiss={(id) => api.dismissConflict(id).then(refresh, (cause: unknown) => onError(errorMessage(cause)))}
          onClose={() => setConflictsOpen(false)}
        />
      ) : null}

      {removeCalendarTarget !== undefined ? (
        <Modal
          title={t('¿Quitar «{name}» de Memento?', { name: removeCalendarTarget.name })}
          width={440}
          onClose={() => setRemoveCalendarId(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setRemoveCalendarId(null)}>
                {t('Cancelar')}
              </Button>
              <Button variant="danger" onClick={removeCalendar}>
                {t('Quitar')}
              </Button>
            </>
          }
        >
          <p className="shell-hint">{t('Se borran de este equipo sus eventos. En el servidor no se borra nada y puedes volver a añadirlo.')}</p>
        </Modal>
      ) : null}

      {promptAccount !== undefined ? (
        <PasswordPrompt
          account={promptAccount}
          missing={snapshot.needsPassword.includes(promptAccount.id)}
          onCancel={() => {
            if (snapshot.needsPassword.includes(promptAccount.id)) {
              setDismissedPassword((current) => (current.includes(promptAccount.id) ? current : [...current, promptAccount.id]));
            }
            setReauthId(null);
          }}
          onSubmit={(password) => {
            const id = promptAccount.id;
            api.setAccountPassword(id, password).then(
              () => setReauthId(null),
              (cause: unknown) => onError(errorMessage(cause)),
            );
          }}
        />
      ) : null}

      <NoticeHost />
    </div>
  );
}
