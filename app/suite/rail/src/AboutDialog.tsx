// «Acerca de Sísifo» (diseño §4), compuesta como el cartel de la barra: arriba, el logotipo en grande;
// debajo, cortado en cuesta, un bloque macizo con los textos dentro.

import { useEffect, useRef } from 'react';
import { locale, Modal } from '@suite/ui';
import { AUTHOR, REPOSITORY_URL } from './program.ts';
import { CAP_HEIGHT, DISC, DISC_GAP, NAME_WIDTH } from './logo-motion.ts';
import { Disc, TitleLetters, useLogoAnimation } from './LogoMark.tsx';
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

const DIALOG_WIDTH = 680;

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

/** El disco y el título en grande; al abrirse la ventana, la bola da una vuelta. */
function AboutMark() {
  const ref = useRef<SVGSVGElement>(null);
  const { onPointerEnter, onPointerLeave, playLap } = useLogoAnimation(ref, DISC);
  useEffect(() => playLap(), [playLap]);

  return (
    <svg
      ref={ref}
      className="about-mark"
      viewBox={`0 ${-CAP_HEIGHT} ${CAP_HEIGHT + DISC_GAP + NAME_WIDTH} ${CAP_HEIGHT}`}
      role="img"
      aria-label={'Sísifo' /* // sin traducir */}
      fill="currentColor"
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <g transform={`translate(${CAP_HEIGHT + DISC_GAP} 0)`}>
        <TitleLetters />
      </g>
      <g transform={`translate(0 ${-CAP_HEIGHT}) scale(${CAP_HEIGHT / 100})`}>
        <Disc />
      </g>
    </svg>
  );
}

/** La cuesta, de lado a lado de la ventana. */
function AboutSlope() {
  return (
    <svg className="about-slope" viewBox="0 0 640 96" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 96L640 0V96Z" />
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
        <AboutSlope />
        <div className="about-block">
          <p className="about-version">{t('Sísifo {version}', { version: version === '' ? t('(versión desconocida)') : version })}</p>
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
            </div>
          </div>
          <p className="about-build">{buildLine(build)}</p>
        </div>
      </div>
    </Modal>
  );
}
