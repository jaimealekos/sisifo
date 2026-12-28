// Plan de rutas de una importación de Notion: quita los identificadores de 32
// caracteres hexadecimales, resuelve choques de nombres y reescribe los enlaces
// internos a rutas relativas válidas hacia los nombres definitivos.

import { t } from '../i18n/index.ts';

const WINDOWS_RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

/** Quita los identificadores de 32 caracteres hexadecimales de Notion y el espacio previo. */
export function stripNotionId(text: string): string {
  return text.replace(/\s*[0-9a-fA-F]{32}/g, '').trim();
}

function splitExtension(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return { stem: name, extension: '' };
  return { stem: name.slice(0, dot), extension: name.slice(dot) };
}

function cleanName(text: string): string {
  const cleaned = stripNotionId(text).replace(/[. ]+$/g, '').trim();
  return cleaned === '' ? t('Sin título') : cleaned;
}

function isReservedWindowsName(name: string): boolean {
  const base = (name.split('.')[0] ?? '').trim();
  return WINDOWS_RESERVED.test(base);
}

function directoryOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
}

function joinDest(directory: string, name: string): string {
  return directory === '' ? name : `${directory}/${name}`;
}

function normalizeVirtualPath(path: string): string {
  const parts: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
      else parts.push('..');
    } else {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/[!'()*]/g, (char) => {
    const code = char.charCodeAt(0).toString(16).toUpperCase();
    return `%${code}`;
  });
}

class PathAllocator {
  private readonly used = new Map<string, Set<string>>();

  private usedNames(directory: string): Set<string> {
    let names = this.used.get(directory);
    if (names === undefined) {
      names = new Set();
      this.used.set(directory, names);
    }
    return names;
  }

  allocateDirectory(parentDest: string, desired: string): string {
    const names = this.usedNames(parentDest);
    let candidate = desired;
    let counter = 2;
    while (names.has(candidate.toLowerCase()) || isReservedWindowsName(candidate)) {
      candidate = `${desired} (${counter})`;
      counter += 1;
    }
    names.add(candidate.toLowerCase());
    return candidate;
  }

  allocateFile(destDir: string, desiredName: string): string {
    const names = this.usedNames(destDir);
    const { stem, extension } = splitExtension(desiredName);
    let candidate = `${stem}${extension}`;
    let counter = 2;
    while (names.has(candidate.toLowerCase()) || isReservedWindowsName(candidate)) {
      candidate = `${stem} (${counter})${extension}`;
      counter += 1;
    }
    names.add(candidate.toLowerCase());
    return candidate;
  }
}

export interface NotionPathPlan {
  destinationFor(source: string): string | undefined;
  /** Reserva un fichero nuevo junto al destino de `source` (p. ej. la nota de un CSV). */
  allocateSibling(source: string, fileName: string): string;
  /** Reescribe los enlaces relativos del Markdown de `source`. */
  rewriteLinks(source: string, text: string): string;
}

