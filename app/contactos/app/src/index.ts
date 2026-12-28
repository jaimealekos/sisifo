// Punto de entrada de @contactos/app. Interfaz pública del módulo.
export { App } from './App.tsx';
export { buildEntries, contactKey, filterEntries } from './list/grouping.ts';
export { layoutEntries, visibleRows, ROW_HEIGHT } from './list/virtual.ts';
