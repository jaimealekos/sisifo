// Dibujo y movimiento del sello y del título de Sísifo, comunes al lomo de la barra y a «Acerca de».

import { useCallback, useEffect, useId, useRef, type RefObject } from 'react';
import { DUST, HOVER_SCALE, LETTERS, STONE, STONE_FACETS, sealFrame } from './seal-frame.ts';
import { LAP_MS, STARS, SUMMIT_MS } from './seal-scene.ts';

const ENTER_MS = 500;
const LEAVE_MS = 700;
/** Tope entre fotogramas: tras una pausa de la ventana, la escena sigue donde estaba. */
const MAX_FRAME_MS = 50;

const REST = sealFrame(0, 0);

function setAll(element: Element, attributes: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
}

/** Pinta el instante `elapsed` con la escena a medio entrar o salir (`presence`, de 0 a 1). */
export function paintSeal(root: SVGSVGElement, elapsed: number, presence: number): void {
  const frame = sealFrame(elapsed, presence);
  for (const [name, attributes] of Object.entries(frame.parts)) {
    const element = root.querySelector(`[data-part="${name}"]`);
    if (element === null) throw new Error(`Falta la pieza «${name}» en el sello de Sísifo.`);
    setAll(element, attributes);
  }
  root.querySelectorAll('[data-star]').forEach((star, index) => setAll(star, frame.stars[index]!));
  root.querySelectorAll('[data-grain]').forEach((grain, index) => setAll(grain, frame.grains[index]!));
  root.querySelectorAll('[data-letter]').forEach((letter, index) => setAll(letter, frame.letters[index]!));
}

/**
 * Anima el sello mientras el puntero está encima; al salir, vuelve al reposo sin cortes.
 * Devuelve una función que da una sola vuelta sin puntero (teclado y apertura de «Acerca de»).
 */
export function useSealAnimation(ref: RefObject<SVGSVGElement | null>): () => void {
  const playLap = useRef(() => {});

  useEffect(() => {
    const root = ref.current;
    if (root === null) return;
    const target = root.querySelector('[data-part="target"]');
    if (target === null) throw new Error('Falta la zona sensible del sello de Sísifo.');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let hovering = false;
    /** Instante en que acaba la vuelta pedida sin puntero. */
    let lapEnd = 0;
    let elapsed = 0;
    let presence = 0;
    let frame: number | null = null;
    let last = 0;

    const tick = (now: number): void => {
      const delta = Math.min(MAX_FRAME_MS, Math.max(0, now - last));
      last = now;
      elapsed += delta;
      const playing = hovering || elapsed < lapEnd;
      presence = playing ? Math.min(1, presence + delta / ENTER_MS) : Math.max(0, presence - delta / LEAVE_MS);
      const settled = !playing && presence === 0;
      // En reposo se guardan las vueltas cumplidas (las estrellas) y la siguiente empieza al pie.
      if (settled) elapsed = Math.floor(elapsed / LAP_MS) * LAP_MS;
      paintSeal(root, elapsed, presence * presence * (3 - 2 * presence));
      frame = settled ? null : requestAnimationFrame(tick);
    };
    const start = (): void => {
      if (frame !== null) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const setHovering = (on: boolean): void => {
      hovering = on;
      if (!on) lapEnd = 0;
      if (reducedMotion.matches) {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        presence = 0;
        paintSeal(root, SUMMIT_MS, on ? 1 : 0);
        return;
      }
      start();
    };
    playLap.current = () => {
      if (reducedMotion.matches || hovering) return;
      // La retirada cabe en la misma vuelta: él ya ha salido del disco cuando empieza a recogerse.
      lapEnd = (Math.floor(elapsed / LAP_MS) + 1) * LAP_MS - LEAVE_MS;
      start();
    };

    const onEnter = (): void => setHovering(true);
    const onLeave = (): void => setHovering(false);
    target.addEventListener('pointerenter', onEnter);
    target.addEventListener('pointerleave', onLeave);
    return () => {
      target.removeEventListener('pointerenter', onEnter);
      target.removeEventListener('pointerleave', onLeave);
      playLap.current = () => {};
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [ref]);

  return useCallback(() => playLap.current(), []);
}

/** Las letras de «Sísifo», con la línea base en y = 0 y 1000 unidades por em. */
export function TitleLetters() {
  return LETTERS.map((d, index) => <path key={index} data-letter="" d={d} />);
}

/** El sello en un cuadro de 100 × 100, en reposo; `paintSeal` lo mueve. */
export function Seal() {
  const disc = useId();
  const clip = `url(#${disc})`;
  return (
    <>
      <g data-part="seal">
        <clipPath id={disc}>
          <circle cx="50" cy="50" r="50" />
        </clipPath>
        <g clipPath={clip}>
          <path data-part="sky" d={REST.parts.sky!.d} />
          <path data-part="mountain" d={REST.parts.mountain!.d} />
        </g>
        <g data-part="scene" clipPath={clip} opacity="0">
          {STARS.map((star, index) => (
            <circle key={index} data-star="" cx={star.x} cy={star.y} r={index % 3 === 0 ? 1.9 : 1.4} opacity="0" />
          ))}
          <g data-part="dust" opacity="0">
            {DUST.map((_, index) => (
              <circle key={index} data-grain="" r="1.3" />
            ))}
          </g>
          <g>
            <path data-part="feet" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            <path data-part="arm" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            <path data-part="robe" stroke="currentColor" strokeWidth="0.6" strokeLinejoin="round" />
            <path data-part="fold" className="seal-fold" strokeWidth="0.6" strokeLinecap="round" />
            <circle data-part="head" r="2.35" />
          </g>
          <g data-part="stone">
            <path className="seal-stone" d={STONE} strokeWidth="2.4" strokeLinejoin="round" />
            <path className="seal-facet" d={STONE_FACETS} fill="none" strokeWidth="0.9" strokeLinejoin="round" />
          </g>
        </g>
        <circle data-part="rim" cx="50" cy="50" r="49.2" fill="none" stroke="currentColor" strokeWidth="1.6" opacity="0" />
      </g>
      <circle data-part="target" cx="50" cy="50" r={50 * HOVER_SCALE} fill="transparent" />
    </>
  );
}
