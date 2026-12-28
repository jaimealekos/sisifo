// Iconos de las apps (diseño §2.4): siluetas macizas en una rejilla de 24, cada una con una bola. La de
// la app activa se pinta del rojo de la bola del cartel; las demás, de piedra (`suite.css`).

import type { AppIconName } from '../../src/suite-preload.ts';

interface Drawing {
  /** Silueta, con los huecos por la regla par-impar: se ve a través de ellos cualquier fondo. */
  shape: string;
  ball: { cx: number; cy: number; r: number };
}

const DRAWINGS: Record<AppIconName, Drawing> = {
  mail: { shape: 'M1 4L12 15L23 4V21H1Z', ball: { cx: 12, cy: 7.6, r: 4.2 } },
  calendar: {
    shape: 'M5.5 1H8.5V4H15.5V1H18.5V4H22.5V8.4H1.5V4H5.5ZM1.5 10.2H22.5V22.5H1.5Z',
    ball: { cx: 12, cy: 16.35, r: 4.2 },
  },
  notes: {
    shape: 'M2 1H12L21 10V23H2ZM6 12.5V14.5H17V12.5ZM6 17V19H13V17Z',
    ball: { cx: 19.6, cy: 3.8, r: 3.5 },
  },
  tasks: {
    shape: 'M10 2H23V6H10ZM10 10H23V14H10ZM10 18H23V22H10ZM1.2 9.2H6.8V14.8H1.2ZM1.2 17.2H6.8V22.8H1.2Z',
    ball: { cx: 4, cy: 4, r: 3.3 },
  },
  people: { shape: 'M1 23A11 10.2 0 0 1 23 23Z', ball: { cx: 12, cy: 6, r: 5.2 } },
};

export function AppIcon({ name, size, className = '' }: { name: AppIconName; size: number; className?: string }) {
  const { shape, ball } = DRAWINGS[name];
  return (
    <svg className={`app-icon ${className}`.trim()} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={shape} />
      <circle className="app-icon-ball" {...ball} />
    </svg>
  );
}
