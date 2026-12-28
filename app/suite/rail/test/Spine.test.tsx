import './support/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test, type TestContext } from 'node:test';
import { useEffect, useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BAR, DISC, LAP_MS, REST_MS } from '../src/logo-motion.ts';
import { Disc, paintLogo, useLogoAnimation } from '../src/LogoMark.tsx';
import { Spine } from '../src/Spine.tsx';

afterEach(cleanup);

function renderSpine(onAbout: () => void = () => {}): HTMLElement {
  render(<Spine onAbout={onAbout} />);
  return screen.getByRole('button', { name: 'Acerca de Sísifo' });
}

/** Lo que se ve: giro de la cuesta y sitio de la bola. */
const pose = (root: Element): string =>
  `${root.querySelector('[data-part="slope"]')!.getAttribute('transform')} ${root.querySelector('[data-part="ball"]')!.getAttribute('cx')}`;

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

test('Spine: muestra el título, la cuesta y la bola en reposo', () => {
  const button = renderSpine();
  assert.equal(button.querySelectorAll('.rail-spine-name path').length, 6);
  const rest = pose(button);
  paintLogo(button.querySelector('svg')!, BAR, REST_MS);
  assert.equal(pose(button), rest);
});

test('Spine: con el puntero la bola rueda; al salir para en el siguiente reposo', (t) => {
  const frames = fakeFrames(t);
  const button = renderSpine();
  const rest = pose(button);
  assert.equal(frames.pending.size, 0);
  fireEvent.pointerEnter(button);
  frames.step(20);
  assert.notEqual(pose(button), rest);
  fireEvent.pointerLeave(button);
  frames.step(LAP_MS / 2 / 50);
  assert.equal(frames.pending.size, 0);
  const stopped = pose(button);
  paintLogo(button.querySelector('svg')!, BAR, REST_MS + LAP_MS / 2);
  assert.equal(pose(button), stopped);
});

test('Spine: entrar y salir deprisa no duplica el bucle', (t) => {
  const frames = fakeFrames(t);
  const button = renderSpine();
  for (let i = 0; i < 5; i += 1) {
    fireEvent.pointerEnter(button);
    fireEvent.pointerLeave(button);
  }
  fireEvent.pointerEnter(button);
  frames.step(3);
  assert.equal(frames.pending.size, 1);
});

test('Spine: al desmontarse en marcha no deja fotogramas', (t) => {
  const frames = fakeFrames(t);
  fireEvent.pointerEnter(renderSpine());
  frames.step(3);
  cleanup();
  assert.equal(frames.pending.size, 0);
});

test('Spine: con movimiento reducido no se mueve', (t) => {
  const frames = fakeFrames(t);
  t.mock.method(window, 'matchMedia', () => ({ matches: true }));
  fireEvent.pointerEnter(renderSpine());
  assert.equal(frames.pending.size, 0);
});

test('Spine: pulsar el logotipo abre «Acerca de»', () => {
  let abouts = 0;
  fireEvent.click(renderSpine(() => (abouts += 1)));
  assert.equal(abouts, 1);
});

function Lap() {
  const ref = useRef<SVGSVGElement>(null);
  const { playLap } = useLogoAnimation(ref, DISC);
  useEffect(() => playLap(), [playLap]);
  return (
    <svg ref={ref} role="img">
      <Disc />
    </svg>
  );
}

test('useLogoAnimation: la vuelta sin puntero acaba sola y vuelve al reposo', (t) => {
  const frames = fakeFrames(t);
  render(<Lap />);
  const root = screen.getByRole('img');
  const rest = pose(root);
  frames.step(40);
  assert.notEqual(pose(root), rest);
  frames.step(LAP_MS / 50);
  assert.equal(pose(root), rest);
  assert.equal(frames.pending.size, 0);
});
