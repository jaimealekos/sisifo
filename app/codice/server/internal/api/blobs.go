package api

import (
	"io"
	"log"
	"net/http"
	"strconv"
)

// headBlob responde si un blob existe, con su tamaño.
func (h *handler) headBlob(w http.ResponseWriter, r *http.Request) {
	ok, size, err := h.store.HasBlob(r.PathValue("hash"))
	if err != nil {
		writeStoreError(w, err)
		return
	}
	if !ok {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	w.WriteHeader(http.StatusOK)
}

// getBlob devuelve los bytes de un blob.
func (h *handler) getBlob(w http.ResponseWriter, r *http.Request) {
	body, size, err := h.store.OpenBlob(r.PathValue("hash"))
	if err != nil {
		writeStoreError(w, err)
		return
	}
	defer body.Close()

	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	w.WriteHeader(http.StatusOK)
	if _, err := io.Copy(w, body); err != nil {
		log.Printf("api: enviar blob: %v", err)
	}
}

// putBlob guarda los bytes de un blob. 201 si se creó, 200 si ya existía.
func (h *handler) putBlob(w http.ResponseWriter, r *http.Request) {
	created, err := h.store.PutBlob(r.PathValue("hash"), r.Body, h.maxBlob)
	if err != nil {
		writeStoreError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if created {
		w.WriteHeader(http.StatusCreated)
		return
	}
	w.WriteHeader(http.StatusOK)
}
