// Letrero animado del README: `docs/assets/wordmark.svg` (día) y `wordmark-dark.svg` (noche).
// Uso, desde `suite/rail`: `node tools/export-wordmark.mjs <carpeta de salida>`.
//
// Una imagen no recibe el puntero, así que la escena del sello va muestreada en `@keyframes`: una
// vuelta y una pausa del doble. Insertado en otra página, `--wordmark-start` y `--wordmark-repeat`
// cambian la espera inicial y las pasadas.

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DUST, LETTERS, NAME_WIDTH, SEAL_GAP, SEAL_SIZE, STONE, STONE_FACETS, sealFrame } from '../src/seal-frame.ts';
import { LAP_MS, STARS } from '../src/seal-scene.ts';

const CYCLE_MS = LAP_MS * 3;
const SAMPLE_MS = 100;
const ENTER_MS = 500;
const LEAVE_MS = 700;
/** Crecimiento del sello: el disco no puede salirse del lienzo ni tocar la primera letra. */
const SCALE = 1.15;

const THEMES = {
  'wordmark.svg': { ink: '#27231d', accent: '#1f4f73', ground: '#ffffff' },
  'wordmark-dark.svg': { ink: '#e2e2e2', accent: '#6e5ee3', ground: '#0d1117' },
};

const smooth = (value) => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};

function sampleScene() {
  const samples = [];
  for (let time = 0; time <= LAP_MS; time += SAMPLE_MS) {
    const presence = smooth(Math.min(time / ENTER_MS, (LAP_MS - time) / LEAVE_MS));
    // El último instante pertenece aún a esta vuelta: el siguiente vuelve al pie del monte.
    samples.push({ time, presence, frame: sealFrame(Math.min(time, LAP_MS - 1), presence) });
  }
  return samples;
}

/** Atributos SVG de una pieza como declaraciones CSS. */
function declarations(attributes) {
  return Object.entries(attributes).map(([name, value]) => {
    if (name === 'd') return `d:path("${value}")`;
    if (name === 'cx' || name === 'cy') return `${name}:${value}px`;
    if (name === 'transform') {
      const css = value
        .replace(/translate\((\S+) (\S+)\)/g, 'translate($1px,$2px)')
        .replace(/rotate\((\S+)\)/g, 'rotate($1deg)');
      return `transform:${css}`;
    }
    return `${name}:${value}`;
  }).join(';');
}

/** `@keyframes` de una pieza, sin los fotogramas iguales a sus dos vecinos. */
function keyframes(name, samples, read) {
  const steps = samples.map((sample) => ({ time: sample.time, css: declarations(read(sample)) }));
  steps.push({ time: CYCLE_MS, css: steps[0].css });
  const kept = steps.filter(({ css }, index) => css !== steps[index - 1]?.css || css !== steps[index + 1]?.css);
  const body = kept.map(({ time, css }) => `${Number(((time / CYCLE_MS) * 100).toFixed(3))}%{${css}}`).join('');
  return `@keyframes sisifo-${name}{${body}}`;
}

const sealTransform = (presence) => ({
  transform: `translate(0 50) scale(${(1 + (SCALE - 1) * presence).toFixed(3)}) translate(0 -50)`,
});

function wordmark({ ink, accent, ground }) {
  const samples = sampleScene();
  const rest = samples[0].frame;
  const rules = [keyframes('seal', samples, ({ presence }) => sealTransform(presence))];
  /** Clase de una pieza animada, con sus fotogramas ya apuntados. */
  const animated = (name, read) => {
    rules.push(keyframes(name, samples, read));
    return `class="sisifo-move" style="animation-name:sisifo-${name}"`;
  };
  const part = (name) => animated(name, ({ frame }) => frame.parts[name]);
  const attributes = (values) => Object.entries(values).map(([name, value]) => `${name}="${value}"`).join(' ');

  const stars = STARS.slice(0, rest.stars.filter((_, i) => samples.some(({ frame }) => frame.stars[i].opacity !== '0')).length)
    .map((star, i) => `<circle ${animated(`star-${i}`, ({ frame }) => frame.stars[i])} cx="${star.x}" cy="${star.y}" r="${i % 3 === 0 ? 1.9 : 1.4}" opacity="0"/>`);
  const grains = DUST.map((_, i) => `<circle ${animated(`grain-${i}`, ({ frame }) => frame.grains[i])} r="1.3" ${attributes(rest.grains[i])}/>`);
  const letters = LETTERS.map((d, i) => `<path ${animated(`letter-${i}`, ({ frame }) => frame.letters[i])} d="${d}"/>`);
  const line = `stroke="${ink}" stroke-linecap="round"`;
  const width = SEAL_SIZE + SEAL_GAP + NAME_WIDTH;

  const drawing = `<g transform="translate(0 ${-SEAL_SIZE}) scale(${SEAL_SIZE / 100})">
<g class="sisifo-move" style="animation-name:sisifo-seal">
<clipPath id="sisifo-disc"><circle cx="50" cy="50" r="50"/></clipPath>
<g clip-path="url(#sisifo-disc)">
<path ${part('sky')} d="${rest.parts.sky.d}"/>
<path ${part('mountain')} d="${rest.parts.mountain.d}"/>
</g>
<g ${part('scene')} clip-path="url(#sisifo-disc)" opacity="0">
${stars.join('\n')}
<g ${part('dust')} opacity="0">${grains.join('')}</g>
<path ${part('feet')} d="${rest.parts.feet.d}" fill="none" ${line} stroke-width="1.6" stroke-linejoin="round"/>
<path ${part('arm')} d="${rest.parts.arm.d}" ${line} stroke-width="2.4"/>
<path ${part('robe')} d="${rest.parts.robe.d}" stroke="${ink}" stroke-width=".6" stroke-linejoin="round"/>
<path ${part('fold')} d="${rest.parts.fold.d}" stroke="${ground}" stroke-width=".6" stroke-linecap="round"/>
<circle ${part('head')} ${attributes(rest.parts.head)} r="2.35"/>
<g ${part('stone')} transform="${rest.parts.stone.transform}">
<path d="${STONE}" fill="${accent}" stroke="${ground}" stroke-width="2.4" stroke-linejoin="round" paint-order="stroke"/>
<path d="${STONE_FACETS}" fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width=".9" stroke-linejoin="round"/>
</g>
</g>
<circle ${part('rim')} cx="50" cy="50" r="49.2" fill="none" stroke="${ink}" stroke-width="1.6" opacity="0"/>
</g>
</g>
<g transform="translate(${SEAL_SIZE + SEAL_GAP} 0)">
${letters.join('\n')}
</g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -1000 ${width} 1300" width="${width}" height="1300" fill="${ink}" role="img" aria-label="Sísifo">
<style>
.sisifo-move{animation:${CYCLE_MS / 1000}s linear var(--wordmark-start,1000ms) var(--wordmark-repeat,infinite) both}
${rules.join('\n')}
@media (prefers-reduced-motion:reduce){.sisifo-move{animation:none}}
@supports not (d:path("M0 0")){.sisifo-move{animation:none}}
</style>
${drawing}
</svg>
`;
}

const target = process.argv[2];
if (target === undefined) {
  console.error('Uso: node tools/export-wordmark.mjs <carpeta de salida>');
  process.exit(2);
}
for (const [file, theme] of Object.entries(THEMES)) writeFileSync(path.join(target, file), wordmark(theme));
