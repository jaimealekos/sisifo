import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EventDraft, RecurrenceRule } from '@memento/core';
import { EventEditor } from '../../src/event/index.ts';
import { MADRID, at, calendar, draft, rect } from './support.ts';

afterEach(cleanup);

function rule(partial: Partial<RecurrenceRule>): RecurrenceRule {
  return {
    freq: 'WEEKLY',
    interval: 1,
    byDay: ['TU'],
    byMonthDay: null,
    bySetPos: null,
    until: null,
    count: null,
    raw: null,
    ...partial,
  };
}

/** Ficha de crear desde el vacío: título vacío y fecha en `now`. */
function newDraft(now: number, partial: Partial<EventDraft> = {}): EventDraft {
  return draft({ title: '', start: now, end: now + 3_600_000, ...partial });
}

test('EventEditor nuevo interpreta «cena con Ana viernes 21h»', () => {
  const now = at(2026, 10, 8, 12, 0);
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={newDraft(now)}
      isNew
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={now}
      onSave={(value) => {
        saved.push(value);
      }}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'cena con Ana viernes 21h' } });
  assert.ok(screen.getByText('vie 9 oct · 21:00–22:00'));

  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.title, 'Cena con Ana');
  assert.equal(saved[0]!.start, at(2026, 10, 9, 21, 0));
  assert.equal(saved[0]!.end, at(2026, 10, 9, 22, 0));
});

test('EventEditor: la elección manual de fecha manda si el título no cambia de fecha', () => {
  const now = at(2026, 10, 8, 12, 0);
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={newDraft(now)}
      isNew
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={now}
      onSave={(value) => saved.push(value)}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Cena' } });
  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  fireEvent.click(screen.getByRole('gridcell', { name: /viernes, 9 de octubre de 2026/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }));

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Cena con Ana' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.start, at(2026, 10, 9, 12, 0));
});

test('EventEditor: escribir «mañana» recupera el mando del título', () => {
  const now = at(2026, 10, 8, 12, 0);
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={newDraft(now)}
      isNew
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={now}
      onSave={(value) => saved.push(value)}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Cena' } });
  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  fireEvent.click(screen.getByRole('gridcell', { name: /lunes, 12 de octubre de 2026/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }));

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Cena mañana' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.start, at(2026, 10, 9, 0, 0));
  assert.equal(saved[0]!.allDay, true);
});

test('EventEditor conserva la duración al mover el inicio', () => {
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => {
        saved.push(value);
      }}
      onClose={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  const start = screen.getByRole('textbox', { name: 'Hora de inicio' }) as HTMLInputElement;
  fireEvent.change(start, { target: { value: '11:00' } });
  fireEvent.keyDown(start, { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.start, at(2026, 10, 9, 11, 0));
  assert.equal(saved[0]!.end, at(2026, 10, 9, 12, 0));
});

test('EventEditor con fin anterior al inicio muestra error y no guarda', () => {
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={draft({ start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 9, 0) })}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => {
        saved.push(value);
      }}
      onClose={() => {}}
    />,
  );

  assert.equal(screen.getAllByText('La hora de fin es anterior a la de inicio. Cambia una de las dos.').length, 1);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(saved.length, 0);
});

test('EventEditor no usa Modal, ni velo, ni «Más opciones»', () => {
  render(
    <EventEditor
      initial={newDraft(at(2026, 10, 8, 12, 0))}
      isNew
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={() => {}}
      onClose={() => {}}
    />,
  );

  const sheet = screen.getByRole('dialog', { name: 'Nuevo evento' });
  assert.equal(sheet, document.querySelector('.event-sheet'));
  assert.equal(screen.queryByText('Más opciones'), null);
  assert.equal(document.querySelector('.modal'), null);
  assert.equal(document.querySelector('.modal-overlay'), null);
});

test('EventEditor al editar usa «Editar evento» y tampoco abre Modal', () => {
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={() => {}}
      onClose={() => {}}
    />,
  );

  assert.ok(screen.getByRole('dialog', { name: 'Editar evento' }));
  assert.equal(document.querySelector('.modal'), null);
});

