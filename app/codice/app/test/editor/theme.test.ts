import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { editorThemeSpec } from '../../src/editor/theme.ts';

describe('editorTheme', () => {
  it('no contiene ningún color hexadecimal; usa solo variables CSS', () => {
    const source = readFileSync(new URL('../../src/editor/theme.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/);
  });

  it('la regla del foco usa outline none y ninguna regla es punteada', () => {
    const spec = editorThemeSpec(true);
    const focused = spec['&.cm-focused'] as Record<string, string>;
    assert.equal(focused.outline, 'none');
    assert.doesNotMatch(JSON.stringify(spec), /dotted/);
  });

  it('declara el filo de luz, el velo, la transición y prefers-reduced-motion', () => {
    const spec = editorThemeSpec(true);
    const edge = spec['&::before'] as Record<string, string>;
    assert.match(edge.background!, /var\(--accent\) 22%/);
    assert.equal(edge.transform, 'scaleY(0.6)');
    const focusEdge = spec['&.cm-focused::before'] as Record<string, string>;
    assert.equal(focusEdge.transform, 'scaleY(1)');
    assert.match((spec['&.cm-focused'] as Record<string, string>).boxShadow!, /inset 0 0 0 1px/);
    assert.ok('@media (prefers-reduced-motion: reduce)' in spec);
  });
});
