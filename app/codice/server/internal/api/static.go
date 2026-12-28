package api

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// staticTypes fija el tipo de las extensiones que la tabla MIME del sistema no
// trae en contenedores mínimos (Alpine no tiene /etc/mime.types).
var staticTypes = map[string]string{
	".webmanifest": "application/manifest+json",
}

// newStaticHandler sirve la PWA. Las rutas inexistentes sin extensión
// devuelven index.html (aplicación de una sola página).
func newStaticHandler(dir string) http.Handler {
	files := http.FileServer(http.Dir(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			writeError(w, http.StatusNotFound, "not_found", "recurso no encontrado")
			return
		}

		rel := path.Clean(r.URL.Path)
		full := filepath.Join(dir, filepath.FromSlash(strings.TrimPrefix(rel, "/")))
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			if ct, ok := staticTypes[filepath.Ext(full)]; ok {
				w.Header().Set("Content-Type", ct)
			}
			files.ServeHTTP(w, r)
			return
		}
		if filepath.Ext(rel) == "" {
			http.ServeFile(w, r, filepath.Join(dir, "index.html"))
			return
		}
		writeError(w, http.StatusNotFound, "not_found", "recurso no encontrado")
	})
}
