package api

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jaimealekos/codice/server/internal/store"
)

const (
	testDevice = "movil-de-usuario"
	idA        = "11111111-1111-4111-8111-111111111111"
	idB        = "22222222-2222-4222-8222-222222222222"
	opA        = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	opB        = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
	opC        = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
	opD        = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
)

// newTestServer arranca un servidor con un Store real en un directorio temporal.
func newTestServer(t *testing.T, opts Options) (*store.Store, *httptest.Server) {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatalf("abrir store: %v", err)
	}
	t.Cleanup(func() { st.Close() })
	if opts.Identify == nil {
		opts.Identify = DevIdentify
	}
	if opts.MaxBlobBytes == 0 {
		opts.MaxBlobBytes = 1 << 20
	}
	srv := httptest.NewServer(New(st, opts))
	t.Cleanup(srv.Close)
	return st, srv
}

// doJSON lanza una petición con cuerpo JSON (o sin cuerpo si body es nil).
func doJSON(t *testing.T, method, url string, body any, device string) (*http.Response, []byte) {
	t.Helper()
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("serializar cuerpo: %v", err)
		}
		r = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, url, r)
	if err != nil {
		t.Fatalf("crear petición: %v", err)
	}
	if device != "" {
		req.Header.Set("X-Codice-Device", device)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("enviar %s %s: %v", method, url, err)
	}
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("leer respuesta: %v", err)
	}
	resp.Body.Close()
	return resp, data
}

// doRaw lanza una petición con un cuerpo binario.
func doRaw(t *testing.T, method, url string, content []byte, device string) (*http.Response, []byte) {
	t.Helper()
	req, err := http.NewRequest(method, url, bytes.NewReader(content))
	if err != nil {
		t.Fatalf("crear petición: %v", err)
	}
	if device != "" {
		req.Header.Set("X-Codice-Device", device)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("enviar %s %s: %v", method, url, err)
	}
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("leer respuesta: %v", err)
	}
	resp.Body.Close()
	return resp, data
}

// errorCode extrae el campo code de un cuerpo de error.
func errorCode(t *testing.T, data []byte) string {
	t.Helper()
	var e struct {
		Code string `json:"code"`
	}
	if err := json.Unmarshal(data, &e); err != nil {
		t.Fatalf("cuerpo de error no es JSON (%q): %v", data, err)
	}
	return e.Code
}

// hashOf devuelve el SHA-256 hexadecimal de un contenido.
func hashOf(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// mustCreateVault crea un vault por la API y falla si no da 201.
func mustCreateVault(t *testing.T, srv *httptest.Server, name string) {
	t.Helper()
	resp, data := doJSON(t, http.MethodPost, srv.URL+"/api/v1/vaults", map[string]any{"name": name}, testDevice)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("crear vault %q: %d %s", name, resp.StatusCode, data)
	}
}

// mustPutBlob sube un blob por la API y devuelve su hash.
func mustPutBlob(t *testing.T, srv *httptest.Server, content []byte, want int) string {
	t.Helper()
	hash := hashOf(content)
	resp, data := doRaw(t, http.MethodPut, srv.URL+"/api/v1/blobs/"+hash, content, testDevice)
	if resp.StatusCode != want {
		t.Fatalf("subir blob: %d %s", resp.StatusCode, data)
	}
	return hash
}

// fileBody arma el cuerpo de un PUT de fichero.
func fileBody(opID, path, hash string, size, base, mtime int64) map[string]any {
	return map[string]any{
		"op_id":        opID,
		"base_version": base,
		"path":         path,
		"hash":         hash,
		"size":         size,
		"mtime":        mtime,
	}
}

func TestDeviceAndForbidden(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})

	t.Run("sin cabecera", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodGet, srv.URL+"/api/v1/whoami", nil, "")
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_device" {
			t.Fatalf("quiero 400 invalid_device, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("demasiado larga", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodGet, srv.URL+"/api/v1/whoami", nil, strings.Repeat("a", 65))
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_device" {
			t.Fatalf("quiero 400 invalid_device, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("forbidden", func(t *testing.T) {
		_, srv2 := newTestServer(t, Options{
			Mode: "tsnet",
			Identify: func(*http.Request) (Identity, error) {
				return Identity{}, ErrForbidden
			},
		})
		resp, data := doJSON(t, http.MethodGet, srv2.URL+"/api/v1/whoami", nil, testDevice)
		if resp.StatusCode != http.StatusForbidden || errorCode(t, data) != "forbidden" {
			t.Fatalf("quiero 403 forbidden, tengo %d %s", resp.StatusCode, data)
		}
	})
}

