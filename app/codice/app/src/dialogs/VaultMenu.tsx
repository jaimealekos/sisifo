// Menú del botón del vault.
import type { DeviceSettings, VaultRef } from '../platform.ts';
import { Menu, type MenuItem } from '../components/index.ts';
import { t } from '../i18n/index.ts';

export function VaultMenu(p: {
  anchor: HTMLElement;
  settings: DeviceSettings;
  current: VaultRef;
  onSwitch: (ref: VaultRef) => void;
  onManage: () => void;
  /** Sin ella (PWA), el menú no ofrece importar. */
  onImport?: () => void;
  onCloseVault: () => void;
  onClose: () => void;
}) {
  const items: MenuItem[] = p.settings.recentVaults.map((vault) => ({
    id: vault.localId,
    label: vault.name,
    checked: vault.localId === p.current.localId,
  }));
  items.push({ id: 'manage', label: t('Gestionar vaults…'), icon: 'settings', separatorBefore: true });
  if (p.onImport !== undefined) items.push({ id: 'import', label: t('Importar notas…'), icon: 'file-down' });
  items.push({ id: 'close', label: t('Cerrar vault'), icon: 'log-out' });

  const select = (id: string): void => {
    if (id === 'manage') {
      p.onManage();
      return;
    }
    if (id === 'import') {
      p.onImport?.();
      return;
    }
    if (id === 'close') {
      p.onCloseVault();
      return;
    }
    const ref = p.settings.recentVaults.find((vault) => vault.localId === id);
    if (ref !== undefined) p.onSwitch(ref);
  };

  return (
    <Menu items={items} anchor={p.anchor} placement="above" onSelect={select} onClose={p.onClose} />
  );
}
