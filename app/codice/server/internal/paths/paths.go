// Package paths normaliza y valida rutas de vault y calcula su clave de
// unicidad, con las mismas reglas que core-paths.
package paths

import (
	"fmt"
	"strings"

	"golang.org/x/text/unicode/norm"
)

const (
	// maxPathBytes es el máximo de bytes UTF-8 de una ruta completa.
	maxPathBytes = 1024
	// maxSegmentBytes es el máximo de bytes UTF-8 de un segmento.
	maxSegmentBytes = 255
	// forbiddenChars son los caracteres no permitidos en Windows.
	forbiddenChars = `<>:"\|?*`
)

// Error describe por qué una ruta no es válida. Rule es uno de los
// identificadores de regla del contrato.
type Error struct {
	Path   string
	Rule   string
	Detail string // explicación en castellano
}

// Error implementa la interfaz error.
func (e *Error) Error() string {
	return fmt.Sprintf("ruta no válida «%s»: %s", e.Path, e.Detail)
}

// Normalize devuelve la ruta en Unicode NFC. No cambia nada más.
func Normalize(p string) string {
	return norm.NFC.String(p)
}

// Key devuelve la clave de unicidad: strings.ToLower(Normalize(p)).
func Key(p string) string {
	return strings.ToLower(Normalize(p))
}

// Validate normaliza (NFC) y valida. Devuelve la ruta normalizada o *Error.
func Validate(p string) (string, error) {
	n := Normalize(p)
	if n == "" {
		return "", &Error{Path: p, Rule: "empty", Detail: "la ruta no puede estar vacía"}
	}
	if strings.HasPrefix(n, "/") {
		return "", &Error{Path: p, Rule: "absolute", Detail: "la ruta debe ser relativa, sin empezar por '/'"}
	}
	if strings.HasSuffix(n, "/") {
		return "", &Error{Path: p, Rule: "trailing_slash", Detail: "la ruta no puede acabar en '/'"}
	}
	if len(n) > maxPathBytes {
		return "", &Error{
			Path:   p,
			Rule:   "path_too_long",
			Detail: fmt.Sprintf("la ruta ocupa %d bytes UTF-8 y el máximo es %d", len(n), maxPathBytes),
		}
	}
	for _, seg := range strings.Split(n, "/") {
		if err := validateSegment(p, seg); err != nil {
			return "", err
		}
	}
	return n, nil
}

// validateSegment aplica en orden las reglas de un segmento ya normalizado.
func validateSegment(path, seg string) error {
	if seg == "" {
		return &Error{Path: path, Rule: "empty_segment", Detail: "hay un segmento vacío entre dos '/'"}
	}
	if r, ok := firstControlRune(seg); ok {
		return &Error{
			Path:   path,
			Rule:   "control_char",
			Detail: fmt.Sprintf("contiene el carácter de control U+%04X, no permitido", r),
		}
	}
	if r, ok := firstForbiddenRune(seg); ok {
		return &Error{
			Path:   path,
			Rule:   "forbidden_char",
			Detail: fmt.Sprintf("contiene el carácter %q, no permitido en Windows", string(r)),
		}
	}
	if seg == "." || seg == ".." {
		return &Error{
			Path:   path,
			Rule:   "dot_segment",
			Detail: fmt.Sprintf("el segmento %q no está permitido", seg),
		}
	}
	if strings.HasSuffix(seg, ".") || strings.HasSuffix(seg, " ") {
		return &Error{
			Path:   path,
			Rule:   "trailing_dot_space",
			Detail: fmt.Sprintf("el segmento %q no puede acabar en '.' ni en espacio", seg),
		}
	}
	if isReservedName(seg) {
		return &Error{
			Path:   path,
			Rule:   "reserved_name",
			Detail: fmt.Sprintf("%q es un nombre reservado en Windows", seg),
		}
	}
	if len(seg) > maxSegmentBytes {
		return &Error{
			Path:   path,
			Rule:   "segment_too_long",
			Detail: fmt.Sprintf("el segmento ocupa %d bytes UTF-8 y el máximo es %d", len(seg), maxSegmentBytes),
		}
	}
	return nil
}

// firstControlRune devuelve el primer carácter U+0000–U+001F o U+007F del
// segmento, si lo hay.
func firstControlRune(seg string) (rune, bool) {
	for _, r := range seg {
		if r <= 0x1F || r == 0x7F {
			return r, true
		}
	}
	return 0, false
}

// firstForbiddenRune devuelve el primer carácter no permitido del segmento,
// si lo hay.
func firstForbiddenRune(seg string) (rune, bool) {
	for _, r := range seg {
		if strings.ContainsRune(forbiddenChars, r) {
			return r, true
		}
	}
	return 0, false
}

// reservedNames son los nombres reservados que no dependen de un dígito.
var reservedNames = map[string]bool{
	"CON": true,
	"PRN": true,
	"AUX": true,
	"NUL": true,
}

// isReservedName indica si la parte anterior al primer punto (o el segmento
// entero) es un nombre reservado en Windows, sin distinguir mayúsculas.
func isReservedName(seg string) bool {
	base := seg
	if i := strings.IndexByte(seg, '.'); i >= 0 {
		base = seg[:i]
	}
	base = strings.ToUpper(base)
	if reservedNames[base] {
		return true
	}
	if len(base) == 4 {
		prefix, digit := base[:3], base[3]
		if (prefix == "COM" || prefix == "LPT") && digit >= '1' && digit <= '9' {
			return true
		}
	}
	return false
}
