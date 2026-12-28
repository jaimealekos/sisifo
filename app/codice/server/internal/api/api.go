// Package api expone el protocolo HTTP y WebSocket de docs/protocolo.md sobre
// server-store, con la identidad del cliente inyectada por el servidor.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jaimealekos/codice/server/internal/paths"
	"github.com/jaimealekos/codice/server/internal/store"
)

// maxJSONBody es el límite de los cuerpos JSON de la API (1 MiB).
const maxJSONBody = 1 << 20

// Identity es quién hace la petición.
type Identity struct {
	User   string // login de Tailscale, o "dev"
	Device string // nombre del dispositivo que se registra en el historial
}

// Identify decide quién hace la petición. Devuelve ErrForbidden si no está autorizado.
type Identify func(r *http.Request) (Identity, error)

// ErrForbidden indica que el usuario no está autorizado en este servidor.
var ErrForbidden = errors.New("usuario no autorizado en este servidor de Codice")

// Options configura el manejador de la API.
type Options struct {
	Identify     Identify
	Mode         string // "tsnet" o "dev"; se devuelve en /whoami
	MaxBlobBytes int64
	Static       string // directorio de la PWA; "" = no servir estáticos
}

// ctxKey distingue la identidad guardada en el contexto.
type ctxKey int

const identityKey ctxKey = 0

// DevIdentify es el Identify del modo dev: User "dev", Device = cabecera
// X-Codice-Device (o el parámetro ?device= en peticiones WebSocket).
func DevIdentify(r *http.Request) (Identity, error) {
	return Identity{User: "dev", Device: requestDevice(r)}, nil
}

// requestDevice lee el dispositivo de la cabecera o, si falta, de ?device=.
func requestDevice(r *http.Request) string {
	if v := r.Header.Get("X-Codice-Device"); v != "" {
		return v
	}
	return r.URL.Query().Get("device")
}

// validDevice exige 1–64 caracteres y ningún carácter de control.
func validDevice(device string) bool {
	n := utf8.RuneCountInString(device)
	if n < 1 || n > 64 {
		return false
	}
	for _, r := range device {
		if unicode.IsControl(r) {
			return false
		}
	}
	return true
}

// identityFrom recupera la identidad que dejó el middleware.
func identityFrom(r *http.Request) Identity {
	id, _ := r.Context().Value(identityKey).(Identity)
	return id
}

// handler agrupa el almacén y la configuración de la API.
type handler struct {
	store    *store.Store
	identify Identify
	mode     string
	maxBlob  int64
	static   string

	// subscribe y los intervalos de ping se aíslan para que las pruebas los
	// puedan inyectar o reducir sin tocar la interfaz pública.
	subscribe    func(vault string) (<-chan int64, func())
	pingInterval time.Duration
	pingTimeout  time.Duration

	// sockets registra los WebSocket activos para cerrarlos al borrar su vault.
	sockets socketRegistry
}

// New devuelve el manejador HTTP completo de la API.
func New(s *store.Store, opts Options) http.Handler {
	return newHandler(s, opts).routes()
}

// newHandler construye el estado interno de la API.
func newHandler(s *store.Store, opts Options) *handler {
	h := &handler{
		store:        s,
		identify:     opts.Identify,
		mode:         opts.Mode,
		maxBlob:      opts.MaxBlobBytes,
		static:       opts.Static,
		pingInterval: pingInterval,
		pingTimeout:  pingTimeout,
	}
	if h.identify == nil {
		h.identify = DevIdentify
	}
	h.subscribe = func(vault string) (<-chan int64, func()) {
		return s.Subscribe(vault)
	}
	return h
}

