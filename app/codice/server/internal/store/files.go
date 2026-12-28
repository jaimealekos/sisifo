package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/jaimealekos/codice/server/internal/paths"
)

// Límites de la paginación de Changes.
const (
	defaultChangesLimit = 500
	maxChangesLimit     = 1000
)

// fileCols es la lista de columnas que llena un File, en el orden de File.
const fileCols = `id, path, version, hash, size, deleted, mtime, device, seq`

// rowScanner es lo común entre *sql.Row y *sql.Rows.
type rowScanner interface {
	Scan(dest ...any) error
}

// scanFile lee un File de una fila con las columnas de fileCols.
func scanFile(row rowScanner) (File, error) {
	var f File
	err := row.Scan(&f.ID, &f.Path, &f.Version, &f.Hash, &f.Size, &f.Deleted, &f.Mtime, &f.Device, &f.Seq)
	return f, err
}

// getFile busca el estado actual de un fichero; ok es false si no existe.
func getFile(q queryer, vault, id string) (File, bool, error) {
	f, err := scanFile(q.QueryRow(`SELECT `+fileCols+` FROM files WHERE vault = ? AND id = ?`, vault, id))
	if errors.Is(err, sql.ErrNoRows) {
		return File{}, false, nil
	}
	if err != nil {
		return File{}, false, fmt.Errorf("leer fichero: %w", err)
	}
	return f, true, nil
}

// versionToFile reconstruye el File de una versión concreta del historial.
func versionToFile(q queryer, vault, id string, version int64) (File, error) {
	f, err := scanFile(q.QueryRow(
		`SELECT `+fileCols+` FROM versions WHERE vault = ? AND id = ? AND version = ?`,
		vault, id, version,
	))
	if err != nil {
		return File{}, fmt.Errorf("leer versión: %w", err)
	}
	return f, nil
}

// lookupOp devuelve la respuesta guardada de un op_id ya aplicado.
func lookupOp(q queryer, vault, opID string) (File, bool, error) {
	var id string
	var version int64
	err := q.QueryRow(`SELECT file_id, version FROM ops WHERE vault = ? AND op_id = ?`, vault, opID).Scan(&id, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return File{}, false, nil
	}
	if err != nil {
		return File{}, false, fmt.Errorf("leer op: %w", err)
	}
	f, err := versionToFile(q, vault, id, version)
	if err != nil {
		return File{}, false, err
	}
	return f, true, nil
}

// liveFileAt busca el fichero vivo que ocupa la clave de ruta, excluyendo id.
func liveFileAt(q queryer, vault, pathKey, id string) (File, bool, error) {
	f, err := scanFile(q.QueryRow(
		`SELECT `+fileCols+` FROM files WHERE vault = ? AND path_key = ? AND deleted = 0 AND id <> ?`,
		vault, pathKey, id,
	))
	if errors.Is(err, sql.ErrNoRows) {
		return File{}, false, nil
	}
	if err != nil {
		return File{}, false, fmt.Errorf("leer fichero por ruta: %w", err)
	}
	return f, true, nil
}

// bumpSeq avanza el seq del vault en 1 y lo devuelve.
func bumpSeq(tx *sql.Tx, vault string) (int64, error) {
	if _, err := tx.Exec(`UPDATE vaults SET seq = seq + 1 WHERE name = ?`, vault); err != nil {
		return 0, fmt.Errorf("avanzar seq: %w", err)
	}
	var seq int64
	if err := tx.QueryRow(`SELECT seq FROM vaults WHERE name = ?`, vault).Scan(&seq); err != nil {
		return 0, fmt.Errorf("leer seq: %w", err)
	}
	return seq, nil
}

