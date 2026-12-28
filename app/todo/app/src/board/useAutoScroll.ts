// Desplazamiento automático durante un arrastre: con el
// puntero junto a un borde (o fuera) la zona se desplaza a `--autoscroll-max` px/s en ese borde.
// Mantiene un trabajo por eje, para poder desplazar el tablero y una columna a la vez (§4.12).
import { useCallback, useEffect, useRef } from 'react';

/** Franja junto al borde que dispara el desplazamiento (`--autoscroll-edge`). */
export const AUTOSCROLL_EDGE = 48;
/** Velocidad en el mismo borde (`--autoscroll-max`). */
const MAX_SPEED = 900;
/** Distancia que hay que arrastrar antes de reordenar (`--drag-threshold`). */
export const DRAG_THRESHOLD = 4;

export type AutoScrollAxis = 'x' | 'y';

interface Job {
  node: HTMLElement;
  axis: AutoScrollAxis;
  direction: number;
  speed: number;
  last: number;
}

export interface AutoScroller {
  /** Arranca o ajusta el desplazamiento. `distance` = distancia al borde (0 si está fuera). */
  track(node: HTMLElement, axis: AutoScrollAxis, direction: number, distance: number): void;
  /** Detiene uno o los dos ejes. */
  stop(axis?: AutoScrollAxis): void;
}

/**
 * Hook con el bucle de `requestAnimationFrame` del autodesplazamiento. Llama a `onFrame` en cada
 * cuadro mientras haya algún eje en movimiento (para recalcular el destino bajo un puntero quieto).
 */
export function useAutoScroll(onFrame?: () => void): AutoScroller {
  const frame = useRef<number | null>(null);
  const jobs = useRef(new Map<AutoScrollAxis, Job>());
  const frameCallback = useRef(onFrame);
  frameCallback.current = onFrame;

  const stop = useCallback((axis?: AutoScrollAxis) => {
    if (axis === undefined) jobs.current.clear();
    else jobs.current.delete(axis);
    if (jobs.current.size === 0 && frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  }, []);

  const tick = useCallback((now: number) => {
    if (jobs.current.size === 0) {
      frame.current = null;
      return;
    }
    for (const job of jobs.current.values()) {
      const seconds = Math.max(0, (now - job.last) / 1000);
      job.last = now;
      const delta = job.direction * job.speed * seconds;
      if (job.axis === 'x') job.node.scrollLeft += delta;
      else job.node.scrollTop += delta;
    }
    frameCallback.current?.();
    frame.current = requestAnimationFrame(tick);
  }, []);

  const track = useCallback(
    (node: HTMLElement, axis: AutoScrollAxis, direction: number, distance: number) => {
      const speed = MAX_SPEED * (1 - Math.min(Math.max(distance, 0), AUTOSCROLL_EDGE) / AUTOSCROLL_EDGE);
      jobs.current.set(axis, { node, axis, direction, speed, last: performance.now() });
      if (frame.current === null) frame.current = requestAnimationFrame(tick);
    },
    [tick],
  );

  useEffect(() => stop, [stop]);

  return { track, stop };
}
