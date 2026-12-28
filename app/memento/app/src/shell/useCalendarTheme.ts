// Skin y modo de Sísifo (prefers-color-scheme): aplica la clase de tema al documento y los
// colores de calendario resueltos.
import { useEffect, useState } from 'react';
import type { CalendarConfig } from '@memento/core';
import {
  applyCalendarStyles,
  applyTheme,
  calendarCss,
  parseTheme,
  resolveTokens,
  type ParsedTheme,
  type ThemeMode,
} from '../theme/index.ts';
import type { MementoApi } from '../platform.ts';
import { errorMessage } from './messages.ts';

function prefersDark(): boolean {
  const media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
  return media?.matches ?? false;
}

/** Resuelve el modo, carga la skin y aplica tema y colores de calendario. */
export function useCalendarTheme(
  api: MementoApi,
  skin: string | null,
  calendars: CalendarConfig[],
  onError: (message: string) => void,
): ThemeMode {
  const [dark, setDark] = useState(prefersDark);
  const [theme, setTheme] = useState<ParsedTheme | null>(null);

  useEffect(() => {
    const media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
    if (media === undefined) return;
    const listener = (event: MediaQueryListEvent) => setDark(event.matches);
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    if (skin === null) {
      setTheme(null);
      return;
    }
    let alive = true;
    api.readSkin(skin).then(
      (css) => {
        if (alive) setTheme(parseTheme(css));
      },
      (cause: unknown) => onError(errorMessage(cause)),
    );
    return () => {
      alive = false;
    };
  }, [api, skin, onError]);

  const mode: ThemeMode = dark ? 'dark' : 'light';

  useEffect(() => {
    applyTheme(document, mode, theme);
  }, [mode, theme]);

  useEffect(() => {
    const overrides = theme === null || theme.fatal !== null ? {} : mode === 'dark' ? theme.dark : theme.light;
    const tokens = resolveTokens(mode, overrides);
    applyCalendarStyles(document, calendarCss(calendars, tokens, `theme-${mode}`));
  }, [mode, theme, calendars]);

  return mode;
}