/** Bloque cercado (hasta su cierre o el final) o tramo de código en línea: no se tocan. */
const CODE = /^[ \t]*(?<fence>`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:^[ \t]*\k<fence>[`~]*[ \t]*$|(?![\s\S]))|(?![\s\S]))|(?<!`)(?<tick>`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\k<tick>(?!`)/;
/** Enlace o imagen: corchetes anidados en el texto y paréntesis equilibrados en el destino. */
const LINK =
  /(?<prefix>!?\[(?:\\.|[^\[\]\\]|\[(?:\\.|[^\[\]\\])*\])*\]\(\s*)(?<target><[^>]*>|(?:[^()\s]|\((?:[^()\s]|\([^()\s]*\))*\))+)(?<title>\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?(?<suffix>\s*\))/;
const CODE_OR_LINK = new RegExp(`${CODE.source}|${LINK.source}`, 'gm');

export function planNotionPaths(files: readonly { path: string }[]): NotionPathPlan {
  const allocator = new PathAllocator();
  const destinationDirs = new Map<string, string>([['', '']]);
  const destinations = new Map<string, string>();
  const sourceEntries: Array<[string, string]> = [];

  const ensureDestinationDir = (sourceDir: string): string => {
    const existing = destinationDirs.get(sourceDir);
    if (existing !== undefined) return existing;
    const slash = sourceDir.lastIndexOf('/');
    const parentSource = slash === -1 ? '' : sourceDir.slice(0, slash);
    const sourceName = slash === -1 ? sourceDir : sourceDir.slice(slash + 1);
    const parentDest = ensureDestinationDir(parentSource);
    const destName = allocator.allocateDirectory(parentDest, cleanName(sourceName));
    const destDir = joinDest(parentDest, destName);
    destinationDirs.set(sourceDir, destDir);
    return destDir;
  };

  const sources = files.map((file) => file.path).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const source of sources) {
    if (destinations.has(source)) continue;
    const slash = source.lastIndexOf('/');
    const sourceDir = slash === -1 ? '' : source.slice(0, slash);
    const fileName = slash === -1 ? source : source.slice(slash + 1);
    const destDir = ensureDestinationDir(sourceDir);
    const { stem, extension } = splitExtension(fileName);
    const destination = joinDest(destDir, allocator.allocateFile(destDir, `${cleanName(stem)}${extension}`));
    destinations.set(source, destination);
    sourceEntries.push([source, destination]);
  }

  const byBasename = new Map<string, string[]>();
  for (const [source, destination] of sourceEntries) {
    const base = (source.slice(source.lastIndexOf('/') + 1)).toLowerCase();
    const list = byBasename.get(base) ?? [];
    list.push(destination);
    byBasename.set(base, list);
  }

  const resolveSourceTarget = (currentSource: string, rawPath: string): string | undefined => {
    const normalizedRaw = rawPath.replaceAll('\\', '/');
    const candidates: string[] = [];
    if (normalizedRaw.startsWith('/')) {
      candidates.push(normalizeVirtualPath(normalizedRaw.slice(1)));
    } else {
      const currentDir = directoryOf(currentSource);
      candidates.push(normalizeVirtualPath(currentDir === '' ? normalizedRaw : `${currentDir}/${normalizedRaw}`));
    }
    candidates.push(normalizeVirtualPath(normalizedRaw));

    for (const candidate of candidates) {
      if (candidate === '..' || candidate.startsWith('../')) continue;
      const lower = candidate.toLowerCase();
      const found = sourceEntries.find(([source]) => source.toLowerCase() === lower);
      if (found !== undefined) return found[1];
    }

    const suffix = normalizedRaw.replace(/^\/+/, '').toLowerCase();
    const suffixMatches = sourceEntries.filter(([source]) => {
      const lower = source.toLowerCase();
      return lower === suffix || lower.endsWith(`/${suffix}`);
    });
    if (suffixMatches.length === 1) return suffixMatches[0]![1];

    const base = suffix.slice(suffix.lastIndexOf('/') + 1);
    const baseMatches = byBasename.get(base) ?? [];
    if (baseMatches.length === 1) return baseMatches[0];
    return undefined;
  };

  const rewriteTarget = (source: string, currentDest: string, rawTarget: string): string => {
    if (rawTarget === '' || rawTarget.startsWith('#')) return rawTarget;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawTarget) || rawTarget.startsWith('//')) return rawTarget;

    const hashIndex = rawTarget.indexOf('#');
    const rawPath = hashIndex === -1 ? rawTarget : rawTarget.slice(0, hashIndex);
    const fragment = hashIndex === -1 ? '' : rawTarget.slice(hashIndex);
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      decodedPath = rawPath;
    }

    const targetDest = resolveSourceTarget(source, decodedPath);
    if (targetDest === undefined) {
      const cleaned = decodedPath
        .split('/')
        .map((segment) => {
          if (segment === '' || segment === '.' || segment === '..') return segment;
          return encodePathSegment(stripNotionId(segment));
        })
        .join('/');
      return `${cleaned}${fragment}`;
    }

    const fromParts = directoryOf(currentDest).split('/').filter((part) => part !== '');
    const targetParts = targetDest.split('/');
    let common = 0;
    while (
      common < fromParts.length &&
      common < targetParts.length - 1 &&
      fromParts[common] === targetParts[common]
    ) {
      common += 1;
    }
    const relativeParts: string[] = [];
    for (let index = common; index < fromParts.length; index += 1) relativeParts.push('..');
    for (let index = common; index < targetParts.length; index += 1) relativeParts.push(targetParts[index]!);
    const relative = relativeParts.map(encodePathSegment).join('/');
    return `${relative}${fragment}`;
  };

  return {
    destinationFor(source: string): string | undefined {
      return destinations.get(source);
    },
    allocateSibling(source: string, fileName: string): string {
      const destination = destinations.get(source);
      if (destination === undefined) {
        throw new Error(t('No se encontró la ruta importada de «{file}».', { file: source }));
      }
      const destDir = directoryOf(destination);
      return joinDest(destDir, allocator.allocateFile(destDir, fileName));
    },
    rewriteLinks(source: string, text: string): string {
      const currentDest = destinations.get(source);
      if (currentDest === undefined) return text;
      return text.replace(
        CODE_OR_LINK,
        (match: string, ...args: unknown[]) => {
          const groups = args.at(-1) as Record<string, string | undefined>;
          const { prefix, target: targetToken, title, suffix } = groups;
          if (prefix === undefined || targetToken === undefined) return match; // código
          const isAngle = targetToken.startsWith('<') && targetToken.endsWith('>');
          const rawTarget = isAngle ? targetToken.slice(1, -1) : targetToken;
          if (rawTarget === '' || rawTarget.startsWith('#')) return match;
          if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawTarget) || rawTarget.startsWith('//')) return match;
          return `${prefix}${rewriteTarget(source, currentDest, rawTarget)}${title ?? ''}${suffix ?? ''}`;
        },
      );
    },
  };
}
