const digitZeroes = [
  0x30, 0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6,
  0xc66, 0xce6, 0xd66, 0xde6, 0xe50, 0xed0, 0xf20, 0x1040, 0x1090, 0x17e0,
  0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40, 0x1c50,
  0xa620, 0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10, 0x104a0,
  0x10d30, 0x11066, 0x110f0, 0x11136, 0x111d0, 0x112f0, 0x11450, 0x114d0,
  0x11650, 0x116c0, 0x11730, 0x118e0, 0x11950, 0x11c50, 0x11d50, 0x11da0,
  0x11f50, 0x16a60, 0x16ac0, 0x16b50, 0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec,
  0x1d7f6, 0x1e140, 0x1e2f0, 0x1e4f0, 0x1e5f1, 0x1e950, 0x1fbf0,
];

function toEnglishDigits(value: unknown): string {
  return Array.from(String(value), (character) => {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined || (codePoint >= 0x30 && codePoint <= 0x39)) {
      return character;
    }

    for (const zero of digitZeroes) {
      if (codePoint >= zero && codePoint < zero + 10) {
        return String(codePoint - zero);
      }
    }
    return character;
  }).join('');
}

function normalizeInputDigits(element: HTMLInputElement | HTMLTextAreaElement): void {
  if (element.type === 'file') return;

  const oldValue = element.value;
  const newValue = toEnglishDigits(oldValue);
  if (oldValue === newValue) return;

  let start: number | null = null;
  let end: number | null = null;
  let direction: 'forward' | 'backward' | 'none' = 'none';
  try {
    start = element.selectionStart;
    end = element.selectionEnd;
    direction = element.selectionDirection || 'none';
  } catch {
    // Number inputs do not expose selection offsets in some browsers.
  }

  element.value = newValue;
  if (start !== null && end !== null) {
    try {
      element.setSelectionRange(
        toEnglishDigits(oldValue.slice(0, start)).length,
        toEnglishDigits(oldValue.slice(0, end)).length,
        direction,
      );
    } catch {
      // Keep the normalized value even when the input cannot restore selection.
    }
  }
}

function normalizeUiDigits(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node as Text;
    const normalized = toEnglishDigits(text.data);
    if (normalized !== text.data) text.data = normalized;
    return;
  }

  if (!(node instanceof Element) || node.matches('script,style')) return;

  for (const attribute of ['placeholder', 'title', 'aria-label', 'alt', 'value']) {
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
    if (record.type === 'characterData' || record.type === 'attributes') {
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
  attributeFilter: ['placeholder', 'title', 'aria-label', 'alt', 'value'],
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    normalizeInputDigits(target);
  }
}, true);

document.addEventListener('beforeinput', (event: InputEvent) => {
  const element = event.target;
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
    || element.readOnly || element.disabled || !event.data) return;

  const inserted = toEnglishDigits(event.data);
  if (inserted === event.data) return;

  event.preventDefault();
  const oldValue = element.value;
  let start = oldValue.length;
  let end = oldValue.length;
  try {
    if (element.type !== 'number' && element.selectionStart !== null) {
      start = element.selectionStart;
      end = element.selectionEnd ?? start;
    }
  } catch {
    // Append when the browser does not expose a selection range.
  }

  element.value = oldValue.slice(0, start) + inserted + oldValue.slice(end);
  try {
    if (element.type !== 'number') element.setSelectionRange(start + inserted.length, start + inserted.length);
  } catch {
    // The updated value is still valid if selection cannot be set.
  }
  element.dispatchEvent(new Event('input', { bubbles: true }));
}, true);
