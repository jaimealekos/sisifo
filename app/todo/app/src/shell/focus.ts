// Acceso y foco a las columnas del tablero.

function columnEl(listId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-list-id="${listId}"]`);
}

export function focusAddInput(listId: string): void {
  columnEl(listId)?.querySelector<HTMLInputElement>('.todo-add-input')?.focus();
}

export function focusListbox(listId: string): void {
  columnEl(listId)?.querySelector<HTMLElement>('.todo-listbox')?.focus();
}

export function focusColumnTitle(listId: string): void {
  columnEl(listId)?.querySelector<HTMLElement>('h2')?.focus();
}

export function revealColumn(listId: string): void {
  const column = columnEl(listId);
  if (column !== null && typeof column.scrollIntoView === 'function') {
    column.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
  }
}

/** Lleva la columna a la vista tras el siguiente render. */
export function revealColumnSoon(listId: string): void {
  setTimeout(() => revealColumn(listId), 0);
}
