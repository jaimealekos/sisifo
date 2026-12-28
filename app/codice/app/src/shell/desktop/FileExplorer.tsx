// Explorador de archivos.
import { useMemo, useRef, useState } from 'react';
import {
  ConfirmDelete,
  IconPicker,
} from '../../dialogs/index.ts';
import { IconButton, Menu, Tree, type MenuItem, type TreeItem, type TreeRename } from '../../components/index.ts';
import { msg, t } from '../../i18n/index.ts';
import type { TreeNode } from '../../vault/index.ts';
import { useShell } from '../AppState.ts';

const SORT_OPTIONS: { id: string; label: string; order: 'name-asc' | 'name-desc' | 'mtime-desc' | 'mtime-asc' }[] = [
  { id: 'name-asc', label: msg('Nombre A–Z'), order: 'name-asc' },
  { id: 'name-desc', label: msg('Nombre Z–A'), order: 'name-desc' },
  { id: 'mtime-desc', label: msg('Modificado (reciente primero)'), order: 'mtime-desc' },
  { id: 'mtime-asc', label: msg('Modificado (antiguo primero)'), order: 'mtime-asc' },
];

interface Flat {
  items: TreeItem[];
  folders: Set<string>;
}

function flatten(tree: TreeNode, expanded: string[], activePath: string | null): Flat {
  const items: TreeItem[] = [];
  const folders = new Set<string>();
  const walk = (node: TreeNode): void => {
    const isFolder = node.kind === 'folder';
    if (isFolder) folders.add(node.path);
    items.push({
      id: node.path,
      label: node.label === '' ? node.path : node.label,
      icon: node.icon,
      badge: node.ext !== '' && node.ext !== 'md' ? node.ext.toUpperCase() : undefined,
      depth: node.depth - 1,
      expandable: isFolder,
      expanded: expanded.includes(node.path),
      selected: node.path === activePath,
      muted: !isFolder,
    });
    if (isFolder && expanded.includes(node.path)) {
      for (const child of node.children) walk(child);
    }
  };
  for (const child of tree.children) walk(child);
  return { items, folders };
}

