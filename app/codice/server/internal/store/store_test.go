package store

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// Identificadores v4 válidos para las pruebas.
const (
	id1 = "11111111-1111-4111-8111-111111111111"
	id2 = "22222222-2222-4222-8222-222222222222"
	id3 = "33333333-3333-4333-8333-333333333333"
	id4 = "44444444-4444-4444-8444-444444444444"

	op1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	op2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
	op3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
	op4 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

	device = "test-device"
)

// newStore abre un almacén sobre un directorio temporal propio de la prueba.
func newStore(t *testing.T) *Store {
	t.Helper()
	s, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

// hashBytes devuelve el SHA-256 hexadecimal de b.
func hashBytes(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// seedBlob guarda un blob y devuelve su hash.
func seedBlob(t *testing.T, s *Store, content string) string {
	t.Helper()
	h := hashBytes([]byte(content))
	created, err := s.PutBlob(h, bytes.NewReader([]byte(content)), 1<<20)
	if err != nil {
		t.Fatalf("PutBlob(%q): %v", content, err)
	}
	if !created {
		t.Fatalf("PutBlob(%q) no creó el blob", content)
	}
	return h
}

// mustCreate crea un vault y aborta si falla.
func mustCreate(t *testing.T, s *Store, name string) {
	t.Helper()
	if _, err := s.CreateVault(name); err != nil {
		t.Fatalf("CreateVault(%q): %v", name, err)
	}
}

// mustPut aplica un Put y aborta si falla.
func mustPut(t *testing.T, s *Store, vault string, req PutRequest) File {
	t.Helper()
	f, err := s.Put(vault, req)
	if err != nil {
		t.Fatalf("Put(%s): %v", req.Path, err)
	}
	return f
}

// TestCreateVault cubre nombres, unicidad sin mayúsculas y orden de ListVaults.
func TestCreateVault(t *testing.T) {
	s := newStore(t)

	info, err := s.CreateVault("Notas")
	if err != nil {
		t.Fatalf("CreateVault(Notas): %v", err)
	}
	if want := (VaultInfo{Name: "Notas", Seq: 0, Files: 0}); info != want {
		t.Errorf("CreateVault(Notas) = %+v, se esperaba %+v", info, want)
	}
	if _, err := s.CreateVault("notas"); !errors.Is(err, ErrVaultExists) {
		t.Errorf("CreateVault(notas) = %v, se esperaba ErrVaultExists", err)
	}
	for _, name := range []string{"../x", "a ", "", " con espacio", "-guion"} {
		if _, err := s.CreateVault(name); !errors.Is(err, ErrInvalidVaultName) {
			t.Errorf("CreateVault(%q) = %v, se esperaba ErrInvalidVaultName", name, err)
		}
	}

	mustCreate(t, s, "Zeta")
	mustCreate(t, s, "alfa")
	mustCreate(t, s, "Beta")
	list, err := s.ListVaults()
	if err != nil {
		t.Fatalf("ListVaults: %v", err)
	}
	names := make([]string, len(list))
	for i, v := range list {
		names[i] = v.Name
	}
	want := []string{"Beta", "Notas", "Zeta", "alfa"}
	if len(names) != len(want) {
		t.Fatalf("ListVaults = %v, se esperaba %v", names, want)
	}
	for i := range want {
		if names[i] != want[i] {
			t.Fatalf("ListVaults = %v, se esperaba %v", names, want)
		}
	}
}

// TestVaultNotFound: operar sobre un vault inexistente da ErrVaultNotFound.
func TestVaultNotFound(t *testing.T) {
	s := newStore(t)
	h := seedBlob(t, s, "hola")

	if _, err := s.Put("noexiste", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device}); !errors.Is(err, ErrVaultNotFound) {
		t.Errorf("Put = %v, se esperaba ErrVaultNotFound", err)
	}
	if _, err := s.Delete("noexiste", DeleteRequest{OpID: op1, ID: id1, Device: device}); !errors.Is(err, ErrVaultNotFound) {
		t.Errorf("Delete = %v, se esperaba ErrVaultNotFound", err)
	}
	if _, err := s.Changes("noexiste", 0, 10); !errors.Is(err, ErrVaultNotFound) {
		t.Errorf("Changes = %v, se esperaba ErrVaultNotFound", err)
	}
	if _, err := s.GetFile("noexiste", id1); !errors.Is(err, ErrVaultNotFound) {
		t.Errorf("GetFile = %v, se esperaba ErrVaultNotFound", err)
	}
	if _, err := s.Versions("noexiste", id1); !errors.Is(err, ErrVaultNotFound) {
		t.Errorf("Versions = %v, se esperaba ErrVaultNotFound", err)
	}
	if err := s.RebuildMirror("noexiste"); !errors.Is(err, ErrVaultNotFound) {
		t.Errorf("RebuildMirror = %v, se esperaba ErrVaultNotFound", err)
	}
}

// TestReopen conserva vaults, blobs y ficheros al reabrir el mismo directorio.
func TestReopen(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	mustCreate(t, s, "Notas")
	h := seedBlob(t, s, "contenido")
	mustPut(t, s, "Notas", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: 0, Size: 9})
	if err := s.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}

	s2, err := Open(dir)
	if err != nil {
		t.Fatalf("Open de nuevo: %v", err)
	}
	defer s2.Close()

	list, err := s2.ListVaults()
	if err != nil || len(list) != 1 || list[0].Name != "Notas" {
		t.Fatalf("ListVaults tras reabrir = %+v, %v", list, err)
	}
	f, err := s2.GetFile("Notas", id1)
	if err != nil {
		t.Fatalf("GetFile tras reabrir: %v", err)
	}
	if f.Version != 1 || f.Seq != 1 || f.Hash != h {
		t.Errorf("GetFile tras reabrir = %+v", f)
	}
	ok, size, err := s2.HasBlob(h)
	if !ok || size != 9 || err != nil {
		t.Errorf("HasBlob tras reabrir = %v, %d, %v", ok, size, err)
	}
}

