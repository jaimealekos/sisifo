// Escena del sello de Sísifo (diseño §2.9): función pura del tiempo, sin DOM.
// Unidades: el sello es un disco de 100 × 100; la y crece hacia abajo.
//
// Una vuelta: entra por la izquierda empujando la piedra, un instante en la cima, la piedra cae por
// la derecha y él baja detrás, de noche, sin peso y sin prisa, hasta salir del disco. La vuelta
// siguiente empieza otra vez por la izquierda, con una estrella más en el cielo.

export interface Point {
  x: number;
  y: number;
}

/** Caminante con manto: cabeza, una sola masa de tela, un brazo y los pies. */
export interface WalkerPose {
  head: Point;
  /** El brazo sale del manto para empujar; recogido, la mano coincide con el hombro. */
  shoulder: Point;
  hand: Point;
  feet: readonly [Point, Point];
  robe: Robe;
}

/** Contorno del manto; en cada par, primero la espalda y luego el frente. */
export interface Robe {
  collar: readonly [Point, Point];
  /** Hacia donde se comba la tela en los hombros. */
  drape: readonly [Point, Point];
  /** Donde la tela deja los hombros y cae recta hasta el bajo. */
  fall: readonly [Point, Point];
  hem: readonly [Point, Point];
  /** Hacia donde se comba el bajo. */
  sag: Point;
  /** Pliegue, del pecho al bajo. */
  fold: readonly [Point, Point];
}

export interface SealScene {
  stone: Point & { rotation: number };
  walker: WalkerPose;
  /** 0 de día, 1 de noche cerrada. */
  night: number;
  /** Lo conseguido: 0 al empezar a subir, 1 en la cima, y de vuelta a 0 mientras la piedra cae. */
  climb: number;
  /** Polvo del primer bote en la caída; `age`: 0 recién levantado, 1 disipado o sin polvo. */
  dust: Point & { age: number };
}

/** Duración de una vuelta. */
export const LAP_MS = 12_000;
/** Instante de la cima: es la imagen fija para quien pide menos movimiento. */
export const SUMMIT_MS = LAP_MS * 0.53;
export const STONE_RADIUS = 9;

/** Estrellas en orden de aparición; las primeras ya están en la primera noche. */
export const STARS: readonly Point[] = [
  { x: 60, y: 13 }, { x: 25, y: 33 }, { x: 84, y: 33 },
  { x: 41, y: 24 }, { x: 73, y: 22 }, { x: 13, y: 45 },
  { x: 54, y: 30 }, { x: 38, y: 9 }, { x: 26, y: 47 },
];
const FIRST_NIGHT_STARS = 3;

/** Perfil del monte durante la escena: cuesta larga a la izquierda y bajada a la derecha. */
export const SCENE_RIDGE: readonly Point[] = [
  { x: -10, y: 78.25 }, { x: 60, y: 37 }, { x: 74, y: 48 }, { x: 88, y: 60 }, { x: 110, y: 81 },
];
const PEAK_INDEX = 1;

// Las posiciones se miden sobre el perfil desde la cumbre: negativas al subir, positivas al bajar.
// Los dos extremos quedan fuera del disco, donde el salto de derecha a izquierda no se ve.
const STONE_START = -79;
const EXIT = 64;
/** Distancia a la que él pisa, por detrás de la piedra: con menos, la piedra le tapa la cabeza. */
const WALKER_GAP = 27.2;
/** Media cuerda con la que se redondea la cumbre al paso de la piedra. */
const CREST_REACH = 5;

// Momentos de la vuelta, en fracción de `LAP_MS`.
const CLIMB_END = 0.5;
const FALL_START = 0.57;
const FALL_END = 0.7;
const FOLLOW_START = 0.64;
const PUSHES = 7;
/** Lo que cada empujón gana de más y después pierde, en fracción de empujón. */
const SLIP = 0.28;

