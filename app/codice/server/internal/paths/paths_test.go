package paths

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
)

// casesPath es la ruta relativa al fichero de casos compartidos.
const casesPath = "../../../spec/paths-cases.json"

type validCase struct {
	Input      string `json:"input"`
	Normalized string `json:"normalized"`
	Key        string `json:"key"`
}

type invalidCase struct {
	Input string `json:"input"`
	Rule  string `json:"rule"`
}

type casesDoc struct {
	Valid   []validCase   `json:"valid"`
	Invalid []invalidCase `json:"invalid"`
}

// loadCases lee spec/paths-cases.json y comprueba que trae casos.
func loadCases(t *testing.T) casesDoc {
	t.Helper()
	data, err := os.ReadFile(casesPath)
	if err != nil {
		t.Fatalf("no se pudo leer %s: %v", casesPath, err)
	}
	var doc casesDoc
	if err := json.Unmarshal(data, &doc); err != nil {
		t.Fatalf("JSON inválido en %s: %v", casesPath, err)
	}
	if len(doc.Valid) == 0 || len(doc.Invalid) == 0 {
		t.Fatalf("%s no trae casos valid e invalid", casesPath)
	}
	return doc
}

// TestValid recorre los casos válidos: Validate y Key.
func TestValid(t *testing.T) {
	for _, tc := range loadCases(t).Valid {
		t.Run(tc.Input, func(t *testing.T) {
			got, err := Validate(tc.Input)
			if err != nil {
				t.Fatalf("Validate(%q) devolvió error: %v", tc.Input, err)
			}
			if got != tc.Normalized {
				t.Errorf("Validate(%q) = %q, se esperaba %q", tc.Input, got, tc.Normalized)
			}
			if key := Key(tc.Input); key != tc.Key {
				t.Errorf("Key(%q) = %q, se esperaba %q", tc.Input, key, tc.Key)
			}
		})
	}
}

// TestInvalid recorre los casos inválidos: *Error con la regla esperada.
func TestInvalid(t *testing.T) {
	for _, tc := range loadCases(t).Invalid {
		t.Run(tc.Input, func(t *testing.T) {
			_, err := Validate(tc.Input)
			if err == nil {
				t.Fatalf("Validate(%q) no devolvió error", tc.Input)
			}
			var perr *Error
			if !errors.As(err, &perr) {
				t.Fatalf("Validate(%q) devolvió %T, se esperaba *Error", tc.Input, err)
			}
			if perr.Rule != tc.Rule {
				t.Errorf("Validate(%q) regla = %q, se esperaba %q", tc.Input, perr.Rule, tc.Rule)
			}
		})
	}
}

// TestNormalize NFC: una forma descompuesta se compone.
func TestNormalize(t *testing.T) {
	if got := Normalize("cafe\u0301"); got != "café" {
		t.Errorf("Normalize(cafe+acento combinado) = %q, se esperaba %q", got, "café")
	}
}

// TestErrorFormat: el mensaje contiene la ruta y el detalle.
func TestErrorFormat(t *testing.T) {
	_, err := Validate("a:b.md")
	var perr *Error
	if !errors.As(err, &perr) {
		t.Fatalf("Validate(%q) devolvió %T, se esperaba *Error", "a:b.md", err)
	}
	msg := perr.Error()
	if !strings.Contains(msg, perr.Path) {
		t.Errorf("Error() = %q, no contiene la ruta %q", msg, perr.Path)
	}
	if !strings.Contains(msg, perr.Detail) {
		t.Errorf("Error() = %q, no contiene el detalle %q", msg, perr.Detail)
	}
}
