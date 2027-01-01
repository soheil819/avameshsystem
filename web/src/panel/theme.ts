import { createLayoutPicker } from './layout-picker';
import { requestJson } from '../shared/api';
import { legacyPalettes, palettes } from './palette-registry';

const root = document.documentElement;
let selected = 'teal';
let selectedLayout = 'classic';
const localized = (key: string, fallback: string): string => window.avatunLanguage?.t(key) || fallback;

function apply(id: string): void {
  const palette = palettes.find((item) => item.id === (legacyPalettes[id] || id)) || palettes[0];
  selected = palette.id;
  root.dataset.colorPalette = palette.id;
  for (const key of ['primary', 'secondary', 'soft', 'border', 'highlight', 'deep'] as const) {
    root.style.setProperty(`--palette-${key}`, palette[key]);
  }
  root.style.setProperty('--teal', palette.primary);
  root.style.setProperty('--teal2', palette.soft);
}

const card = document.createElement('div');
card.className = 'card palette-card';
card.setAttribute('aria-labelledby', 'paletteTitle');
const heading = document.createElement('div');
heading.className = 'row';
const headingCopy = document.createElement('div');
const title = document.createElement('h2');
title.id = 'paletteTitle';
const description = document.createElement('p');
description.className = 'help';
headingCopy.append(title, description);
const count = document.createElement('span');
count.className = 'pill';
heading.append(headingCopy, count);

const grid = document.createElement('div');
grid.className = 'palette-grid';
grid.setAttribute('role', 'group');
grid.setAttribute('aria-labelledby', title.id);

for (const palette of palettes) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'palette-option';
  button.dataset.palette = palette.id;
  button.style.setProperty('--swatch-primary', palette.primary);
  button.style.setProperty('--swatch-secondary', palette.secondary);
  button.setAttribute('aria-pressed', 'false');
  const swatch = document.createElement('span');
  swatch.className = 'palette-swatch';
  swatch.setAttribute('aria-hidden', 'true');
  const primary = document.createElement('span');
  primary.className = 'palette-swatch-primary';
  const secondary = document.createElement('span');
  secondary.className = 'palette-swatch-secondary';
  swatch.append(primary, secondary);
  const label = document.createElement('span');
  label.className = 'palette-name';
  label.textContent = localized(`theme.${palette.id}`, palette.name);
  const check = document.createElement('span');
  check.className = 'palette-check';
  check.setAttribute('aria-hidden', 'true');
  check.textContent = '✓';
  label.append(check);
  button.append(swatch, label);
  button.addEventListener('click', () => void persist(palette.id));
  grid.append(button);
}

const reset = document.createElement('button');
reset.type = 'button';
reset.className = 'ghost palette-reset';
reset.addEventListener('click', () => void persist('teal'));
card.append(heading, grid, reset);

function renderSelection(): void {
  for (const button of grid.querySelectorAll<HTMLButtonElement>('[data-palette]')) {
    button.setAttribute('aria-pressed', String(button.dataset.palette === selected));
  }
}

function renderLabels(): void {
  picker.translate(localized);
  title.textContent = localized('theme.title', 'تم رنگی پنل');
  description.textContent = localized('theme.description', 'یک رنگ تأکیدی انتخاب کن؛ زمینه، متن و چیدمان پنل ثابت می‌مانند.');
  count.textContent = localized('theme.count', '{count} تم').replace('{count}', String(palettes.length));
  reset.textContent = localized('theme.reset', 'بازگشت به رنگ پایه');
  for (const palette of palettes) {
    const label = grid.querySelector<HTMLElement>(`[data-palette="${palette.id}"] .palette-name`);
    if (label) label.childNodes[0]!.textContent = localized(`theme.${palette.id}`, palette.name);
  }
}

function showSaveError(container: HTMLElement): void {
  const error = document.createElement('p');
  error.className = 'error';
  error.setAttribute('role', 'alert');
  error.textContent = localized('theme.saveFailed', 'ذخیرهٔ تم ناموفق بود؛ دوباره تلاش کن.');
  container.querySelector('[role="alert"]')?.remove();
  container.append(error);
}

async function persist(id: string): Promise<void> {
  const palette = palettes.some((item) => item.id === id) ? id : 'teal';
  card.querySelector('[role="alert"]')?.remove();
  apply(palette);
  renderSelection();
  try {
    await requestJson('/api/v1/settings/theme', { method: 'POST', body: JSON.stringify({ palette }) });
  } catch (error) {
    showSaveError(card);
    console.warn(error);
  }
}

const settings = document.querySelector<HTMLElement>('[data-page-view="settings"]');
const picker = createLayoutPicker(id => void persistLayout(id));
function applyLayout(id: string): void {
  selectedLayout = picker.select(id);
  root.dataset.layoutTheme = selectedLayout;
}
async function persistLayout(id: string): Promise<void> {
  picker.card.querySelector('[role="alert"]')?.remove();
  applyLayout(id);
  try {
    await requestJson('/api/v1/settings/theme', { method: 'POST', body: JSON.stringify({ layout_theme: selectedLayout }) });
  } catch (error) {
    showSaveError(picker.card);
    console.warn('layout theme save failed', error);
  }
}
if (settings) settings.prepend(picker.card, card);
applyLayout(selectedLayout);
document.addEventListener('avatun:localechange', renderLabels);
renderLabels();
apply(selected);
renderSelection();

window.avatunTheme = {
  apply,
  preview: (palette, layout) => {
    const oldPalette = selected, oldLayout = selectedLayout;
    apply(palette);
    applyLayout(layout);
    renderSelection();
    return () => {
      apply(oldPalette);
      applyLayout(oldLayout);
      renderSelection();
    };
  },
  renderSelection,
  load: async () => {
    const data = await requestJson<{ palette: string; layout_theme?: string }>('/api/v1/settings/theme');
    apply(data.palette);
    applyLayout(data.layout_theme || 'classic');
    renderSelection();
    return data.palette;
  },
  set: persist,
  reset: () => persist('teal'),
};
