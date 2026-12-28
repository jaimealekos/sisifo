// Importar notas de Obsidian o de Notion.
import { useState } from 'react';
import type { DeviceSettings, NotionImportSummary, Platform, VaultHost } from '../platform.ts';
import { Button, Modal, Notice } from '../components/index.ts';
import { messageOf, withRecentVault, type OnOpened } from './logic.ts';
import { t } from '../i18n/index.ts';

type Phase =
  | { step: 'choose'; error: string | null }
  | { step: 'running'; done: number; total: number }
  | { step: 'done'; summary: NotionImportSummary };

export function ImportNotesDialog(p: {
  platform: Platform;
  host: VaultHost;
  settings: DeviceSettings;
  onSettingsChange: (settings: DeviceSettings) => void;
  onOpened: OnOpened;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ step: 'choose', error: null });
  const fail = (cause: unknown): void => setPhase({ step: 'choose', error: messageOf(cause) });

  const openFolder = async (): Promise<void> => {
    try {
      const ref = await p.platform.pickFolder();
      if (ref === null) return;
      p.onSettingsChange(withRecentVault(p.settings, ref));
      p.onClose();
      p.onOpened(ref);
    } catch (cause) {
      fail(cause);
    }
  };

  const importNotion = async (): Promise<void> => {
    setPhase({ step: 'running', done: 0, total: 0 });
    try {
      const summary = await p.platform.importNotion?.(p.host, (done, total) => setPhase({ step: 'running', done, total }));
      setPhase(summary == null ? { step: 'choose', error: null } : { step: 'done', summary });
    } catch (cause) {
      fail(cause);
    }
  };

  const running = phase.step === 'running';
  return (
    <Modal
      title={t('Importar notas')}
      width={560}
      // A mitad solo se sale con «Cancelar», para no cortar la importación sin querer.
      onClose={running ? () => {} : p.onClose}
      footer={
        running ? (
          <Button variant="secondary" onClick={() => void p.platform.cancelNotionImport?.().catch(fail)}>
            {t('Cancelar')}
          </Button>
        ) : (
          <Button variant={phase.step === 'done' ? 'primary' : 'secondary'} onClick={p.onClose}>
            {t('Cerrar')}
          </Button>
        )
      }
    >
      {phase.step === 'choose' ? (
        <ImportSources error={phase.error} onOpenFolder={() => void openFolder()} onNotion={() => void importNotion()} />
      ) : null}
      {phase.step === 'running' ? <ImportProgress done={phase.done} total={phase.total} /> : null}
      {phase.step === 'done' ? <ImportSummary summary={phase.summary} /> : null}
    </Modal>
  );
}

function ImportSources(p: { error: string | null; onOpenFolder: () => void; onNotion: () => void }) {
  return (
    <div className="dialog-form">
      <div className="welcome-options">
        <div className="welcome-option">
          <div className="welcome-option-text">
            <span className="welcome-option-title">Notion</span>{/* // sin traducir */}
            <span className="welcome-option-description">
              {t('Elige el ZIP que exporta Notion en «Markdown y CSV». Las notas van a una carpeta nueva de este vault.')}
            </span>
          </div>
          <Button variant="primary" onClick={p.onNotion}>
            {t('Elegir ZIP…')}
          </Button>
        </div>
        <div className="welcome-option">
          <div className="welcome-option-text">
            <span className="welcome-option-title">Obsidian</span>{/* // sin traducir */}
            <span className="welcome-option-description">
              {t('No hace falta importar: ábrela como vault y trabaja sobre la misma carpeta. No se copia nada.')}
            </span>
          </div>
          <Button variant="secondary" onClick={p.onOpenFolder}>
            {t('Abrir carpeta…')}
          </Button>
        </div>
      </div>
      {p.error !== null ? <Notice kind="error" message={p.error} /> : null}
    </div>
  );
}

function ImportProgress(p: { done: number; total: number }) {
  const percent = p.total === 0 ? 0 : Math.round((p.done / p.total) * 100);
  return (
    <div className="dialog-form">
      <div
        className="progress"
        role="progressbar"
        aria-label={t('Importar notas')}
        aria-valuemin={0}
        aria-valuemax={p.total}
        aria-valuenow={p.done}
      >
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <p className="dialog-text">
        {p.total === 0
          ? t('Leyendo el ZIP…')
          : t('Importando {done} de {total} ficheros', { done: p.done, total: p.total })}
      </p>
    </div>
  );
}

function ImportSummary(p: { summary: NotionImportSummary }) {
  const { name, notes, files, unreadable } = p.summary;
  return (
    <div className="dialog-form">
      <p className="dialog-text">{t('Importado en la carpeta «{name}».', { name })}</p>
      <p className="dialog-text">{t('Notas: {notes}. Otros ficheros: {files}.', { notes, files })}</p>
      {unreadable.length > 0 ? (
        <>
          <Notice kind="warning" message={t('No se pudieron leer del todo ({count}):', { count: unreadable.length })} />
          <ul className="import-unreadable">
            {unreadable.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
