// Lista de calendarios agrupada, con casilla, candado/aviso, menú y renombrar
//.
import { useId, useState } from 'react';
import type { CalendarConfig, CalendarPatch, SyncError, SyncStatus } from '@memento/core';
import { Icon } from '../components/index.ts';
import { calendarClass } from '../theme/index.ts';
import { CalendarMenu, CalendarRename, type MenuAnchor } from './CalendarMenu.tsx';
import { t } from '../i18n/index.ts';

const COLLAPSED_KEY = 'memento.sidebar.collapsed';

interface CollapsedState {
  mine: boolean;
  shared: boolean;
}

function readCollapsed(): CollapsedState {
  try {
    const raw = localStorage.getItem(COLLAPSED_KEY);
    if (raw === null) return { mine: false, shared: false };
    const parsed = JSON.parse(raw) as Partial<CollapsedState>;
    return { mine: parsed.mine === true, shared: parsed.shared === true };
  } catch {
    return { mine: false, shared: false };
  }
}

function writeCollapsed(state: CollapsedState): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(state));
  } catch {
    // Almacenamiento no disponible (modo privado): se sigue con el estado en memoria.
  }
}

/** Solo se importan ficheros .ics; cualquier otra extensión se rechaza al soltar. */
function isIcsFile(file: File): boolean {
  return file.name.toLowerCase().endsWith('.ics');
}

function CalendarRow(p: {
  calendar: CalendarConfig;
  error: SyncError | undefined;
  renaming: boolean;
  menuOpen: boolean;
  onToggle(): void;
  onShowOnly(): void;
  onOpenMenu(anchor: MenuAnchor): void;
  onImportFile(): void;
  onSaveRename(name: string): void;
  onCancelRename(): void;
}) {
  const calendar = p.calendar;
  const descriptionId = useId();
  const describedBy = p.error !== undefined || calendar.readOnly ? descriptionId : undefined;
  return (
    <div
      className={`cal-row ${calendarClass(calendar.id)}${calendar.hidden ? ' is-hidden' : ''}${p.renaming ? ' is-renaming' : ''}${p.menuOpen ? ' is-menu-open' : ''}`}
      onContextMenu={(event) => {
        event.preventDefault();
        p.onOpenMenu({ x: event.clientX, y: event.clientY });
      }}
      onKeyDown={(event) => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault();
          p.onOpenMenu(event.currentTarget);
        }
      }}
      onDragOver={(event) => {
        if (!calendar.readOnly) event.preventDefault();
      }}
      onDrop={(event) => {
        if (calendar.readOnly) return;
        event.preventDefault();
        const file = event.dataTransfer?.files[0];
        if (file !== undefined && isIcsFile(file)) p.onImportFile();
      }}
    >
      {p.renaming ? (
        <CalendarRename calendar={calendar} onSave={p.onSaveRename} onCancel={p.onCancelRename} />
      ) : (
        <>
          <label
            className="cal-row-main"
            onClick={(event) => {
              if (event.altKey) {
                event.preventDefault();
                p.onShowOnly();
              }
            }}
          >
            <input
              type="checkbox"
              className="cal-check-input sr-only"
              checked={!calendar.hidden}
              aria-label={calendar.name}
              aria-describedby={describedBy}
              onChange={() => p.onToggle()}
            />
            <span className="cal-check" aria-hidden="true">
              {!calendar.hidden ? <Icon name="check" size={10} strokeWidth={3} /> : null}
            </span>
            <span className="cal-name">{calendar.name}</span>
          </label>
          <span className="cal-flags">
            {p.error !== undefined ? (
              <span className="cal-warning" title={p.error.message}>
                <Icon name="triangle-alert" size={14} />
              </span>
            ) : calendar.readOnly ? (
              <span className="cal-lock" role="img" aria-label={t('Solo lectura')} title={t('Solo lectura')}>
                <Icon name="lock" size={14} />
              </span>
            ) : null}
          </span>
          {p.error !== undefined || calendar.readOnly ? (
            <span className="sr-only" id={descriptionId}>
              {p.error !== undefined ? p.error.message : t('Solo lectura')}
            </span>
          ) : null}
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={t('Opciones de {name}', { name: calendar.name })}
            title={t('Opciones de {name}', { name: calendar.name })}
            aria-haspopup="menu"
            aria-expanded={p.menuOpen}
            onClick={(event) => p.onOpenMenu(event.currentTarget)}
          >
            <Icon name="ellipsis" size={16} />
          </button>
        </>
      )}
    </div>
  );
}

