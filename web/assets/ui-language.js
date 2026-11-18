// web/src/shared/language/locales/en.ts
var en = {
  code: "en",
  name: "English",
  direction: "ltr",
  messages: {
    "nav.overview": "Overview",
    "nav.tunnels": "Tunnels",
    "nav.forwards": "Port forwarding",
    "nav.proxy-lines": "Proxy lines",
    "nav.mesh": "Mesh map",
    "nav.servers": "Servers",
    "nav.accounts": "Users",
    "nav.settings": "Settings",
    "theme.title": "Panel color theme",
    "theme.description": "Choose an accent color. The background, text, and layout stay consistent.",
    "theme.count": "{count} themes",
    "theme.reset": "Reset to base theme",
    "theme.teal": "Teal",
    "theme.blue": "Blue",
    "theme.mint": "Mint",
    "theme.amber": "Amber",
    "theme.coral": "Coral",
    "theme.rose": "Rose",
    "theme.violet": "Violet",
    "theme.ice": "Ice",
    "language.title": "Panel language",
    "language.description": "Choose the language used by the panel.",
    "language.option.fa": "\u067E\u0627\u0631\u0633\u06CC",
    "language.option.en": "English"
  }
};
var en_default = en;

// web/src/shared/language/locales/fa.ts
var fa = {
  code: "fa",
  name: "\u067E\u0627\u0631\u0633\u06CC",
  direction: "rtl",
  messages: {
    "nav.overview": "\u0646\u0645\u0627\u06CC \u06A9\u0644\u06CC",
    "nav.tunnels": "\u062A\u0648\u0646\u0644\u200C\u0647\u0627",
    "nav.forwards": "\u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F",
    "nav.proxy-lines": "\u062E\u0637\u0648\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC",
    "nav.mesh": "\u0646\u0642\u0634\u0647 Mesh",
    "nav.servers": "\u0633\u0631\u0648\u0631\u0647\u0627",
    "nav.accounts": "\u06A9\u0627\u0631\u0628\u0631\u0627\u0646",
    "nav.settings": "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A",
    "theme.title": "\u062A\u0645 \u0631\u0646\u06AF\u06CC \u067E\u0646\u0644",
    "theme.description": "\u06CC\u06A9 \u0631\u0646\u06AF \u062A\u0623\u06A9\u06CC\u062F\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u061B \u0632\u0645\u06CC\u0646\u0647\u060C \u0645\u062A\u0646 \u0648 \u0686\u06CC\u062F\u0645\u0627\u0646 \u067E\u0646\u0644 \u062B\u0627\u0628\u062A \u0645\u06CC\u200C\u0645\u0627\u0646\u0646\u062F.",
    "theme.count": "{count} \u062A\u0645",
    "theme.reset": "\u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u0631\u0646\u06AF \u067E\u0627\u06CC\u0647",
    "theme.teal": "\u0641\u06CC\u0631\u0648\u0632\u0647\u200C\u0627\u06CC",
    "theme.blue": "\u0622\u0628\u06CC",
    "theme.mint": "\u0633\u0628\u0632 \u0646\u0639\u0646\u0627\u06CC\u06CC",
    "theme.amber": "\u06A9\u0647\u0631\u0628\u0627\u06CC\u06CC",
    "theme.coral": "\u0645\u0631\u062C\u0627\u0646\u06CC",
    "theme.rose": "\u0631\u0632",
    "theme.violet": "\u0628\u0646\u0641\u0634",
    "theme.ice": "\u06CC\u062E\u06CC",
    "language.title": "\u0632\u0628\u0627\u0646 \u067E\u0646\u0644",
    "language.description": "\u0632\u0628\u0627\u0646 \u0646\u0645\u0627\u06CC\u0634 \u067E\u0646\u0644 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.",
    "language.option.fa": "\u067E\u0627\u0631\u0633\u06CC",
    "language.option.en": "English"
  }
};
var fa_default = fa;

// web/src/shared/language/registry.ts
var locales = /* @__PURE__ */ new Map();
function registerLocale(locale) {
  if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(locale.code)) {
    throw new Error(`Invalid locale code: ${locale.code}`);
  }
  locales.set(locale.code, locale);
}
registerLocale(fa_default);
registerLocale(en_default);
function getLocale(code) {
  return locales.get(code);
}
function listLocales() {
  return [...locales.values()];
}
function translate(locale, key, values = {}) {
  const template = locale.messages[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (match, name) => Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match);
}

// web/src/shared/language/runtime.ts
var storageKey = "avatun.locale";
var activeCode = "fa";
function applyCatalog(root = document) {
  const locale = getLocale(activeCode);
  if (!locale) return;
  const elements = root instanceof HTMLElement ? [root, ...root.querySelectorAll("[data-i18n], [data-i18n-placeholder], [data-i18n-title]")] : [...root.querySelectorAll("[data-i18n], [data-i18n-placeholder], [data-i18n-title]")];
  for (const element of elements) {
    if (!element.matches("[data-i18n]")) continue;
    const text = translate(locale, element.dataset.i18n || "");
    if (element.textContent !== text) element.textContent = text;
  }
  for (const element of elements.filter((item) => item instanceof HTMLInputElement || item instanceof HTMLTextAreaElement).filter((item) => item.hasAttribute("data-i18n-placeholder"))) {
    const text = translate(locale, element.dataset.i18nPlaceholder || "");
    if (element.placeholder !== text) element.placeholder = text;
  }
  for (const element of elements.filter((item) => item.hasAttribute("data-i18n-title"))) {
    const text = translate(locale, element.dataset.i18nTitle || "");
    if (element.title !== text) element.title = text;
  }
}
function setLocale(code) {
  const locale = getLocale(code);
  if (!locale) return;
  activeCode = locale.code;
  document.documentElement.lang = locale.code;
  document.documentElement.dir = locale.direction;
  try {
    localStorage.setItem(storageKey, locale.code);
  } catch {
  }
  applyCatalog();
  document.dispatchEvent(new CustomEvent("avatun:localechange", { detail: locale.code }));
}
function currentLocale() {
  return activeCode;
}
function t(key, values) {
  const locale = getLocale(activeCode);
  return locale ? translate(locale, key, values) : key;
}
var settings = document.querySelector('[data-page-view="settings"]');
if (settings) {
  const card = document.createElement("section");
  card.className = "card language-card";
  card.innerHTML = '<h2 data-i18n="language.title"></h2><p class="help" data-i18n="language.description"></p><label class="field"><span data-i18n="language.title"></span><select id="uiLanguage"></select></label>';
  const select = card.querySelector("#uiLanguage");
  for (const locale of listLocales()) {
    const option = document.createElement("option");
    option.value = locale.code;
    option.textContent = locale.name;
    select.append(option);
  }
  select.addEventListener("change", () => setLocale(select.value));
  settings.prepend(card);
}
try {
  const stored = localStorage.getItem(storageKey);
  if (stored && getLocale(stored)) activeCode = stored;
} catch {
}
if (settings) settings.querySelector("#uiLanguage").value = activeCode;
setLocale(activeCode);
new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof HTMLElement) {
        applyCatalog(node);
        if (node.matches("[data-i18n]")) node.textContent = t(node.dataset.i18n || "");
      }
    }
  }
}).observe(document.body, { childList: true, subtree: true });
window.avatunLanguage = { current: currentLocale, t, set: setLocale };
