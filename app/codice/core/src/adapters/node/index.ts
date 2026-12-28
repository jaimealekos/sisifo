// Adaptador del núcleo sobre el sistema de ficheros de Node.
// Solo se exporta la interfaz del contrato; TEMP_SUFFIX y retryRename son internos.

export { NodeVaultFs } from './vault-fs.ts';
export { NodeIndexStore } from './index-store.ts';
export { watchVault } from './watch.ts';
