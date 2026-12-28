// Command codice-server arranca el servidor de Codice en modo tsnet (tailnet)
// o dev (local), según docs/ARQUITECTURA.md y el contrato.
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"tailscale.com/client/local"
	"tailscale.com/tsnet"

	"github.com/jaimealekos/codice/server/internal/api"
	"github.com/jaimealekos/codice/server/internal/store"
)

// shutdownTimeout es lo que se espera a que terminen las peticiones en curso.
const shutdownTimeout = 10 * time.Second

// Direcciones de escucha dentro de la tailnet.
const (
	tsnetHTTPSAddr = ":443"
	tsnetHTTPAddr  = ":80"
)

func main() {
	log.SetPrefix("codice: ")
	log.SetFlags(log.LstdFlags)

	cfg, err := LoadConfig(os.Getenv)
	if err != nil {
		fmt.Fprintf(os.Stderr, "codice: configuración inválida: %v\n", err)
		os.Exit(2)
	}
	if err := run(cfg); err != nil {
		fmt.Fprintf(os.Stderr, "codice: %v\n", err)
		os.Exit(1)
	}
}

// run abre el almacén, regenera las copias legibles y arranca el servidor en el
// modo indicado hasta recibir una señal de apagado.
func run(cfg Config) error {
	// La señal se captura antes de arrancar para que un Ctrl-C durante la
	// espera de tsnet (Up) también provoque un apagado ordenado.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	st, err := store.Open(cfg.DataDir)
	if err != nil {
		return fmt.Errorf("abrir el almacén en %s: %w", cfg.DataDir, err)
	}
	defer st.Close()

	rebuildMirrors(st)

	switch cfg.Mode {
	case modeDev:
		return runDev(ctx, cfg, st)
	case modeTSNet:
		return runTSNet(ctx, cfg, st)
	default:
		return fmt.Errorf("modo desconocido %q", cfg.Mode)
	}
}

// rebuildMirrors regenera la copia legible de cada vault. Un fallo se registra
// pero no impide el arranque.
func rebuildMirrors(st *store.Store) {
	vaults, err := st.ListVaults()
	if err != nil {
		log.Printf("no se pudo listar los vaults: %v", err)
		return
	}
	for _, v := range vaults {
		if err := st.RebuildMirror(v.Name); err != nil {
			log.Printf("no se pudo regenerar la copia legible del vault %q: %v", v.Name, err)
		}
	}
}

// runDev sirve la API en la dirección local indicada.
func runDev(ctx context.Context, cfg Config, st *store.Store) error {
	srv := &http.Server{
		Addr: cfg.DevAddr,
		Handler: api.New(st, api.Options{
			Identify:     api.DevIdentify,
			Mode:         modeDev,
			MaxBlobBytes: cfg.MaxBlobBytes,
			Static:       cfg.StaticDir,
		}),
	}
	log.Printf("servidor en modo dev escuchando en http://%s (datos en %s)", cfg.DevAddr, cfg.DataDir)

	errc := make(chan error, 1)
	go func() {
		err := srv.ListenAndServe()
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			errc <- fmt.Errorf("servidor dev: %w", err)
			return
		}
		errc <- nil
	}()

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
		log.Printf("apagando el servidor")
		shutdownServers(shutdownTimeout, srv)
		return <-errc
	}
}

