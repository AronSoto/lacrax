import type { useT } from '@verbaly/react';
import { resolveLocale } from 'verbaly';
import { locales, setLocale, verbaly } from 'verbaly/app';

// Texts are written in English where they are used; the Spanish is in locales/es.json.
export type T = ReturnType<typeof useT>;

export const LANGUAGES = [
  ['en', 'English'],
  ['es', 'Español'],
] as const;

// "system" is the language of Windows, which is what the web view reports.
export const applyLanguage = (language: string) =>
  setLocale(
    language === 'system'
      ? resolveLocale({ supported: locales, path: false, storageKey: '' })
      : language,
  );

export const currentLocale = () => verbaly.locale;
