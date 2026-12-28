package store

import "sync"

// Subscribe devuelve un canal que recibirá el nuevo seq tras cada cambio en el
// vault, y una función para cancelar la suscripción. El canal tiene búfer 1: si
// el suscriptor no lee, se queda con el último seq sin bloquear al escritor.
func (s *Store) Subscribe(vault string) (<-chan int64, func()) {
	ch := make(chan int64, 1)

	s.subsMu.Lock()
	if s.subs[vault] == nil {
		s.subs[vault] = map[chan int64]struct{}{}
	}
	s.subs[vault][ch] = struct{}{}
	s.subsMu.Unlock()

	var once sync.Once
	cancel := func() {
		once.Do(func() {
			s.subsMu.Lock()
			if subs, ok := s.subs[vault]; ok {
				delete(subs, ch)
				if len(subs) == 0 {
					delete(s.subs, vault)
				}
			}
			s.subsMu.Unlock()
			close(ch)
		})
	}
	return ch, cancel
}

// notify avisa a los suscriptores del vault, sin bloquearse nunca.
func (s *Store) notify(vault string, seq int64) {
	s.subsMu.Lock()
	defer s.subsMu.Unlock()
	for ch := range s.subs[vault] {
		select {
		case ch <- seq:
		default:
			// El búfer está lleno: descarta el seq viejo y guarda el nuevo.
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- seq:
			default:
			}
		}
	}
}
