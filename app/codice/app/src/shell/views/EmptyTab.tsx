// Pestaña vacía.
import { t } from '../../i18n/index.ts';

export function EmptyTab(p: { message?: string }) {
  return (
    <div className="empty-tab">
      <p className="empty-tab-title">{p.message ?? t('Nueva pestaña')}</p>
      <p className="empty-tab-hint">{t('Abre una nota desde el explorador o el selector rápido (Ctrl+O).')}</p>
    </div>
  );
}
