import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Tree, type TreeItem } from '../../src/components/index.ts';

afterEach(cleanup);

const items: TreeItem[] = [
  { id: 'a', label: 'Carpeta', depth: 0, expandable: true, expanded: false, selected: false },
  { id: 'b', label: 'Nota', depth: 1, expandable: false, expanded: false, selected: false },
];

const noop = () => {};

function renderTree(over: Partial<Parameters<typeof Tree>[0]> = {}) {
  return render(
    <Tree
      label="Vault"
      items={items}
      onActivate={noop}
      onToggle={noop}
      onContextMenu={noop}
      {...over}
    />,
  );
}

test('Tree: solo una fila con tabindex 0', () => {
  renderTree();
  const rows = screen.getAllByRole('treeitem');
  assert.equal(rows.filter((row) => row.tabIndex === 0).length, 1);
});

test('Tree: la flecha abajo mueve el foco', () => {
  renderTree();
  const rows = screen.getAllByRole('treeitem');
  fireEvent.keyDown(rows[0]!, { key: 'ArrowDown' });
  assert.equal(document.activeElement, rows[1]);
});

test('Tree: la flecha derecha en una carpeta plegada llama a onToggle', () => {
  const toggled: string[] = [];
  renderTree({ onToggle: (id) => toggled.push(id) });
  fireEvent.keyDown(screen.getAllByRole('treeitem')[0]!, { key: 'ArrowRight' });
  assert.deepEqual(toggled, ['a']);
});

test('Tree: la flecha izquierda en un hijo mueve el foco al padre', () => {
  const expanded: TreeItem[] = [{ ...items[0]!, expanded: true }, items[1]!];
  renderTree({ items: expanded });
  const rows = screen.getAllByRole('treeitem');
  fireEvent.focus(rows[1]!);
  fireEvent.keyDown(rows[1]!, { key: 'ArrowLeft' });
  assert.equal(document.activeElement, rows[0]);
});

test('Tree: Intro llama a onActivate con la fila enfocada', () => {
  const activated: string[] = [];
  renderTree({ onActivate: (id) => activated.push(id) });
  fireEvent.keyDown(screen.getAllByRole('treeitem')[0]!, { key: 'Enter' });
  assert.deepEqual(activated, ['a']);
});

test('Tree: si items se acorta sigue habiendo una fila con tabindex 0', () => {
  const { rerender } = render(
    <Tree label="Vault" items={items} onActivate={noop} onToggle={noop} onContextMenu={noop} />,
  );
  fireEvent.focus(screen.getAllByRole('treeitem')[1]!);
  rerender(<Tree label="Vault" items={[items[0]!]} onActivate={noop} onToggle={noop} onContextMenu={noop} />);
  const rows = screen.getAllByRole('treeitem');
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.tabIndex, 0);
});

const renameProps = {
  id: 'b',
  value: 'nueva',
  error: null,
  onChange: noop,
  onSubmit: noop,
  onCancel: noop,
};

test('Tree: Intro en el renombrado confirma sin activar la fila', () => {
  let submitted = 0;
  const activated: string[] = [];
  renderTree({
    onActivate: (id) => activated.push(id),
    onRename: { ...renameProps, onSubmit: () => (submitted += 1) },
  });
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  assert.equal(submitted, 1);
  assert.deepEqual(activated, []);
});

test('Tree: Esc en el renombrado cancela sin activar la fila', () => {
  let cancelled = 0;
  const activated: string[] = [];
  renderTree({
    onActivate: (id) => activated.push(id),
    onRename: { ...renameProps, onCancel: () => (cancelled += 1) },
  });
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  assert.equal(cancelled, 1);
  assert.deepEqual(activated, []);
});

test('Tree: perder el foco en el renombrado lo confirma', () => {
  let submitted = 0;
  renderTree({ onRename: { ...renameProps, onSubmit: () => (submitted += 1) } });
  fireEvent.blur(screen.getByRole('textbox'));
  assert.equal(submitted, 1);
});

test('Tree: las flechas en el renombrado no mueven el foco del árbol', () => {
  const toggled: string[] = [];
  renderTree({ onToggle: (id) => toggled.push(id), onRename: renameProps });
  const input = screen.getByRole('textbox');
  input.focus();
  assert.equal(document.activeElement, input);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  fireEvent.keyDown(input, { key: 'ArrowRight' });
  fireEvent.keyDown(input, { key: 'ArrowLeft' });
  assert.equal(document.activeElement, input);
  assert.deepEqual(toggled, []);
});
