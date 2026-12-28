# Memento

Agenda de Sísifo. Se compila y se instala solo dentro de la suite.

## Qué hace
- Calendarios CalDAV (iCloud, Nextcloud, Zoho, Fastmail u otro servidor), Google (OAuth) y suscripciones `.ics` de solo lectura.
- Vistas de mes, semana, día y agenda; mes pequeño y lista de calendarios en la columna izquierda.
- Crear, editar, mover (arrastrando), duplicar y borrar eventos, con repeticiones y excepciones.
- Creación rápida en castellano («cena con Ana viernes 21h»), buscador (Ctrl+K) y deshacer (Ctrl+Z).
- Caché local: abre al instante y funciona sin conexión; los cambios se suben al volver la red.
- Sincronización al arrancar, al volver a la ventana y cada N minutos (5 por defecto, configurable en Ajustes).
- Avisa de conflictos si alguien cambió el evento en el servidor mientras lo editabas.
- Recordatorios como notificaciones de Windows, icono en la bandeja, arranque con Windows e instancia única.
- Importar y exportar `.ics`.

## Atajos
| Tecla | Acción |
|---|---|
| 1 · 2 · 3 · 4 | Mes · semana · día · agenda |
| ← → · Re Pág / Av Pág | Periodo anterior / siguiente |
| T | Hoy |
| N | Nuevo evento |
| Ctrl+K | Buscar |
| Ctrl+Z | Deshacer |
| Ctrl+, | Ajustes |
| Esc | Cerrar |

## Estructura
- `core/`: lógica sin interfaz (iCalendar, repeticiones, CalDAV, OAuth, caché, sincronización, edición, consultas).
- `desktop/`: proceso principal de Electron (host, bandeja, notificaciones, IPC).
- `app/`: interfaz React (temas de Codice, vistas, columna, ficha y editor).

## Compilar
Con el `scripts\build.ps1` de la raíz del repositorio. Pruebas: `npm test` en `core/`, `app/` y `desktop/`.

## Datos
- Ajustes, caché y cola de cambios en la carpeta `Memento` de los datos de Sísifo.
- Contraseñas y tokens siempre cifrados: por defecto, con la protección de Windows (DPAPI); en modo portátil, con una clave guardada en esa misma carpeta.
- Skins: ficheros CSS de Codice en `themes`, dentro de esa carpeta.
