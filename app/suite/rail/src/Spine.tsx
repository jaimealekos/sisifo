// Lomo de Sísifo (diseño §2.9): el sello, derecho, y el título girado como en el lomo de un libro
// (la parte alta de las letras, a la izquierda). Con el puntero en el sello se representa el mito;
// al pulsarlo se abre «Acerca de».

import { useRef } from 'react';
import { NAME_WIDTH, SEAL_GAP, SEAL_SIZE } from './seal-frame.ts';
import { Seal, TitleLetters, useSealAnimation } from './SealMark.tsx';
import { t } from './i18n/index.ts';

const SPINE_LENGTH = SEAL_SIZE + SEAL_GAP + NAME_WIDTH;

export function Spine({ onAbout }: { onAbout: () => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const playLap = useSealAnimation(ref);

  return (
    <div className="rail-spine">
      <button
        type="button"
        className="rail-spine-btn"
        aria-label={t('Acerca de Sísifo')}
        aria-haspopup="dialog"
        onClick={onAbout}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) playLap();
        }}
      >
        <svg ref={ref} className="rail-spine-art" viewBox={`0 0 ${SEAL_SIZE} ${SPINE_LENGTH}`} aria-hidden="true" fill="currentColor">
          <g transform={`translate(${SEAL_SIZE} ${NAME_WIDTH}) rotate(-90)`}>
            <TitleLetters />
          </g>
          <g transform={`translate(0 ${NAME_WIDTH + SEAL_GAP}) scale(${SEAL_SIZE / 100})`}>
            <Seal />
          </g>
        </svg>
      </button>
    </div>
  );
}
