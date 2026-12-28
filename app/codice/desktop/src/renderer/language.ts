// Idioma del renderer: toma el de Chromium (`--lang` en Sísifo) antes de montar la app.
import { languageFrom, setLanguage } from '../../../../suite-ui/src/i18n/index.ts';

setLanguage(languageFrom(navigator.language));
