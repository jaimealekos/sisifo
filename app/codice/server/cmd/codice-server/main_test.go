package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// TestFirstLabel cubre nombres con y sin dominio.
func TestFirstLabel(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{"con dominio", "movil-de-usuario.tailnet.ts.net", "movil-de-usuario"},
		{"sin dominio", "movil-de-usuario", "movil-de-usuario"},
		{"vacío", "", ""},
		{"dominio al inicio", ".tailnet.ts.net", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := firstLabel(tc.in); got != tc.want {
				t.Fatalf("firstLabel(%q) = %q, se esperaba %q", tc.in, got, tc.want)
			}
		})
	}
}

// TestRedirectToHTTPS comprueba que se redirige al nombre del nodo, no al host
// de la petición, conservando ruta y query.
func TestRedirectToHTTPS(t *testing.T) {
	cases := []struct {
		name string
		url  string
		want string
	}{
		{"raíz", "http://codice/", "https://codice/"},
		{"ruta y query", "http://codice/api/v1/vaults?x=1", "https://codice/api/v1/vaults?x=1"},
		{"host distinto", "http://otro-host/nota", "https://codice/nota"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, tc.url, nil)
			rec := httptest.NewRecorder()
			redirectToHTTPS("codice")(rec, req)
			if rec.Code != http.StatusMovedPermanently {
				t.Fatalf("estado = %d, se esperaba %d", rec.Code, http.StatusMovedPermanently)
			}
			if got := rec.Header().Get("Location"); got != tc.want {
				t.Fatalf("Location = %q, se esperaba %q", got, tc.want)
			}
		})
	}
}
