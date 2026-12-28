// Título de la nota editable.
import { useEffect, useRef, useState } from 'react';
import { TextField } from '../../components/index.ts';
import { useShell } from '../AppState.ts';
import { t } from '../../i18n/index.ts';

function baseName(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.replace(/\.md$/i, '');
}

export function InlineTitle(p: { path: string }) {
  const shell = useShell();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(() => baseName(p.path));
  const [error, setError] = useState<string | null>(null);
  const renameRequestRef = useRef(shell.renameRequest);

  useEffect(() => {
    setEditing(false);
    setValue(baseName(p.path));
    setError(null);
  }, [p.path]);

  // F2 / «Renombrar»: el shell pide entrar en edición del título.
  useEffect(() => {
    if (shell.renameRequest !== renameRequestRef.current) {
      renameRequestRef.current = shell.renameRequest;
      setEditing(true);
      setError(null);
    }
  }, [shell.renameRequest]);

  const commit = async (): Promise<void> => {
    if (value === baseName(p.path)) {
      setEditing(false);
      return;
    }
    try {
      await shell.rename(p.path, value);
      setEditing(false);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('No se ha podido renombrar la nota.'));
    }
  };

  return (
    <h1 className="inline-title">
      {editing ? (
        <span className="inline-title-field">
          <TextField
            label={t('Nombre de la nota')}
            hideLabel
            value={value}
            error={error}
            autoFocus
            onChange={(next) => {
              setValue(next);
              setError(null);
            }}
            onSubmit={() => void commit()}
            onCancel={() => {
              setEditing(false);
              setValue(baseName(p.path));
              setError(null);
            }}
          />
        </span>
      ) : (
        <button
          type="button"
          className="inline-title-text"
          title={t('Renombrar la nota')}
          onClick={() => setEditing(true)}
        >
          {baseName(p.path)}
        </button>
      )}
    </h1>
  );
}
