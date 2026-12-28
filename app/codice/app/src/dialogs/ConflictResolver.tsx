// Resolución de conflicto.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { VaultHost } from '../platform.ts';
import { combineBlocks, conflictBlocks, type ConflictBlock, type ConflictCopy } from '../documents/index.ts';
import { Button, Icon, Modal, Notice } from '../components/index.ts';
import { locale, t } from '../i18n/index.ts';
import { messageOf } from './logic.ts';

const decoder = new TextDecoder();
const encoder = new TextEncoder();

type Side = 'mine' | 'theirs';

export function ConflictResolver(p: {
  host: VaultHost;
  copy: ConflictCopy;
  onResolved: () => void;
  onClose: () => void;
}) {
  const [blocks, setBlocks] = useState<ConflictBlock[] | null>(null);
  const [choices, setChoices] = useState<(Side | null)[]>([]);
  const [localMtime, setLocalMtime] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      p.host.read(p.copy.path),
      p.host.read(p.copy.originalPath),
      p.host.stat(p.copy.originalPath),
    ])
      .then(([copyBytes, originalBytes, originalStat]) => {
        if (!active) return;
        const parsed = conflictBlocks(decoder.decode(copyBytes), decoder.decode(originalBytes));
        setBlocks(parsed);
        setChoices(new Array<Side | null>(countDiffer(parsed)).fill(null));
        setLocalMtime(originalStat?.mtime ?? null);
      })
      .catch((cause: unknown) => {
        if (active) setError(messageOf(cause));
      });
    return () => {
      active = false;
    };
  }, [p.host, p.copy.path, p.copy.originalPath]);

  const differCount = useMemo(() => (blocks === null ? 0 : countDiffer(blocks)), [blocks]);
  const chosen = choices.filter((choice) => choice !== null).length;
  const ready = differCount > 0 && chosen === differCount;

  const setAll = (choice: Side): void => {
    setChoices(new Array<Side | null>(differCount).fill(choice));
  };

  const chooseBlock = (differIndex: number, choice: Side): void => {
    setChoices((current) => {
      const next = [...current];
      next[differIndex] = choice;
      return next;
    });
  };

  const save = async (): Promise<void> => {
    if (blocks === null || !ready) return;
    setSaving(true);
    try {
      const combined = combineBlocks(blocks, choices as Side[]);
      await p.host.write(p.copy.originalPath, encoder.encode(combined));
      p.host.notifyLocalChange(p.copy.originalPath);
      await p.host.trash(p.copy.path);
      p.host.notifyLocalChange(p.copy.path);
      p.onResolved();
    } catch (cause) {
      setError(messageOf(cause));
      setSaving(false);
    }
  };

  const discard = async (): Promise<void> => {
    setSaving(true);
    try {
      await p.host.trash(p.copy.path);
      p.host.notifyLocalChange(p.copy.path);
      p.onResolved();
    } catch (cause) {
      setError(messageOf(cause));
      setSaving(false);
    }
  };

  return (
    <Modal
      title={t('Resolver conflicto')}
      width={1240}
      height={640}
      onClose={p.onClose}
      footer={
        <>
          <Button variant="ghost" onClick={p.onClose}>
            {t('Decidir más tarde')}
          </Button>
          <span className="spacer" />
          {blocks !== null && differCount === 0 ? (
            <Button variant="danger" disabled={saving} onClick={() => void discard()}>
              {t('Descartar la copia')}
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setAll('theirs')}>
                {t('Quedarme con la del {device}', { device: p.copy.device })}
              </Button>
              <Button variant="secondary" onClick={() => setAll('mine')}>
                {t('Quedarme con la mía')}
              </Button>
              <Button
                variant="primary"
                disabled={!ready}
                loading={saving}
                loadingText={t('Guardando…')}
                onClick={() => void save()}
              >
                {t('Guardar combinación ({chosen} de {total})', { chosen, total: differCount })}
              </Button>
            </>
          )}
        </>
      }
    >
      {error !== null ? <Notice kind="error" message={error} /> : null}
      {blocks === null ? (
        <p className="field-help">{t('Cargando el conflicto…')}</p>
      ) : (
        <div className="conflict">
          <Column
            blocks={blocks}
            choices={choices}
            side="mine"
            onChoose={chooseBlock}
            header={
              <div className="conflict-header">
                <Icon name="monitor" size={16} />
                <span className="conflict-device">{t('Este equipo')}</span>
                {localMtime !== null ? <span className="conflict-date">{formatDate(localMtime)}</span> : null}
                <span className="badge">{t('Tuya')}</span>
              </div>
            }
          />
          <Column
            blocks={blocks}
            choices={choices}
            side="theirs"
            onChoose={chooseBlock}
            header={
              <div className="conflict-header">
                <Icon name={deviceIcon(p.copy.device)} size={16} />
                <span className="conflict-device">{p.copy.device}</span>
                <span className="conflict-date">{p.copy.stamp}</span>
              </div>
            }
          />
        </div>
      )}
    </Modal>
  );
}

/** Una de las dos columnas del conflicto; la única diferencia entre ambas es el lado que pinta. */
function Column(p: {
  blocks: ConflictBlock[];
  choices: (Side | null)[];
  side: Side;
  onChoose: (differIndex: number, choice: Side) => void;
  header: ReactNode;
}) {
  return (
    <div className="conflict-column">
      {p.header}
      {p.blocks.map((block, index) => {
        if (block.kind === 'same') {
          return (
            <pre key={index} className="conflict-lines">
              {block.lines.join('\n')}
            </pre>
          );
        }
        const position = indexDiffer(p.blocks, index);
        const lines = p.side === 'mine' ? block.mine : block.theirs;
        return (
          <div key={index} className={`conflict-block${p.choices[position] === p.side ? ' is-chosen' : ''}`}>
            <pre className="conflict-lines">{lines.join('\n')}</pre>
            <Button variant="secondary" onClick={() => p.onChoose(position, p.side)}>
              {t('Usar este bloque')}
            </Button>
          </div>
        );
      })}
    </div>
  );
}

function countDiffer(blocks: ConflictBlock[]): number {
  return blocks.reduce((count, block) => (block.kind === 'differ' ? count + 1 : count), 0);
}

function indexDiffer(blocks: ConflictBlock[], target: number): number {
  let differ = -1;
  for (let index = 0; index <= target; index += 1) {
    if (blocks[index]?.kind === 'differ') differ += 1;
  }
  return differ;
}

function deviceIcon(device: string): 'monitor' | 'smartphone' {
  return device.toLowerCase().includes('iphone') ? 'smartphone' : 'monitor';
}

function formatDate(mtime: number): string {
  return new Date(mtime).toLocaleString(locale(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
