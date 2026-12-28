// Inglés de Contactos, ordenado por fichero de origen.
import type { Messages } from '@suite/ui';

export const EN: Messages = {
  // accounts/AccountsWelcome.tsx
  'Tus contactos': 'Your contacts',
  'Elige dónde tienes tus contactos.': 'Choose where your contacts are.',

  // accounts/AddAccount.tsx
  'Añadir cuenta': 'Add account',

  // accounts/ConnectProvider.tsx
  'Servidor': 'Server',
  'Ocultar contraseña': 'Hide password',
  'Mostrar contraseña': 'Show password',
  'Más información': 'More information',
  'Conectando…': 'Connecting…',
  'Conectar': 'Connect',
  'Cancelar': 'Cancel',
  'Para conectar hace falta un ID de cliente propio. Se crea una sola vez.':
    'You need your own client ID to connect. It is created only once.',
  'ID de cliente': 'Client ID',
  'Guardar ID de cliente': 'Save client ID',
  'Termina en el navegador': 'Finish in the browser',
  'Esperando el permiso': 'Waiting for permission',
  'Continuar en el navegador': 'Continue in the browser',
  'Atrás': 'Back',
  'Pega el ID de cliente.': 'Paste the client ID.',

  // accounts/ProviderList.tsx
  'Proveedores de contactos': 'Contact providers',

  // accounts/providers.ts
  'Gmail y Google Contacts.': 'Gmail and Google Contacts.',
  'Outlook y Microsoft 365.': 'Outlook and Microsoft 365.',
  'Apple': 'Apple',
  'Contactos de Fastmail.': 'Fastmail contacts.',
  'Tus contactos en tu servidor Nextcloud.': 'Your contacts on your Nextcloud server.',
  'Zoho Contacts.': 'Zoho Contacts.',
  'Contactos en un NAS Synology.': 'Contacts on a Synology NAS.',
  'Otro servidor CardDAV': 'Other CardDAV server',
  'Cualquier servidor compatible con CardDAV.': 'Any CardDAV-compatible server.',
  'Correo': 'Email',
  'Contraseña': 'Password',
  'Se abre el navegador para autorizar el acceso a tus contactos.': 'The browser opens to authorise access to your contacts.',
  'Usa una contraseña de aplicación, no la de tu cuenta: appleid.apple.com → Inicio de sesión y seguridad → Contraseñas de apps.':
    'Use an app password, not your account password: appleid.apple.com → Sign-in and security → App passwords.',
  'Usa una contraseña de aplicación en Settings → Privacy & Security → App passwords.':
    'Use an app password in Settings → Privacy & Security → App passwords.',
  'Usuario': 'Username',
  'Usa una contraseña de aplicación en Ajustes → Seguridad.': 'Use an app password in Settings → Security.',
  'Si tienes la verificación en dos pasos, usa una contraseña de aplicación de Zoho (Mi cuenta → Seguridad).':
    'If you use two-step verification, use a Zoho app password (My account → Security).',
  'Usa la dirección de CardDAV de tu NAS, por ejemplo https://nas.ejemplo.com:5006/ y una contraseña de aplicación si tienes verificación en dos pasos.':
    'Use your NAS CardDAV address, for example https://nas.ejemplo.com:5006/, and an app password if you use two-step verification.',
  'Pega la dirección de tu servidor CardDAV.': 'Paste your CardDAV server address.',
  'Elige un proyecto': 'Choose a project',
  'Entra en Google Cloud con tu cuenta y crea un proyecto, o usa uno que ya tengas. Todos los pasos van en ese mismo proyecto: comprueba su nombre arriba en cada página.':
    'Sign in to Google Cloud with your account and create a project, or use one you already have. Every step belongs in that same project: check its name at the top of each page.',
  'Crear un proyecto': 'Create a project',
  'Habilita People API': 'Enable People API',
  'Pulsa «Habilitar» y espera unos minutos. Sin ella, la cuenta se conecta pero no llega ningún contacto.':
    'Press “Enable” and wait a few minutes. Without it, the account connects but no contacts arrive.',
  'Abrir People API': 'Open People API',
  'Di quién puede entrar': 'Set who can sign in',
  'En Público, elige «Personal» si solo vas a conectar la cuenta con la que has entrado (no se puede cambiar después), o «Interno» si es de Google Workspace. Con «Externo», añade tu correo en «Usuarios de prueba»; el permiso caduca a los 7 días.':
    'In Audience, choose “Personal” if you will only connect the account you signed in with (it cannot be changed later), or “Internal” if it belongs to Google Workspace. With “External”, add your email under “Test users”; the permission expires after 7 days.',
  'Abrir Público': 'Open Audience',
  'Crea el cliente': 'Create the client',
  'Pulsa «Crear cliente» y elige el tipo «Aplicación de escritorio». Uno de tipo «Aplicación web» no sirve.':
    'Press “Create client” and choose the type “Desktop app”. A “Web application” one will not work.',
  'Abrir Clientes': 'Open Clients',
  'Copia el ID y el secreto': 'Copy the ID and the secret',
  'Los dos tienen que ser del mismo cliente. Google solo enseña el secreto entero al crearlo. Pégalos aquí abajo y pulsa «Guardar ID de cliente».':
    'Both must come from the same client. Google only shows the full secret when you create it. Paste them below and press “Save client ID”.',
  'Autoriza el acceso': 'Authorise access',
  'Pulsa «Continuar en el navegador» y elige tu cuenta. Si aparece una casilla para los contactos, márcala.':
    'Press “Continue in the browser” and choose your account. If there is a checkbox for contacts, tick it.',
  'Registra una aplicación': 'Register an application',
  'En Microsoft Entra, abre «Registros de aplicaciones» y pulsa «Nuevo registro». El nombre es libre.':
    'In Microsoft Entra, open “App registrations” and press “New registration”. Any name will do.',
  'Abrir Microsoft Entra': 'Open Microsoft Entra',
  'Elige los tipos de cuenta': 'Choose the account types',
  'Marca «Cualquier inquilino de Entra ID + cuentas personales de Microsoft». Con otra opción pueden fallar las cuentas de Outlook.com.':
    'Select “Any Entra ID tenant + personal Microsoft accounts”. With another option, Outlook.com accounts may fail.',
  'Añade la dirección de vuelta': 'Add the redirect address',
  'En Autenticación, pulsa «Agregar URI de redirección», elige «Aplicaciones móviles y de escritorio» y escribe http://localhost/oauth. Las otras plataformas no sirven.':
    'In Authentication, press “Add redirect URI”, choose “Mobile and desktop applications” and enter http://localhost/oauth. The other platforms will not work.',
  'Copia el ID': 'Copy the ID',
  'En Información general, copia el «Identificador de aplicación (cliente)». No hace falta ningún secreto. Pégalo aquí abajo y pulsa «Guardar ID de cliente».':
    'In Overview, copy the “Application (client) ID”. No secret is needed. Paste it below and press “Save client ID”.',
  'Pulsa «Continuar en el navegador», elige tu cuenta y acepta los permisos.':
    'Press “Continue in the browser”, choose your account and accept the permissions.',
  'El cliente no es de tipo «Aplicación de escritorio». Crea otro (paso 4).':
    'The client is not of type “Desktop app”. Create another one (step 4).',
  'Tu correo no está entre los usuarios de prueba, o cancelaste el permiso (paso 3).':
    'Your email is not among the test users, or you cancelled the permission (step 3).',
  'El ID y el secreto no son del mismo cliente, o falta algún carácter (paso 5).':
    'The ID and the secret are not from the same client, or a character is missing (step 5).',
  'Cómo crear el ID de cliente': 'How to create the client ID',
  'Si el navegador muestra un error': 'If the browser shows an error',
  'Escribe el servidor.': 'Enter the server.',
  'La dirección del servidor debe empezar por https://.': 'The server address must start with https://.',
  'Escribe el correo.': 'Enter the email.',
  'Escribe el usuario.': 'Enter the username.',
  'Ese correo no es válido. Revisa que sea como nombre@dominio.com.':
    'That email is not valid. Check that it looks like name@domain.com.',
  'Escribe la contraseña.': 'Enter the password.',

  // App.tsx
  'No se pudo conectar con la aplicación de escritorio. Abre Contactos desde su acceso directo.':
    'Could not connect to the desktop app. Open Contactos from its shortcut.',
  'Reintentar': 'Retry',

  // card/ContactCard.tsx
  'Foto de {name}': 'Photo of {name}',
  'Abrir mapa de {value}': 'Open map for {value}',
  'Abrir {value}': 'Open {value}',
  'Escribir a {value}': 'Write to {value}',
  'Llamar a {value}': 'Call {value}',
  'Copiar {value}': 'Copy {value}',
  'Escribir': 'Write',
  'Llamar': 'Call',
  'Abrir': 'Open',
  'Mapa': 'Map',
  'Copiar': 'Copy',
  'Copiado.': 'Copied.',
  'No se pudo copiar.': 'Could not copy.',
  'Ficha de {name}': 'Card for {name}',
  'Ficha de contacto': 'Contact card',
  'Esta libreta es de solo lectura': 'This address book is read-only',
  'No se pudo subir este contacto: {message}': 'Could not upload this contact: {message}',
  'Editar': 'Edit',
  'Eliminar': 'Delete',
  '{book} · {account}': '{book} · {account}',

  // editor/AddressEditor.tsx
  'Tipo de dirección {n}': 'Address type {n}',
  'Etiqueta personalizada de dirección {n}': 'Custom label for address {n}',
  'Quitar dirección {n}': 'Remove address {n}',
  'Calle de dirección {n}': 'Street for address {n}',
  'Calle': 'Street',
  'Ciudad de dirección {n}': 'City for address {n}',
  'Ciudad': 'City',
  'Provincia de dirección {n}': 'County for address {n}',
  'Provincia': 'County',
  'Código postal de dirección {n}': 'Postcode for address {n}',
  'Código postal': 'Postcode',
  'País de dirección {n}': 'Country for address {n}',
  'País': 'Country',
  'Añadir dirección': 'Add address',

  // editor/BirthdayEditor.tsx
  'Día': 'Day',
  'Mes': 'Month',
  'Año': 'Year',
  'El año es opcional.': 'The year is optional.',
  'El cumpleaños necesita día y mes.': 'The birthday needs a day and a month.',
  'El año del cumpleaños no es válido.': 'The birthday year is not valid.',
  'El cumpleaños no tiene una fecha válida.': 'The birthday is not a valid date.',
  'Esta libreta necesita el año del cumpleaños.': 'This address book needs the birthday year.',

  // editor/ContactEditor.tsx
  'Nuevo contacto': 'New contact',
  'Editar contacto': 'Edit contact',
  'Libreta': 'Address book',
  'Al cambiar de libreta se perderían estos campos: {fields}.':
    'Changing address book would lose these fields: {fields}.',
  'Añadir correo': 'Add email',
  'Añadir teléfono': 'Add phone',
  'Añadir web': 'Add website',
  'Valores que esta libreta no guarda': 'Values this address book does not store',
  'Se conserva sin cambios': 'Kept unchanged',
  'Guardando…': 'Saving…',
  'Guardar': 'Save',
  '¿Descartar cambios?': 'Discard changes?',
  'Los cambios sin guardar se perderán.': 'Unsaved changes will be lost.',
  'Descartar': 'Discard',
  'El contacto ya no existe.': 'The contact no longer exists.',
  'Se guardaron los cambios, pero estos campos también cambiaron en el servidor: {fields}.':
    'Your changes were saved, but these fields also changed on the server: {fields}.',

  // editor/LabeledListEditor.tsx
  '{field} {n}': '{field} {n}',
  'Etiqueta de {field} {n}': 'Label for {field} {n}',
  'Etiqueta personalizada de {field} {n}': 'Custom label for {field} {n}',
  'Quitar {field} {n}': 'Remove {field} {n}',
  'Máximo {count} correos.': 'Maximum {count} emails.',

  // list/Avatar.tsx
  // (usa «Foto de {name}», arriba)

  // list/ContactList.tsx
  'Lista de contactos': 'Contact list',
  'Buscar contactos': 'Search contacts',
  'Buscar': 'Search',
  'No hay contactos.': 'No contacts.',

  // list/ContactRow.tsx
  'Sin nombre': 'Unnamed',

  // shell/ImportOpened.tsx
  'Importar contactos': 'Import contacts',
  'Importar': 'Import',
  '«{file}» trae 1 contacto.': '“{file}” has 1 contact.',
  '«{file}» trae {count} contactos.': '“{file}” has {count} contacts.',
  'y {count} más': 'and {count} more',
  'No se pudieron leer: {count}.': 'Could not be read: {count}.',

  // shell/ConfirmDialog.tsx
  // (usa «Cancelar», «Guardando…»)

  // shell/Header.tsx
  'Menú': 'Menu',
  'Contactos': 'Contacts',
  'Nuevo contacto (Ctrl+N)': 'New contact (Ctrl+N)',
  'Sincronizar (Ctrl+R)': 'Sync (Ctrl+R)',
  'Ajustes': 'Settings',

  // shell/MainScreen.tsx
  'Cerrar menú': 'Close menu',
  'Elige un contacto.': 'Choose a contact.',
  'Eliminar contacto': 'Delete contact',
  'Se borrará «{name}» de la cuenta «{account}» ({book}).':
    '“{name}” will be deleted from the “{account}” account ({book}).',
  'Quitar cuenta': 'Remove account',
  'Quitar cuenta {account}': 'Remove account {account}',
  'Se quitará la cuenta «{account}» de este equipo y se borrará su copia local, incluidas las libretas y los cambios sin subir. No se borra nada del servicio.':
    'The “{account}” account will be removed from this computer and its local copy deleted, including address books and unsent changes. Nothing is deleted from the service.',

  // shell/Notices.tsx
  '{label} necesita que vuelvas a conectar la cuenta.': '{label} needs you to reconnect the account.',
  'Volver a conectar': 'Reconnect',
  'Error en la cuenta {label}.': 'Error in account {label}.',
  '«{name}» se modificó en este equipo y en el servidor a la vez.':
    '“{name}” was changed on this computer and on the server at the same time.',
  'Reaplicar': 'Reapply',
  'No se pudo subir «{name}»: {message}': 'Could not upload “{name}”: {message}',

  // shell/PasswordPrompt.tsx
  // (usa «Volver a conectar», «Cancelar», «Conectando…», «Conectar»)

  // shell/Settings.tsx
  'Ordenar por': 'Sort by',
  'Apellido': 'Surname',
  'ID de cliente de Google': 'Google client ID',
  'Secreto de cliente de Google': 'Google client secret',
  'ID de cliente de Microsoft': 'Microsoft client ID',
  'Contraseñas portátiles': 'Portable passwords',
  'Las contraseñas de tus cuentas siguen valiendo si copias la carpeta de Sísifo a otro equipo, pero quien tenga la carpeta puede leerlas. Desactivado, las protege Windows y solo valen en este equipo.':
    'Your account passwords still work if you copy the Sísifo folder to another computer, but anyone with the folder can read them. When off, Windows protects them and they only work on this computer.',
  'Windows no puede cifrar las contraseñas en este equipo; se pedirán en cada arranque.':
    'Windows cannot encrypt passwords on this computer; they will be requested on each start.',
  'Libreta para importar': 'Address book to import into',
  'Importar .vcf': 'Import .vcf',
  'Exportar .vcf': 'Export .vcf',
  'Importación cancelada.': 'Import cancelled.',
  '{added} añadidos, {skipped} omitidos.': '{added} added, {skipped} skipped.',
  'Exportación cancelada.': 'Export cancelled.',
  '{count} contactos exportados.': '{count} contacts exported.',
  'Cerrar': 'Close',

  // shell/Sidebar.tsx
  'Lateral': 'Sidebar',
  'Todos': 'All',
  'Cuentas': 'Accounts',
  'Libretas de {account}': 'Address books for {account}',

  // shell/WindowControls.tsx
  'Minimizar': 'Minimise',
  'Restaurar': 'Restore',
  'Maximizar': 'Maximise',

  // shell/labels.ts
  'Nombre': 'First name',
  'Apellidos': 'Surname',
  'Nombre para mostrar': 'Display name',
  'Apodo': 'Nickname',
  'Empresa': 'Company',
  'Departamento': 'Department',
  'Puesto': 'Job title',
  'Teléfono': 'Phone',
  'Web': 'Website',
  'Dirección': 'Address',
  'Cumpleaños': 'Birthday',
  'Notas': 'Notes',
  'Grupos': 'Groups',
  'Particular': 'Home',
  'Trabajo': 'Work',
  'Móvil': 'Mobile',
  'Otro': 'Other',
  'Personalizada': 'Custom',

  // shell/messages.ts
  'Ha ocurrido un error inesperado. Vuelve a intentarlo.': 'An unexpected error occurred. Please try again.',
};