/** Inclinación del cuerpo al empujar, en radianes. */
const PUSH_LEAN = 0.5;
/** Inclinación al andar, casi erguido. */
const WALK_LEAN = 0.04;
/** Alto de la cadera al andar y al empujar, con las rodillas dobladas. */
const HIP_HEIGHT = 9.1;
const PUSH_HIP_HEIGHT = 7.7;
const TORSO = 9.4;
const NECK_TO_HEAD = 2.7;
const STEP_LENGTH = 7;
/** Lo que cada pie se adelanta, se levanta y, al empujar, se retrasa. */
const STRIDE = 2.6;
const FOOT_LIFT = 1.3;
const PUSH_FOOT_BACK = 2.4;
/** Vaivén del bajo del manto con el paso. */
const HEM_SWAY = 0.9;
/** Botes de la piedra al caer. */
const BOUNCES = 4;
const BOUNCE_HEIGHT = 5;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smooth(from: number, to: number, value: number): number {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Subida a empujones: avanza, cede un poco y se afianza. El último no cede: es la cima. */
function climbProgress(phase: number): number {
  const scaled = clamp01(phase) * PUSHES;
  const push = Math.min(PUSHES - 1, Math.floor(scaled));
  const local = scaled - push;
  const slip = push === PUSHES - 1 ? 0 : SLIP;
  return (push + (1 + slip) * smooth(0, 0.62, local) - slip * smooth(0.66, 1, local)) / PUSHES;
}

/** Punto del perfil a `distance` de la cumbre; más allá de los extremos sigue recto. */
function groundAt(distance: number): Point {
  const step = distance < 0 ? -1 : 1;
  let index = PEAK_INDEX;
  let left = Math.abs(distance);
  for (;;) {
    const from = SCENE_RIDGE[index]!;
    const to = SCENE_RIDGE[index + step]!;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (left <= length || SCENE_RIDGE[index + 2 * step] === undefined) {
      return { x: mix(from.x, to.x, left / length), y: mix(from.y, to.y, left / length) };
    }
    left -= length;
    index += step;
  }
}

/** Avance de la caída, de 0 a 1: arranca despacio y se acelera. */
function fallProgress(lap: number): number {
  return clamp01((lap - FALL_START) / (FALL_END - FALL_START)) ** 2;
}

function placeStone(lap: number): SealScene['stone'] {
  const fall = fallProgress(lap);
  const distance = lap <= FALL_START ? mix(STONE_START, 0, climbProgress(lap / CLIMB_END)) : EXIT * fall;
  const before = groundAt(distance - CREST_REACH);
  const after = groundAt(distance + CREST_REACH);
  const chord = Math.hypot(after.x - before.x, after.y - before.y);
  const lift = STONE_RADIUS + Math.abs(Math.sin(fall * Math.PI * BOUNCES)) * BOUNCE_HEIGHT;
  const ground = groundAt(distance);
  return {
    x: ground.x + ((after.y - before.y) / chord) * lift,
    y: ground.y - ((after.x - before.x) / chord) * lift,
    rotation: (distance / STONE_RADIUS) * (180 / Math.PI),
  };
}

/** Polvo donde la piedra toca el suelo por primera vez al caer. */
function placeDust(lap: number): SealScene['dust'] {
  const hit = FALL_START + (FALL_END - FALL_START) * Math.sqrt(1 / BOUNCES);
  const ground = groundAt(EXIT / BOUNCES);
  return { ...ground, age: lap < hit ? 1 : clamp01((lap - hit) / 0.07) };
}

/** Distancia a la cumbre a la que pisa: tras la piedra al subir y, cuando ella ya ha caído, a su paso. */
function walkerDistance(lap: number): number {
  if (lap <= FOLLOW_START) return mix(STONE_START, 0, climbProgress(lap / CLIMB_END)) - WALKER_GAP;
  const following = (lap - FOLLOW_START) / (1 - FOLLOW_START);
  return mix(-WALKER_GAP, EXIT, following * mix(following, 1, smooth(0, 0.2, following)));
}

function offset(point: Point, x: number, y: number): Point {
  return { x: point.x + x, y: point.y + y };
}

function between(a: Point, b: Point, t: number): Point {
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) };
}

