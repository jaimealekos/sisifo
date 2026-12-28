package store

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

// mirrorFiles lee los ficheros regulares de la copia legible indexados por ruta
// relativa con barras normales.
func mirrorFiles(t *testing.T, root string) map[string]string {
	t.Helper()
	out := map[string]string{}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, p)
		if err != nil {
			return err
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		out[filepath.ToSlash(rel)] = string(data)
		return nil
	})
	if err != nil {
		t.Fatalf("leer copia legible: %v", err)
	}
	return out
}

// TestMirror comprueba la copia legible tras crear, mover y borrar.
func TestMirror(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "Notas")
	h1 := seedBlob(t, s, "contenido uno")
	h2 := seedBlob(t, s, "dos")
	root := filepath.Join(s.dataDir, "vaults", "Notas")

	mustPut(t, s, "Notas", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h1, Device: device, BaseVersion: 0, Size: 13})
	if got := mirrorFiles(t, root); len(got) != 1 || got["a.md"] != "contenido uno" {
		t.Fatalf("copia tras crear = %v", got)
	}

	mustPut(t, s, "Notas", PutRequest{OpID: op2, ID: id1, Path: "Carpeta/Nueva/b.md", Hash: h1, Device: device, BaseVersion: 1, Size: 13})
	got := mirrorFiles(t, root)
	if len(got) != 1 || got["Carpeta/Nueva/b.md"] != "contenido uno" {
		t.Fatalf("copia tras mover = %v", got)
	}
	if _, ok := got["a.md"]; ok {
		t.Errorf("la ruta antigua sigue en la copia: %v", got)
	}

	mustPut(t, s, "Notas", PutRequest{OpID: op3, ID: id2, Path: "c.md", Hash: h2, Device: device, BaseVersion: 0, Size: 3})
	if _, err := s.Delete("Notas", DeleteRequest{OpID: op4, ID: id1, Device: device, BaseVersion: 2}); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	got = mirrorFiles(t, root)
	if len(got) != 1 || got["c.md"] != "dos" {
		t.Fatalf("copia tras borrar = %v", got)
	}
	if _, err := os.Stat(filepath.Join(root, "Carpeta")); !os.IsNotExist(err) {
		t.Errorf("quedó la carpeta vacía Carpeta: %v", err)
	}
}

// TestMirrorResurrectionDifferentPath: resucitar una lápida en otra ruta no
// debe borrar la copia legible del fichero vivo que ocupa la ruta antigua.
func TestMirrorResurrectionDifferentPath(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h1 := seedBlob(t, s, "AA")
	h2 := seedBlob(t, s, "BB")
	root := filepath.Join(s.dataDir, "vaults", "v")

	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "p.md", Hash: h1, Device: device, BaseVersion: 0, Size: 2})
	if _, err := s.Delete("v", DeleteRequest{OpID: op2, ID: id1, Device: device, BaseVersion: 1}); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	mustPut(t, s, "v", PutRequest{OpID: op3, ID: id2, Path: "p.md", Hash: h2, Device: device, BaseVersion: 0, Size: 2})
	mustPut(t, s, "v", PutRequest{OpID: op4, ID: id1, Path: "q.md", Hash: h1, Device: device, BaseVersion: 2, Size: 2})

	got := mirrorFiles(t, root)
	if len(got) != 2 || got["p.md"] != "BB" || got["q.md"] != "AA" {
		t.Fatalf("copia tras resucitar en otra ruta = %v", got)
	}
}

// TestRebuildMirror repara ficheros borrados o modificados y quita los ajenos.
func TestRebuildMirror(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h1 := seedBlob(t, s, "AAA")
	h2 := seedBlob(t, s, "BBB")
	h3 := seedBlob(t, s, "CCC")
	root := filepath.Join(s.dataDir, "vaults", "v")

	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h1, Device: device, BaseVersion: 0, Size: 3})
	mustPut(t, s, "v", PutRequest{OpID: op2, ID: id2, Path: "b.md", Hash: h2, Device: device, BaseVersion: 0, Size: 3})
	mustPut(t, s, "v", PutRequest{OpID: op3, ID: id3, Path: "c.md", Hash: h3, Device: device, BaseVersion: 0, Size: 3})

	if err := os.Remove(filepath.Join(root, "a.md")); err != nil {
		t.Fatalf("borrar a mano: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "b.md"), []byte("BBBBBBBBBB"), 0o644); err != nil {
		t.Fatalf("modificar a mano: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "ajeno.md"), []byte("x"), 0o644); err != nil {
		t.Fatalf("crear ajeno: %v", err)
	}

	if err := s.RebuildMirror("v"); err != nil {
		t.Fatalf("RebuildMirror: %v", err)
	}
	got := mirrorFiles(t, root)
	if len(got) != 3 || got["a.md"] != "AAA" || got["b.md"] != "BBB" || got["c.md"] != "CCC" {
		t.Fatalf("copia tras RebuildMirror = %v", got)
	}
}