func TestWhoami(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	resp, data := doJSON(t, http.MethodGet, srv.URL+"/api/v1/whoami", nil, testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("whoami: %d %s", resp.StatusCode, data)
	}
	var got whoamiResponse
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatalf("decode whoami: %v", err)
	}
	if got.User != "dev" || got.Device != testDevice || got.Mode != "dev" {
		t.Fatalf("whoami = %+v", got)
	}
}

func TestVaults(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "notas")

	resp, data := doJSON(t, http.MethodPost, srv.URL+"/api/v1/vaults", map[string]any{"name": "NOTAS"}, testDevice)
	if resp.StatusCode != http.StatusConflict || errorCode(t, data) != "vault_exists" {
		t.Fatalf("duplicado: %d %s", resp.StatusCode, data)
	}

	resp, data = doJSON(t, http.MethodGet, srv.URL+"/api/v1/vaults", nil, testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("listar vaults: %d %s", resp.StatusCode, data)
	}
	var list vaultsResponse
	if err := json.Unmarshal(data, &list); err != nil {
		t.Fatalf("decode vaults: %v", err)
	}
	if len(list.Vaults) != 1 || list.Vaults[0].Name != "notas" {
		t.Fatalf("vaults = %+v", list.Vaults)
	}
}

// TestDeleteVault borra un vault por la API: 204, fuera del listado y 404.
func TestDeleteVault(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "borrar")
	mustCreateVault(t, srv, "otro")

	content := []byte("algo")
	hash := mustPutBlob(t, srv, content, http.StatusCreated)
	resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/borrar/files/"+idA,
		fileBody(opA, "a.md", hash, int64(len(content)), 0, 1), testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("preparar fichero: %d %s", resp.StatusCode, data)
	}

	resp, data = doJSON(t, http.MethodDelete, srv.URL+"/api/v1/vaults/borrar", nil, testDevice)
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("DELETE vault: %d %s, quiero 204", resp.StatusCode, data)
	}
	if len(data) != 0 {
		t.Fatalf("DELETE vault devolvió cuerpo: %q", data)
	}

	resp, data = doJSON(t, http.MethodGet, srv.URL+"/api/v1/vaults", nil, testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("listar vaults: %d %s", resp.StatusCode, data)
	}
	var list vaultsResponse
	if err := json.Unmarshal(data, &list); err != nil {
		t.Fatalf("decode vaults: %v", err)
	}
	if len(list.Vaults) != 1 || list.Vaults[0].Name != "otro" {
		t.Fatalf("vaults tras borrar = %+v", list.Vaults)
	}

	resp, data = doJSON(t, http.MethodGet, srv.URL+"/api/v1/vaults/borrar/changes?since=0", nil, testDevice)
	if resp.StatusCode != http.StatusNotFound || errorCode(t, data) != "vault_not_found" {
		t.Fatalf("changes tras borrar: %d %s, quiero 404 vault_not_found", resp.StatusCode, data)
	}

	resp, data = doJSON(t, http.MethodDelete, srv.URL+"/api/v1/vaults/borrar", nil, testDevice)
	if resp.StatusCode != http.StatusNotFound || errorCode(t, data) != "vault_not_found" {
		t.Fatalf("DELETE de vault inexistente: %d %s, quiero 404", resp.StatusCode, data)
	}

	// Recrear con el mismo nombre empieza en seq 0.
	resp, data = doJSON(t, http.MethodPost, srv.URL+"/api/v1/vaults", map[string]any{"name": "borrar"}, testDevice)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("recrear vault: %d %s", resp.StatusCode, data)
	}
	var info store.VaultInfo
	if err := json.Unmarshal(data, &info); err != nil {
		t.Fatalf("decode VaultInfo: %v", err)
	}
	if info.Seq != 0 || info.Files != 0 {
		t.Fatalf("vault recreado = %+v, quiero seq 0 y files 0", info)
	}

	// El otro vault sigue en pie.
	resp, data = doJSON(t, http.MethodGet, srv.URL+"/api/v1/vaults/otro/changes?since=0", nil, testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("changes de otro: %d %s", resp.StatusCode, data)
	}
}

