import { getLocale, listLocales, translate } from './registry';
import type { LocaleCode } from './types';

const storageKey = 'avatun.locale';
let activeCode: LocaleCode = 'fa';

const translatedAttributes = ['placeholder', 'title', 'aria-label', 'alt'] as const;
const selector = ['[data-i18n]', ...translatedAttributes.map(name => '[data-i18n-' + name + ']')].join(',');
// A renderer may replace initial loading copy with live data or controls.
// Only update the original text node while the catalog still owns it.
const rendered = new WeakMap<Element, { key: string; node: ChildNode | null }>();

function applyCatalog(root: ParentNode = document): void {
  const elements = [...root.querySelectorAll<HTMLElement>(selector)];
  if (root instanceof HTMLElement && root.matches(selector)) elements.unshift(root);
  for (const element of elements) {
    const key = element.dataset.i18n;
    if (key) {
      const previous = rendered.get(element);
      if (element.hasAttribute('data-i18n-live-key') || !previous || previous.key !== key || previous.node === element.firstChild) {
        const text = t(key);
        if (element.textContent !== text) element.textContent = text;
        rendered.set(element, { key, node: element.firstChild });
      }
    }
    for (const name of translatedAttributes) {
      const attributeKey = element.getAttribute('data-i18n-' + name);
      if (attributeKey) element.setAttribute(name, t(attributeKey));
    }
  }
}

function setLocale(code: LocaleCode): void {
  const locale = getLocale(code);
  if (!locale) return;
  activeCode = locale.code;
  document.documentElement.lang = locale.code;
  document.documentElement.dir = locale.direction;
  try { localStorage.setItem(storageKey, locale.code); } catch { /* Storage can be unavailable in private contexts. */ }
  const picker = document.querySelector<HTMLSelectElement>('#uiLanguage');
  if (picker) picker.value = activeCode;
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
setLocale(activeCode);

new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof HTMLElement) {
        applyCatalog(node);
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
