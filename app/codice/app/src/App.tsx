// Raíz de la interfaz común: bienvenida, apertura de vault y disposición del shell
//.
import { useEffect, useRef, useState } from 'react';
import type { Platform } from './platform.ts';
import { ConfirmDelete, ImportNotesDialog, Settings, VaultManager, VaultMenu, VersionHistory, Welcome, ConflictResolver } from './dialogs/index.ts';
import { Button, Modal, NoticeHost, TextField } from './components/index.ts';
import { ShellProvider, useShell, useShellState } from './shell/AppState.ts';
import { DesktopLayout } from './shell/desktop/DesktopLayout.tsx';
import { MobileLayout } from './shell/mobile/MobileLayout.tsx';
import { CommandPalette } from './shell/palette/CommandPalette.tsx';
import { QuickSwitcher } from './shell/palette/QuickSwitcher.tsx';
import { t } from './i18n/index.ts';

export function App(p: { platform: Platform }) {
  const runtime = useShellState(p.platform);
  const settings = runtime.settings;

  if (settings === null) return null;

  if (runtime.phase === 'ready' && runtime.shell !== null) {
    return (
      <ShellProvider value={runtime.shell}>
        <Ready mobile={runtime.mobile} />
        <NoticeHost />
      </ShellProvider>
    );
  }

  if (runtime.phase === 'manager') {
    return (
      <>
        <VaultManager
          platform={p.platform}
          settings={settings}
          onSettingsChange={runtime.onSettingsChange}
          current={runtime.currentRef}
          missing={runtime.missing ?? undefined}
          onOpened={runtime.onOpened}
          onClose={runtime.closeManager}
        />
        <NoticeHost />
      </>
    );
  }

  if (runtime.phase === 'welcome') {
    return (
      <>
        <Welcome
          platform={p.platform}
          settings={settings}
          onSettingsChange={runtime.onSettingsChange}
          onOpened={runtime.onOpened}
        />
        <NoticeHost />
      </>
    );
  }

  return null;
}

function Ready(p: { mobile: boolean }) {
  const shell = useShell();

  const [importing, setImporting] = useState(false);
  return (
    <>
      {p.mobile ? <MobileLayout /> : <DesktopLayout />}
      <OpenNoteCommand />

      {shell.paletteOpen ? <CommandPalette /> : null}
      {shell.switcher !== null ? <QuickSwitcher /> : null}

      {shell.settingsSection !== null ? (
        <Settings
          platform={shell.platform}
          host={shell.host}
          settings={shell.settings}
          onSettingsChange={shell.applySettings}
          vault={shell.ref}
          onVaultLinked={(ref) => shell.reopenVault(ref)}
          theme={{
            active: shell.theme.active,
            list: shell.theme.list,
            issues: shell.theme.issues,
            contrast: shell.theme.contrast,
          }}
          sync={{ lastCycleAt: shell.sync.lastCycleAt, blockedDeletes: shell.sync.blocked }}
          onOpenSync={() => {
            shell.closeSettings();
            shell.openSyncView();
          }}
          onSelectTheme={(name) => void shell.setTheme(name)}
          onCreateTheme={(name) => shell.createTheme(name)}
          onImportTheme={() => shell.importTheme()}
          onReloadThemes={() => shell.reloadThemes()}
          initialSection={shell.settingsSection ?? 'appearance'}
          onClose={() => shell.closeSettings()}
        />
      ) : null}

      {shell.vaultMenuAnchor !== null ? (
        <VaultMenu
          anchor={shell.vaultMenuAnchor}
          settings={shell.settings}
          current={shell.ref}
          onSwitch={(target) => void shell.switchVault(target)}
          onManage={() => {
            shell.closeVaultMenu();
            shell.openManager();
          }}
          onImport={
            shell.platform.importNotion === undefined
              ? undefined
              : () => {
                  shell.closeVaultMenu();
                  setImporting(true);
                }
          }
          onCloseVault={() => {
            shell.closeVaultMenu();
            void shell.closeVault();
          }}
          onClose={() => shell.closeVaultMenu()}
        />
      ) : null}

      {importing ? (
        <ImportNotesDialog
          platform={shell.platform}
          host={shell.host}
          settings={shell.settings}
          onSettingsChange={shell.applySettings}
          onOpened={(ref) => void shell.switchVault(ref)}
          onClose={() => setImporting(false)}
        />
      ) : null}

      {shell.conflicts.length > 0 && shell.conflict !== null ? (
        <ConflictResolver
          host={shell.host}
          copy={shell.conflict}
          onResolved={() => shell.closeConflict()}
          onClose={() => shell.closeConflict()}
        />
      ) : null}

      {shell.historyPath !== null ? (
        <VersionHistory
          host={shell.host}
          path={shell.historyPath}
          currentText={shell.documents.get(shell.historyPath)?.text ?? ''}
          onRestore={(text) => shell.restore(shell.historyPath!, text)}
          onClose={() => shell.closeHistory()}
        />
      ) : null}

      <ConfirmDeleteHost />
      <NewFolderDialog />

      {shell.managerOpen ? (
        <VaultManager
          platform={shell.platform}
          settings={shell.settings}
          onSettingsChange={shell.applySettings}
          current={shell.ref}
          missing={shell.missing ?? undefined}
          onOpened={(ref) => void shell.switchVault(ref)}
          onCloseCurrent={shell.closeVault}
          onClose={() => shell.closeManager()}
        />
      ) : null}
    </>
  );
}

