// Icono genérico desde @suite/ui; lo ligado al formato de carpetas del vault de Codice
// se queda en la app.
export { Icon, ICON_NAMES, ICON_TAGS, type IconName } from '@suite/ui';

import { Icon, ICON_NAMES } from '@suite/ui';
import { interpretIcon } from '../vault/config.ts';

const FOLDER_ICON = 'folder';

/**
 * Icono de carpeta raíz pintado desde el valor de `folders.json`:
 * emoji como texto, Lucide con su color, y el icono de carpeta por defecto si el nombre
 * o el color no son válidos. El color no cambia con el puntero ni la selección.
 */
export function FolderIcon(p: { value: string; size?: number; className?: string }) {
  const icon = interpretIcon(p.value);
  const size = p.size ?? 16;
  if (icon.kind === 'emoji') {
    return (
      <span
        className={p.className === undefined ? 'folder-emoji' : `folder-emoji ${p.className}`}
        style={{ fontSize: size }}
        aria-hidden="true"
      >
        {icon.value}
      </span>
    );
  }
  const known = icon.kind === 'lucide' && ICON_NAMES.includes(icon.name);
  const color = known && icon.color !== null ? `var(--color-${icon.color})` : 'var(--text-muted)';
  return (
    <Icon
      name={known ? icon.name : FOLDER_ICON}
      size={size}
      className={p.className}
      style={{ color }}
    />
  );
}
