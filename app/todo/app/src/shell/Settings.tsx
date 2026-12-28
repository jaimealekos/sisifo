// Ajustes de To-do. Aplicación inmediata: cada control llama a
// `onUpdate` con el cambio.
import { Button, Modal, Toggle } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { TodoSettings } from '../platform.ts';

export interface SettingsProps {
  settings: TodoSettings;
  folder: string | null;
  /** Dentro de Sísifo no se pinta «Arrancar con Windows». */
  embedded: boolean;
  onUpdate(patch: Partial<TodoSettings>): void;
  /** Abre el diálogo de ficheros para importar tareas. */
  onImport(): void;
  onClose(): void;
}

export function Settings(p: SettingsProps) {
  return (
    <Modal title={t('Ajustes')} width={440} onClose={p.onClose}>
      {p.embedded ? null : (
        <div className="settings-row">
          <Toggle
            label={t('Arrancar con Windows')}
            description={t('To-do se abre al iniciar sesión.')}
            checked={p.settings.startWithWindows}
            onChange={(startWithWindows) => p.onUpdate({ startWithWindows })}
          />
        </div>
      )}
      <div className="settings-row">
        <Button variant="secondary" icon="upload" onClick={p.onImport}>
          {t('Importar tareas…')}
        </Button>
      </div>
      {p.folder === null ? null : (
        <div className="settings-row">
          <span className="settings-folder" title={p.folder}>
            {p.folder}
          </span>
        </div>
      )}
    </Modal>
  );
}
