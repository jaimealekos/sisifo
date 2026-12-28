package main

import (
	"fmt"
	"net"
	"strconv"
	"strings"
)

// Modos de arranque del servidor.
const (
	modeTSNet = "tsnet"
	modeDev   = "dev"
)

// Valores por defecto de la configuración del servidor (docs/ARQUITECTURA.md,
// sección Integración).
const (
	defaultMode         = modeTSNet
	defaultDataDir      = "./data"
	defaultHostname     = "codice"
	defaultDevAddr      = "127.0.0.1:8787"
	defaultStaticDir    = ""
	defaultMaxBlobBytes = int64(536870912)
)

// Config es la configuración del servidor leída del entorno.
type Config struct {
	Mode         string // "tsnet" | "dev"
	DataDir      string
	Hostname     string
	DevAddr      string
	StaticDir    string
	MaxBlobBytes int64
	AllowedUsers []string // logins, sin espacios alrededor, sin vacíos
}

// LoadConfig lee las variables de ARQUITECTURA.md (sección Integración) con un
// getenv inyectable (os.Getenv en producción).
func LoadConfig(getenv func(string) string) (Config, error) {
	cfg := Config{
		Mode:      envOr(getenv, "CODICE_MODE", defaultMode),
		DataDir:   envOr(getenv, "CODICE_DATA", defaultDataDir),
		Hostname:  envOr(getenv, "CODICE_HOSTNAME", defaultHostname),
		DevAddr:   envOr(getenv, "CODICE_DEV_ADDR", defaultDevAddr),
		StaticDir: envOr(getenv, "CODICE_STATIC", defaultStaticDir),
	}
	if cfg.Mode != modeTSNet && cfg.Mode != modeDev {
		return Config{}, fmt.Errorf("CODICE_MODE debe ser tsnet o dev")
	}

	rawMax := envOr(getenv, "CODICE_MAX_BLOB_BYTES", strconv.FormatInt(defaultMaxBlobBytes, 10))
	maxBlob, err := strconv.ParseInt(rawMax, 10, 64)
	if err != nil || maxBlob <= 0 {
		return Config{}, fmt.Errorf("CODICE_MAX_BLOB_BYTES debe ser un entero mayor que 0")
	}
	cfg.MaxBlobBytes = maxBlob

	if cfg.Mode == modeDev && !isLocalHost(cfg.DevAddr) {
		return Config{}, fmt.Errorf("en modo dev CODICE_DEV_ADDR solo puede escuchar en 127.0.0.1, ::1 o localhost: dev no autentica a los clientes y por eso no debe quedar expuesto en la red")
	}

	cfg.AllowedUsers = splitAllowedUsers(getenv("CODICE_ALLOWED_USERS"))
	if cfg.Mode == modeTSNet && len(cfg.AllowedUsers) == 0 {
		return Config{}, fmt.Errorf("en modo tsnet hay que indicar CODICE_ALLOWED_USERS con los logins de Tailscale autorizados, separados por comas")
	}
	return cfg, nil
}

// isLocalHost indica si la dirección de escucha apunta solo a la máquina local.
func isLocalHost(addr string) bool {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return false
	}
	switch host {
	case "127.0.0.1", "::1", "localhost":
		return true
	default:
		return false
	}
}

// envOr devuelve el valor de la variable o el valor por defecto si está vacía.
func envOr(getenv func(string) string, name, fallback string) string {
	if v := getenv(name); v != "" {
		return v
	}
	return fallback
}

// splitAllowedUsers separa por comas, recorta espacios y descarta entradas
// vacías.
func splitAllowedUsers(raw string) []string {
	var users []string
	for _, part := range strings.Split(raw, ",") {
		if user := strings.TrimSpace(part); user != "" {
			users = append(users, user)
		}
	}
	return users
}
