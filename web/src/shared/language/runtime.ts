import { getLocale, listLocales, translate } from './registry';
import type { LocaleCode } from './types';

const storageKey = 'avatun.locale';
let activeCode: LocaleCode = 'fa';

function applyCatalog(root: ParentNode = document): void {
  const locale = getLocale(activeCode);
  if (!locale) return;

  const elements: HTMLElement[] = root instanceof HTMLElement ? [root, ...root.querySelectorAll<HTMLElement>('[data-i18n], [data-i18n-placeholder], [data-i18n-title]')] : [...root.querySelectorAll<HTMLElement>('[data-i18n], [data-i18n-placeholder], [data-i18n-title]')];
  for (const element of elements) {
    if (!element.matches('[data-i18n]')) continue;
    const text = translate(locale, element.dataset.i18n || '');
    if (element.textContent !== text) element.textContent = text;
  }
  for (const element of elements.filter((item): item is HTMLInputElement | HTMLTextAreaElement => item instanceof HTMLInputElement || item instanceof HTMLTextAreaElement).filter((item) => item.hasAttribute('data-i18n-placeholder'))) {
    const text = translate(locale, element.dataset.i18nPlaceholder || '');
    if (element.placeholder !== text) element.placeholder = text;
  }
  for (const element of elements.filter((item) => item.hasAttribute('data-i18n-title'))) {
    const text = translate(locale, element.dataset.i18nTitle || '');
    if (element.title !== text) element.title = text;
  }
}

function setLocale(code: LocaleCode): void {
  const locale = getLocale(code);
  if (!locale) return;
  activeCode = locale.code;
  document.documentElement.lang = locale.code;
  document.documentElement.dir = locale.direction;
  try { localStorage.setItem(storageKey, locale.code); } catch { /* Storage can be unavailable in private contexts. */ }
  applyCatalog();
  document.dispatchEvent(new CustomEvent('avatun:localechange', { detail: locale.code }));
}

function currentLocale(): LocaleCode { return activeCode; }
function t(key: string, values?: Record<string, string | number>): string {
  const locale = getLocale(activeCode);
  return locale ? translate(locale, key, values) : key;
}

const settings = document.querySelector<HTMLElement>('[data-page-view="settings"]');
if (settings) {
  const card = document.createElement('section');
  card.className = 'card language-card';
  card.innerHTML = '<h2 data-i18n="language.title"></h2><p class="help" data-i18n="language.description"></p><label class="field"><span data-i18n="language.title"></span><select id="uiLanguage"></select></label>';
  const select = card.querySelector<HTMLSelectElement>('#uiLanguage')!;
  for (const locale of listLocales()) {
    const option = document.createElement('option');
    option.value = locale.code;
    option.textContent = locale.name;
    select.append(option);
  }
  select.addEventListener('change', () => setLocale(select.value));
  settings.prepend(card);
}

try {
  const stored = localStorage.getItem(storageKey);
  if (stored && getLocale(stored)) activeCode = stored;
} catch { /* Use the default locale when storage is unavailable. */ }
if (settings) settings.querySelector<HTMLSelectElement>('#uiLanguage')!.value = activeCode;
setLocale(activeCode);

new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof HTMLElement) {
        applyCatalog(node);
        if (node.matches('[data-i18n]')) node.textContent = t(node.dataset.i18n || '');
      }
    }
  }
}).observe(document.body, { childList: true, subtree: true });

declare global {
  interface Window {
    avatunLanguage?: {
      current: () => LocaleCode;
      t: typeof t;
      set: typeof setLocale;
    };
  }
}
window.avatunLanguage = { current: currentLocale, t, set: setLocale };
