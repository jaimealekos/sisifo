// Atajos globales de Sísifo: normalización y validación de aceleradores de Electron y
// registro con la API inyectada, para poder probar la lógica sin Electron.

export type ShortcutStatus = 'ok' | 'off' | 'invalid' | 'altgr' | 'duplicate' | 'taken';

export interface GlobalShortcutApi {
  register(acc: string, cb: () => void): boolean;
  unregisterAll(): void;
  isRegistered(acc: string): boolean;
}

/** Modificadores en el orden canónico del acelerador. */
const MODIFIERS: ReadonlyArray<{ name: string; aliases: readonly string[] }> = [
  { name: 'Ctrl', aliases: ['ctrl', 'control'] },
  { name: 'Alt', aliases: ['alt'] },
  { name: 'Shift', aliases: ['shift'] },
  { name: 'Super', aliases: ['super', 'win', 'meta', 'cmd', 'command'] },
];

/** Teclas con nombre de Electron que no son letras, dígitos ni F1–F24. */
const NAMED_KEYS: Readonly<Record<string, string>> = {
  space: 'Space',
  tab: 'Tab',
  capslock: 'Capslock',
  numlock: 'Numlock',
  scrolllock: 'Scrolllock',
  backspace: 'Backspace',
  delete: 'Delete',
  insert: 'Insert',
  return: 'Return',
  enter: 'Enter',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  escape: 'Escape',
  esc: 'Escape',
  printscreen: 'PrintScreen',
  plus: 'Plus',
  volumeup: 'VolumeUp',
  volumedown: 'VolumeDown',
  volumemute: 'VolumeMute',
  medianexttrack: 'MediaNextTrack',
  mediaprevioustrack: 'MediaPreviousTrack',
  mediastop: 'MediaStop',
  mediaplaypause: 'MediaPlayPause',
  numadd: 'numadd',
  numsub: 'numsub',
  nummult: 'nummult',
  numdiv: 'numdiv',
  numdec: 'numdec',
};

/** Nombre canónico de una tecla a partir de un token del acelerador o de un `code`. */
function canonicalKey(token: string): string | null {
  const value = token.trim();
  if (value.length === 0) return null;
  const digit = /^Digit([0-9])$/.exec(value);
  if (digit !== null) return digit[1] ?? null;
  const letter = /^Key([A-Za-z])$/.exec(value);
  if (letter !== null) return (letter[1] ?? '').toUpperCase() || null;
  const fn = /^F([1-9]|1[0-9]|2[0-4])$/i.exec(value);
  if (fn !== null) return `F${Number(fn[1])}`;
  if (/^[A-Za-z]$/.test(value)) return value.toUpperCase();
  if (/^[0-9]$/.test(value)) return value;
  const named = NAMED_KEYS[value.toLowerCase()];
  if (named !== undefined) return named;
  if (value.length === 1) return value;
  return null;
}

/** Tecla de un `KeyboardEvent.code`; null si no es una tecla válida para un atajo. */
function keyFromCode(code: string): string | null {
  if (code.startsWith('Digit')) return canonicalKey(code);
  if (code.startsWith('Key')) return canonicalKey(code);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  const codeKeys: Readonly<Record<string, string>> = {
    Space: 'Space',
    Tab: 'Tab',
    CapsLock: 'Capslock',
    NumLock: 'Numlock',
    ScrollLock: 'Scrolllock',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Insert: 'Insert',
    Enter: 'Enter',
    Escape: 'Escape',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    PrintScreen: 'PrintScreen',
    NumpadAdd: 'numadd',
    NumpadSubtract: 'numsub',
    NumpadMultiply: 'nummult',
    NumpadDivide: 'numdiv',
    NumpadDecimal: 'numdec',
    Semicolon: ';',
    Equal: '=',
    Comma: ',',
    Minus: '-',
    Period: '.',
    Slash: '/',
    Backquote: '`',
    BracketLeft: '[',
    Backslash: '\\',
    BracketRight: ']',
    Quote: "'",
  };
  return codeKeys[code] ?? null;
}