test('EventEditor: Esc con el título vacío al crear descarta', () => {
  let saved = 0;
  let closed = 0;
  render(
    <EventEditor
      initial={newDraft(at(2026, 10, 8, 12, 0))}
      isNew
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={() => {
        saved += 1;
      }}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  assert.equal(saved, 0);
  assert.equal(closed, 1);
});

test('EventEditor: Esc con cambios válidos guarda', () => {
  const saved: EventDraft[] = [];
  let closed = 0;
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => {
        saved.push(value);
      }}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Otro título' } });
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

  assert.equal(closed, 0);
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.title, 'Otro título');
});

test('EventEditor: Esc con cambios no válidos se queda abierta y el segundo descarta', () => {
  const saved: EventDraft[] = [];
  let closed = 0;
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => {
        saved.push(value);
      }}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: '' } });
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

  assert.equal(saved.length, 0);
  assert.equal(closed, 0);
  assert.ok(screen.getByText('Escribe un título para el evento.'));
  assert.ok(screen.getByRole('button', { name: 'Descartar cambios' }));

  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  assert.equal(closed, 1);
});

test('EventEditor: el editor de repetición conserva until y count', () => {
  const until = at(2026, 12, 31, 23, 59);
  render(
    <EventEditor
      initial={draft({ recurrence: rule({ until }) })}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={() => {}}
      onClose={() => {}}
    />,
  );

  assert.equal((screen.getByRole('radio', { name: /El/ }) as HTMLInputElement).checked, true);
  assert.equal((screen.getByLabelText('Fin de repetición') as HTMLInputElement).value, '2026-12-31');
});

test('EventEditor guarda con Ctrl+Intro', () => {
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => {
        saved.push(value);
      }}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Nueva reunión' } });
  fireEvent.keyDown(screen.getByLabelText('Título'), { key: 'Enter', ctrlKey: true });
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.title, 'Nueva reunión');
});

test('EventEditor: Esc dentro del selector no cierra la ficha', () => {
  let closed = 0;
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={() => {}}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  fireEvent.keyDown(screen.getByRole('dialog', { name: 'Fecha y hora del evento' }), { key: 'Escape' });

  assert.equal(closed, 0);
  assert.ok(screen.getByRole('dialog', { name: 'Editar evento' }));
  assert.equal(screen.queryByRole('dialog', { name: 'Fecha y hora del evento' }), null);
});

test('EventEditor: Ctrl+Intro en el selector acepta y la ficha guarda', () => {
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => {
        saved.push(value);
      }}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Nueva reunión' } });
  fireEvent.click(screen.getByRole('button', { name: /Fecha y hora/ }));
  fireEvent.keyDown(screen.getByRole('dialog', { name: 'Fecha y hora del evento' }), { key: 'Enter', ctrlKey: true });

  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.title, 'Nueva reunión');
});

test('EventEditor: Esc se consume y no llega a window', () => {
  const seen: string[] = [];
  const onWindowKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') seen.push('window');
  };
  window.addEventListener('keydown', onWindowKey);
  try {
    render(
      <EventEditor
        initial={draft()}
        isNew={false}
        anchorRect={rect()}
        calendars={[calendar()]}
        tz={MADRID}
        now={at(2026, 10, 8, 12, 0)}
        onSave={() => {}}
        onClose={() => {}}
      />,
    );

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    assert.deepEqual(seen, []);
  } finally {
    window.removeEventListener('keydown', onWindowKey);
  }
});

test('EventEditor: clic fuera guarda si hay cambios válidos', () => {
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => saved.push(value)}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Otro título' } });
  fireEvent.mouseDown(document.body);
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.title, 'Otro título');
});

