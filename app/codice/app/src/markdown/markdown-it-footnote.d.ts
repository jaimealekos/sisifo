// `markdown-it-footnote` no publica tipos; el plugin solo registra reglas en markdown-it.

declare module 'markdown-it-footnote' {
  const footnote: (md: unknown) => void;
  export default footnote;
}
