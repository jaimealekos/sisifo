// Diálogo de importación de un .ics abierto desde Windows:
// enseña los eventos, marca los que ya existen y pregunta en qué calendario editable guardarlos.
import { useMemo, useState } from 'react';
import type { CalendarConfig } from '@memento/core';
import { Button, Modal, Select } from '../components/index.ts';
import type { MementoApi, OpenTargetEvent, OpenTargetPreview } from '../platform.ts';
import { locale, t } from '../i18n/index.ts';
import { errorMessage } from './messages.ts';

function whenText(event: OpenTargetEvent, tz: string): string {
  const date = new Intl.DateTimeFormat(locale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: tz,
  }).format(new Date(event.start));
  const parts = [date];
  if (event.allDay) {
    parts.push(t('Todo el día'));
  } else {
    parts.push(new Intl.DateTimeFormat(locale(), {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: tz,
    }).format(new Date(event.start)));
  }
  if (event.recurring) parts.push(t('Se repite'));
  return parts.join(' · ');
}

export function OpenTargetDialog(p: {
  api: MementoApi;
  preview: OpenTargetPreview;
  calendars: CalendarConfig[];
  defaultCalendarId: string | null;
  tz: string;
  onError(message: string): void;
  onImported(count: number): void;
  /** Con una importación en curso el diálogo no se puede cerrar. */
  onImporting(importing: boolean): void;
  onClose(): void;
}) {
  const writable = useMemo(
    () => p.calendars.filter((calendar) => !calendar.readOnly && calendar.kind !== 'ics'),
    [p.calendars],
  );
  const [calendarId, setCalendarId] = useState(() => {
    const preferred = writable.find((calendar) => calendar.id === p.defaultCalendarId) ?? writable[0];
    return preferred?.id ?? '';
  });
  const [importing, setImportingState] = useState(false);
  const setImporting = (value: boolean) => {
    setImportingState(value);
    p.onImporting(value);
  };
  const close = () => {
    if (!importing) p.onClose();
  };

  const duplicateUids = useMemo(
    () => p.preview.events.filter((event) => event.duplicate).map((event) => event.uid),
    [p.preview.events],
  );
  const allDuplicate = p.preview.events.length > 0 && duplicateUids.length === p.preview.events.length;
  const canImport = writable.length > 0 && calendarId !== '' && !allDuplicate && !importing;

  const confirm = () => {
    if (!canImport) return;
    setImporting(true);
    p.api.importTarget(calendarId, p.preview.path, duplicateUids).then(
      (count) => {
        setImporting(false);
        p.onImported(count);
      },
      (cause: unknown) => {
        setImporting(false);
        p.onError(errorMessage(cause));
      },
    );
  };

  return (
    <Modal
      title={t('Importar eventos')}
      width={520}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" disabled={importing} onClick={close}>
            {t('Cancelar')}
          </Button>
          <Button
            variant="primary"
            disabled={!canImport}
            loading={importing}
            loadingText={t('Importando…')}
            onClick={confirm}
          >
            {t('Importar')}
          </Button>
        </>
      }
    >
      <div className="open-target">
        <p className="shell-hint">{t('Eventos de {file}', { file: p.preview.filename })}</p>
        <ul className="open-target-events" aria-label={t('Eventos del fichero')}>
          {p.preview.events.map((event, index) => (
            <li key={`${event.uid}-${index}`} className="open-target-event">
              <span className="open-target-event-title">{event.title === '' ? t('(Sin título)') : event.title}</span>
              <span className="open-target-event-when">{whenText(event, p.tz)}</span>
              {event.duplicate ? <span className="open-target-duplicate">{t('Ya está en Memento')}</span> : null}
            </li>
          ))}
        </ul>
        {duplicateUids.length > 0 ? (
          <p className="shell-hint">{t('Los eventos que ya están en Memento no se importarán.')}</p>
        ) : null}
        {writable.length === 0 ? (
          <p className="shell-error">{t('No hay ningún calendario donde importar.')}</p>
        ) : (
          <Select
            label={t('Calendario')}
            value={calendarId}
            options={writable.map((calendar) => ({ value: calendar.id, label: calendar.name }))}
            onChange={setCalendarId}
          />
        )}
        {allDuplicate ? (
          <p className="shell-error" role="status">{t('Todos los eventos ya están en Memento.')}</p>
        ) : null}
      </div>
    </Modal>
  );
}
