<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/wordmark-dark.svg">
    <img alt="Sísifo" src="docs/assets/wordmark.svg" width="266">
  </picture>
</h1>

<p align="center">
  <a href="docs/CHANGELOG.md"><img alt="Versión 0.5.0" src="https://img.shields.io/badge/version-0.5.0-blue"></a>
  <a href="LICENSE"><img alt="Licencia MIT" src="https://img.shields.io/badge/license-MIT-green"></a>
  <img alt="Windows 10 y 11" src="https://img.shields.io/badge/platform-Windows-lightgrey">
  <img alt="Electron 44" src="https://img.shields.io/badge/Electron-44-47848f">
</p>

<p align="center"><strong><!-- SINOPSIS_PROGRAMA -->Correo, agenda, notas, tareas y contactos en una sola ventana de Windows<!-- /SINOPSIS_PROGRAMA --></strong></p>

<p align="center"><!-- DESARROLLO_PROGRAMA -->Abre hasta seis cuentas de correo en pestañas: Gmail, Outlook, Proton o&nbsp;Fastmail<br><br>La agenda se sincroniza con Google, iCloud y cualquier servidor&nbsp;CalDAV<br><br>Las notas y las tareas son ficheros Markdown en el&nbsp;disco<br><br>Cada parte se puede quitar si no se&nbsp;usa<!-- /DESARROLLO_PROGRAMA --></p>

<p align="center">Esta versión se publica como código fuente: <a href=".github/CONTRIBUTING.md"><strong>cómo compilarla</strong></a>, instalador&nbsp;incluido</p>

![Agenda de Sísifo, en la vista de semana](docs/screenshots/01-agenda.png)

## Funciones

- **Correo.** La versión web de Gmail, Outlook, Microsoft 365, Proton o Fastmail, con hasta seis cuentas en pestañas.
- **Agenda (Memento).** Google, iCloud, Nextcloud, Zoho, Fastmail, cualquier servidor CalDAV y suscripciones `.ics`.
  Entiende «cena viernes 21h».
- **Notas (Codice).** Markdown en una carpeta del disco, con enlaces entre notas y exportación a PDF. La sincronización
  entre equipos y móvil es opcional y necesita un [servidor propio](app/codice/docs/despliegue-nas.md).
- **Tareas (To-do).** Listas en columnas, guardadas en un único fichero `tareas.md`. Una piedra señala las tareas
  pendientes desde hace 21, 42 u 84 días.
- **Contactos.** Google, Outlook, Microsoft 365, iCloud, Fastmail, Nextcloud, Zoho o cualquier servidor CardDAV,
  varias cuentas a la vez. Importa y exporta `.vcf`.
- **Búsqueda.** `Alt+0` busca a la vez en la agenda, las notas, las tareas y los contactos.
- **Partes.** Las que no se usan se quitan en Opciones, sin perder sus datos.
- **Aspecto e idioma.** Modo claro y oscuro; interfaz en castellano e inglés.

| Notas | Tareas |
|---|---|
| ![Notas](docs/screenshots/02-notas.png) | ![Tareas](docs/screenshots/03-tareas.png) |
| **Contactos** | **Buscar en todo** |
| ![Contactos](docs/screenshots/04-contactos.png) | ![Buscar en todo](docs/screenshots/05-buscar.png) |

## Requisitos

Windows 10 u 11 de 64 bits. No hay versión para otros sistemas.

## Uso

1. Compila el instalador como dice [CONTRIBUTING](.github/CONTRIBUTING.md) y ejecuta `Sisifo-0.5.0-instalador.exe`.
2. Elige en la bienvenida qué apps vas a usar.
3. Cada app pide lo suyo la primera vez que se abre.

«Probar con datos de ejemplo», en la bienvenida o en Opciones, abre el programa sin conectar ninguna cuenta.

### Conectar calendarios y contactos

- **iCloud y Fastmail** piden una contraseña de aplicación, que se crea en la web de cada servicio.
- **Google** pide un identificador OAuth propio (tipo «aplicación de escritorio»), que se crea en Google Cloud
  Console con la API de Google Calendar activada; para los contactos, la People API.
- **Outlook y Microsoft 365** (contactos) piden un identificador de aplicación propio, que se crea en Microsoft Entra.

### Traer lo que ya tienes

- **Tareas:** el CSV o la copia de Todoist, y Google Tasks desde Google Takeout.
- **Notas:** el ZIP de Notion en «Markdown y CSV». Una carpeta de Obsidian se abre tal cual.
- **Citas y contactos:** ficheros `.ics` y `.vcf`, también con doble clic si eliges Sísifo como programa para abrirlos.

### Copia de seguridad y PIN

Opciones → «Copia de seguridad» guarda en un ZIP los datos de todas las apps y las carpetas de notas y tareas, y los
restaura en este equipo o en otro. Las sesiones de correo no entran: hay que volver a iniciarlas. Las contraseñas solo
entran si lo marcas.

Opciones → «Bloqueo» pide un PIN al volver a la ventana. Evita que alguien curiosee; no cifra los datos.

## Atajos

| Tecla | Acción |
|---|---|
| Alt+1 … Alt+9 | Ir a la app en esa posición de la barra |
| Alt+0 | Buscar en todo |
| Ctrl+↑ / Ctrl+↓ | App anterior / siguiente |
| Ctrl+Alt+Mayús+1 … 5 | Mostrar u ocultar una app desde cualquier programa (se cambian en Opciones) |

## Privacidad

- Los datos quedan en `%LOCALAPPDATA%\Sisifo\datos`. En la carpeta suelta (`win-unpacked`), en `datos\`, junto a `Sisifo.exe`.
- El programa se conecta solo con los servicios de las cuentas que se añaden y con el servidor de notas, si se configura.
  No tiene servidor propio ni envía estadísticas.
- Las contraseñas se guardan cifradas con la protección de Windows, ligadas al usuario. En los ajustes de Memento se
  puede pasar al modo portátil, que guarda la clave junto a los datos: sobrevive a reinstalar Windows, pero quien copie
  la carpeta puede leerlas.
- El PIN no cifra los datos.

## Licencia

[MIT](LICENSE). Componentes de terceros en [TERCEROS.md](app/TERCEROS.md).
