package store

// schemaSQL crea las tablas e índices del almacén si aún no existen. Se
// ejecuta en cada Open y es idempotente.
const schemaSQL = `
CREATE TABLE IF NOT EXISTS vaults (
  name TEXT PRIMARY KEY,
  name_key TEXT NOT NULL UNIQUE,
  seq INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS files (
  vault TEXT NOT NULL, id TEXT NOT NULL, path TEXT NOT NULL, path_key TEXT NOT NULL,
  version INTEGER NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, deleted INTEGER NOT NULL,
  mtime INTEGER NOT NULL, device TEXT NOT NULL, seq INTEGER NOT NULL,
  PRIMARY KEY (vault, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS files_live_path ON files (vault, path_key) WHERE deleted = 0;
CREATE INDEX IF NOT EXISTS files_seq ON files (vault, seq);
CREATE TABLE IF NOT EXISTS versions (
  vault TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, path TEXT NOT NULL, hash TEXT NOT NULL,
  size INTEGER NOT NULL, deleted INTEGER NOT NULL, mtime INTEGER NOT NULL, device TEXT NOT NULL,
  seq INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (vault, id, version)
);
CREATE TABLE IF NOT EXISTS ops (vault TEXT NOT NULL, op_id TEXT NOT NULL, file_id TEXT NOT NULL, version INTEGER NOT NULL,
  created_at INTEGER NOT NULL, PRIMARY KEY (vault, op_id)
);
`
