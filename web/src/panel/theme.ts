import { requestJson } from '../shared/api';
import { legacyPalettes, palettes, type Palette } from './palette-registry';

const root = document.documentElement;
let selected = 'teal';
let selectedLayout = 'classic';
const localized = (key: string, fallback: string): string => window.avatunLanguage?.t(key) || fallback;

function apply(id: string): void {
  const palette = palettes.find((item) => item.id === (legacyPalettes[id] || id)) || palettes[0];
  selected = palette.id;
  root.dataset.colorPalette = palette.id;
  const cssKeys: Record<keyof Omit<Palette, 'id' | 'name'>, string> = {
    primary:'primary',secondary:'secondary',soft:'soft',border:'border',highlight:'highlight',
    glow:'glow',glowSoft:'glow-soft',page:'page',pageMid:'page-mid',sidebar:'sidebar',panel:'panel',
    panelAlt:'panel-alt',panelRaised:'panel-raised',field:'field',note:'note',line:'line',grid:'grid',
  };
  for (const [key, cssKey] of Object.entries(cssKeys) as [keyof typeof cssKeys, string][]) {
    root.style.setProperty(`--palette-${cssKey}`, palette[key]);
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
title.textContent = localized('theme.title', 'تم رنگی پنل');
const description = document.createElement('p');
description.className = 'help';
description.textContent = localized('theme.description', 'یک رنگ تأکیدی انتخاب کن؛ زمینه، متن و چیدمان پنل ثابت می‌مانند.');
headingCopy.append(title, description);
const count = document.createElement('span');
count.className = 'pill';
count.textContent = localized('theme.count', '{count} تم').replace('{count}', String(palettes.length));
heading.append(headingCopy, count);

const grid = document.createElement('div');
grid.className = 'palette-grid';
grid.setAttribute('role', 'group');
grid.setAttribute('aria-label', 'انتخاب تم رنگی');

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
reset.textContent = localized('theme.reset', 'بازگشت به رنگ پایه');
reset.addEventListener('click', () => void persist('teal'));
card.append(heading, grid, reset);

function renderSelection(): void {
  for (const button of grid.querySelectorAll<HTMLButtonElement>('[data-palette]')) {
    button.setAttribute('aria-pressed', String(button.dataset.palette === selected));
  }
}

function renderLabels(): void {
  title.textContent = localized('theme.title', 'تم رنگی پنل');
  description.textContent = localized('theme.description', 'یک رنگ تأکیدی انتخاب کن؛ زمینه، متن و چیدمان پنل ثابت می‌مانند.');
  count.textContent = localized('theme.count', '{count} تم').replace('{count}', String(palettes.length));
  reset.textContent = localized('theme.reset', 'بازگشت به رنگ پایه');
  for (const palette of palettes) {
    const label = grid.querySelector<HTMLElement>(`[data-palette="${palette.id}"] .palette-name`);
    if (label) label.childNodes[0]!.textContent = localized(`theme.${palette.id}`, palette.name);
  }
}

async function persist(id: string): Promise<void> {
  const palette = palettes.some((item) => item.id === id) ? id : 'teal';
  apply(palette);
  renderSelection();
  try {
    await requestJson('/api/v1/settings/theme', { method: 'POST', body: JSON.stringify({ palette }) });
  } catch (error) {
    description.textContent = 'ذخیرهٔ تم ناموفق بود؛ دوباره تلاش کن.';
    console.warn(error);
  }
}

const settings = document.querySelector<HTMLElement>('[data-page-view="settings"]');
const layoutCard = document.createElement('div');
layoutCard.className = 'card layout-theme-card';
layoutCard.innerHTML = '<div class="row"><div><h2>تم چیدمان پنل</h2><p class="help">تم اطلس یک چیدمان مستقل است. تم‌های رنگی و نمای سه‌بعدی کرهٔ زمین حفظ می‌شوند.</p></div></div><div class="layout-theme-options" role="group" aria-label="انتخاب تم چیدمان"><button type="button" class="ghost" data-layout-theme="classic" aria-pressed="false"><span>نئون</span><span class="layout-theme-check" aria-hidden="true">✓</span></button><button type="button" class="ghost" data-layout-theme="atlas" aria-pressed="false"><span>اطلس</span><span class="layout-theme-check" aria-hidden="true">✓</span></button></div>';
const layoutButtons = layoutCard.querySelectorAll<HTMLButtonElement>('[data-layout-theme]');
function applyLayout(id: string): void {
  selectedLayout = id === 'atlas' ? 'atlas' : 'classic';
  root.dataset.layoutTheme = selectedLayout;
  for (const button of layoutButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.layoutTheme === selectedLayout));
  }
}
async function persistLayout(id: string): Promise<void> {
  applyLayout(id);
  try {
    await requestJson('/api/v1/settings/theme', { method: 'POST', body: JSON.stringify({ layout_theme: selectedLayout }) });
  } catch (error) {
    console.warn('layout theme save failed', error);
  }
}
layoutButtons.forEach((button) => button.addEventListener('click', () => void persistLayout(button.dataset.layoutTheme || 'classic')));
if (settings) settings.prepend(layoutCard, card);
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
