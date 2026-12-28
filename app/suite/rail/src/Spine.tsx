// Cartel de la barra (diseño §2.9): la cuesta la cruza entera y la bola rueda de borde a borde; debajo,
// en el mismo bloque, el título girado como en el lomo de un libro. Al pulsarlo se abre «Acerca de».

import { useRef } from 'react';
import { BAR, BAR_WIDTH, CAP_HEIGHT } from './logo-motion.ts';
import { Slope, TitleLetters, useLogoAnimation } from './LogoMark.tsx';
import { t } from './i18n/index.ts';

/** Alto del cartel con el título; sin él (barra baja) solo se ve la cuesta: `suite.css`. */
const POSTER_HEIGHT = 184;
/** Alto de las mayúsculas del título girado, su línea base y su arranque, por abajo. */
const NAME = { cap: 30, x: 43, y: 176 };

export function Spine({ onAbout }: { onAbout: () => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const { onPointerEnter, onPointerLeave, playLap } = useLogoAnimation(ref, BAR);

  return (
    <div className="rail-spine">
      <button
        type="button"
        className="rail-spine-btn"
        aria-label={t('Acerca de Sísifo')}
        aria-haspopup="dialog"
        onClick={onAbout}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) playLap();
        }}
      >
        <svg ref={ref} className="rail-spine-art" width={BAR_WIDTH} height={POSTER_HEIGHT} aria-hidden="true">
          <Slope board={BAR} />
          <g className="rail-spine-name" transform={`translate(${NAME.x} ${NAME.y}) rotate(-90) scale(${NAME.cap / CAP_HEIGHT})`}>
            <TitleLetters />
          </g>
        </svg>
      </button>
    </div>
  );
}
