// Estado de la vista de correo: transiciones puras y datos de la barra de título.
import { accountFromTitle, isLoginUrl } from '../../desktop/src/policy.ts';
import { t } from './i18n/index.ts';
import type { ProviderId } from './platform.ts';

export type Phase = 'loading' | 'ready' | 'offline' | 'failed' | 'crashed';

export interface ViewState {
  phase: Phase;
  /** Barra de progreso visible. */
  loading: boolean;
  /** Última URL de marco principal. */
  url: string;
  /** Último título de la página. */
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  /** Descripción para `failed` y `crashed`. */
  error: string | null;
}

export type ViewEvent =
  | { type: 'start-loading' }
  | { type: 'stop-loading' }
  | { type: 'navigated'; url: string; canGoBack: boolean; canGoForward: boolean }
  | { type: 'title'; title: string }
  | { type: 'fail'; code: number; description: string; isMainFrame: boolean }
  | { type: 'gone'; reason: string }
  | { type: 'retry' };

export const INITIAL_STATE: ViewState = {
  phase: 'loading',
  loading: true,
  url: '',
  title: '',
  canGoBack: false,
  canGoForward: false,
  error: null,
};

/** Códigos de Chromium que se tratan como falta de conexión. */
export const OFFLINE_CODES: readonly number[] = [-106, -105, -109, -118, -7, -21, -101, -102, -130, -137];

/** Espera entre reintentos automáticos mientras siga sin conexión. */
export const OFFLINE_RETRY_MS = 30_000;

const OFFLINE = new Set(OFFLINE_CODES);

export function reduce(state: ViewState, event: ViewEvent): ViewState {
  switch (event.type) {
    case 'start-loading':
      return { ...state, loading: true };
    case 'stop-loading':
      return {
        ...state,
        loading: false,
        phase: state.phase === 'loading' ? 'ready' : state.phase,
      };
    case 'navigated':
      return {
        ...state,
        url: event.url,
        canGoBack: event.canGoBack,
        canGoForward: event.canGoForward,
      };
    case 'title':
      return { ...state, title: event.title };
    case 'fail':
      // Una subcarga abortada no cambia la vista: Chromium sigue con la página actual.
      if (!event.isMainFrame || event.code === -3) return state;
      return {
        ...state,
        phase: OFFLINE.has(event.code) ? 'offline' : 'failed',
        error: event.description,
        loading: false,
      };
    case 'gone':
      return { ...state, phase: 'crashed', error: event.reason, loading: false };
    case 'retry':
      return { ...state, phase: 'loading', loading: true, error: null };
  }
}

/** Título y dirección detectada que muestra la barra para una cuenta. */
export function headerInfo(
  state: ViewState,
  provider: ProviderId = 'gmail',
  providerName = 'Gmail',
): { title: string; account: string | null } {
  if (isLoginUrl(state.url, provider)) {
    const name = provider === 'gmail' ? 'Google' : providerName;
    return { title: t('Inicia sesión con tu cuenta de {name}', { name }), account: null };
  }
  return { title: providerName, account: accountFromTitle(state.title) };
}

/** Nombre visible de una cuenta: su nombre, la dirección del título o el proveedor. */
export function accountDisplayName(label: string, providerName: string, title: string): string {
  const clean = label.trim();
  if (clean !== '') return clean;
  return accountFromTitle(title) ?? providerName;
}