func TestFileFlow(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "v")

	content := []byte("hola mundo")
	hash := mustPutBlob(t, srv, content, http.StatusCreated)

	// El mismo blob repetido devuelve 200 (ya existía).
	resp, data := doRaw(t, http.MethodPut, srv.URL+"/api/v1/blobs/"+hash, content, testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("blob repetido: %d %s", resp.StatusCode, data)
	}

	// HEAD responde Content-Length.
	resp, _ = doRaw(t, http.MethodHead, srv.URL+"/api/v1/blobs/"+hash, nil, testDevice)
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Length") != "10" {
		t.Fatalf("HEAD blob: %d len=%q", resp.StatusCode, resp.Header.Get("Content-Length"))
	}

	resp, data = doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA,
		fileBody(opA, "notas/a.md", hash, int64(len(content)), 0, 123), testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("PUT file: %d %s", resp.StatusCode, data)
	}
	var put fileResponse
	if err := json.Unmarshal(data, &put); err != nil {
		t.Fatalf("decode PUT file: %v", err)
	}
	if put.File.Version != 1 || put.File.Device != testDevice {
		t.Fatalf("PUT file = %+v", put.File)
	}

	resp, data = doJSON(t, http.MethodGet, srv.URL+"/api/v1/vaults/v/files/"+idA, nil, testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET file: %d %s", resp.StatusCode, data)
	}
	var got store.File
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatalf("decode GET file: %v", err)
	}
	if got.Version != 1 || got.Hash != hash || got.Size != int64(len(content)) {
		t.Fatalf("GET file = %+v", got)
	}

	resp, data = doJSON(t, http.MethodGet, srv.URL+"/api/v1/vaults/v/changes?since=0", nil, testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("changes: %d %s", resp.StatusCode, data)
	}
	var page store.ChangesPage
	if err := json.Unmarshal(data, &page); err != nil {
		t.Fatalf("decode changes: %v", err)
	}
	if page.Head != 1 || page.Seq != 1 || len(page.Changes) != 1 || page.Changes[0].ID != idA {
		t.Fatalf("changes = %+v", page)
	}
}

func TestPutFileErrors(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "v")

	c1 := []byte("uno")
	h1 := mustPutBlob(t, srv, c1, http.StatusCreated)
	resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA,
		fileBody(opA, "notas/a.md", h1, int64(len(c1)), 0, 1), testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("preparar fichero: %d %s", resp.StatusCode, data)
	}

	c2 := []byte("dos")
	h2 := mustPutBlob(t, srv, c2, http.StatusCreated)

	t.Run("blob_missing", func(t *testing.T) {
		missing := hashOf([]byte("nunca subido"))
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idB,
			fileBody(opB, "b.md", missing, 12, 0, 1), testDevice)
		if resp.StatusCode != http.StatusPreconditionFailed || errorCode(t, data) != "blob_missing" {
			t.Fatalf("quiero 412 blob_missing, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("version_conflict", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA,
			fileBody(opC, "notas/a.md", h2, int64(len(c2)), 0, 2), testDevice)
		if resp.StatusCode != http.StatusConflict {
			t.Fatalf("quiero 409, tengo %d %s", resp.StatusCode, data)
		}
		var e errorBody
		if err := json.Unmarshal(data, &e); err != nil {
			t.Fatalf("decode conflicto: %v", err)
		}
		if e.Code != "version_conflict" || e.Current == nil || e.Current.Version != 1 {
			t.Fatalf("conflicto = %+v", e)
		}
	})

	t.Run("path_conflict", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idB,
			fileBody(opD, "notas/a.md", h1, int64(len(c1)), 0, 1), testDevice)
		if resp.StatusCode != http.StatusConflict {
			t.Fatalf("quiero 409, tengo %d %s", resp.StatusCode, data)
		}
		var e errorBody
		if err := json.Unmarshal(data, &e); err != nil {
			t.Fatalf("decode conflicto: %v", err)
		}
		if e.Code != "path_conflict" || e.Current == nil || e.Current.ID != idA {
			t.Fatalf("conflicto = %+v", e)
		}
	})

	t.Run("invalid_path", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idB,
			fileBody(opB, "a:b.md", h1, int64(len(c1)), 0, 1), testDevice)
		if resp.StatusCode != http.StatusUnprocessableEntity || errorCode(t, data) != "invalid_path" {
			t.Fatalf("quiero 422 invalid_path, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("invalid_id", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/no-es-uuid",
			fileBody(opB, "c.md", h1, int64(len(c1)), 0, 1), testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_id" {
			t.Fatalf("quiero 400 invalid_id, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("sin op_id", func(t *testing.T) {
		body := map[string]any{
			"base_version": 0, "path": "c.md", "hash": h1, "size": len(c1), "mtime": 1,
		}
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idB, body, testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_request" {
			t.Fatalf("quiero 400 invalid_request, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("campo desconocido", func(t *testing.T) {
		body := fileBody(opB, "c.md", h1, int64(len(c1)), 0, 1)
		body["extra"] = true
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idB, body, testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_json" {
			t.Fatalf("quiero 400 invalid_json, tengo %d %s", resp.StatusCode, data)
		}
	})
}

