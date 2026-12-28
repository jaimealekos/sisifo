// Criterios 1 y 2 del contrato: edad de las tareas y piedras.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PEBBLE_DAYS,
  ROCK_DAYS,
  STONE_DAYS,
  localDate,
  sinceOf,
  stoneFor,
  updateAges,
  weeksBetween,
  type TodoList,
} from '../src/index.ts';

function listsOf(tasks: Array<{ text: string; done?: boolean; urgent?: boolean }>): TodoList[] {
  return [
    {
      id: 'l1',
      title: 'Tareas',
      tasks: tasks.map((task, index) => ({
        id: `t${index}`,
        text: task.text,
        done: task.done ?? false,
        urgent: task.urgent ?? false,
      })),
    },
  ];
}

describe('stoneFor', () => {
  it('1. a 20, 21, 42 y 84 días: nada, china, piedra y roca', () => {
    assert.equal(PEBBLE_DAYS, 21);
    assert.equal(STONE_DAYS, 42);
    assert.equal(ROCK_DAYS, 84);
    // Del 15 de marzo al 7 de junio de 2026 se cruza el cambio de hora europeo.
    assert.equal(stoneFor('2026-03-15', '2026-04-04'), null);
    assert.equal(stoneFor('2026-03-15', '2026-04-05'), 'pebble');
    assert.equal(stoneFor('2026-03-15', '2026-04-26'), 'stone');
    assert.equal(stoneFor('2026-03-15', '2026-06-07'), 'rock');
  });

  it('1b. antes de empezar, fechas ilegibles o futuras: nada', () => {
    assert.equal(stoneFor('2026-03-15', '2026-03-14'), null);
    assert.equal(stoneFor('no-es-fecha', '2026-04-05'), null);
    assert.equal(stoneFor('2026-02-30', '2026-04-05'), null);
    assert.equal(stoneFor('2026-03-15', '2026-13-01'), null);
  });
});

describe('localDate y weeksBetween', () => {
  it('fecha local con ceros y semanas completas, nunca negativas', () => {
    assert.equal(localDate(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
    assert.equal(weeksBetween('2026-03-15', '2026-04-04'), 2);
    assert.equal(weeksBetween('2026-03-15', '2026-04-05'), 3);
    assert.equal(weeksBetween('2026-04-05', '2026-03-15'), 0);
  });
});

describe('updateAges', () => {
  it('conserva pendientes, quita hechas y ausentes y pone hoy a los nuevos', () => {
    const since = {
      'Comprar pan': '2026-01-01',
      'Pagar luz': '2026-01-02',
      'Tarea hecha': '2026-01-03',
      'Ya no está': '2026-01-04',
    };
    const next = updateAges(
      since,
      listsOf([
        { text: 'Comprar pan' },
        { text: 'Pagar luz', urgent: true },
        { text: 'Tarea hecha', done: true },
        { text: 'Nueva' },
      ]),
      '2026-04-01',
    );
    assert.deepEqual(next, {
      'Comprar pan': '2026-01-01',
      'Pagar luz': '2026-01-02',
      'Nueva': '2026-04-01',
    });
    assert.deepEqual(since, {
      'Comprar pan': '2026-01-01',
      'Pagar luz': '2026-01-02',
      'Tarea hecha': '2026-01-03',
      'Ya no está': '2026-01-04',
    });
  });

  it('dos tareas con el mismo texto comparten fecha y editar empieza de cero', () => {
    const since = { 'A': '2026-01-01' };
    const next = updateAges(
      since,
      listsOf([{ text: 'A' }, { text: 'A' }]),
      '2026-04-01',
    );
    assert.deepEqual(next, { A: '2026-01-01' });

    const edited = updateAges({ A: '2026-01-01' }, listsOf([{ text: 'A nueva' }]), '2026-04-01');
    assert.deepEqual(edited, { 'A nueva': '2026-04-01' });
  });

  it('una tarea puede llamarse como una propiedad de los objetos', () => {
    const next = updateAges({}, listsOf([{ text: 'constructor' }, { text: 'toString' }]), '2026-04-01');
    assert.deepEqual(next, { constructor: '2026-04-01', toString: '2026-04-01' });
    assert.equal(sinceOf({}, 'constructor'), undefined);
  });

  it('fechas ilegibles o futuras cuentan como hoy', () => {
    const next = updateAges(
      { rota: 'ayer', futura: '2026-04-02', buena: '2026-04-01', vieja: '2026-03-31' },
      listsOf([{ text: 'rota' }, { text: 'futura' }, { text: 'buena' }, { text: 'vieja' }]),
      '2026-04-01',
    );
    assert.deepEqual(next, {
      rota: '2026-04-01',
      futura: '2026-04-01',
      buena: '2026-04-01',
      vieja: '2026-03-31',
    });
  });
});
