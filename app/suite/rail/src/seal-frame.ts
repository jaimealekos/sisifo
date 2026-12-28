// El sello de Sísifo y su título, sin DOM: geometría y valor de cada pieza en un instante. Lo pintan el
// lomo y «Acerca de» (`SealMark.tsx`), y de aquí sale el letrero animado del README
// (`suite/rail/tools/export-wordmark.mjs`).

import { SCENE_RIDGE, STARS, letterProgress, sealSceneAt, starCount, type Point, type Robe } from './seal-scene.ts';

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
export const SEAL_SIZE = 714;
export const SEAL_GAP = 190;

// El sello: un disco de 100 × 100 partido por el perfil del monte. Con el puntero encima, la franja
// se cierra y el monte se estira hasta `SCENE_RIDGE`; los perfiles se recortan con el disco.
const SKY_EDGE: readonly Point[] = [
  { x: -9.09, y: 85.46 }, { x: 40.14, y: 25.52 }, { x: 58.32, y: 49.76 }, { x: 70.13, y: 36.96 }, { x: 111.06, y: 85.42 },
];
const MOUNTAIN_EDGE: readonly Point[] = [
  { x: -2.91, y: 90.54 }, { x: 39.86, y: 38.48 }, { x: 57.68, y: 62.24 }, { x: 69.87, y: 49.04 }, { x: 104.94, y: 90.58 },
];
/** Piedra tallada, no una bola: las facetas dejan ver que rueda. */
export const STONE = 'M9 -.7 6 6.4 -.5 8.9 -6.7 6.2 -9.1 -1 -5.5 -7.1 1.2 -9 6.7 -6Z';
export const DUST: readonly { x: number; y: number }[] = [{ x: -9, y: -5 }, { x: -5, y: -10 }, { x: 4, y: -11 }, { x: 10, y: -6 }];

export const HOVER_SCALE = 1.36;
const DAY_SKY_OPACITY = 0.36;
const NIGHT_SKY_OPACITY = 0.05;
const UNREACHED_LETTER_OPACITY = 0.36;
/** Lo que se aparta cada letra al paso de la piedra (unidades del título; 44 = 2 px). */
const LETTER_GIVE = 44;

/** Facetas de la piedra. */
export const STONE_FACETS = 'M-5.5 -7.1 -.6 -1.4 6 6.4M-.6 -1.4 6.7 -6';

const n = (value: number): string => value.toFixed(2);

/** Trazo entre un perfil del sello y el de la escena, cerrado por arriba (cielo) o por abajo (monte). */
function ridgePath(edge: readonly Point[], presence: number, closing: string): string {
  const points = edge.map((from, index) => {
    const to = SCENE_RIDGE[index]!;
    return `${n(from.x + (to.x - from.x) * presence)} ${n(from.y + (to.y - from.y) * presence)}`;
  });
  return `M${points.join('L')}${closing}`;
}
const skyPath = (presence: number): string => ridgePath(SKY_EDGE, presence, 'V-10H-10Z');
const mountainPath = (presence: number): string => ridgePath(MOUNTAIN_EDGE, presence, 'V110H-10Z');

const at = (point: Point): string => `${n(point.x)} ${n(point.y)}`;

/** Contorno cerrado del manto: del cuello al bajo por la espalda y de vuelta por el frente. */
function robePath({ collar, drape, fall, hem, sag }: Robe): string {
  return (
    `M${at(collar[0])}Q${at(drape[0])} ${at(fall[0])}L${at(hem[0])}` +
    `Q${at(sag)} ${at(hem[1])}L${at(fall[1])}Q${at(drape[1])} ${at(collar[1])}Z`
  );
}

/** Pierna que asoma bajo el manto y pie, que apunta hacia donde anda. */
const footPath = (foot: Point): string => `M${n(foot.x - 0.2)} ${n(foot.y - 3.5)}L${n(foot.x)} ${n(foot.y - 0.7)}h1.7`;

type Attributes = Readonly<Record<string, string>>;

/** Atributos SVG de cada pieza en un instante; las listas van en el orden del dibujo. */
export interface SealFrame {
  parts: Readonly<Record<string, Attributes>>;
  stars: readonly Attributes[];
  grains: readonly Attributes[];
  letters: readonly Attributes[];
}

/** El instante `elapsed` con la escena a medio entrar o salir (`presence`, de 0 a 1). */
export function sealFrame(elapsed: number, presence: number): SealFrame {
  const scene = sealSceneAt(elapsed);
  const night = scene.night * presence;
  const skyOpacity = DAY_SKY_OPACITY + (NIGHT_SKY_OPACITY - DAY_SKY_OPACITY) * scene.night;
  const { stone, dust } = scene;
  const { shoulder, hand, feet, robe, head } = scene.walker;
  const lit = starCount(elapsed);

  return {
    parts: {
      seal: { transform: `translate(50 50) scale(${n(1 + (HOVER_SCALE - 1) * presence)}) translate(-50 -50)` },
      scene: { opacity: n(presence) },
      sky: { opacity: n(1 - (1 - skyOpacity) * presence), d: skyPath(presence) },
      mountain: { d: mountainPath(presence) },
      rim: { opacity: n(presence * 0.5) },
      stone: { transform: `translate(${n(stone.x)} ${n(stone.y)}) rotate(${n(stone.rotation)})` },
      feet: { d: feet.map(footPath).join('') },
      arm: { d: `M${at(shoulder)}L${at(hand)}` },
      robe: { d: robePath(robe) },
      fold: { d: `M${at(robe.fold[0])}L${at(robe.fold[1])}` },
      head: { cx: n(head.x), cy: n(head.y) },
      dust: { opacity: n(1 - dust.age) },
    },
    stars: STARS.map((_, index) => {
      const twinkle = 0.7 + 0.3 * Math.sin(elapsed / 420 + index * 2.1);
      return { opacity: index < lit ? n(night * twinkle) : '0' };
    }),
    grains: DUST.map((from) => ({
      cx: n(dust.x + from.x * (0.6 + dust.age * 0.8)),
      cy: n(dust.y - 1 + from.y * dust.age),
    })),
    letters: LETTERS.map((_, index) => {
      const passed = letterProgress(scene.climb, index, LETTERS.length);
      const opacity = UNREACHED_LETTER_OPACITY + (1 - UNREACHED_LETTER_OPACITY) * passed;
      return {
        opacity: n(1 - (1 - opacity) * presence),
        transform: `translate(0 ${n(-Math.sin(passed * Math.PI) * LETTER_GIVE * presence)})`,
      };
    }),
  };
}
