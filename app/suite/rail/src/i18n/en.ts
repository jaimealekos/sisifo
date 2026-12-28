// Inglés del rail de Sísifo, ordenado por fichero de origen.
import type { Messages } from '@suite/ui';

export const EN: Messages = {
  // AboutDialog.tsx
  'Acerca de Sísifo': 'About Sísifo',
  'Sísifo {version}': 'Sísifo {version}',
  '(versión desconocida)': '(unknown version)',
  'Créditos': 'Credits',
  'Idea, diseño y dirección': 'Idea, design and direction',
  'Código fuente': 'Source code',
  'Licencia MIT': 'MIT license',
  'Componentes de terceros: TERCEROS.md': 'Third-party components: TERCEROS.md',
  'Compilada el {date}': 'Built on {date}',
  'Compilada el {date} ({commit})': 'Built on {date} ({commit})',
  'Compilación sin identificar': 'Unidentified build',

  // program.ts
  'Correo, agenda, notas, tareas y contactos en una sola ventana de Windows':
    'Mail, calendar, notes, to-dos and contacts in a single Windows window',
  'Abre hasta seis cuentas de correo en pestañas: Gmail, Outlook, Proton o Fastmail. La agenda se sincroniza con Google, iCloud y cualquier servidor CalDAV. Las notas y las tareas son ficheros Markdown en el disco. Cada parte se puede quitar si no se usa.':
    'Opens up to six mail accounts in tabs: Gmail, Outlook, Proton or Fastmail. The calendar syncs with Google, iCloud and any CalDAV server. Notes and to-dos are Markdown files on disk. Any part you do not use can be removed.',

  // AppButton.tsx
  'Abierta como app independiente': 'Open as a standalone app',
  'Error: {detail}': 'Error: {detail}',

  // LockedScreen.tsx
  '{app} no ha arrancado': '{app} did not start',
  'La ventana independiente se ha cerrado, pero {app} no ha podido arrancar dentro de Sísifo: {error}. Detalles en datos\\Sisifo\\sisifo.log, en la carpeta de Sísifo.':
    'The standalone window has closed, but {app} could not start inside Sísifo: {error}. Details in datos\\Sisifo\\sisifo.log, in Sísifo’s folder.',
  'Minimizar': 'Minimise',
  'Restaurar': 'Restore',
  'Maximizar': 'Maximise',
  'Cerrar': 'Close',
  'Cerrando {app}…': 'Closing {app}…',
  'Abriendo {app}…': 'Opening {app}…',
  'Reintentar': 'Retry',
  'Cerrarla y abrir aquí': 'Close it and open here',
  '{app} está abierta como app independiente': '{app} is open as a standalone app',
  'Mientras esa ventana siga abierta, {app} no puede abrirse aquí: las dos usarían los mismos datos a la vez.':
    'While that window is open, {app} cannot be opened here: both would use the same data at once.',
  '{app} guardará lo pendiente antes de cerrarse.': '{app} will save pending changes before closing.',

  // OptionsDialog.tsx
  'Lo usa otro programa: elige otro': 'Another program uses it: choose another',
  'Ctrl+Alt es AltGr en el teclado español: añade Mayús':
    'Ctrl+Alt is AltGr on the Spanish keyboard: add Shift',
  'Repetido en otra app': 'Repeated in another app',
  'Hace falta Ctrl o Alt y una tecla': 'Ctrl or Alt and a key are required',
  'Mayús': 'Shift',
  'Atajo de {app}: pulsa la combinación. Esc cancela, Supr lo quita.':
    'Shortcut for {app}: press the keys. Esc cancels, Del removes it.',
  'Atajo de {app}: {keys}. Pulsa para cambiarlo.': 'Shortcut for {app}: {keys}. Click to change it.',
  'sin atajo': 'no shortcut',
  'Pulsa la combinación…': 'Press the keys…',
  'Sin atajo': 'No shortcut',
  'Opciones': 'Options',
  'Tus apps': 'Your apps',
  'Quita las que no uses. Sus datos se conservan.': 'Remove the ones you don’t use. Their data is kept.',
  'Tiene que quedar al menos una': 'At least one must remain',
  '{app} en Sísifo': '{app} in Sísifo',
  'Apariencia': 'Appearance',
  'Idioma': 'Language',
  'Cambiará al reiniciar Sísifo.': 'It will change when Sísifo restarts.',
  'Reiniciar ahora': 'Restart now',
  'El de Windows': 'Windows default',
  'Español': 'Spanish',
  'English': 'English',
  'Al encender el ordenador': 'When the computer starts',
  'Abrir Sísifo con Windows': 'Open Sísifo with Windows',
  'Se queda en la bandeja, junto al reloj, sin abrir ventana.':
    'It stays in the tray, next to the clock, without opening a window.',
  'Atajos de teclado': 'Keyboard shortcuts',
  'Dentro de Sísifo: Alt+1…{count} cambia de app; Ctrl+↑ y Ctrl+↓, la anterior y la siguiente':
    'Inside Sísifo: Alt+1…{count} switches app; Ctrl+↑ and Ctrl+↓, previous and next',

  // Rail.tsx
  'Apps de Sísifo': 'Sísifo apps',
  'Menú de Sísifo': 'Sísifo menu',

  // SuiteMenu.tsx
  'Salir': 'Quit',

  // ThemeChoice.tsx
  'Claro': 'Light',
  'Oscuro': 'Dark',
  'Tema': 'Theme',
  'El correo usa sus colores normales.': 'Mail uses its normal colours.',

  // WaitingScreen.tsx
  'Comprobando…': 'Checking…',
  'No quedan reintentos automáticos.': 'No automatic retries left.',
  'Nuevo intento en {time}': 'Next try in {time}',
  '{app} no puede leer su carpeta': '{app} cannot read its folder',
  '{app} no puede leer sus carpetas': '{app} cannot read its folders',
  'Puede que la unidad de red aún no esté montada. {app} arrancará en cuanto responda.':
    'The network drive may not be mounted yet. {app} will start as soon as it responds.',
  'Puede que las unidades de red aún no estén montadas. {app} arrancará en cuanto respondan.':
    'The network drives may not be mounted yet. {app} will start as soon as they respond.',
  'Reintentar ahora': 'Retry now',
  'Abrir igualmente': 'Open anyway',

  // WelcomeGate.tsx
  'No se pudo abrir la bienvenida': 'Could not open the welcome',
  'No se pudieron cargar las opciones de Sísifo.': 'Could not load Sísifo options.',

  // WelcomeScreen.tsx
  'No se pudo empezar. Inténtalo de nuevo.': 'Could not start. Try again.',
  'Elige qué quieres usar; podrás cambiarlo en Opciones.': 'Choose what you want to use; you can change it in Options.',
  'Empezar': 'Get started',
  'Probar con datos de ejemplo': 'Try with sample data',
  'Cada app te pedirá lo suyo la primera vez que la abras: tu cuenta, tu calendario o una carpeta.':
    'Each app will ask for its own setup the first time you open it: your account, your calendar or a folder.',

  // BackupSection.tsx
  'No se pudo hacer la copia.': 'Could not make the copy.',
  'No se pudo leer la copia.': 'Could not read the copy.',
  'No se pudo restaurar la copia.': 'Could not restore the copy.',
  'Copia de seguridad': 'Backup',
  'Incluir contraseñas': 'Include passwords',
  'Quien tenga este fichero podrá usarlas.': 'Anyone with this file will be able to use them.',
  'Si no las incluyes, tendrás que volver a escribirlas al restaurar.':
    'If you leave them out, you will have to type them again after restoring.',
  'Guardar copia…': 'Save backup…',
  'Restaurar…': 'Restore…',
  'Leyendo la copia…': 'Reading the backup…',
  'Preparando la copia…': 'Preparing the backup…',
  'Copiando {files} de {totalFiles}…': 'Copying {files} of {totalFiles}…',
  'Progreso de la copia': 'Backup progress',
  'Cancelar': 'Cancel',
  'Copia guardada en {file}': 'Backup saved to {file}',
  'No se pudo copiar todo:': 'Some items were not copied:',
  'Copia cancelada.': 'Backup cancelled.',
  'Restaurar copia': 'Restore backup',
  'Fecha': 'Date',
  'Apps': 'Apps',
  'Carpetas': 'Folders',
  'Ninguna': 'None',
  'Se sustituirá lo que hay ahora. Lo actual se guarda en {carpeta}':
    'What is there now will be replaced. The current data is saved in {carpeta}',
  'Restaurando…': 'Restoring…',
  'Restaurar y reiniciar': 'Restore and restart',

  // DemoBanner.tsx
  'Salir de los datos de ejemplo': 'Leave the sample data',
  'Datos de ejemplo. Salir': 'Sample data. Leave',

  // DemoSection.tsx
  'Se reinicia Sísifo con datos inventados. Nada de lo que hagas se conserva.':
    'Sísifo restarts with made-up data. Nothing you do is kept.',

  // OpenWithSection.tsx
  'Abrir desde otros programas': 'Open from other programs',
  'Ofrecer Sísifo para citas, contactos y direcciones de correo':
    'Offer Sísifo for appointments, contacts and email addresses',
  'Elegir en Windows': 'Choose in Windows',

  // PinScreen.tsx
  'No se pudo comprobar el PIN.': 'Could not check the PIN.',
  'PIN incorrecto': 'Incorrect PIN',
  'Escribe tu PIN': 'Enter your PIN',
  'Prueba otra vez en {time}': 'Try again in {time}',
  'Desbloquear': 'Unlock',
  'Salir de Sísifo': 'Quit Sísifo',
  '¿Lo has olvidado? Cierra Sísifo y borra la línea "pin" de datos\\Sisifo\\settings.json.':
    'Forgotten it? Quit Sísifo and delete the "pin" line from datos\\Sisifo\\settings.json.',

  // PinSection.tsx
  '1 minuto': '1 minute',
  '{minutes} minutos': '{minutes} minutes',
  'Escribe el PIN actual.': 'Enter the current PIN.',
  'El PIN debe tener entre 4 y 12 cifras.': 'The PIN must have 4 to 12 digits.',
  'Los PIN no coinciden.': 'The PINs do not match.',
  'No se pudo guardar el PIN.': 'Could not save the PIN.',
  'Bloqueo': 'Lock',
  'Evita que alguien curiosee. No cifra tus datos.': 'Stops someone snooping. It does not encrypt your data.',
  'Cambiar…': 'Change…',
  'Quitar…': 'Remove…',
  'Poner PIN…': 'Set PIN…',
  'Pedirlo tras': 'Ask for it after',
  'sin usarlo': 'without using it',
  'PIN actual': 'Current PIN',
  'PIN nuevo': 'New PIN',
  'Repite el PIN': 'Repeat PIN',
  'Quitar PIN': 'Remove PIN',
  'Guardar': 'Save',

  // SearchPalette.tsx
  'Buscar en todo': 'Search everywhere',
  'Resultados': 'Results',
  'Escribe al menos dos caracteres': 'Type at least two characters',
  'Sin resultados': 'No results',
  'Buscando…': 'Searching…',
  'No se pudo buscar en {app}': 'Could not search {app}',
  'No se pudo buscar.': 'Could not search.',

  // main.tsx
  'No se pudieron abrir las opciones.': 'Could not open the options.',
  'No se pudo guardar el cambio.': 'Could not save the change.',
  'Buscando en {count} apps': 'Searching in {count} apps',
};
