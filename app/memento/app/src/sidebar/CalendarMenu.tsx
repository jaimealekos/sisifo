// Menú contextual de un calendario, selector de color y renombrar en línea
//.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { CalendarConfig, CalendarPatch } from '@memento/core';
import { Icon, Menu, Modal, TextField, type MenuItem } from '../components/index.ts';
import { CALENDAR_SWATCHES } from '../theme/index.ts';
import { msg, t } from '../i18n/index.ts';

export type MenuAnchor = { x: number; y: number } | HTMLElement;

const SWATCH_NAMES: readonly string[] = [
  msg('Azul'),
  msg('Celeste'),
  msg('Verde'),
  msg('Mostaza'),
  msg('Rojo'),
  msg('Fucsia'),
  msg('Rosa'),
  msg('Gris'),
  msg('Violeta'),
  msg('Naranja'),
  msg('Verde azulado'),
  msg('Marrón'),
];

const HEX_RE = /^#[0-9a-f]{6}$/i;
const COLOR_POPOVER_WIDTH = 176;
const COLOR_POPOVER_HEIGHT = 220;
const DEFAULT_CUSTOM_COLOR = CALENDAR_SWATCHES[0]!;

interface PopoverPosition {
  left: number;
  top: number;
}

/** Coloca el selector junto al ancla sin salirse de la ventana. */
function popoverPosition(anchor: MenuAnchor): PopoverPosition {
  const margin = 8;
  const viewportW = window.innerWidth || 1024;
  const viewportH = window.innerHeight || 768;
  let left = margin;
  let top = margin;
  if (anchor instanceof HTMLElement) {
    const rect = anchor.getBoundingClientRect();
    left = rect.right + 4;
    top = rect.top;
  } else {
    left = anchor.x;
    top = anchor.y;
  }
  left = Math.max(margin, Math.min(left, viewportW - COLOR_POPOVER_WIDTH - margin));
  top = Math.max(margin, Math.min(top, viewportH - COLOR_POPOVER_HEIGHT - margin));
  return { left, top };
}

