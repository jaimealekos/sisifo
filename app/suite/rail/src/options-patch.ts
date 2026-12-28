// Aplica un parche de opciones al estado local del rail de forma optimista.

import type { SuiteOptions } from '../../src/suite-preload.ts';

export function applyOptionsPatch(current: SuiteOptions, patch: Partial<SuiteOptions>): SuiteOptions {
  const { enabledApps, ...rest } = patch;
  const apps =
    enabledApps === undefined
      ? current.apps
      : current.apps.map((app) => {
          const enabled = enabledApps[app.id];
          return typeof enabled === 'boolean' ? { ...app, enabled } : app;
        });
  const globalShortcuts =
    rest.globalShortcuts === undefined
      ? current.globalShortcuts
      : { ...current.globalShortcuts, ...rest.globalShortcuts };
  return { ...current, ...rest, apps, globalShortcuts };
}
