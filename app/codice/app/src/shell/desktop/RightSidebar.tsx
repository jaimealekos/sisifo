// Barra lateral derecha: esquema de la nota activa.
import { Icon } from '../../components/index.ts';
import { useShell } from '../AppState.ts';
import { t } from '../../i18n/index.ts';

export function RightSidebar() {
  const shell = useShell();
  if (!shell.workspace.rightOpen) return null;
  return (
    <aside className="right-sidebar">
      <div className="right-header">
        <Icon name="list-tree" size={16} /> {t('Esquema')}
      </div>
      {shell.headings.length === 0 ? (
        <p className="outline-empty">{t('Esta nota no tiene títulos.')}</p>
      ) : (
        <div className="outline">
          {shell.headings.map((heading) => (
            <button
              key={`${heading.slug}-${heading.line}`}
              type="button"
              className={`outline-row outline-level-${heading.level}`}
              onClick={() => shell.scrollToHeading(heading.line)}
            >
              {heading.text}
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
