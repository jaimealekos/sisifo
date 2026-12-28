// El logotipo de Sísifo, sin DOM: una cuesta y una bola. La bola sube a empujones, rebota contra el borde,
// la cuesta se vence hacia el otro lado y vuelta a empezar. Lo pintan la barra (`Spine.tsx`), «Acerca de»
// y el PIN (`LogoMark.tsx`) y el letrero animado del README (`tools/export-wordmark.mjs`).

// Título en Helvetica Neue Bold, exportado a trazos con `disegno/tools/export_title.py`:
// una entrada por letra de «Sísifo», con la línea base en y = 0 y 1000 unidades por em.
export const LETTERS: readonly string[] = [
  'M176 -237Q176 -170 220.5 -137.5Q265 -105 334 -105Q388 -105 430.5 -125Q473 -145 473 -194Q473 -244 433 -260.5Q393 -277 263 -311.5Q133 -346 90.5 -395Q48 -444 48 -515Q48 -618 128 -674.5Q208 -731 315 -731Q438 -731 519.5 -674.5Q601 -618 601 -501H449Q449 -560 410.5 -584.5Q372 -609 308 -609Q265 -609 232.5 -589.5Q200 -570 200 -528Q200 -482 246.5 -466.5Q293 -451 408 -421.5Q523 -392 574 -342.5Q625 -293 625 -212Q625 -110 548 -46.5Q471 17 328 17Q200 17 112 -48Q24 -113 24 -237Z',
  'M662 -517H804V0H662ZM757 -581H658L754 -723H911Z',
  'M981 -168Q981 -124 1012 -102.5Q1043 -81 1090 -81Q1127 -81 1155 -96.5Q1183 -112 1183 -147Q1183 -192 1064 -218Q945 -244 901.5 -273Q858 -302 858 -365Q858 -455 922.5 -493Q987 -531 1083 -531Q1179 -531 1241 -493Q1303 -455 1311 -366H1176Q1176 -404 1149 -420Q1122 -436 1079 -436Q1047 -436 1023.5 -426Q1000 -416 1000 -388Q1000 -355 1029 -345Q1058 -335 1148.5 -314Q1239 -293 1282 -262.5Q1325 -232 1325 -166Q1325 -71 1257.5 -28.5Q1190 14 1089 14Q986 14 916 -29.5Q846 -73 846 -168Z',
  'M1367 -517H1509V0H1367ZM1509 -597H1367V-714H1509Z',
  'M1607 -422H1522V-517H1607V-557Q1607 -628 1651 -671Q1695 -714 1780 -714Q1793 -714 1823.5 -712Q1854 -710 1855 -710V-604L1803 -607Q1749 -607 1749 -548V-517H1847V-422H1749V0H1607Z',
  'M2115 -531Q2238 -531 2310.5 -456.5Q2383 -382 2383 -258Q2383 -135 2309.5 -60.5Q2236 14 2115 14Q1993 14 1920.5 -60.5Q1848 -135 1848 -258Q1848 -382 1920.5 -456.5Q1993 -531 2115 -531ZM2115 -93Q2182 -93 2211.5 -140Q2241 -187 2241 -258Q2241 -330 2212 -377Q2183 -424 2115 -424Q2049 -424 2019.5 -376Q1990 -328 1990 -258Q1990 -187 2019 -140Q2048 -93 2115 -93Z',
];
export const NAME_WIDTH = 2421;
/** Alto de las mayúsculas del título; el disco del logotipo mide lo mismo. */
export const CAP_HEIGHT = 714;
export const DISC_GAP = 190;

/** Una vuelta: subida hacia la derecha y, con la cuesta vencida, subida hacia la izquierda. */
export const LAP_MS = 9500;
const HALF_MS = LAP_MS / 2;

// Reparto de media vuelta, en fracciones de ella.
const PUSHES = 4;
const CLIMB = { from: 0.1, to: 0.66 };
const TIP_OVER = { from: 0.7, to: 0.86 };
/** Rebotes contra el borde tras el último empujón: duración y separación (parte de medio recorrido). */
const REBOUNDS = [{ time: 0.1, height: 0.48 }, { time: 0.07, height: 0.18 }, { time: 0.04, height: 0.05 }];

