// Punto de entrada del módulo vCard.
export { VCardError } from './lines.ts';
export { splitCards, readCard } from './read.ts';
export type { ReadCardResult } from './read.ts';
export { createCard, patchCard } from './write.ts';
