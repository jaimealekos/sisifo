// Ficha única de evento: crear, editar y duplicar
//.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { CalendarConfig, EventDraft } from '@memento/core';
import { Button, Icon, useFitInViewport } from '../components/index.ts';
import { trapTab } from '@suite/ui';
import { calendarClass } from '../theme/index.ts';
import { DateTimeField } from '../datepicker/index.ts';
import { popoverPosition } from './EventCard.tsx';
import { RepeatSection } from './RepeatSection.tsx';
import { AlarmRows } from './AlarmRows.tsx';
import { OptionalRow } from './OptionalRow.tsx';
import { CalendarRow } from './CalendarRow.tsx';
import { useEditorDraft } from './useEditorDraft.ts';
import { useSheetDismiss } from './useSheetDismiss.ts';
import { t } from '../i18n/index.ts';

const SHEET_W = 360;

export function EventEditor(p: {
  initial: EventDraft;
  isNew: boolean;
  anchorRect: DOMRect;
  calendars: CalendarConfig[];
  tz: string;
  now: number;
  onSave(draft: EventDraft): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const [blocked, setBlocked] = useState(false);

  const state = useEditorDraft({
    initial: p.initial,
    isNew: p.isNew,
    calendars: p.calendars,
    tz: p.tz,
    now: p.now,
  });
  const { title, setTitle, effectiveTitle, natural, range, chooseRange, calendarId, setCalendarId } = state;
  const { location, setLocation, description, setDescription, alarms, setAlarms, recurrence, setRecurrence } = state;
  const { draft, dirty, titleError, rangeError, repeatError, error } = state;

  // Bloqueada solo mientras siga habiendo un error; al corregirlo se rearma y Esc vuelve a guardar (§4.3).
  useEffect(() => {
    if (error === null) setBlocked(false);
  }, [error]);
  const isBlocked = blocked && error !== null;

  const focusFirstError = () => {
    if (titleError !== null) {
      titleRef.current?.focus();
      return;
    }
    const node = ref.current;
    if (node === null) return;
    if (rangeError !== null) {
      node.querySelector<HTMLElement>('.dp-trigger')?.focus();
      return;
    }
    if (repeatError !== null) {
      node.querySelector<HTMLElement>(`select[aria-label="${t('Repetición')}"]`)?.focus();
    }
  };

  const requestClose = () => {
    if (p.isNew && effectiveTitle.trim() === '') {
      p.onClose();
      return;
    }
    if (!dirty) {
      p.onClose();
      return;
    }
    if (error !== null) {
      setBlocked(true);
      focusFirstError();
      return;
    }
    p.onSave(draft);
  };

  const onEscape = () => {
    if (isBlocked) {
      p.onClose();
      return;
    }
    requestClose();
  };
  const onOutside = () => {
    // Con errores, el clic fuera no hace nada más (§4.3): el segundo Esc o «Descartar cambios» cierran.
    if (isBlocked) return;
    requestClose();
  };
  const save = () => {
    if (error !== null) {
      setBlocked(true);
      focusFirstError();
      return;
    }
    p.onSave(draft);
  };

  const position = popoverPosition(p.anchorRect, SHEET_W);
  useFitInViewport(ref);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const input = titleRef.current;
    if (input !== null) {
      input.focus();
      const end = input.value.length;
      input.setSelectionRange(end, end);
    }
    return () => {
      previous?.focus();
    };
  }, []);

  useSheetDismiss(ref, onEscape, onOutside);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      trapTab(event, ref.current);
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      save();
    }
  };

  const hint =
    natural && effectiveTitle !== title.trim()
      ? <p className="event-sheet-hint">{t('Se guardará como «{title}»', { title: effectiveTitle })}</p>
      : null;
  const label = p.isNew
    ? (p.initial.title === '' ? t('Nuevo evento') : t('Duplicar evento'))
    : t('Editar evento');

  return createPortal(
    <div
      ref={ref}
      className={`event-sheet ${calendarClass(calendarId)}`}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      style={{ left: position.left, top: position.top }}
      onKeyDown={onKeyDown}
    >
      <input
        ref={titleRef}
        className="event-sheet-title"
        type="text"
        aria-label={t('Título')}
        placeholder={t('Título')}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            save();
          }
        }}
      />
      {titleError !== null ? (
        <span className="event-sheet-error" role="alert">
          <Icon name="circle-alert" size={14} />
          {titleError}
        </span>
      ) : null}
      {hint}

      <div className="event-sheet-body">
        <DateTimeField
          variant="row"
          value={range}
          tz={p.tz}
          eventZone={p.initial.timezone}
          now={p.now}
          weekNumbers={false}
          error={rangeError}
          onChange={chooseRange}
        />

        <div className="event-sheet-row">
          <Icon name="repeat" size={16} className="event-sheet-row-icon" aria-hidden="true" />
          <RepeatSection rule={recurrence} start={range.start} tz={p.tz} onChange={setRecurrence} error={repeatError} />
        </div>

        <CalendarRow calendars={p.calendars} value={calendarId} onChange={setCalendarId} />

        <AlarmRows alarms={alarms} onChange={setAlarms} />

        <OptionalRow
          icon="map-pin"
          label={t('Lugar')}
          placeholder={t('Lugar')}
          value={location}
          onChange={setLocation}
          onEnter={save}
        />
        <OptionalRow
          icon="align-left"
          label={t('Descripción')}
          placeholder={t('Descripción')}
          value={description}
          multiline
          onChange={setDescription}
        />
      </div>

      <div className="event-sheet-footer">
        {isBlocked ? (
          <Button variant="ghost" onClick={() => p.onClose()}>
            {t('Descartar cambios')}
          </Button>
        ) : null}
        <span className="event-sheet-spacer" />
        <Button variant="primary" onClick={save}>
          {t('Guardar')}
        </Button>
      </div>
    </div>,
    document.body,
  );
}
