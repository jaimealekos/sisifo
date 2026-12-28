// Punto de entrada de @memento/core para Node: añade los módulos que tocan disco.
// El renderer no debe importar esto (arrastraría node:fs y node:crypto).
export * from './store/index.ts';
export * from './query.ts';
export * from './sync.ts';
export * from './editing.ts';
export * from './providers.ts';
export * from './node/os-crypt.ts';
export { writeAtomic } from './store/atomic.ts';
