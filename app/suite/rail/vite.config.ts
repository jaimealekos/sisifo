// Configuración del renderer del rail (Vite), como `memento/desktop/vite.config.ts`:
// raíz en `suite/rail/`, alias de @suite/ui y de sus dependencias.

import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const rail = fileURLToPath(new URL('.', import.meta.url));
const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  root: rail,
  base: './',
  plugins: [react()],
  resolve: {
    alias: [
      // El paquete compartido vive en `suite-ui/`, en la raíz de este repositorio.
      { find: '@suite/ui', replacement: path('../../suite-ui/src/index.ts') },
      // Las dependencias de suite-ui se resuelven desde el node_modules del rail.
      { find: 'lucide-react', replacement: path('node_modules/lucide-react') },
      { find: 'lucide-static', replacement: path('node_modules/lucide-static') },
      { find: '@fontsource-variable/jetbrains-mono', replacement: path('node_modules/@fontsource-variable/jetbrains-mono') },
      // React también: suite-ui tiene su propio node_modules/react y, sin esto, sus
      // componentes cargaban una segunda copia. Los hooks del menú fallaban al abrirlo
      // y el rail entero se desmontaba (columna en blanco).
      { find: /^react-dom\/client$/, replacement: path('node_modules/react-dom/client.js') },
      { find: /^react-dom$/, replacement: path('node_modules/react-dom') },
      { find: /^react$/, replacement: path('node_modules/react') },
      { find: /^react\//, replacement: path('node_modules/react/') },
    ],
  },
  build: {
    // `suite-build.md` paso 6: `suite/out/rail/`.
    outDir: fileURLToPath(new URL('../out/rail', import.meta.url)),
    emptyOutDir: true,
  },
});
