// Barra de formato del iPhone.
import { IconButton } from '../../components/index.ts';
import type { IconName } from '../../components/index.ts';
import { useShell } from '../AppState.ts';
import { msg, t } from '../../i18n/index.ts';

const BUTTONS: { id: string; label: string; icon: IconName }[] = [
  { id: 'format:task', label: msg('Casilla'), icon: 'square-check' },
  { id: 'format:link', label: msg('Enlace interno'), icon: 'link' },
  { id: 'format:bold', label: msg('Negrita'), icon: 'bold' },
  { id: 'format:italic', label: msg('Cursiva'), icon: 'italic' },
  { id: 'format:heading-1', label: msg('Título'), icon: 'hash' },
  { id: 'format:indent', label: msg('Sangrar'), icon: 'list-indent-increase' },
  { id: 'format:outdent', label: msg('Quitar sangría'), icon: 'list-indent-decrease' },
];

export function FormatBar() {
  const shell = useShell();
  const run = (id: string): void => {
    const command = shell.commands.find((entry) => entry.id === id);
    if (command !== undefined) shell.runCommand(command);
  };
  return (
    <div className="mobile-format-bar" role="toolbar" aria-label={t('Formato')}>
      {BUTTONS.map((button) => (
        <IconButton key={button.id} icon={button.icon} label={t(button.label)} onClick={() => run(button.id)} />
      ))}
      <span className="format-separator" />
      <IconButton icon="paperclip" label={t('Adjuntar')} onClick={() => shell.notify(t('Adjuntar todavía no está disponible'), 'info')} />
    </div>
  );
}
