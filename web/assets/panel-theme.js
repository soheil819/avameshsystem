// web/src/panel/layout-picker.ts
var layouts = ["classic", "atlas", "glass"];
function createLayoutPicker(onSelect) {
  const card2 = document.createElement("section");
  card2.className = "card layout-theme-card";
  card2.setAttribute("aria-labelledby", "layoutTitle");
  const title2 = document.createElement("h2");
  title2.id = "layoutTitle";
  const hint = document.createElement("p");
  hint.className = "help";
  const group = document.createElement("div");
  group.className = "layout-theme-options";
  group.setAttribute("role", "group");
  group.setAttribute("aria-labelledby", title2.id);
  card2.append(title2, hint, group);
  const choices = layouts.map((id) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ghost";
    button.dataset.layoutTheme = id;
    const sample = document.createElement("span");
    sample.className = "layout-preview";
    sample.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    const check = document.createElement("span");
    check.className = "layout-theme-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "\u2713";
    button.append(sample, label, check);
    button.addEventListener("click", () => onSelect(id));
    group.append(button);
    return { id, button, label };
  });
  function select(value) {
    const layout = layouts.find((id) => id === value) ?? "classic";
    for (const { id, button } of choices) button.setAttribute("aria-pressed", String(id === layout));
    return layout;
  }
  function translate(t) {
    title2.textContent = t("theme.layout", "\u0638\u0627\u0647\u0631 \u067E\u0646\u0644");
    hint.textContent = t("theme.layoutHint", "\u0647\u0631 \u0633\u0647 \u062A\u0645 \u0628\u0627 \u0631\u0646\u06AF \u062A\u0623\u06A9\u06CC\u062F\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0634\u0645\u0627 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u0646\u062F.");
    const names = { classic: "\u0646\u0626\u0648\u0646", atlas: "\u0627\u0637\u0644\u0633", glass: "\u0634\u06CC\u0634\u0647\u200C\u0627\u06CC" };
    for (const { id, label } of choices) label.textContent = t(`theme.layout.${id}`, names[id]);
  }
  return { card: card2, select, translate };
}

// web/src/shared/api.ts
var ApiNetworkError = class extends Error {
  constructor(cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(detail || "Network request failed");
    this.name = "ApiNetworkError";
  }
};
var ApiHttpError = class extends Error {
  constructor(status, hasDetail, outcomeUnknown, message) {
    super(message);
    this.status = status;
    this.hasDetail = hasDetail;
    this.outcomeUnknown = outcomeUnknown;
    this.name = "ApiHttpError";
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
    const detail = typeof payload.error === "string" ? payload.error.trim() : "";
    throw new ApiHttpError(response.status, Boolean(detail), payload.outcome_unknown === true, detail || `\u062E\u0637\u0627\u06CC ${response.status}`);
  }
  return data;
}

