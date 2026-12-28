// Compara la carpeta del vault con el índice y deduce los cambios locales,
// incluidos los renombrados.

import type { FileStat, IndexEntry, LocalChange, ScanResult, VaultFs } from '../types.ts';
import { FileNotFoundError } from '../errors.ts';
import { sha256Hex } from '../hash.ts';
import { checkPath, isSyncExcluded, pathKey, splitPath } from '../paths/paths.ts';
import { t } from '../i18n/index.ts';

export interface ScanOptions {
  /** Por defecto sha256Hex de core/src/hash.ts. */
  hash?: (data: Uint8Array) => Promise<string>;
}

type HashFn = (data: Uint8Array) => Promise<string>;
type MovedChange = Extract<LocalChange, { kind: 'moved' }>;
type ModifiedChange = Extract<LocalChange, { kind: 'modified' }>;
type CreatedChange = Extract<LocalChange, { kind: 'created' }>;
type DeletedChange = Extract<LocalChange, { kind: 'deleted' }>;
type InvalidItem = { path: string; reason: string };

interface Candidate {
  path: string;
  stat: FileStat;
}

interface Classification {
  candidates: Candidate[];
  invalid: InvalidItem[];
  /** Claves de todo lo listado, también excluidos e inválidos: evita borrados falsos. */
  listedKeys: Set<string>;
}

interface MatchOutcome {
  moved: MovedChange[];
  modified: ModifiedChange[];
  touched: IndexEntry[];
  disappeared: IndexEntry[];
  /** Candidatas primarias de cada clave; las que chocan por mayúsculas quedan fuera. */
  primaries: Set<string>;
  matchedCandidates: Set<string>;
}

interface RenamePair {
  entry: IndexEntry;
  candidate: Candidate;
}

export async function scan(fs: VaultFs, entries: IndexEntry[], options: ScanOptions = {}): Promise<ScanResult> {
  const hash = options.hash ?? sha256Hex;
  const classified = classify(await fs.list());
  const matched = await matchEntries(classified, entries, fs, hash);
  const renamed = await resolveRenames(classified, matched, fs, hash);
  return sortChanges({
    changes: [...matched.moved, ...matched.modified, ...renamed.moved, ...renamed.created, ...renamed.deleted],
    touched: matched.touched,
    invalid: classified.invalid,
  });
}

/** Separa lo listado en candidatas válidas, rutas inválidas y claves de todo lo visto. */
function classify(listed: Map<string, FileStat>): Classification {
  const candidates: Candidate[] = [];
  const invalid: InvalidItem[] = [];
  const listedKeys = new Set<string>();
  for (const [path, stat] of listed) {
    listedKeys.add(pathKey(path));
    if (isSyncExcluded(path)) continue;
    const failure = checkPath(path);
    if (failure !== null) {
      invalid.push({ path, reason: failure.detail });
      continue;
    }
    candidates.push({ path, stat });
  }
  return { candidates, invalid, listedKeys };
}

/** Empareja cada entrada con su candidata y deduce modified/touched/moved y desaparecidas. */
async function matchEntries(
  classification: Classification,
  entries: IndexEntry[],
  fs: VaultFs,
  hash: HashFn,
): Promise<MatchOutcome> {
  const primaryByKey = primaryCandidates(classification, entries);
  const primaries = new Set<string>();
  for (const candidate of primaryByKey.values()) primaries.add(candidate.path);
  const moved: MovedChange[] = [];
  const modified: ModifiedChange[] = [];
  const touched: IndexEntry[] = [];
  const disappeared: IndexEntry[] = [];
  const matchedCandidates = new Set<string>();

  for (const entry of entries) {
    const key = pathKey(entry.path);
    const candidate = primaryByKey.get(key);
    if (candidate === undefined) {
      if (!classification.listedKeys.has(key)) disappeared.push(entry);
      continue;
    }
    matchedCandidates.add(candidate.path);
    const samePath = candidate.path === entry.path;

    if (entry.version === 0) {
      const currentHash = await readHash(fs, hash, candidate.path);
      if (currentHash === null) {
        disappeared.push(entry);
      } else {
        modified.push({ kind: 'modified', entry, hash: currentHash, size: candidate.stat.size, mtime: candidate.stat.mtime });
      }
      continue;
    }

    if (samePath && candidate.stat.size === entry.size && candidate.stat.mtime === entry.mtime) continue;

    const currentHash = await readHash(fs, hash, candidate.path);
    if (currentHash === null) {
      disappeared.push(entry);
    } else if (currentHash === entry.hash && samePath) {
      touched.push({ ...entry, size: candidate.stat.size, mtime: candidate.stat.mtime });
    } else if (!samePath) {
      // La ruta cambió (mayúsculas): moved, aunque el contenido también cambie.
      moved.push({ kind: 'moved', entry, path: candidate.path, size: candidate.stat.size, mtime: candidate.stat.mtime });
    } else {
      modified.push({ kind: 'modified', entry, hash: currentHash, size: candidate.stat.size, mtime: candidate.stat.mtime });
    }
  }
  return { moved, modified, touched, disappeared, primaries, matchedCandidates };
}

