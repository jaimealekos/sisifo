package api

import (
	"net/http"
	"strconv"

	"github.com/jaimealekos/codice/server/internal/store"
)

type fileResponse struct {
	File store.File `json:"file"`
}

type versionsResponse struct {
	Versions []store.Version `json:"versions"`
}

type putBody struct {
	OpID        *string `json:"op_id"`
	BaseVersion *int64  `json:"base_version"`
	Path        *string `json:"path"`
	Hash        *string `json:"hash"`
	Size        *int64  `json:"size"`
	Mtime       *int64  `json:"mtime"`
}

type deleteBody struct {
	OpID        *string `json:"op_id"`
	BaseVersion *int64  `json:"base_version"`
}

// getFile devuelve el estado actual de un fichero.
func (h *handler) getFile(w http.ResponseWriter, r *http.Request) {
	f, err := h.store.GetFile(r.PathValue("vault"), r.PathValue("id"))
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, f)
}

// putFile crea, modifica, mueve o resucita un fichero.
func (h *handler) putFile(w http.ResponseWriter, r *http.Request) {
	var body putBody
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.OpID == nil || body.BaseVersion == nil || body.Path == nil ||
		body.Hash == nil || body.Size == nil || body.Mtime == nil {
		writeError(w, http.StatusBadRequest, "invalid_request",
			"faltan campos obligatorios: op_id, base_version, path, hash, size, mtime")
		return
	}
	if *body.BaseVersion < 0 || *body.Size < 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "base_version y size deben ser ≥ 0")
		return
	}

	f, err := h.store.Put(r.PathValue("vault"), store.PutRequest{
		OpID:        *body.OpID,
		ID:          r.PathValue("id"),
		Path:        *body.Path,
		Hash:        *body.Hash,
		Device:      identityFrom(r).Device,
		BaseVersion: *body.BaseVersion,
		Size:        *body.Size,
		Mtime:       *body.Mtime,
	})
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, fileResponse{File: f})
}

// deleteFile marca un fichero como borrado.
func (h *handler) deleteFile(w http.ResponseWriter, r *http.Request) {
	var body deleteBody
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.OpID == nil || body.BaseVersion == nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "faltan campos obligatorios: op_id, base_version")
		return
	}
	if *body.BaseVersion < 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "base_version debe ser ≥ 0")
		return
	}

	f, err := h.store.Delete(r.PathValue("vault"), store.DeleteRequest{
		OpID:        *body.OpID,
		ID:          r.PathValue("id"),
		Device:      identityFrom(r).Device,
		BaseVersion: *body.BaseVersion,
	})
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, fileResponse{File: f})
}

// versions devuelve el historial de un fichero, de la más reciente a la más antigua.
func (h *handler) versions(w http.ResponseWriter, r *http.Request) {
	vs, err := h.store.Versions(r.PathValue("vault"), r.PathValue("id"))
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, versionsResponse{Versions: vs})
}

// changes devuelve los cambios de un vault desde un seq dado.
func (h *handler) changes(w http.ResponseWriter, r *http.Request) {
	since, ok := intParam(r, "since", 0)
	if !ok || since < 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "since debe ser un entero ≥ 0")
		return
	}
	limit, ok := intParam(r, "limit", 500)
	if !ok || limit < 1 || limit > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_request", "limit debe ser un entero entre 1 y 1000")
		return
	}

	page, err := h.store.Changes(r.PathValue("vault"), since, int(limit))
	if err != nil {
		writeStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, page)
}

// intParam lee un parámetro entero de la query. ok es false si no es numérico.
func intParam(r *http.Request, name string, def int64) (int64, bool) {
	values, present := r.URL.Query()[name]
	if !present {
		return def, true
	}
	n, err := strconv.ParseInt(values[0], 10, 64)
	if err != nil {
		return 0, false
	}
	return n, true
}
