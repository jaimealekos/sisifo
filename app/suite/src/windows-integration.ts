// Registro de Windows para «Abrir con Sísifo»: claves propias y ejecutor de reg.exe inyectado.

import { t } from './i18n/index.ts';

export const REGISTERED_APPLICATIONS_KEY = 'HKCU\\Software\\RegisteredApplications';
export const CAPABILITIES_KEY = 'HKCU\\Software\\Sisifo\\Capabilities';
export const APP_REGISTRATION_NAME = 'Sisifo';
export const DEFAULT_APPS_URI = 'ms-settings:defaultapps';

const CLASSES_KEY = 'HKCU\\Software\\Classes';

export type RegistryOperation =
  | { op: 'set'; key: string; name: string | null; data: string }
  | { op: 'deleteValue'; key: string; name: string | null }
  | { op: 'deleteKey'; key: string };

/** Devuelve el código de salida de reg.exe. Los argumentos van en lista, nunca por consola. */
export type RegExecutor = (args: readonly string[]) => Promise<number> | number;

function checkExePath(exePath: string): string {
  if (exePath.length === 0 || /[\u0000-\u001f"]/.test(exePath)) {
    throw new Error('La ruta del ejecutable no es válida para el registro de Windows.');
  }
  return `"${exePath}"`;
}

function progIdOperations(exePath: string): RegistryOperation[] {
  const quoted = checkExePath(exePath);
  const icon = `${quoted},0`;
  const command = `${quoted} "%1"`;
  const definitions = [
    { ext: '.ics', progId: 'Sisifo.ics', label: t('Evento de calendario') },
    { ext: '.vcf', progId: 'Sisifo.vcf', label: t('Contacto') },
    { ext: 'mailto', progId: 'Sisifo.mailto', label: t('Correo') },
  ];
  const operations: RegistryOperation[] = [];
  for (const item of definitions) {
    const key = `${CLASSES_KEY}\\${item.progId}`;
    operations.push({ op: 'set', key, name: null, data: item.label });
    operations.push({ op: 'set', key: `${key}\\DefaultIcon`, name: null, data: icon });
    operations.push({ op: 'set', key: `${key}\\shell\\open\\command`, name: null, data: command });
  }
  // Sin este valor, Windows no trata el identificador como un protocolo.
  operations.push({ op: 'set', key: `${CLASSES_KEY}\\Sisifo.mailto`, name: 'URL Protocol', data: '' });
  // Un protocolo no lleva OpenWithProgids: se anuncia solo en Capabilities.
  for (const item of definitions.filter(({ ext }) => ext.startsWith('.'))) {
    operations.push({
      op: 'set',
      key: `${CLASSES_KEY}\\${item.ext}\\OpenWithProgids`,
      name: item.progId,
      data: '',
    });
  }
  operations.push({
    op: 'set',
    key: CAPABILITIES_KEY,
    name: 'ApplicationName',
    data: 'Sísifo', // sin traducir
  });
  operations.push({
    op: 'set',
    key: CAPABILITIES_KEY,
    name: 'ApplicationDescription',
    data: t('Sísifo: correo, agenda, notas y tareas'),
  });
  operations.push({ op: 'set', key: CAPABILITIES_KEY, name: 'ApplicationIcon', data: icon });
  operations.push({
    op: 'set',
    key: `${CAPABILITIES_KEY}\\FileAssociations`,
    name: '.ics',
    data: 'Sisifo.ics',
  });
  operations.push({
    op: 'set',
    key: `${CAPABILITIES_KEY}\\FileAssociations`,
    name: '.vcf',
    data: 'Sisifo.vcf',
  });
  operations.push({
    op: 'set',
    key: `${CAPABILITIES_KEY}\\UrlAssociations`,
    name: 'mailto',
    data: 'Sisifo.mailto',
  });
  operations.push({
    op: 'set',
    key: REGISTERED_APPLICATIONS_KEY,
    name: APP_REGISTRATION_NAME,
    data: 'Software\\Sisifo\\Capabilities',
  });
  return operations;
}

/** Claves y valores que se escriben al encender «Abrir desde otros programas». */
export function associationOperations(exePath: string): RegistryOperation[] {
  return progIdOperations(exePath);
}

/** Solo lo que escribió Sísifo; no toca la asociación predeterminada del usuario. */
export function removalOperations(): RegistryOperation[] {
  const operations: RegistryOperation[] = [
    { op: 'deleteValue', key: REGISTERED_APPLICATIONS_KEY, name: APP_REGISTRATION_NAME },
  ];
  for (const item of [
    { ext: '.ics', progId: 'Sisifo.ics' },
    { ext: '.vcf', progId: 'Sisifo.vcf' },
    { ext: 'mailto', progId: 'Sisifo.mailto' },
  ]) {
    if (item.ext.startsWith('.')) {
      operations.push({
        op: 'deleteValue',
        key: `${CLASSES_KEY}\\${item.ext}\\OpenWithProgids`,
        name: item.progId,
      });
    }
    operations.push({ op: 'deleteKey', key: `${CLASSES_KEY}\\${item.progId}` });
  }
  operations.push({ op: 'deleteKey', key: 'HKCU\\Software\\Sisifo' });
  return operations;
}

/** Argumentos para `reg.exe`; el ejecutor los pasa como lista y sin ventana. */
export function regArgs(operation: RegistryOperation): string[] {
  if (operation.op === 'deleteKey') return ['delete', operation.key, '/f'];
  if (operation.op === 'deleteValue') {
    const target = operation.name === null ? '/ve' : ['/v', operation.name];
    return [
      'delete',
      operation.key,
      ...(Array.isArray(target) ? target : [target]),
      '/f',
    ];
  }
  const target = operation.name === null ? ['/ve'] : ['/v', operation.name];
  return ['add', operation.key, ...target, '/t', 'REG_SZ', '/d', operation.data, '/f'];
}

async function execute(operations: readonly RegistryOperation[], run: RegExecutor): Promise<void> {
  for (const operation of operations) {
    const args = regArgs(operation);
    const code = await run(args);
    if (code === 0) continue;
    if (operation.op !== 'set' && code === 1) continue;
    throw new Error(`reg.exe falló (código ${code}) al ejecutar: ${args.join(' ')}`);
  }
}

export async function applyFileAssociations(exePath: string, run: RegExecutor): Promise<void> {
  await execute(associationOperations(exePath), run);
}

export async function removeFileAssociations(run: RegExecutor): Promise<void> {
  await execute(removalOperations(), run);
}

/** Enciende o apaga «Abrir desde otros programas» según el ajuste. */
export async function syncFileAssociations(
  enabled: boolean,
  exePath: string,
  run: RegExecutor,
): Promise<void> {
  if (enabled) await applyFileAssociations(exePath, run);
  else await removeFileAssociations(run);
}