// routes monta el enrutado HTTP de la API.
func (h *handler) routes() http.Handler {
	apiMux := http.NewServeMux()
	apiMux.HandleFunc("GET /api/v1/whoami", h.whoami)
	apiMux.HandleFunc("GET /api/v1/vaults", h.listVaults)
	apiMux.HandleFunc("POST /api/v1/vaults", h.createVault)
	apiMux.HandleFunc("DELETE /api/v1/vaults/{vault}", h.deleteVault)
	apiMux.HandleFunc("GET /api/v1/vaults/{vault}/changes", h.changes)
	apiMux.HandleFunc("GET /api/v1/vaults/{vault}/files/{id}", h.getFile)
	apiMux.HandleFunc("PUT /api/v1/vaults/{vault}/files/{id}", h.putFile)
	apiMux.HandleFunc("DELETE /api/v1/vaults/{vault}/files/{id}", h.deleteFile)
	apiMux.HandleFunc("GET /api/v1/vaults/{vault}/files/{id}/versions", h.versions)
	apiMux.HandleFunc("GET /api/v1/vaults/{vault}/events", h.events)
	apiMux.HandleFunc("HEAD /api/v1/blobs/{hash}", h.headBlob)
	apiMux.HandleFunc("GET /api/v1/blobs/{hash}", h.getBlob)
	apiMux.HandleFunc("PUT /api/v1/blobs/{hash}", h.putBlob)

	root := http.NewServeMux()
	root.Handle("/api/v1/", h.middleware(h.jsonErrors(apiMux)))
	root.Handle("/", h.assets())
	return root
}

// jsonErrors convierte los 404 y 405 en texto plano que genera ServeMux en el
// formato de error del protocolo. Solo la ruta de eventos WebSocket se salta la
// envoltura, porque necesita el ResponseWriter original para el hijack.
func (h *handler) jsonErrors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && isEventsRoute(r.URL.Path) && strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
			next.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(&statusWriter{ResponseWriter: w}, r)
	})
}

// statusWriter intercepta los errores en texto plano de ServeMux (404 y 405)
// para responderlos como JSON; el resto pasa tal cual, sin almacenar el cuerpo.
type statusWriter struct {
	http.ResponseWriter
	handled bool
}

func (w *statusWriter) WriteHeader(status int) {
	if status == http.StatusMethodNotAllowed {
		w.handled = true
		w.cleanPlainHeaders()
		writeError(w.ResponseWriter, status, "method_not_allowed", "método no permitido en esta ruta")
		return
	}
	if status == http.StatusNotFound && strings.HasPrefix(w.Header().Get("Content-Type"), "text/plain") {
		w.handled = true
		w.cleanPlainHeaders()
		writeError(w.ResponseWriter, status, "not_found", "recurso no encontrado")
		return
	}
	w.ResponseWriter.WriteHeader(status)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if w.handled {
		return len(b), nil
	}
	return w.ResponseWriter.Write(b)
}

// Unwrap permite a http.ResponseController llegar al ResponseWriter original.
func (w *statusWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

// isEventsRoute indica si la ruta es la de eventos WebSocket de un vault.
func isEventsRoute(p string) bool {
	rest, ok := strings.CutPrefix(p, "/api/v1/vaults/")
	if !ok {
		return false
	}
	vault, ok := strings.CutSuffix(rest, "/events")
	return ok && vault != "" && !strings.Contains(vault, "/")
}

// cleanPlainHeaders quita las cabeceras de http.Error antes de escribir JSON.
func (w *statusWriter) cleanPlainHeaders() {
	w.Header().Del("Content-Type")
	w.Header().Del("X-Content-Type-Options")
}

// middleware valida el dispositivo e identifica al cliente en /api/v1/.
func (h *handler) middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !validDevice(requestDevice(r)) {
			writeError(w, http.StatusBadRequest, "invalid_device",
				"falta X-Codice-Device (o ?device=) o no es válido: 1-64 caracteres sin control")
			return
		}
		id, err := h.identify(r)
		if err != nil {
			if errors.Is(err, ErrForbidden) {
				writeError(w, http.StatusForbidden, "forbidden", "usuario no autorizado en este servidor de Codice")
				return
			}
			log.Printf("api: identificar cliente: %v", err)
			writeError(w, http.StatusInternalServerError, "internal", "error interno del servidor")
			return
		}
		ctx := context.WithValue(r.Context(), identityKey, id)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// assets sirve la PWA o responde 404 JSON. Cualquier ruta bajo /api queda
// fuera de los estáticos, aunque no sea una ruta conocida de la API.
func (h *handler) assets() http.Handler {
	var next http.Handler
	if h.static == "" {
		next = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			writeError(w, http.StatusNotFound, "not_found", "recurso no encontrado")
		})
	} else {
		next = newStaticHandler(h.static)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isAPIPath(r.URL.Path) {
			writeError(w, http.StatusNotFound, "not_found", "recurso no encontrado")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// isAPIPath indica si la ruta pertenece al espacio reservado /api.
func isAPIPath(p string) bool {
	return p == "/api" || strings.HasPrefix(p, "/api/")
}

// --- Cuerpos y respuestas ---

type errorBody struct {
	Code    string      `json:"code"`
	Message string      `json:"message"`
	Current *store.File `json:"current,omitempty"`
}

type whoamiResponse struct {
	User   string `json:"user"`
	Device string `json:"device"`
	Mode   string `json:"mode"`
}

type vaultsResponse struct {
	Vaults []store.VaultInfo `json:"vaults"`
}

// writeJSON responde con el estado y el valor indicados.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("api: escribir respuesta: %v", err)
	}
}

