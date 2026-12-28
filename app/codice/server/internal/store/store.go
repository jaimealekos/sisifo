// Package store persiste vaults, blobs, versiones y estado de ficheros con
// las reglas de docs/protocolo.md, y mantiene la copia legible del vault.
package store

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

// Errores públicos del almacén.
var (
	ErrVaultNotFound    = errors.New("vault no encontrado")
	ErrVaultExists      = errors.New("ya existe un vault con ese nombre")
	ErrInvalidVaultName = errors.New("nombre de vault no válido: usa letras, números, espacio, '_' o '-', máximo 64, sin espacio final")
	ErrFileNotFound     = errors.New("fichero no encontrado")
	ErrBlobMissing      = errors.New("el blob no está en el servidor: súbelo antes")
	ErrBlobNotFound     = errors.New("blob no encontrado")
	ErrInvalidHash      = errors.New("hash no válido: se esperan 64 caracteres hexadecimales en minúsculas")
	ErrHashMismatch     = errors.New("el contenido no coincide con el hash indicado")
	ErrTooLarge         = errors.New("el blob supera el tamaño máximo permitido")
	ErrInvalidID        = errors.New("identificador no válido: se espera un UUID v4 en minúsculas")
	ErrInvalidRequest   = errors.New("petición no válida: base_version y size deben ser ≥ 0")
)

// ConflictKind distingue los dos conflictos de una escritura.
type ConflictKind string

const (
	VersionConflict ConflictKind = "version_conflict"
	PathConflict    ConflictKind = "path_conflict"
)

// ConflictError describe un rechazo por conflicto con el estado vigente.
type ConflictError struct {
	Kind    ConflictKind
	Current File
}

// Error implementa la interfaz error.
func (e *ConflictError) Error() string {
	switch e.Kind {
	case VersionConflict:
		return fmt.Sprintf("conflicto de versión: la versión actual es %d", e.Current.Version)
	case PathConflict:
		return fmt.Sprintf("conflicto de ruta: la ocupa el fichero %s", e.Current.ID)
	default:
		return fmt.Sprintf("conflicto: %s", e.Kind)
	}
}

// File es el estado actual de un fichero de un vault.
type File struct {
	ID      string `json:"id"`
	Path    string `json:"path"`
	Version int64  `json:"version"`
	Hash    string `json:"hash"`
	Size    int64  `json:"size"`
	Deleted bool   `json:"deleted"`
	Mtime   int64  `json:"mtime"`
	Device  string `json:"device"`
	Seq     int64  `json:"seq"`
}

// Version es una entrada del historial de un fichero.
type Version struct {
	Version   int64  `json:"version"`
	Path      string `json:"path"`
	Hash      string `json:"hash"`
	Size      int64  `json:"size"`
	Deleted   bool   `json:"deleted"`
	Mtime     int64  `json:"mtime"`
	Device    string `json:"device"`
	Seq       int64  `json:"seq"`
	CreatedAt int64  `json:"created_at"`
}

// VaultInfo resume un vault.
type VaultInfo struct {
	Name  string `json:"name"`
	Seq   int64  `json:"seq"`
	Files int64  `json:"files"`
}

// ChangesPage es una página del endpoint de cambios.
type ChangesPage struct {
	Changes []File `json:"changes"`
	Seq     int64  `json:"seq"`
	More    bool   `json:"more"`
	Head    int64  `json:"head"`
}

// PutRequest es el cuerpo de un PUT de fichero.
type PutRequest struct {
	OpID        string
	ID          string
	Path        string
	Hash        string
	Device      string
	BaseVersion int64
	Size        int64
	Mtime       int64
}

// DeleteRequest es el cuerpo de un DELETE de fichero.
type DeleteRequest struct {
	OpID        string
	ID          string
	Device      string
	BaseVersion int64
}

// Store es el almacén en disco de un servidor. Now es el reloj en
// milisegundos; Open lo deja apuntando a time.Now y las pruebas lo sustituyen.
type Store struct {
	db      *sql.DB
	dataDir string
	Now     func() int64

	mu   sync.Mutex // serializa a los escritores (Put, Delete, CreateVault)
	subs map[string]map[chan int64]struct{}
	// subsMu protege subs; se usa distinto de mu para no bloquear avisos.
	subsMu sync.Mutex
}

// Open prepara dataDir (codice.db, blobs/ y vaults/) y devuelve el almacén.
func Open(dataDir string) (*Store, error) {
	for _, dir := range []string{
		dataDir,
		filepath.Join(dataDir, "blobs"),
		filepath.Join(dataDir, "blobs", "tmp"),
		filepath.Join(dataDir, "vaults"),
	} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("crear %s: %w", dir, err)
		}
	}

	db, err := sql.Open("sqlite", filepath.Join(dataDir, "codice.db"))
	if err != nil {
		return nil, fmt.Errorf("abrir base de datos: %w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	for _, pragma := range []string{
		"PRAGMA journal_mode=WAL",
		"PRAGMA busy_timeout=5000",
		"PRAGMA foreign_keys=ON",
	} {
		if _, err := db.Exec(pragma); err != nil {
			db.Close()
			return nil, fmt.Errorf("configurar sqlite: %w", err)
		}
	}
	if _, err := db.Exec(schemaSQL); err != nil {
		db.Close()
		return nil, fmt.Errorf("crear esquema: %w", err)
	}

	return &Store{
		db:      db,
		dataDir: dataDir,
		Now:     func() int64 { return time.Now().UnixMilli() },
		subs:    map[string]map[chan int64]struct{}{},
	}, nil
}

