package store

import (
	"errors"
	"testing"
)

// TestPutCreate cubre la creación y el avance de seq.
func TestPutCreate(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h := seedBlob(t, s, "uno")

	f := mustPut(t, s, "v", PutRequest{
		OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device,
		BaseVersion: 0, Size: 3, Mtime: 100,
	})
	want := File{ID: id1, Path: "a.md", Version: 1, Hash: h, Size: 3, Mtime: 100, Device: device, Seq: 1}
	if f != want {
		t.Errorf("Put creación = %+v, se esperaba %+v", f, want)
	}

	f2 := mustPut(t, s, "v", PutRequest{
		OpID: op2, ID: id2, Path: "b.md", Hash: h, Device: device,
		BaseVersion: 0, Size: 3, Mtime: 100,
	})
	if f2.Seq != 2 || f2.Version != 1 || f2.Deleted {
		t.Errorf("segunda creación = %+v", f2)
	}

	if _, err := s.Put("v", PutRequest{
		OpID: op3, ID: id3, Path: "c.md", Hash: hashBytes([]byte("nada")), Device: device,
		BaseVersion: 0, Size: 4,
	}); !errors.Is(err, ErrBlobMissing) {
		t.Errorf("Put sin blob = %v, se esperaba ErrBlobMissing", err)
	}
}

// TestPutVersionConflict cubre las reglas de base_version.
func TestPutVersionConflict(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h1 := seedBlob(t, s, "uno")
	h2 := seedBlob(t, s, "dos")

	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h1, Device: device, BaseVersion: 0, Size: 3})
	f := mustPut(t, s, "v", PutRequest{OpID: op2, ID: id1, Path: "a.md", Hash: h2, Device: device, BaseVersion: 1, Size: 3})
	if f.Version != 2 || f.Seq != 2 {
		t.Fatalf("modificación = %+v", f)
	}

	_, err := s.Put("v", PutRequest{OpID: op3, ID: id1, Path: "a.md", Hash: h2, Device: device, BaseVersion: 1, Size: 3})
	var ce *ConflictError
	if !errors.As(err, &ce) || ce.Kind != VersionConflict || ce.Current.Version != 2 {
		t.Errorf("base antigua = %v, se esperaba VersionConflict con Current.Version=2", err)
	}

	_, err = s.Put("v", PutRequest{OpID: op4, ID: id1, Path: "a.md", Hash: h2, Device: device, BaseVersion: 0, Size: 3})
	if !errors.As(err, &ce) || ce.Kind != VersionConflict {
		t.Errorf("base 0 sobre id existente = %v, se esperaba VersionConflict", err)
	}

	_, err = s.Put("v", PutRequest{OpID: op3, ID: id3, Path: "z.md", Hash: h1, Device: device, BaseVersion: 1, Size: 3})
	if !errors.Is(err, ErrFileNotFound) {
		t.Errorf("base != 0 sobre id inexistente = %v, se esperaba ErrFileNotFound", err)
	}
}

