// Declaraciones de entorno del renderer del rail: el puente del preload de suite-main.

import type { SisifoBridge } from '../../src/suite-preload.ts';

declare global {
  interface Window {
    /** Puente que expone `suite/src/suite-preload.ts`. */
    sisifo: SisifoBridge;
  }
}
