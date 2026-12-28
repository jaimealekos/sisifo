// Contrato de la interfaz IPC entre el proceso principal de To-do (`host`/`main`) y el renderer.
// Solo tipos: lo escribe el módulo `todo-desktop` y lo consume `todo-app` a través de
// `window.todo`. No depende de ninguna librería de la suite.

import type { ImportResult } from '@todo/core';

/** Acción de la barra de título propia (ventana sin marco). */
export type WindowAction = 'minimize' | 'maximize' | 'close';

/** Acciones de la bandeja del sistema que el renderer recibe como evento. */
export type CommandName = 'new-task';

/** Tarea que hay que seleccionar al abrir un resultado de la búsqueda de Sísifo. */
export interface OpenResultTarget {
  listTitle: string;
  text: string;
  done: boolean;
}

/** Ajustes de To-do persistidos en `settings.json`. */
export interface TodoSettings {
  startWithWindows: boolean;
}

/** Estado completo que el renderer recibe por IPC. */
export interface TodoState {
  /** Carpeta elegida; null = primer arranque. */
  folder: string | null;
  /** No null si la carpeta guardada no existe o no se puede leer. */
  folderError: string | null;
  /** Contenido de `tareas.md`; null si no hay carpeta utilizable. */
  markdown: string | null;
  settings: TodoSettings;
  /** true dentro de Sísifo (para ocultar «Arrancar con Windows»). */
  embedded: boolean;
  appVersion: string;
}

/**
 * API que el preload expone como `window.todo`. Todas las funciones devuelven promesas; los
 * errores llegan como `Error` con `message` en castellano listo para mostrar.
 */
export interface TodoApi {
  getState(): Promise<TodoState>;
  /** null si el usuario cancela el diálogo. */
  pickFolder(): Promise<TodoState | null>;
  saveTasks(markdown: string): Promise<void>;
  /** Fecha de inicio por texto de tarea pendiente (`AAAA-MM-DD`). */
  getAges(): Promise<Record<string, string>>;
  updateSettings(patch: Partial<TodoSettings>): Promise<TodoSettings>;
  /** Elige y analiza ficheros de Todoist o Google Tasks; null si se cancela. */
  pickImport(): Promise<ImportResult | null>;
  onFileChanged(cb: (markdown: string) => void): () => void;
  onCommand(cb: (command: CommandName) => void): () => void;
  onMaximizedChange(cb: (maximized: boolean) => void): () => void;
  onOpenResult(cb: (target: OpenResultTarget) => void): () => void;
  windowControl(action: WindowAction): void;
}
