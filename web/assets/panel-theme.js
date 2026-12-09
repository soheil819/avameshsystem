// web/src/shared/api.ts
var ApiNetworkError = class extends Error {
  constructor(cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(detail || "Network request failed");
    this.name = "ApiNetworkError";
  }
};
async function requestJson(path, options = {}, onHttpError) {
  const headers = new Headers({ "Content-Type": "application/json" });
  new Headers(options.headers).forEach((value, key) => headers.set(key, value));
  let response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      cache: "no-store",
      ...options,
      headers
    });
  } catch (error) {
    throw new ApiNetworkError(error);
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
  }
  if (!response.ok) {
    const payload = typeof data === "object" && data !== null ? data : {};
    onHttpError?.(path, response.status, payload);
    throw new Error(payload.error || `\u062E\u0637\u0627\u06CC ${response.status}`);
  }
  return data;
}

// web/src/panel/palette-registry.ts
var palettes = [
  { id: "teal", name: "\u0641\u06CC\u0631\u0648\u0632\u0647\u200C\u0627\u06CC", primary: "#0fae9e", secondary: "#23ddc6", soft: "#10332f", border: "#1f675d", highlight: "#88f1dd", glow: "#00d7bc24", glowSoft: "#00d7bc10", page: "#07100f", pageMid: "#0a1917", sidebar: "#071310", panel: "#0d1c1a", panelAlt: "#10221f", panelRaised: "#142a26", field: "#091715", note: "#102a25", line: "#193b37", grid: "#68c9b31d" },
  { id: "blue", name: "\u0622\u0628\u06CC", primary: "#4d91ff", secondary: "#73b6ff", soft: "#142d4d", border: "#315b8e", highlight: "#a8d1ff", glow: "#4d91ff24", glowSoft: "#4d91ff10", page: "#080e18", pageMid: "#0d1728", sidebar: "#070e19", panel: "#0e1927", panelAlt: "#122033", panelRaised: "#172944", field: "#0a1422", note: "#14263c", line: "#263951", grid: "#76a9f01d" },
  { id: "mint", name: "\u0633\u0628\u0632 \u0646\u0639\u0646\u0627\u06CC\u06CC", primary: "#30b779", secondary: "#72dfa8", soft: "#143528", border: "#2f704f", highlight: "#a3e7bf", glow: "#30b77924", glowSoft: "#30b77910", page: "#08120d", pageMid: "#0b1a12", sidebar: "#08140e", panel: "#0e1d14", panelAlt: "#12251a", panelRaised: "#193323", field: "#0a1710", note: "#132a1c", line: "#214132", grid: "#74d69a1d" },
  { id: "amber", name: "\u06A9\u0647\u0631\u0628\u0627\u06CC\u06CC", primary: "#d79825", secondary: "#f2bd55", soft: "#38290f", border: "#806021", highlight: "#f7d58b", glow: "#d7982524", glowSoft: "#d7982510", page: "#151108", pageMid: "#20170a", sidebar: "#171207", panel: "#21190b", panelAlt: "#29200e", panelRaised: "#38290f", field: "#191407", note: "#34230c", line: "#493815", grid: "#e2b7521d" },
  { id: "coral", name: "\u0645\u0631\u062C\u0627\u0646\u06CC", primary: "#d56450", secondary: "#f58d78", soft: "#3b211e", border: "#7b453c", highlight: "#ffb2a3", glow: "#d5645024", glowSoft: "#d5645010", page: "#160d0c", pageMid: "#21110f", sidebar: "#170c0b", panel: "#211412", panelAlt: "#2b1916", panelRaised: "#39211d", field: "#190f0d", note: "#35201b", line: "#4b2b28", grid: "#e88b741d" },
  { id: "rose", name: "\u0631\u0632", primary: "#ef668f", secondary: "#ff9bb7", soft: "#3b1d2d", border: "#85445f", highlight: "#ffb0cb", glow: "#ef668f24", glowSoft: "#ef668f10", page: "#160a11", pageMid: "#200d17", sidebar: "#150913", panel: "#20111a", panelAlt: "#2a1522", panelRaised: "#3b1d2d", field: "#180c14", note: "#351a28", line: "#4b2637", grid: "#ed83aa1d" },
  { id: "violet", name: "\u0628\u0646\u0641\u0634", primary: "#9675f4", secondary: "#b8a3ff", soft: "#271d43", border: "#5d4b93", highlight: "#d2c3ff", glow: "#9675f424", glowSoft: "#9675f410", page: "#100c1a", pageMid: "#19102a", sidebar: "#100b1b", panel: "#191326", panelAlt: "#211a32", panelRaised: "#271d43", field: "#110d1c", note: "#281c3e", line: "#392c58", grid: "#aa94f21d" },
  { id: "ice", name: "\u06CC\u062E\u06CC", primary: "#36a8ca", secondary: "#65d0e5", soft: "#12303b", border: "#26586b", highlight: "#8edfeb", glow: "#36a8ca24", glowSoft: "#36a8ca10", page: "#081219", pageMid: "#0c1b25", sidebar: "#07141b", panel: "#0e1c25", panelAlt: "#122632", panelRaised: "#12303b", field: "#09151c", note: "#142a34", line: "#20404b", grid: "#6dc9dd1d" }
];
var legacyPalettes = {
  "aqua-blue": "teal",
  "sky-violet": "blue",
  "mint-blue": "mint",
  "lime-mint": "mint",
  sunset: "amber",
  ember: "coral",
  "coral-red": "coral",
  rose: "rose",
  "magenta-violet": "violet",
  "red-indigo": "rose",
  "purple-blue": "violet",
  ultramarine: "blue"
};