/** Normaliza y valida un acelerador. null si no es válido. */
export function normalizeAccelerator(value: string): string | null {
  const tokens = value.split('+').map((token) => token.trim());
  const pressed = new Set<string>();
  let key: string | null = null;
  for (const token of tokens) {
    if (token.length === 0) continue;
    const modifier = MODIFIERS.find((candidate) =>
      candidate.aliases.includes(token.toLowerCase()),
    );
    if (modifier !== undefined) {
      pressed.add(modifier.name);
      continue;
    }
    if (key !== null) return null;
    key = canonicalKey(token);
    if (key === null) return null;
  }
  if (key === null) return null;
  if (!pressed.has('Ctrl') && !pressed.has('Alt')) return null;
  const parts = MODIFIERS.filter((modifier) => pressed.has(modifier.name)).map((modifier) => modifier.name);
  parts.push(key);
  return parts.join('+');
}

/** Acelerador a partir de un keydown del renderer (key/code + modificadores). null si no vale. */
export function acceleratorFromKey(e: {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string | null {
  if (!e.ctrlKey && !e.altKey) return null;
  const key = keyFromCode(e.code);
  if (key === null) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Super');
  parts.push(key);
  return parts.join('+');
}

/** true si el acelerador usa Ctrl+Alt sin Mayús ni Win: AltGr en el teclado español. */
function isAltGr(accelerator: string): boolean {
  const parts = accelerator.split('+');
  return parts.includes('Ctrl') && parts.includes('Alt') && !parts.includes('Shift') && !parts.includes('Super');
}

/** Estado previo al registro: off, invalid, altgr, duplicate; el resto 'ok' (pendiente de registrar). */
export function checkShortcuts(map: Record<string, string>): Record<string, ShortcutStatus> {
  const statuses: Record<string, ShortcutStatus> = {};
  const normalized: Record<string, string> = {};
  const counts = new Map<string, number>();
  for (const [id, value] of Object.entries(map)) {
    if (value === '') {
      statuses[id] = 'off';
      continue;
    }
    const accelerator = normalizeAccelerator(value);
    if (accelerator === null) {
      statuses[id] = 'invalid';
      continue;
    }
    normalized[id] = accelerator;
    const key = accelerator.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [id, accelerator] of Object.entries(normalized)) {
    if ((counts.get(accelerator.toLowerCase()) ?? 0) > 1) statuses[id] = 'duplicate';
    else if (isAltGr(accelerator)) statuses[id] = 'altgr';
    else statuses[id] = 'ok';
  }
  return statuses;
}

/** Quita todos los atajos propios, registra los 'ok' y devuelve el estado final ('taken' si register da false). */
export function applyShortcuts(
  api: GlobalShortcutApi,
  map: Record<string, string>,
  onPress: (id: string) => void,
): Record<string, ShortcutStatus> {
  api.unregisterAll();
  const statuses = checkShortcuts(map);
  for (const [id, value] of Object.entries(map)) {
    if (statuses[id] !== 'ok') continue;
    const accelerator = normalizeAccelerator(value);
    if (accelerator === null) continue;
    let registered: boolean;
    try {
      registered = api.register(accelerator, () => onPress(id));
    } catch {
      // Electron rechaza con excepción los aceleradores que no entiende (settings.json editado a mano).
      statuses[id] = 'invalid';
      continue;
    }
    if (!registered) statuses[id] = 'taken';
  }
  return statuses;
}

export interface WindowSnapshot {
  visible: boolean;
  minimized: boolean;
  focused: boolean;
  activeApp: string | null;
}

/**
 * Qué hace el atajo de una app: si Sísifo ya está delante mostrando esa app, la oculta a la
 * bandeja; en cualquier otro caso la trae al frente con esa app.
 */
export function globalShortcutAction(window: WindowSnapshot, id: string): 'hide' | 'show' {
  const inFront = window.visible && !window.minimized && window.focused;
  return inFront && window.activeApp === id ? 'hide' : 'show';
}