/** Elige la candidata de cada clave y manda a `invalid` las que chocan solo por mayúsculas. */
function primaryCandidates(classification: Classification, entries: IndexEntry[]): Map<string, Candidate> {
  const entriesByKey = new Map<string, IndexEntry>();
  for (const entry of entries) {
    const key = pathKey(entry.path);
    if (!entriesByKey.has(key)) entriesByKey.set(key, entry);
  }

  const primaryByKey = new Map<string, Candidate>();
  for (const [key, group] of groupCandidates(classification.candidates)) {
    const primary = group.find((candidate) => candidate.path === entriesByKey.get(key)?.path) ?? group[0]!;
    primaryByKey.set(key, primary);
    for (const candidate of group) {
      if (candidate.path !== primary.path) {
        classification.invalid.push({ path: candidate.path, reason: t('coincide con otra ruta salvo mayúsculas') });
      }
    }
  }
  return primaryByKey;
}

/** Agrupa por clave de ruta y ordena cada grupo por unidades de código. */
function groupCandidates(candidates: Candidate[]): Map<string, Candidate[]> {
  const groups = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const key = pathKey(candidate.path);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [candidate]);
    else group.push(candidate);
  }
  for (const group of groups.values()) group.sort((a, b) => compareCodeUnits(a.path, b.path));
  return groups;
}

/** Calcula los hashes de las nuevas que pueden renombrarse y empareja con las desaparecidas. */
async function resolveRenames(
  classification: Classification,
  matched: MatchOutcome,
  fs: VaultFs,
  hash: HashFn,
): Promise<{ moved: MovedChange[]; created: CreatedChange[]; deleted: DeletedChange[] }> {
  const news = classification.candidates.filter(
    (candidate) => matched.primaries.has(candidate.path) && !matched.matchedCandidates.has(candidate.path),
  );
  const gone = matched.disappeared.filter((entry) => entry.version > 0);
  const goneSizes = new Set(gone.map((entry) => entry.size));
  const newHashes = new Map<string, string>();
  for (const candidate of news) {
    if (!goneSizes.has(candidate.stat.size)) continue;
    const currentHash = await readHash(fs, hash, candidate.path);
    if (currentHash !== null) newHashes.set(candidate.path, currentHash);
  }
  const liveNews = news.filter((candidate) => !goneSizes.has(candidate.stat.size) || newHashes.has(candidate.path));

  const pairs = pairRenames(gone, liveNews, newHashes);
  const renamed = new Set(pairs.map((pair) => pair.entry));
  const usedNews = new Set(pairs.map((pair) => pair.candidate.path));
  const moved: MovedChange[] = pairs.map((pair) => ({
    kind: 'moved',
    entry: pair.entry,
    path: pair.candidate.path,
    size: pair.candidate.stat.size,
    mtime: pair.candidate.stat.mtime,
  }));
  const created: CreatedChange[] = liveNews
    .filter((candidate) => !usedNews.has(candidate.path))
    .map((candidate) => ({ kind: 'created', path: candidate.path, size: candidate.stat.size, mtime: candidate.stat.mtime }));
  const deleted: DeletedChange[] = matched.disappeared
    .filter((entry) => !renamed.has(entry))
    .map((entry) => ({ kind: 'deleted', entry }));
  return { moved, created, deleted };
}

/**
 * Puntúa todos los pares (mismo tamaño y hash) y asigna primero los de mismo
 * nombre en otra carpeta y luego el resto; en cada tramo, por ruta.
 */
function pairRenames(gone: IndexEntry[], news: Candidate[], newHashes: Map<string, string>): RenamePair[] {
  const scored: { entry: IndexEntry; candidate: Candidate; score: number }[] = [];
  for (const entry of gone) {
    for (const candidate of news) {
      if (candidate.stat.size !== entry.size) continue;
      if (newHashes.get(candidate.path) !== entry.hash) continue;
      scored.push({ entry, candidate, score: nameDistance(entry, candidate.path) });
    }
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      compareCodeUnits(a.entry.path, b.entry.path) ||
      compareCodeUnits(a.candidate.path, b.candidate.path),
  );

  const usedEntries = new Set<IndexEntry>();
  const usedPaths = new Set<string>();
  const pairs: RenamePair[] = [];
  for (const pair of scored) {
    if (usedEntries.has(pair.entry) || usedPaths.has(pair.candidate.path)) continue;
    usedEntries.add(pair.entry);
    usedPaths.add(pair.candidate.path);
    pairs.push({ entry: pair.entry, candidate: pair.candidate });
  }
  return pairs;
}

/** Ordena changes (moved, modified, created, deleted) y touched/invalid por ruta. */
function sortChanges(result: ScanResult): ScanResult {
  const rank: Record<LocalChange['kind'], number> = { moved: 0, modified: 1, created: 2, deleted: 3 };
  const changes = [...result.changes].sort(
    (a, b) => rank[a.kind] - rank[b.kind] || compareCodeUnits(changePath(a), changePath(b)),
  );
  const touched = [...result.touched].sort((a, b) => compareCodeUnits(a.path, b.path));
  const invalid = [...result.invalid].sort((a, b) => compareCodeUnits(a.path, b.path));
  return { changes, touched, invalid };
}

async function readHash(fs: VaultFs, hash: HashFn, path: string): Promise<string | null> {
  try {
    return await hash(await fs.read(path));
  } catch (error) {
    if (error instanceof FileNotFoundError) return null;
    throw error;
  }
}

function changePath(change: LocalChange): string {
  if (change.kind === 'created' || change.kind === 'moved') return change.path;
  return change.entry.path;
}

/** Compara cadenas por unidades de código (a < b ? -1 : a > b ? 1 : 0). */
function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 0 si el nombre (último segmento) coincide; 1 si no. */
function nameDistance(entry: IndexEntry, path: string): number {
  return splitPath(entry.path).name === splitPath(path).name ? 0 : 1;
}
