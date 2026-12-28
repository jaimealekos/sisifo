// Tema y modo de color: lectura, aplicación y recarga en caliente.

import { useCallback, useRef, useState } from 'react';
import type { DeviceSettings, Platform } from '../../platform.ts';
import type { NoticeKind } from '../../components/index.ts';
import type { ContrastIssue, ParsedTheme, ThemeIssue, ThemeMode } from '../../theme/index.ts';
import { applyTheme, checkContrast, parseTheme, resolveMode, themeTemplate } from '../../theme/index.ts';
import type { VaultConfig } from '../../vault/index.ts';
import { runSafely } from './safely.ts';
import { t } from '../../i18n/index.ts';

export interface ThemeSummary {
  active: string | null;
  list: string[];
  issues: ThemeIssue[];
  contrast: ContrastIssue[];
}

export interface UseThemeDeps {
  platform: Platform;
  notify(message: string, kind?: NoticeKind): void;
  configRef: { current: VaultConfig | null };
  settingsRef: { current: DeviceSettings | null };
  refreshFiles(): Promise<unknown>;
  onThemeCreated(path: string): void;
}

export interface ThemeApi {
  theme: ThemeSummary;
  currentMode: ThemeMode;
  setCurrentMode(mode: ThemeMode): void;
  loadTheme(config: VaultConfig, name: string | null, mode: ThemeMode, notifyMissing: boolean): Promise<void>;
  reloadThemeInternal(): Promise<void>;
  setTheme(name: string | null): Promise<void>;
  reloadThemes(): Promise<void>;
  createTheme(name: string): Promise<void>;
  importTheme(): Promise<void>;
  applyMode(mode: DeviceSettings['colorMode']): void;
}

const decoder = new TextDecoder();

function prefersDark(): boolean {
  return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function useTheme(deps: UseThemeDeps): ThemeApi {
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const [theme, setThemeState] = useState<ThemeSummary>({ active: null, list: [], issues: [], contrast: [] });
  const [currentMode, setCurrentMode] = useState<ThemeMode>('dark');
  const parsedThemeRef = useRef<ParsedTheme | null>(null);
  const activeThemeRef = useRef<string | null>(null);

  const loadTheme = useCallback(
    async (config: VaultConfig, name: string | null, mode: ThemeMode, notifyMissing: boolean): Promise<void> => {
      const notify = depsRef.current.notify;
      const names = await config.listThemes();
      let active = name;
      let parsed: ParsedTheme | null = null;
      if (active !== null) {
        const css = await config.readTheme(active);
        if (css === null) {
          if (notifyMissing) {
            notify(
              t('El tema «{name}» ya no existe (se ha borrado o movido). Se ha vuelto al tema por defecto.', {
                name: active,
              }),
              'warning',
            );
          }
          active = null;
        } else {
          parsed = parseTheme(css);
          if (parsed.fatal !== null) {
            notify(t('No se ha podido leer el tema «{name}»: {detail}', { name: active, detail: parsed.fatal }), 'error');
          }
        }
      }
      applyTheme(document, mode, parsed);
      parsedThemeRef.current = parsed;
      activeThemeRef.current = active;
      setThemeState({
        active,
        list: names,
        issues: parsed?.issues ?? [],
        contrast: parsed !== null && parsed.fatal === null ? checkContrast(mode, parsed[mode]) : [],
      });
    },
    [],
  );

  const reloadThemeInternal = useCallback(async (): Promise<void> => {
    const config = depsRef.current.configRef.current;
    const settings = depsRef.current.settingsRef.current;
    if (config === null || settings === null) return;
    const appearance = await config.loadAppearance();
    const mode = resolveMode(settings.colorMode, prefersDark());
    await loadTheme(config, appearance.theme, mode, true);
  }, [loadTheme]);

  const setTheme = useCallback(
    async (name: string | null): Promise<void> => {
      const config = depsRef.current.configRef.current;
      if (config === null) return;
      try {
        await config.setTheme(name);
        await loadTheme(config, name, currentMode, false);
      } catch (error) {
        depsRef.current.notify(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [currentMode, loadTheme],
  );

  const reloadThemes = useCallback(async (): Promise<void> => {
    await reloadThemeInternal();
  }, [reloadThemeInternal]);

  const createTheme = useCallback(
    async (name: string): Promise<void> => {
      const config = depsRef.current.configRef.current;
      if (config === null) return;
      try {
        await config.writeTheme(name, themeTemplate(name, currentMode, {}));
        await config.setTheme(name);
        await loadTheme(config, name, currentMode, false);
        await depsRef.current.refreshFiles();
        depsRef.current.onThemeCreated(`.codice/themes/${name}.css`);
        depsRef.current.notify(
          t('Tema «{name}» creado. Los cambios se ven al guardar el fichero.', { name }),
          'success',
        );
      } catch (error) {
        depsRef.current.notify(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [currentMode, loadTheme],
  );

  const importTheme = useCallback(async (): Promise<void> => {
    const deps = depsRef.current;
    try {
      const picked = await deps.platform.pickFile(['.css']);
      const config = deps.configRef.current;
      if (picked === null || config === null) return;
      const text = decoder.decode(picked.data);
      const name = picked.name.replace(/\.css$/i, '');
      const parsed = parseTheme(text);
      if (parsed.fatal !== null) {
        deps.notify(
          t('No se ha podido cargar el tema «{name}»: {detail}', { name, detail: parsed.fatal }),
          'error',
        );
        return;
      }
      await config.writeTheme(name, text);
      await config.setTheme(name);
      await loadTheme(config, name, currentMode, false);
      await deps.refreshFiles();
      deps.notify(
        t('Tema «{name}» cargado: {count} colores aplicados.', {
          name,
          count: Object.keys(parsed[currentMode]).length,
        }),
        'success',
      );
    } catch (error) {
      deps.notify(error instanceof Error ? error.message : String(error), 'error');
    }
  }, [currentMode, loadTheme]);

  const applyMode = useCallback(
    (mode: DeviceSettings['colorMode']): void => {
      const resolved = resolveMode(mode, prefersDark());
      setCurrentMode(resolved);
      applyTheme(document, resolved, parsedThemeRef.current);
      const config = depsRef.current.configRef.current;
      if (config !== null) {
        runSafely(
          loadTheme(config, activeThemeRef.current, resolved, false),
          t('No se ha podido aplicar el tema'),
          depsRef.current.notify,
        );
      }
    },
    [loadTheme],
  );

  return {
    theme,
    currentMode,
    setCurrentMode,
    loadTheme,
    reloadThemeInternal,
    setTheme,
    reloadThemes,
    createTheme,
    importTheme,
    applyMode,
  };
}
