package api

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

func TestStatic(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>indice</html>"), 0o644); err != nil {
		t.Fatalf("escribir index: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "app.js"), []byte("console.log(1)"), 0o644); err != nil {
		t.Fatalf("escribir app.js: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "manifest.webmanifest"), []byte("{}"), 0o644); err != nil {
		t.Fatalf("escribir manifiesto: %v", err)
	}
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify, Static: dir})

	resp, _ := doRaw(t, http.MethodGet, srv.URL+"/manifest.webmanifest", nil, "")
	if ct := resp.Header.Get("Content-Type"); ct != "application/manifest+json" {
		t.Fatalf("GET /manifest.webmanifest: Content-Type %q, quiero application/manifest+json", ct)
	}

	resp, data := doRaw(t, http.MethodGet, srv.URL+"/app.js", nil, "")
	if resp.StatusCode != http.StatusOK || string(data) != "console.log(1)" {
		t.Fatalf("GET /app.js: %d %q", resp.StatusCode, data)
	}

	resp, data = doRaw(t, http.MethodGet, srv.URL+"/notas/abc", nil, "")
	if resp.StatusCode != http.StatusOK || string(data) != "<html>indice</html>" {
		t.Fatalf("GET /notas/abc: %d %q", resp.StatusCode, data)
	}

	resp, _ = doRaw(t, http.MethodGet, srv.URL+"/falta.js", nil, "")
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("GET /falta.js: %d, quiero 404", resp.StatusCode)
	}

	// /api queda fuera de los estáticos aunque la ruta no exista en la API.
	for _, p := range []string{"/api", "/api/", "/api/foo"} {
		resp, data = doRaw(t, http.MethodGet, srv.URL+p, nil, "")
		if resp.StatusCode != http.StatusNotFound || errorCode(t, data) != "not_found" {
			t.Fatalf("GET %s: %d %s, quiero 404 not_found", p, resp.StatusCode, data)
		}
	}
}

func TestStaticNoSaleDelDirectorio(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "..", "secreto.txt"), []byte("secreto"), 0o644); err != nil {
		t.Fatalf("escribir secreto: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>indice</html>"), 0o644); err != nil {
		t.Fatalf("escribir index: %v", err)
	}
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify, Static: dir})

	resp, data := doRaw(t, http.MethodGet, srv.URL+"/%2e%2e/secreto.txt", nil, "")
	if resp.StatusCode == http.StatusOK && string(data) == "secreto" {
		t.Fatalf("la ruta relativa salió del directorio: %d %q", resp.StatusCode, data)
	}
}

func TestNoStatic(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	resp, data := doRaw(t, http.MethodGet, srv.URL+"/algo", nil, "")
	if resp.StatusCode != http.StatusNotFound || errorCode(t, data) != "not_found" {
		t.Fatalf("quiero 404 not_found, tengo %d %s", resp.StatusCode, data)
	}
}
