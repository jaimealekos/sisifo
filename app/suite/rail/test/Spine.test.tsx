import './support/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test, type TestContext } from 'node:test';
import { useEffect, useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LAP_MS, SUMMIT_MS } from '../src/seal-scene.ts';
import { Seal, paintSeal, useSealAnimation } from '../src/SealMark.tsx';
import { Spine } from '../src/Spine.tsx';

afterEach(cleanup);

function renderSpine(onAbout: () => void = () => {}): SVGSVGElement {
  render(<Spine onAbout={onAbout} />);
  return screen.getByRole('button', { name: 'Acerca de Sísifo' }).querySelector('svg')!;
}

const opacity = (root: SVGSVGElement, name: string): number =>
  Number(root.querySelector(`[data-part="${name}"]`)?.getAttribute('opacity'));

test('Spine: en reposo muestra el título y el sello, sin la escena', () => {
  const root = renderSpine();
  assert.equal(root.querySelectorAll('[data-letter]').length, 6);
  assert.equal(opacity(root, 'scene'), 0);
});

test('Spine: en la cima la escena se ve y el título está completo', () => {
  const root = renderSpine();
  paintSeal(root, SUMMIT_MS, 1);
  assert.equal(opacity(root, 'scene'), 1);
  root.querySelectorAll('[data-letter]').forEach((letter) => assert.equal(Number(letter.getAttribute('opacity')), 1));
});

test('Spine: el caminante se dibuja entero en toda la vuelta', () => {
  const root = renderSpine();
  for (const lap of [0, 0.3, 0.53, 0.66, 0.8]) {
    paintSeal(root, LAP_MS * lap, 1);
    for (const name of ['feet', 'arm', 'robe', 'fold']) {
      const d = root.querySelector(`[data-part="${name}"]`)?.getAttribute('d') ?? '';
      assert.match(d, /^M[-\d. MLQhZ]+$/, `${name} en ${lap}`);
    }
  }
});

test('Spine: con la escena retirada vuelve al reposo, sea cual sea el instante', () => {
  const root = renderSpine();
  paintSeal(root, LAP_MS * 0.8, 1);
  assert.ok(opacity(root, 'sky') < 1);
  paintSeal(root, LAP_MS * 0.8, 0);
  assert.equal(opacity(root, 'sky'), 1);
  assert.equal(opacity(root, 'scene'), 0);
  root.querySelectorAll('[data-letter]').forEach((letter) => assert.equal(Number(letter.getAttribute('opacity')), 1));
});

/** Reloj de fotogramas a mano: `step` ejecuta los pendientes 50 ms después. */
function fakeFrames(t: TestContext) {
  const pending = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending.set(nextId, callback);
    return nextId++;
  });
  t.mock.method(globalThis, 'cancelAnimationFrame', (id: number) => void pending.delete(id));
  return {
    pending,
    step(times: number): void {
      for (let i = 0; i < times; i += 1) {
        now += 50;
        const callbacks = [...pending.values()];
        pending.clear();
        for (const callback of callbacks) callback(now);
      }
    },
  };
}

function pointer(root: SVGSVGElement, type: 'pointerenter' | 'pointerleave'): void {
  root.querySelector('[data-part="target"]')!.dispatchEvent(new Event(type));
}

test('Spine: el puntero pone en marcha la escena; al salir se recoge y no quedan fotogramas', (t) => {
  const frames = fakeFrames(t);
  const root = renderSpine();
  assert.equal(frames.pending.size, 0);
  pointer(root, 'pointerenter');
  frames.step(20);
  assert.equal(opacity(root, 'scene'), 1);
  pointer(root, 'pointerleave');
  frames.step(20);
  assert.equal(opacity(root, 'scene'), 0);
  assert.equal(frames.pending.size, 0);
});

test('Spine: entrar y salir deprisa no duplica el bucle', (t) => {
  const frames = fakeFrames(t);
  const root = renderSpine();
  for (let i = 0; i < 5; i += 1) {
    pointer(root, 'pointerenter');
    pointer(root, 'pointerleave');
  }
  pointer(root, 'pointerenter');
  assert.equal(frames.pending.size, 1);
  frames.step(3);
  assert.equal(frames.pending.size, 1);
});

test('Spine: al desmontarse en plena escena no deja fotogramas', (t) => {
  const frames = fakeFrames(t);
  const root = renderSpine();
  pointer(root, 'pointerenter');
  frames.step(3);
  cleanup();
  assert.equal(frames.pending.size, 0);
});

test('Spine: con movimiento reducido, imagen fija de la cima y ningún fotograma', (t) => {
  const frames = fakeFrames(t);
  t.mock.method(window, 'matchMedia', () => ({ matches: true }));
  const root = renderSpine();
  pointer(root, 'pointerenter');
  assert.equal(opacity(root, 'scene'), 1);
  root.querySelectorAll('[data-letter]').forEach((letter) => assert.equal(Number(letter.getAttribute('opacity')), 1));
  pointer(root, 'pointerleave');
  assert.equal(opacity(root, 'scene'), 0);
  assert.equal(frames.pending.size, 0);
});

test('Spine: pulsar el logotipo abre «Acerca de»', () => {
  let abouts = 0;
  renderSpine(() => (abouts += 1));
  fireEvent.click(screen.getByRole('button', { name: 'Acerca de Sísifo' }));
  assert.equal(abouts, 1);
});

function Lap() {
  const ref = useRef<SVGSVGElement>(null);
  const playLap = useSealAnimation(ref);
  useEffect(() => playLap(), [playLap]);
  return (
    <svg ref={ref} role="img">
      <Seal />
    </svg>
  );
}

test('useSealAnimation: la vuelta sin puntero acaba sola y vuelve al reposo', (t) => {
  const frames = fakeFrames(t);
  render(<Lap />);
  const root = screen.getByRole('img') as unknown as SVGSVGElement;
  frames.step(40);
  assert.equal(opacity(root, 'scene'), 1);
  frames.step(LAP_MS / 50);
  assert.equal(opacity(root, 'scene'), 0);
  assert.equal(frames.pending.size, 0);
});
