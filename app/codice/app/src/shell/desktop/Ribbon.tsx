// Ribbon de escritorio.
import { IconButton } from '../../components/index.ts';
import { useShell } from '../AppState.ts';
import { t } from '../../i18n/index.ts';

export function Ribbon() {
  const shell = useShell();
  const hasActive = shell.activeTab !== null && shell.activeTab.path !== null;
  return (
    <div className="ribbon">
      <div className="ribbon-top">
        <IconButton
          icon="panel-left"
          label={
            shell.workspace.leftOpen
              ? t('Plegar barra lateral izquierda (Ctrl+Mayús+L)')
              : t('Desplegar barra lateral izquierda (Ctrl+Mayús+L)')
          }
          onClick={() => shell.dispatch({ type: 'toggle-left' })}
        />
      </div>
      <div className="ribbon-actions">
        <IconButton icon="file-search" label={t('Abrir selector rápido (Ctrl+O)')} onClick={() => shell.openSwitcher()} />
        <IconButton icon="terminal" label={t('Paleta de comandos (Ctrl+P)')} onClick={() => shell.openPalette()} />
        <IconButton
          icon="rotate-ccw-clock"
          label={t('Historial de versiones de esta nota')}
          disabled={!hasActive}
          onClick={() => shell.openHistory()}
        />
      </div>
    </div>
  );
}
