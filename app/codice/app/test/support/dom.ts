// Instala un DOM de happy-dom en el ámbito global para las pruebas de componentes React.
// Además corrige dos carencias de happy-dom que afectan a DOMPurify:
// - `Node.prototype.nodeName` devuelve cadena vacía para los elementos.
// - `NodeIterator.nextNode` deja de recorrer el árbol al eliminar el nodo actual.

import { GlobalRegistrator } from '@happy-dom/global-registrator';

if (typeof globalThis.document === 'undefined') GlobalRegistrator.register();

interface PatchableWindow {
  Node: { prototype: object };
  Element: new () => object;
  document: Document;
  NodeIterator: { prototype: object };
}

interface WalkableNode {
  nodeType: number;
  childNodes: ArrayLike<WalkableNode>;
}

interface IteratorLike {
  root: WalkableNode;
  whatToShow: number;
  filter: unknown;
}

const NODE_FILTER_MASK: Record<number, number> = {
  1: 0x1,
  2: 0x2,
  3: 0x4,
  4: 0x8,
  7: 0x20,
  8: 0x80,
  9: 0x100,
  10: 0x200,
  11: 0x400,
  12: 0x800,
};

const win = (globalThis as unknown as { window?: PatchableWindow }).window;

function patchNodeName(target: PatchableWindow): void {
  const descriptor = Object.getOwnPropertyDescriptor(target.Node.prototype, 'nodeName');
  if (descriptor === undefined || typeof descriptor.get !== 'function') return;

  const probe = target.document.createElement('div');
  if (descriptor.get.call(probe) === 'DIV') return;

  const originalGet = descriptor.get;
  Object.defineProperty(target.Node.prototype, 'nodeName', {
    configurable: true,
    enumerable: descriptor.enumerable,
    get(this: object): string {
      if (this instanceof target.Element) {
        return (this as { tagName: string }).tagName;
      }
      switch ((this as { nodeType: number }).nodeType) {
        case 3:
          return '#text';
        case 8:
          return '#comment';
        case 9:
          return '#document';
        case 11:
          return '#document-fragment';
        default: {
          const value: unknown = originalGet.call(this);
          return typeof value === 'string' ? value : '';
        }
      }
    },
  });
}

/** Copia los nodos que el iterador habría devuelto, para que las bajas no corten el recorrido. */
function collectNodes(root: WalkableNode, whatToShow: number, filter: unknown): WalkableNode[] {
  const nodes: WalkableNode[] = [];
  const visit = (node: WalkableNode): void => {
    const mask = NODE_FILTER_MASK[node.nodeType] ?? 0;
    let accept = (whatToShow & mask) !== 0;
    if (accept && filter !== null && filter !== undefined) {
      const result =
        typeof filter === 'function'
          ? (filter as (candidate: WalkableNode) => number)(node)
          : (filter as { acceptNode(candidate: WalkableNode): number }).acceptNode(node);
      accept = result === 1;
    }
    if (accept) nodes.push(node);
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child !== undefined) visit(child);
    }
  };
  visit(root);
  return nodes;
}

function patchNodeIterator(target: PatchableWindow): void {
  const prototype = target.NodeIterator.prototype as { nextNode: (this: IteratorLike) => WalkableNode | null };
  const snapshots = new WeakMap<object, { nodes: WalkableNode[]; index: number }>();
  prototype.nextNode = function nextNode(this: IteratorLike): WalkableNode | null {
    let snapshot = snapshots.get(this);
    if (snapshot === undefined) {
      snapshot = { nodes: collectNodes(this.root, this.whatToShow, this.filter), index: 0 };
      snapshots.set(this, snapshot);
    }
    const node = snapshot.nodes[snapshot.index];
    snapshot.index++;
    return node ?? null;
  };
}

if (win !== undefined) {
  patchNodeName(win);
  patchNodeIterator(win);
}