/** Inclinación de la cuesta, en radianes: con la bola abajo y con la bola arriba. */
const TILT_LOW = 0.42;
const TILT_HIGH = 0.62;

/** Instante de reposo: la bola, parada tras el tercer empujón. Se repite, en espejo, cada media vuelta. */
export const REST_MS = HALF_MS * (CLIMB.from + ((CLIMB.to - CLIMB.from) * 3) / PUSHES);

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
const span = (value: number, { from, to }: { from: number; to: number }): number =>
  Math.min(1, Math.max(0, (value - from) / (to - from)));
const smooth = (share: number): number => share * share * (3 - 2 * share);

/** Parte de la subida ya hecha (0 a 1). El último empujón llega al borde con velocidad: por eso rebota. */
function climbed(half: number): number {
  const pushes = span(half, CLIMB) * PUSHES;
  const done = Math.min(PUSHES - 1, Math.floor(pushes));
  const share = pushes - done;
  return (done + (done === PUSHES - 1 ? share * share : smooth(share))) / PUSHES;
}

/** Separación del borde, de 0 a 1, durante los rebotes. */
function rebound(half: number): number {
  let from = CLIMB.to;
  for (const { time, height } of REBOUNDS) {
    if (half >= from && half < from + time) {
      const share = (half - from) / time;
      return height * 4 * share * (1 - share);
    }
    from += time;
  }
  return 0;
}

export interface LogoPose {
  /** Inclinación en radianes; positiva, la cuesta sube hacia la derecha. */
  tilt: number;
  /** Sitio de la bola: -1, tocando el borde izquierdo; 1, tocando el derecho. */
  at: number;
}

export function poseAt(elapsed: number): LogoPose {
  const halves = elapsed / HALF_MS;
  const side = Math.floor(halves) % 2 === 0 ? 1 : -1;
  const half = halves % 1;
  const climb = climbed(half);
  const tilt = mix(mix(TILT_LOW, TILT_HIGH, climb), -TILT_LOW, smooth(span(half, TIP_OVER)));
  return { tilt: side * tilt, at: side * (2 * climb - 1 - rebound(half)) };
}

/** Primer reposo a partir de `elapsed`. */
export function nextRest(elapsed: number): number {
  return REST_MS + Math.max(0, Math.ceil((elapsed - REST_MS) / HALF_MS)) * HALF_MS;
}

/** Marco en el que rueda la bola. */
export interface Board {
  /** Eje sobre el que bascula la cuesta. */
  pivot: { x: number; y: number };
  ballRadius: number;
  /** Sitio de la bola a lo largo de la cuesta, desde el eje, cuando toca el borde de ese lado. */
  contact: (tilt: number, side: 1 | -1) => number;
}

export const BAR_WIDTH = 56;
const BAR_BALL = 11;
/** La barra: los bordes son dos paredes verticales. */
export const BAR: Board = {
  pivot: { x: BAR_WIDTH / 2, y: 40 },
  ballRadius: BAR_BALL,
  contact: (tilt, side) => (side * (BAR_WIDTH / 2 - BAR_BALL) + BAR_BALL * Math.sin(tilt)) / Math.cos(tilt),
};

const DISC_RADIUS = 50;
const DISC_BALL = 13.5;
/** Lo que baja el eje de la cuesta desde el centro del disco. */
const DISC_DROP = 8;
/** El disco de 100 × 100: el borde es la circunferencia. */
export const DISC: Board = {
  pivot: { x: DISC_RADIUS, y: DISC_RADIUS + DISC_DROP },
  ballRadius: DISC_BALL,
  contact: (tilt, side) =>
    DISC_DROP * Math.sin(tilt) + side * Math.sqrt((DISC_RADIUS - DISC_BALL) ** 2 - (DISC_DROP * Math.cos(tilt) - DISC_BALL) ** 2),
};

export interface LogoFrame {
  /** Giro de la cuesta en grados, con el sentido de SVG. */
  rotation: number;
  /** Centro de la bola a lo largo de la cuesta. */
  ball: number;
}

export function logoFrame(board: Board, elapsed: number): LogoFrame {
  const { tilt, at } = poseAt(elapsed);
  return {
    rotation: (-tilt * 180) / Math.PI,
    ball: mix(board.contact(tilt, -1), board.contact(tilt, 1), (at + 1) / 2),
  };
}
