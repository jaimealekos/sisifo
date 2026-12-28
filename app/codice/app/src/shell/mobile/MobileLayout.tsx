// Disposición de iPhone.
import { useState } from 'react';
import { Menu, type MenuItem } from '../../components/index.ts';
import { NoteView } from '../views/NoteView.tsx';
import { useShell } from '../AppState.ts';
import { t } from '../../i18n/index.ts';
import { SYNC_VIEW_PATH } from '../views/sync/sync-model.ts';
import { BottomBar } from './BottomBar.tsx';
import { Drawer } from './Drawer.tsx';
import { FormatBar } from './FormatBar.tsx';
import { ResumePill } from './ResumePill.tsx';
import { TopBar } from './TopBar.tsx';
import { TabSwitcher } from './TabSwitcher.tsx';

export function MobileLayout() {
  const shell = useShell();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [tabsOpen, setTabsOpen] = useState(false);
  const [actions, setActions] = useState<{ x: number; y: number } | null>(null);
  const editing = shell.activeTab?.mode === 'edit' && shell.activeKind !== 'image' && shell.activeKind !== 'other';

  const run = (id: string): void => {
    if (id === 'switcher') shell.openSwitcher();
    else if (id === 'search') shell.openSearch('');
    else if (id === 'palette') shell.openPalette();
    else if (id === 'history') shell.openHistory();
    else if (id === 'export-pdf') void shell.exportPdf();
    else if (id === 'settings') shell.openSettings('appearance');
    else if (id === 'delete' && shell.activePath !== null) shell.requestDelete(shell.activePath);
  };

  const items: MenuItem[] = [
    { id: 'switcher', label: t('Selector rápido'), icon: 'file-search' },
    { id: 'search', label: t('Buscar en el vault'), icon: 'search' },
    { id: 'palette', label: t('Paleta de comandos'), icon: 'terminal' },
    { id: 'history', label: t('Historial de versiones'), icon: 'rotate-ccw-clock' },
    { id: 'settings', label: t('Ajustes'), icon: 'settings' },
  ];
  if (shell.canExportPdf) items.push({ id: 'export-pdf', label: t('Exportar a PDF'), icon: 'file-down' });
  // Como en la cabecera de escritorio: solo con una nota abierta, al final y separada.
  if (shell.activePath !== null && shell.activePath !== SYNC_VIEW_PATH) {
    items.push({ id: 'delete', label: t('Eliminar nota…'), icon: 'trash', danger: true, separatorBefore: true });
  }

  return (
    <div className="mobile">
      <TopBar onOpenDrawer={() => setDrawerOpen(true)} onActions={() => setActions({ x: 300, y: 48 })} />
      <ResumePill />
      <main className="mobile-content">
        <NoteView />
      </main>
      {editing ? <FormatBar /> : <BottomBar onOpenTabs={() => setTabsOpen(true)} onActions={() => setActions({ x: 300, y: 700 })} />}
      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      {tabsOpen ? <TabSwitcher onClose={() => setTabsOpen(false)} /> : null}
      {actions !== null ? (
        <Menu
          items={items}
          anchor={actions}
          onClose={() => setActions(null)}
          onSelect={run}
        />
      ) : null}
    </div>
  );
}