// Changes devuelve el estado actual de los ficheros con seq > since. Lee la
// cabecera y las filas en una misma transacción de lectura para que Seq nunca
// supere a Head.
func (s *Store) Changes(vault string, since int64, limit int) (ChangesPage, error) {
	if limit <= 0 {
		limit = defaultChangesLimit
	}
	if limit > maxChangesLimit {
		limit = maxChangesLimit
	}

	tx, err := s.db.BeginTx(context.Background(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return ChangesPage{}, fmt.Errorf("iniciar transacción: %w", err)
	}
	defer tx.Rollback()

	head, err := vaultSeq(tx, vault)
	if err != nil {
		return ChangesPage{}, err
	}

	rows, err := tx.Query(
		`SELECT `+fileCols+` FROM files WHERE vault = ? AND seq > ? ORDER BY seq LIMIT ?`,
		vault, since, limit+1,
	)
	if err != nil {
		return ChangesPage{}, fmt.Errorf("leer cambios: %w", err)
	}

	changes := []File{}
	for rows.Next() {
		f, err := scanFile(rows)
		if err != nil {
			rows.Close()
			return ChangesPage{}, fmt.Errorf("leer cambio: %w", err)
		}
		changes = append(changes, f)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return ChangesPage{}, fmt.Errorf("leer cambios: %w", err)
	}
	rows.Close()

	if err := tx.Commit(); err != nil {
		return ChangesPage{}, fmt.Errorf("confirmar transacción: %w", err)
	}

	more := false
	if len(changes) > limit {
		changes = changes[:limit]
		more = true
	}
	seq := since
	if len(changes) > 0 {
		seq = changes[len(changes)-1].Seq
	}
	return ChangesPage{Changes: changes, Seq: seq, More: more, Head: head}, nil
}

// GetFile devuelve el estado actual de un fichero.
func (s *Store) GetFile(vault, id string) (File, error) {
	if !validID(id) {
		return File{}, ErrInvalidID
	}
	if _, err := vaultSeq(s.db, vault); err != nil {
		return File{}, err
	}
	f, ok, err := getFile(s.db, vault, id)
	if err != nil {
		return File{}, err
	}
	if !ok {
		return File{}, ErrFileNotFound
	}
	return f, nil
}

// Put crea, modifica, mueve o resucita un fichero siguiendo docs/protocolo.md.
func (s *Store) Put(vault string, req PutRequest) (File, error) {
	if !validID(req.ID) || !validID(req.OpID) {
		return File{}, ErrInvalidID
	}
	if !validHash(req.Hash) {
		return File{}, ErrInvalidHash
	}
	path, err := paths.Validate(req.Path)
	if err != nil {
		return File{}, err
	}
	if req.BaseVersion < 0 || req.Size < 0 {
		return File{}, ErrInvalidRequest
	}

	f, old, accepted, err := s.putTx(vault, req, path)
	if err != nil {
		return File{}, err
	}
	if accepted {
		s.mirrorPut(vault, f, old)
		s.notify(vault, f.Seq)
	}
	return f, nil
}

// putTx aplica un Put dentro de una transacción y devuelve si hubo cambio.
func (s *Store) putTx(vault string, req PutRequest, path string) (File, *File, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return File{}, nil, false, fmt.Errorf("iniciar transacción: %w", err)
	}
	defer tx.Rollback()

	if _, err := vaultSeq(tx, vault); err != nil {
		return File{}, nil, false, err
	}

	// Idempotencia: un op_id ya aplicado devuelve la respuesta guardada.
	if f, ok, err := lookupOp(tx, vault, req.OpID); err != nil {
		return File{}, nil, false, err
	} else if ok {
		if err := tx.Commit(); err != nil {
			return File{}, nil, false, fmt.Errorf("confirmar transacción: %w", err)
		}
		return f, nil, false, nil
	}

	// El blob debe existir antes de tocar el fichero.
	ok, _, err := s.HasBlob(req.Hash)
	if err != nil {
		return File{}, nil, false, err
	}
	if !ok {
		return File{}, nil, false, ErrBlobMissing
	}

	// Versión.
	current, exists, err := getFile(tx, vault, req.ID)
	if err != nil {
		return File{}, nil, false, err
	}
	var version int64
	if !exists {
		if req.BaseVersion != 0 {
			return File{}, nil, false, ErrFileNotFound
		}
		version = 1
	} else {
		if req.BaseVersion != current.Version {
			return File{}, nil, false, &ConflictError{Kind: VersionConflict, Current: current}
		}
		version = current.Version + 1
	}

	// Ruta: otro fichero vivo no puede ocupar la misma clave.
	if other, taken, err := liveFileAt(tx, vault, paths.Key(path), req.ID); err != nil {
		return File{}, nil, false, err
	} else if taken {
		return File{}, nil, false, &ConflictError{Kind: PathConflict, Current: other}
	}

	// Sin cambios: mismo estado vivo, sin versión ni seq nuevos.
	if exists && !current.Deleted && current.Path == path && current.Hash == req.Hash {
		if err := tx.Commit(); err != nil {
			return File{}, nil, false, fmt.Errorf("confirmar transacción: %w", err)
		}
		return current, nil, false, nil
	}

	seq, err := bumpSeq(tx, vault)
	if err != nil {
		return File{}, nil, false, err
	}
	createdAt := s.Now()
	if _, err := tx.Exec(
		`INSERT INTO versions (vault, id, version, path, hash, size, deleted, mtime, device, seq, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
		vault, req.ID, version, path, req.Hash, req.Size, req.Mtime, req.Device, seq, createdAt,
	); err != nil {
		return File{}, nil, false, fmt.Errorf("guardar versión: %w", err)
	}
	if _, err := tx.Exec(
		`INSERT INTO files (vault, id, path, path_key, version, hash, size, deleted, mtime, device, seq)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
		 ON CONFLICT (vault, id) DO UPDATE SET
		   path = excluded.path, path_key = excluded.path_key, version = excluded.version,
		   hash = excluded.hash, size = excluded.size, deleted = excluded.deleted,
		   mtime = excluded.mtime, device = excluded.device, seq = excluded.seq`,
		vault, req.ID, path, paths.Key(path), version, req.Hash, req.Size, req.Mtime, req.Device, seq,
	); err != nil {
		return File{}, nil, false, fmt.Errorf("actualizar fichero: %w", err)
	}
	if _, err := tx.Exec(
		`INSERT INTO ops (vault, op_id, file_id, version, created_at) VALUES (?, ?, ?, ?, ?)`,
		vault, req.OpID, req.ID, version, createdAt,
	); err != nil {
		return File{}, nil, false, fmt.Errorf("guardar op: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return File{}, nil, false, fmt.Errorf("confirmar transacción: %w", err)
	}

	f := File{
		ID: req.ID, Path: path, Version: version, Hash: req.Hash, Size: req.Size,
		Deleted: false, Mtime: req.Mtime, Device: req.Device, Seq: seq,
	}
	var old *File
	if exists && !current.Deleted {
		prev := current
		old = &prev
	}
	return f, old, true, nil
}

// Delete marca un fichero como borrado (lápida) siguiendo docs/protocolo.md.
func (s *Store) Delete(vault string, req DeleteRequest) (File, error) {
	if !validID(req.ID) || !validID(req.OpID) {
		return File{}, ErrInvalidID
	}
	if req.BaseVersion < 0 {
		return File{}, ErrInvalidRequest
	}

	f, accepted, err := s.deleteTx(vault, req)
	if err != nil {
		return File{}, err
	}
	if accepted {
		s.mirrorDelete(vault, f)
		s.notify(vault, f.Seq)
	}
	return f, nil
}

// deleteTx aplica un Delete dentro de una transacción y devuelve si hubo cambio.
func (s *Store) deleteTx(vault string, req DeleteRequest) (File, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return File{}, false, fmt.Errorf("iniciar transacción: %w", err)
	}
	defer tx.Rollback()

	if _, err := vaultSeq(tx, vault); err != nil {
		return File{}, false, err
	}

	if f, ok, err := lookupOp(tx, vault, req.OpID); err != nil {
		return File{}, false, err
	} else if ok {
		if err := tx.Commit(); err != nil {
			return File{}, false, fmt.Errorf("confirmar transacción: %w", err)
		}
		return f, false, nil
	}

	current, exists, err := getFile(tx, vault, req.ID)
	if err != nil {
		return File{}, false, err
	}
	if !exists {
		return File{}, false, ErrFileNotFound
	}
	if req.BaseVersion != current.Version {
		return File{}, false, &ConflictError{Kind: VersionConflict, Current: current}
	}
	// Ya borrado y con la versión correcta: estado actual sin cambio.
	if current.Deleted {
		if err := tx.Commit(); err != nil {
			return File{}, false, fmt.Errorf("confirmar transacción: %w", err)
		}
		return current, false, nil
	}

	seq, err := bumpSeq(tx, vault)
	if err != nil {
		return File{}, false, err
	}
	version := current.Version + 1
	createdAt := s.Now()
	if _, err := tx.Exec(
		`INSERT INTO versions (vault, id, version, path, hash, size, deleted, mtime, device, seq, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
		vault, current.ID, version, current.Path, current.Hash, current.Size,
		current.Mtime, req.Device, seq, createdAt,
	); err != nil {
		return File{}, false, fmt.Errorf("guardar versión: %w", err)
	}
	if _, err := tx.Exec(
		`INSERT INTO files (vault, id, path, path_key, version, hash, size, deleted, mtime, device, seq)
		 VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
		 ON CONFLICT (vault, id) DO UPDATE SET
		   path = excluded.path, path_key = excluded.path_key, version = excluded.version,
		   hash = excluded.hash, size = excluded.size, deleted = excluded.deleted,
		   mtime = excluded.mtime, device = excluded.device, seq = excluded.seq`,
		vault, current.ID, current.Path, paths.Key(current.Path), version,
		current.Hash, current.Size, current.Mtime, req.Device, seq,
	); err != nil {
		return File{}, false, fmt.Errorf("actualizar fichero: %w", err)
	}
	if _, err := tx.Exec(
		`INSERT INTO ops (vault, op_id, file_id, version, created_at) VALUES (?, ?, ?, ?, ?)`,
		vault, req.OpID, current.ID, version, createdAt,
	); err != nil {
		return File{}, false, fmt.Errorf("guardar op: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return File{}, false, fmt.Errorf("confirmar transacción: %w", err)
	}

	f := File{
		ID: current.ID, Path: current.Path, Version: version, Hash: current.Hash,
		Size: current.Size, Deleted: true, Mtime: current.Mtime, Device: req.Device, Seq: seq,
	}
	return f, true, nil
}

// Versions devuelve el historial de un fichero, de la versión más reciente
// a la más antigua.
func (s *Store) Versions(vault, id string) ([]Version, error) {
	if !validID(id) {
		return nil, ErrInvalidID
	}
	if _, err := vaultSeq(s.db, vault); err != nil {
		return nil, err
	}

	rows, err := s.db.Query(`
		SELECT version, path, hash, size, deleted, mtime, device, seq, created_at
		FROM versions WHERE vault = ? AND id = ? ORDER BY version DESC`, vault, id)
	if err != nil {
		return nil, fmt.Errorf("listar versiones: %w", err)
	}
	defer rows.Close()

	out := []Version{}
	for rows.Next() {
		var v Version
		if err := rows.Scan(&v.Version, &v.Path, &v.Hash, &v.Size, &v.Deleted,
			&v.Mtime, &v.Device, &v.Seq, &v.CreatedAt); err != nil {
			return nil, fmt.Errorf("leer versión: %w", err)
		}
		out = append(out, v)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("listar versiones: %w", err)
	}
	if len(out) == 0 {
		return nil, ErrFileNotFound
	}
	return out, nil
}