func TestIdempotentPut(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "v")
	content := []byte("idem")
	hash := mustPutBlob(t, srv, content, http.StatusCreated)
	body := fileBody(opA, "a.md", hash, int64(len(content)), 0, 1)

	resp1, data1 := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA, body, testDevice)
	if resp1.StatusCode != http.StatusOK {
		t.Fatalf("primer PUT: %d %s", resp1.StatusCode, data1)
	}
	resp2, data2 := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA, body, testDevice)
	if resp2.StatusCode != http.StatusOK {
		t.Fatalf("segundo PUT: %d %s", resp2.StatusCode, data2)
	}
	if !bytes.Equal(data1, data2) {
		t.Fatalf("respuestas distintas:\n%s\n%s", data1, data2)
	}
}

func TestDeleteAndVersions(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "v")
	content := []byte("borrar")
	hash := mustPutBlob(t, srv, content, http.StatusCreated)

	resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA,
		fileBody(opA, "a.md", hash, int64(len(content)), 0, 1), testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("crear fichero: %d %s", resp.StatusCode, data)
	}

	resp, data = doJSON(t, http.MethodDelete, srv.URL+"/api/v1/vaults/v/files/"+idA,
		map[string]any{"op_id": opB, "base_version": 1}, testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("DELETE: %d %s", resp.StatusCode, data)
	}
	var del fileResponse
	if err := json.Unmarshal(data, &del); err != nil {
		t.Fatalf("decode DELETE: %v", err)
	}
	if !del.File.Deleted || del.File.Version != 2 {
		t.Fatalf("DELETE = %+v", del.File)
	}

	resp, data = doJSON(t, http.MethodGet, srv.URL+"/api/v1/vaults/v/files/"+idA+"/versions", nil, testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("versions: %d %s", resp.StatusCode, data)
	}
	var vs versionsResponse
	if err := json.Unmarshal(data, &vs); err != nil {
		t.Fatalf("decode versions: %v", err)
	}
	if len(vs.Versions) != 2 || vs.Versions[0].Version != 2 || !vs.Versions[0].Deleted {
		t.Fatalf("versions = %+v", vs.Versions)
	}
}

func TestBlobErrors(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify, MaxBlobBytes: 4})

	good := []byte("abcd")
	resp, data := doRaw(t, http.MethodPut, srv.URL+"/api/v1/blobs/"+hashOf(good), []byte("wxyz"), testDevice)
	if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "hash_mismatch" {
		t.Fatalf("quiero 400 hash_mismatch, tengo %d %s", resp.StatusCode, data)
	}

	big := []byte("0123456789")
	resp, data = doRaw(t, http.MethodPut, srv.URL+"/api/v1/blobs/"+hashOf(big), big, testDevice)
	if resp.StatusCode != http.StatusRequestEntityTooLarge || errorCode(t, data) != "too_large" {
		t.Fatalf("quiero 413 too_large, tengo %d %s", resp.StatusCode, data)
	}

	resp, data = doRaw(t, http.MethodGet, srv.URL+"/api/v1/blobs/"+hashOf([]byte("no existe")), nil, testDevice)
	if resp.StatusCode != http.StatusNotFound || errorCode(t, data) != "blob_not_found" {
		t.Fatalf("quiero 404 blob_not_found, tengo %d %s", resp.StatusCode, data)
	}

	resp, data = doRaw(t, http.MethodHead, srv.URL+"/api/v1/blobs/"+hashOf([]byte("no existe")), nil, testDevice)
	if resp.StatusCode != http.StatusNotFound || len(data) != 0 {
		t.Fatalf("HEAD de blob inexistente: %d, cuerpo %q", resp.StatusCode, data)
	}
}

