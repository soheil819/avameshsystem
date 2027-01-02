import { interpolate } from './interpolate';
import en from './locales/en';
import fa from './locales/fa';
import ru from './locales/ru';
import zhHans from './locales/zh-hans';
import type { LocaleCode, LocaleDefinition } from './types';

const locales = new Map<LocaleCode, LocaleDefinition>();

export function registerLocale(locale: LocaleDefinition): void {
  if (!/^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-[A-Z]{2})?$/.test(locale.code)) {
    throw new Error(`Invalid locale code: ${locale.code}`);
  }
  locales.set(locale.code, locale);
}

registerLocale(fa);
registerLocale(en);
registerLocale(ru);
registerLocale(zhHans);

export function getLocale(code: LocaleCode): LocaleDefinition | undefined {
  return locales.get(code);
}

export function listLocales(): LocaleDefinition[] {
  return [...locales.values()];
}

export function translate(locale: LocaleDefinition, key: string, values: Record<string, string | number> = {}): string {
  return interpolate(Object.prototype.hasOwnProperty.call(locale.messages, key) ? locale.messages[key] : key, values);
}
