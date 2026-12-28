// Formulario de conexión con un proveedor de contactos (CardDAV u OAuth).
import { useEffect, useId, useRef, useState } from 'react';
import { Button, IconButton } from '@suite/ui';
import { t } from '../i18n/index.ts';
import type { ContactosApi, ContactosSettings } from '../platform.ts';
import { errorMessage } from '../shell/messages.ts';
import {
  clientIdConfigured,
  clientIdField,
  clientIdProblems,
  clientIdSteps,
  isOAuth,
  resolveServer,
  validateCardDav,
  type ProviderInfo,
} from './providers.ts';

export function ConnectProvider(p: {
  api: ContactosApi;
  provider: ProviderInfo;
  settings: ContactosSettings;
  onBack(): void;
  onDone(): void;
  onRefresh(): void;
}) {
  const passwordId = useId();
  const [server, setServer] = useState(p.provider.server ?? '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [clientId, setClientId] = useState(() => {
    const field = clientIdField(p.provider);
    return field === null ? '' : p.settings[field];
  });
  const [clientSecret, setClientSecret] = useState(p.settings.googleClientSecret);
  const [savedClientId, setSavedClientId] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const oauthFlow = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const configured =
    clientIdConfigured(p.provider, p.settings) || (savedClientId !== null && savedClientId.trim() !== '');

  const saveClientId = () => {
    const value = clientId.trim();
    const field = clientIdField(p.provider);
    if (field === null) return;
    if (value === '') {
      setError(t('Pega el ID de cliente.'));
      return;
    }
    setError(null);
    const patch: Partial<ContactosSettings> = { [field]: value };
    if (p.provider.id === 'google') patch.googleClientSecret = clientSecret.trim();
    p.api.updateSettings(patch).then(
      () => {
        if (!alive.current) return;
        setSavedClientId(value);
        p.onRefresh();
      },
      (cause: unknown) => {
        if (alive.current) setError(errorMessage(cause));
      },
    );
  };

  const startOAuth = () => {
    const oauthProvider = p.provider.id;
    if (oauthProvider !== 'google' && oauthProvider !== 'microsoft') return;
    setError(null);
    const flow = ++oauthFlow.current;
    setWaiting(true);
    p.api.addOAuth(oauthProvider).then(
      () => {
        if (!alive.current || oauthFlow.current !== flow) return;
        setWaiting(false);
        p.onDone();
      },
      (cause: unknown) => {
        if (!alive.current || oauthFlow.current !== flow) return;
        setWaiting(false);
        setError(errorMessage(cause));
      },
    );
  };

  const cancelOAuth = () => {
    const flow = ++oauthFlow.current;
    p.api.cancelOAuth().then(
      () => {
        if (!alive.current || oauthFlow.current !== flow) return;
        setWaiting(false);
      },
      (cause: unknown) => {
        if (!alive.current || oauthFlow.current !== flow) return;
        setWaiting(false);
        setError(errorMessage(cause));
      },
    );
  };

  const connectCardDav = () => {
    if (busy) return;
    const validation = validateCardDav(p.provider, { server, username, password });
    if (validation !== null) {
      setError(t(validation));
      return;
    }
    setBusy(true);
    setError(null);
    p.api
      .addCardDav({
        provider: p.provider.id,
        server: resolveServer(p.provider, server),
        username: username.trim(),
        password,
      })
      .then(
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

  const renderCardDav = () => (
    <form
      className="connect-provider"
      onSubmit={(event) => {
        event.preventDefault();
        connectCardDav();
      }}
    >
      {p.provider.fields.includes('server') ? (
        <label className="shell-field">
          <span>{t('Servidor')}</span>
          <input
            type="text"
            value={server}
            placeholder={'https://…'}
            onChange={(event) => setServer(event.target.value)}
          />
        </label>
      ) : null}
      {p.provider.fields.includes('username') ? (
        <label className="shell-field">
          <span>{t(p.provider.userLabel)}</span>
          <input
            type={p.provider.usesEmail ? 'email' : 'text'}
            value={username}
            autoComplete="username"
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>
      ) : null}
      {p.provider.fields.includes('password') ? (
        <div className="shell-field">
          <label htmlFor={passwordId}>{t(p.provider.passwordLabel)}</label>
          <span className="shell-field-row">
            <input
              id={passwordId}
              type={showPassword ? 'text' : 'password'}
              value={password}
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
            />
            <IconButton
              icon={showPassword ? 'eye-off' : 'eye'}
              size="sm"
              label={showPassword ? t('Ocultar contraseña') : t('Mostrar contraseña')}
              onClick={() => setShowPassword((value) => !value)}
            />
          </span>
        </div>
      ) : null}
      <p className="shell-hint">{t(p.provider.help)}</p>
      {p.provider.helpUrl !== undefined ? (
        <a className="shell-help-link" href={p.provider.helpUrl} target="_blank" rel="noreferrer">
          {t('Más información')}
        </a>
      ) : null}
      {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}
      <Button variant="primary" type="submit" loading={busy} loadingText={t('Conectando…')} disabled={busy}>
        {t('Conectar')}
      </Button>
    </form>
  );

  const renderClientFields = () => (
    <>
      <label className="shell-field">
        <span>{t('ID de cliente')}</span>
        <input type="text" value={clientId} onChange={(event) => setClientId(event.target.value)} />
      </label>
      {p.provider.id === 'google' ? (
        <label className="shell-field">
          <span>{t('Secreto de cliente de Google')}</span>
          <input
            type="password"
            value={clientSecret}
            onChange={(event) => setClientSecret(event.target.value)}
          />
        </label>
      ) : null}
    </>
  );

  const renderSteps = () => (
    <ol className="provider-steps">
      {clientIdSteps(p.provider).map((step) => (
        <li key={step.title}>
          <strong>{t(step.title)}</strong>
          <span>{t(step.text)}</span>
          {step.link !== undefined ? (
            <a className="shell-help-link" href={step.link.url} target="_blank" rel="noreferrer">
              {t(step.link.label)}
            </a>
          ) : null}
        </li>
      ))}
    </ol>
  );

  const renderProblems = () => {
    const problems = clientIdProblems(p.provider);
    if (problems.length === 0) return null;
    return (
      <details className="provider-help">
        <summary>{t('Si el navegador muestra un error')}</summary>
        <dl className="provider-problems">
          {problems.map((problem) => (
            <div key={problem.code}>
              <dt>{problem.code}</dt>
              <dd>{t(problem.fix)}</dd>
            </div>
          ))}
        </dl>
      </details>
    );
  };

  const renderOAuth = () => {
    if (waiting) {
      return (
        <div className="connect-provider">
          <div className="oauth-waiting">
            <p className="shell-hint">{t('Termina en el navegador')}</p>
            <div className="oauth-progress" role="progressbar" aria-label={t('Esperando el permiso')} />
          </div>
          {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}
          <Button variant="secondary" onClick={cancelOAuth}>
            {t('Cancelar')}
          </Button>
        </div>
      );
    }
    if (!configured) {
      return (
        <div className="connect-provider">
          <p className="shell-hint">{t('Para conectar hace falta un ID de cliente propio. Se crea una sola vez.')}</p>
          {renderSteps()}
          {renderClientFields()}
          {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}
          <Button variant="primary" onClick={saveClientId}>
            {t('Guardar ID de cliente')}
          </Button>
        </div>
      );
    }
    return (
      <div className="connect-provider">
        <p className="shell-hint">{t(p.provider.help)}</p>
        <details className="provider-help">
          <summary>{t('Cómo crear el ID de cliente')}</summary>
          {renderSteps()}
        </details>
        {renderClientFields()}
        {renderProblems()}
        {error !== null ? <p className="shell-error" role="alert">{error}</p> : null}
        <Button variant="secondary" onClick={saveClientId}>
          {t('Guardar ID de cliente')}
        </Button>
        <Button variant="primary" icon="globe" onClick={startOAuth}>
          {t('Continuar en el navegador')}
        </Button>
      </div>
    );
  };

  return (
    <div className="connect-provider-wrap">
      <Button variant="secondary" onClick={p.onBack}>
        {t('Atrás')}
      </Button>
      <h2 className="connect-provider-title">{t(p.provider.name)}</h2>
      {isOAuth(p.provider) ? renderOAuth() : renderCardDav()}
    </div>
  );
}
