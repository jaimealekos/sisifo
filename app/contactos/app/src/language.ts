// Fija el idioma de la interfaz a partir del del sistema (lo prepara Sísifo con `--lang`).
import { languageFrom, setLanguage } from '@suite/ui';

setLanguage(languageFrom(navigator.language));
