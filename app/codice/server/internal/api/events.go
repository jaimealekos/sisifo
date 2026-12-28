package api

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// Intervalos del ping del WebSocket. Los valores efectivos viven en el handler
// para que las pruebas puedan reducirlos.
const (
	pingInterval = 30 * time.Second
	pingTimeout  = 10 * time.Second
)

// headMessage es el aviso que manda el servidor por WebSocket.
type headMessage struct {
	Type string `json:"type"`
	Seq  int64  `json:"seq"`
}

// socketRegistry guarda los WebSocket activos agrupados por vault para poder
// cerrarlos si el vault se borra.
type socketRegistry struct {
	mu    sync.Mutex
	conns map[string]map[*websocket.Conn]struct{}
}

// add registra una conexión para su vault.
func (r *socketRegistry) add(vault string, conn *websocket.Conn) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.conns == nil {
		r.conns = map[string]map[*websocket.Conn]struct{}{}
	}
	if r.conns[vault] == nil {
		r.conns[vault] = map[*websocket.Conn]struct{}{}
	}
	r.conns[vault][conn] = struct{}{}
}

// remove quita una conexión del registro.
func (r *socketRegistry) remove(vault string, conn *websocket.Conn) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if conns, ok := r.conns[vault]; ok {
		delete(conns, conn)
		if len(conns) == 0 {
			delete(r.conns, vault)
		}
	}
}

// closeVault cierra las conexiones suscritas a un vault.
func (r *socketRegistry) closeVault(vault string) {
	r.mu.Lock()
	conns := make([]*websocket.Conn, 0, len(r.conns[vault]))
	for conn := range r.conns[vault] {
		conns = append(conns, conn)
	}
	r.mu.Unlock()
	for _, conn := range conns {
		// Sin handshake: la respuesta del DELETE no debe esperar al cliente.
		conn.CloseNow()
	}
}

// events atiende la suscripción WebSocket a los cambios de un vault.
func (h *handler) events(w http.ResponseWriter, r *http.Request) {
	vault := r.PathValue("vault")

	// El vault debe existir antes de aceptar la conexión.
	page, err := h.store.Changes(vault, 0, 1)
	if err != nil {
		writeStoreError(w, err)
		return
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return // Accept ya ha respondido
	}
	defer conn.CloseNow()

	ctx := conn.CloseRead(r.Context())

	// Registrar antes de avisar para que un DELETE inmediato cierre la conexión.
	h.sockets.add(vault, conn)
	defer h.sockets.remove(vault, conn)

	ch, cancel := h.subscribe(vault)
	defer cancel()

	if err := writeHead(ctx, conn, page.Head); err != nil {
		return
	}

	ticker := time.NewTicker(h.pingInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case seq := <-ch:
			if err := writeHead(ctx, conn, seq); err != nil {
				return
			}
		case <-ticker.C:
			pingCtx, cancelPing := context.WithTimeout(ctx, h.pingTimeout)
			err := conn.Ping(pingCtx)
			cancelPing()
			if err != nil {
				return
			}
		}
	}
}

// writeHead manda un aviso head por el WebSocket.
func writeHead(ctx context.Context, conn *websocket.Conn, seq int64) error {
	data, err := json.Marshal(headMessage{Type: "head", Seq: seq})
	if err != nil {
		return err
	}
	return conn.Write(ctx, websocket.MessageText, data)
}
