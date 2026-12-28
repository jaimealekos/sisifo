// Sigue el modo claro/oscuro que fija Sísifo con `prefers-color-scheme`.
import { useEffect } from 'react';

export function useTheme(): void {
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = media === undefined ? true : media.matches;
      document.documentElement.classList.toggle('theme-dark', dark);
      document.documentElement.classList.toggle('theme-light', !dark);
    };
    apply();
    if (media === undefined) return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);
}
