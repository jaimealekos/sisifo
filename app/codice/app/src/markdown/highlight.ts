// Coloreado de bloques de código con analizadores Lezer.
// Devuelve HTML con `<span class="tok-…">`; lenguaje desconocido → texto escapado.

import { highlightTree, tagHighlighter, tags } from '@lezer/highlight';
import type { Language } from '@codemirror/language';
import { javascriptLanguage, jsxLanguage, tsxLanguage, typescriptLanguage } from '@codemirror/lang-javascript';
import { jsonLanguage } from '@codemirror/lang-json';
import { htmlLanguage } from '@codemirror/lang-html';
import { cssLanguage } from '@codemirror/lang-css';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { pythonLanguage } from '@codemirror/lang-python';
import { yamlLanguage } from '@codemirror/lang-yaml';
import { xmlLanguage } from '@codemirror/lang-xml';
import { sql } from '@codemirror/lang-sql';
import { cppLanguage } from '@codemirror/lang-cpp';
import { javaLanguage } from '@codemirror/lang-java';
import { goLanguage } from '@codemirror/lang-go';
import { rustLanguage } from '@codemirror/lang-rust';
import { phpLanguage } from '@codemirror/lang-php';
import { escapeHtml } from './escape.ts';

/** Clases `tok-*` que colorea reader.css con los tokens `--syn-*` del diseño. */
const highlighter = tagHighlighter([
  { tag: tags.comment, class: 'tok-comment' },
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.definitionKeyword, tags.moduleKeyword, tags.modifier], class: 'tok-keyword' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.escape, tags.character], class: 'tok-string' },
  { tag: tags.function(tags.variableName), class: 'tok-func' },
  { tag: [tags.variableName, tags.propertyName], class: 'tok-var' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom, tags.literal], class: 'tok-value' },
  { tag: [tags.typeName, tags.className, tags.namespace], class: 'tok-type' },
  { tag: tags.tagName, class: 'tok-tag' },
  { tag: tags.attributeName, class: 'tok-attr' },
  { tag: tags.operator, class: 'tok-operator' },
  { tag: [tags.punctuation, tags.bracket, tags.separator], class: 'tok-punct' },
  { tag: tags.meta, class: 'tok-meta' },
]);

interface ParserFactory {
  (): Language;
}

const FACTORIES: Record<string, ParserFactory> = {
  javascript: () => javascriptLanguage,
  typescript: () => typescriptLanguage,
  jsx: () => jsxLanguage,
  tsx: () => tsxLanguage,
  json: () => jsonLanguage,
  html: () => htmlLanguage,
  css: () => cssLanguage,
  markdown: () => markdownLanguage,
  python: () => pythonLanguage,
  yaml: () => yamlLanguage,
  xml: () => xmlLanguage,
  sql: () => sql().language,
  cpp: () => cppLanguage,
  java: () => javaLanguage,
  go: () => goLanguage,
  rust: () => rustLanguage,
  php: () => phpLanguage,
};

/** Alias habituales de las vallas de código. */
const ALIASES: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  py: 'python',
  yml: 'yaml',
  htm: 'html',
  md: 'markdown',
  c: 'cpp',
  'c++': 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  rs: 'rust',
};

const cache = new Map<string, Language | null>();

function getLanguage(language: string): Language | null {
  const key = language.trim().toLowerCase();
  const canonical = ALIASES[key] ?? key;
  if (cache.has(canonical)) return cache.get(canonical) ?? null;
  const factory = FACTORIES[canonical];
  const resolved = factory === undefined ? null : factory();
  cache.set(canonical, resolved);
  return resolved;
}

export function highlightCode(code: string, language: string): string {
  const parser = getLanguage(language);
  if (parser === null) return escapeHtml(code);

  const tree = parser.parser.parse(code);
  let html = '';
  let pos = 0;
  highlightTree(tree, highlighter, (from, to, classes) => {
    if (from > pos) html += escapeHtml(code.slice(pos, from));
    html += `<span class="${classes}">${escapeHtml(code.slice(from, to))}</span>`;
    pos = to;
  });
  html += escapeHtml(code.slice(pos));
  return html;
}
