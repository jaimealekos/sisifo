// Elección de modo claro u oscuro con tarjeta y miniatura CSS (Opciones y bienvenida).
// Los colores de la miniatura son los tokens de cada modo puestos como variables locales.

import type { CSSProperties } from 'react';
import { Icon } from '@suite/ui';
import { t } from './i18n/index.ts';

export type ThemeMode = 'dark' | 'light';

export interface ThemeChoiceProps {
  value: ThemeMode;
  onChange: (value: ThemeMode) => void;
}

interface ThemeCardSpec {
  mode: ThemeMode;
  preview: Record<string, string>;
}

const CARDS: readonly ThemeCardSpec[] = [
  {
    mode: 'light',
    preview: {
      '--preview-bg': '#f2eee5',
      '--preview-rail': '#e9e4d8',
      '--preview-accent': '#1f4f73',
      '--preview-line': '#574f43',
    },
  },
  {
    mode: 'dark',
    preview: {
      '--preview-bg': '#202020',
      '--preview-rail': '#1a1a1a',
      '--preview-accent': '#6e5ee3',
      '--preview-line': '#a8a8a8',
    },
  },
];

export function ThemeChoice({ value, onChange }: ThemeChoiceProps) {
  return (
    <div className="theme-choice-wrap">
      <div className="theme-choice" role="radiogroup" aria-label={t('Tema')}>
        {CARDS.map((card) => {
          const selected = value === card.mode;
          return (
            <label key={card.mode} className={`theme-card${selected ? ' is-selected' : ''}`}>
              <input
                type="radio"
                className="theme-radio"
                name="theme-choice"
                value={card.mode}
                checked={selected}
                onChange={() => onChange(card.mode)}
              />
              <span className="theme-preview" style={card.preview as CSSProperties} aria-hidden="true">
                <span className="theme-preview-rail" />
                <span className="theme-preview-body">
                  <span className="theme-preview-line" />
                  <span className="theme-preview-line is-short" />
                </span>
              </span>
              <span className="theme-card-label">{card.mode === 'light' ? t('Claro') : t('Oscuro')}</span>
              {selected ? (
                <span className="theme-mark" aria-hidden="true">
                  <Icon name="check" size={14} strokeWidth={2.5} />
                </span>
              ) : null}
            </label>
          );
        })}
      </div>
      {value === 'light' ? <p className="theme-note">{t('El correo usa sus colores normales.')}</p> : null}
    </div>
  );
}
