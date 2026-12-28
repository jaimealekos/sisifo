package store

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// vaultDir es la carpeta de la copia legible de un vault.
func (s *Store) vaultDir(vault string) string {
	return filepath.Join(s.dataDir, "vaults", vault)
}

// removeVaultDir borra la copia legible de un vault sin salir del directorio
// de vaults.
func (s *Store) removeVaultDir(vault string) error {
	root := filepath.Clean(filepath.Join(s.dataDir, "vaults"))
	dir := filepath.Clean(s.vaultDir(vault))
	if dir == root || !strings.HasPrefix(dir, root+string(filepath.Separator)) {
		return fmt.Errorf("copia legible fuera de %s: %q", root, vault)
	}
	if err := os.RemoveAll(dir); err != nil {
		return fmt.Errorf("borrar copia legible de %s: %w", vault, err)
	}
	return nil
}

// writeMirrorFile copia el blob a su ruta legible con escritura atómica.
func (s *Store) writeMirrorFile(vault, relPath, hash string) error {
	dest := filepath.Join(s.vaultDir(vault), filepath.FromSlash(relPath))
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return fmt.Errorf("crear carpetas de %s: %w", relPath, err)
	}
	src, _, err := s.OpenBlob(hash)
	if err != nil {
		return err
	}
	defer src.Close()

	tmp, err := os.CreateTemp(filepath.Dir(dest), "."+filepath.Base(dest)+".codice-tmp*")
	if err != nil {
		return fmt.Errorf("crear temporal de %s: %w", relPath, err)
	}
	tmpName := tmp.Name()
	keep := false
	defer func() {
		tmp.Close()
		if !keep {
			os.Remove(tmpName)
		}
	}()

	if _, err := io.Copy(tmp, src); err != nil {
		return fmt.Errorf("copiar %s: %w", relPath, err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("cerrar temporal de %s: %w", relPath, err)
	}
	if err := os.Rename(tmpName, dest); err != nil {
		return fmt.Errorf("colocar %s: %w", relPath, err)
	}
	keep = true
	return nil
}

// removeMirrorPath quita un fichero legible y las carpetas que queden vacías
// hasta la raíz del vault.
func (s *Store) removeMirrorPath(vault, relPath string) error {
	root := filepath.Clean(s.vaultDir(vault))
	dest := filepath.Join(root, filepath.FromSlash(relPath))
	if err := os.Remove(dest); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("quitar %s: %w", relPath, err)
	}
	dir := filepath.Dir(dest)
	for dir != root && strings.HasPrefix(dir, root+string(filepath.Separator)) {
		if err := os.Remove(dir); err != nil {
			break // la carpeta no está vacía o no se puede quitar
		}
		dir = filepath.Dir(dir)
	}
	return nil
}

// mirrorPut refleja un Put aceptado: quita la ruta antigua si cambió y escribe
// la nueva. Los fallos se registran y no hacen fallar la operación.
func (s *Store) mirrorPut(vault string, f File, old *File) {
	if old != nil && old.Path != f.Path {
		if err := s.removeMirrorPath(vault, old.Path); err != nil {
			log.Printf("store: copia legible %s/%s: %v", vault, old.Path, err)
		}
	}
	if err := s.writeMirrorFile(vault, f.Path, f.Hash); err != nil {
		log.Printf("store: copia legible %s/%s: %v", vault, f.Path, err)
	}
}

// mirrorDelete refleja un Delete aceptado.
func (s *Store) mirrorDelete(vault string, f File) {
	if err := s.removeMirrorPath(vault, f.Path); err != nil {
		log.Printf("store: copia legible %s/%s: %v", vault, f.Path, err)
	}
}

// RebuildMirror deja la copia legible igual a los ficheros vivos del vault.
func (s *Store) RebuildMirror(vault string) error {
	if _, err := vaultSeq(s.db, vault); err != nil {
		return err
	}

	rows, err := s.db.Query(`SELECT `+fileCols+` FROM files WHERE vault = ? AND deleted = 0`, vault)
	if err != nil {
		return fmt.Errorf("listar ficheros vivos: %w", err)
	}
	defer rows.Close()

	desired := map[string]File{}
	for rows.Next() {
		f, err := scanFile(rows)
		if err != nil {
			return fmt.Errorf("leer fichero vivo: %w", err)
		}
		desired[f.Path] = f
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("listar ficheros vivos: %w", err)
	}

	root := s.vaultDir(vault)
	var dirs []string
	err = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			dirs = append(dirs, p)
			return nil
		}
		rel, err := filepath.Rel(root, p)
		if err != nil {
			return err
		}
		if _, ok := desired[filepath.ToSlash(rel)]; !ok {
			if err := os.Remove(p); err != nil {
				return fmt.Errorf("quitar %s: %w", rel, err)
			}
		}
		return nil
	})
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("revisar copia legible: %w", err)
	}

	// Las carpetas más profundas primero.
	sort.Slice(dirs, func(i, j int) bool { return len(dirs[i]) > len(dirs[j]) })
	for _, dir := range dirs {
		if dir == root {
			continue
		}
		os.Remove(dir) // solo si quedó vacía
	}

	paths := make([]string, 0, len(desired))
	for p := range desired {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	for _, rel := range paths {
		f := desired[rel]
		dest := filepath.Join(root, filepath.FromSlash(rel))
		info, err := os.Stat(dest)
		if err == nil && info.Size() == f.Size {
			continue
		}
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("medir %s: %w", rel, err)
		}
		if err := s.writeMirrorFile(vault, rel, f.Hash); err != nil {
			return err
		}
	}
	return nil
}