/** Selector de color del calendario: 12 muestras y un color personalizado. */
function ColorPicker(p: {
  calendar: CalendarConfig;
  anchor: MenuAnchor;
  onPick(color: string): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const [custom, setCustom] = useState(p.calendar.color);
  const [error, setError] = useState<string | null>(null);
  const selectedIndex = CALENDAR_SWATCHES.findIndex((color) => color.toLowerCase() === p.calendar.color.toLowerCase());
  const [active, setActive] = useState(selectedIndex >= 0 ? selectedIndex : 0);
  const position = popoverPosition(p.anchor);
  const valid = HEX_RE.test(custom);

  // El selector toma el foco al abrir y devuelve el foco a quien lo abrió al cerrar (§11).
  useEffect(() => {
    buttons.current[selectedIndex >= 0 ? selectedIndex : 0]?.focus();
    return () => {
      if (p.anchor instanceof HTMLElement) p.anchor.focus();
    };
    // Solo al montar y desmontar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const node = ref.current;
      if (node !== null && event.target instanceof Node && !node.contains(event.target)) p.onClose();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    return () => document.removeEventListener('mousedown', onPointerDown, true);
  }, [p]);

  const commitCustom = () => {
    if (!HEX_RE.test(custom)) {
      setError(t('Escribe un color como #005DE0.'));
      return;
    }
    setError(null);
    p.onPick(custom);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      p.onClose();
      return;
    }
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const count = CALENDAR_SWATCHES.length;
    const next = (active + step + count) % count;
    setActive(next);
    buttons.current[next]?.focus();
  };

  return createPortal(
    <div
      ref={ref}
      className="calendar-color"
      role="radiogroup"
      aria-label={t('Color del calendario')}
      style={{ left: position.left, top: position.top }}
      onKeyDown={onKeyDown}
    >
      <div className="calendar-color-grid">
        {CALENDAR_SWATCHES.map((color, index) => {
          const name = t(SWATCH_NAMES[index] ?? color);
          const selected = selectedIndex === index;
          return (
            <button
              key={color}
              ref={(node) => {
                buttons.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={name}
              tabIndex={index === active ? 0 : -1}
              className={`cal-swatch${selected ? ' is-selected' : ''}`}
              style={{ background: color }}
              onClick={() => p.onPick(color)}
              onFocus={() => setActive(index)}
            >
              {selected ? <Icon name="check" size={12} strokeWidth={3} /> : null}
            </button>
          );
        })}
      </div>
      <div className="cal-custom">
        <input
          type="text"
          className="cal-custom-hex"
          aria-label={t('Color personalizado')}
          value={custom}
          onChange={(event) => {
            setCustom(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitCustom();
            }
          }}
        />
        <input
          type="color"
          className="cal-custom-sample"
          aria-label={t('Selector de color personalizado')}
          value={valid ? custom : DEFAULT_CUSTOM_COLOR}
          onChange={(event) => {
            const value = event.target.value;
            setCustom(value);
            setError(null);
            p.onPick(value);
          }}
        />
      </div>
      {error !== null ? <p className="cal-custom-error">{error}</p> : null}
    </div>,
    document.body,
  );
}

/** Menú de un calendario; abre el selector de color o la confirmación de quitar. */
export function CalendarMenu(p: {
  calendar: CalendarConfig;
  anchor: MenuAnchor;
  soleVisible: boolean;
  onShowOnly(id: string): void;
  onPatch(id: string, patch: CalendarPatch): void;
  onImport(id: string): void;
  onExport(id: string): void;
  onRemove(id: string): void;
  onRename(): void;
  onClose(): void;
}) {
  const [mode, setMode] = useState<'menu' | 'color' | 'confirm' | 'closed'>('menu');
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (mode === 'closed') p.onClose();
  }, [mode, p]);

  if (mode === 'color') {
    return (
      <ColorPicker
        calendar={p.calendar}
        anchor={p.anchor}
        onPick={(color) => {
          p.onPatch(p.calendar.id, { color });
          setMode('closed');
        }}
        onClose={() => setMode('closed')}
      />
    );
  }

  if (mode === 'confirm') {
    return (
      <Modal
        title={t('¿Quitar «{name}» de la sincronización?', { name: p.calendar.name })}
        width={440}
        initialFocus={cancelRef}
        onClose={() => setMode('closed')}
        footer={
          <>
            <button ref={cancelRef} type="button" className="btn btn-secondary" onClick={() => setMode('closed')}>
              {t('Cancelar')}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                p.onRemove(p.calendar.id);
                setMode('closed');
              }}
            >
              {t('Quitar')}
            </button>
          </>
        }
      >
        <p>{t('Se borran de este equipo sus eventos. En el servidor no se borra nada y puedes volver a añadirlo.')}</p>
      </Modal>
    );
  }

  if (mode === 'closed') return null;

  const items: MenuItem[] = [
    {
      id: 'show-only',
      label: p.soleVisible ? t('Mostrar todos') : t('Mostrar solo este'),
      shortcut: t('Alt+clic'),
      icon: 'eye',
    },
    { id: 'highlighted', label: t('Destacar en la vista mes'), checked: p.calendar.highlighted },
    { id: 'rename', label: t('Renombrar'), icon: 'pencil', disabled: p.calendar.readOnly },
    { id: 'color', label: t('Color'), shortcut: '▸', icon: 'palette' },
    ...(p.calendar.readOnly
      ? []
      : [{ id: 'import', label: t('Importar .ics…'), icon: 'file-input', separatorBefore: true } satisfies MenuItem]),
    { id: 'export', label: t('Exportar .ics…'), icon: 'file-output', separatorBefore: p.calendar.readOnly },
    { id: 'remove', label: t('Quitar de la sincronización…'), icon: 'unlink', danger: true, separatorBefore: true },
  ];

  const onSelect = (id: string) => {
    if (id === 'show-only') {
      p.onShowOnly(p.calendar.id);
      setMode('closed');
    } else if (id === 'highlighted') {
      p.onPatch(p.calendar.id, { highlighted: !p.calendar.highlighted });
      setMode('closed');
    } else if (id === 'rename') {
      p.onRename();
      setMode('closed');
    } else if (id === 'color') {
      setMode('color');
    } else if (id === 'import') {
      p.onImport(p.calendar.id);
      setMode('closed');
    } else if (id === 'export') {
      p.onExport(p.calendar.id);
      setMode('closed');
    } else if (id === 'remove') {
      setMode('confirm');
    }
  };

  return (
    <Menu
      items={items}
      anchor={p.anchor}
      onSelect={onSelect}
      onClose={() => setMode((current) => (current === 'menu' ? 'closed' : current))}
    />
  );
}

/** Nombre del calendario en edición en la propia fila. */
export function CalendarRename(p: {
  calendar: CalendarConfig;
  onSave(name: string): void;
  onCancel(): void;
}) {
  const [value, setValue] = useState(p.calendar.name);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="cal-rename">
      <TextField
        label={t('Nombre del calendario')}
        hideLabel
        autoFocus
        value={value}
        error={error}
        onChange={(next) => {
          setValue(next);
          setError(null);
        }}
        onSubmit={() => {
          const name = value.trim();
          if (name.length === 0) {
            setError(t('Escribe un nombre para el calendario.'));
            return;
          }
          p.onSave(name);
        }}
        onCancel={p.onCancel}
      />
    </div>
  );
}
