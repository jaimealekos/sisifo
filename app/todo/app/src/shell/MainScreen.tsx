// Pantalla principal: cabecera + banda de avisos + tablero de columnas. Compone los hooks por responsabilidad.
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Notice } from '@suite/ui';
import { listOfTask } from '@todo/core';
import type { ImportResult } from '@todo/core';
import { t } from '../i18n/index.ts';
import type { TodoApi, TodoState } from '../platform.ts';
import { Board } from '../board/Board.tsx';
import { ImportDialog } from '../import/ImportDialog.tsx';
import { TaskMenu } from '../tasks/TaskMenu.tsx';
import { useListActions } from '../tasks/useListActions.ts';
import { useListKeys } from '../tasks/useListKeys.ts';
import { useLists } from '../tasks/useLists.ts';
import { useTaskActions } from '../tasks/useTaskActions.ts';
import { Header } from './Header.tsx';
import { Settings } from './Settings.tsx';
import { UndoToast } from './UndoToast.tsx';
import { focusAddInput, focusListbox, revealColumnSoon } from './focus.ts';
import { useReloadSelection } from './useReloadSelection.ts';
import { useWindowCommands } from './useWindowCommands.ts';

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export interface MainScreenProps {
  api: TodoApi;
  state: TodoState;
  onState: Dispatch<SetStateAction<TodoState | null>>;
  /** Venir de la bienvenida pidiendo importar: abre el diálogo de ficheros al entrar. */
  autoImport?: boolean;
  onAutoImportDone?: () => void;
}

