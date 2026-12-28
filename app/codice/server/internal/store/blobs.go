package store

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
)

// blobPath es la ruta en disco de un blob ya validado.
func (s *Store) blobPath(hash string) string {
	return filepath.Join(s.dataDir, "blobs", hash[:2], hash)
}

// HasBlob indica si el blob existe y, si es así, su tamaño.
func (s *Store) HasBlob(hash string) (bool, int64, error) {
	if !validHash(hash) {
		return false, 0, ErrInvalidHash
	}
	info, err := os.Stat(s.blobPath(hash))
	if errors.Is(err, os.ErrNotExist) {
		return false, 0, nil
	}
	if err != nil {
		return false, 0, fmt.Errorf("consultar blob: %w", err)
	}
	return true, info.Size(), nil
}

// PutBlob guarda el contenido leído de r, verificando que su SHA-256 es hash.
// Si el blob ya existía consume r y devuelve created=false.
func (s *Store) PutBlob(hash string, r io.Reader, maxBytes int64) (bool, error) {
	if !validHash(hash) {
		return false, ErrInvalidHash
	}
	exists, _, err := s.HasBlob(hash)
	if err != nil {
		return false, err
	}
	if exists {
		if _, err := io.Copy(io.Discard, r); err != nil {
			return false, fmt.Errorf("descartar blob: %w", err)
		}
		return false, nil
	}

	tmp, err := os.CreateTemp(filepath.Join(s.dataDir, "blobs", "tmp"), "blob-*")
	if err != nil {
		return false, fmt.Errorf("crear temporal de blob: %w", err)
	}
	tmpName := tmp.Name()
	keep := false
	defer func() {
		tmp.Close()
		if !keep {
			os.Remove(tmpName)
		}
	}()

	hasher := sha256.New()
	// maxBytes+1 detecta el exceso, pero desbordaría con math.MaxInt64 y con
	// maxBytes <= 0 no cabe ningún byte: se acota antes de calcular el límite.
	if maxBytes < 0 {
		maxBytes = 0
	}
	readLimit := maxBytes + 1
	if maxBytes == math.MaxInt64 {
		readLimit = maxBytes
	}
	n, err := io.Copy(io.MultiWriter(tmp, hasher), io.LimitReader(r, readLimit))
	if err != nil {
		return false, fmt.Errorf("escribir blob: %w", err)
	}
	if n > maxBytes {
		return false, ErrTooLarge
	}
	if hex.EncodeToString(hasher.Sum(nil)) != hash {
		return false, ErrHashMismatch
	}
	if err := tmp.Close(); err != nil {
		return false, fmt.Errorf("cerrar blob: %w", err)
	}

	dest := s.blobPath(hash)
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return false, fmt.Errorf("crear carpeta de blob: %w", err)
	}
	if err := os.Rename(tmpName, dest); err != nil {
		return false, fmt.Errorf("guardar blob: %w", err)
	}
	keep = true
	return true, nil
}

// OpenBlob abre el blob y devuelve su tamaño.
func (s *Store) OpenBlob(hash string) (io.ReadCloser, int64, error) {
	if !validHash(hash) {
		return nil, 0, ErrInvalidHash
	}
	f, err := os.Open(s.blobPath(hash))
	if errors.Is(err, os.ErrNotExist) {
		return nil, 0, ErrBlobNotFound
	}
	if err != nil {
		return nil, 0, fmt.Errorf("abrir blob: %w", err)
	}
	info, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, 0, fmt.Errorf("medir blob: %w", err)
	}
	return f, info.Size(), nil
}