// TestPutPathConflict cubre la unicidad de ruta (con paths.Key), las lápidas y
// la resurrección sobre una ruta ocupada.
func TestPutPathConflict(t *testing.T) {
	t.Run("existente_mayusculas", func(t *testing.T) {
		s := newStore(t)
		mustCreate(t, s, "v")
		h := seedBlob(t, s, "uno")
		mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "Nota.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

		_, err := s.Put("v", PutRequest{OpID: op2, ID: id2, Path: "nota.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})
		var ce *ConflictError
		if !errors.As(err, &ce) || ce.Kind != PathConflict || ce.Current.ID != id1 {
			t.Fatalf("ruta ocupada = %v, se esperaba PathConflict con el otro fichero", err)
		}
	})

	// Caso inverso: la existente está en minúsculas y se intenta la mayúscula.
	t.Run("existente_minusculas", func(t *testing.T) {
		s := newStore(t)
		mustCreate(t, s, "v")
		h := seedBlob(t, s, "uno")
		mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "nota.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

		_, err := s.Put("v", PutRequest{OpID: op2, ID: id2, Path: "Nota.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})
		var ce *ConflictError
		if !errors.As(err, &ce) || ce.Kind != PathConflict || ce.Current.ID != id1 {
			t.Fatalf("ruta ocupada = %v, se esperaba PathConflict con el otro fichero", err)
		}
	})

	// La clave también distingue mayúsculas en segmentos intermedios.
	t.Run("carpetas", func(t *testing.T) {
		s := newStore(t)
		mustCreate(t, s, "v")
		h := seedBlob(t, s, "uno")
		mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "A/B.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

		_, err := s.Put("v", PutRequest{OpID: op2, ID: id2, Path: "a/b.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})
		var ce *ConflictError
		if !errors.As(err, &ce) || ce.Kind != PathConflict || ce.Current.ID != id1 {
			t.Fatalf("ruta ocupada = %v, se esperaba PathConflict con el otro fichero", err)
		}
	})

	t.Run("mismo_fichero_cambia_mayusculas", func(t *testing.T) {
		s := newStore(t)
		mustCreate(t, s, "v")
		h := seedBlob(t, s, "uno")
		mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "Nota.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

		f := mustPut(t, s, "v", PutRequest{OpID: op2, ID: id1, Path: "nota.md", Hash: h, Device: device, BaseVersion: 1, Size: 3})
		if f.Path != "nota.md" || f.Version != 2 {
			t.Errorf("renombrado de mayúsculas = %+v", f)
		}
	})

	t.Run("lapida_no_ocupa", func(t *testing.T) {
		s := newStore(t)
		mustCreate(t, s, "v")
		h := seedBlob(t, s, "uno")
		mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "otra.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})
		if _, err := s.Delete("v", DeleteRequest{OpID: op2, ID: id1, Device: device, BaseVersion: 1}); err != nil {
			t.Fatalf("Delete: %v", err)
		}
		if _, err := s.Put("v", PutRequest{OpID: op3, ID: id2, Path: "otra.md", Hash: h, Device: device, BaseVersion: 0, Size: 3}); err != nil {
			t.Errorf("crear sobre lápida = %v, se esperaba éxito", err)
		}
	})

	// Resucitar una lápida en una ruta ocupada por otro fichero vivo es conflicto.
	t.Run("resurreccion_ruta_ocupada", func(t *testing.T) {
		s := newStore(t)
		mustCreate(t, s, "v")
		h := seedBlob(t, s, "uno")
		mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "p.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})
		if _, err := s.Delete("v", DeleteRequest{OpID: op2, ID: id1, Device: device, BaseVersion: 1}); err != nil {
			t.Fatalf("Delete: %v", err)
		}
		mustPut(t, s, "v", PutRequest{OpID: op3, ID: id2, Path: "p.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

		_, err := s.Put("v", PutRequest{OpID: op4, ID: id1, Path: "p.md", Hash: h, Device: device, BaseVersion: 2, Size: 3})
		var ce *ConflictError
		if !errors.As(err, &ce) || ce.Kind != PathConflict || ce.Current.ID != id2 {
			t.Fatalf("resurrección sobre ruta ocupada = %v, se esperaba PathConflict con %s", err, id2)
		}
	})
}

// TestDeleteErrors cubre idempotencia por op_id, fichero inexistente e id inválido.
func TestDeleteErrors(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h := seedBlob(t, s, "uno")
	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

	// Idempotencia: repetir el mismo op_id devuelve la misma respuesta y no
	// avanza seq.
	f1, err := s.Delete("v", DeleteRequest{OpID: op2, ID: id1, Device: device, BaseVersion: 1})
	if err != nil {
		t.Fatalf("Delete: %v", err)
	}
	f2, err := s.Delete("v", DeleteRequest{OpID: op2, ID: id1, Device: device, BaseVersion: 1})
	if err != nil {
		t.Fatalf("Delete repetido: %v", err)
	}
	if f2 != f1 {
		t.Errorf("Delete repetido = %+v, se esperaba %+v", f2, f1)
	}
	list, _ := s.ListVaults()
	if list[0].Seq != 2 {
		t.Errorf("seq tras Delete repetido = %d, se esperaba 2", list[0].Seq)
	}

	if _, err := s.Delete("v", DeleteRequest{OpID: op3, ID: id3, Device: device, BaseVersion: 0}); !errors.Is(err, ErrFileNotFound) {
		t.Errorf("Delete de id inexistente = %v, se esperaba ErrFileNotFound", err)
	}
	if _, err := s.Delete("v", DeleteRequest{OpID: op3, ID: "no-es-uuid", Device: device, BaseVersion: 0}); !errors.Is(err, ErrInvalidID) {
		t.Errorf("Delete con id inválido = %v, se esperaba ErrInvalidID", err)
	}
}

// TestPutIdempotent cubre la repetición de op_id.
func TestPutIdempotent(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h1 := seedBlob(t, s, "uno")
	h2 := seedBlob(t, s, "dos")
	f1 := mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h1, Device: device, BaseVersion: 0, Size: 3})

	f2, err := s.Put("v", PutRequest{OpID: op1, ID: id1, Path: "b.md", Hash: h2, Device: "otro", BaseVersion: 0, Size: 3})
	if err != nil {
		t.Fatalf("Put repetido: %v", err)
	}
	if f2 != f1 {
		t.Errorf("Put repetido = %+v, se esperaba %+v", f2, f1)
	}
	list, err := s.ListVaults()
	if err != nil {
		t.Fatalf("ListVaults: %v", err)
	}
	if list[0].Seq != 1 {
		t.Errorf("seq tras op repetida = %d, se esperaba 1", list[0].Seq)
	}
}

// TestPutNoChanges evita crear versión si nada cambia.
func TestPutNoChanges(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h := seedBlob(t, s, "uno")
	f1 := mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

	f2, err := s.Put("v", PutRequest{OpID: op2, ID: id1, Path: "a.md", Hash: h, Device: "otro", BaseVersion: 1, Size: 3, Mtime: 999})
	if err != nil {
		t.Fatalf("Put sin cambios: %v", err)
	}
	if f2 != f1 {
		t.Errorf("Put sin cambios = %+v, se esperaba %+v", f2, f1)
	}
	list, _ := s.ListVaults()
	if list[0].Seq != 1 {
		t.Errorf("seq sin cambios = %d, se esperaba 1", list[0].Seq)
	}
}

// TestDelete cubre la lápida, la repetición y la resurrección.
func TestDelete(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h := seedBlob(t, s, "uno")
	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: 0, Size: 3, Mtime: 7})

	f, err := s.Delete("v", DeleteRequest{OpID: op2, ID: id1, Device: device, BaseVersion: 1})
	if err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if !f.Deleted || f.Version != 2 || f.Seq != 2 || f.Path != "a.md" || f.Hash != h || f.Size != 3 {
		t.Fatalf("Delete = %+v", f)
	}

	f2, err := s.Delete("v", DeleteRequest{OpID: op3, ID: id1, Device: device, BaseVersion: 2})
	if err != nil || f2 != f {
		t.Errorf("Delete repetido = %+v, %v; se esperaba %+v", f2, err, f)
	}
	list, _ := s.ListVaults()
	if list[0].Seq != 2 {
		t.Errorf("seq tras delete repetido = %d, se esperaba 2", list[0].Seq)
	}

	_, err = s.Delete("v", DeleteRequest{OpID: op4, ID: id1, Device: device, BaseVersion: 1})
	var ce *ConflictError
	if !errors.As(err, &ce) || ce.Kind != VersionConflict {
		t.Errorf("Delete con base antigua = %v, se esperaba VersionConflict", err)
	}

	f3, err := s.Put("v", PutRequest{OpID: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: 2, Size: 3})
	if err != nil {
		t.Fatalf("resurrección: %v", err)
	}
	if f3.Deleted || f3.Version != 3 {
		t.Errorf("resurrección = %+v", f3)
	}
}

// TestChanges cubre paginación, orden y lápidas.
func TestChanges(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h := seedBlob(t, s, "uno")
	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})
	mustPut(t, s, "v", PutRequest{OpID: op2, ID: id2, Path: "b.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})
	mustPut(t, s, "v", PutRequest{OpID: op3, ID: id3, Path: "c.md", Hash: h, Device: device, BaseVersion: 0, Size: 3})

	page, err := s.Changes("v", 0, 500)
	if err != nil {
		t.Fatalf("Changes: %v", err)
	}
	if len(page.Changes) != 3 || page.More || page.Head != 3 || page.Seq != 3 {
		t.Fatalf("Changes completo = %+v", page)
	}
	if page.Changes[0].Path != "a.md" || page.Changes[2].Path != "c.md" {
		t.Errorf("orden de cambios = %+v", page.Changes)
	}

	page, err = s.Changes("v", 0, 2)
	if err != nil {
		t.Fatalf("Changes limit 2: %v", err)
	}
	if len(page.Changes) != 2 || !page.More || page.Seq != 2 {
		t.Fatalf("Changes limit 2 = %+v", page)
	}
	next, err := s.Changes("v", page.Seq, 2)
	if err != nil {
		t.Fatalf("Changes siguiente: %v", err)
	}
	if len(next.Changes) != 1 || next.Changes[0].Path != "c.md" || next.More {
		t.Fatalf("Changes siguiente = %+v", next)
	}

	if _, err := s.Delete("v", DeleteRequest{OpID: op4, ID: id2, Device: device, BaseVersion: 1}); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	all, err := s.Changes("v", 0, 500)
	if err != nil {
		t.Fatalf("Changes con lápida: %v", err)
	}
	var tomb *File
	for i := range all.Changes {
		if all.Changes[i].ID == id2 {
			tomb = &all.Changes[i]
		}
	}
	if tomb == nil || !tomb.Deleted {
		t.Errorf("Changes no incluye la lápida: %+v", all.Changes)
	}

	empty, err := s.Changes("v", 999, 10)
	if err != nil {
		t.Fatalf("Changes vacío: %v", err)
	}
	if empty.Changes == nil || len(empty.Changes) != 0 || empty.Seq != 999 {
		t.Errorf("Changes vacío = %+v", empty)
	}
}

// TestVersions cubre el historial de un fichero.
func TestVersions(t *testing.T) {
	s := newStore(t)
	s.Now = func() int64 { return 1000 }
	mustCreate(t, s, "v")
	h1 := seedBlob(t, s, "uno")
	h2 := seedBlob(t, s, "dos")
	mustPut(t, s, "v", PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h1, Device: device, BaseVersion: 0, Size: 3})
	mustPut(t, s, "v", PutRequest{OpID: op2, ID: id1, Path: "a.md", Hash: h2, Device: device, BaseVersion: 1, Size: 3})

	vs, err := s.Versions("v", id1)
	if err != nil {
		t.Fatalf("Versions: %v", err)
	}
	if len(vs) != 2 || vs[0].Version != 2 || vs[1].Version != 1 {
		t.Fatalf("Versions = %+v", vs)
	}
	if vs[0].CreatedAt != 1000 || vs[1].CreatedAt != 1000 {
		t.Errorf("CreatedAt = %d, %d; se esperaba 1000", vs[0].CreatedAt, vs[1].CreatedAt)
	}

	if _, err := s.Versions("v", id4); !errors.Is(err, ErrFileNotFound) {
		t.Errorf("Versions de id inexistente = %v, se esperaba ErrFileNotFound", err)
	}
}

// TestValidationErrors cubre los formatos inválidos.
func TestValidationErrors(t *testing.T) {
	s := newStore(t)
	mustCreate(t, s, "v")
	h := seedBlob(t, s, "uno")

	bad := PutRequest{OpID: op1, ID: "no-es-uuid", Path: "a.md", Hash: h, Device: device}
	if _, err := s.Put("v", bad); !errors.Is(err, ErrInvalidID) {
		t.Errorf("Put id inválido = %v, se esperaba ErrInvalidID", err)
	}
	badHash := PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, Size: 3}
	badHash.Hash = "ABCD"
	if _, err := s.Put("v", badHash); !errors.Is(err, ErrInvalidHash) {
		t.Errorf("Put hash inválido = %v, se esperaba ErrInvalidHash", err)
	}
	badPath := PutRequest{OpID: op1, ID: id1, Path: "../fuera.md", Hash: h, Device: device, Size: 3}
	if _, err := s.Put("v", badPath); err == nil {
		t.Errorf("Put ruta inválida no devolvió error")
	}
	badReq := PutRequest{OpID: op1, ID: id1, Path: "a.md", Hash: h, Device: device, BaseVersion: -1, Size: 3}
	if _, err := s.Put("v", badReq); !errors.Is(err, ErrInvalidRequest) {
		t.Errorf("Put base negativa = %v, se esperaba ErrInvalidRequest", err)
	}
	if _, err := s.GetFile("v", "x"); !errors.Is(err, ErrInvalidID) {
		t.Errorf("GetFile id inválido = %v, se esperaba ErrInvalidID", err)
	}
}