export function MainScreen(p: MainScreenProps) {
  const controller = useLists(p.api, p.state.markdown ?? '');
  const [importPreview, setImportPreview] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [openResultError, setOpenResultError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [taskEditingId, setTaskEditingId] = useState<string | null>(null);
  const [titleEditingId, setTitleEditingId] = useState<string | null>(null);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [taskDragging, setTaskDragging] = useState(false);
  const [rowMenu, setRowMenu] = useState<{ taskId: string; anchor: { x: number; y: number } | HTMLElement } | null>(
    null,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [polite, setPolite] = useState('');
  const [assertive, setAssertive] = useState('');

  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const selectedIdRef = useRef<string | null>(null);
  const taskEditingRef = useRef<string | null>(null);
  const titleEditingRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  taskEditingRef.current = taskEditingId;
  titleEditingRef.current = titleEditingId;
  // Recarga externa en espera mientras se arrastra una fila o hay un menú de fila abierto (§4.15).
  const busyRef = useRef(false);
  busyRef.current = taskDragging || rowMenu !== null;

  const reload = useReloadSelection({
    controller,
    selectedIdRef,
    taskEditingRef,
    titleEditingRef,
    extraBusyRef: busyRef,
    setSelectedId,
    setToast,
    setPolite,
  });

  const tasks = useTaskActions({
    controller,
    selectedId,
    setSelectedId,
    setTaskEditingId,
    setTitleEditingId,
    setToast,
    setPolite,
    setAssertive,
    reload: reload.reload,
    takePendingReload: reload.takePendingReload,
    setPendingEdit: reload.setPendingEdit,
  });

  const lists = useListActions({
    controller,
    setSelectedId,
    setTaskEditingId,
    setTitleEditingId,
    setToast,
    setPolite,
    setAssertive,
    reload: reload.reload,
    takePendingReload: reload.takePendingReload,
  });

  /** Columna de la tarea elegida, la que tiene el foco o la primera. */
  const targetColumn = useCallback((): string | undefined => {
    const selected = selectedIdRef.current;
    return (
      (selected === null ? undefined : listOfTask(controllerRef.current.lists, selected)?.id) ??
      controllerRef.current.lists[0]?.id
    );
  }, []);

  const focusAdd = useCallback(
    (listId: string | null) => {
      const target = listId ?? targetColumn();
      if (target === undefined) return;
      revealColumnSoon(target);
      focusAddInput(target);
    },
    [targetColumn],
  );

  const win = useWindowCommands({
    api: p.api,
    state: p.state,
    onState: p.onState,
    onNewTask: () => {
      const target = targetColumn();
      if (target === undefined) return;
      revealColumnSoon(target);
      focusAddInput(target);
    },
    onFolderChanged: (next) => {
      p.onState(next);
      setSelectedId(null);
      setToast(null);
      reload.reloadImmediate(next.markdown ?? '');
    },
  });

  useEffect(() => p.api.onFileChanged(reload.handleFileChanged), [p.api, reload.handleFileChanged]);

  useEffect(
    () =>
      p.api.onOpenResult((target) => {
        const current = controllerRef.current.lists;
        const list = current.find((candidate) => candidate.title === target.listTitle);
        const task =
          list?.tasks.find((candidate) => candidate.text === target.text && candidate.done === target.done) ??
          list?.tasks.find((candidate) => candidate.text === target.text);
        if (list === undefined || task === undefined) {
          setOpenResultError(t('La tarea «{task}» ya no existe.', { task: target.text }));
          return;
        }
        setOpenResultError(null);
        setSelectedId(task.id);
        setToast(null);
        revealColumnSoon(list.id);
        setTimeout(() => {
          focusListbox(list.id);
          const row = document.getElementById(`todo-row-${task.id}`);
          if (row !== null && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
        }, 0);
      }),
    [p.api],
  );

  const startImport = useCallback(() => {
    setImportError(null);
    p.api.pickImport().then(
      (result) => {
        if (result !== null) setImportPreview(result);
      },
      (cause: unknown) => setImportError(messageOf(cause)),
    );
  }, [p.api]);

  const autoImportStarted = useRef(false);
  useEffect(() => {
    if (p.autoImport !== true || autoImportStarted.current) return;
    autoImportStarted.current = true;
    p.onAutoImportDone?.();
    startImport();
  }, [p.autoImport, p.onAutoImportDone, startImport]);

  const confirmImport = useCallback(() => {
    const preview = importPreview;
    setImportPreview(null);
    if (preview === null) return;
    const added = controller.importLists(preview.lists);
    if (added.length === 0) return;
    setToast(t('Tareas importadas.'));
    setPolite(t('Tareas importadas.'));
  }, [controller, importPreview]);

  const onUndo = useCallback(() => {
    setToast(null);
    if (controller.undo()) setPolite(t('Cambio deshecho.'));
  }, [controller]);

  /** Aplica la recarga que quedó en espera al terminar un arrastre o cerrar el menú de fila. */
  const resumePendingReload = useCallback(() => {
    const pending = reload.takePendingReload();
    if (pending !== null) reload.reload(pending);
  }, [reload]);

  const onTaskDragChange = useCallback(
    (active: boolean) => {
      setTaskDragging(active);
      if (!active) resumePendingReload();
    },
    [resumePendingReload],
  );

  /** Abre el menú contextual de la fila elegida con el teclado (§4.9). */
  const openTaskMenu = useCallback(() => {
    const id = selectedIdRef.current;
    if (id === null) return;
    const row = document.getElementById(`todo-row-${id}`);
    const anchor: HTMLElement | { x: number; y: number } =
      row?.querySelector<HTMLElement>('.todo-text') ?? row ?? { x: 0, y: 0 };
    setRowMenu({ taskId: id, anchor });
  }, []);

  // Limpia la selección si la tarea ya no existe (borrar hechas, deshacer…).
  useEffect(() => {
    if (reload.justReselected.current || selectedId === null) return;
    if (listOfTask(controller.lists, selectedId) !== undefined) return;
    setSelectedId(null);
  }, [controller.lists, selectedId, reload]);

  // Cierra el menú de fila si su tarea desaparece (borrar, deshacer, recarga…).
  useEffect(() => {
    if (rowMenu !== null && listOfTask(controller.lists, rowMenu.taskId) === undefined) setRowMenu(null);
  }, [controller.lists, rowMenu]);

  useListKeys({
    enabled: !win.settingsOpen && !win.menuOpen && !columnMenuOpen && !taskDragging && rowMenu === null,
    lists: controller.lists,
    selectedId,
    onSelect: setSelectedId,
    onSelectColumn: (listId) => {
      revealColumnSoon(listId);
      focusListbox(listId);
    },
    onToggleDone: tasks.toggleDone,
    onToggleUrgent: tasks.toggleUrgent,
    onEdit: tasks.startEdit,
    onRemove: tasks.remove,
    onMoveBy: tasks.moveBy,
    onMoveColumn: lists.moveColumnBy,
    onMoveToList: tasks.moveToNeighbour,
    onOpenTaskMenu: openTaskMenu,
    onUndo,
    onOpenSettings: () => win.setSettingsOpen(true),
    onNewList: lists.newList,
    onFocusAdd: focusAdd,
  });

  const pendingCount = controller.lists.reduce(
    (total, list) => total + list.tasks.filter((task) => !task.done).length,
    0,
  );
  const filePath = p.state.folder === null ? '' : `${p.state.folder}\\tareas.md`;
  const menuList = rowMenu === null ? undefined : listOfTask(controller.lists, rowMenu.taskId);
  const menuTask = menuList?.tasks.find((task) => task.id === rowMenu?.taskId);

  return (
    <div className="todo-app">
      <Header
        title={filePath}
        pending={pendingCount}
        maximized={win.maximized}
        menuOpen={win.menuOpen}
        onMenuOpenChange={win.setMenuOpen}
        onMenuSelect={(id) => {
          if (id === 'new-list') lists.newList();
          else if (id === 'settings') win.setSettingsOpen(true);
          else win.changeFolder();
        }}
        onWindowControl={(action) => p.api.windowControl(action)}
      />
      <main className="todo-main" aria-labelledby="todo-title">
        <div className="todo-band">
          {controller.saveError === null ? null : (
            <Notice
              kind="error"
              message={controller.saveError}
              action={{ label: t('Reintentar'), onClick: controller.retry }}
            />
          )}
          {win.actionError === null ? null : (
            <Notice
              kind="error"
              message={win.actionError}
              action={{ label: t('Reintentar'), onClick: win.changeFolder }}
            />
          )}
          {importError === null ? null : <Notice kind="error" message={importError} onDismiss={() => setImportError(null)} />}
          {openResultError === null ? null : (
            <Notice kind="warning" message={openResultError} onDismiss={() => setOpenResultError(null)} />
          )}
        </div>
        <Board
          lists={controller.lists}
          ages={controller.ages}
          selectedId={selectedId}
          taskEditingId={taskEditingId}
          titleEditingId={titleEditingId}
          onAdd={tasks.add}
          onSelect={setSelectedId}
          onToggleDone={tasks.toggleDone}
          onToggleUrgent={tasks.toggleUrgent}
          onRemove={tasks.remove}
          onStartEdit={tasks.startEdit}
          onCommitEdit={tasks.commitEdit}
          onCancelEdit={tasks.finishEdit}
          onMoveTaskToList={tasks.dropToTaskList}
          onRemoveDone={tasks.removeDone}
          onFocusList={(listId) => {
            revealColumnSoon(listId);
            focusListbox(listId);
          }}
          onStartRename={lists.startRename}
          onCommitRename={lists.commitRename}
          onCancelRename={lists.finishTitleEdit}
          onRemoveList={lists.removeList}
          onMenuOpenChange={setColumnMenuOpen}
          onMoveColumn={lists.moveColumnTo}
          onNewList={lists.newList}
          onTaskMenu={(taskId, anchor) => {
            setSelectedId(taskId);
            setRowMenu({ taskId, anchor });
          }}
          onTaskDragChange={onTaskDragChange}
        />
        <div className="sr-only" aria-live="polite">
          {polite}
        </div>
        <div className="sr-only" aria-live="assertive">
          {assertive}
        </div>
      </main>
      {win.settingsOpen ? (
        <Settings
          settings={p.state.settings}
          folder={p.state.folder}
          embedded={p.state.embedded}
          onUpdate={win.updateSettings}
          onImport={() => {
            win.setSettingsOpen(false);
            startImport();
          }}
          onClose={() => win.setSettingsOpen(false)}
        />
      ) : null}
      {importPreview === null ? null : (
        <ImportDialog preview={importPreview} onConfirm={confirmImport} onCancel={() => setImportPreview(null)} />
      )}
      {rowMenu !== null && menuTask !== undefined ? (
        <TaskMenu
          task={menuTask}
          lists={controller.lists}
          anchor={rowMenu.anchor}
          onEdit={() => tasks.startEdit(rowMenu.taskId)}
          onToggleDone={() => tasks.toggleDone(rowMenu.taskId)}
          onToggleUrgent={() => tasks.toggleUrgent(rowMenu.taskId)}
          onMove={(toListId) => tasks.moveToTaskList(rowMenu.taskId, toListId)}
          onRemove={() => tasks.remove(rowMenu.taskId)}
          onClose={() => {
            setRowMenu(null);
            resumePendingReload();
          }}
        />
      ) : null}
      {toast === null ? null : <UndoToast message={toast} onUndo={onUndo} onClose={() => setToast(null)} />}
    </div>
  );
}
