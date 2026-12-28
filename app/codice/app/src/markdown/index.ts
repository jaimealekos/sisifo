// Superficie pública del módulo ui-markdown.

export type { LinkTarget, RenderContext, Heading, RenderResult } from './render.ts';
export type { Frontmatter } from './frontmatter.ts';
export { renderMarkdown, parseWikilink, slugify } from './render.ts';
export { parseFrontmatter, updateFrontmatter } from './frontmatter.ts';
export { highlightCode } from './highlight.ts';
