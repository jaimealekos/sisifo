// Datos de ejemplo de Codice para la demostración de Sísifo: un vault local con seis
// notas enlazadas, una con casillas y una con tabla. No se sincroniza con nada.

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SettingsStore } from './host/settings-store.ts';
import { t } from './i18n/index.ts';

/** Carpeta del vault de ejemplo dentro de `dataDir`. */
export const DEMO_VAULT_FOLDER = 'vault';

/** Identificador local estable del vault de ejemplo. */
const DEMO_VAULT_ID = 'demo-vault';

function localDate(now: number, offsetDays: number): string {
  const base = new Date(now);
  const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function seedDemoData(dataDir: string, now: number): Promise<void> {
  await mkdir(dataDir, { recursive: true });
  const vault = join(dataDir, DEMO_VAULT_FOLDER);
  await mkdir(vault, { recursive: true });

  const today = localDate(now, 0);
  const tomorrow = localDate(now, 1);
  const names = {
    home: t('Inicio'),
    project: t('Proyecto'),
    meeting: t('Reunión de equipo'),
    ideas: t('Ideas'),
    tasks: t('Pendientes'),
    budget: t('Presupuesto'),
  };
  const link = (name: string): string => `[[${name}]]`;
  const frontmatter = (date: string): string => `---\nupdated: ${date}\n---\n\n`;

  const notes: Array<[string, string]> = [
    [
      `${names.home}.md`,
      `${frontmatter(today)}# ${names.home}\n\n${t('Notas de ejemplo para probar Codice sin conectar nada.')}\n\n${t('Empieza por estos enlaces:')}\n\n` +
        `- ${link(names.project)}\n- ${link(names.meeting)}\n- ${link(names.ideas)}\n- ${link(names.tasks)}\n- ${link(names.budget)}\n`,
    ],
    [
      `${names.project}.md`,
      `${frontmatter(today)}# ${names.project}\n\n${t('Plan para ordenar las ideas del trimestre.')}\n\n` +
        `${t('Enlaces:')} ${link(names.home)} · ${link(names.meeting)} · ${link(names.tasks)} · ${link(names.budget)}\n`,
    ],
    [
      `${names.meeting}.md`,
      `${frontmatter(tomorrow)}# ${names.meeting}\n\n${t('Fecha: {date}', { date: tomorrow })}\n\n` +
        `${t('Repasar la lista de pendientes.')}\n\n${t('Enlaces:')} ${link(names.home)} · ${link(names.project)}\n`,
    ],
    [
      `${names.ideas}.md`,
      `${frontmatter(today)}# ${names.ideas}\n\n` +
        `- ${t('Temas para la próxima reunión')}\n- ${t('Mejoras para el proyecto')}\n\n${link(names.home)} · ${link(names.meeting)}\n`,
    ],
    [
      `${names.tasks}.md`,
      `${frontmatter(today)}# ${names.tasks}\n\n` +
        `- [ ] ${t('Revisar las notas de ejemplo')}\n` +
        `- [x] ${t('Crear el vault de demostración')}\n` +
        `- [ ] ${t('Probar a marcar una casilla')}\n\n${link(names.home)} · ${link(names.project)}\n`,
    ],
    [
      `${names.budget}.md`,
      `${frontmatter(today)}# ${names.budget}\n\n${t('Gastos inventados del mes.')}\n\n` +
        `${t('| Concepto | Importe |')}\n${t('| --- | --- |')}\n` +
        `${t('| Dominio example.com | 12 € |')}\n${t('| Correo de ejemplo | 8 € |')}\n\n` +
        `${link(names.home)} · ${link(names.project)}\n`,
    ],
  ];
  for (const [file, content] of notes) {
    await writeFile(join(vault, file), content, 'utf8');
  }

  const store = new SettingsStore(join(dataDir, 'settings.json'));
  const base = await store.load();
  await store.save({
    ...base,
    reopenLastVault: true,
    recentVaults: [
      {
        localId: DEMO_VAULT_ID,
        name: t('Cuaderno de ejemplo'),
        folder: vault,
        remoteVaultId: null,
      },
    ],
  });
}