// TestDeleteVault borra el vault y su estado, y recrearlo empieza de cero.
func TestDeleteVault(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "Borrar")
	mustCreate(t, s, "Otro")
	h := seedBlob(t, s, "contenido")
	mustPut(t, s, "Borrar", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: 0, Size: 9})

	root := filepath.Join(s.dataDir, "vaults", "Borrar")
	if got := mirrorFiles(t, root); len(got) != 1 || got["a.md"] != "contenido" {
		t.Fatalf("copia antes de borrar = %v", got)
	}

	if err := s.DeleteVault("noexiste"); !errors.Is(err, ErrVaultNotFound) {
		t.Errorf("DeleteVault(noexiste) = %v, se esperaba ErrVaultNotFound", err)
	}

	if err := s.DeleteVault("Borrar"); err != nil {
		t.Fatalf("DeleteVault: %v", err)
	}

	list, err := s.ListVaults()
	if err != nil {
		t.Fatalf("ListVaults: %v", err)
	}
	if len(list) != 1 || list[0].Name != "Otro" {
		t.Fatalf("ListVaults tras borrar = %+v", list)
	}
	if _, err := s.Changes("Borrar", 0, 10); !errors.Is(err, ErrVaultNotFound) {
		t.Errorf("Changes tras borrar = %v, se esperaba ErrVaultNotFound", err)
	}
	if _, err := os.Stat(root); !os.IsNotExist(err) {
		t.Errorf("la copia legible sigue en disco: %v", err)
	}

	// El otro vault sigue vivo y se puede seguir escribiendo.
	h2 := seedBlob(t, s, "otro")
	mustPut(t, s, "Otro", PutRequest{OpID: op2, ID: id2, Path: "b.md", Hash: h2, Device: device, BaseVersion: 0, Size: 4})

	// Recrear con el mismo nombre empieza en seq 0 y no hereda ops ni ficheros.
	info, err := s.CreateVault("Borrar")
	if err != nil {
		t.Fatalf("recrear: %v", err)
	}
	if info.Seq != 0 || info.Files != 0 {
		t.Fatalf("vault recreado = %+v, se esperaba seq 0 y files 0", info)
	}
	f := mustPut(t, s, "Borrar", PutRequest{OpID: op1, ID: id1, Path: "c.md", Hash: h, Device: device, BaseVersion: 0, Size: 9})
	if f.Seq != 1 || f.Version != 1 || f.Path != "c.md" {
		t.Fatalf("primer Put tras recrear = %+v, se esperaba seq 1 sobre c.md", f)
	}
}