// web/src/panel/palette-registry.ts
var palettes = [
  { id: "teal", name: "\u0641\u06CC\u0631\u0648\u0632\u0647\u200C\u0627\u06CC", primary: "#0fae9e", secondary: "#23ddc6", soft: "#10332f", border: "#1f675d", highlight: "#88f1dd", deep: "#106258" },
  { id: "blue", name: "\u0622\u0628\u06CC", primary: "#4d91ff", secondary: "#73b6ff", soft: "#142d4d", border: "#315b8e", highlight: "#a8d1ff", deep: "#235497" },
  { id: "mint", name: "\u0633\u0628\u0632 \u0646\u0639\u0646\u0627\u06CC\u06CC", primary: "#30b779", secondary: "#72dfa8", soft: "#143528", border: "#2f704f", highlight: "#a3e7bf", deep: "#17613e" },
  { id: "amber", name: "\u06A9\u0647\u0631\u0628\u0627\u06CC\u06CC", primary: "#d79825", secondary: "#f2bd55", soft: "#38290f", border: "#806021", highlight: "#f7d58b", deep: "#754909" },
  { id: "coral", name: "\u0645\u0631\u062C\u0627\u0646\u06CC", primary: "#d56450", secondary: "#f58d78", soft: "#3b211e", border: "#7b453c", highlight: "#ffb2a3", deep: "#933d2e" },
  { id: "rose", name: "\u0631\u0632", primary: "#ef668f", secondary: "#ff9bb7", soft: "#3b1d2d", border: "#85445f", highlight: "#ffb0cb", deep: "#913254" },
  { id: "violet", name: "\u0628\u0646\u0641\u0634", primary: "#9675f4", secondary: "#b8a3ff", soft: "#271d43", border: "#5d4b93", highlight: "#d2c3ff", deep: "#583aa2" },
  { id: "ice", name: "\u06CC\u062E\u06CC", primary: "#36a8ca", secondary: "#65d0e5", soft: "#12303b", border: "#26586b", highlight: "#8edfeb", deep: "#125c72" }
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
  for (const key of ["primary", "secondary", "soft", "border", "highlight", "deep"]) {
    root.style.setProperty(`--palette-${key}`, palette[key]);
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
var description = document.createElement("p");
description.className = "help";
headingCopy.append(title, description);
var count = document.createElement("span");
count.className = "pill";
heading.append(headingCopy, count);
var grid = document.createElement("div");
grid.className = "palette-grid";
grid.setAttribute("role", "group");
grid.setAttribute("aria-labelledby", title.id);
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
reset.addEventListener("click", () => void persist("teal"));
card.append(heading, grid, reset);
function renderSelection() {
  for (const button of grid.querySelectorAll("[data-palette]")) {
    button.setAttribute("aria-pressed", String(button.dataset.palette === selected));
  }
}
function renderLabels() {
  picker.translate(localized);
  title.textContent = localized("theme.title", "\u062A\u0645 \u0631\u0646\u06AF\u06CC \u067E\u0646\u0644");
  description.textContent = localized("theme.description", "\u06CC\u06A9 \u0631\u0646\u06AF \u062A\u0623\u06A9\u06CC\u062F\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u061B \u0632\u0645\u06CC\u0646\u0647\u060C \u0645\u062A\u0646 \u0648 \u0686\u06CC\u062F\u0645\u0627\u0646 \u067E\u0646\u0644 \u062B\u0627\u0628\u062A \u0645\u06CC\u200C\u0645\u0627\u0646\u0646\u062F.");
  count.textContent = localized("theme.count", "{count} \u062A\u0645").replace("{count}", String(palettes.length));
  reset.textContent = localized("theme.reset", "\u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u0631\u0646\u06AF \u067E\u0627\u06CC\u0647");
  for (const palette of palettes) {
    const label = grid.querySelector(`[data-palette="${palette.id}"] .palette-name`);
    if (label) label.childNodes[0].textContent = localized(`theme.${palette.id}`, palette.name);
  }
}
function showSaveError(container) {
  const error = document.createElement("p");
  error.className = "error";
  error.setAttribute("role", "alert");
  error.textContent = localized("theme.saveFailed", "\u0630\u062E\u06CC\u0631\u0647\u0654 \u062A\u0645 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F\u061B \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646.");
  container.querySelector('[role="alert"]')?.remove();
  container.append(error);
}
async function persist(id) {
  const palette = palettes.some((item) => item.id === id) ? id : "teal";
  card.querySelector('[role="alert"]')?.remove();
  apply(palette);
  renderSelection();
  try {
    await requestJson("/api/v1/settings/theme", { method: "POST", body: JSON.stringify({ palette }) });
  } catch (error) {
    showSaveError(card);
    console.warn(error);
  }
}
var settings = document.querySelector('[data-page-view="settings"]');
var picker = createLayoutPicker((id) => void persistLayout(id));
function applyLayout(id) {
  selectedLayout = picker.select(id);
  root.dataset.layoutTheme = selectedLayout;
}
async function persistLayout(id) {
  picker.card.querySelector('[role="alert"]')?.remove();
  applyLayout(id);
  try {
    await requestJson("/api/v1/settings/theme", { method: "POST", body: JSON.stringify({ layout_theme: selectedLayout }) });
  } catch (error) {
    showSaveError(picker.card);
    console.warn("layout theme save failed", error);
  }
}
if (settings) settings.prepend(picker.card, card);
applyLayout(selectedLayout);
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
