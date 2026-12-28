// Invitada `<webview>` de una cuenta: se crea una sola vez y nunca se desmonta mientras la
// cuenta siga existiendo; las inactivas quedan ocultas con `visibility`, no con `display:none`.
import { useEffect, useRef } from 'react';
import type { AccountInfo } from './platform.ts';
import type { ViewEvent } from './view-state.ts';

// React tipa `allowpopups` como booleano, pero el atributo real de `<webview>` es una
// cadena vacía (así lo documenta Electron); se pasa como cadena para no ensuciar el DOM.
const ALLOW_POPUPS = { allowpopups: '' } as unknown as { allowpopups: boolean };

/** Acciones que la barra puede pedir a la invitada. */
export interface GuestHandle {
  back(): void;
  forward(): void;
  reload(): void;
  load(url: string): void;
  focus(): void;
  currentUrl(): string;
}

interface NavigateEvent extends Event {
  url?: string;
}

interface InPageNavigateEvent extends NavigateEvent {
  isMainFrame?: boolean;
}

interface TitleEvent extends Event {
  title?: string;
}

interface FailEvent extends Event {
  errorCode?: number;
  errorDescription?: string;
  isMainFrame?: boolean;
}

interface GoneEvent extends Event {
  details?: { reason?: string };
}

export function GuestView(p: {
  account: AccountInfo;
  active: boolean;
  onEvent(event: ViewEvent): void;
  onReady(handle: GuestHandle | null): void;
}) {
  const ref = useRef<HTMLWebViewElement | null>(null);
  const ready = useRef(false);
  const latestUrl = useRef(p.account.home);
  const pending = useRef<Array<() => void>>([]);
  const handle = useRef<GuestHandle | null>(null);
  const onEvent = useRef(p.onEvent);
  onEvent.current = p.onEvent;
  const onReady = useRef(p.onReady);
  onReady.current = p.onReady;

  if (handle.current === null) {
    // Antes del primer `dom-ready` los métodos del elemento no existen: se guardan las órdenes.
    const run = (order: () => void): void => {
      if (ready.current) order();
      else pending.current.push(order);
    };
    handle.current = {
      back: () => run(() => ref.current?.goBack()),
      forward: () => run(() => ref.current?.goForward()),
      reload: () => run(() => ref.current?.reload()),
      load: (url) => run(() => ref.current?.loadURL(url)),
      focus: () => run(() => ref.current?.focus()),
      currentUrl: () => (ready.current ? (ref.current?.getURL() ?? latestUrl.current) : latestUrl.current),
    };
  }

  useEffect(() => {
    const element = ref.current;
    if (element === null) return;

    const canGoBack = (): boolean => ready.current && element.canGoBack();
    const canGoForward = (): boolean => ready.current && element.canGoForward();

    const startLoading = (): void => onEvent.current({ type: 'start-loading' });
    const stopLoading = (): void => onEvent.current({ type: 'stop-loading' });

    const navigate = (event: Event): void => {
      const url = (event as NavigateEvent).url ?? latestUrl.current;
      latestUrl.current = url;
      onEvent.current({ type: 'navigated', url, canGoBack: canGoBack(), canGoForward: canGoForward() });
    };

    const navigateInPage = (event: Event): void => {
      if ((event as InPageNavigateEvent).isMainFrame !== true) return;
      navigate(event);
    };

    const updateTitle = (event: Event): void => {
      onEvent.current({ type: 'title', title: (event as TitleEvent).title ?? '' });
    };

    const failLoad = (event: Event): void => {
      const fail = event as FailEvent;
      onEvent.current({
        type: 'fail',
        code: fail.errorCode ?? 0,
        description: fail.errorDescription ?? '',
        isMainFrame: fail.isMainFrame === true,
      });
    };

    const gone = (event: Event): void => {
      onEvent.current({ type: 'gone', reason: (event as GoneEvent).details?.reason ?? '' });
    };

    const domReady = (): void => {
      ready.current = true;
      const url = element.getURL();
      if (url !== '') latestUrl.current = url;
      // Ahora sí existen canGoBack/canGoForward: se refrescan los botones al arrancar.
      onEvent.current({
        type: 'navigated',
        url: latestUrl.current,
        canGoBack: canGoBack(),
        canGoForward: canGoForward(),
      });
      const orders = pending.current;
      pending.current = [];
      for (const order of orders) order();
    };

    element.addEventListener('did-start-loading', startLoading);
    element.addEventListener('did-stop-loading', stopLoading);
    element.addEventListener('did-navigate', navigate);
    element.addEventListener('did-navigate-in-page', navigateInPage);
    element.addEventListener('page-title-updated', updateTitle);
    element.addEventListener('did-fail-load', failLoad);
    element.addEventListener('render-process-gone', gone);
    element.addEventListener('dom-ready', domReady);

    return () => {
      element.removeEventListener('did-start-loading', startLoading);
      element.removeEventListener('did-stop-loading', stopLoading);
      element.removeEventListener('did-navigate', navigate);
      element.removeEventListener('did-navigate-in-page', navigateInPage);
      element.removeEventListener('page-title-updated', updateTitle);
      element.removeEventListener('did-fail-load', failLoad);
      element.removeEventListener('render-process-gone', gone);
      element.removeEventListener('dom-ready', domReady);
    };
  }, []);

  useEffect(() => {
    onReady.current(handle.current);
    return () => onReady.current(null);
  }, []);

  return (
    <webview
      ref={ref}
      className="gmail-guest"
      data-active={p.active ? 'true' : 'false'}
      src={p.account.home}
      partition={p.account.partition}
      {...ALLOW_POPUPS}
    />
  );
}
