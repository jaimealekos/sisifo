// Tipado de las importaciones directas de iconos de `lucide`, que evitan cargar su
// catálogo completo (más de 3.000 módulos) al renderizar los callouts.

declare module 'lucide/dist/esm/icons/*.mjs' {
  import type { IconNode } from 'lucide';

  const icon: IconNode;
  export default icon;
}
