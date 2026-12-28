// Tema de CodeMirror para el editor. Usa exclusivamente las variables CSS de
// el diseño, nunca colores literales, para que el
// tema activo de la app module el editor igual que el resto de la interfaz.

import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { tags } from '@lezer/highlight';

/** Colores de sintaxis: siempre con las variables --syn-* del diseño. */
const highlightStyle = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: 'var(--syn-keyword)' },
  { tag: [tags.string, tags.special(tags.string), tags.escape], color: 'var(--syn-string)' },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.labelName],
    color: 'var(--syn-func)',
  },
  { tag: [tags.variableName, tags.propertyName], color: 'var(--syn-var)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--syn-value)' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--syn-type)' },
  { tag: tags.operator, color: 'var(--syn-operator)' },
  { tag: [tags.punctuation, tags.bracket, tags.separator], color: 'var(--syn-punct)' },
  { tag: tags.tagName, color: 'var(--syn-tag)' },
  { tag: tags.attributeName, color: 'var(--syn-attr)' },
  { tag: tags.url, color: 'var(--link-external-color)' },
  { tag: [tags.monospace], fontFamily: 'var(--font-mono)' },
]);

/**
 * Especificación de estilos del tema del editor, exportada para poder comprobarla sin montar
 * CodeMirror. `readableLineLength` limita la columna a la de lectura; si es false, ocupa todo el ancho. El texto plano usa `--font-text`; la vista
 * previa en vivo, `--font-editor` (§1.4).
 */
export function editorThemeSpec(readableLineLength: boolean, kind: 'markdown' | 'text' = 'markdown') {
  const maxWidth = readableLineLength ? 'calc(var(--line-width) + 2 * var(--editor-pad-x))' : 'none';
  const fontFamily = kind === 'text' ? 'var(--font-text)' : 'var(--font-editor)';
  return {
      '&': {
        color: 'var(--text-normal)',
        backgroundColor: 'var(--bg-primary)',
        fontSize: 'var(--fs-text)',
        position: 'relative',
        borderRadius: 'var(--r-m)',
        // El velo y el filo de luz aparecen con el foco.
        transition: 'box-shadow 200ms var(--ease-out)',
      },
      // Sin el contorno punteado por defecto de CodeMirror.
      '&.cm-focused': {
        outline: 'none',
        boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--text-normal) 4%, transparent)',
        transition: 'box-shadow 320ms cubic-bezier(0.2, 0.7, 0.2, 1)',
      },
      // Filo de luz: línea vertical de 2 px justo a la izquierda del texto, fuera del área, con 8 px de
      // aire. En la vista de nota shell.css da --s-2 de relleno a .cm-content, ensancha el área y
      // recoloca el filo (left -2px).
      '&::before': {
        content: '""',
        position: 'absolute',
        left: '-10px',
        top: '0',
        bottom: '0',
        width: '2px',
        pointerEvents: 'none',
        background: 'linear-gradient(to bottom, transparent, color-mix(in srgb, var(--accent) 22%, transparent) 50%, transparent)',
        opacity: '0',
        transform: 'scaleY(0.6)',
        transformOrigin: 'center',
        transition: 'opacity 200ms var(--ease-out), transform 200ms var(--ease-out)',
      },
      '&.cm-focused::before': {
        opacity: '1',
        transform: 'scaleY(1)',
        transition: 'opacity 320ms cubic-bezier(0.2, 0.7, 0.2, 1), transform 320ms cubic-bezier(0.2, 0.7, 0.2, 1)',
      },
      '@media (prefers-reduced-motion: reduce)': {
        '&::before': {
          transform: 'none',
          transition: 'opacity 320ms var(--ease-out)',
        },
        '&.cm-focused::before': {
          transform: 'none',
          transition: 'opacity 320ms var(--ease-out)',
        },
      },
      '.cm-scroller': {
        fontFamily,
        lineHeight: 'var(--lh-text)',
      },
      '.cm-content': {
        caretColor: 'var(--caret-color)',
        padding: 'var(--editor-pad-top) var(--editor-pad-x) var(--editor-pad-bottom)',
        maxWidth,
        margin: '0 auto',
      },
      '.cm-line': {
        padding: '0',
      },
      '&.cm-focused .cm-cursor': {
        borderLeftColor: 'var(--caret-color)',
      },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: 'var(--selection)',
      },
      '.cm-activeLine': {
        backgroundColor: 'var(--bg-hover)',
      },
      '.cm-gutters': {
        backgroundColor: 'var(--bg-primary)',
        color: 'var(--text-faint)',
        border: 'none',
      },
      '.cm-panels': {
        backgroundColor: 'var(--bg-elevated)',
        color: 'var(--text-normal)',
      },
      '.cm-panels.cm-panels-top': {
        borderBottom: '1px solid var(--border)',
      },
      '.cm-textfield': {
        height: 'var(--btn-h)',
        padding: '0 var(--s-3)',
        borderRadius: 'var(--r-s)',
        border: '1px solid var(--border-strong)',
        backgroundColor: 'var(--bg-input)',
        color: 'var(--text-normal)',
        fontFamily: 'var(--font-ui)',
        fontSize: 'var(--fs-ui)',
      },
      '.cm-textfield:focus': {
        borderColor: 'var(--focus)',
        boxShadow: '0 0 0 1px var(--focus)',
        outline: 'none',
      },
      '.cm-button': {
        height: 'var(--btn-h)',
        padding: '0 var(--s-4)',
        borderRadius: 'var(--r-s)',
        border: '1px solid var(--border)',
        backgroundColor: 'var(--control)',
        color: 'var(--text-normal)',
        fontFamily: 'var(--font-ui)',
        fontSize: 'var(--fs-ui)',
        fontWeight: '500',
        cursor: 'pointer',
      },
      '.cm-button:hover': {
        backgroundColor: 'var(--control-hover)',
      },
      '.cm-searchMatch': {
        backgroundColor: 'var(--accent-soft)',
      },
      '.cm-searchMatch.cm-searchMatch-selected': {
        backgroundColor: 'var(--bg-active)',
      },
      '.cm-tooltip': {
        backgroundColor: 'var(--bg-elevated)',
        border: '1px solid var(--border)',
        borderRadius: '10px',
        color: 'var(--text-normal)',
      },
      '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        backgroundColor: 'var(--bg-active)',
        color: 'var(--text-normal)',
      },
  };
}

/**
 * Tema del editor. `readableLineLength` limita la columna a la de lectura; si es false, ocupa todo el ancho. El texto plano usa `--font-text`;
 * la vista previa en vivo, `--font-editor` (§1.4).
 */
export function editorTheme(readableLineLength: boolean, kind: 'markdown' | 'text' = 'markdown'): Extension {
  return [EditorView.theme(editorThemeSpec(readableLineLength, kind)), syntaxHighlighting(highlightStyle)];
}
