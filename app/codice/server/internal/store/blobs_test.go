package store

import (
	"bytes"
	"errors"
	"io"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// assertTmpEmpty comprueba que blobs/tmp no dejó temporales.
func assertTmpEmpty(t *testing.T, s *Store) {
	t.Helper()
	entries, err := os.ReadDir(filepath.Join(s.dataDir, "blobs", "tmp"))
	if err != nil {
		t.Fatalf("leer blobs/tmp: %v", err)
	}
	if len(entries) != 0 {
		t.Errorf("blobs/tmp no quedó vacío: %v", entries)
	}
}

// TestPutBlob cubre creación, repetición, verificación y límites.
func TestPutBlob(t *testing.T) {
	s := newStore(t)
	content := []byte("contenido")
	h := hashBytes(content)

	created, err := s.PutBlob(h, bytes.NewReader(content), 1<<20)
	if err != nil || !created {
		t.Fatalf("PutBlob = %v, %v; se esperaba created=true", created, err)
	}
	ok, size, err := s.HasBlob(h)
	if err != nil || !ok || size != int64(len(content)) {
		t.Errorf("HasBlob = %v, %d, %v", ok, size, err)
	}

	created, err = s.PutBlob(h, bytes.NewReader(content), 1<<20)
	if err != nil || created {
		t.Errorf("PutBlob repetido = %v, %v; se esperaba created=false", created, err)
	}

	// Contenido que no coincide con el hash.
	hBad := hashBytes([]byte("esperado"))
	if _, err := s.PutBlob(hBad, bytes.NewReader([]byte("otro")), 1<<20); !errors.Is(err, ErrHashMismatch) {
		t.Errorf("PutBlob discordante = %v, se esperaba ErrHashMismatch", err)
	}
	if ok, _, _ := s.HasBlob(hBad); ok {
		t.Errorf("el blob discordante se guardó")
	}
	assertTmpEmpty(t, s)

	// Supera maxBytes.
	hBig := hashBytes([]byte("12345"))
	if _, err := s.PutBlob(hBig, bytes.NewReader([]byte("12345")), 3); !errors.Is(err, ErrTooLarge) {
		t.Errorf("PutBlob grande = %v, se esperaba ErrTooLarge", err)
	}
	if ok, _, _ := s.HasBlob(hBig); ok {
		t.Errorf("el blob grande se guardó")
	}
	assertTmpEmpty(t, s)

	// maxBytes = MaxInt64 no debe desbordar al calcular maxBytes+1.
	hMax := hashBytes([]byte("corto"))
	if created, err := s.PutBlob(hMax, bytes.NewReader([]byte("corto")), math.MaxInt64); err != nil || !created {
		t.Errorf("PutBlob con maxBytes MaxInt64 = %v, %v", created, err)
	}

	// Hash con mayúsculas.
	if _, err := s.PutBlob(strings.ToUpper(h), bytes.NewReader(content), 1<<20); !errors.Is(err, ErrInvalidHash) {
		t.Errorf("PutBlob hash mayúsculas = %v, se esperaba ErrInvalidHash", err)
	}

	// OpenBlob inexistente y correcto.
	if _, _, err := s.OpenBlob(hashBytes([]byte("no existe"))); !errors.Is(err, ErrBlobNotFound) {
		t.Errorf("OpenBlob inexistente = %v, se esperaba ErrBlobNotFound", err)
	}
	rc, n, err := s.OpenBlob(h)
	if err != nil {
		t.Fatalf("OpenBlob: %v", err)
	}
	defer rc.Close()
	got, err := io.ReadAll(rc)
	if err != nil || !bytes.Equal(got, content) || n != int64(len(content)) {
		t.Errorf("OpenBlob = %q, %d, %v", got, n, err)
	}
}
