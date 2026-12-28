import '../support/dom.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeHtml } from '../../src/markdown/sanitize.ts';

describe('sanitizeHtml', () => {
  it('elimina URLs javascript: en HTML crudo', () => {
    const cases = [
      '<a href="javascript:alert(1)">x</a>',
      '<a href=" jav&#9;ascript:alert(1)">x</a>',
      '<svg><a xlink:href="javascript:alert(1)">x</a></svg>',
      '<img src="javascript:alert(1)">',
    ];
    for (const source of cases) {
      assert.doesNotMatch(sanitizeHtml(source), /javascript:/i, source);
    }
  });

  it('una sola pasada limpia 120 <script>', () => {
    const html = sanitizeHtml('<script>alert(1)</script>'.repeat(120));
    assert.equal((html.match(/<script/gi) ?? []).length, 0);
  });

  it('restringe style a text-align y prohíbe controles ajenos', () => {
    assert.doesNotMatch(sanitizeHtml('<div style="color:red">x</div>'), /color:red/i);
    assert.match(sanitizeHtml('<div style="text-align:center">x</div>'), /text-align:center/);
    assert.doesNotMatch(sanitizeHtml('<form>x</form>'), /<form/i);
    assert.doesNotMatch(sanitizeHtml('<textarea>x</textarea>'), /<textarea/i);
    assert.doesNotMatch(sanitizeHtml('<select>x</select>'), /<select/i);
    assert.doesNotMatch(sanitizeHtml('<button class="otro">x</button>'), /<button/i);
    assert.doesNotMatch(sanitizeHtml('<input type="text">'), /<input/i);
  });

  it('añade rel noopener noreferrer a target=_blank', () => {
    assert.match(sanitizeHtml('<a href="https://x.test" target="_blank">x</a>'), /rel="noopener noreferrer"/);
  });
});
