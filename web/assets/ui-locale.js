// web/src/shared/locale-digits.ts
var digitZeroes = [
  48,
  1632,
  1776,
  1984,
  2406,
  2534,
  2662,
  2790,
  2918,
  3046,
  3174,
  3302,
  3430,
  3558,
  3664,
  3792,
  3872,
  4160,
  4240,
  6112,
  6160,
  6470,
  6608,
  6784,
  6800,
  6992,
  7088,
  7232,
  7248,
  42528,
  43216,
  43264,
  43472,
  43504,
  43600,
  44016,
  65296,
  66720,
  68912,
  69734,
  69872,
  69942,
  70096,
  70384,
  70736,
  70864,
  71248,
  71360,
  71472,
  71904,
  72016,
  72784,
  73040,
  73120,
  73552,
  92768,
  92864,
  93008,
  120782,
  120792,
  120802,
  120812,
  120822,
  123200,
  123632,
  124144,
  124401,
  125264,
  130032
];
function toEnglishDigits(value) {
  return Array.from(String(value), (character) => {
    const codePoint = character.codePointAt(0);
    if (codePoint === void 0 || codePoint >= 48 && codePoint <= 57) {
      return character;
    }
    for (const zero of digitZeroes) {
      if (codePoint >= zero && codePoint < zero + 10) {
        return String(codePoint - zero);
      }
    }
    return character;
  }).join("");
}
function normalizeInputDigits(element) {
  if (element.type === "file") return;
  const oldValue = element.value;
  const newValue = toEnglishDigits(oldValue);
  if (oldValue === newValue) return;
  let start = null;
  let end = null;
  let direction = "none";
  try {
    start = element.selectionStart;
    end = element.selectionEnd;
    direction = element.selectionDirection || "none";
  } catch {
  }
  element.value = newValue;
  if (start !== null && end !== null) {
    try {
      element.setSelectionRange(
        toEnglishDigits(oldValue.slice(0, start)).length,
        toEnglishDigits(oldValue.slice(0, end)).length,
        direction
      );
    } catch {
    }
  }
}
function normalizeUiDigits(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node;
    const normalized = toEnglishDigits(text.data);
    if (normalized !== text.data) text.data = normalized;
    return;
  }
  if (!(node instanceof Element) || node.matches("script,style")) return;
  for (const attribute of ["placeholder", "title", "aria-label", "alt", "value"]) {
    if (!node.hasAttribute(attribute)) continue;
    const oldValue = node.getAttribute(attribute);
    if (oldValue === null) continue;
    const newValue = toEnglishDigits(oldValue);
    if (oldValue !== newValue) node.setAttribute(attribute, newValue);
  }
  if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
    normalizeInputDigits(node);
  }
  for (const child of node.childNodes) normalizeUiDigits(child);
}
normalizeUiDigits(document.body);
new MutationObserver((records) => {
  for (const record of records) {
    if (record.type === "characterData" || record.type === "attributes") {
      normalizeUiDigits(record.target);
    } else {
      for (const node of record.addedNodes) normalizeUiDigits(node);
    }
  }
}).observe(document.body, {
  subtree: true,
  childList: true,
  characterData: true,
  attributes: true,
  attributeFilter: ["placeholder", "title", "aria-label", "alt", "value"]
});
document.addEventListener("input", (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    normalizeInputDigits(target);
  }
}, true);
document.addEventListener("beforeinput", (event) => {
  const element = event.target;
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) || element.readOnly || element.disabled || !event.data) return;
  const inserted = toEnglishDigits(event.data);
  if (inserted === event.data) return;
  event.preventDefault();
  const oldValue = element.value;
  let start = oldValue.length;
  let end = oldValue.length;
  try {
    if (element.type !== "number" && element.selectionStart !== null) {
      start = element.selectionStart;
      end = element.selectionEnd ?? start;
    }
  } catch {
  }
  element.value = oldValue.slice(0, start) + inserted + oldValue.slice(end);
  try {
    if (element.type !== "number") element.setSelectionRange(start + inserted.length, start + inserted.length);
  } catch {
  }
  element.dispatchEvent(new Event("input", { bubbles: true }));
}, true);
