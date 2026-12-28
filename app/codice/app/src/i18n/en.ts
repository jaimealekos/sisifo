// Diccionario inglés de @codice/app. Ordenado por fichero de origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // App.tsx
  'Escribe un nombre para la carpeta.': 'Enter a name for the folder.',
  'No se ha podido crear la carpeta.': 'Could not create the folder.',
  'Carpeta nueva': 'New folder',
  'Cancelar': 'Cancel',
  'Crear carpeta': 'Create folder',
  'Nombre': 'Name',
  'Cuaderno': 'Notebook',

  // components/Tree.tsx
  'Nuevo nombre': 'New name',

  // dialogs/ConfirmDelete.tsx
  '¿Eliminar la carpeta «{name}» y su 1 nota?': 'Delete the folder “{name}” and its 1 note?',
  '¿Eliminar la carpeta «{name}» y sus {count} notas?': 'Delete the folder “{name}” and its {count} notes?',
  '¿Eliminar «{name}»?': 'Delete “{name}”?',
  'Eliminar': 'Delete',
  'Se moverá a la papelera del vault (.trash) en este dispositivo y se borrará en los demás al sincronizar. Puedes recuperarla desde el historial de versiones.': 'It will be moved to the vault trash (.trash) on this device and deleted on the others when syncing. You can recover it from version history.',

  // dialogs/ConflictResolver.tsx
  'Resolver conflicto': 'Resolve conflict',
  'Decidir más tarde': 'Decide later',
  'Descartar la copia': 'Discard copy',
  'Quedarme con la del {device}': 'Keep {device}’s copy',
  'Quedarme con la mía': 'Keep mine',
  'Guardando…': 'Saving…',
  'Guardar combinación ({chosen} de {total})': 'Save combination ({chosen} of {total})',
  'Cargando el conflicto…': 'Loading conflict…',
  'Este equipo': 'This device',
  'Tuya': 'Yours',
  'Usar este bloque': 'Use this block',

  // dialogs/ConnectVaultDialog.tsx
  'Conectar vault': 'Connect vault',
  'Ocultar': 'Hide',
  'Conectando…': 'Connecting…',
  'Conectar y descargar': 'Connect and download',
  'Descargando {done} de {total} ficheros': 'Downloading {done} of {total} files',
  'Puedes cerrar esta ventana: la descarga sigue en segundo plano.': 'You can close this window: the download continues in the background.',
  'Servidor': 'Server',
  'https://codice.tu-tailnet.ts.net': 'https://codice.tu-tailnet.ts.net',
  'Comprobando…': 'Checking…',
  'Comprobar': 'Check',
  'Vault del servidor': 'Server vault',
  'No se ha podido leer la lista de vaults del servidor.': 'Could not read the list of vaults from the server.',
  'El servidor no tiene ningún vault todavía. Crea uno en este equipo y súbelo.': 'The server has no vaults yet. Create one on this device and upload it.',
  'Carpeta de destino': 'Destination folder',
  'Elegir…': 'Choose…',

  // dialogs/CreateVaultDialog.tsx
  'Escribe un nombre para el vault.': 'Enter a name for the vault.',
  'Elige una ubicación para el vault.': 'Choose a location for the vault.',
  'El vault local «{name}» ya se ha creado, pero no se ha podido vincular con el servidor: {detail}. Puedes abrirlo sin vincular y conectarlo más tarde.': 'The local vault “{name}” has been created, but it could not be linked to the server: {detail}. You can open it unlinked and connect it later.',
  'Crear vault': 'Create vault',
  'Creando…': 'Creating…',
  'Ubicación': 'Location',
  'Sincronizar con el servidor': 'Sync with the server',
  'Configura antes el servidor en Ajustes → Sincronización.': 'First configure the server in Settings → Sync.',
  'Se creará {target}': 'It will be created at {target}',
  'Abrir sin vincular': 'Open without linking',

  // dialogs/IconPicker.tsx
  'Rojo': 'Red',
  'Naranja': 'Orange',
  'Amarillo': 'Yellow',
  'Verde': 'Green',
  'Cian': 'Cyan',
  'Azul': 'Blue',
  'Morado': 'Purple',
  'Rosa': 'Pink',
  'Gris': 'Grey',
  '1 emoji': '1 emoji',
  '{count} emojis': '{count} emojis',
  '1 resultado': '1 result',
  '{count} resultados': '{count} results',
  '1 icono': '1 icon',
  '{count} iconos': '{count} icons',
  'Ningún emoji coincide con «{query}».': 'No emoji matches “{query}”.',
  'Ningún icono coincide con «{query}». Prueba con su nombre en inglés.': 'No icon matches “{query}”. Try its name in English.',
  'Icono de «{folder}»': 'Icon for “{folder}”',
  'Quitar icono': 'Remove icon',
  'Elegir': 'Choose',
  'Tipo de icono': 'Icon type',
  'Emoji': 'Emoji',
  'Iconos': 'Icons',
  'Buscar emoji': 'Search emoji',
  'Buscar icono': 'Search icon',
  'Buscar emoji: libro, cine, receta…': 'Search emoji: book, film, recipe…',
  'Buscar icono en inglés: book, calendar, star…': 'Search icon in English: book, calendar, star…',
  'Emojis': 'Emojis',
  'Color': 'Colour',
  'Sin color': 'No colour',

  // dialogs/Settings.tsx
  'Apariencia': 'Appearance',
  'Sincronización': 'Sync',
  'Editor': 'Editor',
  'Acerca de': 'About',
  'Ajustes': 'Settings',

  // dialogs/VaultManager.tsx
  'Vaults': 'Vaults',
  'En la app': 'In the app',
  'Versión {version}': 'Version {version}',
  'No se encuentra el vault «{name}»': 'Vault “{name}” not found',
  'La carpeta {folder} no existe o no está disponible. Si la has movido, ábrela de nuevo con «Abrir una carpeta como vault». Si está en una unidad de red, cuando vuelva a estar conectada basta con pulsar «Reintentar».': 'The folder {folder} does not exist or is unavailable. If you moved it, open it again with “Open a folder as a vault”. If it is on a network drive, once it is connected again just click “Retry”.',
  'Reintentar': 'Retry',
  'Quitar de la lista': 'Remove from list',
  'Crear un vault nuevo': 'Create a new vault',
  'Crea una carpeta nueva para tus notas y, si quieres, súbela al servidor.': 'Create a new folder for your notes and, if you like, upload it to the server.',
  'Crear': 'Create',
  'Abrir una carpeta como vault': 'Open a folder as a vault',
  'Usa una carpeta de notas que ya tengas en este equipo.': 'Use a notes folder you already have on this device.',
  'Abrir': 'Open',
  'Conectar un vault del servidor': 'Connect a server vault',
  'Descarga un vault que ya está en el NAS y mantenlo sincronizado.': 'Download a vault that is already on the NAS and keep it synced.',
  'Conectar': 'Connect',
  'Se cerrará el vault y se quitará «{name}» de la lista de este dispositivo. No se borrará ningún fichero.': 'The vault will be closed and “{name}” will be removed from this device’s list. No files will be deleted.',
  'Se quitará «{name}» de la lista de este dispositivo. No se borrará ningún fichero.': '“{name}” will be removed from this device’s list. No files will be deleted.',

  // dialogs/VaultMenu.tsx
  'Gestionar vaults…': 'Manage vaults…',
  'Importar notas…': 'Import notes…',
  'Cerrar vault': 'Close vault',

  // dialogs/ImportNotesDialog.tsx
  'Importar notas': 'Import notes',
  'Elige el ZIP que exporta Notion en «Markdown y CSV». Las notas van a una carpeta nueva de este vault.': 'Choose the ZIP that Notion exports as “Markdown and CSV”. The notes go into a new folder in this vault.',
  'Elegir ZIP…': 'Choose ZIP…',
  'No hace falta importar: ábrela como vault y trabaja sobre la misma carpeta. No se copia nada.': 'No import needed: open it as a vault and work on the same folder. Nothing is copied.',
  'Abrir carpeta…': 'Open folder…',
  'Leyendo el ZIP…': 'Reading the ZIP…',
  'Importando {done} de {total} ficheros': 'Importing {done} of {total} files',
  'Importado en la carpeta «{name}».': 'Imported into the folder “{name}”.',
  'Notas: {notes}. Otros ficheros: {files}.': 'Notes: {notes}. Other files: {files}.',
  'No se pudieron leer del todo ({count}):': 'Could not be fully read ({count}):',

  // dialogs/VaultNameConflictDialog.tsx
  'No se ha podido completar la operación con el servidor.': 'Could not complete the operation with the server.',
  'Se borrará del servidor «{name}» con sus {files} y su historial. Los demás dispositivos enlazados a él dejarán de sincronizar hasta que lo vuelvan a conectar. Tus ficheros de este equipo no se tocan.': '“{name}” will be deleted from the server, with its {files} and its history. Other linked devices will stop syncing until they reconnect to it. Your files on this device are not touched.',
  'Ya existe «{name}» en el servidor': '“{name}” already exists on the server',
  'Borrando…': 'Deleting…',
  'Borrar y subir': 'Delete and upload',
  'Unir con el del servidor': 'Merge with the server’s',
  'Borrar el del servidor y subir este': 'Delete the server’s and upload this one',
  'Escribe «{name}» para confirmar': 'Type “{name}” to confirm',
  'El servidor ya tiene un vault con ese nombre: {files}.': 'The server already has a vault with that name: {files}.',
  'Subiendo…': 'Uploading…',
  'Subir con otro nombre': 'Upload with another name',

  // dialogs/VersionHistory.tsx
  'No se ha podido restaurar: el servidor no responde. Comprueba la conexión a la tailnet y vuelve a intentarlo.': 'Could not restore: the server is not responding. Check the tailnet connection and try again.',
  'Historial de versiones': 'Version history',
  'Copiar': 'Copy',
  'Restaurando…': 'Restoring…',
  'Restaurar esta versión': 'Restore this version',
  'No hay versiones de esta nota.': 'There are no versions of this note.',
  'Vista': 'View',
  'Vista previa': 'Preview',
  'Cambios': 'Changes',

  // dialogs/Welcome.tsx

  // dialogs/logic.ts
  'Hoy': 'Today',
  'Ayer': 'Yesterday',
  'Caras y emociones': 'Faces and emotions',
  'Personas': 'People',
  'Animales y naturaleza': 'Animals and nature',
  'Comida y bebida': 'Food and drink',
  'Viajes y lugares': 'Travel and places',
  'Actividades': 'Activities',
  'Objetos': 'Objects',
  'Símbolos': 'Symbols',
  'Banderas': 'Flags',
  'Conectado con el servidor de pruebas.': 'Connected to the test server.',
  'Conectado con el servidor como {user}@ (este equipo: {device}).': 'Connected to the server as {user}@ (this device: {device}).',
  'La dirección no es válida. Escribe la URL completa, por ejemplo https://codice.tu-tailnet.ts.net.': 'The address is not valid. Enter the full URL, for example https://codice.tu-tailnet.ts.net.',
  'No se puede conectar con {url}. Comprueba que este equipo está en la tailnet y que el servidor está encendido.': 'Cannot connect to {url}. Check that this device is on the tailnet and that the server is on.',
  'El servidor ha rechazado a este usuario de Tailscale. Pide que lo añadan a CODICE_ALLOWED_USERS.': 'The server rejected this Tailscale user. Ask them to add you to CODICE_ALLOWED_USERS.',
  'Esa dirección responde, pero no es un servidor de Codice. Revisa la URL.': 'That address responds, but it is not a Codice server. Check the URL.',
  'Ha ocurrido un error inesperado.': 'An unexpected error occurred.',
  '1 fichero': '1 file',
  '{count} ficheros': '{count} files',

  // dialogs/settings/About.tsx
  'iA Writer y JetBrains Mono — SIL OFL 1.1': 'iA Writer and JetBrains Mono — SIL OFL 1.1',
  'Codice {version} · {kind} · servidor {server}': 'Codice {version} · {kind} · server {server}',
  'sin conectar': 'not connected',
  'Sin conectar': 'Not connected',
  'Licencias de terceros': 'Third-party licences',
  'iA Writer y JetBrains Mono (SIL OFL 1.1), Lucide (ISC), CodeMirror y Electron (MIT).': 'iA Writer and JetBrains Mono (SIL OFL 1.1), Lucide (ISC), CodeMirror and Electron (MIT).',
  'Ver': 'View',
  'Información de diagnóstico': 'Diagnostic information',
  'Versión, sistema y estado de la sincronización, para adjuntar a un fallo.': 'Version, system and sync status, to attach to a bug report.',
  'Copiado al portapapeles.': 'Copied to clipboard.',

  // dialogs/settings/Appearance.tsx
  'Oscuro': 'Dark',
  'Claro': 'Light',
  'Sistema': 'System',
  'Codice (por defecto)': 'Codice (default)',
  'Escribe un nombre para el tema.': 'Enter a name for the theme.',
  'Modo': 'Mode',
  'Oscuro, claro o el del sistema.': 'Dark, light or system.',
  'Tema': 'Theme',
  'Crear tema': 'Create theme',
  'Cargar tema…': 'Load theme…',
  'Abrir carpeta de temas': 'Open themes folder',
  'Recargando…': 'Reloading…',
  'Recargar': 'Reload',
  'Tema activo: {name} · .codice/themes/{name}.css': 'Active theme: {name} · .codice/themes/{name}.css',
  'Contraste insuficiente en {count} parejas': 'Insufficient contrast in {count} pairs',
  'Colores': 'Colours',
  'Razón': 'Ratio',
  'Mínimo': 'Minimum',
  'El tema se aplica igual. Para corregirlo, edita esos colores en el fichero.': 'The theme still applies. To fix it, edit those colours in the file.',
  'Se han ignorado {count} líneas del tema': '{count} lines of the theme were ignored',
  'Zoom': 'Zoom',
  'Tamaño de toda la interfaz. También con Ctrl + =, Ctrl + − y Ctrl + 0.': 'Size of the whole interface. Also with Ctrl + =, Ctrl + − and Ctrl + 0.',
  'Reducir': 'Reduce',
  'Ampliar': 'Enlarge',
  'Restablecer': 'Reset',
  'Se guardará en .codice/themes/{name}.css con los colores del modo oscuro actual.': 'It will be saved to .codice/themes/{name}.css with the current dark mode colours.',
  'No se puede usar': 'Cannot be used',
  'Define modo oscuro': 'Defines dark mode',
  'Define modo claro': 'Defines light mode',
  'El tema tiene líneas ignoradas': 'The theme has ignored lines',
  'No se puede usar este tema': 'This theme cannot be used',

  // dialogs/settings/EditorSettings.tsx
  'Edición': 'Editing',
  'Lectura': 'Reading',
  'Vista por defecto': 'Default view',
  'Cómo se abren las notas: edición con vista previa en vivo, o solo lectura.': 'How notes open: editing with live preview, or read-only.',
  'Ancho de línea legible': 'Readable line length',
  'Limita el texto a una columna de 680 px en edición y lectura.': 'Limits text to a 680 px column in editing and reading.',
  'Corrector ortográfico': 'Spell checker',
  'Subraya las palabras mal escritas mientras editas.': 'Underlines misspelled words while you edit.',

  // dialogs/settings/SyncSettings.tsx
  'Sincronizado': 'Synced',
  'Sincronizando…': 'Syncing…',
  'Sin conexión': 'Offline',
  'Borrados frenados': 'Deletions stopped',
  'Error de sincronización': 'Sync error',
  'No se ha podido subir el vault al servidor.': 'Could not upload the vault to the server.',
  'No se ha podido comprobar el vault del servidor.': 'Could not check the server vault.',
  'También existe «{name}» en el servidor.': '“{name}” also exists on the server.',
  'Escribe un nombre para este dispositivo.': 'Enter a name for this device.',
  'Último ciclo: {time}': 'Last cycle: {time}',
  'Dirección del servidor de Codice en la tailnet.': 'Address of the Codice server on the tailnet.',
  'Subir este vault': 'Upload this vault',
  '«{name}» solo está en este equipo. Súbelo al servidor para abrirlo también en el móvil.': '“{name}” is only on this device. Upload it to the server to open it on your phone too.',
  'Indica antes la dirección del servidor y pulsa «Comprobar».': 'First enter the server address and click “Check”.',
  'Subir al servidor': 'Upload to server',
  'Nombre del dispositivo': 'Device name',
  'Aparece en el historial de versiones y en las copias de conflicto.': 'Appears in version history and conflict copies.',
  'Sincronizar ahora': 'Sync now',
  'Ver estado y registro': 'View status and log',
  'Se han frenado {count} borrados': '{count} deletions stopped',
  'La sincronización ha detenido un borrado de muchos ficheros a la vez por si fuera un error. Revisa la lista y confirma si quieres borrarlos también en el servidor.': 'Sync stopped a deletion of many files at once in case it was a mistake. Review the list and confirm if you want to delete them on the server too.',
  'Borrar en el servidor': 'Delete on server',
  'todavía sin ciclos': 'no cycles yet',

  // documents/conflicts.ts
  'Faltan {missing} elecciones para combinar los bloques.': '{missing} choices are missing to combine the blocks.',

  // documents/store.ts
  '{path} no es texto UTF-8: ábrelo con otra aplicación.': '{path} is not UTF-8 text: open it with another application.',
  'No se puede renombrar «{from}» a «{to}»: ya hay un documento abierto en esa ruta.': 'Cannot rename “{from}” to “{to}”: a document is already open at that path.',
  'No se ha podido guardar «{name}»: {detail}. Los cambios siguen en pantalla; se reintentará en {seconds} s.': 'Could not save “{name}”: {detail}. Changes remain on screen; it will retry in {seconds} s.',
  'No se ha podido leer «{name}»: {detail}. Comprueba que el fichero existe y vuelve a intentarlo.': 'Could not read “{name}”: {detail}. Check that the file exists and try again.',

  // editor/livepreview/decorations.ts
  'Nota': 'Note',
  'Resumen': 'Summary',
  'Información': 'Info',
  'Pendiente': 'Pending',
  'Consejo': 'Tip',
  'Hecho': 'Done',
  'Pregunta': 'Question',
  'Aviso': 'Warning',
  'Fallo': 'Failure',
  'Peligro': 'Danger',
  'Error': 'Error',
  'Ejemplo': 'Example',
  'Cita': 'Quote',

  // editor/livepreview/widgets/checkbox.ts
  'Casilla de tarea': 'Task checkbox',

  // editor/livepreview/widgets/properties.ts
  'texto': 'text',
  'número': 'number',
  'casilla': 'checkbox',
  'lista': 'list',
  'fecha': 'date',
  'fecha y hora': 'date and time',
  'Propiedades': 'Properties',
  'Editar como texto': 'Edit as text',
  '+ Añadir propiedad': '+ Add property',
  'Tipo de {name}': 'Type of {name}',
  'Nombre de {name}': 'Name of {name}',
  'Eliminar {name}': 'Delete {name}',
  'Ver como tarjeta': 'View as card',

  // markdown/frontmatter.ts
  'El frontmatter no es YAML válido: {detail}': 'Frontmatter is not valid YAML: {detail}',

  // markdown/plugins/callout.ts

  // markdown/render.ts
  'No se encuentra {target}': 'Not found: {target}',
  'Abrir «{name}»': 'Open “{name}”',
  'Cargando…': 'Loading…',
  'Copiar código': 'Copy code',
  'Volver a la referencia {n}': 'Back to reference {n}',

  // shell/AppState.ts
  'No se ha podido leer «{path}»': 'Could not read “{path}”',
  'No se ha podido copiar al portapapeles': 'Could not copy to clipboard',
  'No se ha podido mostrar «{path}»': 'Could not reveal “{path}”',

  // shell/hooks/usePdfExport.ts
  'No se ha podido exportar a PDF: {detail}': 'Could not export to PDF: {detail}',
  'PDF guardado': 'PDF saved',
  'Mostrar en la carpeta': 'Show in folder',

  // shell/commands.ts
  'Exportar a PDF': 'Export to PDF',
  'Negrita': 'Bold',
  'Cursiva': 'Italic',
  'Tachado': 'Strikethrough',
  'Resaltado': 'Highlight',
  'Código en línea': 'Inline code',
  'Enlace interno': 'Internal link',
  'Casilla': 'Checkbox',
  'Lista con viñetas': 'Bulleted list',
  'Lista numerada': 'Numbered list',
  'Sangrar': 'Indent',
  'Quitar sangría': 'Outdent',
  'Título 1': 'Heading 1',
  'Título 2': 'Heading 2',
  'Título 3': 'Heading 3',
  'Título 4': 'Heading 4',
  'Título 5': 'Heading 5',
  'Título 6': 'Heading 6',
  'Abrir selector rápido': 'Open quick switcher',
  'Nota nueva': 'New note',
  'Cambiar entre edición y lectura': 'Toggle edit and read',
  'Buscar en el vault': 'Search the vault',
  'Ctrl+Mayús+F': 'Ctrl+Shift+F',
  'Historial de versiones de esta nota': 'Version history for this note',
  'Cerrar pestaña': 'Close tab',
  'Pestaña nueva': 'New tab',
  'Plegar barra lateral izquierda': 'Collapse left sidebar',
  'Ctrl+Mayús+L': 'Ctrl+Shift+L',
  'Mostrar barra lateral derecha': 'Show right sidebar',
  'Cambiar de vault': 'Switch vault',
  'Gestionar vaults': 'Manage vaults',
  'Abrir estado de sincronización': 'Open sync status',
  'Abrir ajustes': 'Open settings',
  'Modo oscuro': 'Dark mode',
  'Modo claro': 'Light mode',
  'Recargar tema': 'Reload theme',
  'Copiar ruta de la nota': 'Copy note path',
  'Eliminar nota': 'Delete note',
  'Abrir paleta de comandos': 'Open command palette',
  'Pestaña siguiente': 'Next tab',
  'Pestaña anterior': 'Previous tab',
  'Ctrl+Mayús+Tab': 'Ctrl+Shift+Tab',
  'Reabrir pestaña cerrada': 'Reopen closed tab',
  'Ctrl+Mayús+T': 'Ctrl+Shift+T',
  'Ir a la última pestaña': 'Go to last tab',
  'Atrás': 'Back',
  'Adelante': 'Forward',
  'Renombrar': 'Rename',
  'Mostrar en el Explorador de Windows': 'Show in File Explorer',
  'Restablecer zoom': 'Reset zoom',
  'Ir a la pestaña {number}': 'Go to tab {number}',
  'Espacio': 'Space',
  'Mayús': 'Shift',

  // shell/desktop/FileExplorer.tsx
  'Nombre A–Z': 'Name A–Z',
  'Nombre Z–A': 'Name Z–A',
  'Modificado (reciente primero)': 'Modified (newest first)',
  'Modificado (antiguo primero)': 'Modified (oldest first)',
  'Cambiar icono…': 'Change icon…',
  'Mover a…': 'Move to…',
  'Copiar ruta': 'Copy path',
  'Abrir en pestaña nueva': 'Open in new tab',
  'Duplicar': 'Duplicate',
  'No se ha podido renombrar.': 'Could not rename.',
  'Nota nueva (Ctrl+N)': 'New note (Ctrl+N)',
  'Cambiar orden': 'Change sort order',
  'Desplegar todo': 'Expand all',
  'Plegar todo': 'Collapse all',
  'Explorador de archivos': 'File explorer',

  // shell/desktop/LeftSidebar.tsx
  'Panel lateral': 'Sidebar panel',
  'Buscar (Ctrl+Mayús+F)': 'Search (Ctrl+Shift+F)',
  'Ayuda': 'Help',
  'Ayuda de Codice': 'Codice help',
  'Ajustes (Ctrl+,)': 'Settings (Ctrl+,)',

  // shell/desktop/Ribbon.tsx
  'Plegar barra lateral izquierda (Ctrl+Mayús+L)': 'Collapse left sidebar (Ctrl+Shift+L)',
  'Desplegar barra lateral izquierda (Ctrl+Mayús+L)': 'Expand left sidebar (Ctrl+Shift+L)',
  'Abrir selector rápido (Ctrl+O)': 'Open quick switcher (Ctrl+O)',
  'Paleta de comandos (Ctrl+P)': 'Command palette (Ctrl+P)',

  // shell/desktop/RightSidebar.tsx
  'Esquema': 'Outline',
  'Esta nota no tiene títulos.': 'This note has no headings.',

  // shell/desktop/SearchPanel.tsx
  'Por relevancia': 'By relevance',
  'Por nombre': 'By name',
  'Modificado recientemente': 'Recently modified',
  'Buscar en el vault…': 'Search the vault…',
  'Distinguir mayúsculas': 'Match case',
  'Ordenar': 'Sort',
  'Escribe para buscar en el texto y en los nombres de todas las notas.': 'Type to search the text and names of all notes.',
  'Buscando…': 'Searching…',
  'Sin resultados para «{query}».': 'No results for “{query}”.',
  '{hits} resultados en {files} notas': '{hits} results in {files} notes',
  'Coincide en el nombre': 'Matches the name',

  // shell/desktop/StatusBar.tsx
  'Estado de sincronización: {label}': 'Sync status: {label}',
  '{count} palabras': '{count} words',
  '{count} caracteres': '{count} characters',

  // shell/desktop/TabBar.tsx
  'Nueva pestaña': 'New tab',
  'Cerrar': 'Close',
  'Cerrar las demás': 'Close others',
  'Desfijar': 'Unpin',
  'Fijar': 'Pin',
  'Pestañas': 'Tabs',
  'Cerrar {title}': 'Close {title}',
  'Pestaña nueva (Ctrl+T)': 'New tab (Ctrl+T)',
  'Lista de pestañas': 'Tab list',

  // shell/desktop/ViewHeader.tsx
  'Eliminar nota…': 'Delete note…',
  'Atrás (Alt+←)': 'Back (Alt+←)',
  'Adelante (Alt+→)': 'Forward (Alt+→)',
  'Cambiar a lectura (Ctrl+E)': 'Switch to reading (Ctrl+E)',
  'Cambiar a edición (Ctrl+E)': 'Switch to editing (Ctrl+E)',
  'Más opciones': 'More options',

  // shell/desktop/WindowControls.tsx
  'Minimizar': 'Minimise',
  'Maximizar': 'Maximise',

  // shell/hooks/useDocuments.ts
  'Otra versión de esta nota llegó mientras escribías; se ha guardado la tuya y la otra quedará como copia de conflicto.': 'Another version of this note arrived while you were typing; yours has been saved and the other will remain as a conflict copy.',
  'La nota «{path}» se ha eliminado. La pestaña queda vacía.': 'Note “{path}” was deleted. The tab is now empty.',
  'No se ha podido actualizar la lista de ficheros': 'Could not refresh the file list',

  // shell/hooks/useTheme.ts
  'El tema «{name}» ya no existe (se ha borrado o movido). Se ha vuelto al tema por defecto.': 'Theme “{name}” no longer exists (it has been deleted or moved). Reverted to the default theme.',
  'No se ha podido leer el tema «{name}»: {detail}': 'Could not read theme “{name}”: {detail}',
  'Tema «{name}» creado. Los cambios se ven al guardar el fichero.': 'Theme “{name}” created. Changes are visible when you save the file.',
  'No se ha podido cargar el tema «{name}»: {detail}': 'Could not load theme “{name}”: {detail}',
  'Tema «{name}» cargado: {count} colores aplicados.': 'Theme “{name}” loaded: {count} colours applied.',
  'No se ha podido aplicar el tema': 'Could not apply the theme',

  // shell/hooks/useVaultActions.ts
  'No hay ningún vault abierto; abre uno antes de operar.': 'No vault is open; open one before operating.',
  'No se ha podido renombrar el documento abierto: {detail}': 'Could not rename the open document: {detail}',

  // shell/hooks/useVaultSession.ts
  'No se ha podido consultar el estado de sincronización': 'Could not check the sync status',
  'No se han podido guardar los ajustes': 'Could not save the settings',
  'No se ha podido consultar los cambios pendientes': 'Could not check pending changes',
  'No se ha podido recargar el tema': 'Could not reload the theme',

  // shell/hooks/useWorkspace.ts
  'No se ha podido guardar el espacio de trabajo: {detail}': 'Could not save the workspace: {detail}',

  // shell/mobile/BottomBar.tsx
  'Barra inferior': 'Bottom bar',
  'Pestañas abiertas: {count}': 'Open tabs: {count}',
  'Acciones': 'Actions',

  // shell/mobile/Drawer.tsx
  'Explorador': 'Explorer',
  'Buscar': 'Search',

  // shell/mobile/FormatBar.tsx
  'Título': 'Heading',
  'Formato': 'Format',
  'Adjuntar': 'Attach',
  'Adjuntar todavía no está disponible': 'Attaching is not available yet',

  // shell/mobile/MobileLayout.tsx
  'Selector rápido': 'Quick switcher',
  'Paleta de comandos': 'Command palette',

  // shell/mobile/TabSwitcher.tsx
  '{count} pestañas': '{count} tabs',
  'Listo': 'Done',

  // shell/mobile/TopBar.tsx
  'Abrir explorador': 'Open explorer',
  'Cambiar a lectura': 'Switch to reading',
  'Cambiar a edición': 'Switch to editing',

  // shell/mobile/resume-pill-model.ts
  'Poniéndose al día…': 'Catching up…',
  'Sin conexión · lo editado se guarda aquí': 'Offline · edits are saved here',
  'Sincronizando {percent} %': 'Syncing {percent} %',

  // shell/palette/CommandPalette.tsx
  'Escribe un comando': 'Type a command',
  'Escribe un comando…': 'Type a command…',
  'Ningún comando coincide con «{query}».': 'No command matches “{query}”.',
  '↑ ↓ moverse': '↑ ↓ move',
  '↵ ejecutar': '↵ run',
  'Esc cerrar': 'Esc close',

  // shell/palette/QuickSwitcher.tsx
  'Raíz del vault': 'Vault root',
  'Mover a la carpeta…': 'Move to folder…',
  'Busca una nota por nombre…': 'Search for a note by name…',
  'No hay ninguna nota llamada «{query}».': 'No note named “{query}”.',
  'Crear nota «{query}»': 'Create note “{query}”',
  'Mayús ↵': 'Shift ↵',
  '↵ mover · Esc cerrar': '↵ move · Esc close',
  '↵ abrir': '↵ open',
  'Ctrl ↵ abrir en pestaña nueva': 'Ctrl ↵ open in new tab',
  'Mayús ↵ crear': 'Shift ↵ create',

  // shell/sync-indicator.tsx
  'Conflicto en 1 nota': 'Conflict in 1 note',
  'Conflicto en {count} notas': 'Conflict in {count} notes',
  'Solo en este equipo': 'This device only',
  'Borrados frenados ({count})': 'Deletions stopped ({count})',
  'Sincronizando… {count}': 'Syncing… {count}',
  'Sin conexión · {count} cambios pendientes': 'Offline · {count} pending changes',
  'Sincronizado · {count} con error': 'Synced · {count} failed',
  'Última comprobación: todavía sin ciclos': 'Last check: no cycles yet',
  'Última comprobación: {relative}': 'Last check: {relative}',

  // shell/views/EmptyTab.tsx
  'Abre una nota desde el explorador o el selector rápido (Ctrl+O).': 'Open a note from the explorer or quick switcher (Ctrl+O).',

  // shell/views/InlineTitle.tsx
  'No se ha podido renombrar la nota.': 'Could not rename the note.',
  'Nombre de la nota': 'Note name',
  'Renombrar la nota': 'Rename the note',

  // shell/views/NoteView.tsx
  'Codice no puede abrir este tipo de fichero': 'Codice cannot open this type of file',
  'Mostrar en el Explorador': 'Show in Explorer',

  // shell/views/PropertiesCard.tsx

  // shell/views/sync/ActivityStrip.tsx
  'Actividad de las últimas 24 horas': 'Activity in the last 24 hours',
  'hace 24 h': '24 h ago',
  'hace 12 h': '12 h ago',
  'ahora': 'now',
  '{range} · ↑{up} ↓{down}': '{range} · ↑{up} ↓{down}',
  '{range} · ↑{up} ↓{down} · 1 error': '{range} · ↑{up} ↓{down} · 1 error',
  '{range} · ↑{up} ↓{down} · {count} errores': '{range} · ↑{up} ↓{down} · {count} errors',

  // shell/views/sync/ExcludedList.tsx
  'Ficheros excluidos': 'Excluded files',
  'Excluidos': 'Excluded',
  'Ningún fichero se queda fuera de la sincronización.': 'No files are left out of sync.',
  'Excluido': 'Excluded',

  // shell/views/sync/HealthHeader.tsx
  'todavía sin comprobaciones': 'no checks yet',
  'última comprobación {relative}': 'last check {relative}',
  '{server} · vault {vault} · {checked} · {live}': '{server} · vault {vault} · {checked} · {live}',
  'conexión en vivo activa': 'live connection active',
  'sin conexión en vivo, se comprueba cada minuto': 'no live connection, checked every minute',
  'Reintentar fallidos': 'Retry failed',
  'sin servidor configurado': 'no server configured',

  // shell/views/sync/ProportionBar.tsx
  '{count} ficheros en el vault': '{count} files in the vault',

  // shell/views/sync/SyncLogTable.tsx
  'Filtrar registro': 'Filter log',
  'Buscar por ruta': 'Search by path',
  'Buscar por ruta…': 'Search by path…',
  'Fichero: {path} ✕': 'File: {path} ✕',
  'Copiar registro': 'Copy log',
  'Exportar…': 'Export…',
  'Registro de sincronización': 'Sync log',
  'Hora': 'Time',
  'Dirección': 'Direction',
  'Acción': 'Action',
  'Ruta': 'Path',
  'Tamaño': 'Size',
  'Detalle': 'Detail',
  'No hay entradas que coincidan con el filtro.': 'No entries match the filter.',
  'Movido a {path}': 'Moved to {path}',
  'Movido': 'Moved',
  'Conflicto → copia {path}': 'Conflict → copy {path}',
  'Conflicto': 'Conflict',

  // shell/views/sync/SyncView.tsx
  'No se ha podido copiar el registro: el portapapeles no está disponible': 'Could not copy the log: the clipboard is not available',
  'No se ha podido copiar el registro': 'Could not copy the log',

  // shell/views/sync/VaultMap.tsx
  'Mapa del vault': 'Vault map',
  ' · {count} con error': ' · {count} failed',

  // shell/views/sync/sync-model.ts
  'sincronizado': 'synced',
  'sincronizados': 'synced',
  'pendiente': 'pending',
  'pendientes': 'pending',
  'con error': 'failed',
  'en conflicto': 'in conflict',
  'excluido': 'excluded',
  'excluidos': 'excluded',
  'Con error': 'Failed',
  'En conflicto': 'In conflict',
  'Subido': 'Uploaded',
  'Bajado': 'Downloaded',
  'Borrado en el servidor': 'Deleted on server',
  'Borrado aquí': 'Deleted here',
  'Fusionado': 'Merged',
  'Falló': 'Failed',
  'Recuperado': 'Recovered',
  'Ciclo': 'Cycle',
  'Se vuelve a comparar todo': 'Everything is compared again',
  'En línea': 'Online',
  'Todo': 'All',
  'Subidas': 'Uploads',
  'Bajadas': 'Downloads',
  'Fallos': 'Failures',
  'Ciclos': 'Cycles',
  'hace {seconds} s': '{seconds} s ago',
  'hace {count} min': '{count} min ago',
  'hace {count} h': '{count} h ago',
  'hace {count} d': '{count} d ago',
  'Sin conexión con el servidor': 'No connection to the server',
  'Error de sincronización · {detail}': 'Sync error · {detail}',
  '1 fichero no se ha podido sincronizar': '1 file could not be synced',
  '{count} ficheros no se han podido sincronizar': '{count} files could not be synced',
  'Sincronizando 1 fichero': 'Syncing 1 file',
  'Sincronizando {count} ficheros': 'Syncing {count} files',
  '1 pendiente de subir': '1 waiting to upload',
  '{count} pendientes de subir': '{count} waiting to upload',
  'Todo sincronizado': 'Everything synced',
  ' · 1 intento': ' · 1 attempt',
  ' · {count} intentos': ' · {count} attempts',
  'Fallo al sincronizar': 'Sync failed',
  '{head} · {relative} (versión {version})': '{head} · {relative} (version {version})',
  '{head} · sin sincronizar': '{head} · not synced',

  // vault/config.ts
  'Los iconos solo se pueden poner en carpetas de la raíz; «{folder}» no lo es.': 'Icons can only be set on root folders; “{folder}” is not one.',

  // vault/names.ts
  'El nombre no puede contener \\ / : * ? " < > |. Quítalo y vuelve a intentarlo.': 'The name cannot contain \\ / : * ? " < > |. Remove it and try again.',
  'Escribe un nombre para la nota.': 'Enter a name for the note.',
  'Ya existe una nota «{existing}» aquí. Elige otro nombre.': 'A note “{existing}” already exists here. Choose another name.',
  'Ya existe una carpeta «{existing}» aquí. Elige otro nombre.': 'A folder “{existing}” already exists here. Choose another name.',
  'El nombre no puede acabar con «.» ni con espacio. Quítalo y vuelve a intentarlo.': 'The name cannot end with “.” or a space. Remove it and try again.',
  'El nombre no puede ser «.» ni «..». Cambia el nombre.': 'The name cannot be “.” or “..”. Change the name.',
  'El nombre contiene un carácter de control. Quítalo y vuelve a intentarlo.': 'The name contains a control character. Remove it and try again.',
  'El nombre «{name}» está reservado en Windows. Cambia el nombre.': 'The name “{name}” is reserved on Windows. Change the name.',
  'El nombre supera los 255 bytes. Acórtalo y vuelve a intentarlo.': 'The name exceeds 255 bytes. Shorten it and try again.',
  'El nombre «{name}» no es válido. Cambia el nombre.': 'The name “{name}” is not valid. Change the name.',

  // App.tsx
  'La nota «{path}» ya no está disponible.': 'The note “{path}” is no longer available.',
  'No se ha podido abrir «{path}»: {detail}': 'Could not open “{path}”: {detail}',

  // vault/ops.ts
  'No se puede usar una carpeta oculta (empieza por punto) como destino. Elige otra.': 'A hidden folder (starting with a dot) cannot be used as a destination. Choose another.',
  'El nombre no puede empezar por punto. Quítalo y vuelve a intentarlo.': 'The name cannot start with a dot. Remove it and try again.',
  'No se puede mover «{path}» dentro de sí misma. Elige otra carpeta.': 'Cannot move “{path}” into itself. Choose another folder.',
  'No se puede duplicar la carpeta «{path}»: elige una nota o un fichero.': 'Cannot duplicate the folder “{path}”: choose a note or a file.',
  'No se ha podido mover «{from}» a la papelera: {detail}. Se movieron {done} de {total} ficheros; el resto queda como estaba.': 'Could not move “{from}” to trash: {detail}. {done} of {total} files were moved; the rest is unchanged.',
  'No se ha podido mover «{from}» a «{to}»: {detail}. Se movieron {done} de {total} ficheros; el resto queda como estaba.': 'Could not move “{from}” to “{to}”: {detail}. {done} of {total} files were moved; the rest is unchanged.',

};