export function CalendarList(p: {
  calendars: CalendarConfig[];
  sync: SyncStatus;
  onToggle(id: string): void;
  onShowOnly(id: string): void;
  onPatch(id: string, patch: CalendarPatch): void;
  onRemove(id: string): void;
  onImport(id: string): void;
  onExport(id: string): void;
  onAddCalendar(): void;
}) {
  const baseId = useId();
  const [collapsed, setCollapsed] = useState<CollapsedState>(readCollapsed);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ calendar: CalendarConfig; anchor: MenuAnchor } | null>(null);

  const toggleGroup = (key: 'mine' | 'shared') => {
    setCollapsed((current) => {
      const next = { ...current, [key]: !current[key] };
      writeCollapsed(next);
      return next;
    });
  };

  const groups: Array<{ key: 'mine' | 'shared'; label: string }> = [
    { key: 'mine', label: t('Míos') },
    { key: 'shared', label: t('Compartidos') },
  ];

  const visible = p.calendars.filter((calendar) => !calendar.hidden);
  const soleVisibleId = visible.length === 1 ? visible[0]!.id : null;

  return (
    <div className="cal-list">
      {p.calendars.length === 0 ? <p className="cal-empty">{t('Aún no tienes calendarios.')}</p> : null}

      {groups.map((group) => {
        const items = p.calendars.filter((calendar) => calendar.group === group.key);
        if (items.length === 0) return null;
        const headerId = `${baseId}-${group.key}`;
        const isCollapsed = collapsed[group.key];
        return (
          <section className="cal-group" role="group" aria-labelledby={headerId} key={group.key}>
            <button
              id={headerId}
              type="button"
              className="cal-group-header"
              aria-expanded={!isCollapsed}
              onClick={() => toggleGroup(group.key)}
            >
              <span className="cal-group-label">{group.label}</span>
              <Icon name="chevron-down" size={14} className={isCollapsed ? 'is-collapsed' : undefined} />
            </button>
            {!isCollapsed
              ? items.map((calendar) => (
                  <CalendarRow
                    key={calendar.id}
                    calendar={calendar}
                    error={p.sync.errors.find((error) => error.calendarId === calendar.id)}
                    renaming={renamingId === calendar.id}
                    menuOpen={menu !== null && menu.calendar.id === calendar.id}
                    onToggle={() => p.onToggle(calendar.id)}
                    onShowOnly={() => p.onShowOnly(calendar.id)}
                    onOpenMenu={(anchor) => setMenu({ calendar, anchor })}
                    onImportFile={() => p.onImport(calendar.id)}
                    onSaveRename={(name) => {
                      p.onPatch(calendar.id, { name });
                      setRenamingId(null);
                    }}
                    onCancelRename={() => setRenamingId(null)}
                  />
                ))
              : null}
          </section>
        );
      })}

      <button type="button" className="cal-add" onClick={() => p.onAddCalendar()}>
        <Icon name="plus" size={14} />
        <span>{t('Añadir calendario')}</span>
      </button>

      {menu !== null ? (
        <CalendarMenu
          calendar={menu.calendar}
          anchor={menu.anchor}
          soleVisible={soleVisibleId === menu.calendar.id}
          onShowOnly={p.onShowOnly}
          onPatch={p.onPatch}
          onImport={p.onImport}
          onExport={p.onExport}
          onRemove={p.onRemove}
          onRename={() => setRenamingId(menu.calendar.id)}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}
