import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildTree, fileKind } from '../../src/vault/index.ts';
import type { FolderConfig, TreeNode } from '../../src/vault/index.ts';

function files(entries: Record<string, number>): Map<string, { mtime: number }> {
  return new Map(Object.entries(entries).map(([path, mtime]) => [path, { mtime }]));
}

const emptyConfig: FolderConfig = { icons: {}, folders: [] };

function find(node: TreeNode, path: string): TreeNode | undefined {
  if (node.path === path) return node;
  for (const child of node.children) {
    const found = find(child, path);
    if (found !== undefined) return found;
  }
  return undefined;
}

describe('buildTree', () => {
  it('pone las carpetas antes que los ficheros y quita la extensión de la etiqueta', () => {
    const tree = buildTree(files({ 'b.md': 3, 'A/x.md': 2, 'a/y.txt': 1 }), emptyConfig, 'name-asc');
    assert.equal(tree.kind, 'folder');
    assert.equal(tree.path, '');
    assert.equal(tree.depth, 0);
    assert.deepEqual(tree.children.map((child) => child.kind), ['folder', 'folder', 'file']);

    const x = find(tree, 'A/x.md');
    assert.ok(x);
    assert.equal(x.label, 'x');
    assert.equal(x.ext, 'md');
    assert.equal(x.depth, 2);

    const y = find(tree, 'a/y.txt');
    assert.ok(y);
    assert.equal(y.label, 'y');
    assert.equal(y.ext, 'txt');
  });

  it('ordena los nombres de forma natural: Nota 2 antes que Nota 10', () => {
    const tree = buildTree(files({ 'Nota 10.md': 1, 'Nota 2.md': 2 }), emptyConfig, 'name-asc');
    assert.deepEqual(tree.children.map((child) => child.label), ['Nota 2', 'Nota 10']);
  });

  it('oculta .codice/, .trash/ y todo lo que empiece por punto', () => {
    const tree = buildTree(
      files({ '.codice/folders.json': 1, '.trash/z.md': 2, 'nota.md': 3, '.oculto/a.md': 4 }),
      emptyConfig,
      'name-asc',
    );
    assert.deepEqual(tree.children.map((child) => child.path), ['nota.md']);
  });

  it('crea las carpetas declaradas en folders aunque estén vacías', () => {
    const tree = buildTree(new Map(), { icons: {}, folders: ['Vacía/Sub'] }, 'name-asc');
    const vacia = tree.children.find((child) => child.label === 'Vacía');
    assert.ok(vacia);
    assert.equal(vacia.kind, 'folder');
    assert.deepEqual(vacia.children.map((child) => child.label), ['Sub']);
    assert.equal(vacia.children[0]?.kind, 'folder');
  });

  it('pone el icono solo en la carpeta del raíz', () => {
    const tree = buildTree(
      files({ 'Diario/a.md': 1, 'Diario/Sub/b.md': 2 }),
      { icons: { Diario: 'calendar' }, folders: [] },
      'name-asc',
    );
    const diario = find(tree, 'Diario');
    assert.ok(diario);
    assert.equal(diario.icon, 'calendar');
    const sub = find(tree, 'Diario/Sub');
    assert.ok(sub);
    assert.equal(sub.icon, null);
    assert.equal(find(tree, 'Diario/a.md')?.icon, null);
  });

  it('mtime-desc y mtime-asc ordenan solo los ficheros', () => {
    const source = files({ 'a.md': 1, 'b.md': 3, 'c.md': 2, 'Z/x.md': 1, 'A/y.md': 1 });
    const desc = buildTree(source, emptyConfig, 'mtime-desc');
    assert.deepEqual(
      desc.children.filter((child) => child.kind === 'file').map((child) => child.label),
      ['b', 'c', 'a'],
    );
    assert.deepEqual(
      desc.children.filter((child) => child.kind === 'folder').map((child) => child.label),
      ['A', 'Z'],
    );

    const asc = buildTree(source, emptyConfig, 'mtime-asc');
    assert.deepEqual(
      asc.children.filter((child) => child.kind === 'file').map((child) => child.label),
      ['a', 'c', 'b'],
    );
  });
});

describe('fileKind', () => {
  it('clasifica por extensión', () => {
    assert.equal(fileKind('a.md'), 'markdown');
    assert.equal(fileKind('a.MD'), 'markdown');
    assert.equal(fileKind('a.txt'), 'text');
    assert.equal(fileKind('a.json'), 'text');
    assert.equal(fileKind('a.png'), 'image');
    assert.equal(fileKind('a.JPEG'), 'image');
    assert.equal(fileKind('a.zip'), 'other');
    assert.equal(fileKind('sin-extension'), 'other');
  });
});
