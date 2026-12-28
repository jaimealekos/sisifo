// Botón «Nueva lista» al final del tablero.
import { Icon } from '@suite/ui';
import { t } from '../i18n/index.ts';

export interface NewListButtonProps {
  onClick(): void;
}

export function NewListButton(p: NewListButtonProps) {
  return (
    <button
      type="button"
      className="todo-new-list"
      title={t('Nueva lista (Ctrl+Mayús+N)')}
      onClick={p.onClick}
    >
      <Icon name="plus" size={16} />
      <span>{t('Nueva lista')}</span>
    </button>
  );
}
