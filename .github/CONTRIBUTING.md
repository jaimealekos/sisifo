# Compilar y probar

Todas las órdenes se lanzan desde `app/`. Hacen falta Windows, Git, Node 24 o posterior y PowerShell 5.1.

```
powershell -ExecutionPolicy Bypass -File scripts\build.ps1 -SoloCompilar -Instalador
```

Copia el programa a una carpeta de compilación, instala las dependencias, pasa las pruebas y deja el instalador en
`suite\out\installer` de esa carpeta. Las rutas están al principio de `scripts\build.ps1`. Sin `-SoloCompilar`, además
lo despliega en la carpeta de uso y cierra antes Sísifo si está abierto. El instalador no lleva firma digital: Windows
puede mostrar un aviso.

## Pruebas

- Scripts: `node --test "scripts/*.test.mjs"`.
- Cada paquete: `npm ci` y `npm test` en su carpeta; tipos, `npm run typecheck`.
- Servidor de notas (Go 1.27): `go test ./...` en `codice/server`.

## Estructura

| Carpeta | Contenido |
|---|---|
| `suite/` | Proceso principal de Electron, barra lateral, opciones y bienvenida |
| `gmail/` | Correo |
| `memento/` | Agenda |
| `codice/` | Notas; también el servidor (Go) y la app web para el móvil |
| `todo/` | Tareas |
| `contactos/` | Contactos |
| `suite-ui/` | Tema, componentes e idioma comunes |

Cada app es un módulo que la suite carga con el contrato de [contrato-suite.md](../docs/contrato-suite.md).