/** El manto (medidas del boceto, en unidades del sello): al empujar, la tela se tensa hacia atrás; al andar, cae recta y ondea. */
function placeRobe(ground: Point, onBody: (up: number, forward: number) => Point, pushing: number, sway: number): Robe {
  const hem = [
    offset(ground, -5.2 - 2.2 * pushing - sway, -3.1 + 1.6 * pushing),
    offset(ground, 3.7 - 1.6 * pushing + sway, -3.2),
  ] as const;
  const drape = [onBody(-1.5, -3), onBody(-1.5, 2.7)] as const;
  return {
    collar: [onBody(0.7, -1.1), onBody(0.7, 1.1)],
    drape,
    fall: [offset(between(drape[0], hem[0], 0.45), -0.5, 0), between(drape[1], hem[1], 0.4)],
    hem,
    sag: offset(ground, -1 - pushing, -2.2),
    fold: [onBody(-1.6, 1.6), offset(between(hem[0], hem[1], 0.42), 0, -1.2)],
  };
}

function placeWalker(lap: number, stone: Point): WalkerPose {
  const pushing = 1 - smooth(CLIMB_END, FALL_START, lap);
  const distance = walkerDistance(lap);
  const ground = groundAt(distance);

  // Parado junto a la cima, los pies se juntan y la tela se aquieta.
  const fromStop = Math.abs(distance + WALKER_GAP);
  const moving = smooth(0, STEP_LENGTH, fromStop);
  const phase = (distance / STEP_LENGTH) * Math.PI;
  const foot = (side: 1 | -1): Point => {
    const step = Math.sin(phase) * side * STRIDE * mix(0.35, 1, moving);
    const lift = Math.max(0, Math.cos(phase) * side) * FOOT_LIFT * moving;
    return offset(groundAt(distance + step - PUSH_FOOT_BACK * pushing), 0, -lift);
  };

  // Empujando, el cuerpo se vence hacia la ladera; siguiendo a la piedra, va erguido.
  const lean = mix(WALK_LEAN, PUSH_LEAN, pushing);
  const hip = offset(ground, 0, -mix(HIP_HEIGHT, PUSH_HIP_HEIGHT, pushing) - Math.abs(Math.cos(phase)) * 0.5 * moving);
  const neck = offset(hip, Math.sin(lean) * TORSO, -Math.cos(lean) * TORSO);
  /** Punto del cuerpo medido desde el cuello, a lo largo de su inclinación. */
  const onBody = (up: number, forward: number): Point =>
    offset(neck, Math.sin(lean) * up + Math.cos(lean) * forward, -Math.cos(lean) * up + Math.sin(lean) * forward);

  const shoulder = onBody(-1.8, 0.8);
  const toStone = Math.hypot(stone.x - shoulder.x, stone.y - shoulder.y);
  return {
    head: onBody(NECK_TO_HEAD, 0.5),
    shoulder,
    hand: between(shoulder, stone, (1 - STONE_RADIUS / toStone) * pushing),
    feet: [foot(1), foot(-1)],
    robe: placeRobe(ground, onBody, pushing, Math.sin(phase) * HEM_SWAY * moving),
  };
}

/** La escena en el instante `elapsedMs` desde que empezó la primera vuelta. */
export function sealSceneAt(elapsedMs: number): SealScene {
  const lap = (elapsedMs % LAP_MS) / LAP_MS;
  const stone = placeStone(lap);
  return {
    stone,
    walker: placeWalker(lap, stone),
    night: smooth(FALL_START + 0.02, FALL_END + 0.04, lap) * (1 - smooth(0.92, 1, lap)),
    climb: lap <= FALL_START ? climbProgress(lap / CLIMB_END) : 1 - fallProgress(lap),
    dust: placeDust(lap),
  };
}

/** Estrellas encendidas: una más por vuelta cumplida, hasta llenar el cielo. */
export function starCount(elapsedMs: number): number {
  return Math.min(STARS.length, FIRST_NIGHT_STARS + Math.floor(elapsedMs / LAP_MS));
}

/** Cuánto ha pasado la piedra por la letra `index` (0 sin tocar, 1 superada). */
export function letterProgress(climb: number, index: number, letters: number): number {
  return clamp01(climb * letters - index);
}
