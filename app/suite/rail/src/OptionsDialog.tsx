// Opciones de Sísifo (menú de Sísifo → «Opciones», diseño §5.3), en la ventana modal de
// @suite/ui en modo superpuesto. Cada cambio se aplica al momento en el proceso principal.

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Button, Icon, Modal } from '@suite/ui';
import { AppIcon } from './AppIcon.tsx';
import type { SisifoBridge, SuiteOptions } from '../../src/suite-preload.ts';
import { acceleratorFromKey } from '../../src/global-shortcuts.ts';
import type { ShortcutStatus } from '../../src/global-shortcuts.ts';
import { BackupSection } from './BackupSection.tsx';
import { DemoSection } from './DemoSection.tsx';
import { OpenWithSection } from './OpenWithSection.tsx';
import { PinSection } from './PinSection.tsx';
import { ThemeChoice } from './ThemeChoice.tsx';
import { t } from './i18n/index.ts';

export type OptionsBridge = Pick<
  SisifoBridge,
  | 'setPin'
  | 'createBackup'
  | 'cancelBackup'
  | 'onBackupProgress'
  | 'chooseRestore'
  | 'restore'
  | 'openDefaultApps'
  | 'setDemo'
>;

export interface OptionsDialogProps {
  options: SuiteOptions;
  onChange: (patch: Partial<SuiteOptions>) => void;
  onOverlay: (on: boolean) => void;
  onCaptureShortcuts: (on: boolean) => void;
  /** Abre la configuración de una app (el diálogo se cierra después). */
  onSetup?: (id: string) => void;
  /** Reinicia Sísifo para aplicar el idioma. */
  onRestart?: () => void;
  onClose: () => void;
  /** Órdenes de bloqueo, copias, asociaciones y demostración. */
  bridge?: OptionsBridge;
  /** Sesión con datos de ejemplo: solo se enseñan Apariencia y Atajos. */
  demo?: boolean;
}

type ShortcutApp = SuiteOptions['apps'][number];
type LanguageChoice = SuiteOptions['language'];

function errorText(status: ShortcutStatus | undefined): string | null {
  switch (status) {
    case 'taken':
      return t('Lo usa otro programa: elige otro');
    case 'altgr':
      return t('Ctrl+Alt es AltGr en el teclado español: añade Mayús');
    case 'duplicate':
      return t('Repetido en otra app');
    case 'invalid':
      return t('Hace falta Ctrl o Alt y una tecla');
    default:
      return null;
  }
}

function keyLabel(part: string): string {
  if (part === 'Shift') return t('Mayús');
  if (part === 'Super') return 'Win';
  return part;
}

function shortcutKeys(accelerator: string): string[] {
  if (accelerator === '') return [];
  return accelerator
    .split('+')
    .filter((part) => part.length > 0)
    .map(keyLabel);
}

interface ShortcutRowProps {
  app: ShortcutApp;
  accelerator: string;
  status: ShortcutStatus | undefined;
  capturing: boolean;
  onStart: () => void;
  onCancel: () => void;
  onCommit: (accelerator: string) => void;
}

function ShortcutRow({ app, accelerator, status, capturing, onStart, onCancel, onCommit }: ShortcutRowProps) {
  const button = useRef<HTMLButtonElement>(null);
  const error = errorText(status);
  const keys = shortcutKeys(accelerator);

  useEffect(() => {
    if (capturing) button.current?.focus();
  }, [capturing]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!capturing) return;
    // La captura se queda con la tecla: Esc cancela el atajo, no cierra el diálogo.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      onCommit('');
      return;
    }
    const next = acceleratorFromKey(event);
    if (next === null) return;
    event.preventDefault();
    onCommit(next);
  };

  return (
    <div className="opt-row opt-shortcut-row">
      <span className="opt-app-icon" aria-hidden="true">
        <AppIcon name={app.icon} size={20} />
      </span>
      <span className="opt-text">
        <span className="opt-label">{app.name}</span>
        <span className={`opt-app-meta${error !== null ? ' is-error' : ''}`}>{error ?? app.role}</span>
      </span>
      <button
        ref={button}
        type="button"
        className={`opt-keys${capturing ? ' is-capturing' : ''}${error !== null ? ' has-error' : ''}`}
        aria-label={
          capturing
            ? t('Atajo de {app}: pulsa la combinación. Esc cancela, Supr lo quita.', { app: app.name })
            : t('Atajo de {app}: {keys}. Pulsa para cambiarlo.', {
                app: app.name,
                keys: keys.length === 0 ? t('sin atajo') : keys.join('+'),
              })
        }
        onClick={onStart}
        onBlur={() => {
          if (capturing) onCancel();
        }}
        onKeyDown={onKeyDown}
      >
        {capturing ? (
          <span className="opt-keys-capture">{t('Pulsa la combinación…')}</span>
        ) : keys.length === 0 ? (
          <span className="opt-keys-empty">{t('Sin atajo')}</span>
        ) : (
          keys.map((key, index) => (
            <kbd className="opt-kbd" key={`${key}-${index}`}>
              {key}
            </kbd>
          ))
        )}
      </button>
    </div>
  );
}

