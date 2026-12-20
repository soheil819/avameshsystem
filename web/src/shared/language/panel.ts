import { escapeHtml } from '../html';
import type { panelEn } from './locales/panel-en';
import { panelFa } from './locales/panel-fa';
import { interpolate } from './interpolate';

export type PanelKey = keyof typeof panelEn;
type Fields<S extends string> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | Fields<Rest> : never;
type ArgumentsFor<K extends PanelKey> = Fields<typeof panelEn[K]> extends never
  ? [] : [values: Record<Fields<typeof panelEn[K]>, string | number>];

export function panelLocale(): string {
  const locale = typeof window !== 'undefined' ? window.avatunLanguage?.current?.() : undefined;
  return locale === 'ru' ? 'ru-RU' : locale === 'en' ? 'en-US' : 'fa-IR';
}

/** Plain text for textContent, native dialogs, and DOM properties. */
export function panelText<K extends PanelKey>(key: K, ...args: ArgumentsFor<K>): string {
  const language = typeof window !== 'undefined' ? window.avatunLanguage : undefined;
  return language?.t(key, args[0]) ?? interpolate(panelFa[key], args[0]);
}

/** Escape the entire interpolated message once, including all runtime values. */
export function panelHtml<K extends PanelKey>(key: K, ...args: ArgumentsFor<K>): string {
  return escapeHtml(panelText(key, ...args));
}
