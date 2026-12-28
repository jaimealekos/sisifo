// Árbol del vault a partir de la lista de ficheros y la configuración de carpetas.
// y el diseño.

import { splitPath } from '@codice/core';
import { locale } from '../i18n/index.ts';

export interface TreeNode {
  kind: 'folder' | 'file';
  /** Ruta del vault ('' para la raíz). */
  path: string;
  /** Nombre visible: carpetas tal cual; ficheros sin extensión. */
  label: string;
  /** Extensión en minúsculas sin punto ('' si no tiene); '' en carpetas. */
  ext: string;
  /** Solo carpetas del raíz: nombre Lucide del icono, o null. */
  icon: string | null;
  depth: number;
  children: TreeNode[];
}

export type SortOrder = 'name-asc' | 'name-desc' | 'mtime-desc' | 'mtime-asc';

export interface FolderConfig {
  icons: Record<string, string>;
  folders: string[];
}

const IMAGE_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico', 'tif', 'tiff',
]);

const TEXT_EXTENSIONS = new Set([
  'txt', 'text', 'json', 'css', 'csv', 'yml', 'yaml', 'canvas',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'html', 'htm', 'xml',
  'toml', 'ini', 'log', 'sh', 'py', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'sql', 'tex',
]);

/** Árbol a partir de la lista de ficheros y la configuración. Oculta `.codice/`, `.trash/` y todo lo que empiece por punto. */
export function buildTree(
  files: Map<string, { mtime: number }>,
  config: FolderConfig,
  order: SortOrder,
): TreeNode {
  const root: TreeNode = { kind: 'folder', path: '', label: '', ext: '', icon: null, depth: 0, children: [] };
  const folderNodes = new Map<string, TreeNode>();

  const ensureFolder = (path: string): TreeNode => {
    const existing = folderNodes.get(path);
    if (existing !== undefined) return existing;
    const { dir, name } = splitPath(path);
    const parent = dir === '' ? root : ensureFolder(dir);
    const node: TreeNode = {
      kind: 'folder',
      path,
      label: name,
      ext: '',
      icon: dir === '' ? config.icons[name] ?? null : null,
      depth: parent.depth + 1,
      children: [],
    };
    parent.children.push(node);
    folderNodes.set(path, node);
    return node;
  };

  for (const folder of config.folders) {
    if (!isHidden(folder)) ensureFolder(folder);
  }

  for (const path of files.keys()) {
    if (isHidden(path)) continue;
    const { dir, name, ext } = splitPath(path);
    const parent = dir === '' ? root : ensureFolder(dir);
    const label = ext === '' ? name : name.slice(0, name.length - ext.length - 1);
    parent.children.push({
      kind: 'file',
      path,
      label,
      ext,
      icon: null,
      depth: parent.depth + 1,
      children: [],
    });
  }

  sortTree(root, order, files);
  return root;
}

/**
 * Ficheros que se pueden abrir en el editor: .md, .txt y cualquier texto que decodeText acepte;
 * imágenes se abren en visor. Clasifica por extensión porque la firma es síncrona y no puede leer
 * el contenido para decidir con decodeText.
 */
export function fileKind(path: string): 'markdown' | 'text' | 'image' | 'other' {
  const ext = splitPath(path).ext;
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (TEXT_EXTENSIONS.has(ext)) return 'text';
  return 'other';
}

function isHidden(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.'));
}

function sortTree(node: TreeNode, order: SortOrder, files: Map<string, { mtime: number }>): void {
  node.children.sort((a, b) => compareNodes(a, b, order, files));
  for (const child of node.children) {
    if (child.kind === 'folder') sortTree(child, order, files);
  }
}

function compareNodes(
  a: TreeNode,
  b: TreeNode,
  order: SortOrder,
  files: Map<string, { mtime: number }>,
): number {
  if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
  if (a.kind === 'folder') return new Intl.Collator(locale(), { numeric: true, sensitivity: 'base' }).compare(a.label, b.label);

  switch (order) {
    case 'name-asc':
      return new Intl.Collator(locale(), { numeric: true, sensitivity: 'base' }).compare(a.label, b.label);
    case 'name-desc':
      return new Intl.Collator(locale(), { numeric: true, sensitivity: 'base' }).compare(b.label, a.label);
    case 'mtime-desc':
      return mtimeOf(b, files) - mtimeOf(a, files) || new Intl.Collator(locale(), { numeric: true, sensitivity: 'base' }).compare(a.label, b.label);
    case 'mtime-asc':
      return mtimeOf(a, files) - mtimeOf(b, files) || new Intl.Collator(locale(), { numeric: true, sensitivity: 'base' }).compare(a.label, b.label);
  }
}

function mtimeOf(node: TreeNode, files: Map<string, { mtime: number }>): number {
  return files.get(node.path)?.mtime ?? 0;
}
