// Columna izquierda: lista de calendarios, aviso de la columna y mini-mes
//.
import type { CalendarConfig, CalendarPatch, SyncStatus } from '@memento/core';
import { Icon, IconButton, type IconName } from '../components/index.ts';
import { CalendarList } from './CalendarList.tsx';
import { MiniMonth } from './MiniMonth.tsx';
import { t } from '../i18n/index.ts';

export interface SidebarProps {
  calendars: CalendarConfig[]; // ya ordenados por `order`
  sync: SyncStatus; // para el aviso (§7.2) y el icono de error por calendario (§7.5)
  anchor: number;
  now: number;
  tz: string;
  density: Record<string, string[]>; // dayKey → hasta 3 colores (puntos bajo el día)
  weekNumbers: boolean;
  onToggle(id: string): void; // mostrar/ocultar
  onShowOnly(id: string): void;
  onPatch(id: string, patch: CalendarPatch): void; // renombrar, color
  onRemove(id: string): void; // pide confirmación antes
  onImport(id: string): void;
  onExport(id: string): void;
  onAddCalendar(): void;
  onPickDay(day: number): void; // salta la vista a ese día
  onMiniMonthStep(delta: number): void; // flechas del mini-mes
  onReauth(): void; // acción «Volver a entrar» del aviso
  onResolveConflicts(): void; // acción «Resolver» del aviso
  onRetrySync(calendarId: string | null): void; // acción «Reintentar» del aviso
  onShowAll(): void; // acción «Mostrar todos» del aviso
  onHideSidebar(): void; // cabecera: ocultar la columna
  onOpenSettings(): void; // cabecera: abrir ajustes
  miniAnchor: number; // mes que muestra el mini-mes
}

type NoticeActionId = 'reauth' | 'resolve' | 'retry' | 'show-all';

interface SidebarNoticeData {
  kind: 'auth' | 'error' | 'warning' | 'info';
  icon: IconName;
  message: string;
  action: { id: NoticeActionId; label: string } | null;
  calendarId: string | null; // calendario al que se reintenta la sincronización
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Aviso único de la columna, por orden de prioridad (§7.2). */
function columnNotice(sync: SyncStatus, calendars: CalendarConfig[]): SidebarNoticeData | null {
  if (sync.errors.some((error) => error.kind === 'auth')) {
    return {
      kind: 'auth',
      icon: 'octagon-alert',
      message: t('El servidor necesita la contraseña.'),
      action: { id: 'reauth', label: t('Entrar') },
      calendarId: null,
    };
  }
  if (sync.conflicts.length > 0) {
    const count = sync.conflicts.length;
    return {
      kind: 'warning',
      icon: 'triangle-alert',
      message: count === 1
        ? t('1 evento cambió aquí y en el servidor a la vez.')
        : t('{count} eventos cambiaron aquí y en el servidor a la vez.', { count }),
      action: { id: 'resolve', label: t('Resolver') },
      calendarId: null,
    };
  }
  const error = sync.errors[0];
  if (error !== undefined) {
    const calendar = calendars.find((c) => c.id === error.calendarId);
    return {
      kind: 'error',
      icon: 'octagon-alert',
      message:
        calendar === undefined
          ? t('No se pudo sincronizar: {detail}', { detail: lowerFirst(error.message) })
          : t('No se pudo sincronizar «{name}»: {detail}', {
              name: calendar.name,
              detail: lowerFirst(error.message),
            }),
      action: { id: 'retry', label: t('Reintentar') },
      calendarId: error.calendarId,
    };
  }
  if (sync.state === 'offline') {
    return {
      kind: 'info',
      icon: 'cloud-off',
      message: sync.pending > 0
        ? (sync.pending === 1
            ? t('Sin conexión · 1 cambio pendiente')
            : t('Sin conexión · {count} cambios pendientes', { count: sync.pending }))
        : t('Sin conexión'),
      action: null,
      calendarId: null,
    };
  }
  if (calendars.length > 0 && calendars.every((c) => c.hidden)) {
    return {
      kind: 'info',
      icon: 'eye-off',
      message: t('Todos los calendarios están ocultos.'),
      action: { id: 'show-all', label: t('Mostrar todos') },
      calendarId: null,
    };
  }
  return null;
}

export function Sidebar(props: SidebarProps) {
  const notice = columnNotice(props.sync, props.calendars);

  const onNoticeAction = (data: SidebarNoticeData): (() => void) | null => {
    if (data.action === null) return null;
    switch (data.action.id) {
      case 'reauth':
        return () => props.onReauth();
      case 'resolve':
        return () => props.onResolveConflicts();
      case 'retry':
        return () => props.onRetrySync(data.calendarId);
      case 'show-all':
        return () => props.onShowAll();
    }
  };

  const noticeAction = notice === null ? null : onNoticeAction(notice);

  return (
    <nav className="sidebar" aria-label={t('Calendarios')}>
      <div className="sidebar-header">
        <IconButton icon="panel-left" label={t('Ocultar calendarios')} shortcut={t('Ctrl+Mayús+L')} onClick={() => props.onHideSidebar()} />
        <IconButton icon="settings" label={t('Ajustes')} shortcut="Ctrl+," onClick={() => props.onOpenSettings()} />
      </div>
      <div className="sidebar-main">
        <CalendarList
          calendars={props.calendars}
          sync={props.sync}
          onToggle={props.onToggle}
          onShowOnly={props.onShowOnly}
          onPatch={props.onPatch}
          onRemove={props.onRemove}
          onImport={props.onImport}
          onExport={props.onExport}
          onAddCalendar={props.onAddCalendar}
        />
        {notice !== null ? (
          <div className={`sidebar-notice sidebar-notice-${notice.kind}`} role={notice.kind === 'auth' ? 'alert' : 'status'}>
            <Icon name={notice.icon} size={14} className="sidebar-notice-icon" />
            <span className="sidebar-notice-message">{notice.message}</span>
            {notice.action !== null && noticeAction !== null ? (
              <button type="button" className="sidebar-notice-action" onClick={noticeAction}>
                {notice.action.label}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <MiniMonth
        anchor={props.anchor}
        miniAnchor={props.miniAnchor}
        now={props.now}
        tz={props.tz}
        density={props.density}
        weekNumbers={props.weekNumbers}
        onPickDay={props.onPickDay}
        onMiniMonthStep={props.onMiniMonthStep}
      />
    </nav>
  );
}
