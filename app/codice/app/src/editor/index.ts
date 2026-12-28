// Superficie pública del módulo ui-editor.

export type { EditorKind, EditorOptions } from './create.ts';
export { createEditorState, mountEditor } from './create.ts';
export { applyExternalText, externalTransaction } from './external.ts';
export {
  indentList,
  insertLink,
  outdentList,
  setHeading,
  toggleBold,
  toggleBulletList,
  toggleHighlight,
  toggleInlineCode,
  toggleItalic,
  toggleNumberedList,
  toggleQuote,
  toggleStrikethrough,
  toggleTask,
  toggleTaskAtLine,
  toggleTaskInText,
} from './commands.ts';