// Close cierra la base de datos.
func (s *Store) Close() error {
	return s.db.Close()
}

// ListVaults devuelve los vaults ordenados por nombre.
func (s *Store) ListVaults() ([]VaultInfo, error) {
	rows, err := s.db.Query(`
		SELECT v.name, v.seq,
		       (SELECT COUNT(*) FROM files f WHERE f.vault = v.name AND f.deleted = 0)
		FROM vaults v ORDER BY v.name`)
	if err != nil {
		return nil, fmt.Errorf("listar vaults: %w", err)
	}
	defer rows.Close()

	out := []VaultInfo{}
	for rows.Next() {
		var v VaultInfo
		if err := rows.Scan(&v.Name, &v.Seq, &v.Files); err != nil {
			return nil, fmt.Errorf("leer vault: %w", err)
		}
		out = append(out, v)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("listar vaults: %w", err)
	}
	return out, nil
}

// CreateVault crea un vault vacío. Su nombre es único sin distinguir
// mayúsculas y cumple la regla de docs/protocolo.md.
func (s *Store) CreateVault(name string) (VaultInfo, error) {
	if !validVaultName(name) {
		return VaultInfo{}, ErrInvalidVaultName
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	var one int
	err := s.db.QueryRow(`SELECT 1 FROM vaults WHERE name_key = ?`, strings.ToLower(name)).Scan(&one)
	if err == nil {
		return VaultInfo{}, ErrVaultExists
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return VaultInfo{}, fmt.Errorf("buscar vault: %w", err)
	}
	if _, err := s.db.Exec(
		`INSERT INTO vaults (name, name_key, seq, created_at) VALUES (?, ?, 0, ?)`,
		name, strings.ToLower(name), s.Now(),
	); err != nil {
		return VaultInfo{}, fmt.Errorf("crear vault: %w", err)
	}
	return VaultInfo{Name: name, Seq: 0, Files: 0}, nil
}

// DeleteVault borra un vault y todo su estado en una transacción: sus
// ficheros, versiones y op_ids. Después quita su copia legible de
// vaults/<nombre>. Los blobs son globales y no se tocan.
func (s *Store) DeleteVault(name string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("iniciar transacción: %w", err)
	}
	defer tx.Rollback()

	if _, err := vaultSeq(tx, name); err != nil {
		return err
	}
	// Las tablas hijas primero, por claridad; no hay claves externas.
	for _, table := range []string{"ops", "versions", "files"} {
		if _, err := tx.Exec(`DELETE FROM `+table+` WHERE vault = ?`, name); err != nil {
			return fmt.Errorf("borrar %s de %s: %w", table, name, err)
		}
	}
	if _, err := tx.Exec(`DELETE FROM vaults WHERE name = ?`, name); err != nil {
		return fmt.Errorf("borrar vault %s: %w", name, err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("confirmar transacción: %w", err)
	}

	// La base de datos manda: un fallo de la copia legible se registra y no
	// impide el borrado.
	if err := s.removeVaultDir(name); err != nil {
		log.Printf("store: copia legible %s: %v", name, err)
	}
	return nil
}

var (
	vaultNameRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$`)
	hashRe      = regexp.MustCompile(`^[0-9a-f]{64}$`)
	idRe        = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
)

// validVaultName aplica la regla de nombre de vault, incluido el espacio final.
func validVaultName(name string) bool {
	return vaultNameRe.MatchString(name) && !strings.HasSuffix(name, " ")
}

// validHash indica si hash son 64 caracteres hexadecimales en minúsculas.
func validHash(hash string) bool {
	return hashRe.MatchString(hash)
}

// validID indica si id es un UUID v4 en minúsculas.
func validID(id string) bool {
	return idRe.MatchString(id)
}

// queryer es lo común entre *sql.DB y *sql.Tx para leer una fila.
type queryer interface {
	QueryRow(query string, args ...any) *sql.Row
}

// vaultSeq devuelve el seq actual de un vault o ErrVaultNotFound.
func vaultSeq(q queryer, vault string) (int64, error) {
	var seq int64
	err := q.QueryRow(`SELECT seq FROM vaults WHERE name = ?`, vault).Scan(&seq)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrVaultNotFound
	}
	if err != nil {
		return 0, fmt.Errorf("leer vault: %w", err)
	}
	return seq, nil
}
