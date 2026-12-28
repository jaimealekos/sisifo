// Traducciones al inglés de Memento app. Claves: texto en castellano; orden por fichero origen.
import type { Messages } from '../../../../suite-ui/src/i18n/index.ts';

export const EN: Messages = {
  // App.tsx
  'Deshacer': 'Undo',
  'No se ha encontrado el evento.': 'The event was not found.',
  '1 evento importado.': '1 event imported.',
  '{count} eventos importados.': '{count} events imported.',
  'No se importó ningún evento.': 'No event was imported.',
  'Exportado en {path}.': 'Exported to {path}.',
  'Ir al calendario': 'Go to calendar',
  '¿Quitar «{name}» de Memento?': 'Remove “{name}” from Memento?',
  'Cancelar': 'Cancel',
  'Quitar': 'Remove',
  'Se borran de este equipo sus eventos. En el servidor no se borra nada y puedes volver a añadirlo.':
    'Its events are deleted from this computer. Nothing is deleted on the server, and you can add it again.',

  // components/WindowControls.tsx
  'Minimizar': 'Minimise',
  'Maximizar': 'Maximise',
  'Cerrar': 'Close',

  // datepicker/DateTimeField.tsx
  'Todo el día, {date}': 'All day, {date}',
  'Todo el día, {start} a {end}': 'All day, {start} to {end}',
  '{date}, {start} a {end}': '{date}, {start} to {end}',
  'Fecha': 'Date',
  'Inicio': 'Start',
  'Fin': 'End',
  'Fecha y hora: {text}. Cambiar': 'Date and time: {text}. Change',
  '{field}: {text}. Cambiar': '{field}: {text}. Change',

  // datepicker/DateTimePicker.tsx
  'Todo el día, {date}.': 'All day, {date}.',
  '{date}, todo el día': '{date}, all day',
  'Inicio {start}. Fin {end}.': 'Start {start}. End {end}.',
  'Termina al día siguiente ({date}).': 'Ends the next day ({date}).',
  'Las {time} no existen ese día por el cambio de hora. Queda a las {landing}.':
    '{time} does not exist on that day because of the clock change. It is set to {landing}.',
  'En hora de {zone}: {start}–{end} ({date}).': 'In {zone} time: {start}–{end} ({date}).',
  'Fecha y hora del evento': 'Event date and time',
  'Qué cambiar': 'What to change',
  '{side}, {value}': '{side}, {value}',
  'Fin · {duration}': 'End · {duration}',
  'Hora de inicio': 'Start time',
  'Hora de fin': 'End time',
  'Escribe la hora como 9:30 o 21:00.': 'Enter the time as 9:30 or 21:00.',
  'Mover el evento a hoy (T)': 'Move the event to today (T)',
  'Hoy': 'Today',
  'Mover el evento a mañana (M)': 'Move the event to tomorrow (M)',
  'Mañana': 'Tomorrow',
  'Mover el evento una semana más tarde (S)': 'Move the event one week later (S)',
  '+1 semana': '+1 week',
  'Todo el día': 'All day',
  'Listo': 'Done',

  // datepicker/MonthGrid.tsx
  'lunes': 'Monday',
  'martes': 'Tuesday',
  'miércoles': 'Wednesday',
  'jueves': 'Thursday',
  'viernes': 'Friday',
  'sábado': 'Saturday',
  'domingo': 'Sunday',
  'enero': 'January',
  'febrero': 'February',
  'marzo': 'March',
  'abril': 'April',
  'mayo': 'May',
  'junio': 'June',
  'julio': 'July',
  'agosto': 'August',
  'septiembre': 'September',
  'octubre': 'October',
  'noviembre': 'November',
  'diciembre': 'December',
  '{weekday}, {day} de {month} de {year}': '{weekday}, {day} {month} {year}',
  'Mes anterior': 'Previous month',
  'Re Pág': 'PgUp',
  'Mes siguiente': 'Next month',
  'Av Pág': 'PgDn',
  'Semana {week}': 'Week {week}',
  ', hoy': ', today',
  ', inicio': ', start',
  ', fin': ', end',
  ', dentro del evento': ', within the event',
  'no disponible': 'unavailable',
  'elegir': 'choose',

  // datepicker/rangeEdit.ts
  'ene': 'Jan',
  'feb': 'Feb',
  'mar': 'Mar',
  'abr': 'Apr',
  'may': 'May',
  'jun': 'Jun',
  'jul': 'Jul',
  'ago': 'Aug',
  'sept': 'Sept',
  'oct': 'Oct',
  'nov': 'Nov',
  'dic': 'Dec',
  'La fecha de fin es anterior a la de inicio. Cambia una de las dos.':
    'The end date is before the start date. Change one of them.',
  'La hora de fin es anterior a la de inicio. Cambia una de las dos.':
    'The end time is before the start time. Change one of them.',
  '{time} ({count}.ª)': '{time} (repeat {count})',
  'Todo el día · {date}': 'All day · {date}',
  '{start} – {end}{year} · todo el día': '{start} – {end}{year} · all day',
  '{start} – {end} · todo el día': '{start} – {end} · all day',

  // event/AlarmRows.tsx
  'Al empezar': 'At start',
  '5 min antes': '5 min before',
  '10 min antes': '10 min before',
  '15 min antes': '15 min before',
  '30 min antes': '30 min before',
  '1 h antes': '1 h before',
  '1 día antes': '1 day before',
  'Aviso {number}': 'Reminder {number}',
  'Quitar aviso {number}': 'Remove reminder {number}',
  'Añadir aviso': 'Add reminder',

  // event/CalendarRow.tsx
  'Calendario': 'Calendar',
  'Míos': 'Mine',
  'Compartidos': 'Shared',

  // event/DeleteDialog.tsx
  '¿Eliminar el evento?': 'Delete the event?',
  'Se eliminará «{title}».': '“{title}” will be deleted.',
  'Eliminar': 'Delete',

  // event/EventCard.tsx
  '{minutes} min antes': '{minutes} min before',
  '{hours} h antes': '{hours} h before',
  '{days} días antes': '{days} days before',
  'Editar': 'Edit',
  'Duplicar': 'Duplicate',
  'Supr': 'Del',
  'Cancelado': 'Cancelled',
  'Provisional': 'Tentative',
  'Se repite': 'Repeats',
  'Calendario de solo lectura': 'Read-only calendar',

  // event/EventEditor.tsx
  'Repetición': 'Repeat',
  'Se guardará como «{title}»': 'It will be saved as “{title}”',
  'Nuevo evento': 'New event',
  'Duplicar evento': 'Duplicate event',
  'Editar evento': 'Edit event',
  'Título': 'Title',
  'Lugar': 'Location',
  'Descripción': 'Description',
  'Descartar cambios': 'Discard changes',
  'Guardar': 'Save',

  // event/OptionalRow.tsx
  'Añadir {field}': 'Add {field}',

  // event/RepeatCustomPanel.tsx
  'Cada': 'Every',
  'Intervalo': 'Interval',
  'Unidad': 'Unit',
  'días': 'days',
  'semanas': 'weeks',
  'meses': 'months',
  'años': 'years',
  'Nunca': 'Never',
  'El': 'On',
  'Fin de repetición': 'Repeat end',
  'AAAA-MM-DD': 'YYYY-MM-DD',
  'Tras': 'After',
  'Número de veces': 'Number of times',
  'veces': 'times',

  // event/RepeatSection.tsx
  'No se repite': 'Does not repeat',
  'Cada día laborable (lun–vie)': 'Every weekday (Mon–Fri)',
  'Personalizada…': 'Custom…',

  // event/ScopeDialog.tsx
  'Solo este': 'This one only',
  'Solo este evento.': 'This event only.',
  'Este y los siguientes': 'This and following',
  'Desde este evento en adelante.': 'From this event onwards.',
  'Todos': 'All',
  'Toda la serie, también los pasados.': 'The whole series, including past events.',
  '¿Qué eventos quieres eliminar?': 'Which events do you want to delete?',
  '¿A qué eventos quieres aplicar el cambio?': 'Which events do you want to apply the change to?',
  'Este evento se repite': 'This event repeats',
  'Alcance': 'Scope',
  'Aplicar': 'Apply',

  // event/SearchPalette.tsx
  'No se pudo buscar. Inténtalo de nuevo.': 'Could not search. Try again.',
  'Buscar': 'Search',
  'Buscar eventos, fechas o comandos…': 'Search events, dates or commands…',
  '1 resultado': '1 result',
  '{count} resultados': '{count} results',
  'Nada coincide con «{query}».': 'Nothing matches “{query}”.',
  'Resultados': 'Results',
  'Próximos': 'Upcoming',
  'Pasados': 'Past',
  'Ver {count} más': 'Show {count} more',

  // event/recurrenceText.ts
  'primer': 'first',
  'segundo': 'second',
  'tercer': 'third',
  'cuarto': 'fourth',
  'quinto': 'fifth',
  'último': 'last',
  '{items} y {last}': '{items} and {last}',
  'Todo el día · {weekday}, {day} de {month}': 'All day · {weekday}, {day} {month}',
  'Del {startWeekday} {startDay} al {endWeekday} {endDay} de {month}':
    'From {startWeekday} {startDay} to {endWeekday} {endDay} {month}',
  'Del {startWeekday} {startDay} de {startMonth} al {endWeekday} {endDay} de {endMonth}':
    'From {startWeekday} {startDay} {startMonth} to {endWeekday} {endDay} {endMonth}',
  '{weekday}, {day} de {month} · {start}–{end}': '{weekday}, {day} {month} · {start}–{end}',
  'el {weekday}': '{weekday}',
  'Cada semana {days}': 'Every week on {days}',
  'Cada {interval} semanas {days}': 'Every {interval} weeks on {days}',
  'Cada mes el {position} {weekday}': 'Every month on the {position} {weekday}',
  'Cada {interval} meses el {position} {weekday}': 'Every {interval} months on the {position} {weekday}',
  'Cada mes el día {day}': 'Every month on day {day}',
  'Cada {interval} meses el día {day}': 'Every {interval} months on day {day}',
  'Cada mes {days}': 'Every month on {days}',
  'Cada {interval} meses {days}': 'Every {interval} months on {days}',
  'Cada año el {day} de {month}': 'Every year on {day} {month}',
  'Cada {interval} años el {day} de {month}': 'Every {interval} years on {day} {month}',
  'Cada día': 'Every day',
  'Cada {interval} días': 'Every {interval} days',
  '{text}, {count} vez': '{text}, {count} time',
  '{text}, {count} veces': '{text}, {count} times',
  '{text}, hasta el {date}': '{text}, until {date}',

  // event/repeatRule.ts
  '{day} de {month} de {year}': '{day} {month} {year}',
  'Escribe un número entre 1 y {max}.': 'Enter a number between 1 and {max}.',
  'Escribe un número de veces entre 1 y {max}.': 'Enter a number of times between 1 and {max}.',
  'Escribe la fecha como 2026-12-31.': 'Enter the date as 2026-12-31.',
  'La repetición termina antes de que empiece el evento. Elige una fecha posterior al {date}.':
    'The repeat ends before the event starts. Choose a date after {date}.',

  // event/useEditorDraft.ts
  'El evento debe durar al menos un día.': 'The event must last at least one day.',
  'Escribe un título para el evento.': 'Enter a title for the event.',

  // layout/format.ts
  '{month} {year}': '{month} {year}',
  'Ayer': 'Yesterday',

  // sidebar/CalendarList.tsx
  'Solo lectura': 'Read-only',
  'Opciones de {name}': 'Options for {name}',
  'Aún no tienes calendarios.': 'You do not have any calendars yet.',
  'Añadir calendario': 'Add calendar',

  // sidebar/CalendarMenu.tsx
  'Azul': 'Blue',
  'Celeste': 'Sky blue',
  'Verde': 'Green',
  'Mostaza': 'Mustard',
  'Rojo': 'Red',
  'Fucsia': 'Fuchsia',
  'Rosa': 'Pink',
  'Gris': 'Grey',
  'Violeta': 'Purple',
  'Naranja': 'Orange',
  'Verde azulado': 'Teal',
  'Marrón': 'Brown',
  'Escribe un color como #005DE0.': 'Enter a colour like #005DE0.',
  'Color del calendario': 'Calendar colour',
  'Color personalizado': 'Custom colour',
  'Selector de color personalizado': 'Custom colour picker',
  '¿Quitar «{name}» de la sincronización?': 'Remove “{name}” from sync?',
  'Mostrar todos': 'Show all',
  'Mostrar solo este': 'Show only this one',
  'Alt+clic': 'Alt+click',
  'Destacar en la vista mes': 'Highlight in month view',
  'Renombrar': 'Rename',
  'Color': 'Colour',
  'Importar .ics…': 'Import .ics…',
  'Exportar .ics…': 'Export .ics…',
  'Quitar de la sincronización…': 'Remove from sync…',
  'Nombre del calendario': 'Calendar name',
  'Escribe un nombre para el calendario.': 'Enter a name for the calendar.',

  // sidebar/MiniMonth.tsx
  '{month} de {year}': '{month} {year}',
  'Mini calendario': 'Mini calendar',
  'Mini calendario, {month}': 'Mini calendar, {month}',
  'Semana': 'Week',

  // sidebar/Sidebar.tsx
  'El servidor necesita la contraseña.': 'The server needs the password.',
  '1 evento cambió aquí y en el servidor a la vez.': '1 event changed here and on the server at the same time.',
  '{count} eventos cambiaron aquí y en el servidor a la vez.':
    '{count} events changed here and on the server at the same time.',
  'Resolver': 'Resolve',
  'No se pudo sincronizar: {detail}': 'Could not sync: {detail}',
  'No se pudo sincronizar «{name}»: {detail}': 'Could not sync “{name}”: {detail}',
  'Reintentar': 'Retry',
  'Sin conexión · 1 cambio pendiente': 'No connection · 1 pending change',
  'Sin conexión · {count} cambios pendientes': 'No connection · {count} pending changes',
  'Sin conexión': 'No connection',
  'Todos los calendarios están ocultos.': 'All calendars are hidden.',
  'Calendarios': 'Calendars',
  'Ocultar calendarios': 'Hide calendars',
  'Ctrl+Mayús+L': 'Ctrl+Shift+L',

  // shell/AddCalendar.tsx

  // shell/ConflictNotice.tsx
  'Este evento cambió en dos sitios': 'This event changed in two places',
  '«{title}» se modificó en este equipo y en el servidor a la vez.':
    '“{title}” was modified on this computer and on the server at the same time.',
  'Reaplicar mi cambio': 'Reapply my change',
  'Descartar': 'Discard',

  // shell/OpenTargetDialog.tsx
  'Importar eventos': 'Import events',
  '(Sin título)': '(No title)',
  'Eventos de {file}': 'Events in {file}',
  'Eventos del fichero': 'Events in the file',
  'Ya está en Memento': 'Already in Memento',
  'Los eventos que ya están en Memento no se importarán.': 'Events already in Memento will not be imported.',
  'No hay ningún calendario donde importar.': 'There is no calendar to import into.',
  'Todos los eventos ya están en Memento.': 'All events are already in Memento.',
  'Importando…': 'Importing…',
  'Importar': 'Import',

  // shell/ConnectProvider.tsx
  'Añadir 1 calendario': 'Add 1 calendar',
  'Añadir {count} calendarios': 'Add {count} calendars',
  'Calendarios disponibles': 'Available calendars',
  'Ya añadido': 'Already added',
  'Más información': 'More information',
  'Servidor': 'Server',
  'https://nube.ejemplo.com': 'https://cloud.example.com',
  'tu@dominio.com': 'you@example.com',
  'tu-usuario': 'your-username',
  'Ocultar contraseña': 'Hide password',
  'Mostrar contraseña': 'Show password',
  'Buscando…': 'Searching…',
  'Buscar calendarios': 'Search for calendars',
  'Añadiendo…': 'Adding…',
  'Añadir calendarios': 'Add calendars',
  'https://… o webcal://…': 'https://… or webcal://…',
  'Suscribiendo…': 'Subscribing…',
  'Suscribirse': 'Subscribe',
  'Esperando la autorización': 'Waiting for authorisation',
  'Esperando la autorización en el navegador…': 'Waiting for authorisation in the browser…',
  'Se abrirá el navegador para que autorices a Memento a ver y editar tus calendarios de Google.':
    'The browser will open so you can authorise Memento to view and edit your Google calendars.',
  'Continuar en el navegador': 'Continue in the browser',
  'Dirección secreta en formato iCal': 'Secret address in iCal format',
  'Nombre': 'Name',
  'En Google Calendar: Configuración del calendario → Integrar el calendario. Se añade en modo solo lectura.':
    'In Google Calendar: Settings → Integrate calendar. It is added in read-only mode.',
  'Solo ver': 'View only',
  'Ver y editar': 'View and edit',
  'Para ver y editar hace falta un ID de cliente de Google; se configura en Ajustes.':
    'To view and edit you need a Google client ID; it is set in Settings.',
  'Atrás': 'Back',

  // shell/FirstRun.tsx
  'Tu agenda': 'Your calendar',
  'Elige dónde tienes tu calendario.': 'Choose where your calendar is.',

  // shell/calendar-providers.ts
  'Correo': 'Email',
  'Con un ID de cliente de Google puedes ver y editar; sin él, puedes ver un calendario en formato iCal.':
    'With a Google client ID you can view and edit; without one, you can view a calendar in iCal format.',
  'Apple': 'Apple',
  'Usa una contraseña de app, no la de tu cuenta: account.apple.com → Inicio de sesión y seguridad → Contraseñas de apps.':
    'Use an app password, not your account password: account.apple.com → Sign-In and Security → App Passwords.',
  'Usuario': 'Username',
  'Usa una contraseña de aplicación en Ajustes → Seguridad.': 'Use an app password in Settings → Security.',
  'Si tienes la verificación en dos pasos, usa una contraseña de aplicación de Zoho (Mi cuenta → Seguridad).':
    'If you have two-step verification enabled, use a Zoho app password (My Account → Security).',
  'Usa una contraseña de aplicación en Settings → Privacy & Security.':
    'Use an app password in Settings → Privacy & Security.',
  'Otro servidor CalDAV': 'Other CalDAV server',
  'Cualquier servidor compatible con CalDAV.': 'Any CalDAV-compatible server.',
  'Pega la dirección de tu servidor CalDAV.': 'Paste the address of your CalDAV server.',
  'Solo ver un calendario (.ics)': 'View a calendar only (.ics)',
  'Suscripción de solo lectura a una dirección .ics.': 'Read-only subscription to an .ics address.',
  'Dirección': 'Address',
  'Las suscripciones son de solo lectura.': 'Subscriptions are read-only.',
  'Proveedor de calendario desconocido: «{id}».': 'Unknown calendar provider: “{id}”.',
  'La dirección del servidor no es válida.': 'The server address is not valid.',
  'La dirección debe usar https://. Solo se admite http:// en localhost o 127.0.0.1.':
    'The address must use https://. http:// is only allowed on localhost or 127.0.0.1.',
  'La dirección no es válida. Debe empezar por https:// o webcal://.':
    'The address is not valid. It must start with https:// or webcal://.',
  'Escribe tu correo.': 'Enter your email.',
  'Escribe el usuario.': 'Enter the username.',
  'Ese correo no es válido. Revisa que sea como nombre@dominio.com.':
    'That email is not valid. Check that it looks like name@domain.com.',
  'Escribe la contraseña.': 'Enter the password.',
  'Escribe el servidor.': 'Enter the server.',
  'No se encontraron calendarios en Zoho Calendar. Pega la URL de un calendario en «Servidor» (Zoho no permite descubrirlos).':
    'No calendars found in Zoho Calendar. Paste a calendar URL in “Server” (Zoho does not allow discovering them).',
  'No se encontraron calendarios en el servidor. Comprueba la dirección y los datos de acceso.':
    'No calendars found on the server. Check the address and sign-in details.',
  'No se encontraron calendarios en {name}. Comprueba los datos y vuelve a intentarlo.':
    'No calendars found in {name}. Check the details and try again.',

  // shell/messages.ts
  'Ha ocurrido un error inesperado. Vuelve a intentarlo.': 'An unexpected error occurred. Try again.',

  // shell/PasswordPrompt.tsx
  'Entra en {account}': 'Sign in to {account}',
  'Vuelve a entrar en {account}': 'Sign in to {account} again',
  'Entrar': 'Sign in',
  'Escribe la contraseña de CalDAV para sincronizar. Se guarda cifrada en este equipo.':
    'Enter the CalDAV password to sync. It is stored encrypted on this computer.',
  'El servidor ha rechazado la contraseña guardada. Escríbela de nuevo para seguir sincronizando.':
    'The server rejected the saved password. Enter it again to keep syncing.',
  'Contraseña': 'Password',

  // shell/ProviderList.tsx
  'Proveedores de calendario': 'Calendar providers',

  // shell/Settings.tsx
  'General': 'General',
  'Apariencia': 'Appearance',
  'Sincronización': 'Sync',
  'Notificaciones': 'Notifications',
  'Acerca de': 'About',
  'Escribe un número entre 1 y 120.': 'Enter a number between 1 and 120.',
  'Ajustes': 'Settings',
  'Secciones de ajustes': 'Settings sections',
  'Números de semana': 'Week numbers',
  'Muestra la semana del año en la vista mes y en el mini-mes.':
    'Show the week of the year in month view and the mini month.',
  'Contraseñas portátiles': 'Portable passwords',
  'Las contraseñas de tus calendarios siguen valiendo si copias la carpeta de Sísifo a otro equipo, pero quien tenga la carpeta puede leerlas. Desactivado, las protege Windows y solo valen en este equipo.':
    'Your calendar passwords still work if you copy the Sísifo folder to another computer, but anyone with the folder can read them. When off, Windows protects them and they only work on this computer.',
  'Skin': 'Skin',
  'Memento (por defecto)': 'Memento (default)',
  'Sincronizando…': 'Syncing…',
  'Sincronizado': 'Synced',
  'Sin cuenta': 'No account',
  'minutos': 'minutes',
  'ID de cliente': 'Client ID',
  'Secreto de cliente': 'Client secret',
  'Sincronizar ahora': 'Sync now',
  'Avisos de eventos': 'Event reminders',
  'Muestra una notificación de Windows con cada aviso.': 'Show a Windows notification for each reminder.',
  'Versión {version}': 'Version {version}',
  'iA Writer Quattro S y Mono V (SIL OFL 1.1), Lucide (ISC), React y Electron (MIT).':
    'iA Writer Quattro S and Mono V (SIL OFL 1.1), Lucide (ISC), React and Electron (MIT).',

  // views/AgendaView.tsx
  'Día {index} de {total}': 'Day {index} of {total}',
  'Agenda': 'Agenda',
  'No hay eventos en los próximos 30 días.': 'No events in the next 30 days.',
  'Nada más por hoy.': 'Nothing else today.',
  ', calendario {name}': ', calendar {name}',
  ', destacado': ', highlighted',

  // views/EventChip.tsx
  'calendario {name}': 'calendar {name}',
  'destacado': 'highlighted',
  'cancelado': 'cancelled',
  'provisional': 'tentative',
  'pasado': 'past',
  'en conflicto': 'in conflict',

  // views/Header.tsx
  'Mes': 'Month',
  'Día': 'Day',
  'Credenciales rechazadas': 'Credentials rejected',
  'Sincronizando': 'Syncing',
  'Sin conexión · 1 pendiente': 'No connection · 1 pending',
  'Sin conexión · {count} pendientes': 'No connection · {count} pending',
  'Error de sincronización': 'Sync error',
  '{status}. Sincronizar ahora (F5)': '{status}. Sync now (F5)',
  'Mostrar calendarios': 'Show calendars',
  '{period}. Elegir mes y año': '{period}. Choose month and year',
  'Elegir mes y año': 'Choose month and year',
  'Año anterior': 'Previous year',
  'Año siguiente': 'Next year',
  'Anterior': 'Previous',
  'Siguiente': 'Next',
  'Vista': 'View',
  'Vista {view} ({shortcut})': 'View {view} ({shortcut})',
  'Buscar (Ctrl+K)': 'Search (Ctrl+K)',
  'Nuevo evento (N o Ctrl+Intro)': 'New event (N or Ctrl+Enter)',
  'Nuevo': 'New',

  // views/MonthView.tsx
  '1 evento más el {date}': '1 more event on {date}',
  '{count} eventos más el {date}': '{count} more events on {date}',
  'Vista mes': 'Month view',
  'Nuevo evento el {date}': 'New event on {date}',
  '+{count} más': '+{count} more',

  // views/MorePopover.tsx
  'Eventos del {date}': 'Events on {date}',
  'Nuevo evento este día': 'New event on this day',
  'Cerrar (Esc)': 'Close (Esc)',

  // views/TimeGridView.tsx
  'Vista día': 'Day view',
  'Vista semana': 'Week view',
  'todo el día': 'all day',
  'Mostrar menos': 'Show less',
  'Mostrar todos los eventos de día entero': 'Show all all-day events',
  'Rejilla del día': 'Day grid',
  'Rejilla de la semana': 'Week grid',
};
