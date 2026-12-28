// Ajustes → Acerca de.
import { useState } from 'react';
import type { Platform, ServerInfo } from '../../platform.ts';
import { Button, Modal } from '../../components/index.ts';
import { t } from '../../i18n/index.ts';

export interface AboutProps {
  platform: Platform;
  server: ServerInfo | null;
}

function licenseText(): string {
  return [
    t('iA Writer y JetBrains Mono — SIL OFL 1.1'),
    'Lucide — ISC',
    'CodeMirror — MIT',
    'Electron — MIT',
  ].join('\n');
}

export function About(p: AboutProps) {
  const [licenses, setLicenses] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyDiagnostics = async (): Promise<void> => {
    const text = t('Codice {version} · {kind} · servidor {server}', {
      version: p.platform.appVersion,
      kind: p.platform.kind,
      server: p.server?.user ?? t('sin conectar'),
    });
    await navigator.clipboard.writeText(text);
    setCopied(true);
  };

  return (
    <section className="settings-section">
      <h2 className="settings-title">{t('Acerca de')}</h2>

      <div className="about-header">
        <div className="welcome-logo welcome-logo-s" aria-hidden="true">
          C
        </div>
        <div>
          <span className="about-name">Codice</span>{/* // sin traducir */}
          <span className="settings-row-description">{t('Versión {version}', { version: p.platform.appVersion })}</span>
        </div>
      </div>

      <div className="settings-row">
        <div className="settings-row-text">
          <span className="settings-row-name">{t('Servidor')}</span>
        </div>
        <span className="settings-row-description">
          {p.server === null ? t('Sin conectar') : `${p.server.user}@`}
        </span>
      </div>

      <div className="settings-row">
        <div className="settings-row-text">
          <span className="settings-row-name">{t('Licencias de terceros')}</span>
          <span className="settings-row-description">
            {t('iA Writer y JetBrains Mono (SIL OFL 1.1), Lucide (ISC), CodeMirror y Electron (MIT).')}
          </span>
        </div>
        <Button variant="secondary" onClick={() => setLicenses(true)}>
          {t('Ver')}
        </Button>
      </div>

      <div className="settings-row">
        <div className="settings-row-text">
          <span className="settings-row-name">{t('Información de diagnóstico')}</span>
          <span className="settings-row-description">{t('Versión, sistema y estado de la sincronización, para adjuntar a un fallo.')}</span>
        </div>
        <Button variant="secondary" onClick={() => void copyDiagnostics()}>
          {t('Copiar')}
        </Button>
      </div>

      {copied ? <p className="field-help field-ok">{t('Copiado al portapapeles.')}</p> : null}

      {licenses ? (
        <Modal title={t('Licencias de terceros')} width={640} onClose={() => setLicenses(false)}>
          <pre className="license-text">{licenseText()}</pre>
        </Modal>
      ) : null}
    </section>
  );
}
