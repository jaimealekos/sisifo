import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LAP_MS, SCENE_RIDGE, STARS, STONE_RADIUS, SUMMIT_MS, letterProgress, sealSceneAt, starCount, type Point, type WalkerPose,
} from '../src/seal-scene.ts';

const samples = Array.from({ length: 1101 }, (_, index) => (index / 1100) * LAP_MS);

const fromCentre = (point: { x: number; y: number }): number => Math.hypot(point.x - 50, point.y - 50);

const walkerPoints = ({ head, shoulder, hand, feet, robe }: WalkerPose): Point[] => [
  head, shoulder, hand, ...feet, ...robe.collar, ...robe.drape, ...robe.fall, ...robe.hem, robe.sag, ...robe.fold,
];

test('escena: la piedra corona la cima y cae por la derecha, y él va detrás', () => {
  const peak = SCENE_RIDGE[1]!;
  assert.equal(sealSceneAt(SUMMIT_MS).climb, 1);
  assert.ok(Math.abs(sealSceneAt(SUMMIT_MS).stone.x - peak.x) < 2);
  assert.ok(sealSceneAt(SUMMIT_MS).walker.head.x < peak.x);
  const after = samples.filter((time) => time > LAP_MS * 0.58 && time < LAP_MS).map(sealSceneAt);
  assert.ok(after.every(({ stone, walker }) => stone.x > peak.x && walker.head.x < stone.x));
  assert.ok(after.at(-1)!.walker.head.x > peak.x);
});

test('escena: el paso de la derecha a la izquierda queda fuera del disco', () => {
  for (const [time, side] of [[0, -1], [LAP_MS - 1, 1]] as const) {
    const { stone, walker } = sealSceneAt(time);
    assert.ok(fromCentre(stone) > 50 + STONE_RADIUS && Math.sign(stone.x - 50) === side);
    for (const point of walkerPoints(walker)) {
      assert.ok(fromCentre(point) > 53 && Math.sign(point.x - 50) === side, `se ve en ${time} ms`);
    }
  }
});

test('escena: subir cuesta; la piedra cede algo entre empujones', () => {
  const climbs = samples.filter((time) => time < LAP_MS * 0.5).map((time) => sealSceneAt(time).climb);
  assert.ok(climbs.some((climb, index) => index > 0 && climb < climbs[index - 1]!));
  assert.ok(climbs.every((climb) => climb >= 0 && climb <= 1));
});

test('escena: ninguna pieza da saltos dentro de una vuelta', () => {
  const points = (time: number) => {
    const { stone, walker } = sealSceneAt(time);
    return [stone, ...walkerPoints(walker)];
  };
  for (const time of samples.filter((sample) => sample < LAP_MS - 10)) {
    const now = points(time);
    points(time + 10).forEach((point, index) => {
      const moved = Math.hypot(point.x - now[index]!.x, point.y - now[index]!.y);
      assert.ok(moved < 2, `pieza ${index} salta ${moved.toFixed(2)} en ${time.toFixed(0)} ms`);
    });
  }
});

test('escena: la piedra nunca le tapa la cabeza', () => {
  const headRadius = 2.35;
  // Vértice más saliente de la piedra y medio trazo del borde que la recorta.
  const visibleStone = 9.2 + 1.2;
  for (const time of samples.filter((sample) => sample < LAP_MS)) {
    const { stone, walker } = sealSceneAt(time);
    const gap = Math.hypot(stone.x - walker.head.x, stone.y - walker.head.y) - visibleStone - headRadius;
    assert.ok(gap > 0, `tapada en ${time.toFixed(0)} ms`);
  }
});

test('escena: al subir la mano llega a la piedra; al bajar se recoge en el manto', () => {
  const up = sealSceneAt(LAP_MS * 0.3);
  assert.ok(Math.abs(Math.hypot(up.stone.x - up.walker.hand.x, up.stone.y - up.walker.hand.y) - STONE_RADIUS) < 0.01);
  const down = sealSceneAt(LAP_MS * 0.8).walker;
  assert.deepEqual(down.hand, down.shoulder);
});

test('escena: sube de día y baja de noche', () => {
  assert.equal(sealSceneAt(LAP_MS * 0.3).night, 0);
  assert.equal(sealSceneAt(LAP_MS * 0.8).night, 1);
});

test('estrellas: una más por vuelta, hasta llenar el cielo', () => {
  assert.equal(starCount(LAP_MS) - starCount(0), 1);
  assert.equal(starCount(LAP_MS * 100), STARS.length);
});

test('letras: la piedra las pasa en orden y en la cima están todas', () => {
  assert.equal(letterProgress(0.5, 0, 6), 1);
  assert.equal(letterProgress(0.5, 5, 6), 0);
  assert.equal(letterProgress(1, 5, 6), 1);
});
