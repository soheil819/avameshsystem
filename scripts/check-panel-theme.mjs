import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { build, transform } from 'esbuild';

const read = file => readFileSync(new URL('../web/' + file, import.meta.url), 'utf8');
const css = read('assets/visual-theme.css');
const html = read('index.html');
const accents = ['teal', 'blue', 'mint', 'amber', 'coral', 'rose', 'violet', 'ice'];
const layouts = ['classic', 'atlas', 'glass'];

test('panel entry loads production bundles matching the sources', async () => {
  for (const [asset, source] of [
    ['ui-language', 'shared/language/runtime'], ['panel-theme', 'panel/theme'], ['panel-app', 'panel/app'],
  ]) {
    const path = 'assets/' + asset + '.js';
    assert.ok(html.includes('src="/' + path));
    const result = await build({ entryPoints: ['web/src/' + source + '.ts'], bundle: true,
      target: 'es2020', format: 'esm', write: false });
    assert.equal(result.outputFiles[0].text, read(path));
  }
  assert.deepEqual((await transform(css, { loader: 'css' })).warnings, []);
});

// Minimal controls for the production picker. No browser, profile or HTTP required.
class Control {
  dataset = {};
  attrs = {};
  childNodes = [];
  listeners = {};
  style = { setProperty: (key, value) => { this.style[key] = value; } };
  setAttribute(key, value) { this.attrs[key] = value; }
  addEventListener(key, callback) { this.listeners[key] = callback; }
  append(...children) { this.childNodes.push(...children); }
  prepend(...children) { this.childNodes.unshift(...children); }
  set textContent(value) { this.childNodes = [{ textContent: value }]; }
  get textContent() { return this.childNodes.map(node => node.textContent).join(''); }
  querySelectorAll(selector) {
    assert.equal(selector, '[data-palette]');
    return this.childNodes.filter(node => node.dataset.palette);
  }
  querySelector(selector) {
    if (selector === '[role="alert"]') return null;
    const [, id] = selector.match(/^\[data-palette="(\w+)"\] \.palette-name$/);
    return this.childNodes.find(node => node.dataset.palette === id).childNodes[1];
  }
}

function openPicker(saved, locale) {
  const settings = new Control(), root = new Control(), events = {};
  const document = { documentElement: root, createElement: () => new Control(),
    querySelector: selector => selector === '[data-page-view="settings"]' ? settings : null,
    addEventListener: (key, callback) => { events[key] = callback; } };
  const writes = [];
  const fetch = async (path, options) => {
    assert.equal(path, '/api/v1/settings/theme');
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      writes.push(body);
      Object.assign(saved, body);
    }
    return { ok: true, json: async () => ({ ...saved }) };
  };
  const window = { avatunLanguage: { t: key => locale.messages[key] } };
  runInNewContext(read('assets/panel-theme.js'), { document, window, Headers, fetch, console });
  const [layout, palette] = settings.childNodes;
  const buttons = [...layout.childNodes[2].childNodes, ...palette.childNodes[1].childNodes];
  return { theme: window.avatunTheme, root, buttons, writes,
    switchLocale(next) {
      window.avatunLanguage.t = key => next.messages[key];
      events['avatun:localechange']();
    },
  };
}

function contrast(a, b) {
  const luminance = hex => hex.slice(1).match(/../g).reduce((total, pair, index) => {
    const n = parseInt(pair, 16) / 255;
    return total + [0.2126, 0.7152, 0.0722][index] * (n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4);
  }, 0);
  const values = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (values[1] + .05) / (values[0] + .05);
}

test('both locales select and restore all 24 combinations through the production picker', async () => {
  const { outputFiles } = await build({ entryPoints: ['web/src/shared/language/registry.ts'],
    bundle: true, format: 'esm', write: false });
  const { getLocale } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
  for (const code of ['fa', 'en']) {
    const locale = getLocale(code);
    assert.equal(locale.direction, code === 'fa' ? 'rtl' : 'ltr');
    for (const [, key] of html.matchAll(/data-i18n="([^"]+)"/g)) assert.ok(locale.messages[key], key);
    const saved = {};
    const picker = openPicker(saved, locale);
    const button = id => picker.buttons.find(b => (b.dataset.palette || b.dataset.layoutTheme) === id);
    const other = getLocale(code === 'fa' ? 'en' : 'fa');
    picker.switchLocale(other);
    assert.ok(button('glass').textContent.includes(other.messages['theme.layout.glass']));
    picker.switchLocale(locale);
    assert.equal(picker.writes.length, 0);
    for (const layout of layouts) {
      assert.ok(button(layout).textContent.includes(locale.messages['theme.layout.' + layout]));
      button(layout).listeners.click();
      assert.deepEqual(picker.writes.at(-1), { layout_theme: layout });
      for (const palette of accents) {
        button(palette).listeners.click();
        assert.deepEqual(picker.writes.at(-1), { palette });
        const fresh = openPicker(saved, locale);
        await fresh.theme.load();
        assert.deepEqual(fresh.root.dataset, { layoutTheme: layout, colorPalette: palette });
        const selected = fresh.buttons.filter(b => b.attrs['aria-pressed'] === 'true');
        assert.deepEqual(selected.map(b => b.dataset.palette || b.dataset.layoutTheme), [layout, palette]);
        const color = key => fresh.root.style['--palette-' + key];
        const paper = layout === 'atlas';
        const tokens = surfaceTokens(layout);
        assert.ok(contrast(paper ? color('deep') : color('primary'), tokens['palette-ink']) >= 4.5, palette);
        assert.ok(contrast(paper ? color('deep') : color('highlight'), paper ? tokens['palette-soft'] : color('soft')) >= 4.5, palette);
        const restore = fresh.theme.preview('aqua-blue', 'invalid');
        assert.deepEqual(fresh.root.dataset, { layoutTheme: 'classic', colorPalette: 'teal' });
        restore();
        assert.deepEqual(fresh.root.dataset, picker.root.dataset);
        assert.equal(fresh.writes.length, 0);
      }
    }
  }
});

function surfaceTokens(layout) {
  const block = selector => css.split(selector + ' {')[1].split('}')[0];
  const base = block(':root');
  const overrides = layout === 'classic' ? '' : block('html[data-layout-theme="' + layout + '"]');
  return Object.fromEntries([... (base + overrides).matchAll(/--([\w-]+):\s*(#[\da-f]{6})\b/gi)]
    .map(([, name, value]) => [name, value]));
}

test('layout tokens maintain legibility and Glass is opaque before opt-in to blur', () => {
  for (const layout of layouts) {
    const tokens = surfaceTokens(layout);
    for (const surface of ['palette-panel', 'palette-panel-raised', 'palette-field', 'palette-sidebar']) {
      for (const text of ['ink', 'muted']) {
        assert.ok(contrast(tokens[text], tokens[surface]) >= 4.5, [layout, text, surface].join(' '));
      }
    }
  }
  const [base, enhanced] = css.split('@supports ((backdrop-filter:');
  assert.match(base, /--glass-sheet: var\(--palette-panel\)/);
  assert.match(base, /--glass-rail: var\(--palette-sidebar\)/);
  assert.match(base, /--glass-frost: none/);
  assert.match(enhanced, /@media not all and \(prefers-reduced-transparency: reduce\)[^{]*\{[^}]*--glass-frost: blur/);
});
