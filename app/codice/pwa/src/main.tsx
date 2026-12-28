// Arranque de la PWA: monta la interfaz, pide almacenamiento persistente y registra
// el service worker con aviso de versión nueva.

import './language.ts';
import { createRoot } from 'react-dom/client';
import { App } from '@codice/app';
import { requestPersistentStorage } from '@codice/core/browser';
import { createPwaPlatform } from './platform-pwa.ts';
import { setStoragePersisted } from './settings.ts';
import { isUpdateAvailable, SKIP_WAITING_MESSAGE } from './sw-update.ts';
import { t } from './i18n/index.ts';

const platform = createPwaPlatform();

/** Monta la app en #root. Primero la interfaz; el service worker se registra después. */
function mount(): void {
  const container = document.getElementById('root');
  if (container === null) throw new Error('No existe el elemento #root en index.html; la PWA no puede arrancar.');
  createRoot(container).render(<App platform={platform} />);
}

/** Aviso discreto de versión nueva con un botón que recarga al tomar el control el SW nuevo. */
function showUpdateNotice(onReload: () => void): void {
  if (document.getElementById('codice-update') !== null) return;
  const notice = document.createElement('div');
  notice.id = 'codice-update';
  notice.setAttribute('role', 'status');
  notice.style.cssText =
    'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;display:flex;gap:12px;align-items:center;padding:8px 14px;border-radius:8px;font:14px system-ui,sans-serif;background:#303030;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.4)';
  const text = document.createElement('span');
  text.textContent = t('Hay una versión nueva.');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = t('Recargar');
  button.style.cssText =
    'font:inherit;background:transparent;border:1px solid currentColor;color:inherit;border-radius:6px;padding:2px 10px;cursor:pointer';
  button.addEventListener('click', onReload);
  notice.append(text, button);
  document.body.appendChild(notice);
}

/** Registra el service worker y avisa cuando queda una versión esperando. */
function registerServiceWorker(): void {
  navigator.serviceWorker
    .register('/sw.js')
    .then((registration) => {
      let reloading = false;
      const offerUpdate = (worker: ServiceWorker): void => {
        showUpdateNotice(() => {
          reloading = true;
          worker.postMessage(SKIP_WAITING_MESSAGE);
        });
      };
      const hasController = (): boolean => navigator.serviceWorker.controller !== null;

      if (registration.waiting !== null && isUpdateAvailable({ waiting: true, installed: false, hasController: hasController() })) {
        offerUpdate(registration.waiting);
      }

      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (worker === null) return;
        worker.addEventListener('statechange', () => {
          if (worker.state !== 'installed') return;
          if (isUpdateAvailable({ waiting: false, installed: true, hasController: hasController() })) offerUpdate(worker);
        });
      });

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) window.location.reload();
      });
    })
    .catch((error) => {
      console.error('No se pudo registrar el service worker; la app funciona sin modo sin conexión:', error);
    });
}

async function start(): Promise<void> {
  mount();
  registerServiceWorker();
  // El resultado queda en los ajustes del módulo; Ajustes → Sincronización lo mostrará en la integración.
  const persisted = await requestPersistentStorage();
  setStoragePersisted(persisted);
  if (!persisted) {
    console.warn('El navegador no concedió almacenamiento persistente: iOS podría borrar la copia local si falta espacio.');
  }
}

void start().catch((error) => {
  console.error('No se pudo arrancar la PWA:', error);
});
