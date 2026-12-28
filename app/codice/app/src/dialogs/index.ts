// Interfaz pública del módulo ui-dialogs.
export { Welcome } from './Welcome.tsx';
export { CreateVaultDialog } from './CreateVaultDialog.tsx';
export { ConnectVaultDialog } from './ConnectVaultDialog.tsx';
export { VaultNameConflictDialog } from './VaultNameConflictDialog.tsx';
export { ImportNotesDialog } from './ImportNotesDialog.tsx';
export { VaultMenu } from './VaultMenu.tsx';
export { VaultManager } from './VaultManager.tsx';
export { ConfirmDelete } from './ConfirmDelete.tsx';
export { Settings } from './Settings.tsx';
export type { SettingsSection } from './Settings.tsx';
export { IconPicker } from './IconPicker.tsx';
export { VersionHistory } from './VersionHistory.tsx';
export { ConflictResolver } from './ConflictResolver.tsx';
export { groupVersionsByDay, filterIcons, lineDelta } from './logic.ts';
export type { OnOpened } from './logic.ts';