/** Abre la nota que pide el anfitrión (búsqueda de la suite o tarea de nota); avisa si ya no está. */
function OpenNoteCommand() {
  const shell = useShell();
  const shellRef = useRef(shell);
  shellRef.current = shell;

  useEffect(() => {
    const onOpenNote = shell.platform.onOpenNote;
    if (onOpenNote === undefined) return;
    return onOpenNote((path) => {
      const current = shellRef.current;
      void current.host
        .stat(path)
        .then((stat) => {
          if (stat === null) {
            current.notify(t('La nota «{path}» ya no está disponible.', { path }), 'warning');
            return;
          }
          current.openPath(path);
        })
        .catch((error: unknown) => {
          current.notify(
            t('No se ha podido abrir «{path}»: {detail}', {
              path,
              detail: error instanceof Error ? error.message : String(error),
            }),
            'error',
          );
        });
    });
  }, [shell.platform]);

  return null;
}

/** Confirmación de borrado para la barra de vistas y los menús. */
function ConfirmDeleteHost() {
  const shell = useShell();
  const target = shell.deleteTarget;
  if (target === null) return null;
  const folder =
    [...shell.files.keys()].some((path) => path.startsWith(`${target}/`)) || shell.folders.folders.includes(target);
  const name = target.slice(target.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  const noteCount = [...shell.files.keys()].filter((path) => path.startsWith(`${target}/`)).length;
  return (
    <ConfirmDelete
      name={name}
      kind={folder ? 'folder' : 'file'}
      noteCount={noteCount}
      onConfirm={() => {
        const path = target;
        shell.closeDelete();
        void shell.trash(path);
      }}
      onClose={() => shell.closeDelete()}
    />
  );
}

/** Solicitud de nombre para «Carpeta nueva». */
function NewFolderDialog() {
  const shell = useShell();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!shell.newFolderPrompt) return null;

  const submit = async (): Promise<void> => {
    if (name.trim() === '') {
      setError(t('Escribe un nombre para la carpeta.'));
      return;
    }
    try {
      await shell.createFolder('', name.trim());
      setName('');
      shell.closeNewFolder();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('No se ha podido crear la carpeta.'));
    }
  };

  return (
    <Modal
      title={t('Carpeta nueva')}
      width={440}
      onClose={() => {
        setError(null);
        shell.closeNewFolder();
      }}
      footer={
        <>
          <Button variant="secondary" onClick={() => shell.closeNewFolder()}>
            {t('Cancelar')}
          </Button>
          <Button variant="primary" onClick={() => void submit()}>
            {t('Crear carpeta')}
          </Button>
        </>
      }
    >
      <div className="dialog-form">
        <TextField
          label={t('Nombre')}
          value={name}
          error={error}
          autoFocus
          placeholder={t('Cuaderno')}
          onChange={(value) => {
            setName(value);
            setError(null);
          }}
          onSubmit={() => void submit()}
          onCancel={() => shell.closeNewFolder()}
        />
      </div>
     </Modal>
   );
 }


