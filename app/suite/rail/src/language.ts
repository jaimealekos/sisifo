// Idioma de la interfaz del rail: el que fija Sísifo con `--lang`, o el del sistema.
import { languageFrom, setLanguage } from '@suite/ui';

setLanguage(languageFrom(navigator.language));