// web/src/panel/theme.ts
var root = document.documentElement;
var selected = "teal";
var selectedLayout = "classic";
var localized = (key, fallback) => window.avatunLanguage?.t(key) || fallback;
function apply(id) {
  const palette = palettes.find((item) => item.id === (legacyPalettes[id] || id)) || palettes[0];
  selected = palette.id;
  root.dataset.colorPalette = palette.id;
  const cssKeys = {
    primary: "primary",
    secondary: "secondary",
    soft: "soft",
    border: "border",
    highlight: "highlight",
    glow: "glow",
    glowSoft: "glow-soft",
    page: "page",
    pageMid: "page-mid",
    sidebar: "sidebar",
    panel: "panel",
    panelAlt: "panel-alt",
    panelRaised: "panel-raised",
    field: "field",
    note: "note",
    line: "line",
    grid: "grid"
  };
  for (const [key, cssKey] of Object.entries(cssKeys)) {
    root.style.setProperty(`--palette-${cssKey}`, palette[key]);
  }
  root.style.setProperty("--teal", palette.primary);
  root.style.setProperty("--teal2", palette.soft);
}
var card = document.createElement("div");
card.className = "card palette-card";
card.setAttribute("aria-labelledby", "paletteTitle");
var heading = document.createElement("div");
heading.className = "row";
var headingCopy = document.createElement("div");
var title = document.createElement("h2");
title.id = "paletteTitle";
title.textContent = localized("theme.title", "\u062A\u0645 \u0631\u0646\u06AF\u06CC \u067E\u0646\u0644");
var description = document.createElement("p");
description.className = "help";
description.textContent = localized("theme.description", "\u06CC\u06A9 \u0631\u0646\u06AF \u062A\u0623\u06A9\u06CC\u062F\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u061B \u0632\u0645\u06CC\u0646\u0647\u060C \u0645\u062A\u0646 \u0648 \u0686\u06CC\u062F\u0645\u0627\u0646 \u067E\u0646\u0644 \u062B\u0627\u0628\u062A \u0645\u06CC\u200C\u0645\u0627\u0646\u0646\u062F.");
headingCopy.append(title, description);
var count = document.createElement("span");
count.className = "pill";
count.textContent = localized("theme.count", "{count} \u062A\u0645").replace("{count}", String(palettes.length));
heading.append(headingCopy, count);
var grid = document.createElement("div");
grid.className = "palette-grid";
grid.setAttribute("role", "group");
grid.setAttribute("aria-label", "\u0627\u0646\u062A\u062E\u0627\u0628 \u062A\u0645 \u0631\u0646\u06AF\u06CC");
for (const palette of palettes) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "palette-option";
  button.dataset.palette = palette.id;
  button.style.setProperty("--swatch-primary", palette.primary);
  button.style.setProperty("--swatch-secondary", palette.secondary);
  button.setAttribute("aria-pressed", "false");
  const swatch = document.createElement("span");
  swatch.className = "palette-swatch";
  swatch.setAttribute("aria-hidden", "true");
  const primary = document.createElement("span");
  primary.className = "palette-swatch-primary";
  const secondary = document.createElement("span");
  secondary.className = "palette-swatch-secondary";
  swatch.append(primary, secondary);
  const label = document.createElement("span");
  label.className = "palette-name";
  label.textContent = localized(`theme.${palette.id}`, palette.name);
  const check = document.createElement("span");
  check.className = "palette-check";
  check.setAttribute("aria-hidden", "true");
  check.textContent = "\u2713";
  label.append(check);
  button.append(swatch, label);
  button.addEventListener("click", () => void persist(palette.id));
  grid.append(button);
}
var reset = document.createElement("button");
reset.type = "button";
reset.className = "ghost palette-reset";
reset.textContent = localized("theme.reset", "\u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u0631\u0646\u06AF \u067E\u0627\u06CC\u0647");
reset.addEventListener("click", () => void persist("teal"));
card.append(heading, grid, reset);
function renderSelection() {
  for (const button of grid.querySelectorAll("[data-palette]")) {
    button.setAttribute("aria-pressed", String(button.dataset.palette === selected));
  }
}
function renderLabels() {
  title.textContent = localized("theme.title", "\u062A\u0645 \u0631\u0646\u06AF\u06CC \u067E\u0646\u0644");
  description.textContent = localized("theme.description", "\u06CC\u06A9 \u0631\u0646\u06AF \u062A\u0623\u06A9\u06CC\u062F\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u061B \u0632\u0645\u06CC\u0646\u0647\u060C \u0645\u062A\u0646 \u0648 \u0686\u06CC\u062F\u0645\u0627\u0646 \u067E\u0646\u0644 \u062B\u0627\u0628\u062A \u0645\u06CC\u200C\u0645\u0627\u0646\u0646\u062F.");
  count.textContent = localized("theme.count", "{count} \u062A\u0645").replace("{count}", String(palettes.length));
  reset.textContent = localized("theme.reset", "\u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u0631\u0646\u06AF \u067E\u0627\u06CC\u0647");
  for (const palette of palettes) {
    const label = grid.querySelector(`[data-palette="${palette.id}"] .palette-name`);
    if (label) label.childNodes[0].textContent = localized(`theme.${palette.id}`, palette.name);
  }
}
async function persist(id) {
  const palette = palettes.some((item) => item.id === id) ? id : "teal";
  apply(palette);
  renderSelection();
  try {
    await requestJson("/api/v1/settings/theme", { method: "POST", body: JSON.stringify({ palette }) });
  } catch (error) {
    description.textContent = "\u0630\u062E\u06CC\u0631\u0647\u0654 \u062A\u0645 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F\u061B \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646.";
    console.warn(error);
  }
}
var settings = document.querySelector('[data-page-view="settings"]');
var layoutCard = document.createElement("div");
layoutCard.className = "card layout-theme-card";
layoutCard.innerHTML = '<div class="row"><div><h2>\u062A\u0645 \u0686\u06CC\u062F\u0645\u0627\u0646 \u067E\u0646\u0644</h2><p class="help">\u062A\u0645 \u0627\u0637\u0644\u0633 \u06CC\u06A9 \u0686\u06CC\u062F\u0645\u0627\u0646 \u0645\u0633\u062A\u0642\u0644 \u0627\u0633\u062A. \u062A\u0645\u200C\u0647\u0627\u06CC \u0631\u0646\u06AF\u06CC \u0648 \u0646\u0645\u0627\u06CC \u0633\u0647\u200C\u0628\u0639\u062F\u06CC \u06A9\u0631\u0647\u0654 \u0632\u0645\u06CC\u0646 \u062D\u0641\u0638 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.</p></div></div><div class="layout-theme-options" role="group" aria-label="\u0627\u0646\u062A\u062E\u0627\u0628 \u062A\u0645 \u0686\u06CC\u062F\u0645\u0627\u0646"><button type="button" class="ghost" data-layout-theme="classic" aria-pressed="false"><span>\u0646\u0626\u0648\u0646</span><span class="layout-theme-check" aria-hidden="true">\u2713</span></button><button type="button" class="ghost" data-layout-theme="atlas" aria-pressed="false"><span>\u0627\u0637\u0644\u0633</span><span class="layout-theme-check" aria-hidden="true">\u2713</span></button></div>';
var layoutButtons = layoutCard.querySelectorAll("[data-layout-theme]");
function applyLayout(id) {
  selectedLayout = id === "atlas" ? "atlas" : "classic";
  root.dataset.layoutTheme = selectedLayout;
  for (const button of layoutButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.layoutTheme === selectedLayout));
  }
}
async function persistLayout(id) {
  applyLayout(id);
  try {
    await requestJson("/api/v1/settings/theme", { method: "POST", body: JSON.stringify({ layout_theme: selectedLayout }) });
  } catch (error) {
    console.warn("layout theme save failed", error);
  }
}
layoutButtons.forEach((button) => button.addEventListener("click", () => void persistLayout(button.dataset.layoutTheme || "classic")));
if (settings) settings.prepend(layoutCard, card);
document.addEventListener("avatun:localechange", renderLabels);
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
    const data = await requestJson("/api/v1/settings/theme");
    apply(data.palette);
    applyLayout(data.layout_theme || "classic");
    renderSelection();
    return data.palette;
  },
  set: persist,
  reset: () => persist("teal")
};