func TestRequestValidation(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "v")
	content := []byte("datos")
	hash := mustPutBlob(t, srv, content, http.StatusCreated)

	t.Run("cuerpo mayor de 1 MiB", func(t *testing.T) {
		big := []byte(`{"name":"` + strings.Repeat("a", maxJSONBody) + `"}`)
		resp, data := doRaw(t, http.MethodPost, srv.URL+"/api/v1/vaults", big, testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_json" {
			t.Fatalf("quiero 400 invalid_json, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("tipo equivocado", func(t *testing.T) {
		body := fileBody(opA, "a.md", hash, int64(len(content)), 0, 1)
		body["size"] = "mucho"
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA, body, testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_request" {
			t.Fatalf("quiero 400 invalid_request, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("datos tras el JSON", func(t *testing.T) {
		raw := []byte(`{"op_id":"` + opA + `","base_version":1} extra`)
		resp, data := doRaw(t, http.MethodDelete, srv.URL+"/api/v1/vaults/v/files/"+idA, raw, testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_json" {
			t.Fatalf("quiero 400 invalid_json, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("DELETE sin op_id", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodDelete, srv.URL+"/api/v1/vaults/v/files/"+idA,
			map[string]any{"base_version": 1}, testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_request" {
			t.Fatalf("quiero 400 invalid_request, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("DELETE sin base_version", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodDelete, srv.URL+"/api/v1/vaults/v/files/"+idA,
			map[string]any{"op_id": opA}, testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_request" {
			t.Fatalf("quiero 400 invalid_request, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("DELETE base negativa", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodDelete, srv.URL+"/api/v1/vaults/v/files/"+idA,
			map[string]any{"op_id": opA, "base_version": -1}, testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_request" {
			t.Fatalf("quiero 400 invalid_request, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("PUT base negativa", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA,
			fileBody(opA, "a.md", hash, int64(len(content)), -1, 1), testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_request" {
			t.Fatalf("quiero 400 invalid_request, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("PUT size negativo", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA,
			fileBody(opA, "a.md", hash, -1, 0, 1), testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_request" {
			t.Fatalf("quiero 400 invalid_request, tengo %d %s", resp.StatusCode, data)
		}
	})
}

func TestChangesValidation(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "v")

	for _, q := range []string{"limit=0", "limit=1001", "limit=-1", "limit=abc", "since=-1", "since=abc"} {
		resp, data := doJSON(t, http.MethodGet, srv.URL+"/api/v1/vaults/v/changes?"+q, nil, testDevice)
		if resp.StatusCode != http.StatusBadRequest || errorCode(t, data) != "invalid_request" {
			t.Fatalf("changes?%s: quiero 400 invalid_request, tengo %d %s", q, resp.StatusCode, data)
		}
	}

	resp, data := doJSON(t, http.MethodGet, srv.URL+"/api/v1/vaults/nope/changes?since=0", nil, testDevice)
	if resp.StatusCode != http.StatusNotFound || errorCode(t, data) != "vault_not_found" {
		t.Fatalf("vault inexistente: %d %s", resp.StatusCode, data)
	}
}

func TestDeviceFromIdentity(t *testing.T) {
	_, srv := newTestServer(t, Options{
		Mode: "tsnet",
		Identify: func(*http.Request) (Identity, error) {
			return Identity{User: "usuario", Device: "equipo"}, nil
		},
	})
	mustCreateVault(t, srv, "v")
	content := []byte("dispositivo")
	hash := mustPutBlob(t, srv, content, http.StatusCreated)

	resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA,
		fileBody(opA, "a.md", hash, int64(len(content)), 0, 1), testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("PUT file: %d %s", resp.StatusCode, data)
	}
	var put fileResponse
	if err := json.Unmarshal(data, &put); err != nil {
		t.Fatalf("decode PUT: %v", err)
	}
	if put.File.Device != "equipo" {
		t.Fatalf("device = %q, quiero equipo (el de Identity)", put.File.Device)
	}
}

func TestRoutingErrors(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})

	t.Run("ruta desconocida bajo /api/v1", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodGet, srv.URL+"/api/v1/no-existe", nil, testDevice)
		if resp.StatusCode != http.StatusNotFound || errorCode(t, data) != "not_found" {
			t.Fatalf("quiero 404 not_found, tengo %d %s", resp.StatusCode, data)
		}
	})

	t.Run("método no permitido", func(t *testing.T) {
		resp, data := doJSON(t, http.MethodPatch, srv.URL+"/api/v1/whoami", nil, testDevice)
		if resp.StatusCode != http.StatusMethodNotAllowed || errorCode(t, data) != "method_not_allowed" {
			t.Fatalf("quiero 405 method_not_allowed, tengo %d %s", resp.StatusCode, data)
		}
	})
}
