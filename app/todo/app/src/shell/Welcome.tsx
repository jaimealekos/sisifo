// Primer arranque: elegir la carpeta de tareas. Copia la
// estructura y las clases de `codice/app/src/dialogs/Welcome.tsx`.
import { useEffect, useRef } from 'react';
import { Button, Notice } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { WindowAction } from '../platform.ts';
import { WindowControls } from './Header.tsx';

export interface WelcomeProps {
  appVersion: string;
  /** Aviso si la carpeta guardada ya no existe. */
  warning: string | null;
  /** Aviso si falla el diálogo de carpeta. */
  error: string | null;
  busy: boolean;
  /** true mientras se elige carpeta para importar tareas. */
  importBusy: boolean;
  maximized: boolean;
  onOpen(): void;
  /** Elige carpeta y abre la importación de tareas. */
  onImport(): void;
  /** Vuelve a leer la carpeta guardada para reintentar el arranque. */
  onRetry(): void;
  /** true mientras se reintenta; ignora clics repetidos. */
  retrying: boolean;
  onWindowControl(action: WindowAction): void;
}

export function Welcome(p: WelcomeProps) {
  const optionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    optionsRef.current?.querySelector('button')?.focus();
  }, []);

  return (
    <div className="welcome-frame">
      <header className="welcome-drag">
        <span className="welcome-drag-spacer" />
        <WindowControls maximized={p.maximized} onAction={p.onWindowControl} />
      </header>
      <div className="welcome">
        <div className="welcome-column">
          <div className="welcome-logo" aria-hidden="true">
            T
          </div>
          <h1 className="welcome-title">To-do</h1>{/* // sin traducir */}
          <p className="welcome-version">{t('Versión {version}', { version: p.appVersion })}</p>
          {p.warning !== null ? (
            <Notice
              kind="warning"
              message={p.warning}
              action={{
                label: t('Reintentar'),
                onClick: () => {
                  if (!p.retrying) p.onRetry();
                },
              }}
            />
          ) : null}
          {p.error !== null ? <Notice kind="error" message={p.error} /> : null}
          <div className="welcome-options" ref={optionsRef}>
            <div className="welcome-option">
              <div className="welcome-option-text">
                <span className="welcome-option-title">{t('Elegir una carpeta para las tareas')}</span>
                <span className="welcome-option-description">
                  {t('To-do guarda la lista en el fichero tareas.md de esa carpeta; si no existe, lo crea.')}
                </span>
              </div>
              <Button
                variant="primary"
                loading={p.busy}
                loadingText={t('Abriendo…')}
                disabled={p.retrying || p.importBusy}
                onClick={p.onOpen}
              >
                {t('Abrir')}
              </Button>
            </div>
            <div className="welcome-option">
              <div className="welcome-option-text">
                <span className="welcome-option-title">{t('Importar tareas de Todoist o Google Tasks')}</span>
                <span className="welcome-option-description">
                  {t('Elige una carpeta para guardar la lista y después los ficheros o el ZIP que quieras importar.')}
                </span>
              </div>
              <Button
                variant="secondary"
                loading={p.importBusy}
                loadingText={t('Eligiendo…')}
                disabled={p.retrying || p.busy}
                onClick={p.onImport}
              >
                {t('Importar tareas…')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
