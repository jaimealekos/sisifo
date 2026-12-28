import '../support/dom.ts';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useShortcuts } from '../../src/shell/useShortcuts.ts';

function Harness(p: { onNew(): void; inDialog?: boolean }) {
  useShortcuts({
    onView: () => {},
    onStep: () => {},
    onToday: () => {},
    onNew: p.onNew,
    onSearch: () => {},
    onUndo: () => {},
    onSettings: () => {},
    onSync: () => {},
    onToggleSidebar: () => {},
    onEscape: () => {},
  });
  const field = <input aria-label="Campo" />;
  return p.inDialog === true ? <div role="dialog">{field}</div> : <div>{field}</div>;
}

afterEach(cleanup);

test('Ctrl+Intro llama a onNew también con el foco en un campo', () => {
  let calls = 0;
  render(<Harness onNew={() => { calls += 1; }} />);
  const field = screen.getByLabelText('Campo');
  field.focus();
  fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
  assert.equal(calls, 1);
});

test('Ctrl+Intro no dispara onNew dentro de un diálogo', () => {
  let calls = 0;
  render(<Harness onNew={() => { calls += 1; }} inDialog />);
  const field = screen.getByLabelText('Campo');
  field.focus();
  fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
  assert.equal(calls, 0);
});