test('EventEditor: clic fuera al crear con el título vacío descarta', () => {
  let closed = 0;
  render(
    <EventEditor
      initial={newDraft(at(2026, 10, 8, 12, 0))}
      isNew
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={() => {}}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.mouseDown(document.body);
  assert.equal(closed, 1);
});

test('EventEditor: clic fuera con error se queda abierta; al corregir, Esc guarda', () => {
  const saved: EventDraft[] = [];
  let closed = 0;
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => saved.push(value)}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: '' } });
  fireEvent.mouseDown(document.body);
  assert.equal(saved.length, 0);
  assert.equal(closed, 0);
  assert.ok(screen.getByRole('button', { name: 'Descartar cambios' }));

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Corregido' } });
  assert.equal(screen.queryByRole('button', { name: 'Descartar cambios' }), null);
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  assert.equal(saved.length, 1);
});

test('EventEditor: el clic fuera ignora menús flotantes y otros diálogos', () => {
  const saved: EventDraft[] = [];
  let closed = 0;
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => saved.push(value)}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Otro título' } });

  const floating = document.createElement('div');
  floating.setAttribute('data-floating-child', '');
  document.body.appendChild(floating);
  fireEvent.mouseDown(floating);

  const overlay = document.createElement('div');
  overlay.className = 'event-alert-overlay';
  document.body.appendChild(overlay);
  fireEvent.mouseDown(overlay);

  assert.equal(saved.length, 0);
  assert.equal(closed, 0);
  floating.remove();
  overlay.remove();
});

test('EventEditor: Esc tras quitar un aviso no descarta (el foco queda en body)', () => {
  const saved: EventDraft[] = [];
  let closed = 0;
  render(
    <EventEditor
      initial={draft()}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => saved.push(value)}
      onClose={() => {
        closed += 1;
      }}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Otro título' } });
  fireEvent.click(screen.getByRole('button', { name: 'Añadir aviso' }));
  fireEvent.click(screen.getByRole('button', { name: 'Quitar aviso 1' }));

  fireEvent.keyDown(document.body, { key: 'Escape' });
  assert.equal(closed, 0);
  assert.equal(saved.length, 1);
});

test('EventEditor: al duplicar no interpreta el título', () => {
  const start = at(2026, 10, 20, 9, 0);
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={draft({ title: 'Cena', start, end: start + 3_600_000 })}
      isNew
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => saved.push(value)}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'cena viernes 21h' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.start, start);
});

test('EventEditor: al editar no interpreta el título', () => {
  const start = at(2026, 10, 20, 9, 0);
  const saved: EventDraft[] = [];
  render(
    <EventEditor
      initial={draft({ title: 'Cena', start, end: start + 3_600_000 })}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={(value) => saved.push(value)}
      onClose={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'cena viernes 21h' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.start, start);
});

test('EventEditor: al guardar con el título vacío lleva el foco al título', () => {
  render(
    <EventEditor
      initial={draft({ title: '' })}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={() => {}}
      onClose={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(document.activeElement, screen.getByLabelText('Título'));
});

test('EventEditor: el error de fecha lleva el foco al disparador', () => {
  render(
    <EventEditor
      initial={draft({ start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 9, 0) })}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={() => {}}
      onClose={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(document.activeElement, screen.getByRole('button', { name: /Fecha y hora/ }));
});

test('EventEditor: todo el día con fin igual al inicio pide al menos un día', () => {
  const day = at(2026, 10, 9, 0, 0);
  render(
    <EventEditor
      initial={draft({ allDay: true, start: day, end: day })}
      isNew={false}
      anchorRect={rect()}
      calendars={[calendar()]}
      tz={MADRID}
      now={at(2026, 10, 8, 12, 0)}
      onSave={() => {}}
      onClose={() => {}}
    />,
  );

  assert.ok(screen.getByText('El evento debe durar al menos un día.'));
});


const NOW = at(2026, 10, 8, 12, 0);

function renderEditor(partial: {
  initial?: EventDraft;
  isNew?: boolean;
  calendars?: ReturnType<typeof calendar>[];
  onSave?(draft: EventDraft): void;
  onClose?(): void;
} = {}) {
  render(
    <EventEditor
      initial={partial.initial ?? draft()}
      isNew={partial.isNew ?? false}
      anchorRect={rect()}
      calendars={partial.calendars ?? [calendar()]}
      tz={MADRID}
      now={NOW}
      onSave={partial.onSave ?? (() => {})}
      onClose={partial.onClose ?? (() => {})}
    />,
  );
}

test('EventEditor: «cena cada martes» al crear muestra la repetición y la guarda', () => {
  const saved: EventDraft[] = [];
  renderEditor({ initial: newDraft(NOW), isNew: true, onSave: (value) => saved.push(value) });

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'cena cada martes' } });
  const select = screen.getByLabelText('Repetición') as HTMLSelectElement;
  assert.equal(select.value, 'weekly');

  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.recurrence?.freq, 'WEEKLY');
  assert.deepEqual(saved[0]!.recurrence?.byDay, ['TU']);
});

