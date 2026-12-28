// Rail (diseño §2): zona de arrastre con el alto de la barra de la app activa, columna de
// apps con foco itinerante, cartel con el título y botón del menú de Sísifo abajo.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Icon } from '@suite/ui';
import type { RailAppState } from '../../src/suite-preload.ts';
import { AppButton, appStatusText, resolveBadge } from './AppButton.tsx';
import { DemoBanner } from './DemoBanner.tsx';
import { moveId, useAppReorder } from './use-app-reorder.ts';
import { Spine } from './Spine.tsx';
import { SuiteMenu } from './SuiteMenu.tsx';
import { t } from './i18n/index.ts';

export interface RailProps {
  apps: RailAppState[];
  active: string | null;
  onActivate: (id: string) => void;
  /** Orden nuevo de las apps, tras arrastrar un botón o moverlo con Ctrl+Mayús+↑/↓. */
  onReorder: (ids: string[]) => void;
  onSearch?: () => void;
  onOptions: () => void;
  onAbout: () => void;
  onQuit: () => void;
  onOverlay: (on: boolean) => void;
  /** Cambia cada vez que el proceso principal pide entrar en el rail con Ctrl+F6 (§7.3). */
  focusRailRequest?: number;
  /** Esc o Ctrl+F6 dentro del rail: devuelve el foco a la vista de la app (§7.3). */
  onFocusApp?: () => void;
  /** Sesión con datos de ejemplo: franja de salida encima del botón de menú. */
  demo?: boolean;
  onExitDemo?: () => void;
}

interface Announcement {
  text: string;
  assertive: boolean;
}

/** Ancho del rail leído del token CSS (diseño §1.2), sin repetir el valor. */
function railWidth(): number {
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--suite-rail-w'));
  return Number.isFinite(value) ? value : 56;
}

/** Cambios de estado de apps que no son la activa, para la región aria-live (diseño §2.7). */
function useStatusAnnouncements(apps: RailAppState[], active: string | null): Announcement {
  const previous = useRef<Map<string, string> | null>(null);
  const [live, setLive] = useState<Announcement>({ text: '', assertive: false });

  useEffect(() => {
    const changed: Announcement[] = [];
    const snapshot = new Map<string, string>();
    for (const app of apps) {
      const key = `${app.locked}|${app.status.badge}|${app.status.detail}`;
      snapshot.set(app.id, key);
      const before = previous.current?.get(app.id);
      const badge = resolveBadge(app);
      if (previous.current !== null && before !== key && app.id !== active && badge !== 'none') {
        changed.push({ text: `${app.name}: ${appStatusText(app)}`, assertive: badge === 'error' || badge === 'conflict' });
      }
    }
    previous.current = snapshot;
    if (changed.length > 0) setLive(changed.find((item) => item.assertive) ?? changed[0]!);
  }, [apps, active]);

  return live;
}

