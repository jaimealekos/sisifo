import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BAR, BAR_WIDTH, DISC, LAP_MS, REST_MS, logoFrame, nextRest, poseAt, type Board } from '../src/logo-motion.ts';

const STEP_MS = 5;
const TOLERANCE = 1e-6;

/** Centro de la bola en el marco, a partir del giro de la cuesta. */
function ballCenter(board: Board, elapsed: number): { x: number; y: number } {
  const { rotation, ball } = logoFrame(board, elapsed);
  const angle = (rotation * Math.PI) / 180;
  return {
    x: board.pivot.x + ball * Math.cos(angle) + board.ballRadius * Math.sin(angle),
    y: board.pivot.y + ball * Math.sin(angle) - board.ballRadius * Math.cos(angle),
  };
}

function lap(): number[] {
  return Array.from({ length: LAP_MS / STEP_MS }, (_, index) => index * STEP_MS);
}

test('barra: la bola toca los dos bordes y nunca se sale', () => {
  const xs = lap().map((time) => ballCenter(BAR, time).x);
  assert.ok(Math.abs(Math.min(...xs) - BAR.ballRadius) < TOLERANCE);
  assert.ok(Math.abs(Math.max(...xs) - (BAR_WIDTH - BAR.ballRadius)) < TOLERANCE);
});

test('barra: la bola nunca se corta por arriba', () => {
  for (const time of lap()) assert.ok(ballCenter(BAR, time).y >= BAR.ballRadius, `${time} ms`);
});

test('disco: la bola toca la circunferencia y nunca se sale', () => {
  const reach = lap().map((time) => {
    const { x, y } = ballCenter(DISC, time);
    return Math.hypot(x - 50, y - 50) + DISC.ballRadius;
  });
  assert.ok(Math.abs(Math.max(...reach) - 50) < TOLERANCE);
});

test('tras llegar al borde, la bola se separa y vuelve a tocarlo', () => {
  const ats = lap().slice(0, LAP_MS / STEP_MS / 2).map((time) => poseAt(time).at);
  const first = ats.findIndex((at) => at > 1 - TOLERANCE);
  const later = ats.slice(first);
  assert.ok(Math.min(...later) < 0.6);
  assert.ok(Math.abs(later.at(-1)! - 1) < TOLERANCE);
});

test('el movimiento no da saltos, tampoco al cambiar de vuelta', () => {
  for (const time of lap()) {
    const from = poseAt(time);
    const to = poseAt(time + STEP_MS);
    assert.ok(Math.abs(to.tilt - from.tilt) < 0.02 && Math.abs(to.at - from.at) < 0.05, `${time} ms`);
  }
});

test('nextRest: el reposo siguiente, con la bola parada', () => {
  assert.equal(nextRest(0), REST_MS);
  assert.equal(nextRest(REST_MS), REST_MS);
  assert.equal(nextRest(REST_MS + 1), REST_MS + LAP_MS / 2);
  assert.ok(Math.abs(poseAt(REST_MS + 1).at - poseAt(REST_MS - 1).at) < 1e-4);
  assert.ok(Math.abs(poseAt(REST_MS).at + poseAt(REST_MS + LAP_MS / 2).at) < TOLERANCE);
});
