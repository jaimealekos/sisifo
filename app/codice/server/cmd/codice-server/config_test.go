package main

import (
	"reflect"
	"testing"
)

// env construye un getenv inyectable a partir de un mapa; las claves ausentes
// devuelven cadena vacía, igual que os.Getenv.
func env(values map[string]string) func(string) string {
	return func(name string) string { return values[name] }
}

// TestLoadConfigDefaults cubre el entorno vacío salvo los usuarios autorizados:
// todo por defecto y modo tsnet.
func TestLoadConfigDefaults(t *testing.T) {
	cfg, err := LoadConfig(env(map[string]string{
		"CODICE_ALLOWED_USERS": "usuario@example.com",
	}))
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	want := Config{
		Mode:         "tsnet",
		DataDir:      "./data",
		Hostname:     "codice",
		DevAddr:      "127.0.0.1:8787",
		StaticDir:    "",
		MaxBlobBytes: 536870912,
		AllowedUsers: []string{"usuario@example.com"},
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Fatalf("config inesperada:\n got %+v\nwant %+v", cfg, want)
	}
}

// TestLoadConfigDevWithoutUsers comprueba que dev no exige usuarios.
func TestLoadConfigDevWithoutUsers(t *testing.T) {
	cfg, err := LoadConfig(env(map[string]string{"CODICE_MODE": "dev"}))
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	if cfg.Mode != "dev" {
		t.Fatalf("Mode = %q, se esperaba dev", cfg.Mode)
	}
	if len(cfg.AllowedUsers) != 0 {
		t.Fatalf("AllowedUsers = %v, se esperaba vacío", cfg.AllowedUsers)
	}
}

// TestLoadConfigAllowedUsers recorta espacios y descarta entradas vacías.
func TestLoadConfigAllowedUsers(t *testing.T) {
	cfg, err := LoadConfig(env(map[string]string{
		"CODICE_ALLOWED_USERS": " a@x.com , ,b@y.com ",
	}))
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	want := []string{"a@x.com", "b@y.com"}
	if !reflect.DeepEqual(cfg.AllowedUsers, want) {
		t.Fatalf("AllowedUsers = %v, se esperaba %v", cfg.AllowedUsers, want)
	}
}

// TestLoadConfigCustomValues comprueba valores válidos distintos de los de
// por defecto.
func TestLoadConfigCustomValues(t *testing.T) {
	cfg, err := LoadConfig(env(map[string]string{
		"CODICE_MODE":           "tsnet",
		"CODICE_DATA":           "D:/codice-data",
		"CODICE_HOSTNAME":       "nas",
		"CODICE_DEV_ADDR":       "localhost:9999",
		"CODICE_STATIC":         "D:/pwa",
		"CODICE_MAX_BLOB_BYTES": "1024",
		"CODICE_ALLOWED_USERS":  "usuario@example.com",
	}))
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	if cfg.MaxBlobBytes != 1024 || cfg.Hostname != "nas" || cfg.StaticDir != "D:/pwa" {
		t.Fatalf("config inesperada: %+v", cfg)
	}
	if cfg.DevAddr != "localhost:9999" {
		t.Fatalf("DevAddr = %q, se esperaba localhost:9999", cfg.DevAddr)
	}
}

// TestLoadConfigDevAddrLocal acepta las direcciones locales y rechaza las que
// exponen el servidor dev a la red.
func TestLoadConfigDevAddrLocal(t *testing.T) {
	valid := []string{"127.0.0.1:8787", "[::1]:8787", "localhost:8787"}
	for _, addr := range valid {
		t.Run("válida "+addr, func(t *testing.T) {
			cfg, err := LoadConfig(env(map[string]string{
				"CODICE_MODE":     "dev",
				"CODICE_DEV_ADDR": addr,
			}))
			if err != nil {
				t.Fatalf("LoadConfig(%q): %v", addr, err)
			}
			if cfg.DevAddr != addr {
				t.Fatalf("DevAddr = %q, se esperaba %q", cfg.DevAddr, addr)
			}
		})
	}

	invalid := []string{"0.0.0.0:8787", "192.168.1.10:8787", "codice:8787", "8787"}
	for _, addr := range invalid {
		t.Run("inválida "+addr, func(t *testing.T) {
			if _, err := LoadConfig(env(map[string]string{
				"CODICE_MODE":     "dev",
				"CODICE_DEV_ADDR": addr,
			})); err == nil {
				t.Fatalf("LoadConfig(%q): se esperaba error", addr)
			}
		})
	}
}

// TestSplitAllowedUsers cubre el recorte y el descarte de entradas vacías.
func TestSplitAllowedUsers(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want []string
	}{
		{"vacío", "", nil},
		{"solo comas", " , , ", nil},
		{"uno", "a@x.com", []string{"a@x.com"}},
		{"espacios y vacíos", " a@x.com , ,b@y.com ", []string{"a@x.com", "b@y.com"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := splitAllowedUsers(tc.raw)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("splitAllowedUsers(%q) = %v, se esperaba %v", tc.raw, got, tc.want)
			}
		})
	}
}

// TestLoadConfigErrors cubre los rechazos del contrato.
func TestLoadConfigErrors(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
	}{
		{"modo desconocido", map[string]string{"CODICE_MODE": "otro", "CODICE_ALLOWED_USERS": "a@x.com"}},
		{"max blob no entero", map[string]string{"CODICE_ALLOWED_USERS": "a@x.com", "CODICE_MAX_BLOB_BYTES": "abc"}},
		{"max blob cero", map[string]string{"CODICE_ALLOWED_USERS": "a@x.com", "CODICE_MAX_BLOB_BYTES": "0"}},
		{"max blob negativo", map[string]string{"CODICE_ALLOWED_USERS": "a@x.com", "CODICE_MAX_BLOB_BYTES": "-5"}},
		{"tsnet sin usuarios", map[string]string{}},
		{"dev expuesto", map[string]string{"CODICE_MODE": "dev", "CODICE_DEV_ADDR": "0.0.0.0:8787"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := LoadConfig(env(tc.env)); err == nil {
				t.Fatalf("se esperaba error de configuración")
			}
		})
	}
}
