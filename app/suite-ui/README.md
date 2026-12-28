# @suite/ui

Una sola copia del tema y los componentes genéricos que usan Memento, Codice y el rail de Sísifo.

Paquete privado `@suite/ui`, **solo fuentes** TS/CSS. No se publica ni se enlaza con npm link: cada
consumidor lo resuelve por ruta con su alias de Vite (`@suite/ui` → `suite-ui/src`), sus `paths` de
TypeScript y su hook de resolución de `node --test`.

## Contenido

- `src/theme/`: `apply`, `color`, `contrast`, `sanitize`, `template`, `whitelist`, `fonts.css`,
  `fonts/`, `tokens.css` común e `index.ts`.
- `src/components/`: `Button`, `IconButton`, `ListBox`, `Menu`, `Notice`, `Select`, `TextField`,
  `Toggle`, `Icon` (catálogo Lucide por nombre, unión de Memento y Codice), `Modal` y `focus` de
  Memento (trampa de foco), `components.css` de Codice (márgenes seguros de iPhone) e `index.ts`.
- `test/`: las pruebas de esos ficheros (mismo runner que Codice: `node --test` con loader de `.tsx`).

## Comandos

- Pruebas: `npm test`.
- Tipos: `npm run typecheck`.

## Consumidores

Cada app tiene `app/src/theme/index.ts` y `app/src/components/index.ts` como fachada: reexportan
`@suite/ui` y lo propio de la app. Los imports existentes de cada app no cambian.