export function OptionsDialog({
  options,
  onChange,
  onOverlay,
  onCaptureShortcuts,
  onSetup,
  onRestart,
  onClose,
  bridge,
  demo = false,
}: OptionsDialogProps) {
  const [capturing, setCapturing] = useState<string | null>(null);
  const capturingRef = useRef<string | null>(null);
  const captureHandler = useRef(onCaptureShortcuts);

  useEffect(() => {
    captureHandler.current = onCaptureShortcuts;
  }, [onCaptureShortcuts]);

  useEffect(() => {
    onOverlay(true);
    return () => onOverlay(false);
  }, [onOverlay]);

  // Si el diálogo se desmonta a mitad de captura, la suite vuelve a registrar sus atajos.
  useEffect(() => {
    return () => {
      if (capturingRef.current !== null) captureHandler.current(false);
    };
  }, []);

  const start = (id: string): void => {
    if (capturingRef.current !== null) return;
    capturingRef.current = id;
    setCapturing(id);
    captureHandler.current(true);
  };

  const stop = (): void => {
    if (capturingRef.current === null) return;
    capturingRef.current = null;
    setCapturing(null);
    captureHandler.current(false);
  };

  const commit = (id: string, accelerator: string): void => {
    stop();
    onChange({ globalShortcuts: { [id]: accelerator } });
  };

  const close = (): void => {
    stop();
    onClose();
  };

  const enabledApps = options.apps.filter((app) => app.enabled);

  return (
    <Modal title={t('Opciones')} width={640} onClose={close}>
      <div className="opt-body">
        {!demo ? (
        <section>
          <h3 className="opt-section-title">{t('Tus apps')}</h3>
          <p className="opt-desc opt-intro">{t('Quita las que no uses. Sus datos se conservan.')}</p>
          <div className="opt-group">
            {options.apps.map((app) => {
              const last = app.enabled && enabledApps.length === 1;
              return (
                <div className="opt-row opt-app-row" key={app.id}>
                  <span className="opt-app-icon" aria-hidden="true">
                    <AppIcon name={app.icon} size={20} />
                  </span>
                  <span className="opt-text">
                    <span className="opt-label">{app.name}</span>
                    <span className="opt-desc">{app.role}</span>
                    {last ? <span className="opt-desc opt-last-note">{t('Tiene que quedar al menos una')}</span> : null}
                  </span>
                  {app.setupLabel !== null && app.enabled ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        onSetup?.(app.id);
                        onClose();
                      }}
                    >
                      {app.setupLabel}
                    </Button>
                  ) : null}
                  <input
                    type="checkbox"
                    role="switch"
                    className="opt-switch"
                    checked={app.enabled}
                    disabled={last}
                    title={last ? t('Tiene que quedar al menos una') : undefined}
                    aria-label={t('{app} en Sísifo', { app: app.name })}
                    onChange={(event) => onChange({ enabledApps: { [app.id]: event.target.checked } })}
                  />
                </div>
              );
            })}
          </div>
        </section>
        ) : null}

        <section>
          <h3 className="opt-section-title">{t('Apariencia')}</h3>
          <ThemeChoice value={options.colorScheme} onChange={(colorScheme) => onChange({ colorScheme })} />
          <div className="opt-group opt-language">
            <div className="opt-row">
              <span className="opt-text">
                <label className="opt-label" htmlFor="opt-language">
                  {t('Idioma')}
                </label>
                {options.restartNeeded ? (
                  <span className="opt-desc" role="status">
                    {t('Cambiará al reiniciar Sísifo.')}
                  </span>
                ) : null}
              </span>
              {options.restartNeeded ? (
                <Button variant="secondary" onClick={() => onRestart?.()}>
                  {t('Reiniciar ahora')}
                </Button>
              ) : null}
              <select
                id="opt-language"
                className="select-input"
                value={options.language}
                onChange={(event) => onChange({ language: event.target.value as LanguageChoice })}
              >
                <option value="system">{t('El de Windows')}</option>
                <option value="es">{t('Español')}</option>
                <option value="en">{t('English')}</option>
              </select>
            </div>
          </div>
        </section>

        {!demo ? (
        <section>
          <h3 className="opt-section-title">{t('Al encender el ordenador')}</h3>
          <div className="opt-group">
            <label className="opt-row">
              <span className="opt-text">
                <span className="opt-label">{t('Abrir Sísifo con Windows')}</span>
                <span className="opt-desc">{t('Se queda en la bandeja, junto al reloj, sin abrir ventana.')}</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="opt-switch"
                checked={options.startWithWindows}
                onChange={(event) => onChange({ startWithWindows: event.target.checked })}
              />
            </label>
          </div>
        </section>
        ) : null}

        <section>
          <h3 className="opt-section-title">{t('Atajos de teclado')}</h3>
          <div className="opt-group">
            {enabledApps.map((app) => (
              <ShortcutRow
                key={app.id}
                app={app}
                accelerator={options.globalShortcuts[app.id] ?? ''}
                status={options.shortcutStatus[app.id]}
                capturing={capturing === app.id}
                onStart={() => start(app.id)}
                onCancel={stop}
                onCommit={(accelerator) => commit(app.id, accelerator)}
              />
            ))}
          </div>
          <p className="opt-keys-note">
            {t(
              'Dentro de Sísifo: Alt+1…{count} cambia de app; Ctrl+↑ y Ctrl+↓, la anterior y la siguiente',
              { count: enabledApps.length },
            )}
          </p>
        </section>

        {!demo ? (
          <>
            <PinSection pin={options.pin} onChange={onChange} setPin={bridge?.setPin} />
            <BackupSection bridge={bridge} />
            <OpenWithSection
              openWith={options.openWith}
              onChange={onChange}
              onOpenDefaultApps={bridge === undefined ? undefined : () => bridge.openDefaultApps()}
            />
            <DemoSection onDemo={bridge === undefined ? undefined : () => bridge.setDemo(true)} />
          </>
        ) : null}
      </div>
    </Modal>
  );
}
