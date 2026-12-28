// Ficha de Sísifo. La sinopsis y el desarrollo son los mismos, carácter por carácter, en el README, y la
// sinopsis es también la descripción del repositorio (`test/presentation.test.ts` lo comprueba).

import { msg } from './i18n/index.ts';

export const SINOPSIS_PROGRAMA = msg('Correo, agenda, notas, tareas y contactos en una sola ventana de Windows');
export const DESARROLLO_PROGRAMA = msg(
  'Abre hasta seis cuentas de correo en pestañas: Gmail, Outlook, Proton o Fastmail. La agenda se sincroniza con Google, iCloud y cualquier servidor CalDAV. Las notas y las tareas son ficheros Markdown en el disco. Cada parte se puede quitar si no se usa.',
);
export const AUTHOR = 'Jaime Alekos Miralles';
export const REPOSITORY_URL = 'https://github.com/jaimealekos/sisifo';
