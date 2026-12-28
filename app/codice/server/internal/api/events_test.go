package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/jaimealekos/codice/server/internal/store"
)

// newInjectedServer arranca la API dejando retocar el handler antes de servir.
func newInjectedServer(t *testing.T, opts Options, prepare func(*handler)) (*store.Store, *httptest.Server) {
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
	h := newHandler(st, opts)
	prepare(h)
	srv := httptest.NewServer(h.routes())
	t.Cleanup(srv.Close)
	return st, srv
}

// waitFor espera hasta 2 s a que se cumpla una condición.
func waitFor(cond func() bool) bool {
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if cond() {
			return true
		}
		time.Sleep(5 * time.Millisecond)
	}
	return cond()
}

// wsURL convierte la URL http de httptest en una URL ws.
func wsURL(base, path string) string {
	return "ws" + strings.TrimPrefix(base, "http") + path
}

// readHead lee el siguiente mensaje y exige que sea un aviso head.
func readHead(t *testing.T, conn *websocket.Conn) int64 {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_, data, err := conn.Read(ctx)
	if err != nil {
		t.Fatalf("leer websocket: %v", err)
	}
	var msg headMessage
	if err := json.Unmarshal(data, &msg); err != nil {
		t.Fatalf("decode head: %v", err)
	}
	if msg.Type != "head" {
		t.Fatalf("tipo = %q, quiero head", msg.Type)
	}
	return msg.Seq
}

func dialEvents(t *testing.T, base, path string, header http.Header) (*websocket.Conn, *http.Response, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	return websocket.Dial(ctx, wsURL(base, path), &websocket.DialOptions{HTTPHeader: header})
}

func TestWebSocketHead(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "v")

	conn, _, err := dialEvents(t, srv.URL, "/api/v1/vaults/v/events",
		http.Header{"X-Codice-Device": []string{testDevice}})
	if err != nil {
		t.Fatalf("conectar: %v", err)
	}
	defer conn.Close(websocket.StatusNormalClosure, "")

	if seq := readHead(t, conn); seq != 0 {
		t.Fatalf("head inicial = %d, quiero 0", seq)
	}

	content := []byte("evento")
	hash := mustPutBlob(t, srv, content, http.StatusCreated)
	resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA,
		fileBody(opA, "a.md", hash, int64(len(content)), 0, 1), testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("PUT file: %d %s", resp.StatusCode, data)
	}

	if seq := readHead(t, conn); seq != 1 {
		t.Fatalf("head tras PUT = %d, quiero 1", seq)
	}
}

// TestWebSocketClosesOnVaultDelete: borrar el vault cierra sus WebSocket.
func TestWebSocketClosesOnVaultDelete(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "v")

	conn, _, err := dialEvents(t, srv.URL, "/api/v1/vaults/v/events",
		http.Header{"X-Codice-Device": []string{testDevice}})
	if err != nil {
		t.Fatalf("conectar: %v", err)
	}
	defer conn.CloseNow()

	if seq := readHead(t, conn); seq != 0 {
		t.Fatalf("head inicial = %d, quiero 0", seq)
	}

	resp, data := doJSON(t, http.MethodDelete, srv.URL+"/api/v1/vaults/v", nil, testDevice)
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("DELETE vault: %d %s", resp.StatusCode, data)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if _, _, err := conn.Read(ctx); err == nil {
		t.Fatal("el WebSocket siguió abierto tras borrar el vault")
	}
}

func TestWebSocketVaultNotFound(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})

	conn, resp, err := dialEvents(t, srv.URL, "/api/v1/vaults/nope/events",
		http.Header{"X-Codice-Device": []string{testDevice}})
	if err == nil {
		conn.Close(websocket.StatusNormalClosure, "")
		t.Fatal("esperaba rechazo para un vault inexistente")
	}
	if resp == nil || resp.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %v, quiero 404", resp)
	}
}

