// Dibujo y movimiento del logotipo, comunes a la barra, a «Acerca de» y a la pantalla del PIN.

import { useCallback, useEffect, useId, useRef, type RefObject } from 'react';
import { DISC, LAP_MS, LETTERS, REST_MS, logoFrame, nextRest, type Board } from './logo-motion.ts';

/** Tope entre fotogramas: tras una pausa de la ventana, la bola sigue donde estaba. */
const MAX_FRAME_MS = 50;
/** Medio largo de la cuesta y hondo del suelo: de sobra para cualquier marco, que lo recorta. */
const GROUND = 400;

const n = (value: number): string => value.toFixed(2);

function slopeAttributes(board: Board, elapsed: number) {
  const { rotation, ball } = logoFrame(board, elapsed);
  return { transform: `translate(${board.pivot.x} ${board.pivot.y}) rotate(${n(rotation)})`, cx: n(ball) };
}

/** Pinta el instante `elapsed` en un `Slope` ya dibujado. */
export function paintLogo(root: SVGSVGElement, board: Board, elapsed: number): void {
  const slope = root.querySelector('[data-part="slope"]');
  const ball = root.querySelector('[data-part="ball"]');
  if (slope === null || ball === null) throw new Error('Falta la cuesta o la bola en el logotipo de Sísifo.');
  const { transform, cx } = slopeAttributes(board, elapsed);
  slope.setAttribute('transform', transform);
  ball.setAttribute('cx', cx);
}

export interface LogoAnimation {
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  /** Una vuelta sin puntero (teclado y apertura de «Acerca de»). */
  playLap: () => void;
}

/**
 * Mueve el logotipo mientras el puntero está encima; al salir, la bola acaba la subida empezada y se
 * queda en el siguiente reposo. Con movimiento reducido no se mueve.
 */
export function useLogoAnimation(ref: RefObject<SVGSVGElement | null>, board: Board): LogoAnimation {
  const elapsed = useRef(REST_MS);
  const stopAt = useRef(REST_MS);
  const frame = useRef<number | null>(null);

  const play = useCallback(
    (until: number) => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      stopAt.current = until;
      if (frame.current !== null) return;
      let last = performance.now();
      const tick = (now: number): void => {
        const root = ref.current;
        if (root === null) return;
        elapsed.current = Math.min(stopAt.current, elapsed.current + Math.min(MAX_FRAME_MS, Math.max(0, now - last)));
        last = now;
        paintLogo(root, board, elapsed.current);
        frame.current = elapsed.current < stopAt.current ? requestAnimationFrame(tick) : null;
      };
      frame.current = requestAnimationFrame(tick);
    },
    [ref, board],
  );

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    },
    [],
  );

  return {
    onPointerEnter: useCallback(() => play(Infinity), [play]),
    onPointerLeave: useCallback(() => {
      if (frame.current !== null) stopAt.current = nextRest(elapsed.current);
    }, []),
    playLap: useCallback(() => {
      if (stopAt.current !== Infinity) play(nextRest(elapsed.current) + LAP_MS);
    }, [play]),
  };
}

/** Las letras de «Sísifo», con la línea base en y = 0 y 1000 unidades por em. */
export function TitleLetters() {
  return LETTERS.map((d, index) => <path key={index} d={d} />);
}

/** La cuesta y la bola, en reposo; `paintLogo` las mueve y el marco las recorta. */
export function Slope({ board }: { board: Board }) {
  const { transform, cx } = slopeAttributes(board, REST_MS);
  return (
    <g data-part="slope" transform={transform}>
      <rect className="logo-ground" x={-GROUND} y="0" width={2 * GROUND} height={GROUND} />
      <circle data-part="ball" className="logo-ball" cx={cx} cy={-board.ballRadius} r={board.ballRadius} />
    </g>
  );
}

/** El logotipo suelto: un disco de 100 × 100 partido por la cuesta. */
export function Disc() {
  const clip = useId();
  return (
    <>
      <clipPath id={clip}>
        <circle cx="50" cy="50" r="50" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect className="logo-sky" width="100" height="100" />
        <Slope board={DISC} />
      </g>
    </>
  );
}
