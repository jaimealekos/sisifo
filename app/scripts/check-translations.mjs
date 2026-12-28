// Comprueba las traducciones de cada paquete.
// Uso: `node scripts/check-translations.mjs [--errores] [paquete…]`; sin paquetes, todos.
// `--errores` lista además los `new Error('…')` sin traducir, que solo hay que traducir si llegan
// a pantalla. Analiza el código con TypeScript (JavaScript puro: funciona desde una unidad de red).

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Paquetes con textos visibles: carpeta de fuentes relativa a la raíz. */
export const PACKAGES = [
  'suite/src',
  'suite/rail/src',
  'suite-ui/src',
  'gmail/app/src',
  'gmail/desktop/src',
  'memento/app/src',
  'memento/core/src',
  'memento/desktop/src',
  'codice/app/src',
  'codice/core/src',
  'codice/desktop/src',
  'codice/pwa/src',
  'todo/app/src',
  'todo/core/src',
  'todo/desktop/src',
  'contactos/app/src',
  'contactos/core/src',
  'contactos/desktop/src',
];

const TYPESCRIPT_HOMES = ['suite/rail', 'suite', 'suite-ui'];
const IGNORE_MARK = 'sin traducir';
const LOG_CALL = /(^|\.)(log|logLine|warn|debug|info|error|trace)$/;
const TEXT_ATTRIBUTES = new Set(['aria-label', 'aria-description', 'title', 'placeholder', 'alt', 'label']);
const SPANISH_SIGN = /[áéíóúüñ¿¡«»]/i;
const SPANISH_WORDS =
  /(^|[\s(])(el|la|los|las|un|una|de|del|al|no|se|sin|con|para|por|que|tu|tus|en|es|está|ya|y|o|su|sus|hay|más)(?=[\s,.:;)…]|$)/gi;

function loadTypescript() {
  for (const home of TYPESCRIPT_HOMES) {
    const file = path.join(ROOT, home, 'node_modules', 'typescript', 'lib', 'typescript.js');
    if (existsSync(file)) return createRequire(import.meta.url)(file);
  }
  throw new Error('No se encuentra TypeScript: ejecuta «npm install» en suite/rail.');
}

const ts = loadTypescript();

function looksSpanish(text) {
  if (!/\p{L}{2}/u.test(text)) return false;
  if (SPANISH_SIGN.test(text)) return true;
  return text.trim().includes(' ') && (text.match(SPANISH_WORDS) ?? []).length > 0;
}

function placeholders(text) {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join();
}

function parse(fileName, source) {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
}

/** Texto de un literal sin interpolación, o null. */
function literalText(node) {
  return node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
}

/** Claves de `en.ts`: Map clave → { value, line }, con las repetidas aparte. */
function readDictionary(fileName, source) {
  const file = parse(fileName, source);
  const entries = new Map();
  const problems = [];
  const visit = (node) => {
    if (ts.isPropertyAssignment(node)) {
      const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      const key = ts.isIdentifier(node.name) ? node.name.text : literalText(node.name);
      const value = literalText(node.initializer);
      if (key === null || value === null) problems.push(`${fileName}:${line} la entrada no es un par de literales`);
      else if (entries.has(key)) problems.push(`${fileName}:${line} clave repetida: «${key}»`);
      else entries.set(key, { value, line });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { entries, problems };
}

function isFunctionBoundary(node) {
  return ts.isFunctionLike(node) || (ts.isPropertyDeclaration(node) && !node.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword));
}

/** Analiza un fichero: claves usadas y problemas. */
export function inspectSource(fileName, source) {
  const file = parse(fileName, source);
  const lines = source.split(/\r?\n/);
  const used = new Map();
  const problems = [];
  const errors = [];
  const at = (node) => file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const ignored = (node) => (lines[at(node) - 1] ?? '').includes(`// ${IGNORE_MARK}`);
  const report = (node, text) => problems.push(`${fileName}:${at(node)} ${text}`);

  const visit = (node, state) => {
    let next = isFunctionBoundary(node) ? { ...state, running: true } : state;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(file);
      if (callee === 't' || callee === 'msg') {
        const key = literalText(node.arguments[0]);
        if (callee === 't' && !state.running) report(node, 't() se llama al cargar el módulo');
        if (key !== null) used.set(key, `${fileName}:${at(node)}`);
        else if (callee === 'msg' || node.arguments[0] === undefined || ts.isTemplateExpression(node.arguments[0])) {
          report(node, `${callee}() necesita un texto literal`);
        }
        // Los textos de los argumentos siguientes (parámetros) sí se miran.
        for (const argument of node.arguments.slice(key === null ? 0 : 1)) visit(argument, next);
        return;
      }
      if (LOG_CALL.test(callee)) next = { ...next, log: true };
    }
    if (ts.isNewExpression(node) && /Error$/.test(node.expression.getText(file))) next = { ...next, error: true };
    if (ts.isJsxText(node)) {
      if (/\p{L}{2}/u.test(node.text) && !ignored(node)) report(node, `texto sin t(): «${node.text.trim()}»`);
      return;
    }
    if (ts.isJsxAttribute(node) && TEXT_ATTRIBUTES.has(node.name.getText(file))) {
      const text = literalText(node.initializer);
      if (text !== null && /\p{L}{2}/u.test(text) && !ignored(node)) report(node, `atributo sin t(): «${text}»`);
      if (text !== null) return;
    }
    const text = ts.isTemplateExpression(node)
      ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('…')
      : literalText(node);
    if (text !== null && !next.log && looksSpanish(text) && !ignored(node)) {
      if (next.error) errors.push(`${fileName}:${at(node)} «${text}»`);
      else report(node, `texto sin t(): «${text}»`);
    }
    ts.forEachChild(node, (child) => visit(child, next));
  };
  visit(file, { running: false, log: false, error: false });
  return { used, problems, errors };
}