func TestWebSocketDeviceQuery(t *testing.T) {
	_, srv := newTestServer(t, Options{Mode: "dev", Identify: DevIdentify})
	mustCreateVault(t, srv, "v")

	conn, _, err := dialEvents(t, srv.URL, "/api/v1/vaults/v/events?device=tablet", nil)
	if err != nil {
		t.Fatalf("conectar con ?device=: %v", err)
	}
	defer conn.Close(websocket.StatusNormalClosure, "")
	if seq := readHead(t, conn); seq != 0 {
		t.Fatalf("head inicial = %d, quiero 0", seq)
	}
}

func TestWebSocketCancelsSubscription(t *testing.T) {
	var mu sync.Mutex
	active := 0

	_, srv := newInjectedServer(t, Options{Mode: "dev"}, func(h *handler) {
		h.subscribe = func(vault string) (<-chan int64, func()) {
			ch, cancel := h.store.Subscribe(vault)
			mu.Lock()
			active++
			mu.Unlock()
			return ch, func() {
				cancel()
				mu.Lock()
				active--
				mu.Unlock()
			}
		}
	})
	mustCreateVault(t, srv, "v")

	conn, _, err := dialEvents(t, srv.URL, "/api/v1/vaults/v/events",
		http.Header{"X-Codice-Device": []string{testDevice}})
	if err != nil {
		t.Fatalf("conectar: %v", err)
	}

	if !waitFor(func() bool {
		mu.Lock()
		defer mu.Unlock()
		return active == 1
	}) {
		t.Fatal("la suscripción no llegó a registrarse")
	}

	conn.Close(websocket.StatusNormalClosure, "")

	if !waitFor(func() bool {
		mu.Lock()
		defer mu.Unlock()
		return active == 0
	}) {
		t.Fatal("la suscripción no se canceló al cerrar el cliente")
	}
}

func TestWebSocketPing(t *testing.T) {
	interval := 20 * time.Millisecond
	_, srv := newInjectedServer(t, Options{Mode: "dev"}, func(h *handler) {
		h.pingInterval = interval
		h.pingTimeout = 100 * time.Millisecond
	})
	mustCreateVault(t, srv, "v")

	conn, _, err := dialEvents(t, srv.URL, "/api/v1/vaults/v/events",
		http.Header{"X-Codice-Device": []string{testDevice}})
	if err != nil {
		t.Fatalf("conectar: %v", err)
	}
	defer conn.Close(websocket.StatusNormalClosure, "")

	msgs := make(chan int64, 4)
	errc := make(chan error, 1)
	go func() {
		for {
			_, data, err := conn.Read(context.Background())
			if err != nil {
				errc <- err
				return
			}
			var msg headMessage
			if err := json.Unmarshal(data, &msg); err != nil {
				errc <- err
				return
			}
			msgs <- msg.Seq
			if msg.Seq == 1 {
				return // deja de leer para que el cierre no se solape con Read
			}
		}
	}()

	select {
	case seq := <-msgs:
		if seq != 0 {
			t.Fatalf("head inicial = %d, quiero 0", seq)
		}
	case err := <-errc:
		t.Fatalf("websocket cerrado: %v", err)
	case <-time.After(2 * time.Second):
		t.Fatal("no llegó el head inicial")
	}

	// Varios ciclos de ping: el lector responde los pong.
	time.Sleep(3 * interval)

	content := []byte("ping")
	hash := mustPutBlob(t, srv, content, http.StatusCreated)
	resp, data := doJSON(t, http.MethodPut, srv.URL+"/api/v1/vaults/v/files/"+idA,
		fileBody(opA, "a.md", hash, int64(len(content)), 0, 1), testDevice)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("PUT file: %d %s", resp.StatusCode, data)
	}

	select {
	case seq := <-msgs:
		if seq != 1 {
			t.Fatalf("head tras PUT = %d, quiero 1", seq)
		}
	case err := <-errc:
		t.Fatalf("la conexión murió durante el ping: %v", err)
	case <-time.After(2 * time.Second):
		t.Fatal("no llegó el head tras el PUT")
	}
}