// writeError responde con el formato de error del protocolo.
func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, errorBody{Code: code, Message: message})
}

// decodeJSON lee un cuerpo JSON con límite de tamaño y campos estrictos.
func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBody)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		var typeErr *json.UnmarshalTypeError
		if errors.As(err, &typeErr) {
			writeError(w, http.StatusBadRequest, "invalid_request", "un campo tiene un tipo que no corresponde")
			return false
		}
		writeError(w, http.StatusBadRequest, "invalid_json", "el cuerpo no es JSON válido o tiene campos desconocidos")
		return false
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "invalid_json", "hay datos después del JSON")
		return false
	}
	return true
}

// writeStoreError traduce un error del almacén a la tabla del protocolo.
func writeStoreError(w http.ResponseWriter, err error) {
	var conflict *store.ConflictError
	var pathErr *paths.Error

	switch {
	case errors.Is(err, store.ErrVaultNotFound):
		writeError(w, http.StatusNotFound, "vault_not_found", err.Error())
	case errors.Is(err, store.ErrFileNotFound):
		writeError(w, http.StatusNotFound, "file_not_found", err.Error())
	case errors.Is(err, store.ErrBlobNotFound):
		writeError(w, http.StatusNotFound, "blob_not_found", err.Error())
	case errors.Is(err, store.ErrVaultExists):
		writeError(w, http.StatusConflict, "vault_exists", err.Error())
	case errors.Is(err, store.ErrInvalidVaultName):
		writeError(w, http.StatusBadRequest, "invalid_vault_name", err.Error())
	case errors.Is(err, store.ErrInvalidID):
		writeError(w, http.StatusBadRequest, "invalid_id", err.Error())
	case errors.Is(err, store.ErrInvalidRequest):
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
	case errors.Is(err, store.ErrInvalidHash):
		writeError(w, http.StatusBadRequest, "invalid_hash", err.Error())
	case errors.Is(err, store.ErrHashMismatch):
		writeError(w, http.StatusBadRequest, "hash_mismatch", err.Error())
	case errors.Is(err, store.ErrTooLarge):
		writeError(w, http.StatusRequestEntityTooLarge, "too_large", err.Error())
	case errors.Is(err, store.ErrBlobMissing):
		writeError(w, http.StatusPreconditionFailed, "blob_missing", err.Error())
	case errors.As(err, &conflict):
		writeJSON(w, http.StatusConflict, errorBody{
			Code:    string(conflict.Kind),
			Message: conflict.Error(),
			Current: &conflict.Current,
		})
	case errors.As(err, &pathErr):
		writeError(w, http.StatusUnprocessableEntity, "invalid_path", pathErr.Detail)
	default:
		log.Printf("api: error interno: %v", err)
		writeError(w, http.StatusInternalServerError, "internal", "error interno del servidor")
	}
}

// --- Endpoints generales ---

func (h *handler) whoami(w http.ResponseWriter, r *http.Request) {
	id := identityFrom(r)
	writeJSON(w, http.StatusOK, whoamiResponse{User: id.User, Device: id.Device, Mode: h.mode})
}

func (h *handler) listVaults(w http.ResponseWriter, r *http.Request) {
	vaults, err := h.store.ListVaults()
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, vaultsResponse{Vaults: vaults})
}

func (h *handler) createVault(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name *string `json:"name"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Name == nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "falta el campo obligatorio name")
		return
	}
	info, err := h.store.CreateVault(*body.Name)
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, info)
}

// deleteVault borra un vault y su historial, y cierra sus WebSocket. Los blobs
// son globales y no se tocan.
func (h *handler) deleteVault(w http.ResponseWriter, r *http.Request) {
	vault := r.PathValue("vault")
	if err := h.store.DeleteVault(vault); err != nil {
		writeStoreError(w, err)
		return
	}
	h.sockets.closeVault(vault)
	w.WriteHeader(http.StatusNoContent)
}