function sourceFiles(directory) {
  return readdirSync(directory, { recursive: true })
    .map((name) => String(name).replaceAll('\\', '/'))
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith('.d.ts') && !name.startsWith('i18n/'))
    .sort();
}

/** Cruza los ficheros de un paquete con su diccionario. */
export function checkPackage(name, root = ROOT) {
  const directory = path.join(root, name);
  const used = new Map();
  const problems = [];
  const errors = [];
  for (const file of sourceFiles(directory)) {
    const result = inspectSource(`${name}/${file}`, readFileSync(path.join(directory, file), 'utf8'));
    for (const [key, where] of result.used) if (!used.has(key)) used.set(key, where);
    problems.push(...result.problems);
    errors.push(...result.errors);
  }
  const dictionaryFile = path.join(directory, 'i18n', 'en.ts');
  if (!existsSync(dictionaryFile)) {
    if (used.size > 0) problems.push(`${name}: falta i18n/en.ts`);
    return { problems, errors, keys: used.size };
  }
  const label = `${name}/i18n/en.ts`;
  const dictionary = readDictionary(label, readFileSync(dictionaryFile, 'utf8'));
  problems.push(...dictionary.problems);
  for (const [key, where] of used) {
    const entry = dictionary.entries.get(key);
    if (entry === undefined) problems.push(`${where} falta en en.ts: «${key}»`);
    else if (entry.value.trim() === '') problems.push(`${label}:${entry.line} traducción vacía: «${key}»`);
    else if (placeholders(key) !== placeholders(entry.value)) {
      problems.push(`${label}:${entry.line} parámetros distintos: «${key}» / «${entry.value}»`);
    }
  }
  for (const [key, entry] of dictionary.entries) {
    if (!used.has(key)) problems.push(`${label}:${entry.line} sobra, nadie la usa: «${key}»`);
  }
  return { problems, errors, keys: used.size };
}

function main(args) {
  const listErrors = args.includes('--errores');
  const names = args.filter((arg) => !arg.startsWith('--')).map((arg) => arg.replaceAll('\\', '/').replace(/\/$/, ''));
  const unknown = names.filter((name) => !PACKAGES.includes(name));
  if (unknown.length > 0) {
    console.error(`Paquete desconocido: ${unknown.join(', ')}. Valen: ${PACKAGES.join(', ')}.`);
    return 2;
  }
  let failed = false;
  for (const name of names.length > 0 ? names : PACKAGES) {
    const { problems, errors, keys } = checkPackage(name);
    for (const problem of problems) console.error(problem);
    if (listErrors) for (const error of errors) console.log(`error sin traducir: ${error}`);
    console.log(`${name}: ${keys} textos, ${problems.length} problemas, ${errors.length} errores sin traducir`);
    if (problems.length > 0) failed = true;
  }
  return failed ? 1 : 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