test('EventEditor: Esc bloqueado se rearma al corregir el error', () => {
  let closed = 0;
  renderEditor({ onClose: () => (closed += 1) });

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: '' } });
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Corregido' } });
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: '' } });

  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  assert.equal(closed, 0);
  assert.ok(screen.getByRole('button', { name: 'Descartar cambios' }));
});

test('EventEditor: con la ficha bloqueada por un error, el clic fuera no la cierra', () => {
  let closed = 0;
  const saved: EventDraft[] = [];
  renderEditor({ onSave: (value) => saved.push(value), onClose: () => (closed += 1) });

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: '' } });
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  fireEvent.mouseDown(document.body);

  assert.equal(closed, 0);
  assert.equal(saved.length, 0);
  assert.ok(screen.getByRole('dialog', { name: 'Editar evento' }));
});

test('EventEditor: fecha de fin de repetición mal escrita da error y no guarda', () => {
  const saved: EventDraft[] = [];
  renderEditor({ initial: draft({ recurrence: rule({ until: at(2026, 12, 31, 23, 59) }) }), onSave: (value) => saved.push(value) });

  fireEvent.change(screen.getByLabelText('Fin de repetición'), { target: { value: '31/12' } });
  assert.ok(screen.getByText('Escribe la fecha como 2026-12-31.'));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(saved.length, 0);
});

test('EventEditor: elegir calendario manda sobre el reconocido en el título', () => {
  const saved: EventDraft[] = [];
  const work = calendar({ id: 'w', name: 'Trabajo', order: 1 });
  renderEditor({
    initial: newDraft(NOW),
    isNew: true,
    calendars: [calendar(), work],
    onSave: (value) => saved.push(value),
  });

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'reunión mañana @Trabajo' } });
  fireEvent.change(screen.getByLabelText('Calendario'), { target: { value: 'p' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.calendarId, 'p');
});

test('EventEditor: lugar y descripción de solo espacios se guardan vacíos', () => {
  const saved: EventDraft[] = [];
  renderEditor({ onSave: (value) => saved.push(value) });

  fireEvent.click(screen.getByRole('button', { name: /Añadir lugar/ }));
  fireEvent.change(screen.getByLabelText('Lugar'), { target: { value: '   ' } });
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Otro' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  assert.equal(saved[0]!.location, '');
});

test('EventEditor: crear con fecha inválida, Esc y clic fuera no la cierra ni mueve el foco', () => {
  let closed = 0;
  renderEditor({
    initial: draft({ title: 'Cena', start: at(2026, 10, 9, 10, 0), end: at(2026, 10, 9, 9, 0) }),
    isNew: true,
    onClose: () => (closed += 1),
  });

  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Cena con Ana' } });
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  const calendarSelect = screen.getByLabelText('Calendario');
  calendarSelect.focus();
  fireEvent.mouseDown(document.body);

  assert.equal(closed, 0);
  assert.ok(screen.getByRole('dialog', { name: 'Duplicar evento' }));
  assert.equal(document.activeElement, calendarSelect);
});