// runTSNet entra en la tailnet con tsnet y sirve TLS en :443 más una
// redirección HTTP en :80.
func runTSNet(ctx context.Context, cfg Config, st *store.Store) error {
	srv := &tsnet.Server{
		Hostname: cfg.Hostname,
		Dir:      filepath.Join(cfg.DataDir, "tsnet"),
	}
	defer srv.Close()

	lc, err := srv.LocalClient()
	if err != nil {
		return fmt.Errorf("obtener el cliente local de Tailscale: %w", err)
	}

	https := &http.Server{Handler: api.New(st, api.Options{
		Identify:     tsnetIdentify(lc, cfg.AllowedUsers),
		Mode:         modeTSNet,
		MaxBlobBytes: cfg.MaxBlobBytes,
		Static:       cfg.StaticDir,
	})}

	lnHTTPS, err := srv.ListenTLS("tcp", tsnetHTTPSAddr)
	if err != nil {
		return fmt.Errorf("escuchar TLS en %s dentro de la tailnet: %w", tsnetHTTPSAddr, err)
	}
	// El certificado solo vale para el nombre completo (codice.<tailnet>.ts.net),
	// así que la redirección y el log deben usar ese nombre, no el corto.
	domains := srv.CertDomains()
	if len(domains) == 0 {
		return fmt.Errorf("tsnet no devolvió ningún dominio para el certificado TLS de %q", cfg.Hostname)
	}
	fullName := domains[0]

	lnHTTP, err := srv.Listen("tcp", tsnetHTTPAddr)
	if err != nil {
		return fmt.Errorf("escuchar HTTP en %s dentro de la tailnet: %w", tsnetHTTPAddr, err)
	}
	redirect := &http.Server{Handler: http.HandlerFunc(redirectToHTTPS(fullName))}

	log.Printf("servidor en modo tsnet como %s, en https://%s (datos en %s)", cfg.Hostname, fullName, cfg.DataDir)

	errc := make(chan error, 2)
	go func() { errc <- serveHTTP(https, lnHTTPS, "HTTPS") }()
	go func() { errc <- serveHTTP(redirect, lnHTTP, "HTTP de redirección") }()

	select {
	case err := <-errc:
		shutdownServers(shutdownTimeout, https, redirect)
		return err
	case <-ctx.Done():
		log.Printf("apagando el servidor")
		shutdownServers(shutdownTimeout, https, redirect)
		return <-errc
	}
}

// tsnetIdentify resuelve la identidad de cada petición con WhoIs y comprueba
// que el login esté en la lista de autorizados.
func tsnetIdentify(lc *local.Client, allowed []string) api.Identify {
	authorized := make(map[string]struct{}, len(allowed))
	for _, user := range allowed {
		authorized[user] = struct{}{}
	}
	return func(r *http.Request) (api.Identity, error) {
		who, err := lc.WhoIs(r.Context(), r.RemoteAddr)
		if err != nil {
			return api.Identity{}, fmt.Errorf("resolver la identidad de %s: %w", r.RemoteAddr, err)
		}
		user := who.UserProfile.LoginName
		if _, ok := authorized[user]; !ok {
			return api.Identity{}, api.ErrForbidden
		}
		return api.Identity{User: user, Device: firstLabel(who.Node.ComputedName)}, nil
	}
}

// firstLabel devuelve la primera etiqueta de un nombre DNS.
func firstLabel(name string) string {
	if i := strings.IndexByte(name, '.'); i >= 0 {
		return name[:i]
	}
	return name
}

// redirectToHTTPS devuelve un manejador que manda a HTTPS el nombre del nodo,
// conservando ruta y query.
func redirectToHTTPS(hostname string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "https://"+hostname+r.URL.RequestURI(), http.StatusMovedPermanently)
	}
}

// serveHTTP sirve en el listener indicado hasta que el servidor se apaga.
func serveHTTP(srv *http.Server, ln net.Listener, name string) error {
	if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("servidor %s: %w", name, err)
	}
	return nil
}

// shutdownServers apaga los servidores con el tiempo límite indicado. No cierra
// los WebSockets abiertos (requeriría tocar internal/api); el cierre del
// almacén (st.Close) ocurre después, al volver de run.
func shutdownServers(timeout time.Duration, servers ...*http.Server) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	for _, srv := range servers {
		if err := srv.Shutdown(ctx); err != nil {
			log.Printf("apagado del servidor: %v", err)
		}
	}
}
