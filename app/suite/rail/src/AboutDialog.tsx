// «Acerca de Sísifo» (diseño §4): la ventana es el sello ampliado. Arriba, el cielo con el sello y el
// título en grande; debajo, el monte, una masa maciza con los textos escritos dentro.

import { useEffect, useRef } from 'react';
import { locale, Modal } from '@suite/ui';
import { AUTHOR, DESARROLLO_PROGRAMA, REPOSITORY_URL, SINOPSIS_PROGRAMA } from './program.ts';
import { NAME_WIDTH, SEAL_GAP, SEAL_SIZE } from './seal-frame.ts';
import { Seal, TitleLetters, useSealAnimation } from './SealMark.tsx';
import { t } from './i18n/index.ts';

/** De qué compilación es el programa (`versions.json`). */
export interface BuildInfo {
  builtAt: string | null;
  commit: string | null;
}

export interface AboutDialogProps {
  version: string;
  /** null si falta versions.json (compilación a mano). */
  build: BuildInfo | null;
  onOverlay: (on: boolean) => void;
  onClose: () => void;
}

const DIALOG_WIDTH = 680; // la sinopsis cabe en una línea

function str(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** Fecha y commit de versions.json (unknown); null si no tiene la forma esperada. */
export function parseBuild(raw: unknown): BuildInfo | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.repos)) return null;
  const repo = record.repos[0] as Record<string, unknown> | null | undefined;
  return { builtAt: str(record.builtAt), commit: str(repo?.commit) };
}

/** Fecha ISO de compilación → «10/10/2026» (hora local). */
export function formatBuiltAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
}

function buildLine(build: BuildInfo | null): string {
  if (build === null || build.builtAt === null) return t('Compilación sin identificar');
  const date = formatBuiltAt(build.builtAt);
  return build.commit === null ? t('Compilada el {date}', { date }) : t('Compilada el {date} ({commit})', { date, commit: build.commit });
}

/** El sello y el título en grande; al abrirse la ventana, él sube la piedra una vez. */
function AboutMark() {
  const ref = useRef<SVGSVGElement>(null);
  const playLap = useSealAnimation(ref);
  useEffect(() => playLap(), [playLap]);

  return (
    <svg
      ref={ref}
      className="about-mark"
      viewBox={`0 ${-SEAL_SIZE} ${SEAL_SIZE + SEAL_GAP + NAME_WIDTH} ${SEAL_SIZE}`}
      role="img"
      aria-label={'Sísifo' /* // sin traducir */}
      fill="currentColor"
    >
      <g transform={`translate(${SEAL_SIZE + SEAL_GAP} 0)`}>
        <TitleLetters />
      </g>
      <g transform={`translate(0 ${-SEAL_SIZE}) scale(${SEAL_SIZE / 100})`}>
        <Seal />
      </g>
    </svg>
  );
}

/** Perfil del monte, de lado a lado de la ventana: el del sello en reposo, con sus dos cumbres. */
function AboutRidge() {
  return (
    <svg className="about-ridge" viewBox="0 0 640 96" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 96V74L236 6L338 58L410 30L640 90V96Z" />
    </svg>
  );
}

export function AboutDialog({ version, build, onOverlay, onClose }: AboutDialogProps) {
  useEffect(() => {
    onOverlay(true);
    return () => onOverlay(false);
  }, [onOverlay]);

  return (
    <Modal title={t('Acerca de Sísifo')} width={DIALOG_WIDTH} onClose={onClose}>
      <div className="about">
        <AboutMark />
        <AboutRidge />
        <div className="about-mountain">
          <p className="about-version">{t('Sísifo {version}', { version: version === '' ? t('(versión desconocida)') : version })}</p>
          <p className="about-synopsis">{t(SINOPSIS_PROGRAMA)}</p>
          <p className="about-text">{t(DESARROLLO_PROGRAMA)}</p>
          <div className="about-foot">
            <div>
              <h3 className="about-label">{t('Créditos')}</h3>
              <p className="about-author">{AUTHOR}</p>
              <p>{t('Idea, diseño y dirección')}</p>
            </div>
            <div>
              <h3 className="about-label">{t('Código fuente')}</h3>
              <p>
                <a className="about-link" href={REPOSITORY_URL} target="_blank" rel="noreferrer">
                  {REPOSITORY_URL}
                </a>
              </p>
              <p>{t('Licencia MIT')}</p>
              <p>{t('Componentes de terceros: TERCEROS.md')}</p>
            </div>
          </div>
          <p className="about-build">{buildLine(build)}</p>
        </div>
      </div>
    </Modal>
  );
}
