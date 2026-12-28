// Formulario de conexión de un proveedor de calendario; lo comparten FirstRun y AddCalendar
//.
import { useEffect, useId, useRef, useState } from 'react';
import type { CalendarConfig, DiscoveredCalendar } from '@memento/core';
import { Button, Icon } from '../components/index.ts';
import type { MementoApi } from '../platform.ts';
import {
  emptySearchMessage,
  providerUsesEmail,
  resolveProviderServer,
  validateIcsUrl,
  validateProviderFields,
  type CalendarProvider,
} from './calendar-providers.ts';
import { errorMessage } from './messages.ts';
import { t } from '../i18n/index.ts';

type GoogleStep = 'idle' | 'waiting' | 'list';
type GoogleMode = 'choose' | 'view';

function countLabel(count: number): string {
  return count === 1 ? t('Añadir 1 calendario') : t('Añadir {count} calendarios', { count });
}

export function ConnectProvider(p: {
  api: MementoApi;
  provider: CalendarProvider;
  calendars: CalendarConfig[];
  googleClientConfigured: boolean;
  /** true en FirstRun: los calendarios descubiertos llegan marcados. */
  preselectAll?: boolean;
  onBack(): void;
  onOpenSettings(): void;
  onDone(): void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState(p.provider.server ?? '');
  const [showServer, setShowServer] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [icsUrl, setIcsUrl] = useState('');
  const [icsName, setIcsName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredCalendar[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [googleStep, setGoogleStep] = useState<GoogleStep>('idle');
  const [googleMode, setGoogleMode] = useState<GoogleMode>('choose');
  const [googleAccountId, setGoogleAccountId] = useState<string | null>(null);
  const [googleDiscovered, setGoogleDiscovered] = useState<DiscoveredCalendar[]>([]);
  const [googleSelected, setGoogleSelected] = useState<Set<string>>(new Set());
  const alive = useRef(true);
  const passwordId = useId();

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const selectionOf = (found: DiscoveredCalendar[]): Set<string> =>
    p.preselectAll === true ? new Set(found.map((calendar) => calendar.url)) : new Set();

  const search = () => {
    const validation = validateProviderFields(p.provider, { username, password, server });
    if (validation !== null) {
      setError(validation);
      return;
    }
    setBusy(true);
    setError(null);
    const resolvedServer = resolveProviderServer(p.provider, server);
    p.api.discoverCalDav({ username: username.trim(), password, urls: [resolvedServer] }).then(
      (found) => {
        if (!alive.current) return;
        setBusy(false);
        if (found.length === 0) {
          setDiscovered([]);
          setSelected(new Set());
          setError(emptySearchMessage(p.provider));
          return;
        }
        setDiscovered(found);
        setSelected(selectionOf(found));
      },
      (cause: unknown) => {
        if (!alive.current) return;
        setBusy(false);
        setError(errorMessage(cause));
      },
    );
  };

  const addCalDav = () => {
    const chosen = discovered.filter((calendar) => selected.has(calendar.url));
    if (chosen.length === 0) return;
    setBusy(true);
    setError(null);
    p.api.addCalDavCalendars({ username: username.trim(), password, calendars: chosen }).then(
      () => {
        if (!alive.current) return;
        setBusy(false);
        p.onDone();
      },
      (cause: unknown) => {
        if (!alive.current) return;
        setBusy(false);
        setError(errorMessage(cause));
      },
    );
  };

  const subscribe = () => {
    const value = icsUrl.trim();
    const validation = validateIcsUrl(value);
    if (validation !== null) {
      setError(validation);
      return;
    }
    setBusy(true);
    setError(null);
    p.api.addIcsSubscription(value, icsName.trim()).then(
      () => {
        if (!alive.current) return;
        setBusy(false);
        p.onDone();
      },
      (cause: unknown) => {
        if (!alive.current) return;
        setBusy(false);
        setError(errorMessage(cause));
      },
    );
  };

  const startGoogle = () => {
    setGoogleStep('waiting');
    setError(null);
    p.api.addGoogleAccount().then(
      (found) => {
        if (!alive.current) return;
        p.api.getSnapshot().then(
          (snapshot) => {
            if (!alive.current) return;
            const account = [...snapshot.accounts].reverse().find((candidate) => candidate.kind === 'google');
            setGoogleAccountId(account?.id ?? null);
            setGoogleDiscovered(found);
            setGoogleSelected(selectionOf(found));
            setGoogleStep('list');
            if (found.length === 0) setError(emptySearchMessage(p.provider));
          },
          (cause: unknown) => {
            if (!alive.current) return;
            setGoogleStep('idle');
            setError(errorMessage(cause));
          },
        );
      },
      (cause: unknown) => {
        if (!alive.current) return;
        setGoogleStep('idle');
        setError(errorMessage(cause));
      },
    );
  };

  const addGoogle = () => {
    const chosen = googleDiscovered.filter((calendar) => googleSelected.has(calendar.url));
    if (chosen.length === 0 || googleAccountId === null) return;
    setBusy(true);
    setError(null);
    p.api.addGoogleCalendars(googleAccountId, chosen).then(
      () => {
        if (!alive.current) return;
        setBusy(false);
        p.onDone();
      },
      (cause: unknown) => {
        if (!alive.current) return;
        setBusy(false);
        setError(errorMessage(cause));
      },
    );
  };

  const existing = new Set(p.calendars.map((calendar) => calendar.url));

  const renderList = (list: DiscoveredCalendar[], selection: Set<string>, setSelection: (next: Set<string>) => void) => (
    <ul className="add-calendar-list" role="listbox" aria-label={t('Calendarios disponibles')} aria-multiselectable="true">
      {list.map((calendar) => {
        const added = existing.has(calendar.url);
        return (
          <li key={calendar.url}>
            <label className={`add-calendar-row${added ? ' is-added' : ''}`}>
              <input
                type="checkbox"
                disabled={added}
                checked={selection.has(calendar.url)}
                onChange={(event) => {
                  const next = new Set(selection);
                  if (event.target.checked) next.add(calendar.url);
                  else next.delete(calendar.url);
                  setSelection(next);
                }}
              />
              <span className="add-calendar-dot" style={{ background: calendar.color }} aria-hidden="true" />
              <span>{calendar.name}</span>
              {added ? <span className="shell-hint">{t('Ya añadido')}</span> : null}
            </label>
          </li>
        );
      })}
    </ul>
  );

  const emailOnly = providerUsesEmail(p.provider);

  const renderHelp = () => (
    <>
      {p.provider.help !== '' ? <p className="shell-hint">{p.provider.help}</p> : null}
      {p.provider.helpUrl !== undefined ? (
        <a className="shell-help-link" href={p.provider.helpUrl} target="_blank" rel="noreferrer">
          {t('Más información')}
        </a>
      ) : null}
    </>
  );

  const renderCalDavForm = () => (
    <>
      {p.provider.askServer ? (
        p.provider.id === 'zoho' ? (
          <>
            <button
              type="button"
              className="first-run-toggle"
              aria-expanded={showServer}
              onClick={() => setShowServer((value) => !value)}
            >
              <Icon name={showServer ? 'chevron-down' : 'chevron-right'} size={14} />
              {t('Servidor')}
            </button>
            {showServer ? (
              <label className="shell-field">
                <span>{t('Servidor')}</span>
                <input type="text" value={server} onChange={(event) => setServer(event.target.value)} />
              </label>
            ) : null}
          </>
        ) : (
          <label className="shell-field">
            <span>{t('Servidor')}</span>
            <input
              type="text"
              value={server}
              placeholder={p.provider.id === 'nextcloud' ? t('https://nube.ejemplo.com') : 'https://…'}
              onChange={(event) => setServer(event.target.value)}
            />
          </label>
        )
      ) : null}
      <label className="shell-field">
        <span>{p.provider.userLabel}</span>
        <input
          type={emailOnly ? 'email' : 'text'}
          value={username}
          autoComplete="username"
          placeholder={emailOnly ? t('tu@dominio.com') : t('tu-usuario')}
          onChange={(event) => setUsername(event.target.value)}
        />
      </label>
      <div className="shell-field">
        <label htmlFor={passwordId}>{p.provider.passwordLabel}</label>
        <span className="shell-field-row">
          <input
            id={passwordId}
            type={showPassword ? 'text' : 'password'}
            value={password}
            autoComplete="current-password"
            onChange={(event) => setPassword(event.target.value)}
          />
          <button
            type="button"
            className="shell-eye"
            aria-label={showPassword ? t('Ocultar contraseña') : t('Mostrar contraseña')}
            onClick={() => setShowPassword((value) => !value)}
          >
            <Icon name={showPassword ? 'eye-off' : 'eye'} size={16} />
          </button>
        </span>
      </div>
      {renderHelp()}
      <Button variant="secondary" icon="search" loading={busy} loadingText={t('Buscando…')} disabled={busy} onClick={search}>
        {t('Buscar calendarios')}
      </Button>
      {discovered.length > 0 ? (
        <>
          {renderList(discovered, selected, setSelected)}
          <Button variant="primary" loading={busy} loadingText={t('Añadiendo…')} disabled={busy || selected.size === 0} onClick={addCalDav}>
            {selected.size > 0 ? countLabel(selected.size) : t('Añadir calendarios')}
          </Button>
        </>
      ) : null}
    </>
  );

  const renderIcsForm = () => (
    <>
      <label className="shell-field">
        <span>{p.provider.userLabel}</span>
        <input
          type="text"
          value={icsUrl}
          placeholder={t('https://… o webcal://…')}
          onChange={(event) => setIcsUrl(event.target.value)}
        />
      </label>
      <label className="shell-field">
        <span>{p.provider.passwordLabel}</span>
        <input type="text" value={icsName} onChange={(event) => setIcsName(event.target.value)} />
      </label>
      {renderHelp()}
      <Button variant="primary" loading={busy} loadingText={t('Suscribiendo…')} disabled={busy} onClick={subscribe}>
        {t('Suscribirse')}
      </Button>
    </>
  );

  const renderGoogle = () => {
    if (p.googleClientConfigured) {
      if (googleStep === 'list') {
        return (
          <>
            {googleDiscovered.length > 0 ? renderList(googleDiscovered, googleSelected, setGoogleSelected) : null}
            <Button
              variant="primary"
              loading={busy}
              loadingText={t('Añadiendo…')}
              disabled={busy || googleSelected.size === 0}
              onClick={addGoogle}
            >
              {googleSelected.size > 0 ? countLabel(googleSelected.size) : t('Añadir calendarios')}
            </Button>
          </>
        );
      }
      if (googleStep === 'waiting') {
        return (
          <div className="add-calendar-waiting">
            <div className="add-calendar-progress" role="progressbar" aria-label={t('Esperando la autorización')} />
            <p className="shell-hint">{t('Esperando la autorización en el navegador…')}</p>
          </div>
        );
      }
      return (
        <>
          <p className="shell-hint">{t('Se abrirá el navegador para que autorices a Memento a ver y editar tus calendarios de Google.')}</p>
          <Button variant="primary" icon="globe" onClick={startGoogle}>
            {t('Continuar en el navegador')}
          </Button>
        </>
      );
    }

    if (googleMode === 'view') {
      return (
        <>
          <label className="shell-field">
            <span>{t('Dirección secreta en formato iCal')}</span>
            <input
              type="text"
              value={icsUrl}
              placeholder={
                'https://calendar.google.com/calendar/ical/…' // sin traducir
              }
              onChange={(event) => setIcsUrl(event.target.value)}
            />
          </label>
          <label className="shell-field">
            <span>{t('Nombre')}</span>
            <input type="text" value={icsName} onChange={(event) => setIcsName(event.target.value)} />
          </label>
          <p className="shell-hint">
            {t('En Google Calendar: Configuración del calendario → Integrar el calendario. Se añade en modo solo lectura.')}
          </p>
          <Button variant="primary" loading={busy} loadingText={t('Suscribiendo…')} disabled={busy} onClick={subscribe}>
            {t('Añadir calendario')}
          </Button>
        </>
      );
    }

    return (
      <>
        <Button variant="primary" onClick={() => setGoogleMode('view')}>
          {t('Solo ver')}
        </Button>
        <Button variant="secondary" onClick={p.onOpenSettings}>
          {t('Ver y editar')}
        </Button>
        <p className="shell-hint">{t('Para ver y editar hace falta un ID de cliente de Google; se configura en Ajustes.')}</p>
      </>
    );
  };

  return (
    <div className="connect-provider">
      <Button variant="secondary" onClick={p.onBack}>
        {t('Atrás')}
      </Button>
      <h2 className="connect-provider-title">{p.provider.name}</h2>
      {p.provider.kind === 'caldav' ? renderCalDavForm() : null}
      {p.provider.kind === 'ics' ? renderIcsForm() : null}
      {p.provider.kind === 'google' ? renderGoogle() : null}
      {error !== null ? <p className="shell-error">{error}</p> : null}
    </div>
  );
}
