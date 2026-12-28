// Pruebas de la sesión del rail: se suscribe y después pide el estado.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectRail } from '../src/rail-session.ts';
import type { RailState, RailTheme, SisifoBridge } from '../../src/suite-preload.ts';

function fakeBridge(state: RailState) {
  const order: string[] = [];
  const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
  const on = (name: string) => (callback: (...args: unknown[]) => void) => {
    order.push(`on:${name}`);
    const set = handlers.get(name) ?? new Set();
    set.add(callback);
    handlers.set(name, set);
    return () => {
      set.delete(callback);
      order.push(`off:${name}`);
    };
  };
  const bridge = {
    onState: on('state'),
    onTheme: on('theme'),
    onFocusRail: on('focus'),
    onMaximized: on('maximized'),
    getState: () => {
      order.push('getState');
      return Promise.resolve(state);
    },
  } as unknown as Pick<SisifoBridge, 'onState' | 'onTheme' | 'onFocusRail' | 'onMaximized' | 'getState'>;
  return { bridge, order, handlers };
}

const EMPTY_STATE: RailState = {
  apps: [],
  active: null,
  onboarded: true,
  pinLocked: null,
  demo: false,
};

test('connectRail se suscribe antes de pedir el estado y lo aplica', async () => {
  const { bridge, order } = fakeBridge(EMPTY_STATE);
  const states: RailState[] = [];
  const themes: RailTheme[] = [];
  const off = connectRail(bridge, {
    onState: (state) => states.push(state),
    onTheme: (theme) => themes.push(theme),
    onFocusRail: () => {},
    onMaximized: () => {},
  });
  assert.deepEqual(order.slice(0, 4), ['on:state', 'on:theme', 'on:focus', 'on:maximized']);
  assert.equal(order[4], 'getState');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(states, [EMPTY_STATE]);
  off();
  assert.ok(order.includes('off:state'));
});
