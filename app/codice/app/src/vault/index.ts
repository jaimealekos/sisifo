// Interfaz pública del módulo ui-vault.

export { buildTree, fileKind } from './tree.ts';
export type { TreeNode, SortOrder, FolderConfig } from './tree.ts';
export { VaultConfig, interpretIcon, LUCIDE_COLORS } from './config.ts';
export type { InterpretedIcon, LucideColor } from './config.ts';
export { VaultOps } from './ops.ts';
export { validateName, InvalidNameError } from './names.ts';
