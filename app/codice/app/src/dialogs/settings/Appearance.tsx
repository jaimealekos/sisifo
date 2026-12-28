// Ajustes → Apariencia.
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { DeviceSettings, Platform, VaultHost } from '../../platform.ts';
import { parseTheme, resolveMode } from '../../theme/index.ts';
import type { ContrastIssue, ThemeIssue, ThemeMode } from '../../theme/index.ts';
import { Button, Icon, Modal, Notice, TextField } from '../../components/index.ts';
import { VaultConfig, validateName } from '../../vault/index.ts';
import { messageOf } from '../logic.ts';
import { locale, msg, t } from '../../i18n/index.ts';

export interface AppearanceProps {
  platform: Platform;
  host: VaultHost;
  settings: DeviceSettings;
  onSettingsChange: (s: DeviceSettings) => void;
  theme: { active: string | null; list: string[]; issues: ThemeIssue[]; contrast: ContrastIssue[] };
  onSelectTheme: (name: string | null) => void;
  onCreateTheme: (name: string) => Promise<void>;
  onImportTheme: () => Promise<void>;
  onReloadThemes: () => Promise<void>;
}

const MODES = [
  { value: 'dark', label: msg('Oscuro'), icon: 'moon' },
  { value: 'light', label: msg('Claro'), icon: 'sun' },
  { value: 'system', label: msg('Sistema'), icon: 'monitor' },
] as const;

const DEFAULT_THEME = msg('Codice (por defecto)');

/** Colores admitidos de un tema ya filtrado, por modo, con su estado (§2.8 y §2.9). */
interface ThemePreview {
  dark: Record<string, string>;
  light: Record<string, string>;
  issues: number;
  unreadable: boolean;
}

/** Tema ausente o ilegible: sin colores propios, se pinta con los de Codice. */
const EMPTY_PREVIEW: ThemePreview = { dark: {}, light: {}, issues: 0, unreadable: true };