export function Rail({ apps: confirmedApps, active, onActivate, onReorder, onSearch, onOptions, onAbout, onQuit, onOverlay, focusRailRequest, onFocusApp, demo = false, onExitDemo }: RailProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const reorder = useAppReorder(confirmedApps.map((app) => app.id), listRef, onReorder);
  const apps = reorder.order.flatMap((id) => confirmedApps.find((app) => app.id === id) ?? []);
  const refocusId = useRef<string | null>(null);

  // Al mover un botón con el teclado, el nodo cambia de sitio y pierde el foco: se le devuelve.
  const orderKey = reorder.order.join('|');
  useEffect(() => {
    const id = refocusId.current;
    refocusId.current = null;
    if (id !== null) listRef.current?.querySelector<HTMLButtonElement>(`[data-app-id="${id}"]`)?.focus();
  }, [orderKey]);

  const live = useStatusAnnouncements(apps, active);
  // Sin app activa manda el valor por defecto del token `--suite-drag-h` (suite.css).
  const activeDragHeight = apps.find((app) => app.id === active)?.titlebarHeight;
  const rovingId = focusId ?? active ?? apps[0]?.id ?? null;

  // El menú abre hacia arriba, con su borde inferior alineado con el del botón (diseño §5.2).
  const anchor = useMemo(() => {
    const rect = menuButtonRef.current?.getBoundingClientRect();
    return { x: railWidth() + 4, y: rect?.bottom ?? window.innerHeight };
  }, [menuOpen]);

  // Tras Alt+n la app activa cambia: el foco itinerante la sigue (diseño §7.3).
  useEffect(() => {
    if (active !== null) setFocusId(active);
  }, [active]);

  // Ctrl+F6 desde una app: el foco cae en el botón de la app activa (diseño §7.3).
  useEffect(() => {
    if (focusRailRequest === undefined || focusRailRequest <= 0) return;
    const id = active ?? apps[0]?.id;
    if (id === undefined) return;
    setFocusId(id);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-app-id="${id}"]`)?.focus();
  }, [focusRailRequest]);

  const onListKeyDown = (event: ReactKeyboardEvent<HTMLUListElement>): void => {
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('.app-btn') ?? []);
    if (buttons.length === 0) return;
    const current = buttons.findIndex((button) => button === document.activeElement);
    if (event.ctrlKey && event.shiftKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const id = apps[current]?.id;
      const to = current + (event.key === 'ArrowDown' ? 1 : -1);
      if (id === undefined || to < 0 || to >= apps.length) return;
      refocusId.current = id;
      onReorder(moveId(reorder.order, id, to));
      return;
    }
    let next = current;
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % buttons.length;
    else if (event.key === 'ArrowUp') next = current < 0 ? buttons.length - 1 : (current - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else return;
    event.preventDefault();
    const target = buttons[next];
    setFocusId(apps[next]?.id ?? null);
    target?.focus();
  };

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    menuButtonRef.current?.focus();
  }, []);

  const onRailKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    // Con el menú abierto, Esc lo cierra él mismo; aquí solo se sale del rail (diseño §7.3).
    if (event.key === 'Escape' && menuOpen) return;
    if (event.key !== 'Escape' && !(event.ctrlKey && event.key === 'F6')) return;
    if (onFocusApp === undefined) return;
    event.preventDefault();
    onFocusApp();
  };

  return (
    <div
      className="rail"
      style={activeDragHeight !== undefined ? ({ '--suite-drag-h': `${activeDragHeight}px` } as CSSProperties) : undefined}
      onKeyDown={onRailKeyDown}
    >
      <div className="rail-drag" aria-hidden="true" />
      <nav className="rail-nav" aria-label={t('Apps de Sísifo')}>
        <ul
          className="rail-apps"
          role="list"
          ref={listRef}
          onKeyDown={onListKeyDown}
          onClickCapture={reorder.onClickCapture}
          onFocusCapture={(event) => {
            const button = (event.target as HTMLElement).closest('.app-btn');
            const id = button?.getAttribute('data-app-id');
            if (id !== null && id !== undefined) setFocusId(id);
          }}
        >
          {apps.map((app, index) => (
            <li
              key={app.id}
              data-app-item={app.id}
              className={app.id === reorder.draggingId ? 'is-dragging' : undefined}
              onPointerDown={(event) => reorder.onPointerDown(event, app.id)}
              onPointerMove={reorder.onPointerMove}
              onPointerUp={reorder.onPointerUp}
              onPointerCancel={reorder.onPointerCancel}
            >
              <AppButton
                app={app}
                active={app.id === active}
                shortcut={`Alt+${index + 1}`}
                tabIndex={app.id === rovingId ? 0 : -1}
                onActivate={onActivate}
              />
            </li>
          ))}
        </ul>
      </nav>
      <Spine onAbout={onAbout} />
      <div className="rail-foot">
        {demo ? <DemoBanner onExit={onExitDemo} onOverlay={onOverlay} /> : null}
        <button
          type="button"
          ref={menuButtonRef}
          className={`rail-menu-btn${menuOpen ? ' is-open' : ''}`}
          aria-label={t('Menú de Sísifo')}
          title={t('Menú de Sísifo')}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Icon name="menu" size={18} strokeWidth={2} />
        </button>
      </div>
      {menuOpen ? (
        <SuiteMenu
          anchor={anchor}
          onSearch={onSearch}
          onOptions={onOptions}
          onQuit={onQuit}
          onOverlay={onOverlay}
          onClose={closeMenu}
        />
      ) : null}
      <div className="sr-only" aria-live={live.assertive ? 'assertive' : 'polite'} aria-atomic="true">
        {live.text}
      </div>
    </div>
  );
}