export function FileExplorer() {
  const shell = useShell();
  const [menu, setMenu] = useState<{ id: string; at: { x: number; y: number } } | null>(null);
  const [sortMenu, setSortMenu] = useState<{ x: number; y: number } | null>(null);
  const [rename, setRename] = useState<TreeRename | null>(null);
  // Valor vigente del renombrado: los manejadores se crean al abrirlo y no ven renders posteriores.
  const renameValue = useRef('');
  // Evita un segundo intento (Intro y luego perder el foco) mientras el primero está en curso.
  const renaming = useRef(false);
  const [confirm, setConfirm] = useState<string | null>(null);

  const flat = useMemo(
    () => flatten(shell.tree, shell.workspace.expanded, shell.activePath),
    [shell.tree, shell.workspace.expanded, shell.activePath],
  );

  const isFolder = (id: string): boolean => flat.folders.has(id);

  const menuItems = (id: string): MenuItem[] => {
    if (isFolder(id)) {
      const root = !id.includes('/');
      const items: MenuItem[] = [
        { id: 'new-note', label: t('Nota nueva'), icon: 'square-pen', shortcut: 'Ctrl+N' },
        { id: 'new-folder', label: t('Carpeta nueva'), icon: 'folder-plus' },
      ];
      if (root) items.push({ id: 'icon', label: t('Cambiar icono…'), icon: 'shapes' });
      items.push(
        { id: 'rename', label: t('Renombrar'), icon: 'pencil', shortcut: 'F2' },
        { id: 'move', label: t('Mover a…'), icon: 'folder-input' },
      );
      if (shell.platform.revealInSystem !== undefined) {
        items.push({ id: 'reveal', label: t('Mostrar en el Explorador de Windows'), icon: 'folder-open' });
      }
      items.push(
        { id: 'copy', label: t('Copiar ruta'), icon: 'copy' },
        { id: 'delete', label: t('Eliminar'), icon: 'trash', danger: true, separatorBefore: true },
      );
      return items;
    }
    const items: MenuItem[] = [
      { id: 'open-new', label: t('Abrir en pestaña nueva'), icon: 'square-plus' },
      { id: 'rename', label: t('Renombrar'), icon: 'pencil', shortcut: 'F2' },
      { id: 'move', label: t('Mover a…'), icon: 'folder-input' },
      { id: 'duplicate', label: t('Duplicar'), icon: 'copy-plus' },
      { id: 'history', label: t('Historial de versiones'), icon: 'rotate-ccw-clock' },
    ];
    if (shell.platform.revealInSystem !== undefined) {
      items.push({ id: 'reveal', label: t('Mostrar en el Explorador de Windows'), icon: 'folder-open' });
    }
    items.push(
      { id: 'copy', label: t('Copiar ruta'), icon: 'copy' },
      { id: 'delete', label: t('Eliminar'), icon: 'trash', danger: true, separatorBefore: true },
    );
    return items;
  };

  const onSelect = (id: string, action: string): void => {
    if (action === 'new-note') void shell.createNote(id);
    else if (action === 'new-folder') shell.openNewFolder();
    else if (action === 'icon') {
      const icon = shell.folders.icons[id] ?? null;
      shell.openIconPicker(id, icon);
    } else if (action === 'rename') {
      const name = id.slice(id.lastIndexOf('/') + 1).replace(/\.md$/i, '');
      renameValue.current = name;
      renaming.current = false;
      setRename({
        id,
        value: name,
        error: null,
        onChange: (value) => {
          renameValue.current = value;
          setRename((current) => (current === null ? null : { ...current, value, error: null }));
        },
        onSubmit: () => {
          if (renaming.current) return;
          const value = renameValue.current.trim();
          if (value === '' || value === name) {
            setRename(null);
            return;
          }
          renaming.current = true;
          void shell
            .rename(id, value)
            .then(() => setRename(null))
            .catch((cause: unknown) =>
              setRename((current) =>
                current === null
                  ? null
                  : {
                    ...current,
                    error: cause instanceof Error ? cause.message : t('No se ha podido renombrar.'),
                  },
              ),
            )
            .finally(() => {
              renaming.current = false;
            });
        },
        onCancel: () => {
          renaming.current = true; // el blur al desmontar no debe confirmar lo cancelado
          setRename(null);
        },
      });
    } else if (action === 'move') shell.openFolderSwitcher(id);
    else if (action === 'duplicate') void shell.duplicate(id);
    else if (action === 'reveal') void shell.platform.revealInSystem?.(shell.host, id);
    else if (action === 'copy') {
      const copied = navigator.clipboard?.writeText(id);
      if (copied !== undefined) {
        void copied.catch(() => shell.notify(t('No se ha podido copiar al portapapeles'), 'error'));
      }
    }
    else if (action === 'open-new') shell.openPath(id, { newTab: true });
    else if (action === 'history') shell.openHistory();
    else if (action === 'delete') setConfirm(id);
  };

  const confirmName = confirm === null ? '' : confirm.slice(confirm.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  const confirmKind = confirm !== null && isFolder(confirm) ? 'folder' : 'file';
  const noteCount =
    confirm === null ? 0 : [...shell.files.keys()].filter((path) => path.startsWith(`${confirm}/`)).length;

  return (
    <div className="file-explorer">
      <div className="explorer-buttons">
        <IconButton icon="square-pen" label={t('Nota nueva (Ctrl+N)')} onClick={() => void shell.createNote('')} />
        <IconButton icon="folder-plus" label={t('Carpeta nueva')} onClick={() => shell.openNewFolder()} />
        <IconButton
          icon="arrow-up-down"
          label={t('Cambiar orden')}
          onClick={(event) => {
            const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
            setSortMenu({ x: rect.left, y: rect.bottom });
          }}
        />
        <IconButton
          icon={shell.workspace.expanded.length === 0 ? 'chevrons-up-down' : 'chevrons-down-up'}
          label={shell.workspace.expanded.length === 0 ? t('Desplegar todo') : t('Plegar todo')}
          onClick={() => shell.dispatch({ type: 'collapse-all' })}
        />
      </div>
      <Tree
        label={t('Explorador de archivos')}
        items={flat.items}
        onActivate={(id, event) => shell.activateTreeItem(id, event.ctrl)}
        onToggle={(id) => shell.toggleExpanded(id)}
        onContextMenu={(id, at) => setMenu({ id, at })}
        onRename={rename ?? undefined}
        draggable={{
          onDrop: (draggedId, targetId) => {
            const target = isFolder(targetId)
              ? targetId
              : targetId.includes('/')
                ? targetId.slice(0, targetId.lastIndexOf('/'))
                : '';
            void shell.move(draggedId, target);
          },
        }}
      />
      {menu !== null ? (
        <Menu
          items={menuItems(menu.id)}
          anchor={menu.at}
          onClose={() => setMenu(null)}
          onSelect={(action) => onSelect(menu.id, action)}
        />
      ) : null}
      {sortMenu !== null ? (
        <Menu
          items={SORT_OPTIONS.map((option) => ({
            id: option.id,
            label: t(option.label),
            checked: shell.sortOrder === option.order,
          }))}
          anchor={sortMenu}
          onClose={() => setSortMenu(null)}
          onSelect={(id) => {
            const option = SORT_OPTIONS.find((entry) => entry.id === id);
            if (option !== undefined) shell.setSortOrder(option.order);
          }}
        />
      ) : null}
      {confirm !== null ? (
        <ConfirmDelete
          name={confirmName}
          kind={confirmKind}
          noteCount={noteCount}
          onConfirm={() => {
            const path = confirm;
            setConfirm(null);
            void shell.trash(path);
          }}
          onClose={() => setConfirm(null)}
        />
      ) : null}
      {shell.iconPicker !== null ? (
        <IconPicker
          folder={shell.iconPicker.folder}
          current={shell.iconPicker.current}
          onPick={(icon) => void shell.setIcon(shell.iconPicker!.folder, icon)}
          onClose={() => shell.closeIconPicker()}
        />
      ) : null}
    </div>
  );
}
