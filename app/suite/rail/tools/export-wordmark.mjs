// Letrero animado del README: `docs/assets/wordmark.svg` (día) y `wordmark-dark.svg` (noche).
// Uso, desde `suite/rail`: `node tools/export-wordmark.mjs <carpeta de salida>`.
//
// Una imagen no recibe el puntero, así que el movimiento va muestreado en `@keyframes`: una vuelta y
// una pausa del doble. Insertado en otra página, `--wordmark-start` y `--wordmark-repeat` cambian la
// espera inicial y las pasadas.

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { CAP_HEIGHT, DISC, DISC_GAP, LAP_MS, LETTERS, NAME_WIDTH, REST_MS, logoFrame } from '../src/logo-motion.ts';

const CYCLE_MS = LAP_MS * 3;
const SAMPLE_MS = 50;

const THEMES = {
  'wordmark.svg': { ink: '#27231d', sky: '#d9ceb4', ball: '#d63a20' },
  'wordmark-dark.svg': { ink: '#e2e2e2', sky: '#4a4844', ball: '#e8573a' },
};

/** `@keyframes` de una pieza a lo largo de una vuelta, sin los fotogramas iguales a sus dos vecinos. */
function keyframes(name, transformOf) {
  const steps = [];
  for (let time = 0; time <= LAP_MS; time += SAMPLE_MS) steps.push({ time, css: transformOf(logoFrame(DISC, REST_MS + time)) });
  steps.push({ time: CYCLE_MS, css: steps[0].css });
  const kept = steps.filter(({ css }, index) => css !== steps[index - 1]?.css || css !== steps[index + 1]?.css);
  const body = kept.map(({ time, css }) => `${Number(((time / CYCLE_MS) * 100).toFixed(3))}%{transform:${css}}`).join('');
  return `@keyframes sisifo-${name}{${body}}`;
}

function wordmark({ ink, sky, ball }) {
  const rest = logoFrame(DISC, REST_MS);
  const width = CAP_HEIGHT + DISC_GAP + NAME_WIDTH;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -1000 ${width} 1300" width="${width}" height="1300" fill="${ink}" role="img" aria-label="Sísifo">
<style>
.sisifo-move{animation:${CYCLE_MS / 1000}s linear var(--wordmark-start,1000ms) var(--wordmark-repeat,infinite) both}
${keyframes('slope', ({ rotation }) => `rotate(${rotation.toFixed(2)}deg)`)}
${keyframes('ball', (frame) => `translate(${frame.ball.toFixed(2)}px,0px)`)}
@media (prefers-reduced-motion:reduce){.sisifo-move{animation:none}}
</style>
<g transform="translate(0 ${-CAP_HEIGHT}) scale(${CAP_HEIGHT / 100})">
<clipPath id="sisifo-disc"><circle cx="50" cy="50" r="50"/></clipPath>
<g clip-path="url(#sisifo-disc)">
<rect width="100" height="100" fill="${sky}"/>
<g transform="translate(${DISC.pivot.x} ${DISC.pivot.y})">
<g class="sisifo-move" style="animation-name:sisifo-slope" transform="rotate(${rest.rotation.toFixed(2)})">
<rect x="-100" width="200" height="100"/>
<circle class="sisifo-move" style="animation-name:sisifo-ball" transform="translate(${rest.ball.toFixed(2)} 0)" cy="${-DISC.ballRadius}" r="${DISC.ballRadius}" fill="${ball}"/>
</g>
</g>
</g>
</g>
<g transform="translate(${CAP_HEIGHT + DISC_GAP} 0)">
${LETTERS.map((d) => `<path d="${d}"/>`).join('\n')}
</g>
</svg>
`;
}

const target = process.argv[2];
if (target === undefined) {
  console.error('Uso: node tools/export-wordmark.mjs <carpeta de salida>');
  process.exit(2);
}
for (const [file, theme] of Object.entries(THEMES)) writeFileSync(path.join(target, file), wordmark(theme));