function prefersDark(): boolean {
  return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function Appearance(p: AppearanceProps) {
  const [creating, setCreating] = useState(false);
  const [createName, setCreateName] = useState('Mi tema');
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFailure, setCreateFailure] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, ThemePreview>>({});

  const themeNames = p.theme.list.join('\n');
  const mode = resolveMode(p.settings.colorMode, prefersDark());

  useEffect(() => {
    let cancelled = false;
    const config = new VaultConfig(p.host);
    void Promise.all(
      p.theme.list.map(async (name): Promise<readonly [string, ThemePreview]> => {
        try {
          const css = await config.readTheme(name);
          if (css === null) return [name, EMPTY_PREVIEW] as const;
          const parsed = parseTheme(css);
          if (parsed.fatal !== null) return [name, EMPTY_PREVIEW] as const;
          return [name, { dark: parsed.dark, light: parsed.light, issues: parsed.issues.length, unreadable: false }] as const;
        } catch {
          return [name, EMPTY_PREVIEW] as const;
        }
      }),
    ).then((loaded) => {
      if (!cancelled) setPreviews(Object.fromEntries(loaded));
    });
    return () => {
      cancelled = true;
    };
  }, [p.host, themeNames]);

  const createTheme = async (): Promise<void> => {
    const name = createName.trim();
    const error =
      name === '' ? t('Escribe un nombre para el tema.') : validateName(name, new Set(p.theme.list), 'note');
    if (error !== null) {
      setCreateError(error);
      return;
    }
    setCreateFailure(null);
    try {
      await p.onCreateTheme(name);
      setCreating(false);
      setCreateName('Mi tema');
      setCreateError(null);
      setCreateFailure(null);
    } catch (cause) {
      setCreateFailure(messageOf(cause));
    }
  };

  const reload = async (): Promise<void> => {
    setReloading(true);
    setReloadError(null);
    try {
      await p.onReloadThemes();
    } catch (cause) {
      setReloadError(messageOf(cause));
    } finally {
      setReloading(false);
    }
  };

  const importTheme = async (): Promise<void> => {
    setImportError(null);
    try {
      await p.onImportTheme();
    } catch (cause) {
      setImportError(messageOf(cause));
    }
  };

  const revealThemes = async (): Promise<void> => {
    setRevealError(null);
    try {
      await p.platform.revealInSystem?.(p.host, '.codice/themes');
    } catch (cause) {
      setRevealError(messageOf(cause));
    }
  };

  const changeZoom = (delta: number): void => {
    const zoom = Math.max(80, Math.min(200, p.settings.zoom + delta));
    if (zoom !== p.settings.zoom) p.onSettingsChange({ ...p.settings, zoom });
  };

  return (
    <section className="settings-section">
      <h2 className="settings-title">{t('Apariencia')}</h2>

      {p.platform.kind === 'pwa' ? (
        <div className="settings-row">
          <div className="settings-row-text">
            <span className="settings-row-name">{t('Modo')}</span>
            <span className="settings-row-description">{t('Oscuro, claro o el del sistema.')}</span>
          </div>
          <div className="segmented" role="radiogroup" aria-label={t('Modo')}>
            {MODES.map((mode) => (
              <button
                type="button"
                key={mode.value}
                role="radio"
                aria-checked={p.settings.colorMode === mode.value}
                className={`segmented-option${p.settings.colorMode === mode.value ? ' is-selected' : ''}`}
                onClick={() => p.onSettingsChange({ ...p.settings, colorMode: mode.value })}
              >
                <Icon name={mode.icon} size={16} />
                {t(mode.label)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="settings-group">{t('Tema')}</div>
      <div className="theme-grid" role="radiogroup" aria-label={t('Tema')}>
        <ThemeCard
          name={t(DEFAULT_THEME)}
          selected={p.theme.active === null}
          onSelect={() => p.onSelectTheme(null)}
          mode={mode}
          style={{}}
          hasDark
          hasLight
          issues={false}
          unreadable={false}
        />
        {p.theme.list.map((name) => {
          const preview = previews[name];
          return (
            <ThemeCard
              key={name}
              name={name}
              selected={p.theme.active === name}
              onSelect={() => p.onSelectTheme(name)}
              mode={mode}
              style={preview === undefined ? {} : declarationsOf(preview, mode)}
              hasDark={preview !== undefined && Object.keys(preview.dark).length > 0}
              hasLight={preview !== undefined && Object.keys(preview.light).length > 0}
              issues={preview !== undefined && preview.issues > 0}
              unreadable={preview?.unreadable ?? false}
            />
          );
        })}
      </div>

      <div className="settings-actions">
        <Button variant="secondary" icon="plus" onClick={() => setCreating(true)}>
          {t('Crear tema')}
        </Button>
        <Button variant="secondary" icon="upload" onClick={() => void importTheme()}>
          {t('Cargar tema…')}
        </Button>
        {p.platform.revealInSystem !== undefined ? (
          <Button variant="ghost" icon="folder-open" onClick={() => void revealThemes()}>
            {t('Abrir carpeta de temas')}
          </Button>
        ) : null}
        <Button variant="ghost" icon="refresh-cw" loading={reloading} loadingText={t('Recargando…')} onClick={() => void reload()}>
          {t('Recargar')}
        </Button>
      </div>

      {reloadError !== null ? <Notice kind="error" message={reloadError} /> : null}
      {importError !== null ? <Notice kind="error" message={importError} /> : null}
      {revealError !== null ? <Notice kind="error" message={revealError} /> : null}

      {p.theme.active !== null ? (
        <p className="field-help">
          {t('Tema activo: {name} · .codice/themes/{name}.css', { name: p.theme.active })}
        </p>
      ) : null}

      {p.theme.contrast.length > 0 ? (
        <div className="notice notice-warning" role="status">
          <h3 className="notice-title">
            {t('Contraste insuficiente en {count} parejas', { count: p.theme.contrast.length })}
          </h3>
          <table className="contrast-table">
            <thead>
              <tr>
                <th>{t('Colores')}</th>
                <th>{t('Razón')}</th>
                <th>{t('Mínimo')}</th>
              </tr>
            </thead>
            <tbody>
              {p.theme.contrast.map((issue, index) => (
                <tr key={index}>
                  <td>{issue.foreground} / {issue.background}</td>
                  <td>{formatRatio(issue.ratio)}</td>
                  <td>{formatRatio(issue.minimum)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>{t('El tema se aplica igual. Para corregirlo, edita esos colores en el fichero.')}</p>
        </div>
      ) : null}

      {p.theme.issues.length > 0 ? (
        <div className="notice notice-warning" role="status">
          <h3 className="notice-title">
            {t('Se han ignorado {count} líneas del tema', { count: p.theme.issues.length })}
          </h3>
          <ul className="issue-list">
            {p.theme.issues.map((issue, index) => (
              <li key={index}>{issue.message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="settings-row">
        <div className="settings-row-text">
          <span className="settings-row-name">{t('Zoom')}</span>
          <span className="settings-row-description">
            {t('Tamaño de toda la interfaz. También con Ctrl + =, Ctrl + − y Ctrl + 0.')}
          </span>
        </div>
        <div className="zoom-control">
          <Button variant="ghost" icon="minus" onClick={() => changeZoom(-10)}>
            {t('Reducir')}
          </Button>
          <span className="zoom-value">{p.settings.zoom} %</span>
          <Button variant="ghost" icon="plus" onClick={() => changeZoom(10)}>
            {t('Ampliar')}
          </Button>
          <Button variant="ghost" onClick={() => p.onSettingsChange({ ...p.settings, zoom: 100 })}>
            {t('Restablecer')}
          </Button>
        </div>
      </div>

      {creating ? (
        <Modal
          title={t('Crear tema')}
          width={440}
          onClose={() => setCreating(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setCreating(false)}>
                {t('Cancelar')}
              </Button>
              <Button variant="primary" onClick={() => void createTheme()}>
                {t('Crear')}
              </Button>
            </>
          }
        >
          <div className="dialog-form">
            <TextField
              label={t('Nombre')}
              value={createName}
              error={createError}
              onChange={(value) => {
                setCreateName(value);
                setCreateError(null);
              }}
              onSubmit={() => void createTheme()}
            />
            <p className="field-help">
              {t('Se guardará en .codice/themes/{name}.css con los colores del modo oscuro actual.', {
                name: createName || 'Mi tema',
              })}
            </p>
            {createFailure !== null ? <Notice kind="error" message={createFailure} /> : null}
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

/** Declaraciones del tema para el modo actual, ya como propiedades CSS (`--token: valor`). */
function declarationsOf(preview: ThemePreview, mode: ThemeMode): CSSProperties {
  const style: Record<string, string> = {};
  for (const [token, value] of Object.entries(preview[mode])) style[`--${token}`] = value;
  return style as CSSProperties;
}

function ThemeCard(p: {
  name: string;
  selected: boolean;
  onSelect: () => void;
  mode: ThemeMode;
  style: CSSProperties;
  hasDark: boolean;
  hasLight: boolean;
  issues: boolean;
  unreadable: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={p.selected}
      className={`theme-card${p.selected ? ' is-selected' : ''}`}
      onClick={p.onSelect}
    >
      <span
        className={`theme-thumb theme-${p.mode}${p.unreadable ? ' is-unreadable' : ''}`}
        style={p.style}
        aria-hidden="true"
      >
        <span className="theme-thumb-side" />
        <span className="theme-thumb-editor" />
        <span className="theme-thumb-sel" />
        <span className="theme-thumb-tree theme-thumb-tree-1" />
        <span className="theme-thumb-tree theme-thumb-tree-2" />
        <span className="theme-thumb-tree theme-thumb-tree-3" />
        <span className="theme-thumb-tree theme-thumb-tree-4" />
        <span className="theme-thumb-title" />
        <span className="theme-thumb-line theme-thumb-line-1" />
        <span className="theme-thumb-line theme-thumb-line-2" />
        <span className="theme-thumb-line theme-thumb-line-3" />
        <span className="theme-thumb-link" />
        <span className="theme-thumb-callout">
          <span className="theme-thumb-callout-bar" />
        </span>
        <span className="theme-thumb-button" />
        {p.selected ? (
          <span className="theme-thumb-check">
            <Icon name="check" size={12} strokeWidth={3} />
          </span>
        ) : null}
      </span>
      <span className="theme-card-footer">
        <span className="theme-card-info">
          <span className="theme-card-name">{p.name}</span>
          {p.unreadable ? <span className="theme-card-unusable">{t('No se puede usar')}</span> : null}
        </span>
        <span className="theme-card-modes">
          {p.hasDark ? (
            <span className="theme-card-mode" title={t('Define modo oscuro')}>
              <Icon name="moon" size={14} />
            </span>
          ) : null}
          {p.hasLight ? (
            <span className="theme-card-mode" title={t('Define modo claro')}>
              <Icon name="sun" size={14} />
            </span>
          ) : null}
          {p.issues ? (
            <span className="theme-card-mode is-warning" title={t('El tema tiene líneas ignoradas')}>
              <Icon name="triangle-alert" size={14} />
            </span>
          ) : null}
          {p.unreadable ? (
            <span className="theme-card-mode is-error" title={t('No se puede usar este tema')}>
              <Icon name="triangle-alert" size={14} />
            </span>
          ) : null}
        </span>
      </span>
    </button>
  );
}

/** Razón con dos decimales y coma («3,92:1»). */
function formatRatio(ratio: number): string {
  const formatted = new Intl.NumberFormat(locale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(ratio);
  return `${formatted}:1`;
}
