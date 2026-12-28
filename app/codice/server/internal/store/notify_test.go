package store

import (
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"
)

// TestSubscribe recibe el seq tras un Put y deja de recibir al cancelar.
func TestSubscribe(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h := seedBlob(t, s, "uno")

	ch, cancel := s.Subscribe("v")
	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

	select {
	case seq := <-ch:
		if seq != 1 {
			t.Errorf("seq recibido = %d, se esperaba 1", seq)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no llegó el aviso del Put")
	}

	cancel()
	mustPut(t, s, "v", PutRequest{OpID: op2, ID: id2, Path: "b.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

	select {
	case _, ok := <-ch:
		if ok {
			t.Errorf("el canal siguió recibiendo tras cancelar")
		}
	case <-time.After(100 * time.Millisecond):
		t.Error("el canal no se cerró tras cancelar")
	}
}

// TestSubscribeKeepsLatest: con búfer 1 sin leer, el canal guarda el último seq
// y el escritor nunca se bloquea.
func TestSubscribeKeepsLatest(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h := seedBlob(t, s, "uno")
	ch, cancel := s.Subscribe("v")
	defer cancel()

	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})
	mustPut(t, s, "v", PutRequest{OpID: op2, ID: id2, Path: "b.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

	select {
	case seq := <-ch:
		if seq != 2 {
			t.Errorf("seq recibido = %d, se esperaba el último (2)", seq)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no llegó el aviso")
	}
}

// TestConcurrentPuts crea 20 ficheros a la vez y comprueba que los seq son
// 1..20 sin huecos ni duplicados.
func TestConcurrentPuts(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h := seedBlob(t, s, "uno")

	const n = 20
	errs := make(chan error, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			req := PutRequest{
				OpID: fmt.Sprintf("%08d-0000-4000-8000-000000000001", i),
				ID:   fmt.Sprintf("%08d-0000-4000-8000-000000000000", i),
				Path: fmt.Sprintf("f%02d.md", i),
				Hash: h, Device: device, BaseVersion: 0, Size: 3,
			}
			if _, err := s.Put("v", req); err != nil {
				errs <- err
			}
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("Put concurrente: %v", err)
	}

	page, err := s.Changes("v", 0, 1000)
	if err != nil {
		t.Fatalf("Changes: %v", err)
	}
	if len(page.Changes) != n {
		t.Fatalf("Changes = %d ficheros, se esperaban %d", len(page.Changes), n)
	}
	seen := map[int64]bool{}
	for _, f := range page.Changes {
		if f.Seq < 1 || f.Seq > n || seen[f.Seq] {
			t.Fatalf("seq inválido o duplicado: %d", f.Seq)
		}
		seen[f.Seq] = true
	}
}

// TestConcurrentSameFileConflict: varios Put a la vez sobre el mismo id con la
// misma base_version; exactamente uno gana y el resto da VersionConflict.
func TestConcurrentSameFileConflict(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h1 := seedBlob(t, s, "uno")
	h2 := seedBlob(t, s, "dos")
	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h1, Device: device, BaseVersion: 0, Size: 3})

	const n = 10
	var mu sync.Mutex
	var wins, conflicts int
	errs := make(chan error, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, err := s.Put("v", PutRequest{
				OpID: fmt.Sprintf("%08d-0000-4000-8000-000000000002", i),
				ID:   id1, Path: "a.md", Hash: h2, Device: device, BaseVersion: 1, Size: 3,
			})
			mu.Lock()
			defer mu.Unlock()
			var ce *ConflictError
			switch {
			case err == nil:
				wins++
			case errors.As(err, &ce) && ce.Kind == VersionConflict:
				conflicts++
			default:
				errs <- err
			}
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("Put concurrente = %v", err)
	}
	if wins != 1 || conflicts != n-1 {
		t.Errorf("wins=%d conflicts=%d, se esperaban 1 y %d", wins, conflicts, n-1)
	}
}
