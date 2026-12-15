// web/src/shared/api.ts
var ApiNetworkError = class extends Error {
  constructor(cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(detail || "Network request failed");
    this.name = "ApiNetworkError";
  }
};
async function requestJson(path4, options = {}, onHttpError) {
  const headers = new Headers({ "Content-Type": "application/json" });
  new Headers(options.headers).forEach((value, key) => headers.set(key, value));
  let response;
  try {
    response = await fetch(path4, {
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
    onHttpError?.(path4, response.status, payload);
    throw new Error(payload.error || `\u062E\u0637\u0627\u06CC ${response.status}`);
  }
  return data;
}

// web/src/panel/ava-mmd-billing.ts
var repRoot = "/api/v1/ava-service/mmd/representative";
var ownerPath = "/api/v1/settings/ava-service/mmd-billing";
var viaMmd = () => location.hash === "#mmd-representative";
var fa = new Intl.NumberFormat("fa-IR");
var tomans = (v) => fa.format(v) + " \u062A\u0648\u0645\u0627\u0646";
function mmdExpiryTarget(milliseconds) {
  if (milliseconds >= 0) {
    const date = new Date(milliseconds);
    return "\u062A\u0627\u0631\u06CC\u062E \u0627\u0646\u0642\u0636\u0627: " + date.toLocaleString("fa-IR") + " \xB7 " + date.toISOString();
  }
  let left = -milliseconds;
  const units = [[864e5, "\u0631\u0648\u0632"], [36e5, "\u0633\u0627\u0639\u062A"], [6e4, "\u062F\u0642\u06CC\u0642\u0647"], [1e3, "\u062B\u0627\u0646\u06CC\u0647"], [1, "\u0645\u06CC\u0644\u06CC\u200C\u062B\u0627\u0646\u06CC\u0647"]];
  const parts = [];
  for (const [factor, label3] of units) {
    const count = Math.floor(left / factor);
    if (count) {
      parts.push(fa.format(count) + " " + label3);
      left %= factor;
    }
  }
  return "\u0645\u0647\u0644\u062A \u067E\u0633 \u0627\u0632 \u0627\u0648\u0644\u06CC\u0646 \u0627\u0633\u062A\u0641\u0627\u062F\u0647: " + parts.join(" \u0648 ");
}
var elem = (id) => document.getElementById(id);
var digits = (s) => s.replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) - (d > "\u0669" ? 1776 : 1632)));
var maxPrice = 1e12;
var maxReceiptBytes = 2 * 1024 * 1024;
var names = { pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC", applying: "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u0645\u0627\u0644 \u0631\u0648\u06CC MMD", review: "\u0646\u062A\u06CC\u062C\u0647 \u0646\u0627\u0645\u0634\u062E\u0635\u061B \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC \u062F\u0633\u062A\u06CC", approved: "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F", rejected: "\u0631\u062F \u0634\u062F" };
var msg = (e) => e instanceof Error ? e.message : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.";
function node(tag, text = "", cls = "") {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
function button(label3, action3, cls = "ghost") {
  const b = node("button", label3, cls);
  b.type = "button";
  b.onclick = action3;
  return b;
}
function normalizeAmount(s) {
  const v = digits(s.trim()).replace(/[٬,\s]/g, "");
  if (!/^\d+$/.test(v) || !Number.isSafeInteger(Number(v)) || Number(v) > maxPrice) throw new Error("\u062A\u0639\u0631\u0641\u0647 \u0631\u0627 \u0628\u0647 \u0635\u0648\u0631\u062A \u0639\u062F\u062F \u0635\u062D\u06CC\u062D \u0648 \u0628\u0647 \u062A\u0648\u0645\u0627\u0646 \u0648\u0627\u0631\u062F \u06A9\u0646.");
  return Number(v);
}
function receiptBlob(raw) {
  if (typeof raw !== "string") throw new Error("\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const base = raw.replace(/^data:image\/jpeg;base64,/, "");
  if (base.length > Math.ceil(maxReceiptBytes / 3) * 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(base)) throw new Error("\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const bytes3 = Uint8Array.from(atob(base), (ch) => ch.charCodeAt(0));
  if (bytes3.length > maxReceiptBytes || bytes3[0] !== 255 || bytes3[1] !== 216 || bytes3[2] !== 255) throw new Error("\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  return new Blob([bytes3], { type: "image/jpeg" });
}
function createMmdBilling(host, kind, onExpired) {
  const path4 = kind === "rep" ? repRoot + "/billing" : ownerPath;
  const heading = node("h2", kind === "rep" ? "\u062A\u0645\u062F\u06CC\u062F \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 MMD" : "\u062A\u0645\u062F\u06CC\u062F \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 MMD");
  const availability = node("p", "", "help");
  availability.setAttribute("role", "status");
  const info2 = node("p", kind === "rep" ? "\u062D\u0633\u0627\u0628 \u0646\u0645\u0627\u06CC\u0646\u062F\u06AF\u06CC: \u0641\u0642\u0637 \u062A\u0639\u0631\u0641\u0647\u060C \u0631\u0633\u06CC\u062F \u0648 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u062E\u0648\u062F\u062A." : "\u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u06A9\u0644: \u0641\u0642\u0637 \u062A\u0639\u0631\u0641\u0647\u060C \u0631\u0633\u06CC\u062F \u0648 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645.", "help");
  const reload = button("\u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC", () => void load());
  const head = node("header", "", "row");
  head.append(heading, reload);
  const toolbar = node("div", "", "card");
  toolbar.append(head, info2, availability);
  const settings = node("div", "", "card");
  const queue = node("div", "", "card");
  const status2 = node("p", "", "help");
  status2.setAttribute("role", "status");
  const dialog = node("dialog", "", "ava-qr-dialog ava-mmd-link-dialog");
  const title = node("h3", "\u0631\u0633\u06CC\u062F \u062A\u0645\u062F\u06CC\u062F MMD");
  title.id = "avaMmdReceiptTitle-" + kind;
  dialog.setAttribute("aria-labelledby", title.id);
  const detail = node("p");
  const picture = node("img");
  picture.alt = "\u0631\u0633\u06CC\u062F \u067E\u0631\u062F\u0627\u062E\u062A MMD";
  picture.style.cssText = "max-width:100%;max-height:55vh;object-fit:contain;display:block;margin:auto";
  const popupStatus = node("p", "", "help");
  popupStatus.setAttribute("role", "status");
  const actions = node("div", "", "actions");
  const exit = button("\u0628\u0633\u062A\u0646", () => dialog.close());
  dialog.append(title, detail, picture, popupStatus, actions);
  host.append(toolbar, settings, queue, status2, dialog);
  let active = false, epoch = 0, url = "", busy = false, read;
  let latest;
  let selection;
  function resetDialog() {
    selection = void 0;
    picture.removeAttribute("src");
    picture.hidden = true;
    picture.onload = null;
    picture.onerror = null;
    if (url) {
      URL.revokeObjectURL(url);
      url = "";
    }
    actions.replaceChildren();
    popupStatus.textContent = "";
    detail.textContent = "";
  }
  dialog.addEventListener("close", () => {
    if (!dialog.open) resetDialog();
  });
  function close() {
    active = false;
    ++epoch;
    read?.abort();
    latest = void 0;
    if (dialog.open) dialog.close();
    resetDialog();
    settings.replaceChildren();
    queue.replaceChildren();
    status2.textContent = "";
    availability.textContent = "";
    host.hidden = true;
  }
  function api2(opts = {}) {
    return requestJson(path4, opts, (_path, code) => {
      if (kind === "rep" && active && (code === 401 || code === 403)) onExpired?.();
    });
  }
  function post3(body) {
    return api2({ method: "POST", body: JSON.stringify(body) });
  }
  async function load(keepMessage = false) {
    if (!active) return;
    read?.abort();
    read = new AbortController();
    const turn = ++epoch;
    if (!keepMessage) status2.textContent = "";
    availability.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0633\u0637\u062D \u062F\u0633\u062A\u0631\u0633\u06CC \u0648 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u2026";
    reload.disabled = true;
    try {
      const data = await api2({ signal: read.signal });
      if (!active || turn !== epoch) return;
      latest = data;
      availability.textContent = kind === "rep" ? "\u062F\u0633\u062A\u0631\u0633\u06CC \u0646\u0645\u0627\u06CC\u0646\u062F\u06AF\u06CC \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F." : "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u062A\u0645\u062F\u06CC\u062F \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F.";
      render2(data);
    } catch (e) {
      if (active && turn === epoch) {
        latest = void 0;
        settings.replaceChildren();
        queue.replaceChildren();
        availability.textContent = "\u062F\u0633\u062A\u0631\u0633\u06CC \u06CC\u0627 \u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 MMD \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F.";
        status2.textContent = msg(e);
      }
    } finally {
      if (turn === epoch) reload.disabled = busy;
    }
  }
  function render2(data) {
    const form = node("form", "", "form");
    form.autocomplete = "off";
    const fields = [
      ["card", "\u0634\u0645\u0627\u0631\u0647 \u06A9\u0627\u0631\u062A \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u062C\u0647", data.card ?? "", 30],
      ["holder", "\u0646\u0627\u0645 \u062F\u0627\u0631\u0646\u062F\u0647\u0654 \u06A9\u0627\u0631\u062A", data.holder ?? "", 120],
      ["day", "\u0642\u06CC\u0645\u062A \u0647\u0631 \u0631\u0648\u0632 (\u062A\u0648\u0645\u0627\u0646)", data.day == null ? "" : String(data.day), 24],
      ["gb", "\u0642\u06CC\u0645\u062A \u0647\u0631 \u06AF\u06CC\u06AF\u0627\u0628\u0627\u06CC\u062A (\u062A\u0648\u0645\u0627\u0646)", data.gb == null ? "" : String(data.gb), 24]
    ];
    const inputs = {};
    const submit = node("button", "\u0630\u062E\u06CC\u0631\u0647\u0654 \u062A\u0639\u0631\u0641\u0647 \u0648 \u06A9\u0627\u0631\u062A");
    for (const [key, label3, value, limit] of fields) {
      const f = node("label", "", "field"), i = node("input");
      i.maxLength = limit;
      i.value = value;
      if (key !== "holder") {
        i.dir = "ltr";
        i.inputMode = "numeric";
      }
      if (key === "day" || key === "gb") i.required = true;
      i.disabled = busy;
      inputs[key] = i;
      f.append(node("span", label3), i);
      form.append(f);
    }
    submit.disabled = busy;
    const submitRow = node("div", "", "wide actions");
    submitRow.append(submit);
    form.append(submitRow);
    form.onsubmit = (event) => {
      event.preventDefault();
      const card = digits(inputs.card.value).replace(/[\s-]/g, ""), holder = inputs.holder.value.trim();
      try {
        if ((card || holder) && (!/^\d{16}$/.test(card) || /^0{16}$/.test(card) || !holder)) throw new Error("\u0634\u0645\u0627\u0631\u0647 \u06A9\u0627\u0631\u062A \u06F1\u06F6 \u0631\u0642\u0645\u06CC \u0648 \u0646\u0627\u0645 \u062F\u0627\u0631\u0646\u062F\u0647 \u0631\u0627 \u0628\u0627 \u0647\u0645 \u0648\u0627\u0631\u062F \u06A9\u0646\u061B \u0628\u0631\u0627\u06CC \u067E\u0627\u06A9 \u06A9\u0631\u062F\u0646\u060C \u0647\u0631 \u062F\u0648 \u0631\u0627 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631.");
        void mutate({ action: "settings", card, holder, day: normalizeAmount(inputs.day.value), gb: normalizeAmount(inputs.gb.value) }, "\u062A\u0639\u0631\u0641\u0647 \u0648 \u06A9\u0627\u0631\u062A MMD \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.");
      } catch (e) {
        status2.textContent = msg(e);
      }
    };
    settings.replaceChildren(node("h3", "\u062A\u0639\u0631\u0641\u0647 \u0648 \u06A9\u0627\u0631\u062A MMD"), node("p", "\u062A\u0639\u0631\u0641\u0647\u200C\u0647\u0627 \u0628\u0631 \u062D\u0633\u0628 \u062A\u0648\u0645\u0627\u0646 \u0647\u0633\u062A\u0646\u062F \u0648 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u0646\u062F \u0635\u0641\u0631 \u0628\u0627\u0634\u0646\u062F. \u067E\u0631\u062F\u0627\u062E\u062A \u062F\u0633\u062A\u06CC \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0627\u06CC\u0646 \u067E\u0646\u0644 \u062A\u0631\u0627\u06A9\u0646\u0634 \u0628\u0627\u0646\u06A9\u06CC \u0627\u062C\u0631\u0627 \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F.", "help"), form);
    const items = Array.isArray(data.requests) ? data.requests : [];
    queue.replaceChildren(node("h3", "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u062A\u0645\u062F\u06CC\u062F MMD"));
    if (!items.length) {
      queue.append(node("p", "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.", "empty"));
      return;
    }
    const list = node("ul", "", "ava-billing-list");
    list.style.cssText = "list-style:none;padding-inline-start:0";
    for (const row of items) {
      const li = node("li", "", "card");
      const label3 = node("b", row.username);
      label3.dir = "auto";
      const mark = node("span", names[row.status] ?? "\u0648\u0636\u0639\u06CC\u062A \u0646\u0627\u0645\u0634\u062E\u0635", "pill " + (row.status === "approved" ? "up" : row.status === "rejected" ? "down" : ""));
      const caption = node("div", "", "row");
      caption.append(label3, mark);
      const itemActions = node("div", "", "actions");
      const manual = (row.status === "review" || row.status === "applying") && row.manual_plan;
      if (row.receipt === true || row.status === "pending" || manual) itemActions.append(button(
        row.status === "pending" ? "\u0628\u0631\u0631\u0633\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A" : manual ? "\u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A \u062B\u0628\u062A \u062F\u0631 MMD" : "\u0645\u0634\u0627\u0647\u062F\u0647\u0654 \u0631\u0633\u06CC\u062F",
        () => review(row)
      ));
      if (row.status === "review") li.append(caption, node("p", "\u0646\u062A\u06CC\u062C\u0647\u0654 \u0627\u0639\u0645\u0627\u0644 \u0631\u0648\u06CC MMD \u0642\u0637\u0639\u06CC \u0646\u06CC\u0633\u062A. \u0642\u0628\u0644 \u0627\u0632 \u0647\u0631 \u0627\u0642\u062F\u0627\u0645\u060C \u0648\u0636\u0639\u06CC\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u062F\u0631 \u062E\u0648\u062F MMD \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u061B \u0627\u0631\u0633\u0627\u0644 \u062F\u0648\u0628\u0627\u0631\u0647 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u062A\u0645\u062F\u06CC\u062F \u0631\u0627 \u062A\u06A9\u0631\u0627\u0631 \u06A9\u0646\u062F.", "help"));
      else li.append(caption);
      li.append(node("p", fa.format(row.days) + " \u0631\u0648\u0632 \xB7 " + fa.format(row.gb) + " \u06AF\u06CC\u06AF\u0627\u0628\u0627\u06CC\u062A \xB7 " + tomans(row.total_toman), "help"));
      if (row.review_reason) li.append(node("p", row.review_reason, "help"));
      if (row.rejection_reason) li.append(node("p", "\u062F\u0644\u06CC\u0644 \u0631\u062F: " + row.rejection_reason, "help"));
      li.append(itemActions);
      list.append(li);
    }
    queue.append(list);
  }
  async function mutate(payload, success) {
    if (!active || !latest || busy) return;
    const turn = epoch;
    busy = true;
    reload.disabled = true;
    host.querySelectorAll("input,button,textarea").forEach((e) => e.disabled = true);
    status2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A\u2026";
    try {
      const result = await post3(payload);
      if (active && turn === epoch) {
        status2.textContent = result.status === "review" ? "\u0646\u062A\u06CC\u062C\u0647 \u0642\u0637\u0639\u06CC \u0646\u06CC\u0633\u062A\u061B \u0628\u062F\u0648\u0646 \u0628\u0631\u0631\u0633\u06CC \u062F\u0633\u062A\u06CC \u0631\u0648\u06CC MMD \u0627\u0642\u062F\u0627\u0645 \u0631\u0627 \u062A\u06A9\u0631\u0627\u0631 \u0646\u06A9\u0646." : result.status === "applying" ? "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u0645\u0627\u0644 \u0631\u0648\u06CC MMD\u061B \u0648\u0636\u0639\u06CC\u062A \u0631\u0627 \u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC \u06A9\u0646." : success;
        if (dialog.open) dialog.close();
        resetDialog();
        busy = false;
        await load(true);
      }
    } catch (e) {
      if (active && turn === epoch) {
        if (payload.action === "approve") {
          status2.textContent = "\u062A\u0623\u06CC\u06CC\u062F \u0642\u0637\u0639\u06CC \u0646\u0634\u062F. \u0627\u0628\u062A\u062F\u0627 \u0648\u0636\u0639\u06CC\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648 MMD \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.";
          if (dialog.open) dialog.close();
          resetDialog();
          busy = false;
          await load(true);
        } else {
          status2.textContent = msg(e);
          popupStatus.textContent = msg(e);
          reload.disabled = false;
          settings.querySelectorAll("button,input").forEach((el3) => el3.disabled = false);
          queue.querySelectorAll("button").forEach((el3) => el3.disabled = false);
          if (dialog.open) actions.querySelectorAll("button,textarea").forEach((el3) => el3.disabled = false);
          if (dialog.open && selection?.status === "pending") {
            const approve = actions.querySelector("[data-mmd-approve]");
            if (approve) approve.disabled = selection.total_toman > 0 && (!picture.complete || !picture.naturalWidth);
          }
        }
      }
    } finally {
      if (turn === epoch) busy = false;
    }
  }
  function review(row) {
    if (!active || busy || dialog.open) return;
    resetDialog();
    selection = row;
    let ready = !row.receipt && row.total_toman === 0;
    detail.textContent = row.username + " \xB7 " + tomans(row.total_toman);
    actions.append(exit);
    const plan = row.manual_plan;
    if ((row.status === "review" || row.status === "applying") && plan) {
      const expiry = typeof plan.expiry_after_ms === "number" && Number.isSafeInteger(plan.expiry_after_ms) ? plan.expiry_after_ms : null;
      const quota = typeof plan.quota_after_bytes === "number" && Number.isSafeInteger(plan.quota_after_bytes) ? plan.quota_after_bytes : null;
      if (expiry !== null || quota !== null) {
        const target = node("div", "", "notice");
        target.append(node("strong", "\u0645\u0642\u0627\u062F\u06CC\u0631 \u0646\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u0628\u0627\u06CC\u062F \u062F\u0631 MMD \u062B\u0628\u062A \u0634\u062F\u0647 \u0628\u0627\u0634\u0646\u062F"));
        if (expiry !== null && Math.abs(expiry) <= 864e13) target.append(node("p", mmdExpiryTarget(expiry)));
        if (quota !== null) target.append(node("p", "\u062D\u062C\u0645 \u06A9\u0644: " + fa.format(quota / 1073741824) + " \u06AF\u06CC\u06AF\u0627\u0628\u0627\u06CC\u062A (" + fa.format(quota) + " \u0628\u0627\u06CC\u062A)"));
        target.append(node("p", "\u0627\u0648\u0644 \u0645\u0642\u062F\u0627\u0631\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u0631\u0627 \u062F\u0631 MMD \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646. \u0627\u06AF\u0631 \u0647\u0646\u0648\u0632 \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F\u0647\u060C \u0622\u0646\u200C\u0647\u0627 \u0631\u0627 \u062F\u0631 MMD \u062B\u0628\u062A \u06A9\u0646. \u0627\u06CC\u0646 \u062F\u06A9\u0645\u0647 \u0641\u0642\u0637 \u0645\u0642\u062F\u0627\u0631\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0645\u062F\u06CC\u062F \u0646\u0645\u06CC\u200C\u0641\u0631\u0633\u062A\u062F.", "help"));
        detail.append(target);
        actions.append(button("\u0628\u0631\u0631\u0633\u06CC \u0648 \u062B\u0628\u062A \u062A\u0623\u06CC\u06CC\u062F \u062F\u0633\u062A\u06CC", () => {
          if (confirm("\u0645\u0642\u062F\u0627\u0631\u0647\u0627\u06CC \u0646\u0647\u0627\u06CC\u06CC \u0631\u0627 \u062F\u0631 \u062E\u0648\u062F \u067E\u0646\u0644 MMD \u0628\u0631\u0631\u0633\u06CC \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u061F")) void mutate({ action: "confirm_manual", id: row.id }, "\u0645\u0642\u0627\u062F\u06CC\u0631 \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062F\u0631 MMD \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F.");
        }, ""));
      }
    }
    if (row.status === "pending") {
      const approve = button("\u062A\u0623\u06CC\u06CC\u062F \u067E\u0631\u062F\u0627\u062E\u062A \u0648 \u062A\u0645\u062F\u06CC\u062F", () => {
        if (ready && confirm(row.total_toman === 0 ? "\u062A\u0645\u062F\u06CC\u062F \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0645\u06CC\u200C\u06A9\u0646\u06CC\u061F" : "\u0648\u0627\u0631\u06CC\u0632 \u0631\u0627 \u062F\u0631 \u062D\u0633\u0627\u0628 \u0628\u0627\u0646\u06A9\u06CC \u0628\u0631\u0631\u0633\u06CC \u06A9\u0631\u062F\u06CC \u0648 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u06CC \u067E\u0631\u062F\u0627\u062E\u062A \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u06A9\u0646\u06CC\u061F")) void mutate({ action: "approve", id: row.id }, "\u062A\u0645\u062F\u06CC\u062F \u062F\u0631 MMD \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F.");
      }, "");
      approve.dataset.mmdApprove = "";
      approve.disabled = !ready;
      const rejectForm = node("form", "", "form");
      const reason = node("textarea");
      reason.maxLength = 500;
      reason.rows = 2;
      reason.required = true;
      const l = node("label", "", "field");
      l.append(node("span", "\u062F\u0644\u06CC\u0644 \u0631\u062F \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631"), reason);
      const reject = node("button", "\u0631\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A", "danger");
      rejectForm.append(l, reject);
      rejectForm.onsubmit = (event) => {
        event.preventDefault();
        const r = reason.value.trim();
        if (r) void mutate({ action: "reject", id: row.id, reason: r }, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062F \u0634\u062F.");
        else popupStatus.textContent = "\u062F\u0644\u06CC\u0644 \u0631\u062F \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633.";
      };
      actions.append(approve, rejectForm);
      picture.onload = () => {
        if (selection === row && dialog.open) {
          ready = true;
          approve.disabled = false;
          popupStatus.textContent = "\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0631\u0627 \u0628\u0627 \u0648\u0627\u0631\u06CC\u0632 \u0628\u0627\u0646\u06A9\u06CC \u062A\u0637\u0628\u06CC\u0642 \u0628\u062F\u0647.";
        }
      };
    } else picture.onload = () => {
      if (selection === row && dialog.open) popupStatus.textContent = "";
    };
    picture.onerror = () => {
      if (selection === row) popupStatus.textContent = "\u0646\u0645\u0627\u06CC\u0634 \u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0645\u0645\u06A9\u0646 \u0646\u06CC\u0633\u062A.";
    };
    dialog.showModal();
    if (!row.receipt) {
      popupStatus.textContent = row.total_toman === 0 ? "\u062A\u0645\u062F\u06CC\u062F \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0627\u0633\u062A \u0648 \u0631\u0633\u06CC\u062F \u0628\u0627\u0646\u06A9\u06CC \u0646\u062F\u0627\u0631\u062F." : "\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.";
      return;
    }
    popupStatus.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0631\u0633\u06CC\u062F\u2026";
    void post3({ action: "receipt", id: row.id }).then((result) => {
      if (selection !== row || !dialog.open) return;
      url = URL.createObjectURL(receiptBlob(result.image));
      picture.src = url;
      picture.hidden = false;
    }).catch((e) => {
      if (selection === row && dialog.open) popupStatus.textContent = msg(e);
    });
  }
  return { open: () => {
    if (!active) {
      active = true;
      busy = false;
      host.hidden = false;
      void load();
    }
  }, close };
}
function createMmdRepresentative() {
  const login = elem("avaMmdLoginView"), portal = elem("avaMmdRepView");
  const form = elem("avaMmdLoginForm"), fieldset = elem("avaMmdCredentials");
  const name = elem("avaMmdRepUsername"), password = elem("avaMmdRepPassword"), code = elem("avaMmdRepCode");
  const message2 = elem("avaMmdLoginMessage");
  const notice = (text) => {
    message2.textContent = text;
  };
  function showForm(text) {
    portal.hidden = true;
    billing.close();
    elem("avaMmdRepName").textContent = "";
    login.hidden = false;
    fieldset.disabled = location.protocol !== "https:";
    notice(text);
  }
  const billing = createMmdBilling(elem("avaMmdRepBilling"), "rep", () => showForm("\u0646\u0634\u0633\u062A \u0646\u0645\u0627\u06CC\u0646\u062F\u06AF\u06CC \u067E\u0627\u06CC\u0627\u0646 \u06CC\u0627\u0641\u062A\u0647 \u06CC\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647\u061B \u062F\u0648\u0628\u0627\u0631\u0647 \u0648\u0627\u0631\u062F \u0634\u0648."));
  function signed2(username) {
    form.reset();
    login.hidden = true;
    portal.hidden = false;
    elem("avaMmdRepName").textContent = username;
    elem("avaMmdRepTitle").focus();
    billing.open();
  }
  function api2(action3, body) {
    return requestJson(repRoot + action3, body ? { method: "POST", body: JSON.stringify(body) } : {});
  }
  let starting = false;
  function start() {
    if (!viaMmd() || starting) return;
    starting = true;
    elem("loginView").hidden = true;
    elem("app").hidden = true;
    showForm("\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u0646\u0634\u0633\u062A \u0646\u0645\u0627\u06CC\u0646\u062F\u06AF\u06CC\u2026");
    fieldset.disabled = true;
    if (location.protocol !== "https:") {
      notice("\u0628\u0631\u0627\u06CC \u0648\u0631\u0648\u062F \u0646\u0645\u0627\u06CC\u0646\u062F\u0647 \u0627\u0632 \u0646\u0634\u0627\u0646\u06CC HTTPS \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.");
      return;
    }
    void api2("/session").then((user) => {
      if (user.role === "mmd_representative") signed2(user.username);
    }).catch(() => showForm("\u0628\u0627 \u062D\u0633\u0627\u0628 \u0646\u0645\u0627\u06CC\u0646\u062F\u06AF\u06CC \u062E\u0648\u062F\u0650 MMD \u0648\u0627\u0631\u062F \u0634\u0648."));
  }
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    if (fieldset.disabled) return;
    const value = digits(code.value.trim());
    if (value && !/^\d{6}$/.test(value)) {
      notice("\u06A9\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0628\u0627\u06CC\u062F \u0634\u0634 \u0631\u0642\u0645 \u0628\u0627\u0634\u062F.");
      return;
    }
    const username = name.value.trim(), secret = password.value;
    password.value = "";
    code.value = "";
    fieldset.disabled = true;
    notice("\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u0648\u0631\u0648\u062F MMD\u2026");
    try {
      const user = await api2("/login", { username, password: secret, ...value ? { code: value } : {} });
      if (user.role !== "mmd_representative") throw new Error("\u0646\u0634\u0633\u062A \u0646\u0645\u0627\u06CC\u0646\u062F\u06AF\u06CC \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F.");
      signed2(user.username);
    } catch (e) {
      showForm(msg(e));
      password.focus();
    }
  };
  const logout = elem("avaMmdRepLogout");
  logout.onclick = async () => {
    logout.disabled = true;
    try {
      await api2("/logout", {});
      showForm("\u0627\u0632 \u062D\u0633\u0627\u0628 \u0646\u0645\u0627\u06CC\u0646\u062F\u06AF\u06CC MMD \u062E\u0627\u0631\u062C \u0634\u062F\u06CC.");
    } catch {
      showForm("\u062E\u0631\u0648\u062C \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F. \u0628\u0631\u0627\u06CC \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0635\u0641\u062D\u0647 \u0631\u0627 \u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC \u06A9\u0646.");
    } finally {
      logout.disabled = false;
    }
  };
  for (const id of ["avaMmdLoginLink", "avaMmdBackLogin", "avaMmdBackPanel"]) elem(id).addEventListener("click", (event) => {
    event.preventDefault();
    location.hash = id === "avaMmdLoginLink" ? "mmd-representative" : "";
    location.reload();
  });
  window.addEventListener("hashchange", () => {
    if (viaMmd() !== starting) location.reload();
  });
  return { start, isRoute: viaMmd };
}

// web/src/panel/ava-billing.ts
var captions = { pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC", review: "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631 \u06A9\u0644", applying: "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u0645\u0627\u0644", approved: "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F", rejected: "\u0631\u062F \u0634\u062F", expired: "\u0645\u0646\u0642\u0636\u06CC \u0634\u062F" };
var number = new Intl.NumberFormat("fa-IR");
var toman = (n) => number.format(n) + " \u062A\u0648\u0645\u0627\u0646";
var make = (tag, copy) => {
  const node2 = document.createElement(tag);
  if (copy !== void 0) node2.textContent = copy;
  return node2;
};
var button2 = (copy, action3, style = "ghost") => {
  const node2 = make("button", copy);
  node2.type = "button";
  node2.className = style;
  node2.onclick = action3;
  return node2;
};
var cardDigits = (raw) => raw.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[\s-]/g, "");
var message = (error) => error instanceof Error ? error.message : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.";
var field = (name, input) => {
  const label3 = make("label");
  label3.className = "field";
  label3.append(make("span", name), input);
  return label3;
};
function createAvaBilling(host, api2, path4, canView, refresh, standalone = false) {
  const disclosure = standalone ? make("section") : make("details");
  disclosure.className = "card ava-renewals";
  disclosure.append(make(standalone ? "h2" : "summary", "\u062A\u0645\u062F\u06CC\u062F\u0647\u0627 \u0648 \u0631\u0633\u06CC\u062F\u0647\u0627\u06CC \u067E\u0631\u062F\u0627\u062E\u062A"));
  const intro = make("p", "\u06A9\u0627\u0631\u0628\u0631 \u067E\u0633 \u0627\u0632 \u062F\u0631\u06CC\u0627\u0641\u062A \u0641\u0627\u06A9\u062A\u0648\u0631\u060C \u0645\u0628\u0644\u063A \u0631\u0627 \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u06CC\u0632 \u0645\u06CC\u200C\u06A9\u0646\u062F. \u0631\u0633\u06CC\u062F \u0648 \u0648\u0627\u0631\u06CC\u0632 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u061B \u0622\u0648\u0627\u0645\u0634 \u067E\u0631\u062F\u0627\u062E\u062A \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0628\u0627\u0646\u06A9\u06CC \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F.");
  intro.className = "help";
  const notice = make("p");
  notice.className = "help";
  notice.setAttribute("role", "status");
  const card = make("input");
  card.type = "text";
  card.inputMode = "numeric";
  card.autocomplete = "off";
  card.maxLength = 21;
  card.dir = "ltr";
  card.required = true;
  const holder = make("input");
  holder.type = "text";
  holder.autocomplete = "off";
  holder.maxLength = 100;
  holder.required = true;
  const form = make("form");
  form.className = "form";
  const cardTitle = make("h3", "\u06A9\u0627\u0631\u062A \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u062C\u0647");
  cardTitle.className = "wide";
  const cardNotice = make("p", "\u0634\u0645\u0627\u0631\u0647 \u06A9\u0627\u0631\u062A \u0628\u0647 \u0645\u0634\u062A\u0631\u06CC\u0627\u0646 \u0647\u0645\u06CC\u0646 \u062D\u0633\u0627\u0628 \u0628\u0631\u0627\u06CC \u067E\u0631\u062F\u0627\u062E\u062A \u0641\u0627\u06A9\u062A\u0648\u0631 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0631\u0645\u0632\u060C CVV2 \u0648 \u062A\u0627\u0631\u06CC\u062E \u0627\u0646\u0642\u0636\u0627 \u0631\u0627 \u0648\u0627\u0631\u062F \u0646\u06A9\u0646.");
  cardNotice.className = "wide help";
  const save = make("button", "\u0630\u062E\u06CC\u0631\u0647\u0654 \u06A9\u0627\u0631\u062A");
  save.type = "submit";
  const actions = make("div");
  actions.className = "wide actions";
  actions.append(save);
  form.append(cardTitle, cardNotice, field("\u0634\u0645\u0627\u0631\u0647 \u06A9\u0627\u0631\u062A (\u06F1\u06F6 \u0631\u0642\u0645)", card), field("\u0646\u0627\u0645 \u0635\u0627\u062D\u0628 \u06A9\u0627\u0631\u062A", holder), actions);
  const list = make("div");
  const refreshButton = button2("\u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC \u0631\u0633\u06CC\u062F\u0647\u0627", refresh);
  const filter = make("select");
  for (const [key, copy] of [["all", "\u0647\u0645\u0647\u0654 \u0648\u0636\u0639\u06CC\u062A\u200C\u0647\u0627"], ["pending", "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC"], ["approved", "\u062A\u0623\u06CC\u06CC\u062F\u0634\u062F\u0647"], ["rejected", "\u0631\u062F\u0634\u062F\u0647"]])
    filter.add(new Option(copy, key));
  filter.onchange = renderRows;
  const search = make("input");
  search.type = "search";
  search.placeholder = "\u062C\u0633\u062A\u200C\u0648\u062C\u0648\u06CC \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC\u2026";
  search.setAttribute("aria-label", "\u062C\u0633\u062A\u200C\u0648\u062C\u0648\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u062A\u0645\u062F\u06CC\u062F");
  search.oninput = renderRows;
  const toolbar = make("div");
  toolbar.className = "ava-billing-toolbar";
  toolbar.append(field("\u062C\u0633\u062A\u200C\u0648\u062C\u0648", search), field("\u0641\u06CC\u0644\u062A\u0631 \u0648\u0636\u0639\u06CC\u062A", filter), refreshButton);
  disclosure.append(intro, notice, form, toolbar, list);
  const dialog = make("dialog");
  dialog.className = "card ava-billing-dialog";
  const title = make("h2", "\u0628\u0631\u0631\u0633\u06CC \u0631\u0633\u06CC\u062F \u062A\u0645\u062F\u06CC\u062F");
  const head = make("div");
  head.className = "row";
  const dismiss = button2("\u0628\u0633\u062A\u0646", () => clearDialog(true));
  head.append(title, dismiss);
  const details = make("p");
  details.className = "help";
  const image = make("img");
  image.alt = "\u0639\u06A9\u0633 \u0631\u0633\u06CC\u062F \u067E\u0631\u062F\u0627\u062E\u062A";
  image.hidden = true;
  const receiptState = make("p");
  receiptState.className = "help";
  receiptState.setAttribute("role", "status");
  const affordance = make("div");
  affordance.className = "actions";
  const accept = button2("\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0639\u0645\u0627\u0644 \u062A\u0645\u062F\u06CC\u062F", () => void approve(), "");
  const reject = button2("\u0646\u0648\u0634\u062A\u0646 \u062F\u0644\u06CC\u0644 \u0631\u062F", () => {
    rejectForm.hidden = false;
    reason.focus();
  }, "ghost");
  affordance.append(accept, reject);
  const reason = make("textarea");
  reason.rows = 3;
  reason.maxLength = 500;
  reason.required = true;
  const rejectForm = make("form");
  rejectForm.hidden = true;
  const rejectSubmit = make("button", "\u062B\u0628\u062A \u0631\u062F \u0648 \u0627\u0631\u0633\u0627\u0644 \u062F\u0644\u06CC\u0644");
  rejectSubmit.type = "submit";
  rejectSubmit.className = "danger";
  rejectForm.append(field("\u062F\u0644\u06CC\u0644 \u0631\u062F\u060C \u0642\u0627\u0628\u0644 \u0645\u0634\u0627\u0647\u062F\u0647 \u0628\u0631\u0627\u06CC \u0645\u0634\u062A\u0631\u06CC", reason), rejectSubmit);
  dialog.append(head, details, receiptState, image, affordance, rejectForm);
  host.append(disclosure, dialog);
  host.hidden = true;
  let active = null, url = "", epoch = 0, busy = false, receiptReady = false, receiptAbort = null;
  let current, dirty = false, saving = false;
  function post3(data, signal) {
    return api2(path4, { method: "POST", body: JSON.stringify(data), signal });
  }
  function clearImage() {
    image.hidden = true;
    image.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
    url = "";
    receiptReady = false;
  }
  function clearDialog(close2) {
    ++epoch;
    receiptAbort?.abort();
    receiptAbort = null;
    active = null;
    busy = false;
    clearImage();
    details.textContent = "";
    receiptState.textContent = "";
    reason.value = "";
    rejectForm.hidden = true;
    if (close2 && dialog.open) dialog.close();
  }
  dialog.addEventListener("close", () => {
    if (!dialog.open) clearDialog(false);
  });
  dialog.addEventListener("cancel", (e) => {
    if (busy) e.preventDefault();
  });
  function setButtons() {
    const pending = active?.status === "pending";
    affordance.hidden = !pending;
    accept.disabled = busy || !receiptReady && active?.total_toman !== 0;
    reject.disabled = busy;
    rejectSubmit.disabled = busy;
    dismiss.disabled = busy;
  }
  async function view(row) {
    if (!canView() || !current || busy) return;
    clearDialog(false);
    active = row;
    const generation = epoch;
    details.textContent = summary(row);
    dialog.showModal();
    setButtons();
    if (!row.receipt) {
      receiptState.textContent = row.total_toman === 0 ? "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0627\u0633\u062A \u0648 \u0631\u0633\u06CC\u062F \u0644\u0627\u0632\u0645 \u0646\u062F\u0627\u0631\u062F." : "\u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062A\u0635\u0648\u06CC\u0631\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647.";
      return;
    }
    receiptState.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u062A\u0635\u0648\u06CC\u0631\u2026";
    const request = new AbortController();
    receiptAbort = request;
    try {
      const { image: encoded } = await post3({ action: "billing_receipt", id: row.id }, request.signal);
      if (!canView() || generation !== epoch || request.signal.aborted) return;
      if (typeof encoded !== "string" || encoded.length > 2796204 || !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(encoded))
        throw Error("\u0641\u0631\u0645\u062A \u0631\u0633\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      const raw = atob(encoded);
      if (raw.length > 2097152) throw Error("\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0628\u0632\u0631\u06AF \u0627\u0633\u062A.");
      const bytes3 = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      url = URL.createObjectURL(new Blob([bytes3], { type: "image/jpeg" }));
      image.src = url;
      await image.decode();
      if (generation !== epoch || !canView()) return;
      image.hidden = false;
      receiptReady = true;
      receiptState.textContent = "";
      setButtons();
    } catch (error) {
      if (canView() && generation === epoch && !request.signal.aborted) {
        clearImage();
        receiptState.textContent = message(error);
      }
    }
  }
  function summary(row) {
    const rates = typeof row.charge_toman === "number" ? " \xB7 \u06A9\u0633\u0631 \u0627\u0632 \u06A9\u06CC\u0641 \u067E\u0648\u0644: " + toman(row.charge_toman) : "";
    return row.username + " \xB7 " + number.format(row.days) + " \u0631\u0648\u0632\u060C " + number.format(row.gb) + " \u06AF\u06CC\u06AF \xB7 \u0645\u0628\u0644\u063A \u0641\u0627\u06A9\u062A\u0648\u0631: " + toman(row.total_toman) + rates;
  }
  async function approve() {
    if (!active || !receiptReady && active.total_toman !== 0 || busy || active.status !== "pending" || !canView()) return;
    const question = active.total_toman === 0 ? "\u062A\u0645\u062F\u06CC\u062F \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0628\u0631\u0627\u06CC \u0645\u0634\u062A\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0634\u0648\u062F\u061F" : "\u0648\u0627\u0631\u06CC\u0632 " + toman(active.total_toman) + " \u0631\u0627 \u062C\u062F\u0627\u06AF\u0627\u0646\u0647 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0631\u062F\u06CC\u061F \u0628\u0627 \u062A\u0623\u06CC\u06CC\u062F\u060C \u062A\u0645\u062F\u06CC\u062F \u0627\u0639\u0645\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F.";
    if (!window.confirm(question)) return;
    await decide({ action: "billing_accept", id: active.id }, "\u062A\u0645\u062F\u06CC\u062F \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F.");
  }
  rejectForm.onsubmit = (ev) => {
    ev.preventDefault();
    if (!active || active.status !== "pending" || busy || !canView()) return;
    const why = reason.value.trim();
    if (!why) {
      receiptState.textContent = "\u062F\u0644\u06CC\u0644 \u0631\u062F \u0631\u0627 \u0628\u0646\u0648\u06CC\u0633.";
      reason.focus();
      return;
    }
    void decide({ action: "billing_reject", id: active.id, reason: why }, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062F \u0634\u062F \u0648 \u062F\u0644\u06CC\u0644 \u0628\u0631\u0627\u06CC \u0645\u0634\u062A\u0631\u06CC \u062B\u0628\u062A \u0634\u062F.");
  };
  async function decide(body, success) {
    const generation = epoch;
    busy = true;
    setButtons();
    try {
      await post3(body);
      if (canView() && generation === epoch) {
        clearDialog(true);
        notice.textContent = success;
        refresh();
      }
    } catch (error) {
      if (canView() && generation === epoch) receiptState.textContent = message(error);
    } finally {
      if (generation === epoch) {
        busy = false;
        setButtons();
      }
    }
  }
  form.oninput = () => {
    dirty = true;
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!canView() || !current || saving) return;
    const digits2 = cardDigits(card.value), name = holder.value.trim();
    if (!/^\d{16}$/.test(digits2) || !name) {
      notice.textContent = "\u0634\u0645\u0627\u0631\u0647\u0654 \u06F1\u06F6 \u0631\u0642\u0645\u06CC \u0648 \u0646\u0627\u0645 \u0635\u0627\u062D\u0628 \u06A9\u0627\u0631\u062A \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646.";
      return;
    }
    if (!window.confirm("\u06A9\u0627\u0631\u062A \u0628\u0627 \u0686\u0647\u0627\u0631 \u0631\u0642\u0645 \u067E\u0627\u06CC\u0627\u0646\u06CC " + digits2.slice(-4) + " \u0628\u0631\u0627\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627\u06CC \u062C\u062F\u06CC\u062F \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u062B\u0628\u062A \u0634\u0648\u062F\u061F")) return;
    saving = true;
    save.disabled = true;
    try {
      await post3({ action: "billing_card", card: digits2, holder: name });
      if (canView() && current) {
        dirty = false;
        notice.textContent = "\u06A9\u0627\u0631\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.";
        refresh();
      }
    } catch (error) {
      if (canView() && current) notice.textContent = message(error);
    } finally {
      saving = false;
      save.disabled = false;
    }
  };
  function render2(snapshot) {
    if (!snapshot) {
      close();
      return;
    }
    current = snapshot;
    host.hidden = false;
    if (!dirty && !saving) {
      card.value = snapshot.card || "";
      holder.value = snapshot.holder || "";
    }
    renderRows();
    if (active && !snapshot.requests.some((r) => r.id === active?.id && r.status === active?.status)) clearDialog(true);
  }
  function renderRows() {
    list.replaceChildren();
    if (!current) return;
    const q = search.value.trim().toLocaleLowerCase();
    const rows = current.requests.filter((row) => (filter.value === "all" || row.status === filter.value || filter.value === "pending" && (row.status === "review" || row.status === "applying")) && (!q || `${row.username} ${row.rejection_reason || ""}`.toLocaleLowerCase().includes(q)));
    if (!rows.length) {
      const empty = make("p", filter.value === "all" && !q ? "\u0641\u0639\u0644\u0627\u064B \u0631\u0633\u06CC\u062F\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u062B\u0628\u062A \u0646\u0634\u062F\u0647." : "\u0641\u0627\u06A9\u062A\u0648\u0631\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u0641\u06CC\u0644\u062A\u0631 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
      empty.className = "empty";
      list.append(empty);
    }
    for (const row of rows) {
      const item = make("div");
      item.className = "ava-billing-row";
      const copy = make("div");
      copy.className = "ava-billing-copy";
      const badge = make("span", captions[row.status] || "\u0646\u0627\u0645\u0634\u062E\u0635");
      badge.className = "ava-billing-badge";
      badge.dataset.state = row.status;
      copy.append(badge, make("span", summary(row)));
      if (row.rejection_reason) copy.append(make("span", "\u062F\u0644\u06CC\u0644 \u0631\u062F: " + row.rejection_reason));
      item.append(copy);
      if (row.receipt || row.status === "pending") item.append(button2("\u0628\u0631\u0631\u0633\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631 \u0648 \u0631\u0633\u06CC\u062F", () => void view(row)));
      list.append(item);
    }
  }
  function close() {
    clearDialog(true);
    host.hidden = true;
    if (disclosure instanceof HTMLDetailsElement) disclosure.open = false;
    notice.textContent = "";
    list.replaceChildren();
    form.reset();
    filter.value = "all";
    search.value = "";
    dirty = false;
    current = void 0;
  }
  return { render: render2, close };
}
function createAvaBillingPage(host, status2, api2, canView) {
  const path4 = "/api/v1/settings/ava-service/subscriptions";
  const billing = createAvaBilling(host, api2, path4, canView, () => void open(), true);
  const retry = button2("\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647", () => void open());
  retry.hidden = true;
  status2.after(retry);
  let generation = 0, request = null;
  async function open() {
    if (!canView()) return;
    request?.abort();
    request = new AbortController();
    const turn = ++generation;
    retry.hidden = true;
    status2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627\u2026";
    try {
      const data = await api2(path4 + "?billing=1", { signal: request.signal });
      if (!canView() || turn !== generation) return;
      billing.render(data.billing ?? void 0);
      retry.hidden = !!data.billing;
      status2.textContent = data.billing ? "" : "\u0627\u062A\u0635\u0627\u0644 \u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.";
    } catch (error) {
      if (canView() && turn === generation) {
        status2.textContent = message(error);
        retry.hidden = false;
      }
    }
  }
  function close() {
    ++generation;
    request?.abort();
    request = null;
    billing.close();
    retry.hidden = true;
    status2.textContent = "";
  }
  return { open, close };
}

// web/src/panel/self-route.ts
var path = "/api/v1/servers/self-route";
var label = (value) => value.startsWith("jump:") ? "\u067E\u0631\u0648\u06A9\u0633\u06CC SSH \xB7 " + value.slice(5) : value.startsWith("outbound:") ? "\u0627\u0648\u062A\u0628\u0627\u0646\u062F Xray \xB7 " + value.slice(9) : "\u0645\u0633\u062A\u0642\u06CC\u0645";
function createSelfRouteControls(api2, enabled, knownSlave) {
  const card = document.querySelector("#selfRouteCard");
  const form = document.querySelector("#selfRouteForm");
  const choice = document.querySelector("#selfRouteChoice");
  const submit = document.querySelector("#selfRouteSubmit");
  const message2 = document.querySelector("#selfRouteMessage");
  let saving = false, activeRead = null;
  let optionsKey = "", lastState = "";
  async function refreshSelfRoute2() {
    if (!enabled()) {
      activeRead?.abort();
      activeRead = null;
      card.hidden = true;
      choice.disabled = submit.disabled = true;
      choice.replaceChildren();
      message2.textContent = "";
      optionsKey = lastState = "";
      return;
    }
    if (card.hidden && knownSlave()) {
      card.hidden = false;
      choice.disabled = submit.disabled = true;
      message2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0627\u062A\u0635\u0627\u0644\u2026";
    }
    if (activeRead || saving) return;
    const read = new AbortController();
    activeRead = read;
    const deadline = setTimeout(() => read.abort(), 5e3);
    try {
      const data = await api2(path, { signal: read.signal });
      if (activeRead !== read || !enabled() || saving) return;
      card.hidden = !(data.managed ?? (knownSlave() || data.available));
      if (card.hidden) return;
      const offer = data.available ? data.offer : null;
      const routes = offer ? [.../* @__PURE__ */ new Set([offer.current, ...offer.options])] : [];
      const nextKey = JSON.stringify([offer?.current, routes, offer?.options]);
      if (optionsKey !== nextKey) {
        choice.replaceChildren(...routes.map((value) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label(value) + (value === offer?.current ? " (\u0645\u0633\u06CC\u0631 \u0641\u0639\u0644\u06CC)" : "");
          option.disabled = !offer?.options.includes(value);
          return option;
        }));
        if (offer) choice.value = offer.current;
        optionsKey = nextKey;
      }
      choice.disabled = submit.disabled = !offer || Boolean(data.pending);
      const stateKey = JSON.stringify([Boolean(offer), data.pending?.id, data.result?.id]);
      if (stateKey !== lastState) {
        message2.textContent = data.pending ? "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0633\u062A \u0645\u0633\u06CC\u0631 \u062C\u062F\u06CC\u062F \u062A\u0648\u0633\u0637 \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC\u2026" : data.result?.message || (!offer ? "\u0647\u0646\u0648\u0632 \u06AF\u0632\u06CC\u0646\u0647\u200C\u0647\u0627\u06CC \u0645\u0633\u06CC\u0631 \u0627\u0632 \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F\u0647\u200C\u0627\u0646\u062F." : "");
        lastState = stateKey;
      }
    } catch {
      if (activeRead !== read || !enabled() || saving || card.hidden && !knownSlave()) return;
      choice.disabled = submit.disabled = true;
      card.hidden = false;
      lastState = "";
      message2.textContent = "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u0627\u0631\u062A\u0628\u0627\u0637 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F\u061B \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0631\u0633\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.";
    } finally {
      clearTimeout(deadline);
      if (activeRead === read) activeRead = null;
    }
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!enabled() || saving || submit.disabled || !choice.value) return;
    saving = true;
    choice.disabled = submit.disabled = true;
    try {
      const result = await api2(path, { method: "POST", body: JSON.stringify({ route: choice.value }) });
      lastState = "";
      message2.textContent = result.pending ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062B\u0628\u062A \u0634\u062F\u061B \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u0645\u0633\u06CC\u0631 \u0631\u0627 \u062A\u0633\u062A \u0645\u06CC\u200C\u06A9\u0646\u062F." : "\u0648\u0636\u0639\u06CC\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u0627\u0645\u0634\u062E\u0635 \u0627\u0633\u062A.";
    } catch (error) {
      message2.textContent = error instanceof Error ? error.message : "\u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
    } finally {
      saving = false;
      void refreshSelfRoute2();
    }
  });
  return { refreshSelfRoute: refreshSelfRoute2 };
}

// web/src/panel/navigation.ts
var labels = {
  overview: "\u0646\u0645\u0627\u06CC \u06A9\u0644\u06CC",
  traffic: "\u0645\u0635\u0631\u0641 \u062A\u0631\u0627\u0641\u06CC\u06A9",
  tunnels: "\u062A\u0648\u0646\u0644\u200C\u0647\u0627",
  forwards: "\u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F",
  "proxy-lines": "\u062E\u0637\u0648\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC",
  mesh: "\u0646\u0642\u0634\u0647 Mesh",
  servers: "\u0633\u0631\u0648\u0631\u0647\u0627",
  accounts: "\u0645\u062F\u06CC\u0631\u0627\u0646 \u0633\u0631\u0648\u06CC\u0633",
  "service-users": "\u06A9\u0627\u0631\u0628\u0631\u0627\u0646",
  "service-billing": "\u062A\u0645\u062F\u06CC\u062F\u0647\u0627 \u0648 \u0631\u0633\u06CC\u062F\u0647\u0627",
  assistant: "\u062F\u0633\u062A\u06CC\u0627\u0631 \u0622\u0648\u0627\u0645\u0634",
  settings: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A",
  security: "\u0627\u0645\u0646\u06CC\u062A \u062D\u0633\u0627\u0628"
};
var subtitles = {
  overview: "\u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u06AF\u0631\u0647\u200C\u0647\u0627\u06CC \u0634\u0628\u06A9\u0647",
  traffic: "\u0645\u0635\u0631\u0641 \u062A\u062C\u0645\u0639\u06CC \u0633\u0631\u0648\u0631\u0647\u0627\u060C \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 Port Forward\u0647\u0627",
  tunnels: "\u0645\u062F\u06CC\u0631\u06CC\u062A\u060C \u0633\u0644\u0627\u0645\u062A \u0648 \u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627",
  mesh: "\u0646\u0645\u0627\u06CC\u0634 \u06AF\u0631\u0627\u0641\u06CC\u06A9\u06CC \u06AF\u0631\u0647\u200C\u0647\u0627 \u0648 \u067E\u06CC\u0648\u0646\u062F\u0647\u0627\u06CC \u0634\u0628\u06A9\u0647",
  servers: "\u062B\u0628\u062A\u060C \u0627\u062A\u0635\u0627\u0644 \u0648 \u0646\u0635\u0628 \u067E\u0646\u0644 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631\u0647\u0627",
  accounts: "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062F\u0633\u062A\u0631\u0633\u06CC \u067E\u0646\u0644 \u0648 \u0645\u0634\u0627\u0647\u062F\u0647\u0654 \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F",
  "service-users": "\u0645\u0634\u0627\u0647\u062F\u0647\u0654 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0633\u0631\u0648\u06CC\u0633 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F",
  "service-billing": "\u0628\u0631\u0631\u0633\u06CC \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627 \u0648 \u0631\u0633\u06CC\u062F\u0647\u0627\u06CC \u0645\u0634\u062A\u0631\u06CC\u0627\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645",
  forwards: "\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0648 \u062A\u0648\u0632\u06CC\u0639 TCP \u0631\u0648\u06CC \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u062A\u0648\u0646\u0644\u06CC",
  "proxy-lines": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062E\u0637\u0648\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC \u0622\u0646\u200C\u0647\u0627",
  assistant: "\u06AF\u0641\u062A\u06AF\u0648 \u0648 \u0628\u0631\u0631\u0633\u06CC \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC",
  settings: "\u062F\u0627\u0645\u0646\u0647\u060C \u06AF\u0648\u0627\u0647\u06CC TLS\u060C \u0631\u0628\u0627\u062A\u060C \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0648 \u0627\u0645\u0646\u06CC\u062A \u062D\u0633\u0627\u0628"
};
function createPageNavigator(state2, actions) {
  return (requestedName) => {
    const meshApply = document.querySelector("#meshRoutedApply");
    if (meshApply) meshApply.hidden = state2.role !== "admin";
    let name = requestedName;
    if (name === "security") name = "settings";
    if (!labels[name]) name = "overview";
    if (["mfa_setup", "mfa_verify"].includes(state2.role) && name !== "settings") name = "settings";
    const adminOnly = ["accounts", "service-users", "service-billing", "assistant"];
    if (adminOnly.includes(name) && state2.role !== "admin") name = "overview";
    state2.page = name;
    document.querySelectorAll("[data-page]").forEach((button5) => {
      button5.hidden = ["mfa_setup", "mfa_verify"].includes(state2.role) && button5.dataset.page !== "settings" || adminOnly.includes(button5.dataset.page ?? "") && state2.role !== "admin";
      button5.classList.toggle("active", button5.dataset.page === name);
      if (button5.dataset.page === name) button5.setAttribute("aria-current", "page");
      else button5.removeAttribute("aria-current");
    });
    document.querySelectorAll("[data-page-view]").forEach((view) => {
      view.hidden = view.dataset.pageView !== name;
    });
    const pageTitle = document.querySelector("#pageTitle");
    if (pageTitle) pageTitle.textContent = name === "settings" ? "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A" : labels[name];
    const subtitle = document.querySelector("#subtitle");
    if (subtitle) subtitle.textContent = subtitles[name];
    location.hash = name;
    actions.onPageChange?.();
    if (name === "overview") actions.renderOverviewGlobe();
    if (name !== "settings") return;
    actions.loadMfaSecurity();
    const isAdmin = state2.role === "admin";
    const isMfaSetup = state2.role === "mfa_setup";
    document.querySelectorAll(".settings-admin-only").forEach((item) => {
      item.hidden = !isAdmin;
    });
    const panelTlsCard = document.querySelector("#panelTlsCard");
    if (panelTlsCard) panelTlsCard.hidden = !(isAdmin || isMfaSetup);
    const avaServiceCard = document.querySelector("#avaServiceCard");
    if (avaServiceCard && !isAdmin) avaServiceCard.hidden = true;
    const avaMmdProvider = document.querySelector("#avaMmdProvider");
    if (avaMmdProvider && !isAdmin) avaMmdProvider.hidden = true;
    if (isAdmin) {
      actions.loadAvaService();
      actions.loadPanelTls();
      actions.loadTelegramSettings();
      actions.loadGithubUpdate();
      actions.loadGithubSettings();
    } else if (isMfaSetup) {
      actions.loadPanelTls();
    }
  };
}

// web/src/panel/auth.ts
function setHidden(selector, hidden) {
  const element17 = document.querySelector(selector);
  if (element17) element17.hidden = hidden;
}
function messageFrom(error) {
  return error instanceof Error ? error.message : String(error);
}
function createAuthentication({
  state: state2,
  api: api2,
  page: page2,
  loadMfaSecurity: loadMfaSecurity2,
  refreshAll: refreshAll2,
  loadGithubSidebar: loadGithubSidebar2,
  checkPanelGithubUpdate: checkPanelGithubUpdate2,
  renderGithubUpdate: renderGithubUpdate2,
  panelVersion: panelVersion2,
  onSigned,
  onLogout
}) {
  function showLogin2() {
    onLogout?.();
    setHidden("#app", true);
    setHidden("#loginView", false);
    state2.mfaChallenge = null;
    setHidden("#loginCredentials", false);
    setHidden("#loginMfaField", true);
    const code = document.querySelector("#loginMfaCode");
    if (code) code.required = false;
    const submit = document.querySelector("#loginSubmit");
    if (submit) submit.textContent = "\u0648\u0631\u0648\u062F \u0627\u0645\u0646";
  }
  function signed2() {
    setHidden("#loginView", true);
    setHidden("#app", false);
    onSigned?.();
  }
  async function finishAuthentication2(data) {
    state2.username = data.username || state2.username;
    state2.role = data.role;
    if (["mfa_setup", "mfa_verify"].includes(state2.role)) {
      signed2();
      page2("security");
      await loadMfaSecurity2();
      return;
    }
    try {
      await window.avatunTheme?.load?.();
    } catch (error) {
      console.warn("theme load failed", error);
    }
    signed2();
    const hash2 = location.hash.slice(1);
    page2(labels[hash2] ? hash2 : "overview");
    await refreshAll2();
    void loadGithubSidebar2();
    if (state2.role === "admin") {
      void checkPanelGithubUpdate2().catch((error) => renderGithubUpdate2({
        state: "error",
        current_version: panelVersion2(),
        update_available: false,
        error: messageFrom(error)
      }));
    }
  }
  const loginForm = document.querySelector("#loginForm");
  loginForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorOutput = document.querySelector("#loginError");
    if (errorOutput) errorOutput.textContent = "";
    const form = new FormData(loginForm);
    const code = document.querySelector("#loginMfaCode");
    try {
      if (state2.mfaChallenge) {
        const data2 = await api2("/api/v1/auth/mfa/verify", {
          method: "POST",
          body: JSON.stringify({ challenge: state2.mfaChallenge, code: code?.value })
        });
        state2.mfaChallenge = null;
        await finishAuthentication2(data2);
        return;
      }
      const data = await api2("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: form.get("username"), password: form.get("password") })
      });
      if (data.mfa_required) {
        state2.mfaChallenge = data.challenge;
        setHidden("#loginCredentials", true);
        setHidden("#loginMfaField", false);
        if (code) {
          code.required = true;
          code.focus();
        }
        const submit = document.querySelector("#loginSubmit");
        if (submit) submit.textContent = "\u062A\u0623\u06CC\u06CC\u062F \u06A9\u062F";
        return;
      }
      await finishAuthentication2(data);
    } catch (error) {
      if (errorOutput) errorOutput.textContent = messageFrom(error);
      if (state2.mfaChallenge && code) {
        code.value = "";
        code.focus();
      }
    }
  });
  document.querySelector("#logout")?.addEventListener("click", async () => {
    try {
      await api2("/api/v1/auth/logout", { method: "POST", body: "{}" });
    } catch {
    }
    showLogin2();
  });
  return { showLogin: showLogin2, signed: signed2, finishAuthentication: finishAuthentication2 };
}

// web/src/panel/ava-manager-users.ts
var path2 = "/api/v1/ava-service/manager";
var fmt = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });
var toman2 = (n) => fmt.format(n) + " \u062A\u0648\u0645\u0627\u0646";
var states = { active: "\u0641\u0639\u0627\u0644", disabled: "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644", limited: "\u062D\u062C\u0645 \u062A\u0645\u0627\u0645 \u0634\u062F\u0647", expired: "\u0645\u0646\u0642\u0636\u06CC", on_hold: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631" };
var el = (id) => document.getElementById(id);
var post = (api2, obj) => api2(path2, { method: "POST", body: JSON.stringify(obj) });
var errorText = (e) => e instanceof Error ? e.message : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.";
function info(user) {
  const exp = user.expires_at ? new Date(user.expires_at) : null;
  const volume = user.limit_bytes === 0 ? "\u0646\u0627\u0645\u062D\u062F\u0648\u062F" : user.limit_bytes === null || user.used_bytes === null ? "\u0646\u0627\u0645\u0634\u062E\u0635" : fmt.format(Math.max(user.limit_bytes - user.used_bytes, 0) / 1073741824) + " \u06AF\u06CC\u06AF";
  const date = exp && !Number.isNaN(+exp) ? exp.toLocaleDateString("fa-IR") : "\u0628\u062F\u0648\u0646 \u0627\u0646\u0642\u0636\u0627";
  return (states[user.status] || "\u0646\u0627\u0645\u0634\u062E\u0635") + " \xB7 \u062D\u062C\u0645 \u0628\u0627\u0642\u06CC\u200C\u0645\u0627\u0646\u062F\u0647: " + volume + " \xB7 \u0627\u0646\u0642\u0636\u0627: " + date;
}
function createManagerUsers(api2, canView, onWalletChange) {
  const rows = el("avaManagerUsers"), message2 = el("avaManagerUserStatus");
  const prev = el("avaManagerUsersPrev"), next = el("avaManagerUsersNext");
  const dialog = el("avaUserAdjustment"), form = el("avaUserAdjustmentForm");
  const submit = el("avaUserAdjustmentSubmit"), closeButton = el("avaUserAdjustmentClose");
  const note = el("avaUserAdjustmentNotice");
  const direction = form.elements.namedItem("direction");
  const gb = form.elements.namedItem("gb"), days = form.elements.namedItem("days");
  let offset = 0, after = null, trail = [];
  let generation = 0, busy = false, user = null, nonce = null, external = false;
  async function load(target = offset, history = trail) {
    if (!canView()) return;
    const token = ++generation;
    prev.disabled = next.disabled = true;
    message2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646\u2026";
    try {
      const data = await api2(path2 + "/users?offset=" + target);
      if (token !== generation || !canView()) return;
      offset = target;
      after = data.next_offset;
      trail = history;
      external = data.mode === "external";
      el("avaRepUsersHelp").textContent = external ? "\u0641\u0642\u0637 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0641\u0632\u0627\u06CC\u0634 \u062B\u0628\u062A \u0645\u06CC\u200C\u0634\u0648\u062F. \u062A\u063A\u06CC\u06CC\u0631 \u0628\u0639\u062F \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0627\u0639\u0645\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F." : "\u0627\u0641\u0632\u0627\u06CC\u0634 \u0627\u0632 \u06A9\u06CC\u0641 \u067E\u0648\u0644 \u06A9\u0633\u0631 \u0645\u06CC\u200C\u0634\u0648\u062F. \u06A9\u0627\u0647\u0634 \u0641\u0642\u0637 \u0627\u0632 \u062D\u062C\u0645 \u06CC\u0627 \u0632\u0645\u0627\u0646 \u0628\u0627\u0642\u06CC\u200C\u0645\u0627\u0646\u062F\u0647 \u062E\u0631\u06CC\u062F\u0647\u0627\u06CC \u0622\u0648\u0627\u0645\u0634 \u0627\u0633\u062A \u0648 \u0628\u0627 \u0647\u0645\u0627\u0646 \u0642\u06CC\u0645\u062A \u062E\u0631\u06CC\u062F \u0628\u0647 \u06A9\u06CC\u0641 \u067E\u0648\u0644 \u0628\u0631\u0645\u06CC\u200C\u06AF\u0631\u062F\u062F.";
      rows.replaceChildren();
      for (const u of data.items) {
        const row = document.createElement("div");
        row.className = "ava-sub-row ava-admin-wallet-row";
        const name = document.createElement("bdi");
        name.textContent = u.username;
        const desc = document.createElement("span");
        desc.className = "help";
        desc.textContent = info(u);
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ghost";
        b.textContent = external ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0641\u0632\u0627\u06CC\u0634" : "\u062A\u063A\u06CC\u06CC\u0631 \u062D\u062C\u0645 \u0648 \u0632\u0645\u0627\u0646";
        b.setAttribute("aria-label", b.textContent + " " + u.username);
        b.disabled = !["active", "expired", "limited"].includes(u.status);
        b.onclick = () => open(u);
        row.append(name, desc, b);
        rows.append(row);
      }
      message2.textContent = data.items.length ? fmt.format(target + 1) + " \u062A\u0627 " + fmt.format(target + data.items.length) + " \u0627\u0632 " + fmt.format(data.total) : "\u06A9\u0627\u0631\u0628\u0631\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647 \u0646\u06CC\u0633\u062A.";
      prev.hidden = !trail.length;
      next.hidden = after === null;
    } catch (e) {
      if (token === generation && canView()) {
        rows.replaceChildren();
        message2.textContent = errorText(e);
      }
    } finally {
      if (token === generation) {
        prev.disabled = next.disabled = false;
      }
    }
  }
  function open(item) {
    if (!canView() || busy) return;
    user = item;
    nonce = null;
    form.reset();
    direction.value = "add";
    direction.options[1].disabled = external || !item.can_reduce;
    el("avaUserAdjustmentDirection").hidden = external;
    submit.textContent = external ? "\u0627\u0631\u0633\u0627\u0644 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0647 \u0645\u062F\u06CC\u0631 \u06A9\u0644" : "\u0645\u062D\u0627\u0633\u0628\u0647\u0654 \u0645\u0628\u0644\u063A \u0648 \u062A\u0623\u06CC\u06CC\u062F \u062A\u063A\u06CC\u06CC\u0631";
    el("avaUserAdjustmentTitle").textContent = "\u062D\u062C\u0645 \u0648 \u0632\u0645\u0627\u0646 " + item.username;
    el("avaUserAdjustmentInfo").textContent = info(item) + (external ? " \xB7 \u067E\u0633 \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0627\u0639\u0645\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F." : item.can_reduce ? "" : " \xB7 \u06A9\u0627\u0647\u0634 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u06A9\u0627\u0631\u0628\u0631 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    note.textContent = "";
    dialog.showModal();
  }
  function close() {
    ++generation;
    user = null;
    nonce = null;
    form.reset();
    note.textContent = "";
    if (dialog.open) dialog.close();
  }
  closeButton.onclick = () => {
    if (!busy) {
      user = null;
      nonce = null;
      dialog.close();
    }
  };
  dialog.addEventListener("cancel", (e) => {
    if (busy) e.preventDefault();
    else {
      user = null;
      nonce = null;
    }
  });
  form.oninput = () => {
    if (!busy) nonce = null;
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const subject = user;
    if (!subject || !canView() || busy) return;
    const params = { id: subject.id, direction: direction.value, gb: gb.valueAsNumber, days: days.valueAsNumber };
    if (!params.gb && !params.days) {
      note.textContent = "\u0628\u0631\u0627\u06CC \u062D\u062C\u0645 \u06CC\u0627 \u0632\u0645\u0627\u0646\u060C \u0639\u062F\u062F\u06CC \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u0635\u0641\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646.";
      return;
    }
    if (params.direction === "remove" && !subject.can_reduce) return;
    busy = true;
    [direction, gb, days, submit, closeButton].forEach((e) => e.disabled = true);
    try {
      if (external) {
        nonce = nonce ?? crypto.randomUUID();
        note.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u2026";
        await post(api2, { action: "request_increase", id: params.id, gb: params.gb, days: params.days, nonce });
        if (!canView() || user !== subject) return;
        close();
        message2.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062B\u0628\u062A \u0634\u062F. \u062A\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.";
        return;
      }
      note.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0645\u062D\u0627\u0633\u0628\u0647\u2026";
      const q = await post(api2, { action: "quote_adjust", ...params });
      if (!canView() || user !== subject) return;
      if (q.amount > q.balance) {
        note.textContent = "\u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A. \u0647\u0632\u06CC\u0646\u0647: " + toman2(q.amount);
        return;
      }
      const action3 = params.direction === "add" ? "\u0627\u0641\u0632\u0627\u06CC\u0634" : "\u06A9\u0627\u0647\u0634";
      const price = q.amount > 0 ? "\u06A9\u0633\u0631 \u0627\u0632 \u06A9\u06CC\u0641 \u067E\u0648\u0644: " + toman2(q.amount) : q.amount < 0 ? "\u0628\u0631\u06AF\u0634\u062A \u0628\u0647 \u06A9\u06CC\u0641 \u067E\u0648\u0644: " + toman2(-q.amount) : "\u0628\u062F\u0648\u0646 \u0647\u0632\u06CC\u0646\u0647";
      if (!window.confirm(action3 + " \u0628\u0631\u0627\u06CC " + subject.username + "\n" + price + "\u061F")) {
        note.textContent = price;
        return;
      }
      nonce = nonce ?? crypto.randomUUID();
      const r = await post(api2, { action: "apply_adjust", ...params, nonce, anchor: q.anchor, check: q.check });
      if (!canView() || user !== subject) return;
      close();
      await load();
      if (canView()) message2.textContent = r.status === "applied" ? "\u062A\u063A\u06CC\u06CC\u0631 \u062B\u0628\u062A \u0634\u062F." : "\u0646\u062A\u06CC\u062C\u0647\u0654 \u0642\u0628\u0644\u06CC \u0628\u0631\u0631\u0633\u06CC \u0648 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646\u062F\u0647 \u0634\u062F.";
      onWalletChange();
    } catch (e) {
      if (user === subject && canView()) {
        note.textContent = errorText(e);
        onWalletChange();
      }
    } finally {
      busy = false;
      [direction, gb, days, submit, closeButton].forEach((e) => e.disabled = false);
    }
  };
  prev.onclick = () => {
    if (trail.length) void load(trail[trail.length - 1], trail.slice(0, -1));
  };
  next.onclick = () => {
    if (after !== null) void load(after, [...trail, offset]);
  };
  return { reload: () => void load(0, []), close() {
    close();
    rows.replaceChildren();
    message2.textContent = "";
    prev.hidden = next.hidden = true;
    offset = 0;
    trail = [];
    after = null;
  } };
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

// web/src/panel/ava-manager-appearance.ts
function createManagerAppearance(activate, dismiss) {
  const panel = document.querySelector("#avaManagerAppearance");
  const toggle = document.querySelector("#avaManagerThemeToggle");
  const layout = document.querySelector("#avaManagerLayout");
  const color = document.querySelector("#avaManagerPalette");
  const notice = document.querySelector("#avaManagerAppearanceStatus");
  const ids = new Set(palettes.map((p) => p.id));
  for (const palette of palettes) color.add(new Option(palette.name, palette.id));
  let key = null, restore;
  function apply() {
    restore?.();
    restore = window.avatunTheme?.preview?.(color.value, layout.value);
  }
  function change() {
    if (!key) return;
    apply();
    try {
      localStorage.setItem(key, JSON.stringify({ layout: layout.value, palette: color.value }));
      notice.textContent = "";
    } catch {
      notice.textContent = "\u062A\u0645 \u0627\u0639\u0645\u0627\u0644 \u0634\u062F\u060C \u0648\u0644\u06CC \u0627\u06CC\u0646 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0627\u062C\u0627\u0632\u0647\u0654 \u0630\u062E\u06CC\u0631\u0647 \u0646\u0645\u06CC\u200C\u062F\u0647\u062F.";
    }
  }
  layout.onchange = color.onchange = change;
  function show(expanded) {
    panel.hidden = !expanded;
    toggle.setAttribute("aria-expanded", String(expanded));
  }
  toggle.onclick = () => {
    if (key) activate();
  };
  function escape(e) {
    if (e.key === "Escape" && !panel.hidden) {
      e.preventDefault();
      dismiss();
      toggle.focus();
    }
  }
  panel.addEventListener("keydown", escape);
  toggle.addEventListener("keydown", escape);
  function close() {
    key = null;
    restore?.();
    restore = void 0;
    show(false);
    notice.textContent = "";
  }
  function open(username) {
    close();
    key = "avamesh.representative.appearance.v1:" + username;
    let pref;
    try {
      pref = JSON.parse(localStorage.getItem(key) ?? "null");
    } catch {
      pref = null;
    }
    const values = pref && typeof pref === "object" ? pref : {};
    layout.value = values.layout === "atlas" ? "atlas" : "classic";
    color.value = typeof values.palette === "string" && ids.has(values.palette) ? values.palette : "teal";
    apply();
  }
  return { open, close, show };
}

// web/src/panel/ava-topups.ts
var maxJpeg = 2 * 1024 * 1024;
var maxInput = 12 * 1024 * 1024;
var maxAmount = 1e12;
var fmt2 = new Intl.NumberFormat("fa-IR");
var amountText = (n) => fmt2.format(n) + " \u062A\u0648\u0645\u0627\u0646";
var labels2 = { pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC", approved: "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F", rejected: "\u0631\u062F \u0634\u062F" };
var element = (tag, text) => {
  const node2 = document.createElement(tag);
  if (text !== void 0) node2.textContent = text;
  return node2;
};
var button3 = (text, fn, style = "ghost") => {
  const node2 = element("button", text);
  node2.type = "button";
  node2.className = style;
  node2.onclick = fn;
  return node2;
};
var help = (text = "") => {
  const node2 = element("p", text);
  node2.className = "help";
  return node2;
};
var status = () => {
  const node2 = help();
  node2.setAttribute("role", "status");
  return node2;
};
var field2 = (name, input) => {
  const label3 = element("label");
  label3.className = "field";
  label3.append(element("span", name), input);
  return label3;
};
function parsedAmount(value) {
  const ascii = value.trim().replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[٬,]/g, ",");
  if (!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(ascii)) return 0;
  const n = Number(ascii.replace(/,/g, ""));
  return Number.isSafeInteger(n) && n >= 1 && n <= maxAmount ? n : 0;
}
var dateFmt = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" });
function dateText(value) {
  const normalized = value.includes("T") ? value : value.replace(" ", "T") + "Z";
  const d = new Date(normalized);
  return Number.isFinite(+d) ? dateFmt.format(d) : "";
}
async function encodeReceipt(file) {
  if (!file.size || file.size > maxInput) throw Error("\u062A\u0635\u0648\u06CC\u0631 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F1\u06F2 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A \u0628\u0627\u0634\u062F.");
  const b = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const jpeg = b[0] === 255 && b[1] === 216 && b[2] === 255;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v);
  if (!jpeg && !png) throw Error("\u0641\u0642\u0637 \u062A\u0635\u0648\u06CC\u0631 JPEG \u06CC\u0627 PNG \u067E\u0630\u06CC\u0631\u0641\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.");
  const src = URL.createObjectURL(new Blob([file], { type: jpeg ? "image/jpeg" : "image/png" }));
  try {
    const bitmap = element("img");
    bitmap.src = src;
    await bitmap.decode();
    const width = bitmap.naturalWidth, height = bitmap.naturalHeight;
    if (!width || !height || width * height > 36e6) throw Error("\u0627\u0628\u0639\u0627\u062F \u062A\u0635\u0648\u06CC\u0631 \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0628\u0632\u0631\u06AF \u0627\u0633\u062A.");
    const canvas = element("canvas"), scale = Math.min(1, 1600 / Math.max(width, height));
    canvas.width = Math.max(1, Math.floor(width * scale));
    canvas.height = Math.max(1, Math.floor(height * scale));
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw Error("\u0622\u0645\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u062A\u0635\u0648\u06CC\u0631 \u0645\u0645\u06A9\u0646 \u0646\u06CC\u0633\u062A.");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.91, 0.78, 0.62]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob?.type === "image/jpeg" && blob.size > 0 && blob.size <= maxJpeg) return blob;
    }
    throw Error("\u0627\u0646\u062F\u0627\u0632\u0647\u0654 \u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F2 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A \u0628\u0627\u0634\u062F.");
  } finally {
    URL.revokeObjectURL(src);
  }
}
function asBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error("\u062E\u0648\u0627\u0646\u062F\u0646 \u062A\u0635\u0648\u06CC\u0631 \u0645\u0645\u06A9\u0646 \u0646\u06CC\u0633\u062A."));
    reader.onload = () => {
      const value = reader.result;
      if (typeof value === "string" && value.startsWith("data:image/jpeg;base64,")) resolve(value.slice(23));
      else reject(Error("\u062E\u0648\u0627\u0646\u062F\u0646 \u062A\u0635\u0648\u06CC\u0631 \u0645\u0645\u06A9\u0646 \u0646\u06CC\u0633\u062A."));
    };
    reader.readAsDataURL(blob);
  });
}
function receiptBlob2(encoded) {
  if (typeof encoded !== "string" || encoded.length > 2796204 || !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(encoded))
    throw Error("\u0641\u0631\u0645\u062A \u0631\u0633\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const raw = atob(encoded);
  if (raw.length > maxJpeg) throw Error("\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0628\u0632\u0631\u06AF \u0627\u0633\u062A.");
  return new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: "image/jpeg" });
}
var errorText2 = (e) => e instanceof Error ? e.message : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.";
function createAvaTopups(host, api2, path4, canView, owner, onChanged) {
  const box = element("details");
  box.className = "card ava-renewals ava-topups";
  const heading = element("summary", owner ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0634\u0627\u0631\u0698 \u0646\u0645\u0627\u06CC\u0646\u062F\u06AF\u0627\u0646" : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0634\u0627\u0631\u0698 \u06A9\u06CC\u0641 \u067E\u0648\u0644");
  const note = help(owner ? "\u0631\u0633\u06CC\u062F \u0631\u0627 \u0628\u0627 \u0648\u0627\u0631\u06CC\u0632 \u0628\u0627\u0646\u06A9\u06CC \u062A\u0637\u0628\u06CC\u0642 \u0628\u062F\u0647. \u062A\u0623\u06CC\u06CC\u062F\u060C \u0645\u0628\u0644\u063A \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0631\u0627 \u0628\u0647 \u06A9\u06CC\u0641 \u067E\u0648\u0644 \u0647\u0645\u0627\u0646 \u0646\u0645\u0627\u06CC\u0646\u062F\u0647 \u0627\u0636\u0627\u0641\u0647 \u0645\u06CC\u200C\u06A9\u0646\u062F." : "\u0645\u0628\u0644\u063A \u0648\u0627\u0631\u06CC\u0632 \u062F\u0633\u062A\u06CC \u0631\u0627 \u0628\u0647 \u062A\u0648\u0645\u0627\u0646 \u0648\u0627\u0631\u062F \u06A9\u0646 \u0648 \u0639\u06A9\u0633 \u0631\u0633\u06CC\u062F \u0631\u0627 \u0628\u0641\u0631\u0633\u062A. \u06A9\u06CC\u0641 \u067E\u0648\u0644 \u0641\u0642\u0637 \u0628\u0639\u062F \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0634\u0627\u0631\u0698 \u0645\u06CC\u200C\u0634\u0648\u062F.");
  const notice = status(), cardInfo = help(), list = element("div");
  const refresh = button3("\u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627", () => void load());
  const amount2 = element("input");
  amount2.type = "text";
  amount2.inputMode = "numeric";
  amount2.dir = "ltr";
  amount2.required = true;
  amount2.maxLength = 21;
  amount2.autocomplete = "off";
  const picker = element("input");
  picker.type = "file";
  picker.accept = "image/jpeg,image/png";
  picker.required = true;
  const form = element("form");
  form.className = "form";
  const submit = element("button", "\u0627\u0631\u0633\u0627\u0644 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0634\u0627\u0631\u0698");
  submit.type = "submit";
  submit.disabled = true;
  const preview = element("img");
  preview.alt = "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0631\u0633\u06CC\u062F \u0634\u0627\u0631\u0698";
  preview.hidden = true;
  const formActions = element("div");
  formActions.className = "wide actions";
  formActions.append(submit);
  preview.className = "wide ava-topup-preview";
  form.append(field2("\u0645\u0628\u0644\u063A \u0648\u0627\u0631\u06CC\u0632\u06CC (\u062A\u0648\u0645\u0627\u0646)", amount2), field2("\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F (JPEG \u06CC\u0627 PNG)", picker), preview, formActions);
  box.append(heading, note, notice);
  if (!owner) box.append(cardInfo, form);
  box.append(refresh, list);
  host.append(box);
  const dialog = element("dialog");
  dialog.className = "card ava-billing-dialog";
  const title = element("h2", "\u0631\u0633\u06CC\u062F \u0634\u0627\u0631\u0698 \u0646\u0645\u0627\u06CC\u0646\u062F\u0647");
  const header = element("div");
  header.className = "row";
  const dismiss = button3("\u0628\u0633\u062A\u0646", () => clearReview(true));
  header.append(title, dismiss);
  const detail = help(), reviewNotice = status(), proof = element("img");
  proof.alt = "\u0631\u0633\u06CC\u062F \u0648\u0627\u0631\u06CC\u0632 \u0646\u0645\u0627\u06CC\u0646\u062F\u0647";
  proof.hidden = true;
  const reviewActions = element("div");
  reviewActions.className = "actions";
  const accept = button3("\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0634\u0627\u0631\u0698 \u06A9\u06CC\u0641 \u067E\u0648\u0644", () => void decide(true), "");
  accept.disabled = true;
  const reason = element("textarea");
  reason.rows = 3;
  reason.maxLength = 500;
  reason.required = true;
  const rejectForm = element("form");
  rejectForm.hidden = true;
  const reject = button3("\u0631\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A", () => {
    rejectForm.hidden = false;
    reason.focus();
  });
  const rejectSubmit = element("button", "\u062B\u0628\u062A \u062F\u0644\u06CC\u0644 \u0631\u062F");
  rejectSubmit.type = "submit";
  rejectSubmit.className = "danger";
  reviewActions.append(accept, reject);
  rejectForm.append(field2("\u062F\u0644\u06CC\u0644 \u0631\u062F\u060C \u0642\u0627\u0628\u0644 \u0645\u0634\u0627\u0647\u062F\u0647 \u0628\u0631\u0627\u06CC \u0646\u0645\u0627\u06CC\u0646\u062F\u0647", reason), rejectSubmit);
  dialog.append(header, detail, reviewNotice, proof, reviewActions, rejectForm);
  if (owner) host.append(dialog);
  let epoch = 0, selection = 0, busy = false, preparing = false, ready = false, reviewReady = false;
  let draft = null, previewUrl = "", reviewUrl = "", selected = null;
  let query = null, reviewRequest = null;
  const live = (turn) => canView() && box.open && turn === epoch;
  const post3 = (data, signal) => api2(path4, { method: "POST", body: JSON.stringify(data), signal });
  function setButtons() {
    submit.disabled = !ready || !draft || busy || preparing;
    amount2.disabled = busy;
    picker.disabled = busy;
    accept.disabled = busy || !reviewReady;
    reject.disabled = busy;
    rejectSubmit.disabled = busy;
    dismiss.disabled = busy;
  }
  function clearPreview() {
    ++selection;
    draft = null;
    preview.hidden = true;
    preview.removeAttribute("src");
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = "";
    preparing = false;
    setButtons();
  }
  function clearReview(close2) {
    reviewRequest?.abort();
    reviewRequest = null;
    selected = null;
    detail.textContent = "";
    reviewNotice.textContent = "";
    reason.value = "";
    rejectForm.hidden = true;
    reviewReady = false;
    proof.hidden = true;
    proof.removeAttribute("src");
    if (reviewUrl) URL.revokeObjectURL(reviewUrl);
    reviewUrl = "";
    if (close2 && dialog.open) dialog.close();
    setButtons();
  }
  dialog.onclose = () => {
    if (!dialog.open) clearReview(false);
  };
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  function reset() {
    ++epoch;
    query?.abort();
    query = null;
    busy = false;
    ready = false;
    clearPreview();
    clearReview(true);
    form.reset();
    list.replaceChildren();
    cardInfo.replaceChildren();
    notice.textContent = "";
  }
  function close() {
    box.open = false;
    reset();
  }
  box.ontoggle = () => {
    if (box.open && canView()) void load();
    else reset();
  };
  async function load(keepMessage = false) {
    if (!canView() || !box.open) return;
    const turn = epoch;
    query?.abort();
    const req = new AbortController();
    query = req;
    refresh.disabled = true;
    if (!keepMessage) notice.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u2026";
    try {
      const { topups } = await api2(path4 + "?topups=1", { signal: req.signal });
      if (!live(turn) || req.signal.aborted) return;
      if (!topups || !Array.isArray(topups.requests)) throw Error("\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A\u0646\u062F.");
      ready = true;
      setButtons();
      if (!owner) {
        const digits2 = topups.card;
        if (digits2 && /^[0-9]{16}$/.test(digits2)) {
          const number2 = element("bdi", digits2.replace(/(.{4})(?!$)/g, "$1 "));
          number2.dir = "ltr";
          cardInfo.replaceChildren("\u06A9\u0627\u0631\u062A \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u062C\u0647 \u0645\u062F\u06CC\u0631 \u06A9\u0644: ", number2, topups.holder ? " \xB7 " + topups.holder : "");
        } else cardInfo.textContent = "\u06A9\u0627\u0631\u062A \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u067E\u06CC\u0634 \u0627\u0632 \u0648\u0627\u0631\u06CC\u0632 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u067E\u0631\u062F\u0627\u062E\u062A \u0631\u0627 \u0627\u0632 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0628\u06AF\u06CC\u0631.";
      }
      render2(topups.requests);
      if (!keepMessage) notice.textContent = "";
    } catch (e) {
      if (live(turn) && !req.signal.aborted) notice.textContent = errorText2(e);
    } finally {
      if (query === req) {
        query = null;
        refresh.disabled = false;
      }
    }
  }
  function render2(rows) {
    list.replaceChildren();
    if (!rows.length) list.append(help("\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0634\u0627\u0631\u0698\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647."));
    for (const row of rows) {
      const item = element("div");
      item.className = "ava-billing-row";
      const copy = element("div");
      copy.className = "ava-billing-copy";
      const badge = element("span", labels2[row.status] || "\u0648\u0636\u0639\u06CC\u062A \u0646\u0627\u0645\u0634\u062E\u0635");
      badge.className = "ava-billing-badge";
      badge.dataset.state = row.status;
      const details = [owner ? row.username : null, amountText(row.amount), dateText(row.created_at)].filter(Boolean);
      copy.append(element("p", details.join(" \xB7 ")), badge);
      if (row.reason) copy.append(help(row.reason));
      item.append(copy);
      if (owner && row.has_receipt) item.append(button3(row.status === "pending" ? "\u0628\u0631\u0631\u0633\u06CC \u0631\u0633\u06CC\u062F" : "\u0645\u0634\u0627\u0647\u062F\u0647\u0654 \u0631\u0633\u06CC\u062F", () => void inspect(row)));
      list.append(item);
    }
  }
  picker.onchange = async () => {
    clearPreview();
    const file = picker.files?.[0];
    if (!file) return;
    const turn = epoch, choice = selection;
    preparing = true;
    setButtons();
    notice.textContent = "\u0622\u0645\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u062A\u0635\u0648\u06CC\u0631\u2026";
    try {
      const jpeg = await encodeReceipt(file);
      if (!live(turn) || selection !== choice) return;
      draft = jpeg;
      previewUrl = URL.createObjectURL(draft);
      preview.src = previewUrl;
      preview.hidden = false;
      notice.textContent = "";
    } catch (e) {
      if (live(turn) && selection === choice) {
        picker.value = "";
        notice.textContent = errorText2(e);
      }
    } finally {
      if (live(turn) && selection === choice) {
        preparing = false;
        setButtons();
      }
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (owner || !canView() || !box.open || !ready || !draft || busy || preparing) return;
    const value = parsedAmount(amount2.value);
    if (!value) {
      notice.textContent = "\u0645\u0628\u0644\u063A \u0631\u0627 \u0628\u0647 \u062A\u0648\u0645\u0627\u0646 \u0648 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u0639\u062F\u062F \u0635\u062D\u06CC\u062D \u0645\u062B\u0628\u062A \u0648\u0627\u0631\u062F \u06A9\u0646.";
      amount2.focus();
      return;
    }
    if (!window.confirm("\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0634\u0627\u0631\u0698 " + amountText(value) + " \u0628\u0627 \u0627\u06CC\u0646 \u0631\u0633\u06CC\u062F \u0628\u0647 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0627\u0631\u0633\u0627\u0644 \u0634\u0648\u062F\u061F")) return;
    const turn = epoch, receipt = draft;
    busy = true;
    setButtons();
    notice.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0631\u0633\u0627\u0644 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u2026";
    try {
      const image = await asBase64(receipt);
      if (!live(turn)) return;
      await post3({ action: "topup_submit", amount: value, image });
      if (live(turn)) {
        form.reset();
        clearPreview();
        notice.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0647 \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u0627\u0631\u0633\u0627\u0644 \u0634\u062F.";
        void load(true);
        onChanged();
      }
    } catch (e2) {
      if (live(turn)) notice.textContent = errorText2(e2);
    } finally {
      if (live(turn)) {
        busy = false;
        setButtons();
      }
    }
  };
  async function inspect(row) {
    if (!owner || !canView() || !box.open || busy || !row.has_receipt) return;
    clearReview(false);
    selected = row;
    const turn = epoch, req = new AbortController();
    reviewRequest = req;
    detail.textContent = [row.username, amountText(row.amount), dateText(row.created_at)].filter(Boolean).join(" \xB7 ");
    reviewActions.hidden = row.status !== "pending";
    dialog.showModal();
    reviewNotice.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u062A\u0635\u0648\u06CC\u0631\u2026";
    try {
      const { image } = await post3({ action: "topup_receipt", id: row.id }, req.signal);
      if (!live(turn) || req.signal.aborted || selected !== row) return;
      reviewUrl = URL.createObjectURL(receiptBlob2(image));
      proof.src = reviewUrl;
      await proof.decode();
      if (!live(turn) || req.signal.aborted || selected !== row) return;
      proof.hidden = false;
      reviewReady = true;
      setButtons();
      reviewNotice.textContent = "";
    } catch (e) {
      if (live(turn) && !req.signal.aborted) reviewNotice.textContent = errorText2(e);
    }
  }
  async function decide(approve) {
    if (!owner || !canView() || !box.open || busy || !selected || selected.status !== "pending" || approve && !reviewReady) return;
    const why = reason.value.trim();
    if (!approve && !why) {
      reason.focus();
      return;
    }
    if (approve && !window.confirm("\u0648\u0627\u0631\u06CC\u0632 " + amountText(selected.amount) + " \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0631\u062F\u06CC\u061F \u0628\u0627 \u062A\u0623\u06CC\u06CC\u062F\u060C \u06A9\u06CC\u0641 \u067E\u0648\u0644 \u0627\u06CC\u0646 \u0646\u0645\u0627\u06CC\u0646\u062F\u0647 \u0634\u0627\u0631\u0698 \u0645\u06CC\u200C\u0634\u0648\u062F.")) return;
    const turn = epoch, id = selected.id;
    busy = true;
    setButtons();
    try {
      await post3(approve ? { action: "topup_approve", id } : { action: "topup_reject", id, reason: why });
      if (live(turn)) {
        clearReview(true);
        notice.textContent = approve ? "\u06A9\u06CC\u0641 \u067E\u0648\u0644 \u0646\u0645\u0627\u06CC\u0646\u062F\u0647 \u0634\u0627\u0631\u0698 \u0634\u062F." : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062F \u0634\u062F.";
        void load(true);
        onChanged();
      }
    } catch (e) {
      if (live(turn)) reviewNotice.textContent = errorText2(e);
    } finally {
      if (live(turn)) {
        busy = false;
        setButtons();
      }
    }
  }
  rejectForm.onsubmit = (e) => {
    e.preventDefault();
    void decide(false);
  };
  return { close, load };
}

// web/src/panel/ava-external.ts
var states2 = { pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631", applying: "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u0645\u0627\u0644", review: "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u062A\u0637\u0628\u06CC\u0642 \u0628\u0627 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F", approved: "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F", rejected: "\u0631\u062F \u0634\u062F" };
var fmt3 = new Intl.NumberFormat("fa-IR");
function createExternalQueue(root, api2, path4, canView, admin = false) {
  let generation = 0, busy = false;
  const out = document.createElement("p");
  out.className = "help";
  out.setAttribute("role", "status");
  const rows = document.createElement("div");
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.className = "ghost";
  refresh.textContent = "\u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627";
  const close = () => {
    ++generation;
    rows.replaceChildren();
    out.textContent = "";
  };
  async function load() {
    if (!canView()) return;
    const token = ++generation;
    out.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646\u2026";
    try {
      const data = await api2(path4 + "?external=1");
      if (token !== generation || !canView()) return;
      rows.replaceChildren();
      for (const item of data.requests) {
        const row = document.createElement("div");
        row.className = "ava-sub-row";
        const name = document.createElement("bdi");
        name.textContent = item.username;
        const desc = document.createElement("span");
        desc.className = "help";
        const units = [item.gb ? fmt3.format(item.gb) + " \u06AF\u06CC\u06AF" : "", item.days ? fmt3.format(item.days) + " \u0631\u0648\u0632" : ""].filter(Boolean).join(" + ");
        desc.textContent = [item.representative ? "\u0646\u0645\u0627\u06CC\u0646\u062F\u0647: " + item.representative : "", units, new Date(item.created * 1e3).toLocaleString("fa-IR")].filter(Boolean).join(" \xB7 ");
        const badge = document.createElement("span");
        badge.className = "pill" + (item.state === "approved" ? " up" : item.state === "rejected" ? " down" : "");
        badge.textContent = states2[item.state] || "\u0646\u0627\u0645\u0634\u062E\u0635";
        row.append(name, desc, badge);
        if (admin) {
          const choices = item.state === "pending" ? [["external_approve", "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0639\u0645\u0627\u0644"], ["external_reject", "\u0631\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A"]] : ["review", "applying"].includes(item.state) ? [["external_verify", "\u062B\u0628\u062A \u062A\u063A\u06CC\u06CC\u0631 \u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647"], ["external_not_applied", "\u062A\u0623\u06CC\u06CC\u062F \u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0646"]] : [];
          for (const [action3, label3] of choices) {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = label3;
            b.onclick = async () => {
              if (!canView() || busy || !window.confirm(label3 + " \u0628\u0631\u0627\u06CC " + item.username + " (" + units + ")\u061F")) return;
              busy = true;
              b.disabled = true;
              try {
                await api2(path4, { method: "POST", body: JSON.stringify({ action: action3, id: item.id }) });
                if (canView()) await load();
              } catch (e) {
                if (canView()) {
                  await load();
                  if (canView()) out.textContent = e instanceof Error ? e.message : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.";
                }
              } finally {
                busy = false;
                b.disabled = false;
              }
            };
            row.append(b);
          }
        }
        rows.append(row);
      }
      out.textContent = data.requests.length ? "" : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
    } catch (e) {
      if (token === generation && canView()) {
        rows.replaceChildren();
        out.textContent = e instanceof Error ? e.message : "\u062E\u0648\u0627\u0646\u062F\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F.";
      }
    }
  }
  refresh.onclick = () => void load();
  (root.querySelector("[data-external-body]") || root).append(refresh, out, rows);
  return { load, close };
}

// web/src/panel/ava-manager.ts
var managerPath = "/api/v1/ava-service/manager";
var rootPath = "/api/v1/settings/ava-service/wallets";
var fmt4 = new Intl.NumberFormat("fa-IR");
var toman3 = (n) => fmt4.format(n) + " \u062A\u0648\u0645\u0627\u0646";
var el2 = (id) => document.getElementById(id);
var post2 = (api2, path4, data) => api2(path4, { method: "POST", body: JSON.stringify(data) });
var msg2 = (e) => e instanceof Error ? e.message : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.";
var ts = (iso) => {
  const d = /* @__PURE__ */ new Date(iso.replace(" ", "T") + (iso.includes("T") ? "" : "Z"));
  return Number.isNaN(+d) ? "" : d.toLocaleString("fa-IR");
};
var states3 = { pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631", applying: "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u0645\u0627\u0644", review: "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631 \u06A9\u0644", approved: "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F", rejected: "\u0631\u062F \u0634\u062F" };
var saleKeys = ["retail_gb", "retail_day"];
function button4(label3, fn) {
  const e = document.createElement("button");
  e.type = "button";
  e.textContent = label3;
  e.onclick = fn;
  return e;
}
function label2(text) {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}
function formNumber(f, k) {
  return f.elements.namedItem(k).valueAsNumber;
}
function createAvaManager(api2, logout, reloadOnLogin) {
  const login = el2("loginForm"), keyForm = el2("avaManagerLoginForm");
  const view = el2("avaManagerView"), key = el2("avaManagerKey");
  const sale = el2("avaManagerSale"), rows = el2("avaManagerRenewals"), notice = el2("avaManagerNotice");
  const prev = el2("avaManagerPrev"), next = el2("avaManagerNext");
  let back = [], cursor = null, following = null;
  let busy = false, version = 0, epoch = 0, active = false;
  const pages = ["overview", "users", "renewals", "wallet", "pricing", "settings"];
  let page2 = "overview", mode = null;
  const tabs = Array.from(view.querySelectorAll("[data-rep-nav]"));
  const content = Array.from(view.querySelectorAll("[data-rep-view]"));
  const title = el2("avaRepTitle");
  const appearance = createManagerAppearance(() => go("settings", true), () => go("overview"));
  const billing = createAvaBilling(el2("avaManagerBilling"), api2, managerPath, () => active && page2 === "renewals", () => void load(), true);
  const topups = createAvaTopups(el2("avaManagerTopups"), api2, managerPath, () => active, false, () => void load());
  const users = createManagerUsers(api2, () => active && page2 === "users", () => void load());
  const externalRoot = el2("avaManagerExternal");
  const external = createExternalQueue(externalRoot, api2, managerPath, () => active && mode === "external" && page2 === "renewals");
  function layout() {
    const ext = mode === "external";
    for (const tab of tabs) {
      if (["wallet", "pricing"].includes(tab.dataset.repNav || "")) tab.hidden = mode !== "wallet";
      if (tab.dataset.repNav === "renewals") tab.textContent = ext ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0627\u0641\u0632\u0627\u06CC\u0634" : "\u062A\u0645\u062F\u06CC\u062F\u0647\u0627 \u0648 \u0631\u0633\u06CC\u062F\u0647\u0627";
    }
    el2("avaRepWalletMetrics").hidden = mode !== "wallet";
    el2("avaRepOverviewHelp").textContent = ext ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0641\u0632\u0627\u06CC\u0634 \u0631\u0627 \u0627\u0632 \xAB\u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0645\u0646\xBB \u062B\u0628\u062A \u06A9\u0646. \u0642\u0628\u0644 \u0627\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631 \u06A9\u0644 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F." : "\u06A9\u0627\u0631\u0628\u0631\u0647\u0627\u06CC \u062E\u0648\u062F\u062A\u060C \u0631\u0633\u06CC\u062F\u0647\u0627\u06CC \u062A\u0645\u062F\u06CC\u062F \u0648 \u0648\u0636\u0639\u06CC\u062A \u06A9\u06CC\u0641 \u067E\u0648\u0644 \u0627\u0632 \u0645\u0646\u0648\u06CC \u067E\u0646\u0644 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633\u200C\u0627\u0646\u062F.";
    el2("avaManagerLegacy").hidden = ext;
    externalRoot.hidden = !ext;
    if (ext) {
      billing.close();
      topups.close();
    }
    if (ext && (page2 === "wallet" || page2 === "pricing")) go("overview", false, false);
    if (page2 === "renewals") title.textContent = ext ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0627\u0641\u0632\u0627\u06CC\u0634" : "\u062A\u0645\u062F\u06CC\u062F\u0647\u0627 \u0648 \u0631\u0633\u06CC\u062F\u0647\u0627";
  }
  function go(next2, focus = false, refresh = true) {
    if (!active || mode !== "wallet" && (next2 === "wallet" || next2 === "pricing")) return;
    page2 = next2;
    for (const tab of tabs) {
      const current = tab.dataset.repNav === next2;
      tab.classList.toggle("active", current);
      if (current) {
        tab.setAttribute("aria-current", "page");
        title.textContent = tab.textContent;
      } else tab.removeAttribute("aria-current");
    }
    for (const panel of content) panel.hidden = panel.dataset.repView !== next2;
    appearance.show(next2 === "settings");
    if (next2 !== "renewals") {
      billing.close();
      external.close();
    }
    if (refresh && next2 === "renewals") void load();
    if (next2 === "users") users.reload();
    if (focus) title.focus({ preventScroll: true });
  }
  for (const tab of tabs) {
    const next2 = pages.find((candidate) => candidate === tab.dataset.repNav);
    if (next2) tab.onclick = () => go(next2, true);
  }
  function resetLogin() {
    key.value = "";
    keyForm.hidden = true;
    login.hidden = false;
    el2("avaManagerLoginError").textContent = "";
  }
  function close() {
    active = false;
    ++version;
    ++epoch;
    mode = null;
    layout();
    external.close();
    users.close();
    appearance.close();
    billing.close();
    topups.close();
    view.hidden = true;
    rows.replaceChildren();
    resetLogin();
    sale.reset();
    for (const id of ["avaManagerName", "avaManagerBalance", "avaManagerHeld", "avaManagerWalletBalance", "avaManagerWalletHeld", "avaManagerRates", "avaManagerActivity", "avaManagerNotice"]) el2(id).replaceChildren();
  }
  el2("avaSwitchLogin").onclick = () => {
    const p = login.querySelector("input[type=password]");
    if (p) p.value = "";
    login.hidden = true;
    keyForm.hidden = false;
    key.focus();
  };
  el2("avaBackToLogin").onclick = resetLogin;
  el2("avaManagerLogout").onclick = logout;
  keyForm.onsubmit = async (ev) => {
    ev.preventDefault();
    const out = el2("avaManagerLoginError");
    out.textContent = "";
    const submit = keyForm.querySelector("button");
    submit.disabled = true;
    const value = key.value.trim();
    key.value = "";
    try {
      const data = await post2(api2, "/api/v1/auth/pasarguard", { key: value });
      if (reloadOnLogin) reloadOnLogin();
      else open(data.username);
    } catch (error) {
      out.textContent = msg2(error);
    } finally {
      submit.disabled = false;
    }
  };
  function open(name) {
    el2("loginView").hidden = true;
    el2("app").hidden = true;
    keyForm.hidden = true;
    key.value = "";
    view.hidden = false;
    active = true;
    ++epoch;
    back = [];
    cursor = null;
    mode = null;
    layout();
    el2("avaManagerName").textContent = "\u0627\u062F\u0645\u06CC\u0646 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F: " + name;
    appearance.open(name);
    go("overview", false, false);
    void load();
  }
  async function load() {
    if (!active) return;
    const token = ++version;
    notice.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646\u2026";
    try {
      const data = await api2(managerPath + (cursor ? "?before=" + cursor : ""));
      if (!active || token !== version) return;
      render2(data);
      notice.textContent = "";
    } catch (error) {
      if (active && token === version) {
        rows.replaceChildren();
        billing.close();
        notice.textContent = msg2(error);
      }
    }
  }
  function render2(data) {
    mode = data.mode ?? "wallet";
    layout();
    if (mode === "external") {
      rows.replaceChildren();
      if (page2 === "renewals") void external.load();
      return;
    }
    if (page2 === "renewals") billing.render(data.billing);
    if (!data.wallet) return;
    for (const id of ["avaManagerBalance", "avaManagerWalletBalance"]) el2(id).textContent = toman3(data.wallet.balance);
    for (const id of ["avaManagerHeld", "avaManagerWalletHeld"]) el2(id).textContent = toman3(data.wallet.held);
    const c = data.wallet.rates;
    el2("avaManagerRates").textContent = c ? "\u06AF\u06CC\u06AF: " + toman3(c.gb) + " | \u0631\u0648\u0632: " + toman3(c.day) : "\u0647\u0646\u0648\u0632 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647";
    for (const name of saleKeys) {
      const f = sale.elements.namedItem(name);
      f.min = String((name === "retail_gb" ? c?.gb : c?.day) ?? 0);
      if (document.activeElement !== f) f.value = data.wallet.sale ? String(data.wallet.sale[name]) : "";
    }
    const saleSubmit = sale.querySelector("button");
    if (saleSubmit) saleSubmit.disabled = c === null;
    const activity = el2("avaManagerActivity");
    activity.replaceChildren();
    for (const event of data.wallet.activity) {
      const li = document.createElement("li");
      const kind = { credit: "\u0634\u0627\u0631\u0698", reserve: "\u0631\u0632\u0631\u0648 \u062A\u0645\u062F\u06CC\u062F", refund: "\u0628\u0631\u06AF\u0634\u062A \u0648\u062C\u0647", adjustment: "\u0627\u0635\u0644\u0627\u062D \u0645\u0648\u062C\u0648\u062F\u06CC", entitlement_debit: "\u0647\u0632\u06CC\u0646\u0647\u0654 \u0627\u0641\u0632\u0627\u06CC\u0634 \u062D\u062C\u0645 \u06CC\u0627 \u0632\u0645\u0627\u0646", entitlement_refund: "\u0628\u0627\u0632\u067E\u0631\u062F\u0627\u062E\u062A \u06A9\u0627\u0647\u0634", entitlement_reversal: "\u0628\u0631\u06AF\u0634\u062A \u0647\u0632\u06CC\u0646\u0647\u0654 \u062A\u063A\u06CC\u06CC\u0631 \u0646\u0627\u0645\u0648\u0641\u0642" };
      li.textContent = (kind[event.kind] || event.kind) + " \xB7 " + toman3(event.amount) + " \xB7 " + ts(event.created);
      activity.append(li);
    }
    rows.replaceChildren();
    if (!data.renewals.length) rows.append(label2("\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u062A\u0648 \u062F\u0631 \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647 \u0646\u06CC\u0633\u062A."));
    for (const item of data.renewals) {
      const row = document.createElement("div");
      row.className = "ava-sub-row";
      row.append(label2(item.username + " \xB7 " + (states3[item.status] || "\u0646\u0627\u0645\u0634\u062E\u0635") + " \xB7 " + ts(item.requested_at)));
      if (item.status === "pending") {
        const days = document.createElement("input"), gb = document.createElement("input");
        for (const [input, text, max] of [[days, "\u0631\u0648\u0632", 366], [gb, "\u06AF\u06CC\u06AF", 1e4]]) {
          input.type = "number";
          input.min = "0";
          input.max = String(max);
          input.step = "1";
          input.placeholder = text;
          input.setAttribute("aria-label", text);
        }
        const reject = button4("\u0631\u062F", () => void action3(row, async () => {
          if (!window.confirm("\u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062F \u0634\u0648\u062F\u061F")) return false;
          await post2(api2, managerPath, { action: "reject", id: item.id });
          return true;
        }));
        const approve = button4("\u0628\u0631\u0631\u0633\u06CC \u0645\u0628\u0644\u063A \u0648 \u062A\u0623\u06CC\u06CC\u062F", () => void action3(row, async () => {
          const authEpoch = epoch;
          const draft = { days: days.value === "" ? 0 : days.valueAsNumber, gb: gb.value === "" ? 0 : gb.valueAsNumber };
          if (!days.checkValidity() || !gb.checkValidity() || !draft.days && !draft.gb) throw Error("\u062A\u0639\u062F\u0627\u062F \u0631\u0648\u0632 \u06CC\u0627 \u062D\u062C\u0645 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646.");
          const q = await post2(api2, managerPath, { action: "quote", id: item.id, ...draft });
          if (q.balance < q.charge) throw Error("\u0645\u0648\u062C\u0648\u062F\u06CC \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A. \u0647\u0632\u06CC\u0646\u0647: " + toman3(q.charge));
          if (!active || epoch !== authEpoch || !window.confirm(item.username + "\n\u06A9\u0633\u0631 \u0627\u0632 \u06A9\u06CC\u0641 \u067E\u0648\u0644: " + toman3(q.charge) + (q.quote !== null ? "\n\u0642\u06CC\u0645\u062A \u0641\u0631\u0648\u0634: " + toman3(q.quote) : ""))) return false;
          await post2(api2, managerPath, { action: "approve", id: item.id, expected: q.charge, ...draft });
          return true;
        }));
        row.append(days, gb, approve, reject);
      }
      rows.append(row);
    }
    following = data.next_before;
    prev.hidden = !back.length;
    next.hidden = following === null;
  }
  async function action3(row, fn) {
    if (!active || busy) return;
    busy = true;
    const authEpoch = epoch;
    const list = Array.from(row.querySelectorAll("button"));
    list.forEach((b) => b.disabled = true);
    try {
      if (await fn() && active && epoch === authEpoch) await load();
    } catch (e) {
      if (active && epoch === authEpoch) {
        const message2 = msg2(e);
        await load();
        if (active && epoch === authEpoch) notice.textContent = message2;
      }
    } finally {
      busy = false;
      list.forEach((b) => b.disabled = false);
    }
  }
  sale.onsubmit = (ev) => {
    ev.preventDefault();
    void action3(sale, async () => {
      await post2(api2, managerPath, { action: "sales", ...Object.fromEntries(saleKeys.map((k) => [k, formNumber(sale, k)])) });
      return true;
    });
  };
  prev.onclick = () => {
    if (!busy && back.length) {
      cursor = back.pop() ?? null;
      void load();
    }
  };
  next.onclick = () => {
    if (!busy && following !== null) {
      back.push(cursor);
      cursor = following;
      void load();
    }
  };
  el2("avaManagerReload").onclick = () => {
    if (!busy) {
      back = [];
      cursor = null;
      void load();
      if (page2 === "wallet") void topups.load();
      if (page2 === "users") users.reload();
    }
  };
  return { open, close };
}
function createAvaWalletAdmin(api2, canView, refreshAdmins) {
  const card = el2("avaWalletAdmin"), notice = el2("avaWalletAdminNotice"), rates = el2("avaWalletRates"), credit = el2("avaWalletCredit"), holds = el2("avaWalletHolds");
  const topups = createAvaTopups(el2("avaAdminTopups"), api2, rootPath, canView, true, () => {
    void load();
    refreshAdmins();
  });
  const requests = el2("avaExternalAdmin");
  const external = createExternalQueue(requests, api2, rootPath, () => canView() && requests.open, true);
  requests.ontoggle = () => {
    if (requests.open) void external.load();
    else external.close();
  };
  let busy = false;
  async function load() {
    if (!canView() || !card.open) return;
    try {
      const r = await api2(rootPath);
      if (!canView()) return;
      for (const k of ["gb", "day"]) rates.elements.namedItem(k).value = r.rates ? String(r.rates[k]) : "";
      holds.replaceChildren();
      if (!r.holds.length && !r.adjustments?.length) holds.append(label2("\u0639\u0645\u0644\u06CC\u0627\u062A \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F."));
      for (const row of r.holds) {
        const div = document.createElement("div");
        div.className = "ava-sub-row";
        div.append(label2(row.username + " \xB7 " + toman3(row.charge) + " \xB7 " + (states3[row.status] || row.status)));
        for (const [action3, text] of [["capture", "\u062B\u0628\u062A \u062A\u0645\u062F\u06CC\u062F \u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647"], ["refund", "\u0628\u0631\u06AF\u0631\u062F\u0627\u0646\u062F\u0646 \u0648\u062C\u0647"]]) {
          div.append(button4(text, () => void run(div, async () => {
            if (!window.confirm(text + " \u0628\u0631\u0627\u06CC " + row.username + "\u061F \u0641\u0642\u0637 \u062F\u0631 \u0635\u0648\u0631\u062A \u062A\u0637\u0628\u06CC\u0642 \u0628\u0627 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u0627\u0639\u0645\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F.")) return "";
            await post2(api2, rootPath, { action: action3, id: row.renewal });
            return "\u0646\u062A\u06CC\u062C\u0647 \u062B\u0628\u062A \u0634\u062F.";
          })));
        }
        holds.append(div);
      }
      for (const row of r.adjustments || []) {
        const div = document.createElement("div");
        div.className = "ava-sub-row";
        div.append(label2(row.username + " \xB7 \u062A\u063A\u06CC\u06CC\u0631 \u062D\u062C\u0645 \u06CC\u0627 \u0632\u0645\u0627\u0646 \xB7 " + toman3(Math.abs(row.amount))));
        for (const [action3, text] of [["adjust_capture", "\u062A\u0623\u06CC\u06CC\u062F \u062A\u063A\u06CC\u06CC\u0631 \u0627\u0646\u062C\u0627\u0645\u200C\u0634\u062F\u0647"], ["adjust_reverse", "\u0628\u0631\u06AF\u0634\u062A \u062A\u063A\u06CC\u06CC\u0631 \u0646\u0627\u0645\u0648\u0641\u0642"]]) {
          div.append(button4(text, () => void run(div, async () => {
            if (!window.confirm(text + " \u0628\u0631\u0627\u06CC " + row.username + "\u061F \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u0642\u0628\u0644 \u0627\u0632 \u062B\u0628\u062A \u0628\u0631\u0631\u0633\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.")) return "";
            await post2(api2, rootPath, { action: action3, id: row.id });
            return "\u0646\u062A\u06CC\u062C\u0647 \u062B\u0628\u062A \u0634\u062F.";
          })));
        }
        holds.append(div);
      }
    } catch (e) {
      if (canView()) notice.textContent = msg2(e);
    }
  }
  async function run(node2, fn) {
    if (!canView() || busy) return;
    busy = true;
    const buttons = Array.from(node2.querySelectorAll("button"));
    buttons.forEach((b) => b.disabled = true);
    try {
      const result = await fn();
      if (result && canView()) {
        await load();
        notice.textContent = result;
      }
    } catch (e) {
      if (canView()) notice.textContent = msg2(e);
    } finally {
      busy = false;
      buttons.forEach((b) => b.disabled = false);
    }
  }
  card.ontoggle = () => void load();
  rates.onsubmit = (ev) => {
    ev.preventDefault();
    void run(rates, async () => {
      await post2(api2, rootPath, { action: "rates", gb: formNumber(rates, "gb"), day: formNumber(rates, "day") });
      return "\u0646\u0631\u062E \u067E\u0627\u06CC\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.";
    });
  };
  credit.onsubmit = (ev) => {
    ev.preventDefault();
    void run(credit, async () => {
      const username = String(new FormData(credit).get("username") || "").trim(), amount2 = formNumber(credit, "amount");
      if (!window.confirm("\u062B\u0628\u062A " + toman3(amount2) + " \u0628\u0631\u0627\u06CC \u0627\u062F\u0645\u06CC\u0646 " + username + "\u061F")) return "";
      const reference = String(new FormData(credit).get("reference") || "").trim();
      const result = await post2(api2, rootPath, { action: "credit", username, amount: amount2, reference });
      credit.reset();
      return "\u0634\u0627\u0631\u0698 \u062B\u0628\u062A \u0634\u062F. \u0645\u0648\u062C\u0648\u062F\u06CC: " + toman3(result.balance);
    });
  };
  return { close() {
    card.open = false;
    requests.open = false;
    external.close();
    topups.close();
    rates.reset();
    credit.reset();
    holds.replaceChildren();
    notice.textContent = "";
  } };
}
function createAdminWalletEditor(api2, canView, refresh) {
  const dialog = el2("avaAdminWalletEditor"), form = el2("avaAdminWalletForm");
  const submit = el2("avaAdminWalletSave"), notice = el2("avaAdminWalletStatus");
  const field3 = (k) => form.elements.namedItem(k);
  const modeInput = form.elements.namedItem("mode");
  const fieldsBox = el2("avaAdminWalletFields");
  let selected = null, busy = false, reference = null;
  function applyFields() {
    const current = selected?.wallet.mode ?? "wallet";
    const editWallet = current === "wallet" && modeInput.value === "wallet";
    fieldsBox.hidden = !editWallet;
    fieldsBox.disabled = !editWallet || busy;
    field3("gb").disabled = field3("day").disabled = !field3("custom").checked || busy;
    modeInput.disabled = busy;
    submit.textContent = modeInput.value !== current ? "\u062B\u0628\u062A \u0646\u0648\u0639 \u0646\u0645\u0627\u06CC\u0646\u062F\u0647" : "\u062B\u0628\u062A \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A";
    submit.hidden = !editWallet && modeInput.value === current;
    if (selected) el2("avaAdminWalletInfo").textContent = modeInput.value !== current ? "\u0641\u0642\u0637 \u0646\u0648\u0639 \u062D\u0633\u0627\u0628 \u062A\u063A\u06CC\u06CC\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F\u061B \u0645\u0648\u062C\u0648\u062F\u06CC \u0648 \u062A\u0639\u0631\u0641\u0647\u200C\u0647\u0627\u06CC \u0642\u0628\u0644\u06CC \u062F\u0633\u062A\u200C\u0646\u062E\u0648\u0631\u062F\u0647 \u0645\u06CC\u200C\u0645\u0627\u0646\u0646\u062F." : editWallet ? "\u0645\u0648\u062C\u0648\u062F\u06CC: " + toman3(selected.wallet.balance) + " \xB7 \u0645\u0633\u062F\u0648\u062F: " + toman3(selected.wallet.held) : "\u0627\u06CC\u0646 \u0646\u0645\u0627\u06CC\u0646\u062F\u0647 \u0641\u0642\u0637 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0641\u0632\u0627\u06CC\u0634 \u062D\u062C\u0645 \u06CC\u0627 \u0632\u0645\u0627\u0646 \u062B\u0628\u062A \u06A9\u0646\u062F.";
  }
  function close() {
    if (dialog.open) dialog.close();
    selected = null;
    reference = null;
    form.reset();
    notice.textContent = "";
  }
  dialog.addEventListener("close", () => {
    if (!dialog.open) {
      selected = null;
      reference = null;
      form.reset();
      notice.textContent = "";
    }
  });
  dialog.addEventListener("cancel", (e) => {
    if (busy) e.preventDefault();
  });
  el2("avaAdminWalletClose").onclick = () => {
    if (!busy) close();
  };
  field3("custom").onchange = applyFields;
  modeInput.onchange = applyFields;
  form.oninput = () => {
    if (!busy) reference = null;
  };
  const open = (admin) => {
    if (!canView() || busy) return;
    selected = admin;
    reference = null;
    notice.textContent = "";
    el2("avaAdminWalletTitle").textContent = "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0646\u0645\u0627\u06CC\u0646\u062F\u0647: " + admin.username;
    modeInput.value = admin.wallet.mode ?? "wallet";
    field3("target").value = String(admin.wallet.balance);
    field3("custom").checked = admin.wallet.custom !== null;
    field3("gb").value = admin.wallet.rates === null ? "" : String(admin.wallet.rates.gb);
    field3("day").value = admin.wallet.rates === null ? "" : String(admin.wallet.rates.day);
    applyFields();
    dialog.showModal();
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const admin = selected;
    if (!admin || !canView() || busy) return;
    const previous = admin.wallet.mode ?? "wallet", selectedMode = modeInput.value;
    if (selectedMode !== previous) {
      if (!window.confirm("\u0646\u0648\u0639 \u062D\u0633\u0627\u0628 " + admin.username + " \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0646\u062F\u061F")) return;
      busy = true;
      submit.disabled = true;
      applyFields();
      notice.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A\u2026";
      try {
        await post2(api2, rootPath, { action: "configure_mode", id: admin.id, username: admin.username, mode: selectedMode, expected_mode: previous });
        if (canView() && selected === admin) {
          close();
          refresh();
        }
      } catch (e) {
        if (selected === admin && canView()) notice.textContent = msg2(e);
      } finally {
        busy = false;
        submit.disabled = false;
        applyFields();
      }
      return;
    }
    if (previous !== "wallet") return;
    const target = field3("target").valueAsNumber;
    const rates = field3("custom").checked ? { gb: field3("gb").valueAsNumber, day: field3("day").valueAsNumber } : null;
    if (!Number.isSafeInteger(target) || target < 0 || rates && Object.values(rates).some((x) => !Number.isSafeInteger(x) || x < 0)) {
      notice.textContent = "\u0645\u0648\u062C\u0648\u062F\u06CC \u0648 \u0646\u0631\u062E\u200C\u0647\u0627 \u0628\u0627\u06CC\u062F \u0639\u062F\u062F \u0635\u062D\u06CC\u062D \u0635\u0641\u0631 \u06CC\u0627 \u0628\u06CC\u0634\u062A\u0631 \u0628\u0627\u0634\u0646.";
      return;
    }
    if (!window.confirm("\u062B\u0628\u062A \u062A\u0646\u0638\u06CC\u0645\u0627\u062A " + admin.username + "\u061F\n\u0645\u0648\u062C\u0648\u062F\u06CC \u062C\u062F\u06CC\u062F: " + toman3(target) + (rates ? "\n\u062A\u0639\u0631\u0641\u0647\u0654 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC: " + toman3(rates.gb) + " \u0628\u0631\u0627\u06CC \u0647\u0631 \u06AF\u06CC\u06AF\u060C " + toman3(rates.day) + " \u0628\u0631\u0627\u06CC \u0647\u0631 \u0631\u0648\u0632" : "\n\u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u062A\u0639\u0631\u0641\u0647\u0654 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636"))) return;
    reference = reference ?? crypto.randomUUID();
    busy = true;
    submit.disabled = true;
    const fields = ["target", "custom"];
    fields.forEach((k) => field3(k).disabled = true);
    applyFields();
    notice.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A\u2026";
    try {
      const updated = await post2(api2, rootPath, {
        action: "configure_admin",
        id: admin.id,
        username: admin.username,
        target,
        expected: admin.wallet.balance,
        rates,
        expected_rates: admin.wallet.custom,
        reference
      });
      if (!canView() || selected !== admin) return;
      selected = { ...admin, wallet: updated };
      reference = null;
      close();
      refresh();
    } catch (e) {
      if (selected === admin && canView()) notice.textContent = msg2(e);
    } finally {
      busy = false;
      submit.disabled = false;
      fields.forEach((k) => field3(k).disabled = false);
      applyFields();
    }
  };
  return { open, close };
}

// web/src/shared/html.ts
var htmlEntities = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => htmlEntities[character]);
}

// web/src/panel/ai-tokens.ts
var names2 = {
  "tunnel.create": "IPIP \u0648 GRE (\u0645\u062C\u0648\u0632 \u0642\u062F\u06CC\u0645\u06CC)",
  "haproxy.forward.set": "\u0633\u0627\u062E\u062A \u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F HAProxy \u0631\u0648\u06CC IP \u062F\u0627\u062E\u0644\u06CC Mesh",
  "haproxy.forward.delete": "\u062D\u0630\u0641 \u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u062F\u0627\u062E\u0644\u06CC Mesh \u0628\u06CC\u0646 \u0646\u0648\u062F\u0647\u0627\u06CC \u0645\u062C\u0627\u0632",
  "xray.outbound.set": "\u0633\u0627\u062E\u062A Outbound \u062F\u0631 Core \u0627\u0632 \u0645\u0646\u0627\u0628\u0639 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647",
  "xray.outbound.delete": "\u062D\u0630\u0641 Outbound\u0647\u0627\u06CC \u0633\u0627\u062E\u062A\u0647\u200C\u0634\u062F\u0647 \u0628\u0627 AI \u0628\u0631\u0627\u06CC \u0647\u0645\u06CC\u0646 \u0627\u062F\u0645\u06CC\u0646",
  "xray.outbound.import": "\u062B\u0628\u062A \u0644\u06CC\u0646\u06A9 \u062C\u062F\u06CC\u062F Outbound \u0631\u0648\u06CC Core"
};
var tunnels = {
  backhaul: "Backhaul (TUN/TCP)",
  pango: "Pango (TUN/TCP)",
  wireguard: "WireGuard",
  openvpn: "OpenVPN",
  gre: "GRE",
  ipip: "IPIP",
  gretap: "GRETAP",
  geneve: "Geneve",
  vxlan: "VXLAN",
  "sit-6to4": "SIT 6to4",
  "sit-isatap": "SIT ISATAP",
  "gre-fou": "GRE / FoU",
  "ipip-fou": "IPIP / FoU",
  "sit-fou": "SIT / FoU",
  l2tpv3: "L2TPv3",
  "ipsec-ikev2": "IPsec IKEv2",
  "ipsec-esp-udp": "IPsec ESP/UDP",
  esp: "ESP"
};
var isTunnel = (scope) => scope.startsWith("tunnel.create:");
var scopeLabel = (scope) => isTunnel(scope) ? tunnels[scope.slice(14)] || scope : names2[scope] || scope;
function createAiTokens(element17, canUse) {
  if (!element17) return { onPage() {
  }, close() {
  } };
  const root = element17;
  const el3 = (key) => root.querySelector('[data-ai="' + key + '"]');
  const form = el3("issue");
  const issue = el3("submit");
  const message2 = el3("message");
  const secret = el3("token");
  let generation = 0;
  let request = 0;
  const text = (tag, value) => Object.assign(document.createElement(tag), { textContent: value });
  const stamp = (value) => new Date(value * 1e3).toLocaleString("fa");
  function clear() {
    secret.value = "";
    el3("reveal").hidden = true;
  }
  function close() {
    generation++;
    request++;
    clear();
    form.reset();
    issue.disabled = true;
    message2.textContent = "";
    for (const key of ["nodes", "operations", "tunnels", "outbound-refs", "tokens", "proposals"]) el3(key).replaceChildren();
  }
  async function api2(path4, body) {
    const options2 = { cache: "no-store", credentials: "same-origin" };
    if (body !== void 0) Object.assign(options2, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const reply = await fetch("/api/v1/admin/ai/" + path4, options2);
    if (!reply.ok) throw new Error("request_failed");
    return await reply.json();
  }
  function options(key, values, name) {
    const host = el3(key);
    const checked = new Set([...host.querySelectorAll("input:checked")].map((node2) => node2.value));
    host.replaceChildren();
    for (const value of values) {
      const input = Object.assign(document.createElement("input"), {
        type: "checkbox",
        name,
        value,
        checked: checked.has(value)
      });
      const label3 = document.createElement("label");
      label3.className = "ai-token-option";
      const caption = text("span", name === "nodes" && value === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : name === "execute" ? scopeLabel(value) : value);
      if (isTunnel(value) || name === "outbound_refs" || name === "nodes" && value !== "local") caption.dir = "ltr";
      label3.append(input, caption);
      host.append(label3);
    }
  }
  function syncOutboundSources() {
    const setGranted = !!form.querySelector('input[value="xray.outbound.set"]:checked');
    el3("outbound-group").hidden = !setGranted;
    el3("outbound-refs").querySelectorAll("input").forEach((input) => {
      input.disabled = !setGranted;
    });
    const importGranted = !!form.querySelector('input[value="xray.outbound.import"]:checked');
    el3("outbound-import-group").hidden = !importGranted;
    el3("outbound-targets").disabled = !importGranted;
  }
  form.addEventListener("change", syncOutboundSources);
  const fail = () => {
    message2.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F. \u0648\u0631\u0648\u062F \u0627\u062F\u0645\u06CC\u0646 \u0648 \u0627\u062A\u0635\u0627\u0644 HTTPS \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.";
  };
  async function load() {
    if (!canUse()) return;
    if (location.protocol !== "https:") {
      message2.textContent = "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062A\u0648\u06A9\u0646 \u0641\u0642\u0637 \u0628\u0627 HTTPS \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A.";
      return;
    }
    const turn = ++request;
    try {
      const [inventory, proposals] = await Promise.all([
        api2("tokens"),
        api2("proposals")
      ]);
      if (turn !== request || !canUse()) return;
      options("nodes", inventory.nodes, "nodes");
      options("operations", inventory.execute.filter((key) => !isTunnel(key)), "execute");
      options("tunnels", inventory.execute.filter(isTunnel), "execute");
      options("outbound-refs", inventory.outbound_refs ?? [], "outbound_refs");
      el3("outbound-empty").hidden = !!inventory.outbound_refs?.length;
      syncOutboundSources();
      el3("tunnel-group").hidden = !inventory.execute.some(isTunnel);
      issue.disabled = !inventory.nodes.length;
      el3("tokens").replaceChildren();
      for (const row of inventory.items) {
        const name = text("strong", row.label);
        const info2 = text("p", row.nodes.join("\u060C ") + " \xB7 \u0627\u0639\u062A\u0628\u0627\u0631 \u062A\u0627 " + stamp(row.expires_at));
        info2.className = "help";
        const scope = text("p", row.execute.length ? row.execute.map(scopeLabel).join("\u060C ") : "\u0628\u062F\u0648\u0646 \u0645\u062C\u0648\u0632 \u0627\u062C\u0631\u0627\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645");
        scope.className = "help";
        const remove = text("button", "\u0644\u063A\u0648 \u062A\u0648\u06A9\u0646");
        remove.type = "button";
        remove.className = "danger";
        remove.addEventListener("click", async () => {
          if (!canUse() || !window.confirm("\u062A\u0648\u06A9\u0646 \u0647\u0645\u06CC\u0646 \u0627\u062A\u0635\u0627\u0644 \u0644\u063A\u0648 \u0634\u0648\u062F\u061F")) return;
          const current = generation;
          remove.disabled = true;
          try {
            await api2("tokens/" + encodeURIComponent(row.id) + "/revoke", {});
            if (generation === current && canUse()) {
              clear();
              await load();
            }
          } catch {
            if (generation === current && canUse()) {
              remove.disabled = false;
              fail();
            }
          }
        });
        const item = document.createElement("li");
        item.className = "ai-token-entry";
        item.append(name, info2, scope);
        if (row.outbound_refs?.length) {
          const refs = text("p", "\u0645\u0646\u0627\u0628\u0639 Outbound: " + row.outbound_refs.join("\u060C "));
          refs.className = "help";
          item.append(refs);
        }
        if (row.outbound_targets?.length) {
          const targets = text("p", "\u0645\u0642\u0635\u062F\u0647\u0627\u06CC \u0645\u062C\u0627\u0632 \u0628\u0631\u0627\u06CC \u0644\u06CC\u0646\u06A9 \u062C\u062F\u06CC\u062F: " + row.outbound_targets.join("\u060C "));
          targets.className = "help";
          item.append(targets);
        }
        item.append(remove);
        el3("tokens").append(item);
      }
      if (!inventory.items.length) el3("tokens").append(text("li", "\u0647\u0646\u0648\u0632 \u062A\u0648\u06A9\u0646 \u0641\u0639\u0627\u0644\u06CC \u0646\u06CC\u0633\u062A."));
      el3("proposals").replaceChildren();
      for (const item of proposals.items) {
        const line = text("li", item.operation + " \xB7 " + item.nodes.join("\u060C ") + " \xB7 \u062A\u0627 " + stamp(item.expires_at));
        const details = text("pre", JSON.stringify(item.parameters, null, 2));
        details.dir = "ltr";
        line.append(details);
        el3("proposals").append(line);
      }
      if (!proposals.items.length) el3("proposals").append(text("li", "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0641\u0639\u0627\u0644\u06CC \u0646\u06CC\u0633\u062A."));
    } catch {
      if (turn === request && canUse()) fail();
    }
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (issue.disabled || !canUse()) return;
    clear();
    const data = new FormData(form);
    const nodes = data.getAll("nodes"), execute = data.getAll("execute"), refs = data.getAll("outbound_refs");
    if (!nodes.length) {
      message2.textContent = "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0646\u0648\u062F \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
      return;
    }
    if (execute.some((op) => String(op).startsWith("xray.outbound.")) && !nodes.includes("local")) {
      message2.textContent = "\u0628\u0631\u0627\u06CC \u0645\u062C\u0648\u0632 Outbound\u060C \u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
      return;
    }
    if (execute.includes("xray.outbound.set") && !refs.length) {
      message2.textContent = "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0645\u0646\u0628\u0639 Outbound \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
      return;
    }
    const targets = String(data.get("outbound_targets") || "").split(/[\n,،]/).map((value) => value.trim()).filter(Boolean);
    if (execute.includes("xray.outbound.import") && (!targets.length || targets.length > 16)) {
      message2.textContent = "\u0628\u0631\u0627\u06CC \u0648\u0631\u0648\u062F \u0644\u06CC\u0646\u06A9 \u062C\u062F\u06CC\u062F \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F1\u06F6 \u0645\u0642\u0635\u062F \u0628\u0647 \u0647\u0645\u0631\u0627\u0647 \u067E\u0648\u0631\u062A \u0648\u0627\u0631\u062F \u06A9\u0646.";
      return;
    }
    const current = generation;
    issue.disabled = true;
    try {
      const row = await api2("tokens", {
        label: data.get("label"),
        nodes,
        can_plan: data.has("can_plan"),
        execute,
        hours: Number(data.get("hours")),
        ...execute.includes("xray.outbound.set") ? { outbound_refs: refs } : {},
        ...execute.includes("xray.outbound.import") ? { outbound_targets: targets } : {}
      });
      if (generation !== current || !canUse()) return;
      secret.value = row.token;
      el3("reveal").hidden = false;
      secret.select();
      message2.textContent = "\u062A\u0648\u06A9\u0646 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F.";
      await load();
    } catch {
      if (generation === current && canUse()) fail();
    } finally {
      if (generation === current && canUse()) issue.disabled = false;
    }
  });
  el3("copy").addEventListener("click", async () => {
    if (!secret.value || !canUse()) return;
    const current = generation;
    try {
      await navigator.clipboard.writeText(secret.value);
      if (generation === current && canUse()) message2.textContent = "\u062A\u0648\u06A9\u0646 \u06A9\u067E\u06CC \u0634\u062F.";
    } catch {
      if (generation === current && canUse()) {
        secret.select();
        message2.textContent = "\u062A\u0648\u06A9\u0646 \u0631\u0627 \u0627\u0632 \u06A9\u0627\u062F\u0631 \u06A9\u067E\u06CC \u06A9\u0646.";
      }
    }
  });
  el3("tunnel-all").addEventListener("click", () => {
    const selected = [...el3("tunnels").querySelectorAll("input")];
    const check = selected.some((input) => !input.checked);
    selected.forEach((input) => {
      input.checked = check;
    });
  });
  el3("clear").addEventListener("click", clear);
  el3("reload").addEventListener("click", () => {
    clear();
    void load();
  });
  window.addEventListener("pagehide", close);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && canUse()) void load();
  });
  return { onPage: () => canUse() ? void load() : close(), close };
}

// web/src/panel/assistant.ts
function createPanelAssistant(view) {
  const part = (name) => document.querySelector('[data-assist="' + name + '"]');
  const key = part("key"), model = part("model");
  const base = part("base-url"), mode = part("api-mode");
  const modelList = part("model-list"), catalog = part("model-catalog"), modelStatus = part("model-status");
  const message2 = part("message"), transcript = part("transcript");
  const settingsStatus = part("settings-status"), chatStatus = part("chat-status");
  const preview = part("preview"), details = part("details");
  const older = part("older-history");
  let historyBefore = null;
  const controls = (where, locked) => where.querySelectorAll("button,input,select,textarea").forEach((el3) => {
    el3.disabled = locked;
  });
  let active = null, generation = 0, busy = false, configured = false, settingsReady = false, history = [], pending = null, request = null;
  let lastPanelResult = "";
  const resultQuery = /^(?:شد|انجام شد|اعمال شد|نتیجه(?: چی شد)?|چی شد|بازسازی شد|حذف شد|ثبت شد|did it work|did it complete)[\s؟?!\u200e\u200f.]*$/iu;
  let savedBase = "", discoveryGeneration = 0, discoveryTimer, discoveryRequest = null;
  const secret = /(?:\bgsk_[a-z0-9_-]+|\bsk-[a-z0-9_-]{8,}|\bava_ai_[a-z0-9._-]+|\b(?:vless|vmess|trojan|ss|ssr):\/\/|\bBearer\s+\S+)/i;
  const tunnelErrors = Object.assign(/* @__PURE__ */ Object.create(null), {
    proposal_not_found: "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062F\u06CC\u06AF\u0631 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A. \u0627\u06AF\u0631 \u0642\u0628\u0644\u0627\u064B \u062A\u0623\u06CC\u06CC\u062F\u0634 \u06A9\u0631\u062F\u06CC\u060C \u0642\u0628\u0644 \u0627\u0632 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0648\u0636\u0639\u06CC\u062A \u067E\u0646\u0644 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.",
    execution_busy: "\u0639\u0645\u0644\u06CC\u0627\u062A \u062F\u06CC\u06AF\u0631\u06CC \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627\u0633\u062A\u061B \u0627\u06CC\u0646 \u062A\u0623\u06CC\u06CC\u062F \u0627\u062C\u0631\u0627 \u0646\u0634\u062F.",
    assistant_settings_changed: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062F\u0633\u062A\u06CC\u0627\u0631 \u0639\u0648\u0636 \u0634\u062F\u0647\u061B \u0639\u0645\u0644\u06CC\u0627\u062A \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u06AF\u06CC\u0631.",
    assistant_inventory_changed: "\u0641\u0647\u0631\u0633\u062A \u0646\u0648\u062F\u0647\u0627 \u0639\u0648\u0636 \u0634\u062F\u0647\u061B \u0639\u0645\u0644\u06CC\u0627\u062A \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u06AF\u06CC\u0631.",
    inventory_changed: "\u0641\u0647\u0631\u0633\u062A \u0646\u0648\u062F\u0647\u0627 \u0639\u0648\u0636 \u0634\u062F\u0647\u061B \u0639\u0645\u0644\u06CC\u0627\u062A \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u06AF\u06CC\u0631.",
    tunnel_preview_changed: "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A\u061B \u0639\u0645\u0644\u06CC\u0627\u062A \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u06AF\u06CC\u0631.",
    protected_tunnel: "\u0627\u06CC\u0646 \u062A\u0648\u0646\u0644 \u0633\u06CC\u0633\u062A\u0645\u06CC \u0627\u0633\u062A \u0648 \u0627\u0632 \u062F\u0633\u062A\u06CC\u0627\u0631 \u0642\u0627\u0628\u0644 \u062D\u0630\u0641 \u06CC\u0627 \u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0646\u06CC\u0633\u062A.",
    tunnel_pair_not_verified: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0632\u0646\u062F\u0647\u0654 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F\u061B \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F.",
    tunnel_endpoints_do_not_match: "\u062F\u0648 \u0633\u0645\u062A\u060C \u062C\u0641\u062A \u06CC\u06A9 \u062A\u0648\u0646\u0644 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F\u0646\u062F\u061B \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F.",
    native_tunnel_pair_required: "\u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0641\u0639\u0644\u0627\u064B \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u062C\u0641\u062A\u200C\u062A\u0648\u0646\u0644\u200C\u0647\u0627\u06CC \u0628\u0648\u0645\u06CC \u067E\u0646\u0644 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.",
    tunnel_update_pending: "\u0627\u06CC\u0646 \u062A\u0648\u0646\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647\u0654 \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062F\u0627\u0631\u062F. \u0627\u0648\u0644 \u0648\u0636\u0639\u06CC\u062A\u0634 \u0631\u0627 \u062F\u0631 \u0628\u062E\u0634 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.",
    tunnel_used_by_mesh: "\u0627\u06CC\u0646 \u062A\u0648\u0646\u0644 \u0632\u06CC\u0631\u0633\u0627\u062E\u062A Mesh \u0627\u0633\u062A \u0648 \u0627\u0632 \u0686\u062A \u062D\u0630\u0641 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F. \u0628\u0647\u200C\u062C\u0627\u06CC \u062D\u0630\u0641\u060C \u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0628\u0627 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0641\u0639\u0644\u06CC \u0631\u0627 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0646.",
    tunnel_used_by_forward: "\u0627\u06CC\u0646 \u062A\u0648\u0646\u0644 \u062F\u0631 \u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0627\u0632 \u0686\u062A \u062D\u0630\u0641 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.",
    mesh_dependency_not_verified: "\u0648\u0636\u0639\u06CC\u062A \u0648\u0627\u0628\u0633\u062A\u06AF\u06CC Mesh \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F\u061B \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F.",
    tunnel_changed_since_preview: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062A\u0648\u0646\u0644 \u0628\u0639\u062F \u0627\u0632 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647. \u062F\u0648\u0628\u0627\u0631\u0647 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u06AF\u06CC\u0631.",
    tunnel_change_busy: "\u0639\u0645\u0644\u06CC\u0627\u062A \u0634\u0628\u06A9\u0647 \u062F\u06CC\u06AF\u0631\u06CC \u062F\u0631 \u062C\u0631\u06CC\u0627\u0646 \u0627\u0633\u062A. \u06A9\u0645\u06CC \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646."
  });
  async function api2(path4, signal, body) {
    const options = { credentials: "same-origin", cache: "no-store", signal };
    if (body !== void 0) Object.assign(options, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const res = await fetch("/api/v1/admin/assistant/" + path4, options);
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      const known = ["provider_key_or_access", "provider_endpoint_or_model", "provider_incomplete_response", "provider_refused", "sensitive_chat_content", "provider_new_key_required", "invalid_provider_base_url", "public_outbound_target_required", "outbound_dns_unavailable"];
      throw new Error(typeof error.error === "string" && (known.includes(error.error) || Object.prototype.hasOwnProperty.call(tunnelErrors, error.error)) ? error.error : String(res.status));
    }
    return await res.json();
  }
  function appendInline(where, line) {
    const fragments = line.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g);
    fragments.forEach((value, i) => {
      if (!value) return;
      if (i % 2 === 0) {
        where.append(document.createTextNode(value));
        return;
      }
      const isCode = value.startsWith("`"), inline = document.createElement(isCode ? "code" : "strong");
      inline.dir = "auto";
      inline.textContent = isCode ? value.slice(1, -1) : value.slice(2, -2);
      where.append(inline);
    });
  }
  function formatReply(host, value) {
    let list = null, lines = [];
    const flush = () => {
      if (!lines.length) return;
      const paragraph = document.createElement("p");
      paragraph.dir = "auto";
      appendInline(paragraph, lines.join("\n"));
      host.append(paragraph);
      lines = [];
    };
    for (const line of value.split(/\r?\n/)) {
      if (!line.trim()) {
        flush();
        list = null;
        continue;
      }
      const bullet = line.match(/^\s*(?:[-–—•*]|(\d{1,3})[.)])\s+(.+)$/);
      if (bullet) {
        flush();
        const kind = bullet[1] ? "ol" : "ul";
        if (!list || list.localName !== kind) {
          list = document.createElement(kind);
          list.dir = "auto";
          if (bullet[1] && list instanceof HTMLOListElement) list.start = Number(bullet[1]);
          host.append(list);
        }
        const item = document.createElement("li");
        item.dir = "auto";
        appendInline(item, bullet[2]);
        list.append(item);
        continue;
      }
      list = null;
      const title = line.match(/^\s*#{1,4}\s+(.+)$/);
      if (title) {
        flush();
        const heading = document.createElement("p");
        heading.dir = "auto";
        heading.className = "assistant-subhead";
        appendInline(heading, title[1]);
        host.append(heading);
        continue;
      }
      lines.push(line);
    }
    flush();
  }
  function messageNode(turn) {
    const li = document.createElement("li"), label3 = document.createElement("strong"), content = document.createElement("div");
    li.dataset.role = turn.role;
    label3.className = "assistant-who";
    label3.textContent = turn.role === "user" ? "\u0634\u0645\u0627" : turn.role === "panel" ? "\u0646\u062A\u06CC\u062C\u0647\u0654 \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062F\u0631 \u067E\u0646\u0644" : "\u062F\u0633\u062A\u06CC\u0627\u0631";
    content.className = "assistant-body";
    if (turn.role === "assistant") formatReply(content, turn.content);
    else {
      const paragraph = document.createElement("p");
      paragraph.dir = "auto";
      paragraph.textContent = turn.content;
      content.append(paragraph);
    }
    li.append(label3, content);
    return li;
  }
  function display(turn) {
    const li = messageNode(turn);
    transcript.append(li);
    if (turn.role === "assistant" && li.offsetHeight > transcript.clientHeight * 0.92) {
      const offset = li.getBoundingClientRect().top - transcript.getBoundingClientRect().top + transcript.scrollTop;
      transcript.scrollTop = Math.max(0, offset - 8);
    } else transcript.scrollTop = transcript.scrollHeight;
  }
  function clearDiscovery() {
    discoveryGeneration++;
    discoveryRequest?.abort();
    discoveryRequest = null;
    if (discoveryTimer !== void 0) {
      clearTimeout(discoveryTimer);
      discoveryTimer = void 0;
    }
    modelList.replaceChildren();
    catalog.hidden = true;
    modelStatus.textContent = "";
  }
  function canDiscover() {
    const address = base.value.trim(), value = key.value.trim();
    return active === "settings" && active === view() && settingsReady && location.protocol === "https:" && address.startsWith("https://") && base.validity.valid && (value.length >= 8 || !value && configured && address === savedBase);
  }
  async function loadModels() {
    if (!canDiscover() || busy) return;
    const generation2 = discoveryGeneration, controller = new AbortController();
    discoveryRequest = controller;
    const isCurrent = () => generation2 === discoveryGeneration && active === "settings" && active === view();
    const address = base.value.trim(), api_key = key.value.trim();
    modelStatus.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0641\u0647\u0631\u0633\u062A \u0645\u062F\u0644\u200C\u0647\u0627\u2026";
    update();
    try {
      const result = await api2(
        "models",
        controller.signal,
        { base_url: address, ...api_key ? { api_key } : {} }
      );
      if (!isCurrent()) return;
      if (!result.models.length) {
        modelStatus.textContent = "\u0633\u0631\u0648\u06CC\u0633 \u0645\u062F\u0644\u06CC \u062F\u0631 \u0641\u0647\u0631\u0633\u062A \u0628\u0631\u0646\u06AF\u0631\u062F\u0627\u0646\u062F. \u0634\u0646\u0627\u0633\u0647 \u0631\u0627 \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646.";
        return;
      }
      const hint = new Option("\u06CC\u06A9 \u0645\u062F\u0644 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646", "");
      hint.disabled = true;
      modelList.replaceChildren(hint, ...result.models.map((id) => new Option(id, id)));
      modelList.value = result.models.includes(model.value) ? model.value : "";
      catalog.hidden = false;
      modelStatus.textContent = result.truncated ? "\u0628\u062E\u0634\u06CC \u0627\u0632 \u0645\u062F\u0644\u200C\u0647\u0627 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0634\u062F\u0647. \u0627\u06AF\u0631 \u0645\u062F\u0644\u062A \u062F\u0631 \u0641\u0647\u0631\u0633\u062A \u0646\u06CC\u0633\u062A\u060C \u0634\u0646\u0627\u0633\u0647 \u0631\u0627 \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646." : result.models.length.toLocaleString("fa-IR") + " \u0645\u062F\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F.";
    } catch (error) {
      if (!isCurrent()) return;
      const code = error instanceof Error ? error.message : "";
      modelStatus.textContent = code === "provider_key_or_access" ? "\u0633\u0631\u0648\u06CC\u0633 \u06A9\u0644\u06CC\u062F \u0631\u0627 \u0628\u0631\u0627\u06CC \u062E\u0648\u0627\u0646\u062F\u0646 \u0641\u0647\u0631\u0633\u062A \u0642\u0628\u0648\u0644 \u0646\u06A9\u0631\u062F. \u06A9\u0644\u06CC\u062F \u0648 \u0622\u062F\u0631\u0633 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646." : code === "429" ? "\u0633\u0642\u0641 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0633\u0631\u0648\u06CC\u0633 \u067E\u0631 \u0634\u062F\u0647. \u06A9\u0645\u06CC \u0628\u0639\u062F \u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u06A9\u0646." : code === "invalid_provider_base_url" || code === "public_outbound_target_required" ? "\u0628\u0631\u0627\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0645\u062F\u0644\u200C\u0647\u0627 \u0622\u062F\u0631\u0633 \u0639\u0645\u0648\u0645\u06CC HTTPS \u062A\u0627 /v1 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646." : "\u0641\u0647\u0631\u0633\u062A \u0645\u062F\u0644\u200C\u0647\u0627 \u0627\u0632 \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u0634\u0646\u0627\u0633\u0647 \u0631\u0627 \u0645\u06CC\u200C\u062A\u0648\u0646\u06CC \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC.";
    } finally {
      if (isCurrent()) {
        discoveryRequest = null;
        update();
      }
    }
  }
  function queueModels() {
    clearDiscovery();
    if (canDiscover()) discoveryTimer = window.setTimeout(() => {
      discoveryTimer = void 0;
      void loadModels();
    }, 350);
    update();
  }
  function clear() {
    generation++;
    request?.abort();
    request = null;
    busy = false;
    configured = false;
    settingsReady = false;
    pending = null;
    history = [];
    lastPanelResult = "";
    clearDiscovery();
    savedBase = "";
    key.value = message2.value = "";
    details.textContent = "";
    preview.hidden = true;
    historyBefore = null;
    older.hidden = true;
    transcript.replaceChildren();
    model.value = base.value = "";
    mode.value = "chat_completions";
    settingsStatus.textContent = chatStatus.textContent = "";
    controls(part("settings-form"), true);
    controls(part("chat-form"), true);
    controls(preview, true);
    active = null;
  }
  function update() {
    controls(part("settings-form"), busy || !settingsReady);
    part("test").disabled = busy || !configured;
    part("clear").disabled = busy || !configured;
    part("reload-models").disabled = busy || !!discoveryRequest || !canDiscover();
    controls(part("chat-form"), busy || !configured || !!pending);
    controls(preview, busy || !pending);
    older.disabled = busy || !!pending;
    part("setup-link").hidden = configured;
  }
  function current(turn) {
    return generation === turn && active === view() && location.protocol === "https:";
  }
  async function run(path4, body, status2, done, failed) {
    if (busy || !active || active !== view() || location.protocol !== "https:") return;
    const turn = generation, controller = new AbortController();
    request = controller;
    busy = true;
    status2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062C\u0627\u0645\u2026";
    update();
    try {
      const result = await api2(path4, controller.signal, body);
      if (!current(turn)) return;
      status2.textContent = "";
      done(result);
    } catch (error) {
      if (!current(turn)) return;
      const code = error instanceof Error ? error.message : "";
      status2.textContent = tunnelErrors[code] || (code === "provider_key_or_access" ? "\u06A9\u0644\u06CC\u062F API \u06CC\u0627 \u0645\u062C\u0648\u0632 \u0645\u062F\u0644 \u062F\u0631 \u0633\u0631\u0648\u06CC\u0633 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646." : code === "provider_endpoint_or_model" ? "\u0627\u06CC\u0646 \u0645\u062F\u0644 \u06CC\u0627 \u0646\u0648\u0639 API \u062F\u0631 \u0622\u062F\u0631\u0633 \u062A\u0646\u0638\u06CC\u0645\u200C\u0634\u062F\u0647 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." : code === "provider_new_key_required" ? "\u0628\u0631\u0627\u06CC \u0622\u062F\u0631\u0633 \u062C\u062F\u06CC\u062F\u060C \u06A9\u0644\u06CC\u062F \u0647\u0645\u0627\u0646 \u0633\u0631\u0648\u06CC\u0633 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646." : code === "invalid_provider_base_url" || code === "public_outbound_target_required" ? "\u0622\u062F\u0631\u0633 \u0639\u0645\u0648\u0645\u06CC HTTPS \u0631\u0627 \u062A\u0627 /v1 \u0648\u0627\u0631\u062F \u06A9\u0646\u061B \u0646\u0634\u0627\u0646\u06CC \u062F\u0627\u062E\u0644\u06CC \u067E\u0630\u06CC\u0631\u0641\u062A\u0647 \u0646\u06CC\u0633\u062A." : code === "outbound_dns_unavailable" ? "\u062F\u0627\u0645\u0646\u0647\u0654 API \u0627\u0632 \u0633\u0631\u0648\u0631 \u067E\u0646\u0644 \u0642\u0627\u0628\u0644 \u067E\u06CC\u062F\u0627 \u06A9\u0631\u062F\u0646 \u0646\u06CC\u0633\u062A." : code === "provider_incomplete_response" ? "\u067E\u0627\u0633\u062E \u0645\u062F\u0644 \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F. \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0648\u062A\u0627\u0647\u200C\u062A\u0631\u06CC \u0631\u0627 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646." : code === "provider_refused" ? "\u0645\u062F\u0644 \u0628\u0647 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u067E\u0627\u0633\u062E \u0646\u062F\u0627\u062F\u061B \u0647\u06CC\u0686 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F." : code === "sensitive_chat_content" ? "\u06A9\u0644\u06CC\u062F\u060C \u0631\u0645\u0632\u060C \u0646\u0634\u0627\u0646\u06CC \u062E\u0635\u0648\u0635\u06CC \u06CC\u0627 \u0644\u06CC\u0646\u06A9 \u0627\u062A\u0635\u0627\u0644 \u0631\u0627 \u062F\u0631 \u06AF\u0641\u062A\u06AF\u0648 \u0648\u0627\u0631\u062F \u0646\u06A9\u0646." : code === "429" ? "\u0633\u0647\u0645\u06CC\u0647 \u06CC\u0627 \u0633\u0642\u0641 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0633\u0631\u0648\u06CC\u0633 \u067E\u0631 \u0634\u062F\u0647. \u06A9\u0645\u06CC \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646." : code === "403" ? "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631 \u06CC\u0627 \u0646\u0634\u0633\u062A HTTPS \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." : code === "409" ? "\u0648\u0636\u0639\u06CC\u062A \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u06CC\u0627 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062F\u06CC\u06AF\u0631 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F. \u0627\u062A\u0635\u0627\u0644 \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.");
      failed?.(code);
    } finally {
      if (current(turn)) {
        request = null;
        busy = false;
        update();
      }
    }
  }
  function settings(value) {
    settingsReady = true;
    configured = value.configured === true;
    model.value = value.model;
    base.value = value.base_url;
    mode.value = value.api_mode;
    savedBase = value.base_url;
    if (active === "settings") queueModels();
    settingsStatus.textContent = configured ? "\u0627\u062A\u0635\u0627\u0644 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A. \u06A9\u0644\u06CC\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F." : "\u0627\u062A\u0635\u0627\u0644 \u0645\u062F\u0644 \u0647\u0646\u0648\u0632 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647.";
    if (!configured) chatStatus.textContent = "\u0628\u0631\u0627\u06CC \u06AF\u0641\u062A\u06AF\u0648\u060C \u0627\u0648\u0644 \u0627\u062A\u0635\u0627\u0644 \u0645\u062F\u0644 \u0631\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062B\u0628\u062A \u06A9\u0646.";
  }
  function showHistory(saved, prepend = false) {
    const previousHeight = transcript.scrollHeight, previousTop = transcript.scrollTop;
    const batch = document.createDocumentFragment();
    for (const entry of saved.entries) {
      const recorded = Number.isFinite(entry.created) ? new Date(entry.created * 1e3) : null;
      const user = messageNode({ role: "user", content: entry.message });
      if (recorded && Number.isFinite(+recorded)) {
        const time = document.createElement("time");
        time.dateTime = recorded.toISOString();
        time.className = "assistant-history-time";
        time.textContent = recorded.toLocaleString("fa-IR");
        user.insertBefore(time, user.lastChild);
      }
      batch.append(user, messageNode({ role: "assistant", content: entry.reply }));
    }
    if (prepend) transcript.prepend(batch);
    else transcript.append(batch);
    transcript.scrollTop = prepend ? previousTop + transcript.scrollHeight - previousHeight : transcript.scrollHeight;
    historyBefore = saved.before;
    older.hidden = historyBefore === null;
  }
  older.onclick = () => {
    if (historyBefore === null || pending) return;
    void run("history", { before: historyBefore }, chatStatus, (result) => showHistory(result, true));
  };
  function onPage() {
    const next = view();
    if (next === active) return;
    clear();
    active = next;
    if (!active) return;
    if (location.protocol !== "https:") {
      (active === "settings" ? settingsStatus : chatStatus).textContent = "\u062F\u0633\u062A\u06CC\u0627\u0631 \u0641\u0642\u0637 \u0631\u0648\u06CC HTTPS \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.";
      return;
    }
    if (active === "settings") {
      void run("settings", void 0, settingsStatus, settings);
    } else {
      void run("history", void 0, chatStatus, (result) => {
        if (result.settings) settings(result.settings);
        showHistory(result);
      }, () => {
        queueMicrotask(() => {
          if (active === "assistant" && view() === "assistant")
            void run("settings", void 0, chatStatus, (result) => {
              settings(result);
              if (configured) chatStatus.textContent = "\u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0628\u0627\u0632 \u0646\u0634\u062F. \u0647\u0646\u0648\u0632 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC \u067E\u06CC\u0627\u0645 \u062C\u062F\u06CC\u062F \u0628\u0641\u0631\u0633\u062A\u06CC.";
            });
        });
      });
    }
  }
  function saveSettings(body, label3) {
    void run("settings", body, settingsStatus, (result) => {
      settings(result);
      settingsStatus.textContent = label3;
    });
  }
  part("settings-form").onsubmit = (event) => {
    event.preventDefault();
    clearDiscovery();
    const api_key = key.value.trim();
    key.value = "";
    saveSettings({ action: "save", model: model.value.trim(), base_url: base.value.trim(), api_mode: mode.value, ...api_key ? { api_key } : {} }, "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.");
  };
  base.addEventListener("input", () => {
    key.value = "";
    queueModels();
  });
  key.addEventListener("input", (event) => {
    if (event.inputType === "insertFromPaste" || !event.isTrusted) {
      queueModels();
      return;
    }
    clearDiscovery();
    update();
  });
  key.addEventListener("change", () => {
    if (!discoveryRequest) queueModels();
  });
  part("reload-models").onclick = () => {
    clearDiscovery();
    void loadModels();
  };
  modelList.onchange = () => {
    if (modelList.value) model.value = modelList.value;
  };
  model.oninput = () => {
    modelList.value = Array.from(modelList.options).some((option) => option.value === model.value) ? model.value : "";
  };
  part("test").onclick = () => void run("test", {}, settingsStatus, (result) => {
    settingsStatus.textContent = result.ok ? "\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633 \u0645\u062F\u0644 \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A." : "\u0627\u062A\u0635\u0627\u0644 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F.";
  });
  part("clear").onclick = () => {
    if (!confirm("\u06A9\u0644\u06CC\u062F \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647\u0654 \u0633\u0631\u0648\u06CC\u0633 \u0645\u062F\u0644 \u062D\u0630\u0641 \u0634\u0648\u062F\u061F")) return;
    clearDiscovery();
    key.value = "";
    saveSettings({ action: "clear" }, "\u06A9\u0644\u06CC\u062F \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u062D\u0630\u0641 \u0634\u062F.");
  };
  part("chat-form").onsubmit = (event) => {
    event.preventDefault();
    if (!configured || pending || busy || active !== "assistant") return;
    const content = message2.value.trim();
    if (!content) return;
    const links = [...content.matchAll(/(?:vless|vmess|trojan):\/\/[^\s]+/gi)];
    if (links.length) {
      const link = links[0][0], target = content.replace(link, "").trim().replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
      if (links.length !== 1 || !/^(?:روی\s+)?(?:core|local|کور|سرور\s+مرکزی)(?:\s+(?:ست|ثبت|اضافه)\s+کن)?[.!؟]?$/i.test(target)) {
        chatStatus.textContent = "\u0628\u0631\u0627\u06CC \u062B\u0628\u062A \u062E\u0635\u0648\u0635\u06CC\u060C \u06CC\u06A9 \u0644\u06CC\u0646\u06A9 \u0648 \u0645\u0642\u0635\u062F \u062F\u0642\u06CC\u0642 \xAB\u0631\u0648\u06CC Core \u0633\u062A \u06A9\u0646\xBB \u0631\u0627 \u062F\u0631 \u0647\u0645\u0627\u0646 \u067E\u06CC\u0627\u0645 \u0628\u0641\u0631\u0633\u062A. \u0646\u0648\u062F \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.";
        return;
      }
      const id = "outbound-" + crypto.randomUUID().slice(0, 8);
      message2.value = "";
      void run("outbound", { id, link, server_id: "local" }, chatStatus, (result) => showProposal(result.proposal));
      return;
    }
    if (content.length > 1600) {
      chatStatus.textContent = "\u0645\u062A\u0646 \u06AF\u0641\u062A\u06AF\u0648 \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F1\u06F6\u06F0\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0628\u0627\u0634\u062F.";
      return;
    }
    if (secret.test(content)) {
      chatStatus.textContent = "\u06A9\u0644\u06CC\u062F\u060C \u062A\u0648\u06A9\u0646 \u06CC\u0627 \u0644\u06CC\u0646\u06A9 \u0627\u062A\u0635\u0627\u0644 \u0631\u0627 \u062F\u0631 \u06AF\u0641\u062A\u06AF\u0648 \u0648\u0627\u0631\u062F \u0646\u06A9\u0646.";
      return;
    }
    if (lastPanelResult && resultQuery.test(content)) {
      message2.value = "";
      chatStatus.textContent = "";
      display({ role: "user", content });
      display({ role: "panel", content: lastPanelResult });
      return;
    }
    message2.value = "";
    void run("chat", { message: content, history }, chatStatus, (result) => {
      const response = [{ role: "user", content }, { role: "assistant", content: result.reply }];
      response.forEach(display);
      history = [...history, ...response].slice(-8).map((turn) => ({ ...turn, content: turn.content.slice(0, 1200) }));
      if (result.proposal) showProposal(result.proposal);
      if (result.history_saved === false) chatStatus.textContent = "\u067E\u0627\u0633\u062E \u0631\u0633\u06CC\u062F\u060C \u0648\u0644\u06CC \u062F\u0631 \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0646\u0634\u062F.";
    }, () => {
      message2.value = content;
    });
  };
  function showProposal(proposal) {
    lastPanelResult = "";
    pending = proposal;
    preview.hidden = false;
    const isDelete = proposal.operation === "tunnel.delete", isRebuild = proposal.operation === "tunnel.rebuild";
    part("preview-title").textContent = isDelete ? "\u062D\u0630\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u062A\u0648\u0646\u0644" : isRebuild ? "\u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u062A\u0648\u0646\u0644 \u0628\u0627 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0641\u0639\u0644\u06CC" : "\u062A\u063A\u06CC\u06CC\u0631 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC";
    part("preview-warning").textContent = isDelete ? "\u062D\u0630\u0641 \u062F\u0627\u0626\u0645\u06CC \u0627\u0633\u062A \u0648 \u0628\u0627 \u062A\u0623\u06CC\u06CC\u062F\u060C \u062A\u0648\u0646\u0644 \u062F\u0648\u0628\u0627\u0631\u0647 \u0633\u0627\u062E\u062A\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F. \u0647\u0631 \u062F\u0648 \u0646\u0648\u062F \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646." : isRebuild ? "\u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u0628\u0627 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0645\u06CC\u200C\u0634\u0648\u0646\u062F\u061B \u0627\u062A\u0635\u0627\u0644 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0645\u0648\u0642\u062A\u0627\u064B \u0642\u0637\u0639 \u0634\u0648\u062F." : "\u062C\u0632\u0626\u06CC\u0627\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646. \u0627\u062F\u0627\u0645\u0647 \u0641\u0642\u0637 \u0628\u0627 \u062F\u06A9\u0645\u0647\u0654 \xAB\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u062C\u0631\u0627\xBB \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.";
    part("apply").textContent = isDelete ? "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u062D\u0630\u0641" : isRebuild ? "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0628\u0627\u0632\u0633\u0627\u0632\u06CC" : "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u062C\u0631\u0627";
    details.textContent = proposal.operation + "\n" + JSON.stringify(proposal.parameters, null, 2);
    const expiry = new Date(proposal.expires_at * 1e3);
    part("expires").textContent = Number.isFinite(+expiry) ? "\u0645\u0647\u0644\u062A \u062A\u0623\u06CC\u06CC\u062F: " + expiry.toLocaleTimeString("fa-IR") : "";
    preview.scrollIntoView({ block: "nearest" });
  }
  function resolve(action3) {
    const proposal = pending;
    if (!proposal || busy || active !== "assistant") return;
    const closePreview = () => {
      pending = null;
      preview.hidden = true;
      details.textContent = "";
    };
    const id = typeof proposal.parameters.id === "string" ? " (" + proposal.parameters.id + ")" : "";
    const operation = proposal.operation === "tunnel.rebuild" ? "\u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u062A\u0648\u0646\u0644" : proposal.operation === "tunnel.delete" ? "\u062D\u0630\u0641 \u062A\u0648\u0646\u0644" : "\u0639\u0645\u0644\u06CC\u0627\u062A";
    const report = (content) => {
      lastPanelResult = operation + id + ": " + content;
      chatStatus.textContent = "";
      display({ role: "panel", content: lastPanelResult });
    };
    if (action3 === "apply" && proposal.expires_at <= Date.now() / 1e3) {
      closePreview();
      report("\u0645\u0647\u0644\u062A \u062A\u0623\u06CC\u06CC\u062F \u062A\u0645\u0627\u0645 \u0634\u062F\u061B \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u06AF\u06CC\u0631.");
      update();
      return;
    }
    void run(action3, { id: proposal.id }, chatStatus, (result) => {
      closePreview();
      report(action3 === "cancel" ? result.ok ? "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0631\u062F \u0634\u062F \u0648 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F." : "\u0631\u062F \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F." : result.state === "applied" ? proposal.operation === "tunnel.rebuild" ? "\u067E\u0646\u0644 \u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u06A9\u0631\u062F. \u0648\u0636\u0639\u06CC\u062A \u0627\u062A\u0635\u0627\u0644 \u0631\u0627 \u062F\u0631 \u0628\u062E\u0634 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646." : "\u067E\u0646\u0644 \u0627\u062C\u0631\u0627\u06CC \u0639\u0645\u0644\u06CC\u0627\u062A \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u06A9\u0631\u062F." : "\u0646\u062A\u06CC\u062C\u0647\u0654 \u0627\u062C\u0631\u0627 \u0642\u0637\u0639\u06CC \u0646\u06CC\u0633\u062A. \u0642\u0628\u0644 \u0627\u0632 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0648\u0636\u0639\u06CC\u062A \u067E\u0646\u0644 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.");
    }, (code) => {
      if ((code === "tunnel_change_busy" || code === "execution_busy") && proposal.expires_at > Date.now() / 1e3) {
        lastPanelResult = operation + id + ": \u0647\u0646\u0648\u0632 \u0627\u062C\u0631\u0627 \u0646\u0634\u062F\u0647. \u067E\u0646\u0644 \u0645\u0634\u063A\u0648\u0644 \u0627\u0633\u062A\u061B \u0627\u0632 \u0647\u0645\u06CC\u0646 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646.";
        chatStatus.textContent = lastPanelResult;
        return;
      }
      closePreview();
      report(tunnelErrors[code] || (action3 === "apply" ? "\u067E\u0627\u0633\u062E \u0642\u0637\u0639\u06CC \u0627\u0632 \u067E\u0646\u0644 \u0646\u0631\u0633\u06CC\u062F. \u0642\u0628\u0644 \u0627\u0632 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0648\u0636\u0639\u06CC\u062A \u067E\u0646\u0644 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646." : "\u067E\u0646\u0644 \u0631\u062F \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0646\u06A9\u0631\u062F."));
    });
    chatStatus.textContent = action3 === "apply" ? "\u062A\u0623\u06CC\u06CC\u062F \u0627\u0631\u0633\u0627\u0644 \u0634\u062F\u061B \u0645\u0646\u062A\u0638\u0631 \u067E\u0627\u0633\u062E \u067E\u0646\u0644\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u0631\u062F \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u2026";
  }
  part("apply").onclick = () => resolve("apply");
  part("cancel").onclick = () => resolve("cancel");
  window.addEventListener("pagehide", clear);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) onPage();
  });
  return { onPage, clear };
}

// web/src/panel/github.ts
var backhaulUpgradeNotice = "\u0646\u0633\u062E\u0647\u0654 \u0645\u0648\u062C\u0648\u062F Backhaul \u062D\u0641\u0638 \u0634\u062F. \u0628\u0631\u0627\u06CC \u0627\u0631\u062A\u0642\u0627\u06CC \u0622\u0646\u060C \u0627\u0628\u062A\u062F\u0627 \u0645\u0627\u0644\u06A9\u06CC\u062A \u0633\u0631\u0648\u06CC\u0633 \u0648 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.";
var legacyBackhaulErrorPrefix = "RuntimeError: Backhaul upgrade skipped: existing runtime preserved.\n";
function hasLegacyBackhaulNotice(data) {
  return data.error?.startsWith(legacyBackhaulErrorPrefix) === true;
}
function messageFrom2(error) {
  return error instanceof Error ? error.message : String(error);
}
function element2(selector) {
  return document.querySelector(selector);
}
function safeGithubUrl(value, fallback) {
  const url = String(value || "");
  return url.startsWith("https://github.com/") ? url : fallback;
}
function createGithubFeatures({ state: state2, api: api2, page: page2, panelVersion: panelVersion2, refreshAll: refreshAll2, renderServers: renderServers2 }) {
  async function readGithubUpdate() {
    const data = await api2("/api/v1/updates");
    if (state2.role !== "admin" || data.backhaul_upgrade_skipped !== void 0 || data.state === "installing") return data;
    try {
      const response = await fetch("/", { cache: "no-store" });
      if (response.ok && response.headers.get("Content-Type")?.startsWith("text/html")) {
        const html = await response.text();
        data.backhaul_upgrade_skipped = html.startsWith("<!-- tunnelmgr:backhaul-upgrade-skipped -->\n") || hasLegacyBackhaulNotice(data);
      }
    } catch {
    }
    return data;
  }
  function renderGithubUpdate2(data) {
    const legacyNotice = hasLegacyBackhaulNotice(data);
    data = {
      ...data,
      error: legacyNotice ? data.error?.slice(legacyBackhaulErrorPrefix.length) : data.error,
      backhaul_upgrade_skipped: data.backhaul_upgrade_skipped ?? (legacyNotice || state2.panelUpdateStatus?.backhaul_upgrade_skipped)
    };
    state2.panelUpdateStatus = data;
    const pill = element2("#githubUpdateState");
    const message2 = element2("#githubUpdateMessage");
    const button5 = element2("#githubUpdateButton");
    const notice = element2("#panelUpdateNotice");
    const noticeText = element2("#panelUpdateNoticeText");
    if (!pill || !message2 || !button5 || !notice || !noticeText) return;
    button5.hidden = false;
    button5.disabled = data.state === "installing";
    button5.textContent = data.update_available ? "\u0646\u0635\u0628 \u0646\u0633\u062E\u0647\u0654 \u062C\u062F\u06CC\u062F \u0631\u0648\u06CC \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC" : "\u0628\u0631\u0631\u0633\u06CC \u0648 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC";
    if (data.state === "available") {
      pill.className = "pill warn";
      pill.textContent = "\u0646\u0633\u062E\u0647\u0654 \u062C\u062F\u06CC\u062F \u0645\u0648\u062C\u0648\u062F \u0627\u0633\u062A";
      message2.textContent = `\u0646\u0633\u062E\u0647\u0654 \u0641\u0639\u0644\u06CC ${data.current_version || ""} \xB7 \u0646\u0633\u062E\u0647\u0654 GitHub ${data.latest_version || ""}`;
    } else if (data.state === "installing") {
      pill.className = "pill warn";
      pill.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628";
      message2.textContent = "\u067E\u0646\u0644 \u067E\u0633 \u0627\u0632 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u062F\u0648\u0628\u0627\u0631\u0647 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.";
    } else if (data.state === "error") {
      pill.className = "pill down";
      pill.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0646\u0627\u0645\u0648\u0641\u0642";
      message2.textContent = data.error || "\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 GitHub \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
    } else if (data.state === "current" || data.state === "updated") {
      pill.className = data.backhaul_upgrade_skipped ? "pill warn" : "pill up";
      pill.textContent = data.backhaul_upgrade_skipped ? "\u067E\u0646\u0644 \u0628\u0647\u200C\u0631\u0648\u0632 \u0627\u0633\u062A" : "\u0628\u0647\u200C\u0631\u0648\u0632";
      message2.textContent = `\u0646\u0633\u062E\u0647\u0654 ${data.current_version || ""} \u0646\u0635\u0628 \u0627\u0633\u062A.`;
    } else {
      pill.className = "pill";
      pill.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC";
      message2.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0646\u0633\u062E\u0647\u0654 GitHub \u062F\u0631 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.";
    }
    const available = state2.role === "admin" && data.update_available === true && data.state === "available";
    const showBackhaulNotice = state2.role === "admin" && data.backhaul_upgrade_skipped && data.state !== "installing";
    notice.hidden = !available && !showBackhaulNotice;
    const noticeButton = element2("#panelUpdateNoticeButton");
    if (noticeButton) noticeButton.hidden = !available;
    if (showBackhaulNotice) message2.textContent += ` ${backhaulUpgradeNotice}`;
    if (available) noticeText.textContent = `\u0646\u0633\u062E\u0647\u0654 ${data.latest_version} \u0627\u0632 GitHub \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A\u061B \u0646\u0633\u062E\u0647\u0654 \u0641\u0639\u0644\u06CC \u067E\u0646\u0644 ${data.current_version} \u0627\u0633\u062A.${showBackhaulNotice ? ` ${backhaulUpgradeNotice}` : ""}`;
    else if (showBackhaulNotice) noticeText.textContent = backhaulUpgradeNotice;
    if (state2.page === "servers" && data.state !== "checking" && data.state !== "installing") renderServers2();
  }
  async function loadGithubUpdate2() {
    try {
      renderGithubUpdate2(await readGithubUpdate());
    } catch (error) {
      renderGithubUpdate2({ state: "error", current_version: panelVersion2(), update_available: false, error: messageFrom2(error) });
    }
  }
  function renderGithubSidebar(data) {
    const stars = element2("#githubStarCount");
    const count = element2("#githubGoalCount");
    const status2 = element2("#githubSidebarStatus");
    const list = element2("#githubGoalsList");
    const connect = element2("#githubConnectButton");
    const toggle = element2("#githubGoalsToggle");
    if (!stars || !count || !status2 || !list || !connect || !toggle) return;
    if (!data.configured) {
      stars.textContent = "\u2014";
      count.textContent = "\u2014";
      status2.textContent = state2.role === "admin" ? "\u0628\u0631\u0627\u06CC \u062F\u06CC\u062F\u0646 \u0622\u0645\u0627\u0631\u060C GitHub \u0631\u0627 \u0627\u0632 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0648\u0635\u0644 \u06A9\u0646." : "\u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 GitHub \u0627\u0632 \u0645\u062F\u06CC\u0631 \u067E\u0646\u0644 \u06A9\u0645\u06A9 \u0628\u06AF\u06CC\u0631.";
      connect.hidden = state2.role !== "admin";
      list.innerHTML = "";
      toggle.setAttribute("aria-expanded", "false");
      return;
    }
    connect.hidden = true;
    if (data.error) {
      stars.textContent = "\u2014";
      count.textContent = "\u2014";
      status2.textContent = data.error;
      list.innerHTML = "";
      return;
    }
    const goalCount = Number(data.goal_count ?? data.goals?.length ?? 0);
    stars.textContent = Number(data.stars || 0).toLocaleString("fa-IR");
    count.textContent = goalCount.toLocaleString("fa-IR");
    status2.textContent = `${goalCount.toLocaleString("fa-IR")} \u0647\u062F\u0641 \u0628\u0627\u0632 \xB7 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0647\u0631 \u06F5 \u062F\u0642\u06CC\u0642\u0647`;
    const goals = Array.isArray(data.goals) ? data.goals : [];
    list.innerHTML = goals.length ? goals.slice(0, 5).map((goal) => {
      const url = safeGithubUrl(goal.url, "https://github.com/soheil819/avameshsystem/milestones");
      const progress = Number(goal.closed_issues || 0) + Number(goal.open_issues || 0);
      const due = goal.due_on ? ` \xB7 \u0645\u0648\u0639\u062F ${escapeHtml(String(goal.due_on).slice(0, 10))}` : "";
      return `<a class="gh-goal" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(goal.title || "\u0647\u062F\u0641 \u0628\u062F\u0648\u0646 \u0639\u0646\u0648\u0627\u0646")}<small>${Number(goal.closed_issues || 0)} \u0627\u0632 ${progress} \u0645\u0648\u0631\u062F \u062A\u06A9\u0645\u06CC\u0644\u200C\u0634\u062F\u0647${due}</small></a>`;
    }).join("") : '<div class="gh-goals-empty">\u0647\u062F\u0641 \u0628\u0627\u0632\u06CC \u0628\u0631\u0627\u06CC \u0645\u062E\u0632\u0646 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>';
    list.insertAdjacentHTML("beforeend", '<a class="gh-goal" href="https://github.com/soheil819/avameshsystem/milestones" target="_blank" rel="noopener noreferrer">\u0645\u0634\u0627\u0647\u062F\u0647\u0654 \u0647\u0645\u0647\u0654 \u0647\u062F\u0641\u200C\u0647\u0627 \u062F\u0631 GitHub</a>');
  }
  async function loadGithubSidebar2() {
    try {
      renderGithubSidebar(await api2("/api/v1/github/overview"));
    } catch {
      const status2 = element2("#githubSidebarStatus");
      const stars = element2("#githubStarCount");
      const count = element2("#githubGoalCount");
      if (status2) status2.textContent = "\u0627\u062A\u0635\u0627\u0644 GitHub \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A";
      if (stars) stars.textContent = "\u2014";
      if (count) count.textContent = "\u2014";
    }
  }
  async function loadGithubSettings2() {
    const pill = element2("#githubSettingsState");
    const message2 = element2("#githubSettingsMessage");
    const disconnect = element2("#githubSettingsDisconnect");
    if (!pill || !message2 || !disconnect) return;
    try {
      const data = await api2("/api/v1/settings/github");
      pill.className = data.configured ? "pill up" : "pill warn";
      pill.textContent = data.configured ? "\u0645\u062A\u0635\u0644 \xB7 \u062A\u0648\u06A9\u0646 \u0631\u0645\u0632\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647" : "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u062A\u0635\u0627\u0644";
      disconnect.hidden = !data.configured;
      message2.textContent = data.configured ? "\u062A\u0648\u06A9\u0646 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u0647 \u0648 \u062F\u0631 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F." : "\u062A\u0648\u06A9\u0646 Fine-grained \u0647\u0645\u06CC\u0646 \u0645\u062E\u0632\u0646 \u0631\u0627 \u0628\u0627 Metadata\u060C Contents \u0648 Issues \u0641\u0642\u0637\u200C\u062E\u0648\u0627\u0646\u062F\u0646\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646.";
    } catch (error) {
      pill.className = "pill down";
      pill.textContent = "\u0648\u0636\u0639\u06CC\u062A \u0646\u0627\u0645\u0634\u062E\u0635";
      message2.textContent = messageFrom2(error);
    }
  }
  async function checkPanelGithubUpdate2() {
    const beforeResponse = await readGithubUpdate();
    if (beforeResponse.backhaul_upgrade_skipped || hasLegacyBackhaulNotice(beforeResponse)) renderGithubUpdate2(beforeResponse);
    const before = Number(beforeResponse.checked_at) || 0;
    await api2("/api/v1/updates", { method: "POST", body: JSON.stringify({ action: "check" }) });
    let data = null;
    for (let index = 0; index < 45; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1e3));
      data = await readGithubUpdate();
      if ((Number(data.checked_at) || 0) > before || data.state === "error") break;
    }
    if (!data || !data.checked_at || Number(data.checked_at) <= before && data.state !== "error") {
      throw new Error("\u0628\u0631\u0631\u0633\u06CC GitHub \u0647\u0646\u0648\u0632 \u062A\u0645\u0627\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u06A9\u0645\u06CC \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646.");
    }
    renderGithubUpdate2(data);
    return data;
  }
  async function runPanelUpdate2() {
    if (state2.role !== "admin") return;
    const buttons = () => [
      element2("#githubUpdateButton"),
      ...document.querySelectorAll('[data-panel-action="update"]')
    ].filter((button5) => button5 !== null);
    let installing = false;
    buttons().forEach((button5) => {
      button5.disabled = true;
      button5.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC GitHub\u2026";
    });
    try {
      renderGithubUpdate2({ state: "checking", current_version: panelVersion2(), update_available: false });
      const data = await checkPanelGithubUpdate2();
      if (data.state === "error") throw new Error(data.error || "\u0628\u0631\u0631\u0633\u06CC GitHub \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
      if (!data.update_available) {
        const output2 = element2("#globalError");
        if (output2) {
          output2.textContent = "\u067E\u0646\u0644 \u0628\u0647\u200C\u0631\u0648\u0632 \u0627\u0633\u062A\u061B \u0646\u0633\u062E\u0647\u0654 \u062C\u062F\u06CC\u062F\u06CC \u062F\u0631 GitHub \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.";
          setTimeout(() => {
            output2.textContent = "";
          }, 6e3);
        }
        return;
      }
      if (!window.confirm(`\u0646\u0633\u062E\u0647\u0654 ${data.latest_version} \u0627\u0632 GitHub \u0646\u0635\u0628 \u0634\u0648\u062F\u061F \u067E\u0646\u0644 \u0647\u0646\u06AF\u0627\u0645 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0628\u0631\u0627\u06CC \u0686\u0646\u062F \u0644\u062D\u0638\u0647 \u062F\u0648\u0628\u0627\u0631\u0647 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.`)) return;
      await api2("/api/v1/updates", { method: "POST", body: JSON.stringify({ action: "apply" }) });
      installing = true;
      renderGithubUpdate2({ ...data, state: "installing" });
      const output = element2("#globalError");
      if (output) output.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628 \u0646\u0633\u062E\u0647\u0654 \u062C\u062F\u06CC\u062F\u061B \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647 \u0648\u0636\u0639\u06CC\u062A \u0646\u0635\u0628 \u0631\u0627 \u062F\u0646\u0628\u0627\u0644 \u0645\u06CC\u200C\u06A9\u0646\u062F.";
      let sawTargetInstalling = false;
      for (let index = 0; index < 600; index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2e3));
        try {
          const status2 = await readGithubUpdate();
          renderGithubUpdate2(status2);
          if (status2.state === "updated") {
            installing = false;
            if (output) output.textContent = `avameshsystem ${status2.current_version} \u0646\u0635\u0628 \u0634\u062F.${state2.panelUpdateStatus?.backhaul_upgrade_skipped ? ` ${backhaulUpgradeNotice}` : ""}`;
            await refreshAll2();
            break;
          }
          if (status2.state === "error") {
            installing = false;
            throw new Error(state2.panelUpdateStatus?.error || "\u0646\u0635\u0628 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
          }
          if (status2.state === "installing" && status2.current_version === data.latest_version) sawTargetInstalling = true;
          if (sawTargetInstalling && status2.state !== "installing" && status2.current_version && status2.current_version !== data.latest_version) {
            installing = false;
            if (output) output.textContent = `\u0646\u0635\u0628 \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F. \u067E\u0646\u0644 \u0628\u0647 \u0646\u0633\u062E\u0647\u0654 ${status2.current_version} \u0628\u0627\u0632\u06AF\u0634\u062A.${state2.panelUpdateStatus?.backhaul_upgrade_skipped ? ` ${backhaulUpgradeNotice}` : ""}`;
            break;
          }
        } catch (error) {
          if (!(error instanceof TypeError)) throw error;
          if (output) output.textContent = "\u067E\u0646\u0644 \u0647\u0646\u06AF\u0627\u0645 \u0646\u0635\u0628 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u062F\u0631 \u062D\u0627\u0644 \u0627\u062A\u0635\u0627\u0644 \u062F\u0648\u0628\u0627\u0631\u0647\u2026";
        }
      }
      if (installing) throw new Error("\u0646\u0635\u0628 \u0647\u0646\u0648\u0632 \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627\u0633\u062A\u061B \u0648\u0636\u0639\u06CC\u062A \u0631\u0627 \u06A9\u0645\u06CC \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.");
    } catch (error) {
      const message2 = messageFrom2(error);
      renderGithubUpdate2({ state: "error", current_version: panelVersion2(), update_available: false, error: message2 });
      const output = element2("#globalError");
      if (output) output.textContent = state2.panelUpdateStatus?.backhaul_upgrade_skipped ? `${message2} ${backhaulUpgradeNotice}` : message2;
    } finally {
      buttons().forEach((button5) => {
        button5.disabled = installing;
        if (!installing) button5.textContent = state2.panelUpdateStatus?.update_available ? `\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644 \u0628\u0647 ${state2.panelUpdateStatus.latest_version}` : "\u0628\u0631\u0631\u0633\u06CC \u0648 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644";
      });
    }
  }
  element2("#githubGoalsToggle")?.addEventListener("click", () => {
    const list = element2("#githubGoalsList");
    const toggle = element2("#githubGoalsToggle");
    if (!list || !toggle) return;
    list.hidden = !list.hidden;
    toggle.setAttribute("aria-expanded", String(!list.hidden));
  });
  element2("#githubConnectButton")?.addEventListener("click", () => {
    page2("settings");
    setTimeout(() => element2("#githubSettingsCard")?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  });
  element2("#githubSettingsForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const token = String(new FormData(form).get("token") || "").trim();
    const button5 = element2("#githubSettingsSave");
    const message2 = element2("#githubSettingsMessage");
    const pill = element2("#githubSettingsState");
    const disconnect = element2("#githubSettingsDisconnect");
    if (!button5 || !message2 || !pill || !disconnect) return;
    if (!token) {
      message2.textContent = "\u062A\u0648\u06A9\u0646 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646.";
      return;
    }
    button5.disabled = true;
    button5.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC\u2026";
    message2.textContent = "\u062F\u0633\u062A\u0631\u0633\u06CC read-only \u0645\u062E\u0632\u0646 \u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u0627\u0633\u062A\u2026";
    try {
      const result = await api2("/api/v1/settings/github", { method: "POST", body: JSON.stringify({ action: "connect", token }) });
      form.elements.namedItem("token").value = "";
      pill.className = "pill up";
      pill.textContent = "\u0645\u062A\u0635\u0644 \xB7 \u062A\u0648\u06A9\u0646 \u0631\u0645\u0632\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647";
      disconnect.hidden = false;
      message2.textContent = "GitHub \u0648\u0635\u0644 \u0634\u062F\u061B \u0633\u062A\u0627\u0631\u0647\u200C\u0647\u0627 \u0648 Goal\u0647\u0627\u06CC \u0628\u0627\u0632 \u062F\u0631 \u067E\u0627\u06CC\u06CC\u0646 \u0645\u0646\u0648 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.";
      renderGithubSidebar(result);
    } catch (error) {
      pill.className = "pill down";
      pill.textContent = "\u0627\u062A\u0635\u0627\u0644 \u0646\u0627\u0645\u0648\u0641\u0642";
      message2.textContent = messageFrom2(error);
    } finally {
      button5.disabled = false;
      button5.textContent = "\u0627\u062A\u0635\u0627\u0644 \u0648 \u0630\u062E\u06CC\u0631\u0647\u0654 \u0627\u0645\u0646";
    }
  });
  element2("#githubSettingsDisconnect")?.addEventListener("click", async () => {
    const button5 = element2("#githubSettingsDisconnect");
    const pill = element2("#githubSettingsState");
    const message2 = element2("#githubSettingsMessage");
    const form = element2("#githubSettingsForm");
    if (!button5 || !pill || !message2 || !form) return;
    button5.disabled = true;
    try {
      const result = await api2("/api/v1/settings/github", { method: "POST", body: JSON.stringify({ action: "disconnect" }) });
      pill.className = "pill warn";
      pill.textContent = "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u062A\u0635\u0627\u0644";
      message2.textContent = "\u062A\u0648\u06A9\u0646 \u0627\u0632 \u067E\u0646\u0644 \u062D\u0630\u0641 \u0634\u062F.";
      button5.hidden = true;
      renderGithubSidebar(result);
      form.elements.namedItem("token").value = "";
    } catch (error) {
      message2.textContent = messageFrom2(error);
    } finally {
      button5.disabled = false;
    }
  });
  element2("#githubUpdateButton")?.addEventListener("click", () => void runPanelUpdate2());
  element2("#panelUpdateNoticeButton")?.addEventListener("click", () => void runPanelUpdate2());
  element2("#githubCheckButton")?.addEventListener("click", async (event) => {
    const button5 = event.currentTarget;
    button5.disabled = true;
    button5.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC\u2026";
    try {
      await checkPanelGithubUpdate2();
    } catch (error) {
      renderGithubUpdate2({ state: "error", current_version: panelVersion2(), update_available: false, error: messageFrom2(error) });
    } finally {
      button5.disabled = false;
      button5.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0627\u06A9\u0646\u0648\u0646";
    }
  });
  return { renderGithubUpdate: renderGithubUpdate2, loadGithubUpdate: loadGithubUpdate2, loadGithubSidebar: loadGithubSidebar2, loadGithubSettings: loadGithubSettings2, checkPanelGithubUpdate: checkPanelGithubUpdate2, runPanelUpdate: runPanelUpdate2 };
}

// web/src/panel/telegram-settings.ts
function messageFrom3(error) {
  return error instanceof Error ? error.message : String(error);
}
function element3(selector) {
  return document.querySelector(selector);
}
function createTelegramSettings(api2) {
  function renderStatus(data) {
    const pill = element3("#telegramSettingsState");
    if (!pill) return;
    if (!data.configured) {
      pill.className = "pill warn";
      pill.textContent = "\u0631\u0628\u0627\u062A \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647";
      return;
    }
    if (data.service_state !== "active") {
      pill.className = "pill down";
      pill.textContent = "\u0633\u0631\u0648\u06CC\u0633 \u0631\u0628\u0627\u062A \u0645\u062A\u0648\u0642\u0641 \u0627\u0633\u062A";
      return;
    }
    if (data.bot_state === "ready") {
      pill.className = "pill up";
      pill.textContent = "\u0631\u0628\u0627\u062A \u0641\u0639\u0627\u0644 \xB7 \u0622\u0645\u0627\u062F\u0647\u0654 \u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC";
    } else if (data.bot_state === "starting") {
      pill.className = "pill warn";
      pill.textContent = "\u0631\u0628\u0627\u062A \u062F\u0631 \u062D\u0627\u0644 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC";
    } else if (data.bot_state === "retrying") {
      pill.className = "pill down";
      pill.textContent = "\u0627\u062A\u0635\u0627\u0644 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0646\u0627\u0645\u0648\u0641\u0642 \xB7 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647";
    } else if (data.bot_state === "stale") {
      pill.className = "pill down";
      pill.textContent = "\u0648\u0636\u0639\u06CC\u062A \u0631\u0628\u0627\u062A \u0628\u0647\u200C\u0631\u0648\u0632 \u0646\u06CC\u0633\u062A";
    } else {
      pill.className = "pill warn";
      pill.textContent = "\u0633\u0631\u0648\u06CC\u0633 \u0641\u0639\u0627\u0644 \xB7 \u0628\u0631\u0631\u0633\u06CC \u0627\u062A\u0635\u0627\u0644 \u062A\u0644\u06AF\u0631\u0627\u0645";
    }
  }
  async function loadTelegramSettings2() {
    try {
      const data = await api2("/api/v1/settings/telegram");
      renderStatus(data);
      const adminIds = element3('#telegramSettingsForm [name="admin_ids"]');
      if (adminIds) adminIds.value = (data.admin_ids || []).join(", ");
    } catch (error) {
      const pill = element3("#telegramSettingsState");
      if (pill) {
        pill.className = "pill down";
        pill.textContent = "\u0648\u0636\u0639\u06CC\u062A \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A";
      }
      const message2 = element3("#telegramSettingsMessage");
      if (message2) message2.textContent = messageFrom3(error);
    }
  }
  async function waitUntilReady(requestedAt) {
    for (let index = 0; index < 25; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      try {
        const status2 = await api2("/api/v1/settings/telegram");
        renderStatus(status2);
        if (status2.bot_state === "ready" && Number(status2.bot_updated_at) >= requestedAt) {
          const message4 = element3("#telegramSettingsMessage");
          if (message4) message4.textContent = "\u0631\u0628\u0627\u062A \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0648\u0635\u0644 \u0634\u062F \u0648 \u0622\u0645\u0627\u062F\u0647\u0654 \u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC \u0627\u0633\u062A.";
          return;
        }
        if (status2.bot_state === "ready") {
          const pill = element3("#telegramSettingsState");
          if (pill) {
            pill.className = "pill warn";
            pill.textContent = "\u0631\u0628\u0627\u062A \u062F\u0631 \u062D\u0627\u0644 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F";
          }
        }
        if (status2.bot_state === "retrying") {
          const message4 = element3("#telegramSettingsMessage");
          const reason = status2.bot_error ? ` (${status2.bot_error})` : "";
          if (message4) message4.textContent = `\u0631\u0628\u0627\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0648\u0635\u0644 \u0646\u0634\u062F \u0648 \u062F\u0631 \u062D\u0627\u0644 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0633\u062A${reason}\u061B \u0648\u0636\u0639\u06CC\u062A \u0628\u0627\u0644\u0627 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.`;
          return;
        }
        const message3 = element3("#telegramSettingsMessage");
        if (message3) message3.textContent = "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u061B \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u062A\u0635\u0627\u0644 \u0631\u0628\u0627\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645\u2026";
      } catch (error) {
        const message3 = element3("#telegramSettingsMessage");
        if (message3) message3.textContent = `\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u060C \u0627\u0645\u0627 \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u0636\u0639\u06CC\u062A \u0631\u0628\u0627\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: ${messageFrom3(error)}`;
        return;
      }
    }
    const message2 = element3("#telegramSettingsMessage");
    if (message2) message2.textContent = "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0628\u06CC\u0634 \u0627\u0632 \u06F2\u06F0 \u062B\u0627\u0646\u06CC\u0647 \u0637\u0648\u0644 \u06A9\u0634\u06CC\u062F\u061B \u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC \u062F\u0631 \u0646\u0634\u0627\u0646\u06AF\u0631 \u0628\u0627\u0644\u0627\u06CC \u0627\u06CC\u0646 \u0628\u062E\u0634 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.";
  }
  element3("#telegramSettingsForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const button5 = element3("#telegramSettingsSubmit");
    const message2 = element3("#telegramSettingsMessage");
    const pill = element3("#telegramSettingsState");
    if (!button5 || !message2 || !pill) return;
    const ids = String(data.get("admin_ids") || "").split(",").map((value) => Number(value.trim()));
    if (!ids.length || ids.some((value) => !Number.isSafeInteger(value) || value <= 0)) {
      message2.textContent = "\u0634\u0646\u0627\u0633\u0647\u0654 \u0639\u062F\u062F\u06CC \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u061B \u0686\u0646\u062F \u0634\u0646\u0627\u0633\u0647 \u0631\u0627 \u0628\u0627 \u0648\u06CC\u0631\u06AF\u0648\u0644 \u062C\u062F\u0627 \u06A9\u0646.";
      return;
    }
    button5.disabled = true;
    button5.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0630\u062E\u06CC\u0631\u0647\u2026";
    message2.textContent = "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0645\u0646 \u0630\u062E\u06CC\u0631\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F\u2026";
    try {
      const result = await api2("/api/v1/settings/telegram", {
        method: "POST",
        body: JSON.stringify({ bot_token: String(data.get("bot_token") || "").trim(), admin_ids: ids })
      });
      form.elements.namedItem("bot_token").value = "";
      form.elements.namedItem("admin_ids").value = (result.admin_ids || []).join(", ");
      pill.className = "pill warn";
      pill.textContent = "\u0631\u0628\u0627\u062A \u062F\u0631 \u062D\u0627\u0644 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC";
      message2.textContent = "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u061B \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u062A\u0635\u0627\u0644 \u0631\u0628\u0627\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645\u2026";
      await waitUntilReady(Number(result.restart_requested_at) || Date.now() / 1e3);
    } catch (error) {
      pill.className = "pill down";
      pill.textContent = "\u0630\u062E\u06CC\u0631\u0647 \u0646\u0627\u0645\u0648\u0641\u0642";
      message2.textContent = messageFrom3(error);
    } finally {
      button5.disabled = false;
      button5.textContent = "\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0631\u0628\u0627\u062A";
    }
  });
  return { loadTelegramSettings: loadTelegramSettings2 };
}

// web/src/panel/panel-tls.ts
function messageFrom4(error) {
  return error instanceof Error ? error.message : String(error);
}
function element4(selector) {
  return document.querySelector(selector);
}
function createPanelTlsSettings(api2) {
  function renderLinks(data) {
    const domain = String(data.domain || "");
    const port = Number(data.port) || 8765;
    const links = element4("#panelTlsLinks");
    if (!links) return;
    links.hidden = !domain;
    if (!domain) return;
    const safeDomain = escapeHtml(domain);
    links.hidden = false;
    links.innerHTML = `HTTP: <a href="http://${safeDomain}:${port}/">http://${safeDomain}:${port}</a> &nbsp; HTTPS: <a href="https://${safeDomain}:${port}/">https://${safeDomain}:${port}</a><br><small>\u0647\u0631 \u062F\u0648 \u0646\u0634\u0627\u0646\u06CC \u0631\u0648\u06CC \u06CC\u06A9 \u067E\u0648\u0631\u062A \u0647\u0633\u062A\u0646\u062F\u061B HTTP \u0628\u062F\u0648\u0646 \u0627\u062C\u0628\u0627\u0631 \u0628\u0647 HTTPS \u0641\u0639\u0627\u0644 \u0645\u06CC\u200C\u0645\u0627\u0646\u062F.</small>`;
  }
  function render2(data) {
    const pill = element4("#panelTlsState");
    const form = element4("#panelTlsForm");
    const message2 = element4("#panelTlsMessage");
    const progress = element4("#panelTlsProgress");
    const progressText = element4("#panelTlsProgressText");
    const policy = element4("#panelTlsPolicy");
    if (policy && typeof data.require_https === "boolean") {
      policy.textContent = data.require_https ? "\u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0627\u0632 \u0634\u0628\u06A9\u0647\u060C HTTPS \u0627\u062C\u0628\u0627\u0631\u06CC \u0627\u0633\u062A." : "HTTPS \u0627\u062E\u062A\u06CC\u0627\u0631\u06CC \u0627\u0633\u062A. \u0627\u062A\u0635\u0627\u0644 HTTP \u0631\u0645\u0632\u0646\u06AF\u0627\u0631\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0641\u0642\u0637 \u062F\u0631 \u0634\u0628\u06A9\u0647\u0654 \u0645\u0648\u0631\u062F \u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.";
    }
    if (!pill || !form || !message2 || !progress || !progressText) return;
    const domain = form.elements.namedItem("domain");
    const email = form.elements.namedItem("email");
    const port = form.elements.namedItem("port");
    if (data.domain) domain.value = data.domain;
    if (data.email) email.value = data.email;
    if (data.port) port.value = String(data.port);
    if (data.state === "ready") {
      pill.className = "pill up";
      pill.textContent = `HTTPS \u0641\u0639\u0627\u0644 \xB7 ${data.certificate_expires || ""}`;
      message2.textContent = data.message || "\u06AF\u0648\u0627\u0647\u06CC \u0646\u0635\u0628 \u0648 \u062A\u0645\u062F\u06CC\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.";
      progress.hidden = true;
      renderLinks(data);
    } else if (data.state === "working") {
      pill.className = "pill warn";
      pill.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC HTTPS";
      progress.hidden = false;
      progressText.textContent = data.message || "\u062F\u0631 \u062D\u0627\u0644 \u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC\u2026";
    } else if (data.state === "error") {
      pill.className = "pill down";
      pill.textContent = "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0646\u0627\u0645\u0648\u0641\u0642";
      progress.hidden = true;
      message2.textContent = data.message || "\u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
    } else {
      pill.className = "pill up";
      pill.textContent = "HTTPS \u0641\u0639\u0627\u0644 \xB7 \u06AF\u0648\u0627\u0647\u06CC \u062F\u0627\u0645\u0646\u0647 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647";
      message2.textContent = "HTTPS \u0628\u0627 \u06AF\u0648\u0627\u0647\u06CC \u062E\u0648\u062F\u0627\u0645\u0636\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A\u061B \u0628\u0631\u0627\u06CC \u062D\u0630\u0641 \u0647\u0634\u062F\u0627\u0631 \u0645\u0631\u0648\u0631\u06AF\u0631\u060C \u06AF\u0648\u0627\u0647\u06CC \u0645\u0639\u062A\u0628\u0631 \u062F\u0627\u0645\u0646\u0647 \u0646\u0635\u0628 \u06A9\u0646.";
      progress.hidden = true;
      port.value = String(data.port || 8765);
    }
  }
  async function loadPanelTls2() {
    try {
      render2(await api2("/api/v1/settings/panel-tls"));
    } catch {
      const pill = element4("#panelTlsState");
      const message2 = element4("#panelTlsMessage");
      if (pill) {
        pill.className = "pill down";
        pill.textContent = "\u0648\u0636\u0639\u06CC\u062A \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A";
      }
      if (message2) message2.textContent = "\u0648\u0636\u0639\u06CC\u062A TLS \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.";
    }
  }
  async function waitUntilComplete() {
    for (let index = 0; index < 240; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      try {
        const data = await api2("/api/v1/settings/panel-tls");
        render2(data);
        const button6 = element4("#panelTlsSubmit");
        const message3 = element4("#panelTlsMessage");
        if (data.state === "ready") {
          if (button6) {
            button6.disabled = false;
            button6.textContent = "\u0630\u062E\u06CC\u0631\u0647 \u0648 \u062A\u0645\u062F\u06CC\u062F \u06AF\u0648\u0627\u0647\u06CC";
          }
          return;
        }
        if (data.state === "error" || data.state === "unconfigured") {
          if (button6) {
            button6.disabled = false;
            button6.textContent = "\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647";
          }
          if (data.state === "unconfigured" && message3) message3.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062B\u0628\u062A \u0634\u062F\u060C \u0627\u0645\u0627 \u0633\u0631\u0648\u06CC\u0633 \u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC \u0634\u0631\u0648\u0639 \u0646\u0634\u062F. \u0648\u0636\u0639\u06CC\u062A \u0633\u0631\u0648\u0631 \u0631\u0627 \u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u06A9\u0646.";
          return;
        }
      } catch {
        const progressText = element4("#panelTlsProgressText");
        if (progressText) progressText.textContent = "\u0633\u0631\u0648\u06CC\u0633 \u067E\u0646\u0644 \u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062A\u0642\u0627\u0644 \u0628\u0647 \u067E\u0648\u0631\u062A \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0627\u0633\u062A\u061B \u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0632 \u067E\u06CC\u0648\u0646\u062F\u0647\u0627\u06CC \u0628\u0627\u0644\u0627 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.";
      }
    }
    const button5 = element4("#panelTlsSubmit");
    const message2 = element4("#panelTlsMessage");
    if (button5) button5.disabled = false;
    if (message2) message2.textContent = "\u0639\u0645\u0644\u06CC\u0627\u062A \u0647\u0646\u0648\u0632 \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627\u0633\u062A\u061B \u0686\u0646\u062F \u0644\u062D\u0638\u0647\u0654 \u062F\u06CC\u06AF\u0631 \u0648\u0636\u0639\u06CC\u062A \u0631\u0627 \u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u06A9\u0646.";
  }
  element4("#panelTlsForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const button5 = element4("#panelTlsSubmit");
    const message2 = element4("#panelTlsMessage");
    const progress = element4("#panelTlsProgress");
    const progressText = element4("#panelTlsProgressText");
    const links = element4("#panelTlsLinks");
    if (!button5 || !message2 || !progress || !progressText || !links) return;
    const body = {
      domain: String(fields.get("domain") || "").trim(),
      email: String(fields.get("email") || "").trim(),
      port: Number(fields.get("port"))
    };
    button5.disabled = true;
    button5.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0634\u0631\u0648\u0639\u2026";
    message2.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0641\u0631\u0633\u062A\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F\u2026";
    progress.hidden = false;
    progressText.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0622\u0645\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC\u2026";
    links.hidden = true;
    try {
      const queued = await api2("/api/v1/settings/panel-tls", { method: "POST", body: JSON.stringify(body) });
      render2(queued);
      button5.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC\u2026";
      await waitUntilComplete();
    } catch (error) {
      button5.disabled = false;
      button5.textContent = "\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647";
      progress.hidden = true;
      message2.textContent = messageFrom4(error);
    }
  });
  return { loadPanelTls: loadPanelTls2 };
}

// web/src/panel/clipboard.ts
function selectCopyField(field3) {
  field3.focus({ preventScroll: true });
  field3.select();
}
async function tryCopyText(value, field3, isCurrent = () => true) {
  if (!value || !isCurrent()) return false;
  try {
    if (navigator.clipboard?.writeText && navigator.userActivation?.isActive !== false) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
  }
  if (!field3 || !isCurrent() || field3.value !== value) return false;
  selectCopyField(field3);
  if (navigator.userActivation?.isActive === false) return false;
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  }
}

// node_modules/qrcode-generator/dist/qrcode.mjs
var qrcode = function(typeNumber, errorCorrectionLevel) {
  const PAD0 = 236;
  const PAD1 = 17;
  let _typeNumber = typeNumber;
  const _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
  let _modules = null;
  let _moduleCount = 0;
  let _dataCache = null;
  const _dataList = [];
  const _this = {};
  const makeImpl = function(test, maskPattern) {
    _moduleCount = _typeNumber * 4 + 17;
    _modules = (function(moduleCount) {
      const modules = new Array(moduleCount);
      for (let row = 0; row < moduleCount; row += 1) {
        modules[row] = new Array(moduleCount);
        for (let col = 0; col < moduleCount; col += 1) {
          modules[row][col] = null;
        }
      }
      return modules;
    })(_moduleCount);
    setupPositionProbePattern(0, 0);
    setupPositionProbePattern(_moduleCount - 7, 0);
    setupPositionProbePattern(0, _moduleCount - 7);
    setupPositionAdjustPattern();
    setupTimingPattern();
    setupTypeInfo(test, maskPattern);
    if (_typeNumber >= 7) {
      setupTypeNumber(test);
    }
    if (_dataCache == null) {
      _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
    }
    mapData(_dataCache, maskPattern);
  };
  const setupPositionProbePattern = function(row, col) {
    for (let r = -1; r <= 7; r += 1) {
      if (row + r <= -1 || _moduleCount <= row + r) continue;
      for (let c = -1; c <= 7; c += 1) {
        if (col + c <= -1 || _moduleCount <= col + c) continue;
        if (0 <= r && r <= 6 && (c == 0 || c == 6) || 0 <= c && c <= 6 && (r == 0 || r == 6) || 2 <= r && r <= 4 && 2 <= c && c <= 4) {
          _modules[row + r][col + c] = true;
        } else {
          _modules[row + r][col + c] = false;
        }
      }
    }
  };
  const getBestMaskPattern = function() {
    let minLostPoint = 0;
    let pattern = 0;
    for (let i = 0; i < 8; i += 1) {
      makeImpl(true, i);
      const lostPoint = QRUtil.getLostPoint(_this);
      if (i == 0 || minLostPoint > lostPoint) {
        minLostPoint = lostPoint;
        pattern = i;
      }
    }
    return pattern;
  };
  const setupTimingPattern = function() {
    for (let r = 8; r < _moduleCount - 8; r += 1) {
      if (_modules[r][6] != null) {
        continue;
      }
      _modules[r][6] = r % 2 == 0;
    }
    for (let c = 8; c < _moduleCount - 8; c += 1) {
      if (_modules[6][c] != null) {
        continue;
      }
      _modules[6][c] = c % 2 == 0;
    }
  };
  const setupPositionAdjustPattern = function() {
    const pos = QRUtil.getPatternPosition(_typeNumber);
    for (let i = 0; i < pos.length; i += 1) {
      for (let j = 0; j < pos.length; j += 1) {
        const row = pos[i];
        const col = pos[j];
        if (_modules[row][col] != null) {
          continue;
        }
        for (let r = -2; r <= 2; r += 1) {
          for (let c = -2; c <= 2; c += 1) {
            if (r == -2 || r == 2 || c == -2 || c == 2 || r == 0 && c == 0) {
              _modules[row + r][col + c] = true;
            } else {
              _modules[row + r][col + c] = false;
            }
          }
        }
      }
    }
  };
  const setupTypeNumber = function(test) {
    const bits = QRUtil.getBCHTypeNumber(_typeNumber);
    for (let i = 0; i < 18; i += 1) {
      const mod = !test && (bits >> i & 1) == 1;
      _modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
    }
    for (let i = 0; i < 18; i += 1) {
      const mod = !test && (bits >> i & 1) == 1;
      _modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
    }
  };
  const setupTypeInfo = function(test, maskPattern) {
    const data = _errorCorrectionLevel << 3 | maskPattern;
    const bits = QRUtil.getBCHTypeInfo(data);
    for (let i = 0; i < 15; i += 1) {
      const mod = !test && (bits >> i & 1) == 1;
      if (i < 6) {
        _modules[i][8] = mod;
      } else if (i < 8) {
        _modules[i + 1][8] = mod;
      } else {
        _modules[_moduleCount - 15 + i][8] = mod;
      }
    }
    for (let i = 0; i < 15; i += 1) {
      const mod = !test && (bits >> i & 1) == 1;
      if (i < 8) {
        _modules[8][_moduleCount - i - 1] = mod;
      } else if (i < 9) {
        _modules[8][15 - i - 1 + 1] = mod;
      } else {
        _modules[8][15 - i - 1] = mod;
      }
    }
    _modules[_moduleCount - 8][8] = !test;
  };
  const mapData = function(data, maskPattern) {
    let inc = -1;
    let row = _moduleCount - 1;
    let bitIndex = 7;
    let byteIndex = 0;
    const maskFunc = QRUtil.getMaskFunction(maskPattern);
    for (let col = _moduleCount - 1; col > 0; col -= 2) {
      if (col == 6) col -= 1;
      while (true) {
        for (let c = 0; c < 2; c += 1) {
          if (_modules[row][col - c] == null) {
            let dark = false;
            if (byteIndex < data.length) {
              dark = (data[byteIndex] >>> bitIndex & 1) == 1;
            }
            const mask = maskFunc(row, col - c);
            if (mask) {
              dark = !dark;
            }
            _modules[row][col - c] = dark;
            bitIndex -= 1;
            if (bitIndex == -1) {
              byteIndex += 1;
              bitIndex = 7;
            }
          }
        }
        row += inc;
        if (row < 0 || _moduleCount <= row) {
          row -= inc;
          inc = -inc;
          break;
        }
      }
    }
  };
  const createBytes = function(buffer, rsBlocks) {
    let offset = 0;
    let maxDcCount = 0;
    let maxEcCount = 0;
    const dcdata = new Array(rsBlocks.length);
    const ecdata = new Array(rsBlocks.length);
    for (let r = 0; r < rsBlocks.length; r += 1) {
      const dcCount = rsBlocks[r].dataCount;
      const ecCount = rsBlocks[r].totalCount - dcCount;
      maxDcCount = Math.max(maxDcCount, dcCount);
      maxEcCount = Math.max(maxEcCount, ecCount);
      dcdata[r] = new Array(dcCount);
      for (let i = 0; i < dcdata[r].length; i += 1) {
        dcdata[r][i] = 255 & buffer.getBuffer()[i + offset];
      }
      offset += dcCount;
      const rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
      const rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);
      const modPoly = rawPoly.mod(rsPoly);
      ecdata[r] = new Array(rsPoly.getLength() - 1);
      for (let i = 0; i < ecdata[r].length; i += 1) {
        const modIndex = i + modPoly.getLength() - ecdata[r].length;
        ecdata[r][i] = modIndex >= 0 ? modPoly.getAt(modIndex) : 0;
      }
    }
    let totalCodeCount = 0;
    for (let i = 0; i < rsBlocks.length; i += 1) {
      totalCodeCount += rsBlocks[i].totalCount;
    }
    const data = new Array(totalCodeCount);
    let index = 0;
    for (let i = 0; i < maxDcCount; i += 1) {
      for (let r = 0; r < rsBlocks.length; r += 1) {
        if (i < dcdata[r].length) {
          data[index] = dcdata[r][i];
          index += 1;
        }
      }
    }
    for (let i = 0; i < maxEcCount; i += 1) {
      for (let r = 0; r < rsBlocks.length; r += 1) {
        if (i < ecdata[r].length) {
          data[index] = ecdata[r][i];
          index += 1;
        }
      }
    }
    return data;
  };
  const createData = function(typeNumber2, errorCorrectionLevel2, dataList) {
    const rsBlocks = QRRSBlock.getRSBlocks(typeNumber2, errorCorrectionLevel2);
    const buffer = qrBitBuffer();
    for (let i = 0; i < dataList.length; i += 1) {
      const data = dataList[i];
      buffer.put(data.getMode(), 4);
      buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber2));
      data.write(buffer);
    }
    let totalDataCount = 0;
    for (let i = 0; i < rsBlocks.length; i += 1) {
      totalDataCount += rsBlocks[i].dataCount;
    }
    if (buffer.getLengthInBits() > totalDataCount * 8) {
      throw "code length overflow. (" + buffer.getLengthInBits() + ">" + totalDataCount * 8 + ")";
    }
    if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) {
      buffer.put(0, 4);
    }
    while (buffer.getLengthInBits() % 8 != 0) {
      buffer.putBit(false);
    }
    while (true) {
      if (buffer.getLengthInBits() >= totalDataCount * 8) {
        break;
      }
      buffer.put(PAD0, 8);
      if (buffer.getLengthInBits() >= totalDataCount * 8) {
        break;
      }
      buffer.put(PAD1, 8);
    }
    return createBytes(buffer, rsBlocks);
  };
  _this.addData = function(data, mode) {
    mode = mode || "Byte";
    let newData = null;
    switch (mode) {
      case "Numeric":
        newData = qrNumber(data);
        break;
      case "Alphanumeric":
        newData = qrAlphaNum(data);
        break;
      case "Byte":
        newData = qr8BitByte(data);
        break;
      case "Kanji":
        newData = qrKanji(data);
        break;
      default:
        throw "mode:" + mode;
    }
    _dataList.push(newData);
    _dataCache = null;
  };
  _this.isDark = function(row, col) {
    if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) {
      throw row + "," + col;
    }
    return _modules[row][col];
  };
  _this.getModuleCount = function() {
    return _moduleCount;
  };
  _this.make = function() {
    if (_typeNumber < 1) {
      let typeNumber2 = 1;
      for (; typeNumber2 < 40; typeNumber2++) {
        const rsBlocks = QRRSBlock.getRSBlocks(typeNumber2, _errorCorrectionLevel);
        const buffer = qrBitBuffer();
        for (let i = 0; i < _dataList.length; i++) {
          const data = _dataList[i];
          buffer.put(data.getMode(), 4);
          buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber2));
          data.write(buffer);
        }
        let totalDataCount = 0;
        for (let i = 0; i < rsBlocks.length; i++) {
          totalDataCount += rsBlocks[i].dataCount;
        }
        if (buffer.getLengthInBits() <= totalDataCount * 8) {
          break;
        }
      }
      _typeNumber = typeNumber2;
    }
    makeImpl(false, getBestMaskPattern());
  };
  _this.createTableTag = function(cellSize, margin) {
    cellSize = cellSize || 2;
    margin = typeof margin == "undefined" ? cellSize * 4 : margin;
    let qrHtml = "";
    qrHtml += '<table style="';
    qrHtml += " border-width: 0px; border-style: none;";
    qrHtml += " border-collapse: collapse;";
    qrHtml += " padding: 0px; margin: " + margin + "px;";
    qrHtml += '">';
    qrHtml += "<tbody>";
    for (let r = 0; r < _this.getModuleCount(); r += 1) {
      qrHtml += "<tr>";
      for (let c = 0; c < _this.getModuleCount(); c += 1) {
        qrHtml += '<td style="';
        qrHtml += " border-width: 0px; border-style: none;";
        qrHtml += " border-collapse: collapse;";
        qrHtml += " padding: 0px; margin: 0px;";
        qrHtml += " width: " + cellSize + "px;";
        qrHtml += " height: " + cellSize + "px;";
        qrHtml += " background-color: ";
        qrHtml += _this.isDark(r, c) ? "#000000" : "#ffffff";
        qrHtml += ";";
        qrHtml += '"/>';
      }
      qrHtml += "</tr>";
    }
    qrHtml += "</tbody>";
    qrHtml += "</table>";
    return qrHtml;
  };
  _this.createSvgTag = function(cellSize, margin, alt, title) {
    let opts = {};
    if (typeof arguments[0] == "object") {
      opts = arguments[0];
      cellSize = opts.cellSize;
      margin = opts.margin;
      alt = opts.alt;
      title = opts.title;
    }
    cellSize = cellSize || 2;
    margin = typeof margin == "undefined" ? cellSize * 4 : margin;
    alt = typeof alt === "string" ? { text: alt } : alt || {};
    alt.text = alt.text || null;
    alt.id = alt.text ? alt.id || "qrcode-description" : null;
    title = typeof title === "string" ? { text: title } : title || {};
    title.text = title.text || null;
    title.id = title.text ? title.id || "qrcode-title" : null;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    let c, mc, r, mr, qrSvg = "", rect;
    rect = "l" + cellSize + ",0 0," + cellSize + " -" + cellSize + ",0 0,-" + cellSize + "z ";
    qrSvg += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"';
    qrSvg += !opts.scalable ? ' width="' + size + 'px" height="' + size + 'px"' : "";
    qrSvg += ' viewBox="0 0 ' + size + " " + size + '" ';
    qrSvg += ' preserveAspectRatio="xMinYMin meet"';
    qrSvg += title.text || alt.text ? ' role="img" aria-labelledby="' + escapeXml([title.id, alt.id].join(" ").trim()) + '"' : "";
    qrSvg += ">";
    qrSvg += title.text ? '<title id="' + escapeXml(title.id) + '">' + escapeXml(title.text) + "</title>" : "";
    qrSvg += alt.text ? '<description id="' + escapeXml(alt.id) + '">' + escapeXml(alt.text) + "</description>" : "";
    qrSvg += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>';
    qrSvg += '<path d="';
    for (r = 0; r < _this.getModuleCount(); r += 1) {
      mr = r * cellSize + margin;
      for (c = 0; c < _this.getModuleCount(); c += 1) {
        if (_this.isDark(r, c)) {
          mc = c * cellSize + margin;
          qrSvg += "M" + mc + "," + mr + rect;
        }
      }
    }
    qrSvg += '" stroke="transparent" fill="black"/>';
    qrSvg += "</svg>";
    return qrSvg;
  };
  _this.createDataURL = function(cellSize, margin) {
    cellSize = cellSize || 2;
    margin = typeof margin == "undefined" ? cellSize * 4 : margin;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    const min = margin;
    const max = size - margin;
    return createDataURL(size, size, function(x, y) {
      if (min <= x && x < max && min <= y && y < max) {
        const c = Math.floor((x - min) / cellSize);
        const r = Math.floor((y - min) / cellSize);
        return _this.isDark(r, c) ? 0 : 1;
      } else {
        return 1;
      }
    });
  };
  _this.createImgTag = function(cellSize, margin, alt) {
    cellSize = cellSize || 2;
    margin = typeof margin == "undefined" ? cellSize * 4 : margin;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    let img = "";
    img += "<img";
    img += ' src="';
    img += _this.createDataURL(cellSize, margin);
    img += '"';
    img += ' width="';
    img += size;
    img += '"';
    img += ' height="';
    img += size;
    img += '"';
    if (alt) {
      img += ' alt="';
      img += escapeXml(alt);
      img += '"';
    }
    img += "/>";
    return img;
  };
  const escapeXml = function(s) {
    let escaped = "";
    for (let i = 0; i < s.length; i += 1) {
      const c = s.charAt(i);
      switch (c) {
        case "<":
          escaped += "&lt;";
          break;
        case ">":
          escaped += "&gt;";
          break;
        case "&":
          escaped += "&amp;";
          break;
        case '"':
          escaped += "&quot;";
          break;
        default:
          escaped += c;
          break;
      }
    }
    return escaped;
  };
  const _createHalfASCII = function(margin) {
    const cellSize = 1;
    margin = typeof margin == "undefined" ? cellSize * 2 : margin;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    const min = margin;
    const max = size - margin;
    let y, x, r1, r2, p;
    const blocks = {
      "\u2588\u2588": "\u2588",
      "\u2588 ": "\u2580",
      " \u2588": "\u2584",
      "  ": " "
    };
    const blocksLastLineNoMargin = {
      "\u2588\u2588": "\u2580",
      "\u2588 ": "\u2580",
      " \u2588": " ",
      "  ": " "
    };
    let ascii = "";
    for (y = 0; y < size; y += 2) {
      r1 = Math.floor((y - min) / cellSize);
      r2 = Math.floor((y + 1 - min) / cellSize);
      for (x = 0; x < size; x += 1) {
        p = "\u2588";
        if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) {
          p = " ";
        }
        if (min <= x && x < max && min <= y + 1 && y + 1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) {
          p += " ";
        } else {
          p += "\u2588";
        }
        ascii += margin < 1 && y + 1 >= max ? blocksLastLineNoMargin[p] : blocks[p];
      }
      ascii += "\n";
    }
    if (size % 2 && margin > 0) {
      return ascii.substring(0, ascii.length - size - 1) + Array(size + 1).join("\u2580");
    }
    return ascii.substring(0, ascii.length - 1);
  };
  _this.createASCII = function(cellSize, margin) {
    cellSize = cellSize || 1;
    if (cellSize < 2) {
      return _createHalfASCII(margin);
    }
    cellSize -= 1;
    margin = typeof margin == "undefined" ? cellSize * 2 : margin;
    const size = _this.getModuleCount() * cellSize + margin * 2;
    const min = margin;
    const max = size - margin;
    let y, x, r, p;
    const white = Array(cellSize + 1).join("\u2588\u2588");
    const black = Array(cellSize + 1).join("  ");
    let ascii = "";
    let line = "";
    for (y = 0; y < size; y += 1) {
      r = Math.floor((y - min) / cellSize);
      line = "";
      for (x = 0; x < size; x += 1) {
        p = 1;
        if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) {
          p = 0;
        }
        line += p ? white : black;
      }
      for (r = 0; r < cellSize; r += 1) {
        ascii += line + "\n";
      }
    }
    return ascii.substring(0, ascii.length - 1);
  };
  _this.renderTo2dContext = function(context, cellSize) {
    cellSize = cellSize || 2;
    const length = _this.getModuleCount();
    for (let row = 0; row < length; row++) {
      for (let col = 0; col < length; col++) {
        context.fillStyle = _this.isDark(row, col) ? "black" : "white";
        context.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
      }
    }
  };
  return _this;
};
qrcode.stringToBytes = function(s) {
  const bytes3 = [];
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    bytes3.push(c & 255);
  }
  return bytes3;
};
qrcode.createStringToBytes = function(unicodeData, numChars) {
  const unicodeMap = (function() {
    const bin = base64DecodeInputStream(unicodeData);
    const read = function() {
      const b = bin.read();
      if (b == -1) throw "eof";
      return b;
    };
    let count = 0;
    const unicodeMap2 = {};
    while (true) {
      const b0 = bin.read();
      if (b0 == -1) break;
      const b1 = read();
      const b2 = read();
      const b3 = read();
      const k = String.fromCharCode(b0 << 8 | b1);
      const v = b2 << 8 | b3;
      unicodeMap2[k] = v;
      count += 1;
    }
    if (count != numChars) {
      throw count + " != " + numChars;
    }
    return unicodeMap2;
  })();
  const unknownChar = "?".charCodeAt(0);
  return function(s) {
    const bytes3 = [];
    for (let i = 0; i < s.length; i += 1) {
      const c = s.charCodeAt(i);
      if (c < 128) {
        bytes3.push(c);
      } else {
        const b = unicodeMap[s.charAt(i)];
        if (typeof b == "number") {
          if ((b & 255) == b) {
            bytes3.push(b);
          } else {
            bytes3.push(b >>> 8);
            bytes3.push(b & 255);
          }
        } else {
          bytes3.push(unknownChar);
        }
      }
    }
    return bytes3;
  };
};
var QRMode = {
  MODE_NUMBER: 1 << 0,
  MODE_ALPHA_NUM: 1 << 1,
  MODE_8BIT_BYTE: 1 << 2,
  MODE_KANJI: 1 << 3
};
var QRErrorCorrectionLevel = {
  L: 1,
  M: 0,
  Q: 3,
  H: 2
};
var QRMaskPattern = {
  PATTERN000: 0,
  PATTERN001: 1,
  PATTERN010: 2,
  PATTERN011: 3,
  PATTERN100: 4,
  PATTERN101: 5,
  PATTERN110: 6,
  PATTERN111: 7
};
var QRUtil = (function() {
  const PATTERN_POSITION_TABLE = [
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
    [6, 26, 48, 70],
    [6, 26, 50, 74],
    [6, 30, 54, 78],
    [6, 30, 56, 82],
    [6, 30, 58, 86],
    [6, 34, 62, 90],
    [6, 28, 50, 72, 94],
    [6, 26, 50, 74, 98],
    [6, 30, 54, 78, 102],
    [6, 28, 54, 80, 106],
    [6, 32, 58, 84, 110],
    [6, 30, 58, 86, 114],
    [6, 34, 62, 90, 118],
    [6, 26, 50, 74, 98, 122],
    [6, 30, 54, 78, 102, 126],
    [6, 26, 52, 78, 104, 130],
    [6, 30, 56, 82, 108, 134],
    [6, 34, 60, 86, 112, 138],
    [6, 30, 58, 86, 114, 142],
    [6, 34, 62, 90, 118, 146],
    [6, 30, 54, 78, 102, 126, 150],
    [6, 24, 50, 76, 102, 128, 154],
    [6, 28, 54, 80, 106, 132, 158],
    [6, 32, 58, 84, 110, 136, 162],
    [6, 26, 54, 82, 110, 138, 166],
    [6, 30, 58, 86, 114, 142, 170]
  ];
  const G15 = 1 << 10 | 1 << 8 | 1 << 5 | 1 << 4 | 1 << 2 | 1 << 1 | 1 << 0;
  const G18 = 1 << 12 | 1 << 11 | 1 << 10 | 1 << 9 | 1 << 8 | 1 << 5 | 1 << 2 | 1 << 0;
  const G15_MASK = 1 << 14 | 1 << 12 | 1 << 10 | 1 << 4 | 1 << 1;
  const _this = {};
  const getBCHDigit = function(data) {
    let digit = 0;
    while (data != 0) {
      digit += 1;
      data >>>= 1;
    }
    return digit;
  };
  _this.getBCHTypeInfo = function(data) {
    let d = data << 10;
    while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
      d ^= G15 << getBCHDigit(d) - getBCHDigit(G15);
    }
    return (data << 10 | d) ^ G15_MASK;
  };
  _this.getBCHTypeNumber = function(data) {
    let d = data << 12;
    while (getBCHDigit(d) - getBCHDigit(G18) >= 0) {
      d ^= G18 << getBCHDigit(d) - getBCHDigit(G18);
    }
    return data << 12 | d;
  };
  _this.getPatternPosition = function(typeNumber) {
    return PATTERN_POSITION_TABLE[typeNumber - 1];
  };
  _this.getMaskFunction = function(maskPattern) {
    switch (maskPattern) {
      case QRMaskPattern.PATTERN000:
        return function(i, j) {
          return (i + j) % 2 == 0;
        };
      case QRMaskPattern.PATTERN001:
        return function(i, j) {
          return i % 2 == 0;
        };
      case QRMaskPattern.PATTERN010:
        return function(i, j) {
          return j % 3 == 0;
        };
      case QRMaskPattern.PATTERN011:
        return function(i, j) {
          return (i + j) % 3 == 0;
        };
      case QRMaskPattern.PATTERN100:
        return function(i, j) {
          return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 == 0;
        };
      case QRMaskPattern.PATTERN101:
        return function(i, j) {
          return i * j % 2 + i * j % 3 == 0;
        };
      case QRMaskPattern.PATTERN110:
        return function(i, j) {
          return (i * j % 2 + i * j % 3) % 2 == 0;
        };
      case QRMaskPattern.PATTERN111:
        return function(i, j) {
          return (i * j % 3 + (i + j) % 2) % 2 == 0;
        };
      default:
        throw "bad maskPattern:" + maskPattern;
    }
  };
  _this.getErrorCorrectPolynomial = function(errorCorrectLength) {
    let a = qrPolynomial([1], 0);
    for (let i = 0; i < errorCorrectLength; i += 1) {
      a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0));
    }
    return a;
  };
  _this.getLengthInBits = function(mode, type) {
    if (1 <= type && type < 10) {
      switch (mode) {
        case QRMode.MODE_NUMBER:
          return 10;
        case QRMode.MODE_ALPHA_NUM:
          return 9;
        case QRMode.MODE_8BIT_BYTE:
          return 8;
        case QRMode.MODE_KANJI:
          return 8;
        default:
          throw "mode:" + mode;
      }
    } else if (type < 27) {
      switch (mode) {
        case QRMode.MODE_NUMBER:
          return 12;
        case QRMode.MODE_ALPHA_NUM:
          return 11;
        case QRMode.MODE_8BIT_BYTE:
          return 16;
        case QRMode.MODE_KANJI:
          return 10;
        default:
          throw "mode:" + mode;
      }
    } else if (type < 41) {
      switch (mode) {
        case QRMode.MODE_NUMBER:
          return 14;
        case QRMode.MODE_ALPHA_NUM:
          return 13;
        case QRMode.MODE_8BIT_BYTE:
          return 16;
        case QRMode.MODE_KANJI:
          return 12;
        default:
          throw "mode:" + mode;
      }
    } else {
      throw "type:" + type;
    }
  };
  _this.getLostPoint = function(qrcode2) {
    const moduleCount = qrcode2.getModuleCount();
    let lostPoint = 0;
    for (let row = 0; row < moduleCount; row += 1) {
      for (let col = 0; col < moduleCount; col += 1) {
        let sameCount = 0;
        const dark = qrcode2.isDark(row, col);
        for (let r = -1; r <= 1; r += 1) {
          if (row + r < 0 || moduleCount <= row + r) {
            continue;
          }
          for (let c = -1; c <= 1; c += 1) {
            if (col + c < 0 || moduleCount <= col + c) {
              continue;
            }
            if (r == 0 && c == 0) {
              continue;
            }
            if (dark == qrcode2.isDark(row + r, col + c)) {
              sameCount += 1;
            }
          }
        }
        if (sameCount > 5) {
          lostPoint += 3 + sameCount - 5;
        }
      }
    }
    ;
    for (let row = 0; row < moduleCount - 1; row += 1) {
      for (let col = 0; col < moduleCount - 1; col += 1) {
        let count = 0;
        if (qrcode2.isDark(row, col)) count += 1;
        if (qrcode2.isDark(row + 1, col)) count += 1;
        if (qrcode2.isDark(row, col + 1)) count += 1;
        if (qrcode2.isDark(row + 1, col + 1)) count += 1;
        if (count == 0 || count == 4) {
          lostPoint += 3;
        }
      }
    }
    for (let row = 0; row < moduleCount; row += 1) {
      for (let col = 0; col < moduleCount - 6; col += 1) {
        if (qrcode2.isDark(row, col) && !qrcode2.isDark(row, col + 1) && qrcode2.isDark(row, col + 2) && qrcode2.isDark(row, col + 3) && qrcode2.isDark(row, col + 4) && !qrcode2.isDark(row, col + 5) && qrcode2.isDark(row, col + 6)) {
          lostPoint += 40;
        }
      }
    }
    for (let col = 0; col < moduleCount; col += 1) {
      for (let row = 0; row < moduleCount - 6; row += 1) {
        if (qrcode2.isDark(row, col) && !qrcode2.isDark(row + 1, col) && qrcode2.isDark(row + 2, col) && qrcode2.isDark(row + 3, col) && qrcode2.isDark(row + 4, col) && !qrcode2.isDark(row + 5, col) && qrcode2.isDark(row + 6, col)) {
          lostPoint += 40;
        }
      }
    }
    let darkCount = 0;
    for (let col = 0; col < moduleCount; col += 1) {
      for (let row = 0; row < moduleCount; row += 1) {
        if (qrcode2.isDark(row, col)) {
          darkCount += 1;
        }
      }
    }
    const ratio2 = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
    lostPoint += ratio2 * 10;
    return lostPoint;
  };
  return _this;
})();
var QRMath = (function() {
  const EXP_TABLE = new Array(256);
  const LOG_TABLE = new Array(256);
  for (let i = 0; i < 8; i += 1) {
    EXP_TABLE[i] = 1 << i;
  }
  for (let i = 8; i < 256; i += 1) {
    EXP_TABLE[i] = EXP_TABLE[i - 4] ^ EXP_TABLE[i - 5] ^ EXP_TABLE[i - 6] ^ EXP_TABLE[i - 8];
  }
  for (let i = 0; i < 255; i += 1) {
    LOG_TABLE[EXP_TABLE[i]] = i;
  }
  const _this = {};
  _this.glog = function(n) {
    if (n < 1) {
      throw "glog(" + n + ")";
    }
    return LOG_TABLE[n];
  };
  _this.gexp = function(n) {
    while (n < 0) {
      n += 255;
    }
    while (n >= 256) {
      n -= 255;
    }
    return EXP_TABLE[n];
  };
  return _this;
})();
var qrPolynomial = function(num2, shift) {
  if (typeof num2.length == "undefined") {
    throw num2.length + "/" + shift;
  }
  const _num = (function() {
    let offset = 0;
    while (offset < num2.length && num2[offset] == 0) {
      offset += 1;
    }
    const _num2 = new Array(num2.length - offset + shift);
    for (let i = 0; i < num2.length - offset; i += 1) {
      _num2[i] = num2[i + offset];
    }
    return _num2;
  })();
  const _this = {};
  _this.getAt = function(index) {
    return _num[index];
  };
  _this.getLength = function() {
    return _num.length;
  };
  _this.multiply = function(e) {
    const num3 = new Array(_this.getLength() + e.getLength() - 1);
    for (let i = 0; i < _this.getLength(); i += 1) {
      for (let j = 0; j < e.getLength(); j += 1) {
        num3[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i)) + QRMath.glog(e.getAt(j)));
      }
    }
    return qrPolynomial(num3, 0);
  };
  _this.mod = function(e) {
    if (_this.getLength() - e.getLength() < 0) {
      return _this;
    }
    const ratio2 = QRMath.glog(_this.getAt(0)) - QRMath.glog(e.getAt(0));
    const num3 = new Array(_this.getLength());
    for (let i = 0; i < _this.getLength(); i += 1) {
      num3[i] = _this.getAt(i);
    }
    for (let i = 0; i < e.getLength(); i += 1) {
      num3[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i)) + ratio2);
    }
    return qrPolynomial(num3, 0).mod(e);
  };
  return _this;
};
var QRRSBlock = (function() {
  const RS_BLOCK_TABLE = [
    // L
    // M
    // Q
    // H
    // 1
    [1, 26, 19],
    [1, 26, 16],
    [1, 26, 13],
    [1, 26, 9],
    // 2
    [1, 44, 34],
    [1, 44, 28],
    [1, 44, 22],
    [1, 44, 16],
    // 3
    [1, 70, 55],
    [1, 70, 44],
    [2, 35, 17],
    [2, 35, 13],
    // 4
    [1, 100, 80],
    [2, 50, 32],
    [2, 50, 24],
    [4, 25, 9],
    // 5
    [1, 134, 108],
    [2, 67, 43],
    [2, 33, 15, 2, 34, 16],
    [2, 33, 11, 2, 34, 12],
    // 6
    [2, 86, 68],
    [4, 43, 27],
    [4, 43, 19],
    [4, 43, 15],
    // 7
    [2, 98, 78],
    [4, 49, 31],
    [2, 32, 14, 4, 33, 15],
    [4, 39, 13, 1, 40, 14],
    // 8
    [2, 121, 97],
    [2, 60, 38, 2, 61, 39],
    [4, 40, 18, 2, 41, 19],
    [4, 40, 14, 2, 41, 15],
    // 9
    [2, 146, 116],
    [3, 58, 36, 2, 59, 37],
    [4, 36, 16, 4, 37, 17],
    [4, 36, 12, 4, 37, 13],
    // 10
    [2, 86, 68, 2, 87, 69],
    [4, 69, 43, 1, 70, 44],
    [6, 43, 19, 2, 44, 20],
    [6, 43, 15, 2, 44, 16],
    // 11
    [4, 101, 81],
    [1, 80, 50, 4, 81, 51],
    [4, 50, 22, 4, 51, 23],
    [3, 36, 12, 8, 37, 13],
    // 12
    [2, 116, 92, 2, 117, 93],
    [6, 58, 36, 2, 59, 37],
    [4, 46, 20, 6, 47, 21],
    [7, 42, 14, 4, 43, 15],
    // 13
    [4, 133, 107],
    [8, 59, 37, 1, 60, 38],
    [8, 44, 20, 4, 45, 21],
    [12, 33, 11, 4, 34, 12],
    // 14
    [3, 145, 115, 1, 146, 116],
    [4, 64, 40, 5, 65, 41],
    [11, 36, 16, 5, 37, 17],
    [11, 36, 12, 5, 37, 13],
    // 15
    [5, 109, 87, 1, 110, 88],
    [5, 65, 41, 5, 66, 42],
    [5, 54, 24, 7, 55, 25],
    [11, 36, 12, 7, 37, 13],
    // 16
    [5, 122, 98, 1, 123, 99],
    [7, 73, 45, 3, 74, 46],
    [15, 43, 19, 2, 44, 20],
    [3, 45, 15, 13, 46, 16],
    // 17
    [1, 135, 107, 5, 136, 108],
    [10, 74, 46, 1, 75, 47],
    [1, 50, 22, 15, 51, 23],
    [2, 42, 14, 17, 43, 15],
    // 18
    [5, 150, 120, 1, 151, 121],
    [9, 69, 43, 4, 70, 44],
    [17, 50, 22, 1, 51, 23],
    [2, 42, 14, 19, 43, 15],
    // 19
    [3, 141, 113, 4, 142, 114],
    [3, 70, 44, 11, 71, 45],
    [17, 47, 21, 4, 48, 22],
    [9, 39, 13, 16, 40, 14],
    // 20
    [3, 135, 107, 5, 136, 108],
    [3, 67, 41, 13, 68, 42],
    [15, 54, 24, 5, 55, 25],
    [15, 43, 15, 10, 44, 16],
    // 21
    [4, 144, 116, 4, 145, 117],
    [17, 68, 42],
    [17, 50, 22, 6, 51, 23],
    [19, 46, 16, 6, 47, 17],
    // 22
    [2, 139, 111, 7, 140, 112],
    [17, 74, 46],
    [7, 54, 24, 16, 55, 25],
    [34, 37, 13],
    // 23
    [4, 151, 121, 5, 152, 122],
    [4, 75, 47, 14, 76, 48],
    [11, 54, 24, 14, 55, 25],
    [16, 45, 15, 14, 46, 16],
    // 24
    [6, 147, 117, 4, 148, 118],
    [6, 73, 45, 14, 74, 46],
    [11, 54, 24, 16, 55, 25],
    [30, 46, 16, 2, 47, 17],
    // 25
    [8, 132, 106, 4, 133, 107],
    [8, 75, 47, 13, 76, 48],
    [7, 54, 24, 22, 55, 25],
    [22, 45, 15, 13, 46, 16],
    // 26
    [10, 142, 114, 2, 143, 115],
    [19, 74, 46, 4, 75, 47],
    [28, 50, 22, 6, 51, 23],
    [33, 46, 16, 4, 47, 17],
    // 27
    [8, 152, 122, 4, 153, 123],
    [22, 73, 45, 3, 74, 46],
    [8, 53, 23, 26, 54, 24],
    [12, 45, 15, 28, 46, 16],
    // 28
    [3, 147, 117, 10, 148, 118],
    [3, 73, 45, 23, 74, 46],
    [4, 54, 24, 31, 55, 25],
    [11, 45, 15, 31, 46, 16],
    // 29
    [7, 146, 116, 7, 147, 117],
    [21, 73, 45, 7, 74, 46],
    [1, 53, 23, 37, 54, 24],
    [19, 45, 15, 26, 46, 16],
    // 30
    [5, 145, 115, 10, 146, 116],
    [19, 75, 47, 10, 76, 48],
    [15, 54, 24, 25, 55, 25],
    [23, 45, 15, 25, 46, 16],
    // 31
    [13, 145, 115, 3, 146, 116],
    [2, 74, 46, 29, 75, 47],
    [42, 54, 24, 1, 55, 25],
    [23, 45, 15, 28, 46, 16],
    // 32
    [17, 145, 115],
    [10, 74, 46, 23, 75, 47],
    [10, 54, 24, 35, 55, 25],
    [19, 45, 15, 35, 46, 16],
    // 33
    [17, 145, 115, 1, 146, 116],
    [14, 74, 46, 21, 75, 47],
    [29, 54, 24, 19, 55, 25],
    [11, 45, 15, 46, 46, 16],
    // 34
    [13, 145, 115, 6, 146, 116],
    [14, 74, 46, 23, 75, 47],
    [44, 54, 24, 7, 55, 25],
    [59, 46, 16, 1, 47, 17],
    // 35
    [12, 151, 121, 7, 152, 122],
    [12, 75, 47, 26, 76, 48],
    [39, 54, 24, 14, 55, 25],
    [22, 45, 15, 41, 46, 16],
    // 36
    [6, 151, 121, 14, 152, 122],
    [6, 75, 47, 34, 76, 48],
    [46, 54, 24, 10, 55, 25],
    [2, 45, 15, 64, 46, 16],
    // 37
    [17, 152, 122, 4, 153, 123],
    [29, 74, 46, 14, 75, 47],
    [49, 54, 24, 10, 55, 25],
    [24, 45, 15, 46, 46, 16],
    // 38
    [4, 152, 122, 18, 153, 123],
    [13, 74, 46, 32, 75, 47],
    [48, 54, 24, 14, 55, 25],
    [42, 45, 15, 32, 46, 16],
    // 39
    [20, 147, 117, 4, 148, 118],
    [40, 75, 47, 7, 76, 48],
    [43, 54, 24, 22, 55, 25],
    [10, 45, 15, 67, 46, 16],
    // 40
    [19, 148, 118, 6, 149, 119],
    [18, 75, 47, 31, 76, 48],
    [34, 54, 24, 34, 55, 25],
    [20, 45, 15, 61, 46, 16]
  ];
  const qrRSBlock = function(totalCount, dataCount) {
    const _this2 = {};
    _this2.totalCount = totalCount;
    _this2.dataCount = dataCount;
    return _this2;
  };
  const _this = {};
  const getRsBlockTable = function(typeNumber, errorCorrectionLevel) {
    switch (errorCorrectionLevel) {
      case QRErrorCorrectionLevel.L:
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
      case QRErrorCorrectionLevel.M:
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
      case QRErrorCorrectionLevel.Q:
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
      case QRErrorCorrectionLevel.H:
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
      default:
        return void 0;
    }
  };
  _this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {
    const rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);
    if (typeof rsBlock == "undefined") {
      throw "bad rs block @ typeNumber:" + typeNumber + "/errorCorrectionLevel:" + errorCorrectionLevel;
    }
    const length = rsBlock.length / 3;
    const list = [];
    for (let i = 0; i < length; i += 1) {
      const count = rsBlock[i * 3 + 0];
      const totalCount = rsBlock[i * 3 + 1];
      const dataCount = rsBlock[i * 3 + 2];
      for (let j = 0; j < count; j += 1) {
        list.push(qrRSBlock(totalCount, dataCount));
      }
    }
    return list;
  };
  return _this;
})();
var qrBitBuffer = function() {
  const _buffer = [];
  let _length = 0;
  const _this = {};
  _this.getBuffer = function() {
    return _buffer;
  };
  _this.getAt = function(index) {
    const bufIndex = Math.floor(index / 8);
    return (_buffer[bufIndex] >>> 7 - index % 8 & 1) == 1;
  };
  _this.put = function(num2, length) {
    for (let i = 0; i < length; i += 1) {
      _this.putBit((num2 >>> length - i - 1 & 1) == 1);
    }
  };
  _this.getLengthInBits = function() {
    return _length;
  };
  _this.putBit = function(bit) {
    const bufIndex = Math.floor(_length / 8);
    if (_buffer.length <= bufIndex) {
      _buffer.push(0);
    }
    if (bit) {
      _buffer[bufIndex] |= 128 >>> _length % 8;
    }
    _length += 1;
  };
  return _this;
};
var qrNumber = function(data) {
  const _mode = QRMode.MODE_NUMBER;
  const _data = data;
  const _this = {};
  _this.getMode = function() {
    return _mode;
  };
  _this.getLength = function(buffer) {
    return _data.length;
  };
  _this.write = function(buffer) {
    const data2 = _data;
    let i = 0;
    while (i + 2 < data2.length) {
      buffer.put(strToNum(data2.substring(i, i + 3)), 10);
      i += 3;
    }
    if (i < data2.length) {
      if (data2.length - i == 1) {
        buffer.put(strToNum(data2.substring(i, i + 1)), 4);
      } else if (data2.length - i == 2) {
        buffer.put(strToNum(data2.substring(i, i + 2)), 7);
      }
    }
  };
  const strToNum = function(s) {
    let num2 = 0;
    for (let i = 0; i < s.length; i += 1) {
      num2 = num2 * 10 + chatToNum(s.charAt(i));
    }
    return num2;
  };
  const chatToNum = function(c) {
    if ("0" <= c && c <= "9") {
      return c.charCodeAt(0) - "0".charCodeAt(0);
    }
    throw "illegal char :" + c;
  };
  return _this;
};
var qrAlphaNum = function(data) {
  const _mode = QRMode.MODE_ALPHA_NUM;
  const _data = data;
  const _this = {};
  _this.getMode = function() {
    return _mode;
  };
  _this.getLength = function(buffer) {
    return _data.length;
  };
  _this.write = function(buffer) {
    const s = _data;
    let i = 0;
    while (i + 1 < s.length) {
      buffer.put(
        getCode(s.charAt(i)) * 45 + getCode(s.charAt(i + 1)),
        11
      );
      i += 2;
    }
    if (i < s.length) {
      buffer.put(getCode(s.charAt(i)), 6);
    }
  };
  const getCode = function(c) {
    if ("0" <= c && c <= "9") {
      return c.charCodeAt(0) - "0".charCodeAt(0);
    } else if ("A" <= c && c <= "Z") {
      return c.charCodeAt(0) - "A".charCodeAt(0) + 10;
    } else {
      switch (c) {
        case " ":
          return 36;
        case "$":
          return 37;
        case "%":
          return 38;
        case "*":
          return 39;
        case "+":
          return 40;
        case "-":
          return 41;
        case ".":
          return 42;
        case "/":
          return 43;
        case ":":
          return 44;
        default:
          throw "illegal char :" + c;
      }
    }
  };
  return _this;
};
var qr8BitByte = function(data) {
  const _mode = QRMode.MODE_8BIT_BYTE;
  const _data = data;
  const _bytes = qrcode.stringToBytes(data);
  const _this = {};
  _this.getMode = function() {
    return _mode;
  };
  _this.getLength = function(buffer) {
    return _bytes.length;
  };
  _this.write = function(buffer) {
    for (let i = 0; i < _bytes.length; i += 1) {
      buffer.put(_bytes[i], 8);
    }
  };
  return _this;
};
var qrKanji = function(data) {
  const _mode = QRMode.MODE_KANJI;
  const _data = data;
  const stringToBytes2 = qrcode.stringToBytes;
  !(function(c, code) {
    const test = stringToBytes2(c);
    if (test.length != 2 || (test[0] << 8 | test[1]) != code) {
      throw "sjis not supported.";
    }
  })("\u53CB", 38726);
  const _bytes = stringToBytes2(data);
  const _this = {};
  _this.getMode = function() {
    return _mode;
  };
  _this.getLength = function(buffer) {
    return ~~(_bytes.length / 2);
  };
  _this.write = function(buffer) {
    const data2 = _bytes;
    let i = 0;
    while (i + 1 < data2.length) {
      let c = (255 & data2[i]) << 8 | 255 & data2[i + 1];
      if (33088 <= c && c <= 40956) {
        c -= 33088;
      } else if (57408 <= c && c <= 60351) {
        c -= 49472;
      } else {
        throw "illegal char at " + (i + 1) + "/" + c;
      }
      c = (c >>> 8 & 255) * 192 + (c & 255);
      buffer.put(c, 13);
      i += 2;
    }
    if (i < data2.length) {
      throw "illegal char at " + (i + 1);
    }
  };
  return _this;
};
var byteArrayOutputStream = function() {
  const _bytes = [];
  const _this = {};
  _this.writeByte = function(b) {
    _bytes.push(b & 255);
  };
  _this.writeShort = function(i) {
    _this.writeByte(i);
    _this.writeByte(i >>> 8);
  };
  _this.writeBytes = function(b, off, len) {
    off = off || 0;
    len = len || b.length;
    for (let i = 0; i < len; i += 1) {
      _this.writeByte(b[i + off]);
    }
  };
  _this.writeString = function(s) {
    for (let i = 0; i < s.length; i += 1) {
      _this.writeByte(s.charCodeAt(i));
    }
  };
  _this.toByteArray = function() {
    return _bytes;
  };
  _this.toString = function() {
    let s = "";
    s += "[";
    for (let i = 0; i < _bytes.length; i += 1) {
      if (i > 0) {
        s += ",";
      }
      s += _bytes[i];
    }
    s += "]";
    return s;
  };
  return _this;
};
var base64EncodeOutputStream = function() {
  let _buffer = 0;
  let _buflen = 0;
  let _length = 0;
  let _base64 = "";
  const _this = {};
  const writeEncoded = function(b) {
    _base64 += String.fromCharCode(encode(b & 63));
  };
  const encode = function(n) {
    if (n < 0) {
      throw "n:" + n;
    } else if (n < 26) {
      return 65 + n;
    } else if (n < 52) {
      return 97 + (n - 26);
    } else if (n < 62) {
      return 48 + (n - 52);
    } else if (n == 62) {
      return 43;
    } else if (n == 63) {
      return 47;
    } else {
      throw "n:" + n;
    }
  };
  _this.writeByte = function(n) {
    _buffer = _buffer << 8 | n & 255;
    _buflen += 8;
    _length += 1;
    while (_buflen >= 6) {
      writeEncoded(_buffer >>> _buflen - 6);
      _buflen -= 6;
    }
  };
  _this.flush = function() {
    if (_buflen > 0) {
      writeEncoded(_buffer << 6 - _buflen);
      _buffer = 0;
      _buflen = 0;
    }
    if (_length % 3 != 0) {
      const padlen = 3 - _length % 3;
      for (let i = 0; i < padlen; i += 1) {
        _base64 += "=";
      }
    }
  };
  _this.toString = function() {
    return _base64;
  };
  return _this;
};
var base64DecodeInputStream = function(str) {
  const _str = str;
  let _pos = 0;
  let _buffer = 0;
  let _buflen = 0;
  const _this = {};
  _this.read = function() {
    while (_buflen < 8) {
      if (_pos >= _str.length) {
        if (_buflen == 0) {
          return -1;
        }
        throw "unexpected end of file./" + _buflen;
      }
      const c = _str.charAt(_pos);
      _pos += 1;
      if (c == "=") {
        _buflen = 0;
        return -1;
      } else if (c.match(/^\s$/)) {
        continue;
      }
      _buffer = _buffer << 6 | decode(c.charCodeAt(0));
      _buflen += 6;
    }
    const n = _buffer >>> _buflen - 8 & 255;
    _buflen -= 8;
    return n;
  };
  const decode = function(c) {
    if (65 <= c && c <= 90) {
      return c - 65;
    } else if (97 <= c && c <= 122) {
      return c - 97 + 26;
    } else if (48 <= c && c <= 57) {
      return c - 48 + 52;
    } else if (c == 43) {
      return 62;
    } else if (c == 47) {
      return 63;
    } else {
      throw "c:" + c;
    }
  };
  return _this;
};
var gifImage = function(width, height) {
  const _width = width;
  const _height = height;
  const _data = new Array(width * height);
  const _this = {};
  _this.setPixel = function(x, y, pixel) {
    _data[y * _width + x] = pixel;
  };
  _this.write = function(out) {
    out.writeString("GIF87a");
    out.writeShort(_width);
    out.writeShort(_height);
    out.writeByte(128);
    out.writeByte(0);
    out.writeByte(0);
    out.writeByte(0);
    out.writeByte(0);
    out.writeByte(0);
    out.writeByte(255);
    out.writeByte(255);
    out.writeByte(255);
    out.writeString(",");
    out.writeShort(0);
    out.writeShort(0);
    out.writeShort(_width);
    out.writeShort(_height);
    out.writeByte(0);
    const lzwMinCodeSize = 2;
    const raster = getLZWRaster(lzwMinCodeSize);
    out.writeByte(lzwMinCodeSize);
    let offset = 0;
    while (raster.length - offset > 255) {
      out.writeByte(255);
      out.writeBytes(raster, offset, 255);
      offset += 255;
    }
    out.writeByte(raster.length - offset);
    out.writeBytes(raster, offset, raster.length - offset);
    out.writeByte(0);
    out.writeString(";");
  };
  const bitOutputStream = function(out) {
    const _out = out;
    let _bitLength = 0;
    let _bitBuffer = 0;
    const _this2 = {};
    _this2.write = function(data, length) {
      if (data >>> length != 0) {
        throw "length over";
      }
      while (_bitLength + length >= 8) {
        _out.writeByte(255 & (data << _bitLength | _bitBuffer));
        length -= 8 - _bitLength;
        data >>>= 8 - _bitLength;
        _bitBuffer = 0;
        _bitLength = 0;
      }
      _bitBuffer = data << _bitLength | _bitBuffer;
      _bitLength = _bitLength + length;
    };
    _this2.flush = function() {
      if (_bitLength > 0) {
        _out.writeByte(_bitBuffer);
      }
    };
    return _this2;
  };
  const getLZWRaster = function(lzwMinCodeSize) {
    const clearCode = 1 << lzwMinCodeSize;
    const endCode = (1 << lzwMinCodeSize) + 1;
    let bitLength = lzwMinCodeSize + 1;
    const table = lzwTable();
    for (let i = 0; i < clearCode; i += 1) {
      table.add(String.fromCharCode(i));
    }
    table.add(String.fromCharCode(clearCode));
    table.add(String.fromCharCode(endCode));
    const byteOut = byteArrayOutputStream();
    const bitOut = bitOutputStream(byteOut);
    bitOut.write(clearCode, bitLength);
    let dataIndex = 0;
    let s = String.fromCharCode(_data[dataIndex]);
    dataIndex += 1;
    while (dataIndex < _data.length) {
      const c = String.fromCharCode(_data[dataIndex]);
      dataIndex += 1;
      if (table.contains(s + c)) {
        s = s + c;
      } else {
        bitOut.write(table.indexOf(s), bitLength);
        if (table.size() < 4095) {
          if (table.size() == 1 << bitLength) {
            bitLength += 1;
          }
          table.add(s + c);
        }
        s = c;
      }
    }
    bitOut.write(table.indexOf(s), bitLength);
    bitOut.write(endCode, bitLength);
    bitOut.flush();
    return byteOut.toByteArray();
  };
  const lzwTable = function() {
    const _map = {};
    let _size = 0;
    const _this2 = {};
    _this2.add = function(key) {
      if (_this2.contains(key)) {
        throw "dup key:" + key;
      }
      _map[key] = _size;
      _size += 1;
    };
    _this2.size = function() {
      return _size;
    };
    _this2.indexOf = function(key) {
      return _map[key];
    };
    _this2.contains = function(key) {
      return typeof _map[key] != "undefined";
    };
    return _this2;
  };
  return _this;
};
var createDataURL = function(width, height, getPixel) {
  const gif = gifImage(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      gif.setPixel(x, y, getPixel(x, y));
    }
  }
  const b = byteArrayOutputStream();
  gif.write(b);
  const base64 = base64EncodeOutputStream();
  const bytes3 = b.toByteArray();
  for (let i = 0; i < bytes3.length; i += 1) {
    base64.writeByte(bytes3[i]);
  }
  base64.flush();
  return "data:image/gif;base64," + base64;
};
var qrcode_default = qrcode;
var stringToBytes = qrcode.stringToBytes;

// web/src/panel/ava-subscription-qr.ts
var paths = { pasarguard: /^\/ava\/sub\/[A-Za-z0-9_-]{43}$/, mmd: /^\/ava\/mmd\/sub\/[A-Za-z0-9_-]{43}$/ };
function avaSubscriptionUrl(value, origin, provider = "pasarguard") {
  try {
    const link = new URL(value.trim());
    if (link.origin !== origin || link.protocol !== "https:" || link.username || link.password || link.search || link.hash || !paths[provider].test(link.pathname)) return null;
    return link.origin + link.pathname;
  } catch {
    return null;
  }
}
function paintAvaSubscriptionQr(value, origin, canvas, provider = "pasarguard") {
  const link = avaSubscriptionUrl(value, origin, provider);
  const ctx = canvas.getContext("2d");
  if (!link || !ctx) return false;
  const code = qrcode_default(0, "M");
  code.addData(link, "Byte");
  code.make();
  const modules = code.getModuleCount(), quiet = 4, pixel = 8;
  const size = (modules + quiet * 2) * pixel;
  canvas.width = canvas.height = size;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#000";
  for (let y = 0; y < modules; y++) for (let x = 0; x < modules; x++) {
    if (code.isDark(y, x)) ctx.fillRect((x + quiet) * pixel, (y + quiet) * pixel, pixel, pixel);
  }
  return true;
}

// web/src/panel/ava-mmd-provider.ts
var endpoint = "/api/v1/settings/ava-service/mmd-provider";
var avapath = /^\/ava\/mmd\/sub\/[A-Za-z0-9_-]{43}$/;
function bytes(n) {
  if (n < 1024) return n.toLocaleString("fa-IR") + " B";
  const units = ["KiB", "MiB", "GiB", "TiB", "PiB"];
  let i = 0;
  n /= 1024;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return n.toLocaleString("fa-IR", { maximumFractionDigits: 2 }) + " " + units[i];
}
function syncStatus(data) {
  const warning = data.sync_problem === "reauth" ? "\u0646\u0634\u0633\u062A \u0646\u06CC\u0627\u0632 \u0628\u0647 \u0648\u0631\u0648\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062F\u0627\u0631\u062F. " : data.sync_problem === "unavailable" ? "MMD \u0645\u0648\u0642\u062A\u0627\u064B \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A\u061B \u0622\u062E\u0631\u06CC\u0646 \u0641\u0647\u0631\u0633\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0634\u062F\u0647 \u062D\u0641\u0638 \u0634\u062F\u0647 \u0627\u0633\u062A. " : "";
  return warning + "\u0622\u062E\u0631\u06CC\u0646 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC: " + (data.checked_at ? new Date(data.checked_at).toLocaleString("fa-IR") : "\u2014");
}
function element5(id) {
  return document.querySelector("#" + id);
}
function action(title, fn) {
  const button5 = document.createElement("button");
  button5.type = "button";
  button5.className = "ghost";
  button5.textContent = title;
  button5.onclick = fn;
  return button5;
}
function createMmdProvider(api2, canViewUsers, openUsersPage) {
  const card = element5("avaMmdProvider"), form = element5("avaMmdProviderForm");
  const admin = element5("avaMmdAdminBase"), subscriber = element5("avaMmdSubBase");
  const session = element5("avaMmdSession"), mode = element5("avaMmdAuthMode");
  const loginFields = element5("avaMmdLoginFields"), sessionField = element5("avaMmdSessionField");
  const username = element5("avaMmdUsername"), password = element5("avaMmdPassword"), code = element5("avaMmdCode");
  const sync = element5("avaMmdSync"), clear = element5("avaMmdProviderClear");
  const goUsers = element5("avaMmdGoUsers"), settingsStatus = element5("avaMmdProviderStatus");
  const directory = element5("avaMmdDirectory"), pasar = element5("pasarGuardDirectory-users"), switcher = element5("avaUsersSwitch");
  const mmdTab = element5("avaUsersMmd"), pasarTab = element5("avaUsersPasarGuard");
  const table = element5("avaMmdUserTable"), rows = element5("avaMmdUsers"), pages = element5("avaMmdPages");
  const status2 = element5("avaMmdUsersStatus"), reload = element5("avaMmdReload");
  const searchInput = document.querySelector("#avaMmdUsersSearch");
  const filterEmpty = document.querySelector("#avaMmdUsersFilterEmpty");
  const next = element5("avaMmdNext"), prev = element5("avaMmdPrev");
  const dialog = element5("avaMmdLinkDialog"), output = element5("avaMmdAvaLink");
  const linkStatus = element5("avaMmdLinkStatus"), canvas = element5("avaMmdQrCanvas");
  let selected = "pasar", settingsBusy = false, usersBusy = false, configured = false, page2 = 0, nextPage = null;
  let liveTimer, settingsTimer, settingsVersion = 0, usersVersion = 0, directoryReady = false, linkVersion = 0;
  let searchTimer, directoryRequest;
  const searchQuery = () => searchInput?.value.trim() || "";
  const viewing = () => canViewUsers() && location.hash === "#service-users" && selected === "mmd";
  const get = (offset = 0) => api2(endpoint + (offset ? "?offset=" + offset : ""));
  const change = (body) => api2(endpoint, { method: "POST", body: JSON.stringify(body) });
  function err(e) {
    return e instanceof Error ? e.message : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A MMD \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.";
  }
  function formControls() {
    const withPassword = mode.value === "login";
    form.querySelectorAll("input,button,select").forEach((el3) => el3.disabled = settingsBusy);
    loginFields.hidden = !withPassword;
    sessionField.hidden = withPassword;
    username.disabled = password.disabled = code.disabled = settingsBusy || !withPassword;
    session.disabled = settingsBusy || withPassword;
    sync.disabled = clear.disabled = settingsBusy || !configured;
    goUsers.hidden = !configured;
  }
  function directoryControls() {
    reload.disabled = usersBusy;
    if (searchInput) searchInput.disabled = usersBusy;
    const blocked = usersBusy || !directoryReady;
    prev.disabled = blocked || page2 === 0;
    next.disabled = blocked || nextPage === null;
    rows.querySelectorAll("button").forEach((el3) => el3.disabled = blocked);
  }
  function clearSecrets() {
    session.value = password.value = code.value = "";
  }
  function clearQr() {
    linkVersion++;
    output.value = "";
    canvas.width = canvas.height = 1;
  }
  function hideLink() {
    clearQr();
    linkStatus.textContent = "\u0644\u06CC\u0646\u06A9 \u0631\u0627 \u0641\u0642\u0637 \u0628\u0647 \u0635\u0627\u062D\u0628 \u0627\u0634\u062A\u0631\u0627\u06A9 \u0628\u062F\u0647.";
    if (dialog.open) dialog.close();
  }
  async function loadSettings(passive = false) {
    if (location.protocol !== "https:" || location.hash !== "#settings") return;
    const turn = ++settingsVersion;
    try {
      const data = await get();
      if (turn !== settingsVersion || location.hash !== "#settings" || passive && settingsBusy) return;
      configured = data.configured;
      if (!passive) {
        admin.value = data.admin_base || "";
        subscriber.value = data.subscription_base || "";
      }
      settingsStatus.textContent = configured ? syncStatus(data) : "\u0627\u062A\u0635\u0627\u0644 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
      formControls();
      card.hidden = false;
    } catch (e) {
      if (!passive && !card.hidden) settingsStatus.textContent = err(e);
    }
  }
  async function load() {
    card.hidden = true;
    clearSecrets();
    await loadSettings();
    if (!card.hidden && settingsTimer === void 0) settingsTimer = window.setInterval(() => {
      if (!settingsBusy && configured && !card.hidden) void loadSettings(true);
    }, 3e4);
  }
  async function run(body) {
    if (card.hidden || settingsBusy) return;
    settingsBusy = true;
    formControls();
    settingsStatus.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062C\u0627\u0645\u2026";
    try {
      const pending = change(body);
      delete body.password;
      delete body.code;
      delete body.session;
      const result = await pending;
      if (location.hash !== "#settings") return;
      await loadSettings();
      if (typeof result.count === "number" && !card.hidden)
        settingsStatus.textContent = "\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0634\u062F: " + result.count.toLocaleString("fa-IR") + " \u06A9\u0627\u0631\u0628\u0631.";
    } catch (e) {
      if (location.hash === "#settings" && !card.hidden) settingsStatus.textContent = err(e);
    } finally {
      settingsBusy = false;
      formControls();
    }
  }
  function cell(row, content) {
    const td = row.insertCell();
    td.textContent = content;
    return td;
  }
  function clearSearchTimer() {
    if (searchTimer !== void 0) window.clearTimeout(searchTimer);
    searchTimer = void 0;
  }
  searchInput?.addEventListener("input", () => {
    if (!viewing() || usersBusy) return;
    clearSearchTimer();
    directoryRequest?.abort();
    usersVersion++;
    page2 = 0;
    nextPage = null;
    directoryReady = false;
    table.hidden = pages.hidden = true;
    rows.replaceChildren();
    if (filterEmpty) filterEmpty.hidden = true;
    status2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062C\u0633\u062A\u200C\u0648\u062C\u0648\u06CC \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 MMD\u2026";
    directoryControls();
    searchTimer = window.setTimeout(() => {
      searchTimer = void 0;
      void refreshUsers();
    }, 275);
  });
  function renderUsers(data, query) {
    rows.replaceChildren();
    table.hidden = !data.users.length;
    nextPage = data.next_offset;
    pages.hidden = page2 === 0 && nextPage === null;
    if (filterEmpty) filterEmpty.hidden = !data.configured || !query || data.users.length > 0;
    const count = query && typeof data.total === "number" ? (data.users.length ? (page2 + 1).toLocaleString("fa-IR") + " \u062A\u0627 " + (page2 + data.users.length).toLocaleString("fa-IR") + " \u0627\u0632 " : "") + data.total.toLocaleString("fa-IR") + " \u0646\u062A\u06CC\u062C\u0647 \xB7 " : data.users.length ? "\u0641\u0647\u0631\u0633\u062A MMD \xB7 " : "\u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0631\u0627\u06CC \u0646\u0645\u0627\u06CC\u0634 \u0646\u06CC\u0633\u062A. ";
    status2.textContent = !data.configured ? "\u0627\u0628\u062A\u062F\u0627 \u0627\u062A\u0635\u0627\u0644 MMD \u0631\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062B\u0628\u062A \u06A9\u0646." : count + syncStatus(data);
    for (const entry of data.users) {
      const row = document.createElement("tr");
      const stateText = entry.revoked ? "\u0644\u06CC\u0646\u06A9 \u0644\u063A\u0648 \u0634\u062F\u0647" : entry.enabled ? "\u0641\u0639\u0627\u0644" : "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644";
      const name = cell(row, "");
      const identity = document.createElement("bdi");
      identity.dir = "ltr";
      identity.textContent = entry.name;
      name.append(identity);
      const badge = document.createElement("span");
      badge.className = "pill " + (entry.revoked ? "down" : entry.enabled ? "up" : "warn");
      badge.textContent = stateText;
      cell(row, "").append(badge);
      const quota = entry.quota_bytes === 0 ? "\u0646\u0627\u0645\u062D\u062F\u0648\u062F" : entry.quota_bytes == null ? "\u2014" : bytes(entry.quota_bytes);
      const usageTd = cell(row, "");
      const usageBdi = document.createElement("bdi");
      usageBdi.dir = "ltr";
      usageBdi.textContent = (entry.used_bytes == null ? "\u2014" : bytes(entry.used_bytes)) + " / " + quota;
      usageTd.append(usageBdi);
      cell(row, entry.expiry_ms === 0 ? "\u0628\u062F\u0648\u0646 \u0627\u0646\u0642\u0636\u0627" : entry.expiry_ms == null ? "\u2014" : entry.expiry_ms < 0 ? "\u0627\u0632 \u0627\u0648\u0644\u06CC\u0646 \u0627\u062A\u0635\u0627\u0644" : new Date(entry.expiry_ms).toLocaleDateString("fa-IR"));
      const container = document.createElement("div");
      container.className = "ava-mmd-table-action";
      if (!entry.revoked) container.append(action("\u0646\u0645\u0627\u06CC\u0634 \u0644\u06CC\u0646\u06A9", () => void userAction(entry, "reveal")));
      if (entry.enabled || !entry.revoked) {
        const menu = document.createElement("details"), label3 = document.createElement("summary"), controls = document.createElement("div");
        label3.textContent = "\u0628\u06CC\u0634\u062A\u0631";
        label3.setAttribute("aria-label", "\u0639\u0645\u0644\u06CC\u0627\u062A \u0644\u06CC\u0646\u06A9 " + entry.name);
        controls.className = "actions";
        if (entry.enabled) controls.append(action("\u0635\u062F\u0648\u0631 \u0644\u06CC\u0646\u06A9 \u062C\u062F\u06CC\u062F", () => void userAction(entry, "rotate")));
        if (!entry.revoked) controls.append(action("\u0644\u063A\u0648 \u0644\u06CC\u0646\u06A9", () => void userAction(entry, "revoke")));
        menu.append(label3, controls);
        container.append(menu);
      }
      cell(row, "").append(container);
      rows.append(row);
    }
    directoryReady = true;
    directoryControls();
  }
  async function refreshUsers(offset = 0, passive = false) {
    if (!viewing()) return;
    if (passive && (usersBusy || dialog.open || searchTimer !== void 0 || directoryRequest || directory.contains(document.activeElement))) return;
    clearSearchTimer();
    directoryRequest?.abort();
    const request = new AbortController();
    directoryRequest = request;
    const turn = ++usersVersion, query = searchQuery();
    const fetchPage = (n) => query ? api2(endpoint + "/users/search", { method: "POST", signal: request.signal, body: JSON.stringify({ offset: n, search: query }) }) : api2(endpoint + (n ? "?offset=" + n : ""), { signal: request.signal });
    const current = () => turn === usersVersion && viewing() && (!passive || !usersBusy);
    try {
      let data = await fetchPage(offset);
      if (!current()) return;
      if (offset && !data.users.length) {
        data = await fetchPage(0);
        offset = 0;
        if (!current()) return;
      }
      page2 = offset;
      renderUsers(data, query);
    } catch (e) {
      if (current() && !passive) status2.textContent = err(e);
    } finally {
      if (directoryRequest === request) directoryRequest = void 0;
    }
  }
  function closeDirectory() {
    if (liveTimer !== void 0) {
      clearInterval(liveTimer);
      liveTimer = void 0;
    }
    clearSearchTimer();
    directoryRequest?.abort();
    directoryRequest = void 0;
    if (searchInput) searchInput.value = "";
    usersVersion++;
    directoryReady = false;
    hideLink();
    rows.replaceChildren();
    page2 = 0;
    nextPage = null;
    directory.hidden = true;
  }
  function onPage() {
    if (!canViewUsers() || location.hash !== "#service-users") {
      closeDirectory();
      return;
    }
    switcher.hidden = location.protocol !== "https:";
    pasarTab.setAttribute("aria-pressed", String(selected === "pasar"));
    mmdTab.setAttribute("aria-pressed", String(selected === "mmd"));
    pasar.hidden = selected !== "pasar";
    if (!viewing()) {
      closeDirectory();
      return;
    }
    directory.hidden = false;
    if (liveTimer !== void 0) return;
    table.hidden = pages.hidden = true;
    status2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 MMD\u2026";
    if (!directoryReady) void refreshUsers();
    liveTimer = window.setInterval(() => {
      if (!document.hidden) void refreshUsers(page2, true);
    }, 3e4);
  }
  function close() {
    settingsVersion++;
    if (settingsTimer !== void 0) {
      clearInterval(settingsTimer);
      settingsTimer = void 0;
    }
    card.hidden = true;
    clearSecrets();
    username.value = "";
    configured = false;
    selected = "pasar";
    closeDirectory();
  }
  async function userAction(entry, kind) {
    if (!viewing() || usersBusy || !directoryReady) return;
    if (kind === "rotate" && !confirm("\u0644\u06CC\u0646\u06A9 \u0642\u0628\u0644\u06CC \u0627\u06CC\u0646 \u06A9\u0627\u0631\u0628\u0631 \u0627\u0632 \u0627\u0639\u062A\u0628\u0627\u0631 \u0628\u06CC\u0641\u062A\u062F \u0648 \u0644\u06CC\u0646\u06A9 \u062A\u0627\u0632\u0647 \u0635\u0627\u062F\u0631 \u0634\u0648\u062F\u061F")) return;
    if (kind === "revoke" && !confirm("\u0644\u06CC\u0646\u06A9 Ava \u0627\u06CC\u0646 \u06A9\u0627\u0631\u0628\u0631 \u0644\u063A\u0648 \u0634\u0648\u062F\u061F")) return;
    const turn = ++usersVersion;
    usersBusy = true;
    directoryControls();
    hideLink();
    try {
      const result = await change({ action: kind, id: entry.id });
      if (turn !== usersVersion || !viewing()) return;
      if (kind === "revoke") {
        await refreshUsers(page2);
        return;
      }
      if (!result.path || !avapath.test(result.path)) throw Error("\u0644\u06CC\u0646\u06A9 Ava \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      if (kind === "rotate") await refreshUsers(page2);
      if (!viewing()) return;
      const link = avaSubscriptionUrl(location.origin + result.path, location.origin, "mmd");
      if (!link) throw Error("\u0644\u06CC\u0646\u06A9 Ava \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      paintAvaSubscriptionQr(link, location.origin, canvas, "mmd");
      output.value = link;
      if (!entry.enabled) linkStatus.textContent = "\u0627\u0634\u062A\u0631\u0627\u06A9 \u0641\u0639\u0644\u0627\u064B \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A\u061B \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u067E\u0633 \u0627\u0632 \u0641\u0639\u0627\u0644\u200C\u0634\u062F\u0646 \u062F\u0648\u0628\u0627\u0631\u0647 \u0642\u0627\u0628\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0633\u062A.";
      dialog.showModal();
      selectCopyField(output);
    } catch (e) {
      if (viewing()) status2.textContent = err(e);
    } finally {
      usersBusy = false;
      directoryControls();
    }
  }
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const addresses = { admin_base: admin.value.trim(), subscription_base: subscriber.value.trim() };
    const body = mode.value === "login" ? { ...addresses, action: "login", username: username.value.trim(), password: password.value, code: code.value.trim() } : { ...addresses, action: "configure", session: session.value.trim() };
    clearSecrets();
    void run(body);
  });
  mode.onchange = () => {
    clearSecrets();
    formControls();
  };
  sync.onclick = () => void run({ action: "sync" });
  clear.onclick = () => {
    if (confirm("\u0627\u062A\u0635\u0627\u0644 MMD \u067E\u0627\u06A9 \u0634\u0648\u062F\u061F \u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC Ava \u0628\u0631\u0627\u06CC MMD \u0647\u0645 \u0627\u0632 \u062F\u0633\u062A\u0631\u0633 \u062E\u0627\u0631\u062C \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")) void run({ action: "clear" });
  };
  reload.onclick = () => {
    if (!usersBusy) void refreshUsers(page2);
  };
  prev.onclick = () => {
    if (!usersBusy && directoryReady && page2) void refreshUsers(Math.max(0, page2 - 75));
  };
  next.onclick = () => {
    if (!usersBusy && directoryReady && nextPage !== null) void refreshUsers(nextPage);
  };
  mmdTab.onclick = () => {
    selected = "mmd";
    onPage();
  };
  pasarTab.onclick = () => {
    selected = "pasar";
    onPage();
  };
  goUsers.onclick = () => {
    selected = "mmd";
    openUsersPage();
  };
  element5("avaMmdCloseLink").onclick = hideLink;
  element5("avaMmdCopy").onclick = async () => {
    if (!viewing() || !dialog.open || !output.value) return;
    const turn = linkVersion;
    const current = () => viewing() && dialog.open && linkVersion === turn;
    const ok = await tryCopyText(output.value, output, current);
    if (current()) linkStatus.textContent = ok ? "\u0644\u06CC\u0646\u06A9 \u06A9\u067E\u06CC \u0634\u062F." : "\u06A9\u067E\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0646\u0634\u062F\u061B \u0644\u06CC\u0646\u06A9 \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F\u0647. \u0628\u0627 \u2318C \u06CC\u0627 Ctrl+C \u06A9\u067E\u06CC \u06A9\u0646.";
  };
  element5("avaMmdDownloadQr").onclick = () => {
    if (!viewing() || !dialog.open || !output.value || canvas.width <= 1) return;
    const a = document.createElement("a");
    a.download = "ava-subscription-qr.png";
    a.href = canvas.toDataURL("image/png");
    a.click();
  };
  dialog.addEventListener("cancel", clearQr);
  dialog.addEventListener("close", clearQr);
  window.addEventListener("hashchange", () => {
    if (location.hash !== "#settings") {
      if (settingsTimer !== void 0) {
        clearInterval(settingsTimer);
        settingsTimer = void 0;
      }
      card.hidden = true;
      clearSecrets();
      username.value = "";
      settingsVersion++;
    }
    if (location.hash !== "#service-users") closeDirectory();
  });
  return { load, onPage, close };
}

// web/src/panel/ava-service.ts
var labels3 = {
  not_configured: "\u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647",
  unchecked: "\u06A9\u0644\u06CC\u062F \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0634\u062F \xB7 \u0627\u062A\u0635\u0627\u0644 \u0647\u0646\u0648\u0632 \u0628\u0631\u0631\u0633\u06CC \u0646\u0634\u062F\u0647",
  storage_error: "\u06A9\u0644\u06CC\u062F \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u0642\u0627\u0628\u0644 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0646\u06CC\u0633\u062A",
  checking: "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC\u2026",
  connected: "\u0645\u062A\u0635\u0644 \xB7 \u06A9\u0644\u06CC\u062F API \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F",
  denied: "\u0645\u062A\u0635\u0644 \u0646\u0634\u062F\u061B \u06A9\u0644\u06CC\u062F \u06CC\u0627 \u0645\u062C\u0648\u0632 \u0622\u0646 \u0631\u062F \u0634\u062F",
  tls_error: "\u0645\u062A\u0635\u0644 \u0646\u0634\u062F\u061B \u062E\u0637\u0627\u06CC \u06AF\u0648\u0627\u0647\u06CC HTTPS",
  limited: "\u0645\u062A\u0635\u0644 \u0646\u0634\u062F\u061B \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627",
  unavailable: "\u0645\u062A\u0635\u0644 \u0646\u0634\u062F\u061B \u067E\u0627\u0633\u062E \u0645\u0639\u062A\u0628\u0631 \u0627\u0632 API \u0646\u0631\u0633\u06CC\u062F"
};
function createAvaService(api2, canViewMmdUsers, openUsersPage, onCredentialsChanged) {
  const mmdProvider = createMmdProvider(api2, canViewMmdUsers, openUsersPage);
  const path4 = "/api/v1/settings/ava-service/pasarguard";
  const card = document.querySelector("#avaServiceCard");
  const form = document.querySelector("#avaServiceForm");
  const address = document.querySelector("#pasarGuardPanelUrl");
  const input = document.querySelector("#pasarGuardApiKey");
  const message2 = document.querySelector("#avaServiceStatus");
  const checkedAt = document.querySelector("#avaServiceCheckedAt");
  const clear = document.querySelector("#avaServiceClear");
  const check = document.querySelector("#avaServiceCheck");
  const submit = document.querySelector("#avaServiceSet");
  let ready = false;
  let storageError = false;
  let busy = false;
  function controls() {
    check.disabled = busy || !ready;
    clear.disabled = busy || !ready && !storageError;
    address.disabled = input.disabled = submit.disabled = busy;
  }
  function setBadge(tone, label3, checked = null) {
    message2.className = tone ? "pill " + tone : "pill";
    message2.textContent = label3;
    if (checkedAt) checkedAt.textContent = checked ? "\u0622\u062E\u0631\u06CC\u0646 \u0628\u0631\u0631\u0633\u06CC: " + new Date(checked).toLocaleString("fa-IR") : "";
  }
  function render2(status2) {
    ready = status2.configured;
    storageError = status2.connection === "storage_error";
    address.value = status2.panel_url || "";
    const state2 = status2.connection;
    const tone = state2 === "connected" ? "up" : state2 === "checking" || state2 === "limited" || state2 === "unchecked" ? "warn" : state2 === "not_configured" ? "" : "down";
    if (status2.save_error) {
      setBadge("down", "\u06A9\u0644\u06CC\u062F \u062C\u062F\u06CC\u062F \u0630\u062E\u06CC\u0631\u0647 \u0646\u0634\u062F. " + labels3[status2.save_error] + (ready ? " \u06A9\u0644\u06CC\u062F \u0642\u0628\u0644\u06CC \u0628\u062F\u0648\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u0627\u0633\u062A." : ""));
    } else setBadge(tone, labels3[state2] || labels3.unavailable, status2.checked_at);
    controls();
  }
  async function loadAvaService2() {
    void mmdProvider.load();
    input.value = "";
    card.hidden = true;
    if (location.protocol !== "https:") return;
    try {
      render2(await api2(path4));
      if (location.hash === "#settings") card.hidden = false;
    } catch {
    }
  }
  async function change(action3) {
    if (busy || card.hidden || action3 === "check" && !ready || action3 === "clear" && !ready && !storageError) return;
    const key = input.value.trim();
    const panel_url = address.value.trim();
    if (action3 === "set" && (!key || !panel_url)) return;
    busy = true;
    input.value = "";
    controls();
    if (action3 !== "clear") setBadge("warn", labels3.checking);
    try {
      const status2 = await api2(path4, {
        method: "POST",
        body: JSON.stringify(action3 === "set" ? { action: action3, key, panel_url } : { action: action3 })
      });
      render2(status2);
      if (action3 !== "check" && !status2.save_error) onCredentialsChanged?.();
    } catch {
      setBadge("down", action3 === "set" ? "\u06A9\u0644\u06CC\u062F \u062B\u0628\u062A \u0646\u0634\u062F. \u0622\u062F\u0631\u0633 HTTPS\u060C \u0642\u0627\u0644\u0628 \u06A9\u0644\u06CC\u062F \u0648 \u0627\u0645\u06A9\u0627\u0646 \u0630\u062E\u06CC\u0631\u0647 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F." : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F");
    } finally {
      busy = false;
      controls();
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void change("set");
  });
  clear.addEventListener("click", () => {
    void change("clear");
  });
  check.addEventListener("click", () => {
    void change("check");
  });
  window.addEventListener("hashchange", () => {
    if (location.hash !== "#settings") input.value = "";
  });
  return { loadAvaService: loadAvaService2, syncMmdView: mmdProvider.onPage, closeMmdView: mmdProvider.close };
}

// web/src/panel/mfa.ts
function element6(selector) {
  return document.querySelector(selector);
}
function messageFrom5(error) {
  return error instanceof Error ? error.message : String(error);
}
function createMfaSecurity({ state: state2, api: api2, page: page2, refreshAll: refreshAll2 }) {
  function showRecoveryCodes(codes = []) {
    const output = element6("#mfaRecoveryCodes");
    const panel = element6("#mfaRecoveryPanel");
    if (!output || !panel) return;
    output.innerHTML = codes.map((code) => `<code>${escapeHtml(code)}</code>`).join("");
    panel.hidden = false;
  }
  async function loadMfaSecurity2() {
    try {
      const data = await api2("/api/v1/auth/mfa");
      state2.mfaStatus = data;
      const info2 = element6("#mfaSecurityInfo");
      if (info2) info2.textContent = data.required ? "\u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631\u0647\u0627 \u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0627\u062C\u0628\u0627\u0631\u06CC \u0627\u0633\u062A." : "\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC \u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0631\u0627 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 \u06A9\u0646\u06CC.";
      const secure = location.protocol === "https:";
      const setHidden2 = (selector, hidden) => {
        const node2 = element6(selector);
        if (node2) node2.hidden = hidden;
      };
      setHidden2("#mfaHttpsNotice", secure);
      setHidden2("#mfaTlsAction", secure || state2.role === "mfa_verify");
      setHidden2("#mfaBeginForm", Boolean(data.enabled) || state2.role === "mfa_verify" || !secure);
      setHidden2("#mfaCurrentPasswordField", state2.role === "mfa_setup");
      setHidden2("#mfaEnrollment", true);
      setHidden2("#mfaVerifySessionForm", state2.role !== "mfa_verify");
      setHidden2("#mfaEnabledActions", !data.enabled || state2.role === "mfa_verify");
      setHidden2("#mfaDisableForm", Boolean(data.required) || !data.enabled);
    } catch (error) {
      const info2 = element6("#mfaSecurityInfo");
      if (info2) info2.textContent = messageFrom5(error);
    }
  }
  element6("#mfaTlsSettingsButton")?.addEventListener("click", () => page2("settings"));
  element6("#mfaBeginForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message2 = element6("#mfaActionMessage");
    if (message2) message2.textContent = "";
    try {
      const password = element6("#mfaCurrentPassword")?.value || "";
      const result = await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "begin", current_password: password }) });
      const qr = element6("#mfaQr");
      const key = element6("#mfaManualKey");
      const form = element6("#mfaBeginForm");
      const enrollment = element6("#mfaEnrollment");
      if (qr) qr.src = `data:image/svg+xml;base64,${result.qr_svg_base64 || ""}`;
      if (key) key.textContent = result.secret || "";
      if (form) form.hidden = true;
      if (enrollment) enrollment.hidden = false;
    } catch (error) {
      if (message2) message2.textContent = messageFrom5(error);
    }
  });
  element6("#mfaConfirmForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const form = event.currentTarget;
      const result = await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "confirm", code: new FormData(form).get("code") }) });
      state2.role = result.role || state2.role;
      showRecoveryCodes(result.recovery_codes);
      const enrollment = element6("#mfaEnrollment");
      const enabled = element6("#mfaEnabledActions");
      const message2 = element6("#mfaActionMessage");
      if (enrollment) enrollment.hidden = true;
      if (enabled) enabled.hidden = true;
      if (message2) message2.textContent = "\u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0641\u0639\u0627\u0644 \u0634\u062F.";
    } catch (error) {
      const message2 = element6("#mfaEnrollMessage");
      if (message2) message2.textContent = messageFrom5(error);
    }
  });
  element6("#mfaVerifySessionForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const form = event.currentTarget;
      const result = await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "verify-session", code: new FormData(form).get("code") }) });
      state2.role = result.role || state2.role;
      state2.username = result.username || state2.username;
      page2("overview");
      await refreshAll2();
    } catch (error) {
      const message2 = element6("#mfaVerifyMessage");
      if (message2) message2.textContent = messageFrom5(error);
    }
  });
  element6("#mfaRotateForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const result = await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "rotate-recovery", code: new FormData(form).get("code") }) });
      showRecoveryCodes(result.recovery_codes);
      form.reset();
    } catch (error) {
      const message2 = element6("#mfaActionMessage");
      if (message2) message2.textContent = messageFrom5(error);
    }
  });
  element6("#mfaDisableForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!window.confirm("\u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u0648\u062F\u061F")) return;
    const form = event.currentTarget;
    try {
      const values = Object.fromEntries(new FormData(form));
      await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "disable", ...values }) });
      const message2 = element6("#mfaActionMessage");
      if (message2) message2.textContent = "\u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F.";
      await loadMfaSecurity2();
    } catch (error) {
      const message2 = element6("#mfaActionMessage");
      if (message2) message2.textContent = messageFrom5(error);
    }
  });
  element6("#mfaRecoveryDone")?.addEventListener("click", () => {
    const panel = element6("#mfaRecoveryPanel");
    if (panel) panel.hidden = true;
    if (state2.role === "mfa_setup") state2.role = "admin";
    page2("overview");
    void refreshAll2();
  });
  return { loadMfaSecurity: loadMfaSecurity2 };
}

// web/src/shared/format.ts
function formatBytes(value) {
  let amount2 = Math.max(0, Number(value) || 0);
  const units = ["B", "KB", "MB", "GB", "TB"];
  let unitIndex = 0;
  while (amount2 >= 1024 && unitIndex < units.length - 1) {
    amount2 /= 1024;
    unitIndex += 1;
  }
  return `${amount2.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}
function formatRate(value) {
  let amount2 = Math.max(0, Number(value) || 0);
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let unitIndex = 0;
  while (amount2 >= 1024 && unitIndex < units.length - 1) {
    amount2 /= 1024;
    unitIndex += 1;
  }
  return `${amount2.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}
function formatUptime(value) {
  let seconds = Math.max(0, Number(value) || 0);
  const days = Math.floor(seconds / 86400);
  seconds %= 86400;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  return days ? `${days} \u0631\u0648\u0632 \u0648 ${hours} \u0633\u0627\u0639\u062A` : `${hours} \u0633\u0627\u0639\u062A \u0648 ${minutes} \u062F\u0642\u06CC\u0642\u0647`;
}
function transferTrafficCell(traffic, receivedLabel = "\u2193 \u062F\u0631\u06CC\u0627\u0641\u062A", sentLabel = "\u2191 \u0627\u0631\u0633\u0627\u0644") {
  if (!traffic) return '<span class="muted">\u062F\u0631 \u062D\u0627\u0644 \u062C\u0645\u0639\u200C\u0622\u0648\u0631\u06CC \u0622\u0645\u0627\u0631\u2026</span>';
  const received = formatBytes(traffic.received_bytes);
  const sent = formatBytes(traffic.sent_bytes);
  const total = formatBytes(traffic.total_bytes);
  const server = escapeHtml(traffic.server_id || "\u0633\u0631\u0648\u0631");
  const sampledAt = traffic.checked_at ? new Date(traffic.checked_at * 1e3).toLocaleTimeString("fa-IR") : "\u2014";
  return `<span class="traffic-counter" title="\u0634\u0645\u0627\u0631\u0646\u062F\u0647\u0654 ${server} \xB7 \u0622\u062E\u0631\u06CC\u0646 \u0646\u0645\u0648\u0646\u0647 ${sampledAt}"><span>${receivedLabel} <bdi dir="ltr">${escapeHtml(received)}</bdi></span><span>${sentLabel} <bdi dir="ltr">${escapeHtml(sent)}</bdi></span><small>\u062C\u0645\u0639 <bdi dir="ltr">${escapeHtml(total)}</bdi></small></span>`;
}
function resourceMeter(icon2, label3, percentage, detail) {
  const value = Math.max(0, Math.min(100, Number(percentage) || 0));
  const tone = value >= 90 ? "high" : value >= 75 ? "mid" : "";
  return '<div class="resource-meter"><div class="resource-meter-top"><span class="resource-meter-label"><span class="resource-meter-icon">' + icon2 + "</span>" + label3 + "</span><b>" + value.toFixed(1) + '\u066A</b></div><div class="resource-track"><div class="resource-fill ' + tone + '" style="width:' + value + '%"></div></div><div class="resource-meter-foot">' + detail + "</div></div>";
}

// web/src/panel/forward-model.ts
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function createForwardModel(state2) {
  function tunnelList(serverId) {
    if (serverId === "local") return state2.tunnels.filter((tunnel) => String(tunnel.server_id || "local") === "local");
    return state2.serverStatus.find((server) => server.id === serverId)?.tunnels || [];
  }
  function isIpx(tunnel) {
    const metadata = tunnel.metadata || {};
    if (metadata.manager === "Pango") return metadata.pango_type === "tun" && metadata.pango_transport === "ipx";
    return (tunnel.transport === "backhaul" || tunnel.kind === "backhaul" || metadata.manager === "Backhaul" || metadata.transport === "backhaul") && metadata.carrier === "tun" && metadata.encapsulation === "ipx";
  }
  function peerAddress(tunnel, serverId) {
    const remote = tunnel.metadata?.tun_remote;
    if (remote) return String(remote).split("/")[0];
    if (!isIpx(tunnel)) return "";
    const probed = tunnel.health?.tun_peer_ip;
    if (probed) return probed;
    const peer = state2.tunnels.find((item) => item.id === tunnel.id && String(item.server_id || "local") !== serverId);
    const addresses = peer?.tun_addresses || [];
    const local = addresses.find((item) => isRecord(item) && item.local);
    if (isRecord(local)) return String(local.local);
    const textAddress = addresses.find((item) => typeof item === "string");
    return textAddress || "";
  }
  function tunnelOptions(serverId) {
    return tunnelList(serverId).filter((tunnel) => String(tunnel.server_id || serverId) === serverId && (tunnel.metadata?.tun_remote || isIpx(tunnel)) && tunnel.metadata?.transport !== "erspan" && !(tunnel.metadata?.manager === "Pango" && tunnel.metadata?.pango_type !== "tun"));
  }
  function backendId(backend) {
    return backend.runtime_id || (backend.target_type === "mesh" ? `mesh_${backend.node_id}` : backend.tunnel_id);
  }
  function pathBadge(rule, backend) {
    if (rule.enabled === false) return '<span class="pill warn">\u0645\u062A\u0648\u0642\u0641</span>';
    const service = !state2.forwardStatusServer || state2.forwardStatusServer === (rule.server_id || "local") ? state2.haproxy : null;
    const status2 = service?.active === false ? void 0 : service?.paths?.[rule.id]?.[backendId(backend) || ""];
    const className = status2 === "UP" ? "up" : ["DOWN", "MAINT", "NOLB"].includes(status2 || "") ? "down" : "";
    return `<span class="pill ${className}">${escapeHtml(status2 || (service?.active === false && service.status === "inactive" ? "\u0633\u0631\u0648\u06CC\u0633 \u0645\u062A\u0648\u0642\u0641" : "\u0646\u0627\u0645\u0634\u062E\u0635"))}</span>`;
  }
  return { tunnelList, isIpx, peerAddress, tunnelOptions, backendId, pathBadge };
}

// web/src/panel/forward-feature.ts
function element7(selector) {
  return document.querySelector(selector);
}
function messageFrom6(error) {
  return error instanceof Error ? error.message : String(error);
}
function endpoint2(address, port) {
  return address?.includes(":") ? `[${address}]:${port ?? ""}` : `${address ?? ""}:${port ?? ""}`;
}
function checkedValues(name) {
  return [...document.querySelectorAll(`input[name="${name}"]:checked`)];
}
function createForwardFeature({ state: state2, api: api2, isOpen, refreshAll: refreshAll2, renderProxyLines: renderProxyLines2, tunnelType: tunnelType2 }) {
  const model = createForwardModel(state2);
  let editingForward = null;
  let activeLoad;
  const selectedHost = () => element7("#forwardServer")?.value || "local";
  function stopForwardLoad2(clear = false) {
    activeLoad?.controller.abort();
    activeLoad = void 0;
    if (clear) {
      state2.forwards = [];
      state2.haproxy = null;
      state2.forwardStatusServer = void 0;
      state2.forwardReadOnly = false;
      state2.forwardStatusError = false;
    }
  }
  async function loadForwards2(force = false) {
    if (!isOpen()) return;
    const serverId = selectedHost();
    if (!force && activeLoad?.serverId === serverId) return;
    const switching = Boolean(activeLoad && activeLoad.serverId !== serverId);
    stopForwardLoad2();
    const load = { serverId, controller: new AbortController() };
    activeLoad = load;
    if (force || switching) state2.forwardStatusServer = void 0;
    const current = () => activeLoad === load && isOpen() && selectedHost() === serverId;
    const deadline = window.setTimeout(() => load.controller.abort(), 12e3);
    try {
      renderForwards2();
      const snapshot = await api2(
        "/api/v1/forwards?view=host-status&server_id=" + encodeURIComponent(serverId),
        { signal: load.controller.signal }
      );
      if (!current()) return;
      if (snapshot.server_id !== serverId || !Array.isArray(snapshot.items)) throw new Error("Invalid forward snapshot");
      state2.forwards = snapshot.items;
      state2.haproxy = snapshot.service ?? null;
      state2.forwardReadOnly = Boolean(snapshot.read_only);
      state2.forwardStatusError = false;
    } catch {
      if (!current()) return;
      state2.forwards = [];
      state2.haproxy = null;
      state2.forwardReadOnly = false;
      state2.forwardStatusError = true;
    } finally {
      clearTimeout(deadline);
      if (current()) {
        state2.forwardStatusServer = serverId;
        activeLoad = void 0;
        renderForwards2();
      } else if (activeLoad === load) activeLoad = void 0;
    }
  }
  function renderForwards2() {
    const serverId = selectedHost();
    const selected = state2.forwardStatusServer === serverId;
    const status2 = selected ? state2.haproxy : null;
    const readOnly = selected && Boolean(state2.forwardReadOnly);
    const unavailable = selected && (state2.forwardStatusError || status2?.inventory_available === false);
    const serverLabel = serverId === "local" ? "\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631" : serverId;
    const service = element7("#haproxyServiceState");
    if (service) {
      service.textContent = !selected ? "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u0636\u0639\u06CC\u062A\u2026" : status2?.active ? `HAProxy \u0641\u0639\u0627\u0644 \u0631\u0648\u06CC ${serverLabel}${status2.stats_available === false ? " \xB7 \u0622\u0645\u0627\u0631 \u0632\u0646\u062F\u0647 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A" : ""}` : ["inactive", "failed", "deactivating"].includes(status2?.status || "") ? `HAProxy \u0645\u062A\u0648\u0642\u0641 \u0631\u0648\u06CC ${serverLabel}` : `\u0648\u0636\u0639\u06CC\u062A HAProxy \u0631\u0648\u06CC ${serverLabel} \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A`;
      service.className = `pill ${status2?.active ? "up" : "warn"}`;
    }
    const notice = element7("#forwardReadOnlyNotice");
    if (notice) {
      notice.hidden = !readOnly && !unavailable;
      notice.textContent = unavailable ? "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u06A9\u0627\u0645\u0644 \u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F." : "\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC\u06CC \u062F\u0627\u0631\u062F \u06A9\u0647 \u0627\u0632 \u067E\u0646\u0644 \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0634\u062F\u0647\u200C\u0627\u0646\u062F. \u0628\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u0642\u0648\u0627\u0646\u06CC\u0646 \u0627\u0632 \u0647\u0645\u0627\u0646 \u067E\u0646\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.";
    }
    const submit = element7("#forwardSubmit");
    if (submit) submit.disabled = !selected || readOnly || Boolean(unavailable);
    const jump = element7("#forwardCreateJump");
    if (jump) jump.disabled = !selected || readOnly || Boolean(unavailable) || Boolean(editingForward);
    const choices = element7("#forwardTunnelChoices");
    if (choices) {
      const selectedTunnels = new Set(checkedValues("forward_tunnels").map((input) => input.value));
      const selectedMesh = new Set(checkedValues("forward_mesh_nodes").map((input) => input.value));
      const weights = new Map([...document.querySelectorAll("input[data-forward-weight]")].map((input) => [input.dataset.forwardWeight, input.value]));
      const addresses = new Map([...document.querySelectorAll("input[data-forward-address]")].map((input) => [input.dataset.forwardAddress, input.value]));
      const roles = new Map([...document.querySelectorAll("select[data-forward-role]")].map((select) => [select.dataset.forwardRole, select.value]));
      const algorithm = element7("#forwardForm [name=algorithm]")?.value || "leastconn";
      const failover = algorithm === "first";
      const hint = element7("#forwardAlgorithmHint");
      if (hint) hint.textContent = algorithm === "first" ? "\u062F\u0631 Failover \u062F\u0642\u06CC\u0642\u0627\u064B \u06CC\u06A9 \u0645\u0633\u06CC\u0631 \u0631\u0627 \xAB\u0627\u0635\u0644\u06CC\xBB \u0648 \u0628\u0642\u06CC\u0647 \u0631\u0627 \xAB\u067E\u0634\u062A\u06CC\u0628\u0627\u0646\xBB \u06A9\u0646. \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0641\u0642\u0637 \u0648\u0642\u062A\u06CC \u0645\u0633\u06CC\u0631 \u0627\u0635\u0644\u06CC \u0646\u0627\u0633\u0627\u0644\u0645 \u0628\u0627\u0634\u062F \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0627\u062A\u0635\u0627\u0644\u200C\u0647\u0627\u06CC TCP \u0642\u0637\u0639\u200C\u0634\u062F\u0647 \u0628\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u0645\u0633\u06CC\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0632 \u0627\u0628\u062A\u062F\u0627 \u0648\u0635\u0644 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F." : algorithm === "consistent" ? "\u0647\u0634 \u067E\u0627\u06CC\u062F\u0627\u0631\u060C \u0627\u062A\u0635\u0627\u0644\u200C\u0647\u0627\u06CC \u0647\u0631 IP \u0645\u0628\u062F\u0623 \u0631\u0627 \u0628\u0647 \u0645\u0642\u0635\u062F \u062B\u0627\u0628\u062A\u06CC \u0645\u06CC\u200C\u0641\u0631\u0633\u062A\u062F \u0648 \u0647\u0646\u06AF\u0627\u0645 \u0627\u0636\u0627\u0641\u0647 \u06CC\u0627 \u062D\u0630\u0641 \u0645\u0633\u06CC\u0631\u0647\u0627 \u062C\u0627\u0628\u0647\u200C\u062C\u0627\u06CC\u06CC \u0645\u0642\u0635\u062F\u0647\u0627 \u0631\u0627 \u0645\u062D\u062F\u0648\u062F \u0645\u06CC\u200C\u06A9\u0646\u062F." : algorithm === "source" ? "Source \u0628\u0631 \u0627\u0633\u0627\u0633 IP \u0645\u0628\u062F\u0623 \u0645\u0642\u0635\u062F \u062B\u0627\u0628\u062A\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u06A9\u0646\u062F\u061B \u0628\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u062A\u0639\u062F\u0627\u062F \u0645\u0642\u0635\u062F\u0647\u0627 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u062A\u0639\u062F\u0627\u062F \u0632\u06CC\u0627\u062F\u06CC \u0627\u0632 IP\u0647\u0627 \u0628\u0647 \u0645\u0642\u0635\u062F \u062F\u06CC\u06AF\u0631\u06CC \u0628\u0631\u0648\u0646\u062F." : algorithm === "random" ? "HAProxy \u062F\u0648 \u0645\u0642\u0635\u062F \u0631\u0627 \u062A\u0635\u0627\u062F\u0641\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u0627\u062A\u0635\u0627\u0644 \u0631\u0627 \u0628\u0647 \u06A9\u0645\u200C\u0628\u0627\u0631\u062A\u0631\u0634\u0627\u0646 \u0645\u06CC\u200C\u0641\u0631\u0633\u062A\u062F\u061B \u0648\u0632\u0646 \u0645\u0633\u06CC\u0631\u0647\u0627 \u0647\u0645 \u062F\u0631 \u0627\u0646\u062A\u062E\u0627\u0628 \u0627\u062B\u0631 \u062F\u0627\u0631\u062F." : algorithm === "roundrobin" ? "\u0627\u062A\u0635\u0627\u0644\u200C\u0647\u0627\u06CC \u062C\u062F\u06CC\u062F \u0628\u0647\u200C\u062A\u0631\u062A\u06CC\u0628 \u0628\u06CC\u0646 \u0645\u0642\u0635\u062F\u0647\u0627\u06CC \u0633\u0627\u0644\u0645 \u067E\u062E\u0634 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F\u061B \u0648\u0632\u0646 \u0647\u0631 \u0645\u0633\u06CC\u0631 \u0633\u0647\u0645 \u0622\u0646 \u0631\u0627 \u0645\u0634\u062E\u0635 \u0645\u06CC\u200C\u06A9\u0646\u062F." : "\u0647\u0631 \u0627\u062A\u0635\u0627\u0644 \u062C\u062F\u06CC\u062F \u0628\u0647 \u0645\u0633\u06CC\u0631\u06CC \u0628\u0627 \u06A9\u0645\u062A\u0631\u06CC\u0646 \u062A\u0639\u062F\u0627\u062F \u0627\u062A\u0635\u0627\u0644 \u0641\u0639\u0627\u0644 \u0647\u062F\u0627\u06CC\u062A \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644\u200C\u0647\u0627\u06CC \u0637\u0648\u0644\u0627\u0646\u06CC\u200C\u0645\u062F\u062A \u0645\u0646\u0627\u0633\u0628 \u0627\u0633\u062A.";
      const tunnelHtml = model.tunnelOptions(serverId).map((tunnel) => {
        const id = escapeHtml(tunnel.id);
        const role = roles.get(tunnel.id);
        const peer = model.peerAddress(tunnel, serverId);
        return `<label class="path-option"><input type="checkbox" name="forward_tunnels" value="${id}" ${selectedTunnels.has(tunnel.id) ? "checked" : ""}><b>${id}</b><span class="pill path-type">${escapeHtml(tunnelType2(tunnel))}</span><span class="path-distribution"><span class="path-priority" ${failover ? "" : "hidden"}>\u0646\u0642\u0634 <select data-forward-role="${id}"><option value="primary" ${role !== "backup" ? "selected" : ""}>\u0627\u0635\u0644\u06CC</option><option value="backup" ${role === "backup" ? "selected" : ""}>\u067E\u0634\u062A\u06CC\u0628\u0627\u0646</option></select></span><span class="path-weight-control" ${failover ? "hidden" : ""}>\u0648\u0632\u0646 <input type="number" min="1" max="256" value="${escapeHtml(weights.get(tunnel.id) || "1")}" data-forward-weight="${id}"></span></span><span class="pill path-health ${tunnel.health?.state === "up" ? "up" : tunnel.health?.state === "down" ? "down" : ""}">${escapeHtml(tunnel.health?.state || "\u0646\u0627\u0645\u0634\u062E\u0635")}</span><code>${escapeHtml(peer || "IP \u0645\u0642\u0635\u062F \u0645\u0633\u06CC\u0631 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646")}</code><input class="path-target" type="text" dir="ltr" placeholder="${model.isIpx(tunnel) ? "IP \u0645\u0642\u0635\u062F \u0627\u0632 \u0645\u0633\u06CC\u0631 \u0631\u0627\u0628\u0637 TUN/IPX" : "IP \u0645\u0642\u0635\u062F \u0645\u0633\u06CC\u0631 (\u0627\u062E\u062A\u06CC\u0627\u0631\u06CC)"}" value="${escapeHtml(addresses.get(tunnel.id) || peer)}" data-forward-address="${id}"></label>`;
      }).join("");
      const meshHtml = (state2.routedMesh?.nodes || []).filter((node2) => node2.id !== serverId).map((node2) => {
        const key = `mesh_${node2.id}`;
        const role = roles.get(key);
        return `<label class="path-option"><input type="checkbox" name="forward_mesh_nodes" value="${escapeHtml(node2.id)}" ${selectedMesh.has(node2.id) ? "checked" : ""}><b>${escapeHtml(node2.id)}</b><span class="pill path-type">Mesh</span><span class="path-distribution"><span class="path-priority" ${failover ? "" : "hidden"}>\u0646\u0642\u0634 <select data-forward-role="${escapeHtml(key)}"><option value="primary" ${role !== "backup" ? "selected" : ""}>\u0627\u0635\u0644\u06CC</option><option value="backup" ${role === "backup" ? "selected" : ""}>\u067E\u0634\u062A\u06CC\u0628\u0627\u0646</option></select></span><span class="path-weight-control" ${failover ? "hidden" : ""}>\u0648\u0632\u0646 <input type="number" min="1" max="256" value="${escapeHtml(weights.get(key) || "1")}" data-forward-weight="${escapeHtml(key)}"></span></span><span class="pill path-health ${node2.active ? "up" : "down"}">${node2.active ? "route \u0641\u0639\u0627\u0644" : "route \u063A\u06CC\u0631\u0641\u0639\u0627\u0644"}</span><code>${escapeHtml(node2.mesh_ip || "")}</code></label>`;
      }).join("");
      choices.innerHTML = tunnelHtml || meshHtml ? tunnelHtml + meshHtml : '<div class="empty">\u062A\u0648\u0646\u0644 \u06CC\u0627 \u06AF\u0631\u0647 Mesh \u062F\u06CC\u06AF\u0631\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.</div>';
    }
    const body = element7("#forwardRows");
    if (!body) return;
    const items = selected ? state2.forwards.filter((rule) => (rule.server_id || "local") === serverId) : [];
    const rows = items.map((rule) => {
      const ruleServerId = rule.server_id || "local";
      const tunnelById = new Map(model.tunnelList(ruleServerId).map((tunnel) => [tunnel.id, tunnel]));
      const paths3 = (rule.backends || []).map((backend) => {
        const tunnel = tunnelById.get(backend.tunnel_id || "") || { id: backend.tunnel_id || "" };
        const mesh2 = backend.target_type === "mesh";
        const role = rule.algorithm === "first" ? backend.role === "backup" ? "\u067E\u0634\u062A\u06CC\u0628\u0627\u0646" : "\u0627\u0635\u0644\u06CC" : "";
        const label3 = backend.runtime_id || (mesh2 ? backend.node_id || "" : backend.tunnel_id || "");
        const backendType = backend.runtime_id ? "HAProxy" : mesh2 ? "Mesh" : tunnelType2(tunnel);
        return `<div class="forward-path-item"><div class="forward-path-head"><strong>${escapeHtml(label3)}</strong><span class="pill">${escapeHtml(backendType)}</span>${role ? `<span class="pill path-role">${role}</span>` : ""}${model.pathBadge(rule, backend)}</div><code class="forward-path-address">${escapeHtml(endpoint2(backend.address, backend.port ?? rule.backend_port))}</code></div>`;
      }).join("");
      const algorithm = rule.algorithm === "first" ? "Failover \xB7 \u0627\u0635\u0644\u06CC \u0648 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646" : rule.algorithm === "leastconn" ? "\u06A9\u0645\u062A\u0631\u06CC\u0646 \u0627\u062A\u0635\u0627\u0644" : rule.algorithm === "roundrobin" ? "\u0686\u0631\u062E\u0634\u06CC" : rule.algorithm === "source" ? "\u062B\u0628\u0627\u062A \u0628\u0631 \u0627\u0633\u0627\u0633 IP \u0645\u0628\u062F\u0623" : rule.algorithm === "consistent" ? "\u0647\u0634 \u067E\u0627\u06CC\u062F\u0627\u0631 IP \u0645\u0628\u062F\u0623" : rule.algorithm === "random" ? "\u062A\u0635\u0627\u062F\u0641\u06CC \xB7 \u062F\u0648 \u0627\u0646\u062A\u062E\u0627\u0628" : rule.algorithm || "";
      const listener = rule.enabled === false ? "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644" : status2?.active === false && ["inactive", "failed", "deactivating"].includes(status2.status || "") ? "\u0633\u0631\u0648\u06CC\u0633 \u0645\u062A\u0648\u0642\u0641" : status2?.active && rule.listener_status === "OPEN" ? "\u0634\u0646\u0648\u062F \u0641\u0639\u0627\u0644" : status2?.active && rule.listener_status ? rule.listener_status : status2?.active && status2.stats_available ? "\u0634\u0646\u0648\u062F \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F" : "\u0648\u0636\u0639\u06CC\u062A \u0634\u0646\u0648\u062F \u0646\u0627\u0645\u0634\u062E\u0635";
      const listenerClass = listener === "\u0634\u0646\u0648\u062F \u0641\u0639\u0627\u0644" ? "up" : "warn";
      const actions = rule.runtime_only || readOnly || unavailable ? "<small>\u0641\u0642\u0637 \u0646\u0645\u0627\u06CC\u0634</small>" : `<button class="ghost" data-forward-edit="${escapeHtml(rule.id)}">\u0648\u06CC\u0631\u0627\u06CC\u0634</button><button class="danger" data-forward-delete="${escapeHtml(rule.id)}" data-forward-server="${escapeHtml(ruleServerId)}">\u062D\u0630\u0641</button>`;
      return `<tr class="forward-rule-row"><td class="code"><strong>${escapeHtml(rule.id)}</strong><br><small>${escapeHtml(serverLabel)}</small><br><span class="pill ${listenerClass}">${escapeHtml(listener)}</span></td><td class="code">${escapeHtml(endpoint2(rule.listen_ip, rule.listen_port))}</td><td class="forward-paths-cell"><div class="forward-backend-grid">${paths3}</div></td><td><span class="pill algorithm-pill">${escapeHtml(algorithm)}</span></td><td><div class="forward-actions">${actions}</div></td></tr>`;
    }).join("");
    const empty = !selected ? "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0642\u0648\u0627\u0646\u06CC\u0646\u2026" : unavailable ? "\u0641\u0647\u0631\u0633\u062A \u0642\u0648\u0627\u0646\u06CC\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." : "\u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.";
    body.innerHTML = rows || `<tr><td colspan="6" class="empty">${empty}</td></tr>`;
    for (const row of body.rows) {
      if (row.cells.length < 3) continue;
      const id = row.cells[0].querySelector("strong")?.textContent;
      const rule = items.find((item) => item.id === id);
      const cell = row.insertCell(4);
      cell.className = "traffic-cell";
      cell.innerHTML = transferTrafficCell(rule?.traffic, "\u2193 \u0627\u0632 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646", "\u2191 \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646");
    }
  }
  function resetForwardForm() {
    const form = element7("#forwardForm");
    const server = element7("#forwardServer");
    if (!form || !server) return;
    const serverId = server.value;
    editingForward = null;
    form.reset();
    server.disabled = false;
    server.value = serverId;
    form.elements.namedItem("listen_ip").value = "";
    form.elements.namedItem("id").readOnly = false;
    const submit = element7("#forwardSubmit");
    const cancel = element7("#forwardCancel");
    const message2 = element7("#forwardMessage");
    if (submit) submit.textContent = "\u0633\u0627\u062E\u062A \u0648 \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC";
    if (cancel) cancel.hidden = true;
    if (message2) message2.textContent = "";
    renderForwards2();
    renderProxyLines2();
  }
  function editForward(id) {
    const rule = state2.forwards.find((item) => item.id === id);
    const form = element7("#forwardForm");
    const server = element7("#forwardServer");
    if (!rule || rule.runtime_only || state2.forwardReadOnly || !form || !server) return;
    editingForward = { id: rule.id, server_id: rule.server_id || "local" };
    server.value = editingForward.server_id;
    server.disabled = true;
    renderForwards2();
    const setValue = (name, value) => {
      const field3 = form.elements.namedItem(name);
      if (field3) field3.value = value;
    };
    setValue("id", rule.id);
    form.elements.namedItem("id").readOnly = true;
    setValue("listen_ip", rule.listen_ip || "");
    setValue("listen_port", String(rule.listen_port || ""));
    setValue("backend_port", String(rule.backend_port || ""));
    setValue("algorithm", rule.algorithm || "");
    setValue("proxy_protocol", rule.proxy_protocol || "none");
    setValue("check_send_proxy", String(Boolean(rule.check_send_proxy)));
    setValue("shutdown_sessions", String(Boolean(rule.shutdown_sessions)));
    renderForwards2();
    for (const input of document.querySelectorAll('input[name="forward_tunnels"]')) {
      const backend = rule.backends.find((item) => item.target_type !== "mesh" && item.tunnel_id === input.value);
      input.checked = Boolean(backend);
      const key = input.value;
      const weight = element7(`[data-forward-weight="${CSS.escape(key)}"]`);
      const role = element7(`[data-forward-role="${CSS.escape(key)}"]`);
      const address = element7(`[data-forward-address="${CSS.escape(key)}"]`);
      if (weight) weight.value = String(backend?.weight || 1);
      if (role) role.value = backend?.role || "primary";
      if (address) address.value = backend?.address || "";
    }
    for (const input of document.querySelectorAll('input[name="forward_mesh_nodes"]')) {
      const backend = rule.backends.find((item) => item.target_type === "mesh" && item.node_id === input.value);
      input.checked = Boolean(backend);
      const key = `mesh_${input.value}`;
      const weight = element7(`[data-forward-weight="${CSS.escape(key)}"]`);
      const role = element7(`[data-forward-role="${CSS.escape(key)}"]`);
      if (weight) weight.value = String(backend?.weight || 1);
      if (role) role.value = backend?.role || "primary";
    }
    const submit = element7("#forwardSubmit");
    const cancel = element7("#forwardCancel");
    const message2 = element7("#forwardMessage");
    if (submit) submit.textContent = "\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644";
    if (cancel) cancel.hidden = false;
    if (message2) message2.textContent = "";
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  element7("#forwardForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const tunnelBackends = checkedValues("forward_tunnels").map((input) => {
      const key = input.value;
      return {
        tunnel_id: key,
        weight: Number(element7(`[data-forward-weight="${CSS.escape(key)}"]`)?.value) || 1,
        address: element7(`[data-forward-address="${CSS.escape(key)}"]`)?.value.trim() || void 0,
        role: element7(`[data-forward-role="${CSS.escape(key)}"]`)?.value || "primary"
      };
    });
    const meshBackends = checkedValues("forward_mesh_nodes").map((input) => {
      const key = `mesh_${input.value}`;
      const node2 = state2.routedMesh?.nodes?.find((item) => item.id === input.value);
      return {
        target_type: "mesh",
        node_id: input.value,
        address: node2?.mesh_ip,
        weight: Number(element7(`[data-forward-weight="${CSS.escape(key)}"]`)?.value) || 1,
        role: element7(`[data-forward-role="${CSS.escape(key)}"]`)?.value || "primary"
      };
    });
    const backends = [...tunnelBackends, ...meshBackends];
    const message2 = element7("#forwardMessage");
    const button5 = element7("#forwardSubmit");
    if (!message2 || !button5) return;
    if ((element7("#forwardServer")?.value || "local") === state2.forwardStatusServer && (state2.forwardReadOnly || state2.forwardStatusError)) return;
    if (!backends.length) {
      message2.textContent = "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0645\u0633\u06CC\u0631 \u062A\u0648\u0646\u0644\u06CC \u06CC\u0627 Mesh \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
      return;
    }
    const server = element7("#forwardServer");
    const data = {
      action: editingForward ? "update" : "create",
      server_id: editingForward?.server_id || server?.value || "local",
      id: String(formData.get("id") || "").trim(),
      listen_ip: String(formData.get("listen_ip") || "").trim(),
      listen_port: Number(formData.get("listen_port")),
      backend_port: Number(formData.get("backend_port")),
      algorithm: formData.get("algorithm"),
      proxy_protocol: formData.get("proxy_protocol"),
      check_send_proxy: formData.get("check_send_proxy") === "true",
      shutdown_sessions: formData.get("shutdown_sessions") === "true",
      backends
    };
    button5.disabled = true;
    message2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0648 \u0627\u0639\u0645\u0627\u0644 HAProxy \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647\u2026";
    try {
      const saved = await api2("/api/v1/forwards", { method: "POST", body: JSON.stringify(data) });
      resetForwardForm();
      await Promise.all([loadForwards2(true), refreshAll2()]);
      const skipped = saved.ha_apply?.skipped_ipx_backends || [];
      if (skipped.length) {
        const routes = skipped.map((item) => `${item.rule_id}/${item.tunnel_id}`).join("\u060C ");
        message2.textContent = `\u062A\u063A\u06CC\u06CC\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u061B ${skipped.length} \u0645\u0633\u06CC\u0631 IPX \u0628\u062F\u0648\u0646 route \u0627\u0645\u0646 \u062F\u0631 HAProxy \u0641\u0639\u0627\u0644 \u0646\u0634\u062F (${routes}). \u067E\u0633 \u0627\u0632 \u0627\u0635\u0644\u0627\u062D route \u0648 \u0630\u062E\u06CC\u0631\u0647\u0654 \u062F\u0648\u0628\u0627\u0631\u0647 \u0641\u0639\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F.`;
      }
    } catch (error) {
      message2.textContent = messageFrom6(error);
    } finally {
      renderForwards2();
    }
  });
  element7("#forwardForm [name=algorithm]")?.addEventListener("change", renderForwards2);
  element7("#forwardCancel")?.addEventListener("click", resetForwardForm);
  element7("#forwardCreateJump")?.addEventListener("click", () => {
    const field3 = element7("#forwardForm [name=id]");
    if (field3 && !field3.readOnly) field3.focus();
  });
  element7("#forwardRefresh")?.addEventListener("click", () => {
    void loadForwards2(true);
  });
  element7("#forwardServer")?.addEventListener("change", () => {
    void loadForwards2(true);
  });
  element7("#forwardRows")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const edit = target?.closest("[data-forward-edit]");
    const del = target?.closest("[data-forward-delete]");
    if (edit) {
      editForward(edit.dataset.forwardEdit || "");
      return;
    }
    if (!del || !window.confirm(`\u0642\u0627\u0646\u0648\u0646 ${del.dataset.forwardDelete} \u062D\u0630\u0641 \u0634\u0648\u062F\u061F`)) return;
    try {
      await api2("/api/v1/forwards", { method: "POST", body: JSON.stringify({ action: "delete", id: del.dataset.forwardDelete, server_id: del.dataset.forwardServer || "local" }) });
      await Promise.all([loadForwards2(true), refreshAll2()]);
    } catch (error) {
      window.alert(messageFrom6(error));
    }
  });
  return { renderForwards: renderForwards2, resetForwardForm, loadForwards: loadForwards2, stopForwardLoad: stopForwardLoad2 };
}

// web/src/panel/accounts.ts
function element8(selector) {
  return document.querySelector(selector);
}
function messageFrom7(error) {
  return error instanceof Error ? error.message : String(error);
}
function createAccountsFeature(api2, state2) {
  async function loadAccounts2() {
    const rows = element8("#accountRows");
    if (!rows) return;
    try {
      const result = await api2("/api/v1/admin/accounts", { method: "POST", body: JSON.stringify({ action: "list" }) });
      rows.innerHTML = (result.items || []).map((account) => {
        const name = escapeHtml(account.name);
        const role = escapeHtml(account.role);
        const resetMfa = account.name !== state2.username ? `<button class="ghost" data-reset-mfa="${name}">\u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC MFA</button> ` : "";
        const mfa = account.totp_enabled ? '<span class="pill up">MFA \u0641\u0639\u0627\u0644</span>' : '<span class="pill warn">MFA \u062E\u0627\u0645\u0648\u0634</span>';
        return `<div class="account-list-row"><div class="account-list-identity"><bdi>${name}</bdi><span class="pill"><bdi>${role}</bdi></span>${mfa}</div><div class="account-list-actions">${resetMfa}<button class="ghost" data-password="${name}">\u062A\u063A\u06CC\u06CC\u0631 \u06AF\u0630\u0631\u0648\u0627\u0698\u0647</button></div><div class="account-list-revoke"><button class="danger" data-revoke="${name}">\u0644\u063A\u0648 \u062F\u0633\u062A\u0631\u0633\u06CC</button></div></div>`;
      }).join("") || '<p class="empty">\u06A9\u0627\u0631\u0628\u0631\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647</p>';
    } catch (error) {
      rows.textContent = messageFrom7(error);
    }
  }
  element8("#accountForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const message2 = element8("#accountMessage");
    try {
      await api2("/api/v1/admin/accounts", { method: "POST", body: JSON.stringify({ ...data, action: "create" }) });
      if (message2) message2.textContent = "\u06A9\u0627\u0631\u0628\u0631 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F.";
      form.reset();
      await loadAccounts2();
    } catch (error) {
      if (message2) message2.textContent = messageFrom7(error);
    }
  });
  element8("#accountRows")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const revoke = target.closest("[data-revoke]");
    const passwordButton = target.closest("[data-password]");
    const reset = target.closest("[data-reset-mfa]");
    try {
      if (reset && window.confirm(`\u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC ${reset.dataset.resetMfa} \u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC \u0634\u0648\u062F\u061F \u0646\u0634\u0633\u062A\u200C\u0647\u0627\u06CC \u0627\u0648 \u0644\u063A\u0648 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.`)) {
        await api2("/api/v1/admin/accounts", { method: "POST", body: JSON.stringify({ action: "mfa-reset", name: reset.dataset.resetMfa }) });
        await loadAccounts2();
        return;
      }
      if (passwordButton) {
        const password = window.prompt("\u06AF\u0630\u0631\u0648\u0627\u0698\u0647 \u062C\u062F\u06CC\u062F (\u062D\u062F\u0627\u0642\u0644 \u06F1\u06F2 \u0646\u0648\u06CC\u0633\u0647):");
        if (!password) return;
        await api2("/api/v1/admin/accounts", { method: "POST", body: JSON.stringify({ action: "password", name: passwordButton.dataset.password, password }) });
        await loadAccounts2();
        return;
      }
      if (revoke && window.confirm(`\u062F\u0633\u062A\u0631\u0633\u06CC ${revoke.dataset.revoke} \u0644\u063A\u0648 \u0634\u0648\u062F\u061F`)) {
        await api2("/api/v1/admin/accounts", { method: "POST", body: JSON.stringify({ action: "revoke", name: revoke.dataset.revoke }) });
        await loadAccounts2();
      }
    } catch (error) {
      window.alert(messageFrom7(error));
    }
  });
  return { loadAccounts: loadAccounts2 };
}

// web/src/panel/ava-subscriptions.ts
var path3 = "/api/v1/settings/ava-service/subscriptions";
var toman4 = (n) => new Intl.NumberFormat("fa-IR").format(n) + " \u062A\u0648\u0645\u0627\u0646";
var statusLabels = { pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F", applying: "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u0645\u0627\u0644", review: "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC", approved: "\u062A\u0645\u062F\u06CC\u062F \u0634\u062F", rejected: "\u0631\u062F \u0634\u062F" };
function createAvaSubscriptions(api2, canView) {
  const section = document.querySelector("#pasarGuardDirectory-users");
  const notice = section.querySelector("#avaImportNotice");
  const queue = section.querySelector("#avaRenewalList");
  const refresh = section.querySelector("#avaRefreshRequests");
  const dialog = section.querySelector("#avaQrDialog");
  const dialogStatus = document.createElement("p");
  dialogStatus.className = "help";
  dialogStatus.id = "avaQrCopyStatus";
  dialogStatus.setAttribute("role", "status");
  dialog.querySelector(".actions")?.before(dialogStatus);
  const field3 = section.querySelector("#avaRowLink");
  const canvas = section.querySelector("#avaQrCanvas");
  const copy = section.querySelector("#avaQrCopy");
  const download = section.querySelector("#avaQrDownload");
  const close = section.querySelector("#avaQrClose");
  let pendingLink = null;
  let generation = 0, handlingRenewal = false, dialogVersion = 0;
  const manualCopy = "\u06A9\u067E\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0646\u0634\u062F\u061B \u0644\u06CC\u0646\u06A9 \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F\u0647. \u0628\u0627 \u2318C \u06CC\u0627 Ctrl+C \u06A9\u067E\u06CC \u06A9\u0646.";
  const pricing = section.querySelector("#avaDirectPricing");
  const priceForm = section.querySelector("#avaDirectPricingForm");
  const priceStatus = section.querySelector("#avaDirectPricingStatus");
  const savePrice = priceForm.querySelector("button");
  const priceField = (key) => priceForm.elements.namedItem(key);
  let pricingVersion = 0, savingPrice = false;
  async function loadPricing() {
    if (!canView() || !pricing.open || savingPrice) return;
    const turn = ++pricingVersion;
    savePrice.disabled = true;
    priceStatus.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u062A\u0639\u0631\u0641\u0647\u2026";
    try {
      const data = await api2(path3 + "?direct-pricing=1");
      if (!canView() || turn !== pricingVersion || !pricing.open) return;
      for (const key of ["gb", "day"]) priceField(key).value = data.rates ? String(data.rates[key]) : "";
      priceStatus.textContent = "\u0645\u0627\u0644\u06A9 \u062D\u0633\u0627\u0628\u200C\u0647\u0627 \u062F\u0631 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F: " + data.username;
      savePrice.disabled = false;
    } catch (error) {
      if (canView() && turn === pricingVersion && pricing.open) priceStatus.textContent = error instanceof Error ? error.message : "\u062F\u0631\u06CC\u0627\u0641\u062A \u062A\u0639\u0631\u0641\u0647 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F.";
    }
  }
  pricing.ontoggle = () => {
    if (pricing.open) void loadPricing();
  };
  priceForm.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!canView() || savePrice.disabled || savingPrice) return;
    const gb = priceField("gb").valueAsNumber, day = priceField("day").valueAsNumber;
    if (![gb, day].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12)) return;
    if (!window.confirm("\u062A\u0639\u0631\u0641\u0647\u0654 \u0645\u0634\u062A\u0631\u06CC\u0627\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0630\u062E\u06CC\u0631\u0647 \u0634\u0648\u062F\u061F \u0647\u0631 \u06AF\u06CC\u06AF " + toman4(gb) + "\u061B \u0647\u0631 \u0631\u0648\u0632 " + toman4(day))) return;
    const turn = pricingVersion;
    savingPrice = true;
    savePrice.disabled = true;
    try {
      await post3({ action: "direct_rates", gb, day });
      if (canView() && turn === pricingVersion) {
        priceStatus.textContent = "\u062A\u0639\u0631\u0641\u0647\u0654 \u0645\u0634\u062A\u0631\u06CC\u0627\u0646 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.";
        void loadRenewals();
      }
    } catch (error) {
      if (canView() && turn === pricingVersion) priceStatus.textContent = error instanceof Error ? error.message : "\u0630\u062E\u06CC\u0631\u0647 \u0646\u0634\u062F.";
    } finally {
      savingPrice = false;
      if (canView() && turn === pricingVersion) savePrice.disabled = false;
      else if (canView() && pricing.open) void loadPricing();
    }
  };
  const post3 = (body, sig) => api2(path3, { method: "POST", body: JSON.stringify(body), signal: sig });
  function text(kind, value) {
    const node2 = document.createElement(kind);
    node2.textContent = value;
    return node2;
  }
  function button5(label3, handler) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label3;
    b.onclick = handler;
    return b;
  }
  function clearDialog() {
    dialogVersion++;
    field3.value = "";
    dialogStatus.textContent = "";
    canvas.width = canvas.height = 1;
  }
  dialog.addEventListener("close", () => {
    if (!dialog.open) clearDialog();
  });
  close.onclick = () => {
    dialog.close();
    clearDialog();
  };
  dialog.addEventListener("cancel", clearDialog);
  field3.addEventListener("focus", () => field3.select());
  copy.onclick = async () => {
    if (!canView() || !dialog.open || !field3.value) return;
    const turn = dialogVersion;
    const current = () => canView() && dialog.open && dialogVersion === turn;
    const ok = await tryCopyText(field3.value, field3, current);
    if (current()) dialogStatus.textContent = ok ? "\u0644\u06CC\u0646\u06A9 \u0633\u0627\u0628 \u06A9\u067E\u06CC \u0634\u062F." : manualCopy;
  };
  download.onclick = () => {
    if (!dialog.open || !field3.value || canvas.width <= 1) return;
    const a = document.createElement("a");
    a.download = "ava-subscription-qr.png";
    a.href = canvas.toDataURL("image/png");
    a.click();
  };
  async function reveal(userId, action3) {
    if (!canView() || !Number.isSafeInteger(userId) || userId < 1) return;
    pendingLink?.abort();
    const request = new AbortController();
    pendingLink = request;
    if (dialog.open) {
      dialog.close();
      clearDialog();
    }
    notice.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0644\u06CC\u0646\u06A9 \u0633\u0627\u0628\u2026";
    try {
      const result = await post3({ action: "reveal", id: userId }, request.signal);
      if (!canView() || pendingLink !== request) return;
      if (typeof result.path !== "string" || !/^\/ava\/sub\/[A-Za-z0-9_-]{43}$/.test(result.path)) throw new Error();
      const url = avaSubscriptionUrl(location.origin + result.path, location.origin);
      if (!url) throw new Error();
      if (action3 === "copy") {
        const current = () => canView() && pendingLink === request;
        const ok = await tryCopyText(url, void 0, current);
        if (!current()) return;
        if (ok) {
          notice.textContent = "\u0644\u06CC\u0646\u06A9 \u0633\u0627\u0628 \u06A9\u067E\u06CC \u0634\u062F.";
          return;
        }
      }
      paintAvaSubscriptionQr(url, location.origin, canvas);
      ++dialogVersion;
      field3.value = url;
      dialogStatus.textContent = action3 === "copy" ? "\u0644\u06CC\u0646\u06A9 \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A\u061B \u062F\u0648\u0628\u0627\u0631\u0647 \u0631\u0648\u06CC \xAB\u06A9\u067E\u06CC \u0644\u06CC\u0646\u06A9\xBB \u0628\u0632\u0646." : "";
      dialog.showModal();
      selectCopyField(field3);
      notice.textContent = "";
    } catch (error) {
      if (canView() && pendingLink === request) {
        const reason = error instanceof Error ? error.message : "";
        notice.textContent = reason.includes("Legacy link") ? "\u0644\u06CC\u0646\u06A9 \u0642\u062F\u06CC\u0645\u06CC \u0647\u0645\u0686\u0646\u0627\u0646 \u0645\u0639\u062A\u0628\u0631\u0647\u060C \u0648\u0644\u06CC \u0628\u0639\u062F \u0627\u0632 \u0635\u062F\u0648\u0631 \u0627\u0648\u0644\u06CC\u0647 \u0642\u0627\u0628\u0644 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0646\u06CC\u0633\u062A." : reason.includes("revoked") ? "\u0644\u06CC\u0646\u06A9 \u0627\u06CC\u0646 \u06A9\u0627\u0631\u0628\u0631 \u0642\u0628\u0644\u0627\u064B \u0644\u063A\u0648 \u0634\u062F\u0647." : reason.includes("not yet available") ? "\u0644\u06CC\u0646\u06A9 \u0647\u0646\u0648\u0632 \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647\u061B \u0628\u0639\u062F \u0627\u0632 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646." : "\u0644\u06CC\u0646\u06A9 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A\u061B \u0627\u062A\u0635\u0627\u0644 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u0631\u0648 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.";
      }
    } finally {
      if (pendingLink === request) pendingLink = null;
    }
  }
  async function loadRenewals() {
    if (!canView()) return;
    const turn = ++generation;
    try {
      const data = await api2(path3);
      if (turn !== generation || !canView()) return;
      queue.replaceChildren();
      if (!data.renewals.length) queue.append(text("p", "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0645\u062F\u06CC\u062F\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647."));
      for (const item of data.renewals) {
        const row = document.createElement("div");
        row.className = "ava-sub-row";
        row.append(text("span", item.username + " \xB7 " + (statusLabels[item.status] || "\u0646\u0627\u0645\u0634\u062E\u0635")));
        if (item.status === "pending") {
          const days = document.createElement("input");
          days.type = "number";
          days.min = "1";
          days.max = "366";
          days.step = "1";
          days.placeholder = "\u0631\u0648\u0632";
          days.setAttribute("aria-label", "\u062A\u0639\u062F\u0627\u062F \u0631\u0648\u0632 \u062A\u0645\u062F\u06CC\u062F");
          const apply = async (action3) => {
            if (handlingRenewal || !canView()) return;
            const period = Number(days.value);
            if (action3 === "approve" && (!Number.isInteger(period) || period < 1 || period > 366)) {
              notice.textContent = "\u062A\u0639\u062F\u0627\u062F \u0631\u0648\u0632 \u0631\u0627 \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F3\u06F6\u06F6 \u0648\u0627\u0631\u062F \u06A9\u0646.";
              return;
            }
            if (!window.confirm(action3 === "approve" ? "\u062A\u0645\u062F\u06CC\u062F " + item.username + " \u0628\u0647 \u0645\u062F\u062A " + period + " \u0631\u0648\u0632 \u0627\u0639\u0645\u0627\u0644 \u0634\u0648\u062F\u061F" : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u0631\u062F \u0634\u0648\u062F\u061F")) return;
            handlingRenewal = true;
            try {
              await post3({ action: action3, id: item.id, ...action3 === "approve" ? { days: period } : {} });
              await loadRenewals();
            } catch {
              if (canView()) notice.textContent = "\u062B\u0628\u062A \u0646\u062A\u06CC\u062C\u0647\u0654 \u062A\u0645\u062F\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.";
            } finally {
              handlingRenewal = false;
            }
          };
          if (item.direct) {
            days.min = "0";
            const gb = document.createElement("input");
            gb.type = "number";
            gb.min = "0";
            gb.max = "10000";
            gb.step = "1";
            gb.placeholder = "\u06AF\u06CC\u06AF";
            gb.setAttribute("aria-label", "\u06AF\u06CC\u06AF \u062D\u062C\u0645 \u0627\u0641\u0632\u0648\u062F\u0647");
            row.append(text("span", "\u0645\u0634\u062A\u0631\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645"), days, gb, button5("\u0645\u062D\u0627\u0633\u0628\u0647 \u0648 \u062A\u0623\u06CC\u06CC\u062F \u062A\u0645\u062F\u06CC\u062F", () => void (async () => {
              if (handlingRenewal || !canView()) return;
              const period = Number(days.value), volume = Number(gb.value);
              if (!Number.isInteger(period) || period < 0 || period > 366 || !Number.isInteger(volume) || volume < 0 || volume > 1e4 || !(period || volume)) {
                notice.textContent = "\u062A\u0639\u062F\u0627\u062F \u0631\u0648\u0632 \u06CC\u0627 \u06AF\u06CC\u06AF \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646.";
                return;
              }
              handlingRenewal = true;
              const turn2 = generation, draft = { id: item.id, days: period, gb: volume };
              try {
                const { quote } = await post3({ action: "direct_quote", ...draft });
                if (!canView() || generation !== turn2) return;
                if (!window.confirm("\u062A\u0645\u062F\u06CC\u062F " + item.username + ": " + period + " \u0631\u0648\u0632 \u0648 " + volume + " \u06AF\u06CC\u06AF\n\u0642\u06CC\u0645\u062A \u0641\u0631\u0648\u0634: " + toman4(quote) + "\n\u067E\u0631\u062F\u0627\u062E\u062A\u06CC \u062F\u0631 \u0622\u0648\u0627\u0645\u0634 \u0627\u0646\u062C\u0627\u0645 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F. \u062A\u0645\u062F\u06CC\u062F \u0627\u0639\u0645\u0627\u0644 \u0634\u0648\u062F\u061F")) return;
                await post3({ action: "direct_approve", ...draft, expected: quote });
                if (canView() && generation === turn2) {
                  notice.textContent = "\u062A\u0645\u062F\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u0634\u062F. \u0642\u06CC\u0645\u062A \u0641\u0631\u0648\u0634: " + toman4(quote);
                  await loadRenewals();
                }
              } catch (error) {
                if (canView() && generation === turn2) notice.textContent = error instanceof Error ? error.message : "\u062A\u0645\u062F\u06CC\u062F \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F.";
              } finally {
                handlingRenewal = false;
              }
            })()));
          } else if (data.paid_mode) row.append(text("span", "\u062A\u0623\u06CC\u06CC\u062F \u0627\u0632 \u062D\u0633\u0627\u0628 \u0627\u062F\u0645\u06CC\u0646 \u0645\u0633\u0626\u0648\u0644 \u0648 \u06A9\u06CC\u0641 \u067E\u0648\u0644 \u0627\u0648 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F."));
          else row.append(days, button5("\u062A\u0623\u06CC\u06CC\u062F \u062A\u0645\u062F\u06CC\u062F", () => void apply("approve")));
          row.append(button5("\u0631\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A", () => void apply("reject")));
        }
        queue.append(row);
      }
    } catch {
      if (turn === generation && canView()) {
        queue.replaceChildren(text("p", "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u062A\u0645\u062F\u06CC\u062F \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A."));
      }
    }
  }
  refresh.onclick = () => void loadRenewals();
  return {
    reveal,
    open() {
      void loadRenewals();
    },
    close() {
      ++generation;
      pendingLink?.abort();
      pendingLink = null;
      queue.replaceChildren();
      notice.textContent = "";
      if (dialog.open) dialog.close();
      clearDialog();
    }
  };
}

// web/src/panel/pasarguard-user-row.ts
var labels4 = {
  en: {
    active: "Active",
    disabled: "Disabled",
    limited: "Limited",
    expired: "Expired",
    on_hold: "On Hold",
    unknown: "Unknown",
    by: "Created by",
    total: "Total",
    infinity: "Unlimited",
    expires: "Expires in",
    activity: "Recent traffic",
    noActivity: "No recent traffic reported",
    usage: "Traffic usage",
    copy: "Copy subscription link",
    link: "Show subscription link and QR",
    details: "More actions",
    expiry: "Expiration"
  },
  fa: {
    active: "\u0641\u0639\u0627\u0644",
    disabled: "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644",
    limited: "\u0633\u0642\u0641 \u0645\u0635\u0631\u0641",
    expired: "\u0645\u0646\u0642\u0636\u06CC",
    on_hold: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631",
    unknown: "\u0646\u0627\u0645\u0634\u062E\u0635",
    by: "\u0633\u0627\u062E\u062A\u0647\u200C\u0634\u062F\u0647 \u062A\u0648\u0633\u0637",
    total: "\u0645\u0635\u0631\u0641 \u06A9\u0644",
    infinity: "\u0646\u0627\u0645\u062D\u062F\u0648\u062F",
    expires: "\u062A\u0627 \u0627\u0646\u0642\u0636\u0627:",
    activity: "\u062A\u0631\u0627\u0641\u06CC\u06A9 \u0627\u062E\u06CC\u0631",
    noActivity: "\u062A\u0631\u0627\u0641\u06CC\u06A9 \u0627\u062E\u06CC\u0631\u06CC \u06AF\u0632\u0627\u0631\u0634 \u0646\u0634\u062F\u0647",
    usage: "\u0645\u0635\u0631\u0641 \u062A\u0631\u0627\u0641\u06CC\u06A9",
    copy: "\u06A9\u067E\u06CC \u0644\u06CC\u0646\u06A9 \u0633\u0627\u0628",
    link: "\u0646\u0645\u0627\u06CC\u0634 \u0644\u06CC\u0646\u06A9 \u0648 QR \u0633\u0627\u0628",
    details: "\u06AF\u0632\u06CC\u0646\u0647\u200C\u0647\u0627\u06CC \u0628\u06CC\u0634\u062A\u0631",
    expiry: "\u062A\u0627\u0631\u06CC\u062E \u0627\u0646\u0642\u0636\u0627"
  }
};
var paths2 = {
  link: "M10 13a5 5 0 0 0 7.5 0l3-3a5 5 0 0 0-7-7l-1.7 1.7 M14 11a5 5 0 0 0-7.5 0l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  copy: "M9 9h12v12H9z M15 5V3H3v12h2",
  details: "M12 5h.01 M12 12h.01 M12 19h.01",
  active: "M3 9a14 14 0 0 1 18 0 M6 13a9 9 0 0 1 12 0 M9 17a4 4 0 0 1 6 0 M12 20h.01",
  clock: "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0 M12 6v6l4 2"
};
function element9(kind, name, value) {
  const node2 = document.createElement(kind);
  if (name) node2.className = name;
  if (value !== void 0) node2.textContent = value;
  return node2;
}
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path4 = document.createElementNS(ns, "path");
  path4.setAttribute("d", paths2[name]);
  svg.append(path4);
  return svg;
}
function action2(name, label3, handler) {
  const button5 = element9("button", "ava-user-action");
  button5.type = "button";
  button5.title = label3;
  button5.setAttribute("aria-label", label3);
  button5.append(icon(name));
  button5.addEventListener("click", handler);
  return button5;
}
function num(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
function directoryUsage(used, limit) {
  return num(used) && num(limit) && limit > 0 ? Math.min(100, used / limit * 100) : null;
}
function bytes2(value, locale) {
  if (!num(value)) return "\u2014";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let amount2 = value, unit = 0;
  while (amount2 >= 1024 && unit < units.length - 1) {
    amount2 /= 1024;
    unit++;
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(amount2) + " " + units[unit];
}
function createDirectoryUserRow(item, openLink, now = Date.now()) {
  const lang = document.documentElement.lang.startsWith("en") ? "en" : "fa";
  const t = labels4[lang];
  const locale = lang === "en" ? "en" : "fa-IR";
  const row = element9("li", "ava-user-row");
  const activity = Date.parse(item.last_activity ?? "");
  const recent = activity <= now && now - activity <= 12e4;
  const dot = element9("span", "ava-user-dot" + (recent ? " is-recent" : ""));
  dot.setAttribute("role", "img");
  dot.setAttribute("aria-label", recent ? t.activity : t.noActivity);
  dot.title = recent ? t.activity : t.noActivity;
  const identity = element9("div", "ava-user-identity");
  const title = element9("div", "ava-user-title");
  title.append(element9("bdi", "ava-user-name", item.username));
  if (num(item.id) && item.id > 0) title.append(element9("bdi", "ava-user-id", "#" + item.id));
  identity.append(title);
  if (item.operator) {
    const owner = element9("div", "ava-user-owner");
    owner.append(t.by + " ", element9("bdi", "", item.operator));
    identity.append(owner);
  }
  const status2 = element9("div", "ava-user-state");
  const state2 = ["active", "disabled", "limited", "expired", "on_hold"].find((v) => v === item.status) ?? "unknown";
  const badge = element9("span", "ava-user-badge is-" + state2);
  if (state2 === "active" || state2 === "on_hold") badge.append(icon(state2 === "active" ? "active" : "clock"));
  badge.append(t[state2]);
  status2.append(badge);
  const expiry = Date.parse(item.expires_at ?? "");
  if (Number.isFinite(expiry) && state2 !== "on_hold") {
    const days = Math.ceil((expiry - now) / 864e5);
    const expiryText = days > 0 ? t.expires + " " + new Intl.NumberFormat(locale, { style: "unit", unit: "day", unitDisplay: "long" }).format(days) : t.expired;
    const time = element9("time", "ava-user-expiry", expiryText);
    time.dateTime = new Date(expiry).toISOString();
    time.title = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(expiry);
    if (expiry > now || state2 !== "expired") status2.append(time);
  }
  const traffic = element9("div", "ava-user-traffic");
  const progress = element9("progress", "ava-user-meter");
  const percent = directoryUsage(item.used_bytes, item.limit_bytes);
  progress.max = 100;
  progress.value = percent ?? 0;
  progress.setAttribute("aria-label", t.usage + ": " + item.username);
  if (percent === null) progress.setAttribute("aria-hidden", "true");
  const totals = element9("div", "ava-user-totals");
  const usage = element9("span", "ava-user-usage");
  usage.dir = "ltr";
  usage.append(
    element9("bdi", "", bytes2(item.used_bytes, locale)),
    " / ",
    item.limit_bytes === 0 ? t.infinity : element9("bdi", "", bytes2(item.limit_bytes, locale))
  );
  const lifetime = element9("span", "ava-user-lifetime");
  lifetime.append(t.total + ": ", element9("bdi", "", bytes2(item.total_bytes, locale)));
  totals.append(usage, lifetime);
  traffic.append(progress, totals);
  const tools = element9("div", "ava-user-tools");
  const id = item.id;
  if (num(id) && id > 0) {
    tools.append(
      action2("link", t.link, () => openLink(id, "show")),
      action2("copy", t.copy, () => openLink(id, "copy"))
    );
  }
  const more = element9("details", "ava-user-more");
  const summary = element9("summary", "ava-user-action");
  summary.title = t.details;
  summary.setAttribute("aria-label", t.details);
  summary.append(icon("details"));
  const info2 = element9("div", "ava-user-popover");
  info2.append(
    element9("bdi", "ava-user-name", item.username),
    element9("span", "", recent ? t.activity : t.noActivity)
  );
  if (Number.isFinite(expiry)) {
    info2.append(element9("span", "", t.expiry + ": " + new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(expiry)));
  }
  more.append(summary, info2);
  tools.append(more);
  row.append(dot, identity, status2, traffic, tools);
  return row;
}

// web/src/panel/pasarguard-directory.ts
var sortKeys = ["username", "status", "expire", "usage"];
var sortCopy = {
  en: {
    username: "Username",
    status: "Status",
    expire: "Expiry",
    usage: "Data usage",
    asc: "ascending",
    desc: "descending",
    group: "Sort PasarGuard users"
  },
  fa: {
    username: "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC",
    status: "\u0648\u0636\u0639\u06CC\u062A",
    expire: "\u0627\u0646\u0642\u0636\u0627",
    usage: "\u0645\u0635\u0631\u0641 \u062F\u0627\u062F\u0647",
    asc: "\u0635\u0639\u0648\u062F\u06CC",
    desc: "\u0646\u0632\u0648\u0644\u06CC",
    group: "\u0645\u0631\u062A\u0628\u200C\u0633\u0627\u0632\u06CC \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F"
  }
};
var statuses = {
  active: "\u0641\u0639\u0627\u0644",
  disabled: "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644",
  limited: "\u0645\u062D\u062F\u0648\u062F",
  expired: "\u0645\u0646\u0642\u0636\u06CC",
  on_hold: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631"
};
function createPasarGuardDirectory(api2, canView, openLink, editWallet) {
  const loaders = /* @__PURE__ */ new Map();
  const clearers = [];
  for (const kind of ["users", "admins"]) {
    const section = document.querySelector("#pasarGuardDirectory-" + kind);
    if (!section) continue;
    const message2 = section.querySelector('[role="status"]');
    const list = section.querySelector("ul");
    list.hidden = true;
    const actions = section.querySelector(".directory-pagination");
    const prev = section.querySelector("[data-directory-prev]");
    const next = section.querySelector("[data-directory-next]");
    const retry = section.querySelector("[data-directory-retry]");
    const sortGroup = section.querySelector("[data-directory-sort-group]");
    const sortButtons = Array.from(sortGroup?.querySelectorAll("[data-directory-sort]") ?? []);
    const searchInput = kind === "users" ? section.querySelector("#pasarGuardUsersSearch") : null;
    const statusFilter = kind === "users" ? section.querySelector("#pasarGuardUsersStatusFilter") : null;
    const filterEmpty = kind === "users" ? section.querySelector("#pasarGuardUsersFilterEmpty") : null;
    let sort = "username";
    let direction = "asc";
    const renderSort = () => {
      const t = document.documentElement.lang.startsWith("en") ? sortCopy.en : sortCopy.fa;
      sortGroup?.setAttribute("aria-label", t.group);
      for (const button5 of sortButtons) {
        const key = sortKeys.find((value) => value === button5.dataset.directorySort);
        if (!key) continue;
        const selected = key === sort;
        button5.setAttribute("aria-pressed", String(selected));
        button5.setAttribute("aria-label", selected ? `${t[key]} \xB7 ${t[direction]}` : t[key]);
        button5.querySelector("span").textContent = t[key];
        button5.querySelector("i").textContent = !selected ? "\u2195" : direction === "asc" ? "\u2191" : "\u2193";
      }
    };
    let trail = [];
    let nextOffset = null;
    let offset = 0;
    let loadedOnce = false;
    let awaitingFirstSync = false;
    let pending = null;
    let timer = null;
    let searchTimer = null;
    const stop = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (searchTimer !== null) clearTimeout(searchTimer);
      searchTimer = null;
      pending?.abort();
      pending = null;
      retry.disabled = false;
    };
    const resetRows = () => {
      list.replaceChildren();
      list.inert = false;
      list.hidden = true;
      actions.hidden = true;
      if (filterEmpty) filterEmpty.hidden = true;
      nextOffset = null;
    };
    const clear = () => {
      stop();
      resetRows();
      loadedOnce = false;
      awaitingFirstSync = false;
      offset = 0;
      trail = [];
      message2.textContent = "";
      if (searchInput) searchInput.value = "";
      if (statusFilter) statusFilter.value = "all";
    };
    clearers.push(clear);
    const load = async (target, history, automatic = false) => {
      stop();
      if (!canView(kind)) {
        clear();
        return;
      }
      renderSort();
      if (!automatic && list.hidden) message2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0641\u0647\u0631\u0633\u062A \u0627\u0632 \u0622\u0648\u0627\u0645\u0634\u2026";
      const request = new AbortController();
      pending = request;
      retry.disabled = true;
      try {
        const query = new URLSearchParams({ offset: String(target) });
        if (kind === "users") {
          query.set("sort", sort);
          query.set("direction", direction);
        }
        const search = searchInput?.value.trim() || "";
        const status2 = statusFilter?.value || "all";
        const filtered = kind === "users" && (!!search || status2 !== "all");
        const base = "/api/v1/settings/ava-service/directory/" + kind;
        const response = await api2(filtered ? base + "/search" : base + "?" + query, filtered ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: request.signal,
          body: JSON.stringify({ offset: target, sort, direction, search, status: status2 })
        } : { signal: request.signal });
        if (pending !== request || !canView(kind)) return;
        offset = target;
        trail = history;
        loadedOnce = true;
        awaitingFirstSync = response.state === "syncing";
        if (response.state === "syncing" || response.state === "unavailable") {
          resetRows();
          message2.textContent = response.state === "syncing" ? "\u0622\u0648\u0627\u0645\u0634 \u062F\u0631 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0627\u0648\u0644\u06CC\u0646 \u0641\u0647\u0631\u0633\u062A \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u0631\u0627 \u0622\u0645\u0627\u062F\u0647 \u0645\u06CC\u200C\u06A9\u0646\u062F." : "\u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u0628\u0648\u062F \u0648 \u0647\u0646\u0648\u0632 \u0641\u0647\u0631\u0633\u062A\u06CC \u0630\u062E\u06CC\u0631\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0622\u0648\u0627\u0645\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u0645\u06CC\u200C\u06A9\u0646\u062F.";
          return;
        }
        if (response.state === "unconfigured") {
          resetRows();
          message2.textContent = "\u0627\u0628\u062A\u062F\u0627 \u0622\u062F\u0631\u0633 \u067E\u0646\u0644 \u0648 \u06A9\u0644\u06CC\u062F \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u0631\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u0631\u0648\u06CC\u0633 \u0622\u0648\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.";
          return;
        }
        if (response.state === "forbidden") {
          resetRows();
          message2.textContent = kind === "admins" ? "\u06A9\u0644\u06CC\u062F \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A \u06CC\u0627 \u0645\u062C\u0648\u0632 \u062E\u0648\u0627\u0646\u062F\u0646 \u0645\u062F\u06CC\u0631\u0627\u0646 \u0631\u0627 \u0646\u062F\u0627\u0631\u062F." : "\u06A9\u0644\u06CC\u062F \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A \u06CC\u0627 \u0645\u062C\u0648\u0632 \u062E\u0648\u0627\u0646\u062F\u0646 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0631\u0627 \u0646\u062F\u0627\u0631\u062F.";
          return;
        }
        if (response.state !== "connected" || !Array.isArray(response.items)) throw new Error("Invalid directory");
        if (!response.items.length && target > 0) {
          void load(history[history.length - 1] ?? 0, history.slice(0, -1), automatic);
          return;
        }
        nextOffset = response.next_offset;
        const rows = document.createDocumentFragment();
        for (const item of response.items) {
          if (kind === "users") {
            const userRow = createDirectoryUserRow(item, openLink);
            rows.append(userRow);
            continue;
          }
          const row = document.createElement("li");
          const username = document.createElement("bdi");
          username.textContent = item.username;
          row.append(username);
          if (item.status && Object.prototype.hasOwnProperty.call(statuses, item.status)) {
            row.append(" \xB7 ", statuses[item.status]);
          }
          if (editWallet && typeof item.id === "number" && item.wallet) {
            const metadata = item.wallet, id = item.id;
            row.className = "ava-admin-wallet-row";
            const amount2 = document.createElement("span");
            amount2.className = "help";
            const toman5 = (n) => new Intl.NumberFormat("fa-IR").format(n) + " \u062A\u0648\u0645\u0627\u0646";
            amount2.textContent = metadata.mode === "external" ? "\u06A9\u0646\u062A\u0631\u0644 \u0645\u0627\u0644\u06CC \u0628\u06CC\u0631\u0648\u0646\u06CC \xB7 \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631 \u06A9\u0644" : "\u06A9\u06CC\u0641 \u067E\u0648\u0644\u200C\u062F\u0627\u0631 \xB7 \u0645\u0648\u062C\u0648\u062F\u06CC: " + toman5(metadata.balance) + " \xB7 " + (metadata.rates ? (metadata.custom ? "\u062A\u0639\u0631\u0641\u0647\u0654 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC" : "\u062A\u0639\u0631\u0641\u0647\u0654 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636") + ": \u06AF\u06CC\u06AF " + toman5(metadata.rates.gb) + " / \u0631\u0648\u0632 " + toman5(metadata.rates.day) : "\u062A\u0639\u0631\u0641\u0647 \u062A\u0639\u06CC\u06CC\u0646 \u0646\u0634\u062F\u0647");
            const edit = document.createElement("button");
            edit.type = "button";
            edit.className = "ghost";
            edit.textContent = "\u062A\u0646\u0638\u06CC\u0645 \u0646\u0648\u0639 \u0648 \u06A9\u06CC\u0641 \u067E\u0648\u0644";
            edit.setAttribute("aria-label", "\u062A\u0646\u0638\u06CC\u0645 \u0646\u0648\u0639 \u0648 \u06A9\u06CC\u0641 \u067E\u0648\u0644 " + item.username);
            edit.onclick = () => {
              if (canView(kind)) editWallet({ id, username: item.username, wallet: metadata });
            };
            row.append(amount2, edit);
          }
          rows.append(row);
        }
        const html = Array.from(rows.children).map((row) => row.outerHTML).join("");
        if (html !== list.innerHTML) list.replaceChildren(rows);
        list.inert = false;
        list.hidden = response.items.length === 0;
        if (filterEmpty) filterEmpty.hidden = !filtered || response.items.length > 0;
        message2.textContent = response.items.length ? `${target + 1} \u062A\u0627 ${target + response.items.length} \u0627\u0632 ${response.total}` : filtered ? "\u06F0 \u0646\u062A\u06CC\u062C\u0647" : "\u062D\u0633\u0627\u0628\u06CC \u0628\u0631\u0627\u06CC \u0646\u0645\u0627\u06CC\u0634 \u0646\u06CC\u0633\u062A.";
        if (kind === "users" && response.stale) {
          message2.textContent += " \xB7 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F\u061B \u0622\u062E\u0631\u06CC\u0646 \u0641\u0647\u0631\u0633\u062A \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.";
          list.inert = true;
        }
        prev.disabled = history.length === 0;
        next.disabled = nextOffset === null;
        actions.hidden = prev.disabled && next.disabled;
      } catch {
        if (pending === request && canView(kind)) {
          message2.textContent = list.hidden ? "\u0641\u0647\u0631\u0633\u062A \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u0627\u06CC\u0646 \u0628\u062E\u0634 \u0641\u0642\u0637 \u0631\u0648\u06CC \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A." : "\u062F\u0631\u06CC\u0627\u0641\u062A \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062C\u062F\u06CC\u062F \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F\u061B \u0641\u0647\u0631\u0633\u062A \u0642\u0628\u0644\u06CC \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.";
          if (!list.hidden) {
            list.inert = true;
          }
        }
      } finally {
        if (pending === request) {
          retry.disabled = false;
          pending = null;
          if (canView(kind)) timer = setTimeout(function refresh() {
            if (!canView(kind)) return;
            if (document.hidden) {
              timer = setTimeout(refresh, 3e4);
              return;
            }
            void load(offset, trail, true);
          }, awaitingFirstSync ? 5e3 : 3e4);
        }
      }
    };
    const filterChanged = (delay) => {
      if (!canView(kind)) return;
      stop();
      offset = 0;
      trail = [];
      resetRows();
      message2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u062F\u0631 \u0641\u0647\u0631\u0633\u062A \u06A9\u0627\u0631\u0628\u0631\u0627\u0646\u2026";
      searchTimer = setTimeout(() => {
        searchTimer = null;
        void load(0, []);
      }, delay);
    };
    searchInput?.addEventListener("input", () => filterChanged(275));
    statusFilter?.addEventListener("change", () => filterChanged(0));
    for (const button5 of sortButtons) {
      button5.addEventListener("click", () => {
        if (!canView(kind)) return;
        const key = sortKeys.find((value) => value === button5.dataset.directorySort);
        if (!key) return;
        direction = key === sort ? direction === "asc" ? "desc" : "asc" : key === "usage" ? "desc" : "asc";
        sort = key;
        offset = 0;
        trail = [];
        resetRows();
        void load(0, []);
      });
    }
    next.addEventListener("click", () => {
      if (nextOffset !== null) void load(nextOffset, [...trail, offset]);
    });
    prev.addEventListener("click", () => {
      if (trail.length) void load(trail[trail.length - 1], trail.slice(0, -1));
    });
    retry.addEventListener("click", () => {
      void load(offset, trail);
    });
    loaders.set(kind, () => {
      if (!canView(kind)) {
        clear();
        return;
      }
      if (kind === "users" && (loadedOnce || pending)) return;
      clear();
      void load(0, []);
    });
  }
  return {
    loadPasarGuardDirectory: (kind) => loaders.get(kind)?.(),
    clearPasarGuardDirectory: () => clearers.forEach((clear) => clear())
  };
}

// web/src/panel/proxy-features.ts
function element10(selector) {
  return document.querySelector(selector);
}
function messageFrom8(error) {
  return error instanceof Error ? error.message : String(error);
}
function proxyServicePresentation(service, context = {}) {
  if (context.pending) return { tone: "", label: "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u0636\u0639\u06CC\u062A\u2026" };
  if (service?.state === "unreachable") return { tone: "warn", label: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0633\u0631\u0648\u0631 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F" };
  if (service?.state === "failed" || service?.state === "inactive" && service.result && service.result !== "success") {
    return { tone: "warn", label: "\u0633\u0631\u0648\u06CC\u0633 \u0628\u0627 \u062E\u0637\u0627 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F\u0647" };
  }
  if (context.inventoryError || service?.ok === false) return { tone: "warn", label: "\u0648\u0636\u0639\u06CC\u062A \u06A9\u0627\u0645\u0644 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A" };
  if (service?.active) return { tone: "up", label: "\u0641\u0639\u0627\u0644" };
  if (service?.state === "inactive") {
    return context.configuredCount === 0 ? { tone: "", label: "\u062E\u0637 \u06CC\u0627 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u06CC \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647" } : { tone: "warn", label: "\u0645\u062A\u0648\u0642\u0641" };
  }
  return { tone: "", label: "\u0646\u0627\u0645\u0634\u062E\u0635" };
}
function createProxyFeatures(api2, refreshAll2) {
  element10("#proxyLineRefresh")?.addEventListener("click", () => {
    void refreshAll2();
  });
  element10("#proxyForwardRefresh")?.addEventListener("click", () => {
    void refreshAll2();
  });
  element10("#proxyForwardServer")?.addEventListener("change", () => {
    void refreshAll2();
  });
  element10("#proxyLineForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const id = String(form.elements.namedItem("id").value).trim();
    const link = String(form.elements.namedItem("link").value).trim();
    const button5 = element10("#proxyLineSubmit");
    const message2 = element10("#proxyLineMessage");
    if (!link || !button5 || !message2 || button5.dataset.readOnly === "true") return;
    button5.dataset.busy = "true";
    button5.disabled = true;
    form.elements.namedItem("link").value = "";
    message2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0644\u06CC\u0646\u06A9 \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC Xray \u0645\u0631\u06A9\u0632\u06CC\u2026";
    try {
      await api2("/api/v1/proxy-lines", { method: "POST", body: JSON.stringify({ action: "create", id, link }) });
      form.reset();
      message2.textContent = "\u062E\u0637 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F \u0648 Xray \u0645\u0631\u06A9\u0632\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.";
      await refreshAll2();
    } catch (error) {
      message2.textContent = messageFrom8(error);
      await refreshAll2();
    } finally {
      delete button5.dataset.busy;
      button5.disabled = button5.dataset.readOnly === "true";
    }
  });
  element10("#proxyLineRows")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button5 = target?.closest("[data-proxy-line-delete]");
    if (!button5) return;
    const id = button5.dataset.proxyLineDelete || "";
    if (!window.confirm(`\u062E\u0637 ${id} \u062D\u0630\u0641 \u0634\u0648\u062F\u061F`)) return;
    try {
      await api2("/api/v1/proxy-lines", { method: "POST", body: JSON.stringify({ action: "delete", id }) });
      await refreshAll2();
    } catch (error) {
      window.alert(messageFrom8(error));
    }
  });
  element10("#proxyForwardForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const payload = { ...data, action: "create", listen_port: Number(data.listen_port), target_port: Number(data.target_port) };
    const button5 = element10("#proxyForwardSubmit");
    const message2 = element10("#proxyForwardMessage");
    if (!button5 || !message2 || button5.dataset.readOnly === "true") return;
    button5.dataset.busy = "true";
    button5.disabled = true;
    message2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0648 \u0627\u0639\u0645\u0627\u0644 Xray \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0634\u0646\u0648\u062F\u2026";
    try {
      await api2("/api/v1/proxy-forwards", { method: "POST", body: JSON.stringify(payload) });
      form.reset();
      form.elements.namedItem("listen_ip").value = "0.0.0.0";
      message2.textContent = "\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0633\u0627\u062E\u062A\u0647 \u0648 Xray \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0634\u062F.";
      await refreshAll2();
    } catch (error) {
      message2.textContent = messageFrom8(error);
      await refreshAll2();
    } finally {
      delete button5.dataset.busy;
      button5.disabled = button5.dataset.readOnly === "true";
    }
  });
  for (const form of [element10("#serverForm"), element10("#serverEditForm")]) {
    const proxyServer = form?.elements.namedItem("proxy_server_id");
    const proxyLine = form?.elements.namedItem("proxy_line_id");
    if (!proxyServer || !proxyLine) continue;
    proxyServer.addEventListener("change", () => {
      if (proxyServer.value) proxyLine.value = "";
    });
    proxyLine.addEventListener("change", () => {
      if (proxyLine.value) proxyServer.value = "";
    });
  }
  element10("#proxyForwardRows")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button5 = target?.closest("[data-proxy-forward-delete]");
    if (!button5) return;
    const id = button5.dataset.proxyForwardDelete || "";
    const serverId = button5.dataset.server || "";
    if (!window.confirm(`\u0641\u0648\u0631\u0648\u0627\u0631\u062F ${id} \u062D\u0630\u0641 \u0634\u0648\u062F\u061F`)) return;
    try {
      await api2("/api/v1/proxy-forwards", { method: "POST", body: JSON.stringify({ action: "delete", id, server_id: serverId }) });
      await refreshAll2();
    } catch (error) {
      window.alert(messageFrom8(error));
    }
  });
}

// web/src/panel/server-update.ts
function element11(selector) {
  return document.querySelector(selector);
}
function messageFrom9(error) {
  return error instanceof Error ? error.message : String(error);
}
function createServerUpdates({ state: state2, api: api2, panelVersion: panelVersion2, refreshAll: refreshAll2 }) {
  async function runServerUpdate2(id, button5) {
    const desired = panelVersion2();
    const idleLabel = button5.dataset.idleLabel || `\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0628\u0647 ${desired}`;
    state2.serverUpdateProgress[id] = { label: "\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628 \u0648 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0627\u0633\u0644\u06CC\u0648\u2026", idleLabel, phase: "running" };
    const selector = `#serverRows [data-server-action="install"][data-id="${CSS.escape(id)}"]`;
    const findButton = () => element11(selector);
    const paintProgress = (text, done = false) => {
      state2.serverUpdateProgress[id] = { label: text, idleLabel, phase: done ? "done" : "running", succeeded: done ? text === "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0627\u0645\u0644 \u0634\u062F" : void 0 };
      const current = findButton() || button5;
      current.disabled = true;
      current.classList.toggle("is-running", !done);
      const fill = current.querySelector(".server-install-fill");
      const label3 = current.querySelector(".server-install-label");
      if (fill) fill.style.width = done ? "100%" : "34%";
      if (label3) label3.textContent = text;
    };
    paintProgress("\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628 \u0648 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0627\u0633\u0644\u06CC\u0648\u2026");
    let result = null;
    let error = "";
    try {
      result = await api2(`/api/v1/servers/${encodeURIComponent(id)}/install`, { method: "POST", body: "{}" });
    } catch (reason) {
      error = messageFrom9(reason) || "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635";
    }
    const preflightConflict = (error || result?.output || "").includes("AVATUN_IPSEC_CONFLICT:");
    if (!preflightConflict) paintProgress("\u062F\u0631 \u062D\u0627\u0644 \u062A\u0623\u06CC\u06CC\u062F \u0646\u062A\u06CC\u062C\u0647\u0654 \u0646\u0635\u0628\u2026");
    for (let attempt = 0; !preflightConflict && attempt < 8; attempt += 1) {
      try {
        await refreshAll2();
      } catch {
      }
      const currentVersion = state2.serverStatus.find((item) => item.id === id)?.app_version;
      if (currentVersion === desired || attempt === 7) break;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    const status2 = state2.serverStatus.find((item) => item.id === id);
    const verifiedVersion = result?.ok === true ? result.app_version : void 0;
    if (status2 && verifiedVersion) status2.app_version = verifiedVersion;
    const installed = status2?.app_version || verifiedVersion || "\u0646\u0627\u0645\u0634\u062E\u0635";
    const upToDate = installed === desired;
    const succeeded = !error && result?.ok === true && verifiedVersion === desired && upToDate;
    const details = error || result?.output || "";
    paintProgress(succeeded ? "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0627\u0645\u0644 \u0634\u062F" : "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F", true);
    const finalButton = findButton() || button5;
    const finalFill = finalButton.querySelector(".server-install-fill");
    if (finalFill) finalFill.style.background = succeeded ? "linear-gradient(90deg,#087f78,#20b89f)" : "linear-gradient(90deg,#a83d44,#e35c64)";
    await new Promise((resolve) => setTimeout(resolve, 450));
    if (preflightConflict) {
      showServerUpdateDialog2({
        title: "\u0622\u067E\u062F\u06CC\u062A \u0645\u062A\u0648\u0642\u0641 \u0634\u062F: \u062A\u062F\u0627\u062E\u0644 IPsec",
        subtitle: id,
        body: "\u0622\u0648\u0627\u0645\u0634 \u062A\u062F\u0627\u062E\u0644 strongSwan \u0631\u0627 \u062A\u0634\u062E\u06CC\u0635 \u062F\u0627\u062F. \u062C\u0632\u0626\u06CC\u0627\u062A \u0631\u0627 \u0628\u0628\u06CC\u0646 \u0648 \u0642\u0628\u0644 \u0627\u0632 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647\u060C \u062A\u062F\u0627\u062E\u0644 \u0646\u0635\u0628\u200C\u0647\u0627\u06CC VPN \u0631\u0627 \u0628\u0631\u0637\u0631\u0641 \u06A9\u0646.",
        details
      });
    } else if (succeeded) {
      showServerUpdateDialog2({ title: "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0627\u0646\u062C\u0627\u0645 \u0634\u062F", subtitle: `${id} \xB7 avameshsystem ${desired}`, body: `\u0646\u0635\u0628\u200C\u06A9\u0646\u0646\u062F\u0647 \u0628\u062F\u0648\u0646 \u062E\u0637\u0627 \u062A\u0645\u0627\u0645 \u0634\u062F \u0648 \u0646\u0633\u062E\u0647\u0654 ${desired} \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F.` });
    } else if (error || result?.ok === false) {
      const versionNote = upToDate ? `\u0634\u0645\u0627\u0631\u0647\u0654 \u0646\u0633\u062E\u0647 \u0627\u0632 \u0642\u0628\u0644 ${desired} \u0628\u0648\u062F\u060C \u0627\u0645\u0627 \u0627\u06CC\u0646 \u0628\u0647\u200C\u062A\u0646\u0647\u0627\u06CC\u06CC \u0645\u0648\u0641\u0642\u06CC\u062A \u0646\u0635\u0628 \u0648\u0627\u0628\u0633\u062A\u06AF\u06CC\u200C\u0647\u0627 \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F.` : `\u0646\u0633\u062E\u0647\u0654 \u06AF\u0632\u0627\u0631\u0634\u200C\u0634\u062F\u0647 ${installed} \u0627\u0633\u062A \u0648 \u0646\u0633\u062E\u0647\u0654 \u0645\u0648\u0631\u062F \u0627\u0646\u062A\u0638\u0627\u0631 ${desired} \u0645\u06CC\u200C\u0628\u0627\u0634\u062F.`;
      showServerUpdateDialog2({ title: "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F", subtitle: `${id} \xB7 \u0646\u0635\u0628 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F`, body: `\u0646\u0635\u0628\u200C\u06A9\u0646\u0646\u062F\u0647 \u0628\u0627 \u062E\u0637\u0627 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F. ${versionNote} \u062C\u0632\u0626\u06CC\u0627\u062A \u062E\u0637\u0627 \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646 \u0648 \u067E\u0633 \u0627\u0632 \u0631\u0641\u0639 \u0622\u0646 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646.`, details, retryId: id });
    } else {
      showServerUpdateDialog2({ title: "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F", subtitle: `${id} \xB7 \u0646\u0633\u062E\u0647\u0654 \u0641\u0639\u0644\u06CC ${installed}`, body: "\u0646\u0635\u0628\u200C\u06A9\u0646\u0646\u062F\u0647 \u067E\u0627\u06CC\u0627\u0646 \u06CC\u0627\u0641\u062A\u060C \u0627\u0645\u0627 \u0646\u0633\u062E\u0647\u0654 \u0645\u0648\u0631\u062F \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F. \u0627\u062A\u0635\u0627\u0644 SSH \u0648 \u0633\u0631\u0648\u06CC\u0633 \u067E\u0646\u0644 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u0648 \u0633\u067E\u0633 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0631\u0627 \u0628\u0632\u0646.", details, retryId: id });
    }
    const resetButton = findButton() || button5;
    delete state2.serverUpdateProgress[id];
    const resetFill = resetButton.querySelector(".server-install-fill");
    const resetLabel = resetButton.querySelector(".server-install-label");
    resetButton.disabled = false;
    resetButton.classList.remove("is-running");
    resetButton.dataset.idleLabel = idleLabel;
    if (resetFill) {
      resetFill.style.width = "0";
      resetFill.style.background = "";
    }
    if (resetLabel) resetLabel.textContent = idleLabel;
  }
  function showServerUpdateDialog2({ title, subtitle, body, details = "", retryId = "" }) {
    const dialog = element11("#serverUpdateDialog");
    const titleElement = element11("#serverUpdateTitle");
    const subtitleElement = element11("#serverUpdateSubtitle");
    const bodyElement = element11("#serverUpdateBody");
    const detailsElement = element11("#serverUpdateDetails");
    const log = element11("#serverUpdateLog");
    const retry = element11("#serverUpdateRetry");
    if (!dialog || !titleElement || !subtitleElement || !bodyElement || !detailsElement || !log || !retry) return;
    titleElement.textContent = title;
    subtitleElement.textContent = subtitle;
    bodyElement.textContent = body;
    detailsElement.hidden = !details;
    log.textContent = details;
    retry.hidden = !retryId;
    retry.onclick = () => {
      const id = retryId;
      dialog.close();
      const button5 = element11(`#serverRows [data-server-action="install"][data-id="${CSS.escape(id)}"]`);
      if (button5) void runServerUpdate2(id, button5);
    };
    if (!dialog.open) dialog.showModal();
  }
  element11("#serverUpdateClose")?.addEventListener("click", () => element11("#serverUpdateDialog")?.close());
  element11("#serverUpdateDialog")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  return { runServerUpdate: runServerUpdate2, showServerUpdateDialog: showServerUpdateDialog2 };
}

// web/src/panel/tunnel-actions.ts
function messageFrom10(error) {
  return error instanceof Error ? error.message : String(error);
}
function uniqueEndpoints(tunnels2, id) {
  return [...new Map(tunnels2.filter((tunnel) => tunnel.id === id).map((tunnel) => [String(tunnel.server_id || "local"), tunnel])).values()];
}
function createTunnelActions(api2, state2, openTunnelEdit2, refreshAll2) {
  async function operate(event) {
    const target = event.target instanceof Element ? event.target : null;
    const select = target?.closest("[data-tunnel]");
    if (!select || !select.value) return;
    const id = select.dataset.tunnel || "";
    const operation = select.value;
    select.value = "";
    const endpoints = state2.tunnels.filter((tunnel) => tunnel.id === id);
    if (operation === "edit") {
      const ids = [...new Set(endpoints.map((tunnel) => String(tunnel.server_id || "local")))];
      if (ids.length !== 2) {
        window.alert("\u0628\u0631\u0627\u06CC \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0628\u0627\u06CC\u062F \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u062A\u0648\u0646\u0644 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0628\u0627\u0634\u062F.");
        return;
      }
      await openTunnelEdit2(id, ids[0], ids[1]);
      return;
    }
    if (operation === "logs") {
      const reports = await Promise.allSettled(endpoints.map(async (tunnel) => {
        const serverId = String(tunnel.server_id || "local");
        const path4 = serverId === "local" ? `/api/v1/tunnels/${encodeURIComponent(id)}/logs` : `/api/v1/servers/${encodeURIComponent(serverId)}/tunnels/${encodeURIComponent(id)}/logs`;
        const result = await api2(path4);
        return `${serverId}
${result.logs || "(\u0628\u062F\u0648\u0646 \u06AF\u0632\u0627\u0631\u0634)"}
`;
      }));
      const text = reports.map((result, index) => result.status === "fulfilled" ? result.value : `${String(endpoints[index]?.server_id || "local")}
${messageFrom10(result.reason)}`).join("\n");
      window.alert(text.slice(-24e3) || "\u06AF\u0632\u0627\u0631\u0634\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u062A\u0648\u0646\u0644 \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A.");
      return;
    }
    if (operation === "delete" && !window.confirm(`\u0647\u0631 \u062F\u0648 \u0633\u0631 \u062A\u0648\u0646\u0644 ${id} \u062D\u0630\u0641 \u0634\u0648\u0646\u062F\u061F`)) return;
    select.disabled = true;
    const errors = [];
    if (operation === "restart") {
      try {
        await api2(`/api/v1/tunnels/${encodeURIComponent(id)}/restart`, {
          method: "POST",
          body: JSON.stringify({ servers: [...new Set(endpoints.map((tunnel) => String(tunnel.server_id || "local")))] })
        });
      } catch (error) {
        errors.push(messageFrom10(error) || "\u062E\u0637\u0627");
      }
    } else {
      const results = await Promise.allSettled(endpoints.map(async (tunnel) => {
        const serverId = String(tunnel.server_id || "local");
        const url = serverId === "local" ? `/api/v1/tunnels/${encodeURIComponent(id)}/${operation}` : `/api/v1/servers/${encodeURIComponent(serverId)}/tunnels/${encodeURIComponent(id)}/${operation}`;
        await api2(url, { method: "POST", body: "{}" });
      }));
      errors.push(...results.filter((result) => result.status === "rejected").map((result) => messageFrom10(result.reason) || "\u062E\u0637\u0627"));
    }
    if (errors.length) window.alert(`\u0639\u0645\u0644\u06CC\u0627\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: ${errors.join("\u061B ")}`);
    select.disabled = false;
    await refreshAll2();
  }
  async function runSpeedtest(id, serverA, serverB) {
    try {
      return await api2(`/api/v1/tunnels/${encodeURIComponent(id)}/speedtest`, {
        method: "POST",
        body: JSON.stringify({ id, server_a: serverA, server_b: serverB })
      });
    } catch (error) {
      return { state: "error", error: messageFrom10(error) };
    }
  }
  for (const selector of ["#tunnelCards", "#tunnelRows", "#meshInspector"]) {
    document.querySelector(selector)?.addEventListener("change", (event) => {
      void operate(event);
    });
  }
  document.querySelector("#tunnelRows")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button5 = target?.closest("[data-tunnel-speedtest]");
    if (!button5) return;
    const id = button5.dataset.tunnelSpeedtest || "";
    const endpoints = uniqueEndpoints(state2.tunnels, id);
    if (endpoints.length !== 2) {
      window.alert("\u0628\u0631\u0627\u06CC \u062A\u0633\u062A \u0633\u0631\u0639\u062A \u0628\u0627\u06CC\u062F \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u062A\u0648\u0646\u0644 \u062F\u0631 \u067E\u0646\u0644 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0628\u0627\u0634\u0646\u062F.");
      return;
    }
    button5.disabled = true;
    button5.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062A\u0633\u062A\u2026";
    try {
      const result = await runSpeedtest(id, String(endpoints[0].server_id || "local"), String(endpoints[1].server_id || "local"));
      await refreshAll2();
      if (result.state === "error") window.alert(`\u062A\u0633\u062A \u0633\u0631\u0639\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F: ${result.error || "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635"}`);
      else if (result.state === "unsupported") window.alert("\u0627\u06CC\u0646 \u0646\u0648\u0639 \u062A\u0648\u0646\u0644 IP \u062F\u0627\u062E\u0644\u06CC \u0642\u0627\u0628\u0644 \u0622\u0632\u0645\u0648\u0646 \u0646\u062F\u0627\u0631\u062F.");
    } catch (error) {
      window.alert(`\u062A\u0633\u062A \u0633\u0631\u0639\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F: ${messageFrom10(error)}`);
    } finally {
      if (button5.isConnected) {
        button5.disabled = false;
        button5.textContent = "\u062A\u0633\u062A \u062F\u0633\u062A\u06CC";
      }
    }
  });
  return { runTunnelSpeedtest: runSpeedtest };
}

// web/src/panel/tunnel-live-status.ts
function liveSnapshotIsNewer(live, rest) {
  return typeof live.monitor_epoch === "string" && live.monitor_epoch !== "" && live.monitor_epoch === rest.monitor_epoch && typeof live.revision === "number" && Number.isSafeInteger(live.revision) && typeof rest.revision === "number" && Number.isSafeInteger(rest.revision) && rest.revision >= 0 && live.revision > rest.revision;
}
function liveSnapshotCanApply(live, rest) {
  return !rest.monitor_epoch || live.monitor_epoch !== rest.monitor_epoch || liveSnapshotIsNewer(live, rest);
}
function createTunnelLiveStatus(onSnapshot, onAuthExpired, onConnection) {
  let stream = null;
  function stop() {
    stream?.close();
    stream = null;
  }
  function start() {
    if (stream) return;
    const current = new EventSource("/api/v1/tunnels/events");
    stream = current;
    current.onopen = () => {
      if (stream === current) onConnection(true);
    };
    current.onerror = () => {
      if (stream === current) onConnection(false);
    };
    current.addEventListener("tunnels", (event) => {
      if (stream !== current) return;
      try {
        onSnapshot(JSON.parse(event.data));
      } catch (error) {
        console.warn("tunnel status event was invalid", error);
      }
    });
    current.addEventListener("auth-expired", () => {
      if (stream !== current) return;
      stop();
      onAuthExpired();
    });
  }
  return { start, stop };
}

// web/src/panel/server-management.ts
function element12(selector) {
  return document.querySelector(selector);
}
function messageFrom11(error) {
  return error instanceof Error ? error.message : String(error);
}
function createServerManagement({ state: state2, api: api2, refreshAll: refreshAll2, runPanelUpdate: runPanelUpdate2, runServerUpdate: runServerUpdate2, showServerUpdateDialog: showServerUpdateDialog2, openResourceReportDialog: openResourceReportDialog2 }) {
  async function detectGeoIp(host, select, hint) {
    const form = select.form;
    const automatic = form?.elements.namedItem("auto_geoip");
    const normalizedHost = host.trim();
    if (!normalizedHost || !automatic?.checked) return;
    hint.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC GeoIP\u2026";
    try {
      const result = await api2("/api/v1/servers", { method: "POST", body: JSON.stringify({ action: "geoip", host: normalizedHost }) });
      select.value = result.location;
      hint.textContent = `\u0645\u0648\u0642\u0639\u06CC\u062A \u062A\u0634\u062E\u06CC\u0635\u200C\u062F\u0627\u062F\u0647\u200C\u0634\u062F\u0647: ${result.country_name || ""} \xB7 ${result.country_code || ""} \xB7 ${result.location === "iran" ? "\u0627\u06CC\u0631\u0627\u0646" : "\u062E\u0627\u0631\u062C \u0627\u0632 \u0627\u06CC\u0631\u0627\u0646"}`;
    } catch (error) {
      hint.textContent = `GeoIP \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F: ${messageFrom11(error)} \xB7 \u0645\u0648\u0642\u0639\u06CC\u062A \u0631\u0627 \u062F\u0633\u062A\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.`;
    }
  }
  const serverHost = element12("#serverHost");
  const serverForm = element12("#serverForm");
  const serverGeoHint = element12("#serverGeoipHint");
  serverHost?.addEventListener("change", () => {
    const location2 = serverForm?.elements.namedItem("location");
    if (location2 && serverGeoHint) void detectGeoIp(serverHost.value, location2, serverGeoHint);
  });
  const editHost = element12("#serverEditHost");
  const editForm = element12("#serverEditForm");
  const editGeoHint = element12("#serverEditGeoipHint");
  editHost?.addEventListener("change", () => {
    const location2 = editForm?.elements.namedItem("location");
    if (location2 && editGeoHint) void detectGeoIp(editHost.value, location2, editGeoHint);
  });
  const serverAutoGeo = element12("#serverForm [name=auto_geoip]");
  serverAutoGeo?.addEventListener("change", () => {
    const location2 = serverForm?.elements.namedItem("location");
    if (serverAutoGeo.checked && serverHost && location2 && serverGeoHint) void detectGeoIp(serverHost.value, location2, serverGeoHint);
  });
  const editAutoGeo = element12("#serverEditForm [name=auto_geoip]");
  editAutoGeo?.addEventListener("change", () => {
    const location2 = editForm?.elements.namedItem("location");
    if (editAutoGeo.checked && editHost && location2 && editGeoHint) void detectGeoIp(editHost.value, location2, editGeoHint);
  });
  function openServerEdit(id) {
    const server = state2.servers.find((item) => item.id === id);
    const form = element12("#serverEditForm");
    const dialog = element12("#serverEditDialog");
    if (!server || !form || !dialog) return;
    const setValue = (name, value) => {
      const field3 = form.elements.namedItem(name);
      if (field3) field3.value = value;
    };
    setValue("id", id);
    setValue("id_view", id);
    setValue("host", server.host);
    setValue("user", server.user);
    setValue("location", server.location || "abroad");
    form.elements.namedItem("auto_geoip").checked = Boolean(server.auto_geoip ?? true);
    form.elements.namedItem("ssh_password").value = "";
    if (editGeoHint) editGeoHint.textContent = "\u0628\u0627 \u062A\u063A\u06CC\u06CC\u0631 IP\u060C \u0645\u0648\u0642\u0639\u06CC\u062A \u0627\u0632 GeoIP \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0634\u062E\u06CC\u0635 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u062F\u0631 \u0635\u0648\u0631\u062A \u062E\u0637\u0627 \u0627\u06CC\u0646 \u0627\u0646\u062A\u062E\u0627\u0628 \u062D\u0641\u0638 \u0645\u06CC\u200C\u0634\u0648\u062F.";
    const proxies = form.elements.namedItem("proxy_server_id");
    proxies.innerHTML = '<option value="">\u0628\u062F\u0648\u0646 \u067E\u0631\u0648\u06A9\u0633\u06CC</option>' + state2.servers.filter((item) => item.id !== id).map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.id)} \xB7 ${escapeHtml(item.host)}</option>`).join("");
    proxies.value = server.proxy_server_id || "";
    const lines = form.elements.namedItem("proxy_line_id");
    lines.innerHTML = '<option value="">\u0628\u062F\u0648\u0646 \u062E\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC</option>' + state2.proxyLines.filter((line) => !line.runtime_only && line.private_ready !== false).map((line) => `<option value="${escapeHtml(line.id)}">${escapeHtml(line.id)} \xB7 ${escapeHtml(line.protocol)} \xB7 ${escapeHtml(line.address)}:${escapeHtml(line.port)}</option>`).join("");
    lines.value = server.proxy_line_id || "";
    const message2 = element12("#serverEditMessage");
    if (message2) message2.textContent = "";
    dialog.showModal();
  }
  function closeServerEdit() {
    const form = element12("#serverEditForm");
    const dialog = element12("#serverEditDialog");
    if (form) form.elements.namedItem("ssh_password").value = "";
    dialog?.close();
  }
  element12("#serverEditClose")?.addEventListener("click", closeServerEdit);
  element12("#serverEditCancel")?.addEventListener("click", closeServerEdit);
  editForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const id = String(fields.get("id") || "");
    const old = state2.servers.find((item) => item.id === id);
    const host = String(fields.get("host") || "").trim();
    const user = String(fields.get("user") || "").trim();
    const location2 = String(fields.get("location") || "abroad");
    const autoGeoIp = form.elements.namedItem("auto_geoip").checked;
    const proxyServerId = String(fields.get("proxy_server_id") || "");
    const proxyLineId = String(fields.get("proxy_line_id") || "");
    const password = String(fields.get("ssh_password") || "");
    const button5 = element12("#serverEditSubmit");
    const message2 = element12("#serverEditMessage");
    if (!button5 || !message2) return;
    const status2 = state2.serverStatus.find((item) => item.id === id);
    const tunnelCount = (/* @__PURE__ */ new Set([
      ...state2.tunnels.filter((tunnel) => String(tunnel.server_id || "local") === id).map((tunnel) => tunnel.id),
      ...(status2?.tunnels || []).map((tunnel) => tunnel.id)
    ])).size;
    if (old && host !== old.host && tunnelCount && !window.confirm(`IP \u0633\u0631\u0648\u0631 \u0639\u0648\u0636 \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u062A\u0646\u0638\u06CC\u0645\u0627\u062A ${tunnelCount} \u062A\u0648\u0646\u0644 \u0645\u0631\u062A\u0628\u0637 \u062F\u0631 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u0627\u0639\u0645\u0627\u0644 \u0648 endpoint\u0647\u0627\u06CC\u0634\u0627\u0646 restart \u0645\u06CC\u200C\u0634\u0648\u0646\u062F. \u0627\u062F\u0627\u0645\u0647 \u0645\u06CC\u200C\u062F\u0647\u06CC\u061F`)) return;
    const connectionChanged = Boolean(old && (host !== old.host || user !== old.user || proxyServerId !== (old.proxy_server_id || "") || proxyLineId !== (old.proxy_line_id || "") || password));
    button5.disabled = true;
    message2.textContent = connectionChanged ? "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC SSH \u0648 \u0627\u0639\u0645\u0627\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0627\u062A\u0635\u0627\u0644\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u0630\u062E\u06CC\u0631\u0647\u0654 \u0645\u0648\u0642\u0639\u06CC\u062A \u0633\u0631\u0648\u0631 \u0628\u0631\u0627\u06CC \u0646\u0642\u0634\u0647\u2026";
    const request = api2("/api/v1/servers", { method: "POST", body: JSON.stringify({ action: "update-connection", id, host, user, location: location2, auto_geoip: autoGeoIp, proxy_server_id: proxyServerId, proxy_line_id: proxyLineId, ssh_password: password }) });
    form.elements.namedItem("ssh_password").value = "";
    try {
      const result = await request;
      const geo = result.geoip ? ` GeoIP: ${result.geoip.country_name || ""} \xB7 ${result.geoip.country_code || ""}.` : result.geoip_error ? ` GeoIP \u062A\u0634\u062E\u06CC\u0635 \u0646\u062F\u0627\u062F: ${result.geoip_error}` : "";
      if (result.rewrite_state === "pending") {
        message2.textContent = `IP \u062C\u062F\u06CC\u062F \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u060C \u0627\u0645\u0627 \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u062A\u0648\u0646\u0644/\u0641\u0648\u0631\u0648\u0627\u0631\u062F/Mesh \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F \u0648 \u0648\u0636\u0639\u06CC\u062A \u0633\u0631\u0648\u06CC\u0633 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u062E\u0637\u0627: ${result.error || "\u0646\u0627\u0645\u0634\u062E\u0635"} \xB7 \u0627\u0632 \u0631\u062F\u06CC\u0641 \u0633\u0631\u0648\u0631 \xAB\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647\xBB \u0631\u0627 \u0628\u0632\u0646.${geo}`;
        await refreshAll2();
        return;
      }
      message2.textContent = `\u0627\u062A\u0635\u0627\u0644 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F. ${result.updated_tunnels || 0} \u062A\u0648\u0646\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0648 ${result.restarted_endpoints || 0} \u0633\u0645\u062A \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0634\u062F.${geo}`;
      await refreshAll2();
      setTimeout(() => {
        if (element12("#serverEditDialog")?.open) closeServerEdit();
      }, 1200);
    } catch (error) {
      message2.textContent = messageFrom11(error);
      await refreshAll2();
    } finally {
      button5.disabled = false;
    }
  });
  const trustForm = element12("#serverMeshTrustForm");
  const trustFile = element12("#serverMeshTrustFile");
  const trustReview = element12("#serverMeshTrustReview");
  const trustCommit = element12("#serverMeshTrustCommit");
  const trustStatus = element12("#serverMeshTrustStatus");
  const trustRows = element12("#serverMeshTrustRows");
  let trustTicket = "";
  let trustBusy = false;
  const trustPost = (body) => api2("/api/v1/mesh/wg-consent-trustfile", {
    method: "POST",
    body: JSON.stringify(body)
  });
  const trustLabels = {
    known: "\u0627\u0632 \u0642\u0628\u0644 \u0645\u0639\u062A\u0628\u0631",
    matched: "\u0622\u0645\u0627\u062F\u0647\u0654 \u062A\u0637\u0628\u06CC\u0642",
    missing: "\u06A9\u0644\u06CC\u062F \u0646\u0648\u062F \u06CC\u0627 \u0648\u0627\u0633\u0637\u0647 \u062F\u0631 \u0641\u0627\u06CC\u0644 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F"
  };
  function clearTrustReview() {
    trustTicket = "";
    if (trustCommit) trustCommit.hidden = true;
    trustRows?.replaceChildren();
  }
  trustFile?.addEventListener("change", clearTrustReview);
  trustForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state2.role !== "admin" || trustBusy || !trustFile || !trustCommit || !trustStatus || !trustReview || !trustRows) return;
    clearTrustReview();
    const file = trustFile.files?.[0];
    if (!file || file.size < 1 || file.size > 32768) {
      trustStatus.textContent = "\u06CC\u06A9 \u0641\u0627\u06CC\u0644 known_hosts \u062A\u0627 \u06F3\u06F2 \u06A9\u06CC\u0644\u0648\u0628\u0627\u06CC\u062A \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
      return;
    }
    trustBusy = trustReview.disabled = trustFile.disabled = true;
    try {
      const knownHosts = await file.text();
      if (/-----BEGIN [^\r\n]*PRIVATE KEY-----/.test(knownHosts)) {
        throw new Error("\u0627\u06CC\u0646 \u0641\u0627\u06CC\u0644 \u06A9\u0644\u06CC\u062F \u062E\u0635\u0648\u0635\u06CC \u0627\u0633\u062A\u061B \u0647\u06CC\u0686 \u0686\u06CC\u0632\u06CC \u0627\u0631\u0633\u0627\u0644 \u0646\u0634\u062F.");
      }
      const result = await trustPost({ known_hosts: knownHosts });
      for (const node2 of result.nodes) {
        const item = document.createElement("li");
        item.textContent = node2.id + " \xB7 " + (trustLabels[node2.state] || "\u0648\u0636\u0639\u06CC\u062A \u0646\u0627\u0645\u0634\u062E\u0635");
        trustRows.append(item);
      }
      trustTicket = result.ticket || "";
      trustCommit.hidden = !trustTicket;
      trustStatus.textContent = trustTicket ? "\u0641\u0647\u0631\u0633\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646. \u062B\u0628\u062A \u0641\u0642\u0637 \u0628\u0639\u062F \u0627\u0632 \u062A\u0637\u0628\u06CC\u0642 \u0632\u0646\u062F\u0647\u0654 \u06A9\u0644\u06CC\u062F\u0647\u0627 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F." : result.nodes.every((n) => n.state === "known") ? "\u0647\u0648\u06CC\u062A \u0647\u0645\u0647\u0654 \u0646\u0648\u062F\u0647\u0627 \u0627\u0632 \u0642\u0628\u0644 \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A." : "\u06A9\u0644\u06CC\u062F \u062C\u062F\u06CC\u062F \u0642\u0627\u0628\u0644 \u062A\u0637\u0628\u06CC\u0642 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.";
    } catch (error) {
      trustStatus.textContent = messageFrom11(error);
    } finally {
      trustBusy = trustReview.disabled = trustFile.disabled = false;
      trustFile.value = "";
    }
  });
  trustCommit?.addEventListener("click", async () => {
    if (state2.role !== "admin" || trustBusy || !trustTicket || !trustStatus || !trustReview || !trustFile) return;
    const ticket = trustTicket;
    trustTicket = "";
    trustCommit.hidden = true;
    trustBusy = trustReview.disabled = trustFile.disabled = true;
    trustStatus.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062A\u0637\u0628\u06CC\u0642 \u0632\u0646\u062F\u0647\u0654 \u06A9\u0644\u06CC\u062F \u0646\u0648\u062F\u0647\u0627 \u0648 \u0648\u0627\u0633\u0637\u0647\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647\u2026";
    try {
      const result = await trustPost({ ticket, confirm: true });
      trustRows?.replaceChildren();
      trustStatus.textContent = result.registered + " \u0647\u0648\u06CC\u062A \u062B\u0628\u062A \u0634\u062F. " + (result.remaining ? result.remaining + " \u0646\u0648\u062F \u0647\u0646\u0648\u0632 \u06A9\u0644\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u062F\u0627\u0631\u062F." : "\u0647\u0648\u06CC\u062A \u0647\u0645\u0647\u0654 \u0646\u0648\u062F\u0647\u0627 \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A\u061B Mesh \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0646\u06A9\u0631\u062F.");
    } catch (error) {
      trustStatus.textContent = messageFrom11(error);
    } finally {
      trustBusy = trustReview.disabled = trustFile.disabled = false;
    }
  });
  const installPanel = element12("#serverForm [name=install]");
  const registerSubmit = element12("#serverRegisterSubmit");
  function renderRegisterAction() {
    if (registerSubmit) registerSubmit.textContent = installPanel?.checked ? "\u062B\u0628\u062A \u0633\u0631\u0648\u0631 \u0648 \u0646\u0635\u0628 / \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644" : "\u0641\u0642\u0637 \u062B\u0628\u062A \u0633\u0631\u0648\u0631";
  }
  installPanel?.addEventListener("change", renderRegisterAction);
  renderRegisterAction();
  serverForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const data = Object.fromEntries(fields);
    const identityFile = fields.get("identity_file");
    delete data.identity_file;
    if (identityFile instanceof File && identityFile.size) {
      data.identity_key = await identityFile.text();
      form.elements.namedItem("identity_file").value = "";
    }
    data.action = "add";
    const shouldInstall = form.elements.namedItem("install").checked;
    data.install = shouldInstall;
    data.auto_geoip = form.elements.namedItem("auto_geoip").checked;
    const password = form.elements.namedItem("ssh_password");
    const message2 = element12("#serverMessage");
    if (!message2) return;
    message2.textContent = shouldInstall ? "\u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A \u0633\u0631\u0648\u0631 \u0648 \u0646\u0635\u0628 \u067E\u0646\u0644 \u0627\u0632 \u0637\u0631\u06CC\u0642 SSH\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A \u0633\u0631\u0648\u0631\u2026";
    const payload = JSON.stringify(data);
    password.value = "";
    try {
      const result = await api2("/api/v1/servers", { method: "POST", body: payload });
      const geo = result.geoip ? ` \u0645\u0648\u0642\u0639\u06CC\u062A \u0628\u0627 GeoIP: ${result.geoip.country_name || ""} \xB7 ${result.geoip.country_code || ""}.` : result.geoip_error ? ` GeoIP \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u0628\u0648\u062F\u061B \u0645\u0648\u0642\u0639\u06CC\u062A \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u062D\u0641\u0638 \u0634\u062F (${result.geoip_error}).` : "";
      form.reset();
      form.elements.namedItem("user").value = "root";
      renderRegisterAction();
      message2.textContent = `${shouldInstall ? "\u0633\u0631\u0648\u0631 \u062B\u0628\u062A \u0634\u062F \u0648 \u0646\u0635\u0628 / \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F." : "\u0633\u0631\u0648\u0631 \u062B\u0628\u062A \u0634\u062F\u061B \u067E\u0646\u0644 \u0646\u0635\u0628 \u06CC\u0627 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0634\u062F."}${geo}`;
      await refreshAll2();
    } catch (error) {
      message2.textContent = messageFrom11(error);
      await refreshAll2();
    }
  });
  element12("#serverRows")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-panel-action="update"]')) {
      await runPanelUpdate2();
      return;
    }
    const report = target.closest("[data-resource-config]");
    if (report) {
      openResourceReportDialog2(report.dataset.resourceConfig || "");
      return;
    }
    const button5 = target.closest("[data-server-action]");
    if (!button5) return;
    const id = button5.dataset.id || "";
    const action3 = button5.dataset.serverAction || "";
    if (action3 === "edit") {
      openServerEdit(id);
      return;
    }
    if (action3 === "delete" && !window.confirm(`\u0633\u0631\u0648\u0631 ${id} \u0627\u0632 \u0641\u0647\u0631\u0633\u062A \u062D\u0630\u0641 \u0634\u0648\u062F\u061F`)) return;
    if (action3 === "install") {
      await runServerUpdate2(id, button5);
      return;
    }
    button5.disabled = true;
    try {
      if (action3 === "host-rewrite-retry") {
        const result = await api2(`/api/v1/servers/${encodeURIComponent(id)}/host-rewrite/retry`, { method: "POST", body: "{}" });
        if (result.rewrite_state === "pending") window.alert(`\u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0647\u0646\u0648\u0632 \u0645\u0639\u0648\u0642 \u0627\u0633\u062A \u0648 IP \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062D\u0641\u0638 \u0634\u062F\u0647 \u0627\u0633\u062A. \u062E\u0637\u0627: ${result.error || "\u0646\u0627\u0645\u0634\u062E\u0635"}`);
      }
      if (action3 === "delete") {
        const result = await api2("/api/v1/servers", { method: "POST", body: JSON.stringify({ action: "delete", id }) });
        if (Array.isArray(result?.detached_proxy_servers) && result.detached_proxy_servers.length) {
          window.alert(`\u0633\u0631\u0648\u0631 \u062D\u0630\u0641 \u0634\u062F. \u0645\u0633\u06CC\u0631 SSH \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631\u0647\u0627 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0634\u062F:
${result.detached_proxy_servers.join("\n")}`);
        }
        if (Array.isArray(result?.cleanup_warnings) && result.cleanup_warnings.length) {
          window.alert(`\u0633\u0631\u0648\u0631 \u062D\u0630\u0641 \u0634\u062F\u061B \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0686\u0646\u062F \u0633\u0631\u0648\u06CC\u0633 \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F:
${result.cleanup_warnings.join("\n")}`);
        }
      } else if (action3 !== "host-rewrite-retry") {
        await api2(`/api/v1/servers/${encodeURIComponent(id)}/${action3}`, { method: "POST", body: "{}" });
        showServerUpdateDialog2({ title: "\u0627\u062A\u0635\u0627\u0644 SSH \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A", subtitle: id, body: "\u062F\u0633\u062A\u0631\u0633\u06CC SSH \u0633\u0631\u0648\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F." });
      }
      await refreshAll2();
    } catch (error) {
      if (action3 === "host-rewrite-retry" && error instanceof ApiNetworkError) {
        let refreshed = false;
        try {
          await refreshAll2();
          refreshed = true;
        } catch {
        }
        window.alert(`\u067E\u0627\u0633\u062E \u0633\u0631\u0648\u0631 \u0628\u0647 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0646\u0631\u0633\u06CC\u062F\u061B \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0639\u0645\u0644\u06CC\u0627\u062A \u06A9\u0627\u0645\u0644 \u0634\u062F\u0647 \u0628\u0627\u0634\u062F \u06CC\u0627 \u0647\u0646\u0648\u0632 \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627 \u0628\u0627\u0634\u062F. ${refreshed ? "\u0648\u0636\u0639\u06CC\u062A \u0633\u0631\u0648\u0631 \u062A\u0627\u0632\u0647 \u0634\u062F\u061B \u0627\u06AF\u0631 \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0647\u0646\u0648\u0632 \u0645\u0639\u0648\u0642 \u0628\u0627\u0634\u062F\u060C \u062F\u06A9\u0645\u0647\u0654 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0627\u0642\u06CC \u0645\u06CC\u200C\u0645\u0627\u0646\u062F." : "\u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC \u0648\u0636\u0639\u06CC\u062A \u0647\u0645 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F\u061B \u0627\u0632 \xAB\u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A\u200C\u0647\u0627\xBB \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646."} \u0627\u0631\u0633\u0627\u0644 \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u0646 \u0627\u0633\u062A \u0648 \u062F\u0631 \u0633\u0645\u062A \u0633\u0631\u0648\u0631 \u0647\u0645\u200C\u0632\u0645\u0627\u0646 \u0627\u062C\u0631\u0627 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.`);
      } else {
        window.alert(messageFrom11(error));
      }
    } finally {
      button5.disabled = false;
    }
  });
  element12("#serverRefresh")?.addEventListener("click", () => {
    void refreshAll2();
  });
  return { openServerEdit, closeServerEdit, detectGeoIp };
}

// web/src/panel/server-rendering.ts
function element13(selector) {
  return document.querySelector(selector);
}
function updateOptions(select, html) {
  const selected = select.value;
  select.innerHTML = html;
  select.value = selected;
}
function rewritePhaseLabel(phase) {
  const labels5 = {
    discovering: "\u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u0645\u0642\u0635\u062F\u0647\u0627\u06CC \u0645\u0631\u062A\u0628\u0637",
    rewriting_forwards: "\u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627",
    mesh_reconcile: "\u0647\u0645\u0627\u0647\u0646\u06AF\u200C\u0633\u0627\u0632\u06CC Mesh (\u0634\u0627\u0645\u0644 Pango)"
  };
  return phase ? labels5[phase] || `\u0645\u0631\u062D\u0644\u0647\u0654 \u06AF\u0632\u0627\u0631\u0634\u200C\u0634\u062F\u0647: ${phase}` : "\u0645\u0631\u062D\u0644\u0647 \u0627\u0632 \u0633\u0631\u0648\u0631 \u06AF\u0632\u0627\u0631\u0634 \u0646\u0634\u062F\u0647";
}
function renderSharedServerRows(view) {
  const listed = new Map((view.nodes || []).map((node2) => [node2.id, node2]));
  const counts = /* @__PURE__ */ new Map();
  for (const tunnel of view.tunnels || []) {
    const id = String(tunnel.server_id || "local");
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const pill = (value, positive, negative) => value === true ? `<span class="pill up">${positive}</span>` : value === false ? `<span class="pill warn">${negative}</span>` : '<span class="pill">\u0646\u0627\u0645\u0634\u062E\u0635</span>';
  return [...listed.values()].map((node2) => {
    const central = node2.id === "local";
    const local = !central && node2.id === view.recipient_id;
    const roleBadge = central ? '<span class="pill server-role-badge is-core">Core \xB7 \u0645\u0631\u06A9\u0632\u06CC</span>' : '<span class="pill server-role-badge is-slave">\u0627\u0633\u0644\u06CC\u0648</span>';
    const marker = local ? '<span class="pill up server-self-badge">\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631</span>' : "";
    const count = node2.tunnel_count === void 0 && (central || node2.reachable === true) ? counts.get(node2.id) ?? 0 : Number.isInteger(node2.tunnel_count) ? node2.tunnel_count : "\u2014";
    const rowClass = central ? "server-row server-row-core" : "server-row server-row-slave";
    return `<tr class="${rowClass}"><td data-label="\u0634\u0646\u0627\u0633\u0647"><div class="server-id-cell"><bdi class="server-id-name">${escapeHtml(central ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : node2.name || node2.id)}</bdi><div class="server-meta-tags">${roleBadge}${marker}</div></div></td><td data-label="\u0645\u06CC\u0632\u0628\u0627\u0646" class="code"><bdi dir="ltr">${escapeHtml(node2.host || "\u2014")}</bdi></td><td data-label="SSH">${central ? '<span class="server-muted-dash">\u0645\u062D\u0644\u06CC</span>' : pill(node2.reachable, "SSH \u0645\u062A\u0635\u0644", "\u062F\u0631\u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A")}</td><td data-label="\u0633\u0631\u0648\u06CC\u0633 \u067E\u0646\u0644">${pill(node2.panel_active, "\u0641\u0639\u0627\u0644", "\u0628\u0631\u0631\u0633\u06CC \u0634\u0648\u062F")}</td><td>${count}</td><td data-label="\u0646\u0633\u062E\u0647"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(node2.app_version || "\u0646\u0627\u0645\u0634\u062E\u0635")}</bdi></span></td><td data-label="\u06AF\u0632\u0627\u0631\u0634 \u062A\u0644\u06AF\u0631\u0627\u0645"><span class="server-muted-dash">\u2014</span></td><td data-label="\u0639\u0645\u0644\u06CC\u0627\u062A"><span class="server-readonly-tag">\u0641\u0642\u0637 \u0645\u0634\u0627\u0647\u062F\u0647</span></td></tr>`;
  }).join("") || '<tr><td colspan="8" class="empty">\u0647\u0646\u0648\u0632 \u0641\u0647\u0631\u0633\u062A\u06CC \u0627\u0632 \u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</td></tr>';
}
function createServerRenderer(state2, panelVersion2) {
  function renderServers2() {
    const statusById = new Map(state2.serverStatus.map((item) => [item.id, item]));
    const isAdmin = state2.role === "admin";
    const local = statusById.get("local");
    const currentVersion = local?.app_version || panelVersion2();
    const localServicesActive = local?.services?.every((service) => service === "active");
    const localTunnelCount = state2.tunnels.filter((tunnel) => String(tunnel.server_id || "local") === "local").length;
    const options = state2.servers.map((server) => `<option value="${escapeHtml(server.id)}">${escapeHtml(server.name || server.id)} \xB7 ${escapeHtml(server.host)}</option>`).join("");
    const proxyServerSelect = element13("#proxyServerSelect");
    if (proxyServerSelect) updateOptions(proxyServerSelect, '<option value="">\u0628\u062F\u0648\u0646 \u067E\u0631\u0648\u06A9\u0633\u06CC</option>' + options);
    const editProxySelect = element13("#serverEditForm [name=proxy_server_id]");
    if (editProxySelect) updateOptions(editProxySelect, '<option value="">\u0628\u062F\u0648\u0646 \u067E\u0631\u0648\u06A9\u0633\u06CC</option>' + options);
    const lineOptions = state2.proxyLines.filter((line) => !line.runtime_only && line.private_ready !== false).map((line) => `<option value="${escapeHtml(line.id)}">${escapeHtml(line.id)} \xB7 ${escapeHtml(line.protocol)} \xB7 ${escapeHtml(line.address)}:${escapeHtml(line.port)}</option>`).join("");
    for (const selector of ["#proxyLineSelect", "#serverEditForm [name=proxy_line_id]"]) {
      const select = element13(selector);
      if (select) updateOptions(select, '<option value="">\u0628\u062F\u0648\u0646 \u062E\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC</option>' + lineOptions);
    }
    const addForm = element13("#serverForm");
    if (addForm) addForm.hidden = !isAdmin;
    const newTunnel = element13("#newTunnel");
    if (newTunnel) newTunnel.hidden = state2.role === "viewer";
    const accountsNav = element13('[data-page="accounts"]');
    if (accountsNav) accountsNav.hidden = !isAdmin;
    const shared = state2.sharedMeshView;
    const registration = element13("#serverRegistrationCard");
    if (registration) registration.hidden = Boolean(shared) || !isAdmin;
    const notice = element13("#sharedServerNotice");
    if (notice) {
      notice.hidden = !shared;
      if (shared) {
        const stamp = shared.generated_at;
        const stale = typeof stamp !== "number" || !Number.isFinite(stamp) || stamp <= 0 || Date.now() / 1e3 - stamp > 600;
        notice.textContent = stale ? "\u0641\u0647\u0631\u0633\u062A \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u0633\u062A\u061B \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0642\u062F\u06CC\u0645\u06CC \u0628\u0627\u0634\u062F." : "\u0641\u0647\u0631\u0633\u062A \u0634\u0628\u06A9\u0647 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u0633\u062A. \u0648\u0636\u0639\u06CC\u062A SSH \u0627\u0632 \u062F\u06CC\u062F \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u0627\u0633\u062A.";
      }
    }
    if (shared) {
      const rows2 = element13("#serverRows");
      if (rows2) rows2.innerHTML = renderSharedServerRows(shared);
      return;
    }
    const update = state2.panelUpdateStatus;
    const updateLabel = update?.update_available ? `\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644 \u0628\u0647 ${escapeHtml(update.latest_version || "")}` : "\u0628\u0631\u0631\u0633\u06CC \u0648 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644";
    const localAction = isAdmin ? `<div class="server-actions"><div class="server-actions-main"><button class="ghost" data-panel-action="update" ${update?.state === "installing" ? "disabled" : ""}>${updateLabel}</button></div></div>` : '<span class="server-readonly-tag">\u0633\u0631\u0648\u0631 \u0627\u0635\u0644\u06CC \u067E\u0646\u0644</span>';
    const reportButton = (id, item) => {
      const metrics = item?.telegram_resource_metrics || ["cpu", "memory", "swap", "disk", "network"];
      const enabled = item?.telegram_resources_enabled !== false;
      return isAdmin ? `<button class="ghost resource-report-button" data-resource-config="${escapeHtml(id)}"><span class="resource-report-title">\u06AF\u0632\u0627\u0631\u0634 \u062A\u0644\u06AF\u0631\u0627\u0645</span><small class="resource-report-meta">${enabled ? `\u0641\u0639\u0627\u0644 \xB7 ${metrics.length} \u0634\u0627\u062E\u0635` : "\u062E\u0627\u0645\u0648\u0634"}</small></button>` : '<span class="server-muted-dash">\u2014</span>';
    };
    const localReport = reportButton("local", local);
    const localVersion = local?.app_version || currentVersion;
    const localVersionCell = `<div class="server-version-stack"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(localVersion)}</bdi></span>${update?.update_available ? `<span class="pill warn">\u0646\u0633\u062E\u0647\u0654 \u062C\u062F\u06CC\u062F: <bdi dir="ltr">${escapeHtml(update.latest_version || "")}</bdi></span>` : ""}</div>`;
    const localRow = `<tr class="server-row server-row-core"><td data-label="\u0634\u0646\u0627\u0633\u0647"><div class="server-id-cell"><bdi dir="ltr" class="server-id-name">local</bdi><span class="pill server-role-badge is-core">Core \xB7 \u0645\u0631\u06A9\u0632\u06CC</span></div></td><td data-label="\u0645\u06CC\u0632\u0628\u0627\u0646"><div class="server-host-cell"><strong>\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC \u067E\u0646\u0644</strong><small class="server-meta-line">\u0645\u06CC\u0632\u0628\u0627\u0646 \u0627\u0635\u0644\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u0634\u0628\u06A9\u0647</small></div></td><td data-label="SSH"><span class="server-muted-dash">\u0645\u062D\u0644\u06CC</span></td><td data-label="\u0633\u0631\u0648\u06CC\u0633 \u067E\u0646\u0644">${localServicesActive ? '<span class="pill up">\u0641\u0639\u0627\u0644</span>' : '<span class="pill warn">\u0628\u0631\u0631\u0633\u06CC \u0634\u0648\u062F</span>'}</td><td data-label="\u062A\u0648\u0646\u0644\u200C\u0647\u0627" class="server-count-cell">${localTunnelCount}</td><td data-label="\u0646\u0633\u062E\u0647">${localVersionCell}</td><td data-label="\u06AF\u0632\u0627\u0631\u0634 \u062A\u0644\u06AF\u0631\u0627\u0645">${localReport}</td><td data-label="\u0639\u0645\u0644\u06CC\u0627\u062A">${localAction}</td></tr>`;
    const remoteRows = state2.servers.map((server) => {
      const status2 = statusById.get(server.id);
      const servicesActive = status2?.services?.every((service) => service === "active");
      const location2 = server.location === "iran" ? "\u0627\u06CC\u0631\u0627\u0646" : "\u062E\u0627\u0631\u062C \u0627\u0632 \u0627\u06CC\u0631\u0627\u0646";
      const report = reportButton(server.id, status2);
      const updateProgress = state2.serverUpdateProgress[server.id];
      const proxyRoute = server.proxy_server_id ? `<span class="server-route-chip">\u0627\u0632 \u0645\u0633\u06CC\u0631 SSH <bdi dir="ltr">${escapeHtml(server.proxy_server_id)}</bdi></span>` : "";
      const proxyLine = server.proxy_line_id ? `<span class="server-route-chip">\u0627\u0632 \u062E\u0637 Xray <bdi dir="ltr">${escapeHtml(server.proxy_line_id)}</bdi></span>` : "";
      const rewriteInfo = server.host_rewrite;
      const rewrite = rewriteInfo?.state === "pending" ? `<div class="server-rewrite-box"><div class="server-rewrite-head"><span class="pill warn">\u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0645\u0639\u0648\u0642 \xB7 \u0633\u0631\u0648\u06CC\u0633 \u062A\u0623\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647</span><small>\u062A\u0644\u0627\u0634\u200C\u0647\u0627: ${Number.isFinite(rewriteInfo.attempts) ? rewriteInfo.attempts : 0}</small></div><small class="server-rewrite-ips">IP \u0642\u0628\u0644\u06CC: <bdi dir="ltr">${escapeHtml(rewriteInfo.old_host || "\u2014")}</bdi> \u2190 IP \u062C\u062F\u06CC\u062F: <bdi dir="ltr">${escapeHtml(rewriteInfo.new_host || server.host)}</bdi></small><small class="server-rewrite-phase">\u0645\u0631\u062D\u0644\u0647: ${escapeHtml(rewritePhaseLabel(rewriteInfo.phase))}</small>${rewriteInfo.error ? `<small class="server-rewrite-error">\u062E\u0637\u0627: <bdi dir="auto">${escapeHtml(rewriteInfo.error)}</bdi></small>` : ""}</div>` : "";
      const actions = isAdmin ? `<div class="server-actions"><div class="server-actions-main">${rewriteInfo?.state === "pending" ? `<button class="ghost" data-server-action="host-rewrite-retry" data-id="${escapeHtml(server.id)}">\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647\u0654 \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC (${Number.isFinite(rewriteInfo.attempts) ? rewriteInfo.attempts : 0})</button>` : ""}<button class="ghost" data-server-action="test" data-id="${escapeHtml(server.id)}">\u062A\u0633\u062A SSH</button><button class="ghost server-install-btn${updateProgress?.phase === "running" ? " is-running" : ""}" data-server-action="install" data-id="${escapeHtml(server.id)}" data-idle-label="${escapeHtml(updateProgress?.idleLabel || `\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0628\u0647 ${currentVersion}`)}" ${updateProgress ? "disabled" : ""}><span class="server-install-fill" aria-hidden="true"${updateProgress?.phase === "done" ? ` style="width:100%;${updateProgress.succeeded ? "background:linear-gradient(90deg,#087f78,#20b89f)" : "background:linear-gradient(90deg,#a83d44,#e35c64)"}"` : ""}></span><span class="server-install-label">${escapeHtml(updateProgress?.label || `\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0628\u0647 ${currentVersion}`)}</span></button><button class="ghost" data-server-action="edit" data-id="${escapeHtml(server.id)}">\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0627\u062A\u0635\u0627\u0644</button></div><div class="server-actions-danger"><button class="danger" data-server-action="delete" data-id="${escapeHtml(server.id)}">\u062D\u0630\u0641</button></div></div>` : '<span class="server-readonly-tag">\u0641\u0642\u0637 \u0645\u0634\u0627\u0647\u062F\u0647</span>';
      const appVersion = status2?.app_version || "\u0646\u0627\u0645\u0634\u062E\u0635";
      const needsUpdate = Boolean(status2?.app_version && status2.app_version !== currentVersion);
      const versionCell = `<div class="server-version-stack"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(appVersion)}</bdi></span>${needsUpdate ? '<span class="pill warn">\u0646\u06CC\u0627\u0632 \u0628\u0647 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC</span>' : ""}</div>`;
      const serviceLabel = server.host_rewrite?.state === "pending" ? '<span class="pill warn">\u0648\u0636\u0639\u06CC\u062A runtime \u062A\u0623\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647</span>' : servicesActive ? '<span class="pill up">\u0641\u0639\u0627\u0644</span>' : status2?.reachable ? '<span class="pill warn">\u0628\u0631\u0631\u0633\u06CC \u0634\u0648\u062F</span>' : '<span class="server-muted-dash">\u2014</span>';
      const sshLabel = status2?.reachable === true ? '<span class="pill up">SSH \u0645\u062A\u0635\u0644</span>' : status2?.reachable === false ? '<span class="pill down">\u062F\u0631\u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A</span>' : '<span class="pill">\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC</span>';
      const rowClasses = ["server-row", "server-row-slave", status2?.reachable === false ? "is-offline" : "", rewriteInfo?.state === "pending" ? "is-pending-rewrite" : ""].filter(Boolean).join(" ");
      return `<tr class="${rowClasses}"><td data-label="\u0634\u0646\u0627\u0633\u0647"><div class="server-id-cell"><bdi dir="ltr" class="server-id-name">${escapeHtml(server.id)}</bdi><span class="pill server-role-badge is-slave">\u0627\u0633\u0644\u06CC\u0648</span></div></td><td data-label="\u0645\u06CC\u0632\u0628\u0627\u0646"><div class="server-host-cell"><bdi dir="ltr" class="server-host-addr">${escapeHtml(server.user || "root")}@${escapeHtml(server.host)}</bdi><div class="server-meta-tags"><span class="pill server-loc-pill">${location2}</span>${proxyRoute}${proxyLine}</div>${rewrite}</div></td><td data-label="SSH">${sshLabel}</td><td data-label="\u0633\u0631\u0648\u06CC\u0633 \u067E\u0646\u0644">${serviceLabel}</td><td data-label="\u062A\u0648\u0646\u0644\u200C\u0647\u0627" class="server-count-cell">${status2?.tunnels?.length ?? "\u2014"}</td><td data-label="\u0646\u0633\u062E\u0647">${versionCell}</td><td data-label="\u06AF\u0632\u0627\u0631\u0634 \u062A\u0644\u06AF\u0631\u0627\u0645">${report}</td><td data-label="\u0639\u0645\u0644\u06CC\u0627\u062A">${actions}</td></tr>`;
    }).join("");
    const rows = element13("#serverRows");
    if (rows) rows.innerHTML = localRow + (remoteRows || '<tr><td colspan="8" class="empty">\u0647\u0646\u0648\u0632 \u0633\u0631\u0648\u0631 \u0645\u062F\u06CC\u0631\u06CC\u062A\u200C\u0634\u062F\u0647\u200C\u0627\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</td></tr>');
  }
  return { renderServers: renderServers2 };
}

// web/src/panel/resource-report.ts
function element14(selector) {
  return document.querySelector(selector);
}
function messageFrom12(error) {
  return error instanceof Error ? error.message : String(error);
}
function createResourceReport({ getSettings, api: api2, refreshAll: refreshAll2 }) {
  function openResourceReportDialog2(id) {
    const settings = getSettings(id);
    const selected = new Set(settings?.telegram_resource_metrics || ["cpu", "memory", "swap", "disk", "network"]);
    const dialog = element14("#resourceReportDialog");
    const form = element14("#resourceReportForm");
    if (!dialog || !form) return;
    const serverId = form.elements.namedItem("server_id");
    const enabled = form.elements.namedItem("enabled");
    if (serverId) serverId.value = id;
    const subtitle = element14("#resourceReportSubtitle");
    if (subtitle) subtitle.textContent = `${id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC \u067E\u0646\u0644" : id} \xB7 \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u0627\u062E\u0635\u200C\u0647\u0627\u06CC \u06AF\u0632\u0627\u0631\u0634`;
    if (enabled) enabled.checked = settings?.telegram_resources_enabled !== false;
    form.querySelectorAll('input[name="metric"]').forEach((input) => {
      input.checked = selected.has(input.value);
    });
    const message2 = element14("#resourceReportMessage");
    if (message2) message2.textContent = "";
    dialog.showModal();
  }
  element14("#resourceReportCancel")?.addEventListener("click", () => {
    element14("#resourceReportDialog")?.close();
  });
  element14("#resourceReportDialog")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  element14("#resourceReportForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const serverId = form.elements.namedItem("server_id")?.value || "";
    const enabled = form.elements.namedItem("enabled")?.checked ?? true;
    const metrics = [...form.querySelectorAll('input[name="metric"]:checked')].map((input) => input.value);
    const button5 = element14("#resourceReportSubmit");
    const message2 = element14("#resourceReportMessage");
    if (!button5 || !message2) return;
    button5.disabled = true;
    message2.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0630\u062E\u06CC\u0631\u0647 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A\u2026";
    try {
      await api2("/api/v1/servers/resources", {
        method: "POST",
        body: JSON.stringify({ server_id: serverId, telegram_resources_enabled: enabled, telegram_resource_metrics: metrics })
      });
      element14("#resourceReportDialog")?.close();
      await refreshAll2();
    } catch (error) {
      message2.textContent = messageFrom12(error);
    } finally {
      button5.disabled = false;
    }
  });
  return { openResourceReportDialog: openResourceReportDialog2 };
}

// web/src/panel/overview-globe.ts
function element15(selector) {
  return document.querySelector(selector);
}
function createOverviewGlobe(state2) {
  let overviewGlobeNodes = [];
  let overviewGlobeLinks = [];
  let overviewGlobeRotation = null;
  let overviewGlobeTilt = 0;
  let overviewGlobeFrame = 0;
  let overviewGlobeDrag = null;
  let overviewGlobeObserver = null;
  let overviewGlobeWebGL = null;
  const $2 = element15;
  function globeTextureSource() {
    const version = state2.serverStatus.find((server) => server.id === "local")?.app_version;
    const suffix = version ? `?v=${encodeURIComponent(version)}` : "";
    return document.documentElement.dataset.layoutTheme === "atlas" ? `/assets/world_equirectangular_4096x2048.svg${suffix}` : `/assets/world_neon_4096x2048.svg${suffix}`;
  }
  function loadGlobeTexture(webgl, source) {
    if (webgl.source === source) return;
    webgl.source = source;
    webgl.loaded = false;
    const image = new Image();
    image.onload = () => {
      if (overviewGlobeWebGL !== webgl || webgl.source !== source) return;
      const { gl, texture } = webgl;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      webgl.loaded = true;
    };
    image.onerror = () => {
      if (overviewGlobeWebGL === webgl && webgl.source === source) {
        overviewGlobeWebGL = { error: true };
        console.warn("Globe texture unavailable:", source);
      }
    };
    image.src = source;
  }
  function setupGlobeTexture() {
    const canvas = $2("#overviewGlobeBase");
    if (!canvas) return;
    if (overviewGlobeWebGL) {
      if (!overviewGlobeWebGL.error) loadGlobeTexture(overviewGlobeWebGL, globeTextureSource());
      return;
    }
    const gl = canvas.getContext("webgl", { alpha: true, antialias: true });
    if (!gl) {
      overviewGlobeWebGL = { error: true };
      return;
    }
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      if (!shader) throw Error("shader allocation failed");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) || "shader compile error");
      return shader;
    };
    try {
      const vertex = compile(gl.VERTEX_SHADER, "attribute vec3 aPosition;attribute vec2 aUv;uniform float uRotation;uniform float uTilt;uniform vec2 uScale;varying vec2 vUv;varying vec3 vNormal;void main(){float c=cos(uRotation),s=sin(uRotation),ct=cos(uTilt),st=sin(uTilt);vec3 y=vec3(aPosition.x*c+aPosition.z*s,aPosition.y,aPosition.z*c-aPosition.x*s);vec3 p=vec3(y.x,y.y*ct-y.z*st,y.y*st+y.z*ct);vUv=aUv;vNormal=p;gl_Position=vec4(p.x*uScale.x,p.y*uScale.y,-p.z*0.8,1.0);}");
      const fragment = compile(gl.FRAGMENT_SHADER, "precision mediump float;uniform sampler2D uMap;varying vec2 vUv;varying vec3 vNormal;void main(){vec3 color=texture2D(uMap,vUv).rgb;vec3 light=normalize(vec3(-0.38,0.42,0.82));float diffuse=max(dot(normalize(vNormal),light),0.0);float shade=0.52+0.48*diffuse;gl_FragColor=vec4(color*shade,1.0);}");
      const program = gl.createProgram();
      if (!program) throw Error("program allocation failed");
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || "program link error");
      gl.useProgram(program);
      const latSteps = 48, lonSteps = 96, positions = [], uvs = [], indices = [];
      for (let row = 0; row <= latSteps; row++) {
        const lat = -Math.PI / 2 + Math.PI * row / latSteps, cl = Math.cos(lat);
        for (let col = 0; col <= lonSteps; col++) {
          const lon = -Math.PI + 2 * Math.PI * col / lonSteps;
          positions.push(cl * Math.sin(lon), Math.sin(lat), cl * Math.cos(lon));
          uvs.push(col / lonSteps, row / latSteps);
        }
      }
      const stride = lonSteps + 1;
      for (let row = 0; row < latSteps; row++) for (let col = 0; col < lonSteps; col++) {
        const a = row * stride + col, b = a + stride;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
      const buffer = (data, size, location2) => {
        const item = gl.createBuffer();
        if (!item) throw Error("buffer allocation failed");
        gl.bindBuffer(gl.ARRAY_BUFFER, item);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        const attr = gl.getAttribLocation(program, location2);
        gl.enableVertexAttribArray(attr);
        gl.vertexAttribPointer(attr, size, gl.FLOAT, false, 0, 0);
      };
      buffer(positions, 3, "aPosition");
      buffer(uvs, 2, "aUv");
      const indexBuffer = gl.createBuffer();
      if (!indexBuffer) throw Error("index buffer allocation failed");
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
      const texture = gl.createTexture();
      if (!texture) throw Error("texture allocation failed");
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);
      const webgl = { error: false, gl, program, indexBuffer, indexCount: indices.length, rotation: gl.getUniformLocation(program, "uRotation"), tilt: gl.getUniformLocation(program, "uTilt"), scale: gl.getUniformLocation(program, "uScale"), texture, loaded: false, source: "" };
      overviewGlobeWebGL = webgl;
      loadGlobeTexture(webgl, globeTextureSource());
    } catch (error) {
      overviewGlobeWebGL = { error: true };
      console.warn("Globe texture unavailable:", error instanceof Error ? error.message : String(error));
    }
  }
  function drawGlobeTexture(width, height, radius, dpr) {
    setupGlobeTexture();
    const base = $2("#overviewGlobeBase"), webgl = overviewGlobeWebGL;
    if (!base || !webgl || webgl.error) return;
    if (base.width !== Math.round(width * dpr) || base.height !== Math.round(height * dpr)) {
      base.width = Math.round(width * dpr);
      base.height = Math.round(height * dpr);
    }
    const { gl } = webgl;
    gl.viewport(0, 0, base.width, base.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!webgl.loaded) return;
    gl.useProgram(webgl.program);
    gl.bindTexture(gl.TEXTURE_2D, webgl.texture);
    gl.uniform1f(webgl.rotation, overviewGlobeRotation || 0);
    gl.uniform1f(webgl.tilt, overviewGlobeTilt || 0);
    gl.uniform2f(webgl.scale, 2 * radius / width, 2 * radius / height);
    gl.drawElements(gl.TRIANGLES, webgl.indexCount, gl.UNSIGNED_SHORT, 0);
  }
  function rotateGlobeVector(v, rotation = overviewGlobeRotation || 0, tilt = overviewGlobeTilt || 0) {
    const c = Math.cos(rotation), s = Math.sin(rotation), ct = Math.cos(tilt), st = Math.sin(tilt), x = v.x * c + v.z * s, z = v.z * c - v.x * s;
    return { x, y: v.y * ct - z * st, z: v.y * st + z * ct };
  }
  function globeVector(lat, lon, rotation = overviewGlobeRotation || 0) {
    const p = lat * Math.PI / 180, l = lon * Math.PI / 180, c = Math.cos(p);
    return rotateGlobeVector({ x: c * Math.sin(l), y: Math.sin(p), z: c * Math.cos(l) }, rotation);
  }
  function renderOverviewGlobe2() {
    const canvas = $2("#overviewGlobeCanvas");
    if (!canvas) return;
    const nodes = [];
    const valid = (lat, lon) => Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180;
    const local = state2.localGeo;
    if (local && valid(local.latitude, local.longitude)) nodes.push({ id: "local", name: "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC", host: "", city: local.city || "", country: local.country_name || "", lat: Number(local.latitude), lon: Number(local.longitude), online: true });
    for (const server of state2.servers) {
      if (!valid(server.geo_latitude, server.geo_longitude)) continue;
      const status2 = state2.serverStatus.find((x) => x.id === server.id);
      nodes.push({ id: server.id, name: server.name || server.id, host: server.host || "", city: server.geo_city || "", country: server.geo_country_name || "", lat: Number(server.geo_latitude), lon: Number(server.geo_longitude), online: status2?.reachable !== false });
    }
    const byId = new Map(nodes.map((n) => [n.id, n])), links = /* @__PURE__ */ new Map(), groups = /* @__PURE__ */ new Map();
    for (const tunnel of state2.tunnels) {
      const id = tunnel.id || "unknown", list = groups.get(id) || [];
      list.push(tunnel);
      groups.set(id, list);
    }
    for (const [id, items] of groups) {
      const endpoints = [...new Map(items.map((t) => [String(t.server_id || "local"), t])).values()];
      let pairs = [];
      if (endpoints.length > 1) {
        for (let i = 1; i < endpoints.length; i++) pairs.push([String(endpoints[0].server_id || "local"), String(endpoints[i].server_id || "local")]);
      } else {
        const item = endpoints[0], source = String(item.server_id || "local"), meta = item.metadata || {};
        let peer = String(meta.outer_peer || meta.peer || "").replace(/^\[|\]$/g, "");
        if ((peer.match(/:/g) || []).length === 1) peer = peer.slice(0, peer.lastIndexOf(":"));
        const target = state2.servers.find((s) => s.host === peer)?.id;
        if (target) pairs.push([source, target]);
      }
      for (const [a, b] of pairs) {
        if (a === b || !byId.has(a) || !byId.has(b)) continue;
        const key = [a, b].sort().join("|"), entry = links.get(key) || { a, b, items: [] };
        entry.items.push(...items);
        links.set(key, entry);
      }
    }
    overviewGlobeNodes = nodes;
    overviewGlobeLinks = [...links.values()];
    if (overviewGlobeRotation === null && nodes.length) {
      const avg = nodes.reduce((sum, n) => sum + n.lon, 0) / nodes.length;
      overviewGlobeRotation = -avg * Math.PI / 180;
    }
    const count = $2("#overviewGlobeCount");
    if (count) count.textContent = `${nodes.length} \u0633\u0631\u0648\u0631 \xB7 ${overviewGlobeLinks.length} \u0645\u0633\u06CC\u0631`;
    const serverList = $2("#overviewGlobeServers");
    if (serverList) serverList.innerHTML = nodes.map((n) => `<span class="globe-server-chip ${n.online ? "" : "offline"}"><i></i><span>${escapeHtml(n.name)}</span><small>${escapeHtml([n.city, n.country].filter(Boolean).join(" \xB7 ") || "\u0645\u06A9\u0627\u0646 GeoIP")}</small></span>`).join("") || "";
    const missing = state2.servers.length + 1 - nodes.length, message2 = $2("#overviewGlobeMessage");
    if (!message2) return;
    if (document.documentElement.dataset.layoutTheme !== "atlas" && overviewGlobeWebGL?.error) {
      message2.textContent = "\u0628\u0627\u0641\u062A \u0646\u0642\u0634\u0647 \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0646\u0634\u062F.";
      message2.hidden = false;
    } else if (missing) {
      message2.textContent = `\u0645\u06A9\u0627\u0646 GeoIP \u0628\u0631\u0627\u06CC ${missing} \u0633\u0631\u0648\u0631 \u0647\u0646\u0648\u0632 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u0627\u06AF\u0631 \u062A\u0627\u0632\u0647 \u062B\u0628\u062A \u0634\u062F\u0647\u060C \u0686\u0646\u062F \u0644\u062D\u0638\u0647 \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0631\u0633\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.`;
      message2.hidden = false;
    } else message2.hidden = true;
    if (!overviewGlobeObserver) {
      overviewGlobeObserver = new ResizeObserver(() => {
        if (state2.page === "overview" && !($2("#app")?.hidden ?? true) && !overviewGlobeFrame) overviewGlobeFrame = requestAnimationFrame(drawOverviewGlobe);
      });
      const parent = canvas.parentElement;
      if (parent) overviewGlobeObserver.observe(parent);
    }
    if (!overviewGlobeFrame) overviewGlobeFrame = requestAnimationFrame(drawOverviewGlobe);
  }
  function drawOverviewGlobe() {
    overviewGlobeFrame = 0;
    const canvas = $2("#overviewGlobeCanvas"), stage = canvas?.parentElement;
    if (!canvas || !stage) return;
    if (state2.page !== "overview" || ($2("#app")?.hidden ?? true)) return;
    const bounds = stage.getBoundingClientRect(), width = Math.max(1, bounds.width), height = Math.max(1, bounds.height), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    drawGlobeTexture(width, height, Math.min(width * 0.41, height * 0.47, 280), dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const cx = width / 2, cy = height / 2, radius = Math.min(width * 0.41, height * 0.47, 280), reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!overviewGlobeDrag && !reduced) overviewGlobeRotation = (overviewGlobeRotation || 0) + 22e-5;
    const project = (v, scale = 1) => ({ x: cx + v.x * radius * scale, y: cy - v.y * radius * scale, z: v.z });
    const globePath = (points, close = false) => {
      let open = false, segments = 0;
      ctx.beginPath();
      for (const [lat, lon] of points) {
        const q = project(globeVector(lat, lon, overviewGlobeRotation || 0));
        if (q.z > 0.015) {
          if (!open) {
            ctx.moveTo(q.x, q.y);
            open = true;
          } else ctx.lineTo(q.x, q.y);
          segments++;
        } else open = false;
      }
      if (close && segments > 2) ctx.closePath();
      return segments;
    };
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = "#72d8d522";
    ctx.lineWidth = 0.8;
    for (let lat = -60; lat <= 60; lat += 30) {
      const points = [];
      for (let lon = -180; lon <= 180; lon += 4) points.push([lat, lon]);
      globePath(points);
    }
    for (let lon = -150; lon < 180; lon += 30) {
      const points = [];
      for (let lat = -88; lat <= 88; lat += 3) points.push([lat, lon]);
      globePath(points);
    }
    for (const link of overviewGlobeLinks) {
      const a = overviewGlobeNodes.find((n) => n.id === link.a), b = overviewGlobeNodes.find((n) => n.id === link.b);
      if (!a || !b) continue;
      const av = globeVectorRaw(a.lat, a.lon), bv = globeVectorRaw(b.lat, b.lon), dot = Math.max(-1, Math.min(1, av.x * bv.x + av.y * bv.y + av.z * bv.z)), angle = Math.acos(dot), sin = Math.sin(angle), up = link.items.some((t) => t.health?.state === "up"), down = link.items.some((t) => ["down", "error"].includes(String(t.health?.state)));
      ctx.beginPath();
      let open = false;
      for (let i = 0; i <= 48; i++) {
        const t = i / 48, wa = sin ? Math.sin((1 - t) * angle) / sin : 1 - t, wb = sin ? Math.sin(t * angle) / sin : t, v = rotateGlobeVector({ x: wa * av.x + wb * bv.x, y: wa * av.y + wb * bv.y, z: wa * av.z + wb * bv.z }), lift = 1 + 0.18 * Math.sin(Math.PI * t), q = project(v, lift);
        if (q.z > 0) {
          if (!open) {
            ctx.moveTo(q.x, q.y);
            open = true;
          } else ctx.lineTo(q.x, q.y);
        } else open = false;
      }
      ctx.strokeStyle = down ? "#ef7479" : up ? "#35d2a5" : "#b59bea";
      ctx.lineWidth = 1.7;
      ctx.setLineDash(down ? [4, 4] : []);
      ctx.shadowColor = down ? "#ef747955" : up ? "#35d2a566" : "transparent";
      ctx.shadowBlur = 7;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.setLineDash([]);
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = "#70cfe966";
    ctx.lineWidth = 1.3;
    ctx.stroke();
    const visible = [];
    ctx.font = "600 10px Tahoma,Arial";
    for (const node2 of overviewGlobeNodes) {
      const q = project(globeVector(node2.lat, node2.lon));
      if (q.z < 0) continue;
      visible.push({ node: node2, q, label: node2.name.length > 18 ? node2.name.slice(0, 17) + "\u2026" : node2.name });
    }
    for (const item of visible) {
      const { node: node2, q } = item;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = node2.id === "local" ? "#66e0c0" : "#7de5ef";
      ctx.globalAlpha = 0.2;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = node2.id === "local" ? "#66e0c0" : "#8beaf2";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#e8ffff";
      ctx.stroke();
    }
    const placed = [], labelNodes = visible.map((x) => x.q);
    for (const { q, label: label3 } of visible) {
      const tw = ctx.measureText(label3).width + 12, h = 19, candidates = [[q.x + 10, q.y - h / 2], [q.x - tw - 10, q.y - h / 2], [q.x - tw / 2, q.y - h - 9], [q.x - tw / 2, q.y + 9], [q.x + 8, q.y - h - 5], [q.x + 8, q.y + 5], [q.x - tw - 8, q.y - h - 5], [q.x - tw - 8, q.y + 5]];
      let best = null, bestScore = Infinity;
      for (const [x, y] of candidates) {
        const rect = { x, y, w: tw, h }, outside = Math.max(0, 6 - x) + Math.max(0, x + tw - width - 6) + Math.max(0, 6 - y) + Math.max(0, y + h - height - 6);
        let score = outside * 100;
        for (const other of placed) {
          const overlap = Math.max(0, Math.min(x + tw, other.x + other.w) - Math.max(x, other.x)) * Math.max(0, Math.min(y + h, other.y + other.h) - Math.max(y, other.y));
          score += overlap * 8;
        }
        for (const point of labelNodes) {
          if (Math.abs(point.x - (x + tw / 2)) < tw / 2 + 7 && Math.abs(point.y - (y + h / 2)) < h / 2 + 7) score += 100;
        }
        if (score < bestScore) {
          bestScore = score;
          best = rect;
        }
      }
      if (!best) continue;
      placed.push(best);
      ctx.fillStyle = "#07151ddd";
      ctx.beginPath();
      ctx.roundRect(best.x, best.y, tw, h, 7);
      ctx.fill();
      ctx.fillStyle = "#e8f6f7";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label3, best.x + 6, best.y + h / 2);
    }
    overviewGlobeFrame = requestAnimationFrame(drawOverviewGlobe);
  }
  function globeVectorRaw(lat, lon) {
    const p = lat * Math.PI / 180, l = lon * Math.PI / 180, c = Math.cos(p);
    return { x: c * Math.sin(l), y: Math.sin(p), z: c * Math.cos(l) };
  }
  const overviewGlobeCanvas = $2("#overviewGlobeCanvas");
  if (overviewGlobeCanvas) {
    overviewGlobeCanvas.style.touchAction = "none";
    overviewGlobeCanvas.addEventListener("pointerdown", (e) => {
      overviewGlobeDrag = { x: e.clientX, y: e.clientY };
      overviewGlobeCanvas.setPointerCapture(e.pointerId);
    });
    overviewGlobeCanvas.addEventListener("pointermove", (e) => {
      if (overviewGlobeDrag) {
        overviewGlobeRotation = (overviewGlobeRotation || 0) + (e.clientX - overviewGlobeDrag.x) * 8e-3;
        overviewGlobeTilt = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, (overviewGlobeTilt || 0) + (e.clientY - overviewGlobeDrag.y) * 8e-3));
        overviewGlobeDrag.x = e.clientX;
        overviewGlobeDrag.y = e.clientY;
      }
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) overviewGlobeCanvas.addEventListener(type, () => {
      overviewGlobeDrag = null;
    });
  }
  return { renderOverviewGlobe: renderOverviewGlobe2 };
}

// web/src/panel/overview-resources.ts
function element16(selector) {
  return document.querySelector(selector);
}
function overviewServerCounts(servers, statuses2) {
  const ids = /* @__PURE__ */ new Set(["local", ...servers.map((server) => server.id)]);
  const known = new Map(statuses2.filter((server) => ids.has(server.id) && typeof server.reachable === "boolean").map((server) => [server.id, server.reachable]));
  return { total: ids.size, online: known.size ? [...known.values()].filter(Boolean).length : null };
}
function createOverviewResources({ state: state2, getPositions }) {
  function orderedStatuses(items) {
    const fallback = { local: { x: 760, y: 500 } };
    const positions = getPositions();
    return [...items].sort((left, right) => {
      if (left.id === "local") return -1;
      if (right.id === "local") return 1;
      const a = positions?.[left.id] || fallback[left.id];
      const b = positions?.[right.id] || fallback[right.id];
      if (!a && !b) return left.id.localeCompare(right.id);
      if (!a) return 1;
      if (!b) return -1;
      return Number(a.y) - Number(b.y) || Number(b.x) - Number(a.x);
    });
  }
  function renderOverviewResources2() {
    const box = element16("#resourceCards");
    if (!box) return;
    const samples = state2.serverStatus.filter((server) => server.resources);
    const checked = Math.max(0, ...samples.map((server) => Number(server.resources?.checked_at) || 0));
    const now = Date.now() / 1e3;
    const isFresh = (server) => server.id === "local" || Boolean(server.resources?.checked_at && now - server.resources.checked_at <= 45);
    const activeTunnels = new Set(state2.tunnels.filter((tunnel) => tunnel.health?.state === "up").map((tunnel) => tunnel.id)).size;
    const central = state2.serverStatus.find((server) => server.id === "local")?.resources;
    const download = element16("#overviewDownload");
    const upload = element16("#overviewUpload");
    const tunnelCount = element16("#overviewHeroTunnels");
    const updated = element16("#overviewUpdated");
    if (download) download.textContent = central ? formatRate(central.download_bytes_per_sec) : "\u2014";
    if (upload) upload.textContent = central ? formatRate(central.upload_bytes_per_sec) : "\u2014";
    if (tunnelCount) tunnelCount.textContent = String(activeTunnels);
    if (updated) updated.textContent = checked ? `\u0622\u062E\u0631\u06CC\u0646 \u0646\u0645\u0648\u0646\u0647\u200C\u0628\u0631\u062F\u0627\u0631\u06CC \xB7 ${new Date(checked * 1e3).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0646\u062E\u0633\u062A\u06CC\u0646 \u0646\u0645\u0648\u0646\u0647\u200C\u0628\u0631\u062F\u0627\u0631\u06CC";
    const items = orderedStatuses(state2.serverStatus);
    if (!items.length) {
      box.innerHTML = '<div class="resource-empty is-loading" role="status">\u062F\u0631 \u062D\u0627\u0644 \u06AF\u0631\u0641\u062A\u0646 \u0646\u062E\u0633\u062A\u06CC\u0646 \u0646\u0645\u0648\u0646\u0647 \u0627\u0632 \u0633\u0631\u0648\u0631\u0647\u0627\u2026</div>';
      return;
    }
    box.innerHTML = items.map((server) => {
      const resource = server.resources;
      const fresh = isFresh(server);
      const isCore = server.id === "local";
      const name = isCore ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : state2.servers.find((item) => item.id === server.id)?.name || server.id;
      const host = isCore ? "\u0645\u06CC\u0632\u0628\u0627\u0646 \u067E\u0646\u0644 \xB7 Core" : state2.servers.find((item) => item.id === server.id)?.host || server.host || "";
      const stateClass = server.reachable === false ? " is-offline" : !fresh && resource ? " is-stale" : "";
      const badge = server.reachable && fresh ? '<span class="pill resource-state up">\u0622\u0646\u0644\u0627\u06CC\u0646</span>' : server.reachable === false ? '<span class="pill resource-state down">\u0642\u0637\u0639</span>' : '<span class="pill resource-state warn">\u062F\u0627\u062F\u0647 \u0642\u062F\u06CC\u0645\u06CC</span>';
      const head = `<article class="resource-server${isCore ? " is-core" : ""}${stateClass}"><div class="resource-server-head"><div class="resource-server-name"><span class="resource-server-icon" aria-hidden="true">${isCore ? "\u25C8" : "\u25A3"}</span><div><strong>${escapeHtml(name)}</strong><small>${isCore ? escapeHtml(host) : `<bdi dir="ltr">${escapeHtml(host)}</bdi>`}</small></div></div>${badge}</div>`;
      if (!resource) return `${head}<div class="resource-empty ${server.reachable === false ? "is-error" : "is-loading"}">${server.reachable === false ? `\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F${server.error ? ` \xB7 <bdi dir="auto">${escapeHtml(server.error)}</bdi>` : ""}` : "\u062F\u0627\u062F\u0647\u0654 \u0645\u0646\u0627\u0628\u0639 \u0647\u0646\u0648\u0632 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A"}</div></article>`;
      if (!fresh) return `${head}<div class="resource-empty is-stale">\u062F\u0627\u062F\u0647\u0654 \u0645\u0646\u0627\u0628\u0639 \u062A\u0627\u0632\u0647 \u0646\u06CC\u0633\u062A\u061B \u0622\u062E\u0631\u06CC\u0646 \u067E\u0627\u0633\u062E ${resource.checked_at ? new Date(resource.checked_at * 1e3).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "\u0646\u0627\u0645\u0634\u062E\u0635"} \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F.</div></article>`;
      const swap = resource.swap_total_bytes ? resourceMeter("\u21C5", "Swap", resource.swap_percent, `<bdi dir="ltr">${formatBytes(resource.swap_used_bytes)}</bdi> \u0627\u0632 <bdi dir="ltr">${formatBytes(resource.swap_total_bytes)}</bdi>`) : resourceMeter("\u21C5", "Swap", 0, "\u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A");
      const interfaces = (resource.net_interfaces || []).join(", ") || "\u06A9\u0627\u0631\u062A \u0641\u06CC\u0632\u06CC\u06A9\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F";
      const checkedAt = resource.checked_at ? new Date(resource.checked_at * 1e3).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
      return `${head}<div class="resource-metrics">${resourceMeter("\u25C9", "CPU", resource.cpu_percent, `Load \xB7 <bdi dir="ltr">${Number(resource.load_1m || 0).toFixed(2)}</bdi>`)}${resourceMeter("\u25A4", "RAM", resource.memory_percent, `<bdi dir="ltr">${formatBytes(resource.memory_used_bytes)}</bdi> \u0627\u0632 <bdi dir="ltr">${formatBytes(resource.memory_total_bytes)}</bdi>`)}${swap}${resourceMeter("\u25A7", `\u062F\u06CC\u0633\u06A9 <bdi dir="ltr">${escapeHtml(resource.disk_mount || "/")}</bdi>`, resource.disk_percent, `<bdi dir="ltr">${formatBytes(resource.disk_used_bytes)}</bdi> \u0627\u0632 <bdi dir="ltr">${formatBytes(resource.disk_total_bytes)}</bdi>`)}<div class="resource-network"><span class="resource-network-title">\u062A\u0631\u0627\u0641\u06CC\u06A9 \u06A9\u0627\u0631\u062A \u0634\u0628\u06A9\u0647 \xB7 <bdi dir="ltr">${escapeHtml(interfaces)}</bdi></span><span class="resource-network-item download"><span><i>\u2193</i> \u062F\u0627\u0646\u0644\u0648\u062F</span><b dir="ltr">${formatRate(resource.download_bytes_per_sec)}</b></span><span class="resource-network-item"><span><i>\u2191</i> \u0622\u067E\u0644\u0648\u062F</span><b dir="ltr">${formatRate(resource.upload_bytes_per_sec)}</b></span></div></div><div class="resource-server-foot"><span>\u0631\u0648\u0634\u0646 \u0627\u0632 ${formatUptime(resource.uptime_seconds)}</span><span>${checkedAt}</span></div></article>`;
    }).join("");
  }
  return { renderOverviewResources: renderOverviewResources2 };
}

// web/src/panel/traffic-dashboard.ts
var selectedServers = null;
var searchText = "";
var sortMode = "total";
var eventsBound = false;
function amount(value) {
  return Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0;
}
function ratio(value, total) {
  return total > 0 ? Math.max(0, Math.min(100, value / total * 100)) : 0;
}
function counter(traffic) {
  return amount(traffic?.received_bytes) + amount(traffic?.sent_bytes);
}
function trafficValue(value) {
  return `<bdi dir="ltr" class="traffic-value">${escapeHtml(value)}</bdi>`;
}
function trafficDirection(direction, value) {
  return `<span class="traffic-direction"><span aria-hidden="true">${direction === "rx" ? "\u2193" : "\u2191"}</span>${direction === "rx" ? "\u062F\u0631\u06CC\u0627\u0641\u062A" : "\u0627\u0631\u0633\u0627\u0644"} ${trafficValue(value)}</span>`;
}
function hasCounter(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function renderTrafficDashboard(state2) {
  const root = document.querySelector("#trafficDashboard");
  if (!root) return;
  const tunnels2 = state2.tunnels.filter((item) => item.traffic).map((item) => ({
    id: item.id,
    kind: "\u062A\u0648\u0646\u0644",
    server: item.server_id || item.traffic?.server_id || "local",
    traffic: item.traffic
  }));
  const forwards = (state2.dashboardForwards || state2.forwards).filter((item) => item.traffic).map((item) => ({
    id: item.id,
    kind: "Port Forward",
    server: item.server_id || "local",
    traffic: item.traffic
  }));
  const allItems = [...tunnels2, ...forwards];
  const serverIds = [.../* @__PURE__ */ new Set(["local", ...state2.servers.map((server) => server.id), ...allItems.map((item) => item.server)])];
  if (selectedServers && [...selectedServers].some((id) => !serverIds.includes(id))) selectedServers = new Set([...selectedServers].filter((id) => serverIds.includes(id)));
  const selected = selectedServers || new Set(serverIds);
  const items = allItems.filter((item) => selected.has(item.server) && (!searchText || `${item.id} ${item.kind} ${item.server}`.toLocaleLowerCase().includes(searchText)));
  const totalReceived = items.reduce((sum, item) => sum + amount(item.traffic.received_bytes), 0);
  const totalSent = items.reduce((sum, item) => sum + amount(item.traffic.sent_bytes), 0);
  const liveServers = (state2.serverStatus || []).filter((server) => selected.has(server.id || "local"));
  const serverDownload = liveServers.reduce((sum, server) => sum + amount(server.resources?.download_bytes_per_sec), 0);
  const serverUpload = liveServers.reduce((sum, server) => sum + amount(server.resources?.upload_bytes_per_sec), 0);
  const latest = items.map((item) => amount(item.traffic.checked_at)).filter(Boolean).sort((a, b) => b - a)[0];
  const sampled = latest ? new Date(latest * 1e3).toLocaleString("fa-IR") : "\u0632\u0645\u0627\u0646 \u0646\u0645\u0648\u0646\u0647 \u062F\u0631 API \u062B\u0628\u062A \u0646\u0634\u062F\u0647";
  const summary = (label3, value, received, sent, available = true) => `<article class="traffic-summary-card"><span>${label3}</span>${available ? `<b>${trafficValue(formatBytes(value))}</b><div class="traffic-summary-split">${trafficDirection("rx", formatBytes(received))}${trafficDirection("tx", formatBytes(sent))}</div>` : '<p class="traffic-summary-unavailable">\u0634\u0645\u0627\u0631\u0646\u062F\u0647 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.</p>'}</article>`;
  const selectedForwards = forwards.filter((item) => selected.has(item.server));
  const serverLabel = (id) => id === "local" ? "\u0633\u0631\u0648\u0631 \u067E\u0646\u0644" : state2.servers.find((value) => value.id === id)?.name || id;
  const visibleServerIds = serverIds.filter((id) => selected.has(id) && (!searchText || `${id} ${serverLabel(id)} ${allItems.filter((item) => item.server === id).map((item) => item.id).join(" ")}`.toLocaleLowerCase().includes(searchText))).sort((a, b) => sortMode === "name" ? serverLabel(a).localeCompare(serverLabel(b), "fa") : allItems.filter((item) => item.server === b).reduce((sum, item) => sum + counter(item.traffic), 0) - allItems.filter((item) => item.server === a).reduce((sum, item) => sum + counter(item.traffic), 0));
  const grouped = visibleServerIds.map((id) => {
    const serverItems = items.filter((item) => item.server === id).sort((a, b) => sortMode === "name" ? a.id.localeCompare(b.id) : counter(b.traffic) - counter(a.traffic));
    const serverTunnels = serverItems.filter((item) => item.kind === "\u062A\u0648\u0646\u0644");
    const serverForwards = serverItems.filter((item) => item.kind !== "\u062A\u0648\u0646\u0644");
    const status2 = (state2.serverStatus || []).find((item) => (item.id || "local") === id);
    const download = amount(status2?.resources?.download_bytes_per_sec), upload = amount(status2?.resources?.upload_bytes_per_sec);
    const label3 = serverLabel(id);
    const sum = serverItems.reduce((n, item) => n + counter(item.traffic), 0);
    const rx = serverItems.reduce((n, item) => n + amount(item.traffic.received_bytes), 0);
    const tx = serverItems.reduce((n, item) => n + amount(item.traffic.sent_bytes), 0);
    return `<section class="traffic-server"><header><div><h3>${escapeHtml(label3)}</h3><small dir="ltr">${escapeHtml(id)}</small></div><b>${trafficValue(formatBytes(sum))}</b></header><div class="traffic-server-stats"><span>\u0634\u0645\u0627\u0631\u0646\u062F\u0647\u0654 \u0645\u0648\u0627\u0631\u062F: ${trafficValue(formatBytes(sum))} <small>(\u062F\u0631\u06CC\u0627\u0641\u062A ${trafficValue(formatBytes(rx))} \xB7 \u0627\u0631\u0633\u0627\u0644 ${trafficValue(formatBytes(tx))})</small></span><span class="traffic-live-directions">\u0646\u0631\u062E \u0632\u0646\u062F\u0647: ${trafficDirection("rx", formatRate(download))} ${trafficDirection("tx", formatRate(upload))}</span></div><div class="traffic-kind-head"><strong>\u062A\u0648\u0646\u0644\u200C\u0647\u0627</strong><small>${serverTunnels.length.toLocaleString("fa-IR")} \u0645\u0648\u0631\u062F</small></div><div class="traffic-items">${serverTunnels.map((item) => card(item)).join("") || '<div class="traffic-empty">\u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0634\u0645\u0627\u0631\u0646\u062F\u0647\u0654 \u062A\u0648\u0646\u0644\u06CC \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A.</div>'}</div><div class="traffic-kind-head"><strong>Port Forward\u0647\u0627</strong><small>${serverForwards.length.toLocaleString("fa-IR")} \u0645\u0648\u0631\u062F</small></div><div class="traffic-items">${serverForwards.map((item) => card(item)).join("") || '<div class="traffic-empty">\u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0634\u0645\u0627\u0631\u0646\u062F\u0647\u0654 \u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A.</div>'}</div></section>`;
  }).join("");
  function card(item) {
    if (searchText && !`${item.id} ${item.kind} ${item.server}`.toLocaleLowerCase().includes(searchText)) return "";
    const rx = amount(item.traffic.received_bytes), tx = amount(item.traffic.sent_bytes), sum = rx + tx;
    return `<article class="traffic-item"><div class="traffic-item-head"><div><strong>${escapeHtml(item.id)}</strong><small>${escapeHtml(item.kind)}</small></div><b>${trafficValue(formatBytes(sum))}</b></div><div class="traffic-bar" role="img" aria-label="\u062F\u0631\u06CC\u0627\u0641\u062A ${formatBytes(rx)}\u060C \u0627\u0631\u0633\u0627\u0644 ${formatBytes(tx)}"><i class="traffic-bar-received" style="width:${ratio(rx, sum)}%"></i><i class="traffic-bar-sent" style="width:${ratio(tx, sum)}%"></i></div><div class="traffic-item-foot">${trafficDirection("rx", formatBytes(rx))}${trafficDirection("tx", formatBytes(tx))}</div></article>`;
  }
  root.innerHTML = `<div class="traffic-dashboard-head"><div><span class="section-kicker">\u0645\u0635\u0631\u0641 \u062A\u062C\u0645\u0639\u06CC</span><h2 id="trafficDashboardTitle">\u062A\u0631\u0627\u0641\u06CC\u06A9 \u0634\u0628\u06A9\u0647</h2><p>\u0634\u0645\u0627\u0631\u0646\u062F\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC API\u061B \u062A\u0627\u0631\u06CC\u062E\u0686\u0647\u0654 \u0632\u0645\u0627\u0646\u06CC \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.</p></div><div class="traffic-bar-legend" aria-hidden="true"><span><i class="traffic-bar-received"></i>\u062F\u0631\u06CC\u0627\u0641\u062A</span><span><i class="traffic-bar-sent"></i>\u0627\u0631\u0633\u0627\u0644</span></div></div><div class="traffic-controls"><label>\u062C\u0633\u062A\u200C\u0648\u062C\u0648 <input id="trafficSearch" type="search" value="${escapeHtml(searchText)}" placeholder="\u0634\u0646\u0627\u0633\u0647\u0654 \u0633\u0631\u0648\u0631\u060C \u062A\u0648\u0646\u0644 \u06CC\u0627 \u0641\u0648\u0631\u0648\u0627\u0631\u062F"></label><label>\u0645\u0631\u062A\u0628\u200C\u0633\u0627\u0632\u06CC <select id="trafficSort"><option value="total" ${sortMode === "total" ? "selected" : ""}>\u0628\u06CC\u0634\u062A\u0631\u06CC\u0646 \u0645\u0635\u0631\u0641</option><option value="name" ${sortMode === "name" ? "selected" : ""}>\u0646\u0627\u0645 \u0645\u0648\u0631\u062F</option></select></label><div class="traffic-server-picker"><strong>\u0633\u0631\u0648\u0631\u0647\u0627</strong><button type="button" class="ghost" data-traffic-all>\u0647\u0645\u0647</button><button type="button" class="ghost" data-traffic-none>\u067E\u0627\u06A9\u200C\u06A9\u0631\u062F\u0646</button><div>${serverIds.map((id) => `<label><input type="checkbox" data-traffic-server="${escapeHtml(id)}" ${selected.has(id) ? "checked" : ""}><span>${escapeHtml(id === "local" ? "\u0633\u0631\u0648\u0631 \u067E\u0646\u0644" : state2.servers.find((server) => server.id === id)?.name || id)}</span></label>`).join("")}</div></div></div><div class="traffic-summary">${summary("\u0645\u062C\u0645\u0648\u0639 \u0634\u0645\u0627\u0631\u0646\u062F\u0647\u200C\u0647\u0627\u06CC \u0642\u0627\u0628\u0644\u200C\u0645\u0634\u0627\u0647\u062F\u0647 \xB7 \u0627\u062D\u062A\u0645\u0627\u0644 \u0647\u0645\u200C\u067E\u0648\u0634\u0627\u0646\u06CC", totalReceived + totalSent, totalReceived, totalSent)}<article class="traffic-summary-card"><span>\u0646\u0631\u062E \u0632\u0646\u062F\u0647\u0654 \u0633\u0631\u0648\u0631\u0647\u0627\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647</span><b>${trafficValue(formatRate(serverDownload + serverUpload))}</b><div class="traffic-summary-split">${trafficDirection("rx", formatRate(serverDownload))}${trafficDirection("tx", formatRate(serverUpload))}</div></article>${summary("\u062A\u0648\u0646\u0644\u200C\u0647\u0627", tunnels2.filter((item) => selected.has(item.server)).reduce((n, item) => n + counter(item.traffic), 0), tunnels2.filter((item) => selected.has(item.server)).reduce((n, item) => n + amount(item.traffic.received_bytes), 0), tunnels2.filter((item) => selected.has(item.server)).reduce((n, item) => n + amount(item.traffic.sent_bytes), 0))}${summary("Port Forward\u0647\u0627", selectedForwards.reduce((n, item) => n + counter(item.traffic), 0), selectedForwards.reduce((n, item) => n + amount(item.traffic.received_bytes), 0), selectedForwards.reduce((n, item) => n + amount(item.traffic.sent_bytes), 0), selectedForwards.some(({ traffic }) => hasCounter(traffic.received_bytes) || hasCounter(traffic.sent_bytes)))}</div><div class="traffic-detail-head"><strong>\u062A\u0641\u06A9\u06CC\u06A9 \u0628\u0647\u200C\u0627\u0632\u0627\u06CC \u0633\u0631\u0648\u0631\u060C \u062A\u0648\u0646\u0644 \u0648 Port Forward</strong><small>\u0622\u062E\u0631\u06CC\u0646 \u0646\u0645\u0648\u0646\u0647\u0654 \u0645\u0648\u062C\u0648\u062F: ${escapeHtml(sampled)}</small></div><div class="traffic-server-list">${grouped || '<div class="traffic-empty">\u0633\u0631\u0648\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>'}</div><p class="traffic-note">API \u062A\u0627\u0631\u06CC\u062E\u0686\u0647\u0654 \u0632\u0645\u0627\u0646\u06CC \u06CC\u0627 \u0634\u0645\u0627\u0631\u0646\u062F\u0647\u0654 \u062A\u062C\u0645\u0639\u06CC \u0645\u0633\u062A\u0642\u0644 \u0628\u0631\u0627\u06CC \u062E\u0648\u062F \u0633\u0631\u0648\u0631 \u0627\u0631\u0627\u0626\u0647 \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F\u061B \u0646\u0631\u062E \u0633\u0631\u0648\u0631 \u0627\u0632 \u0646\u0645\u0648\u0646\u0647\u0654 \u0632\u0646\u062F\u0647\u0654 \u06A9\u0627\u0631\u062A \u0634\u0628\u06A9\u0647 \u0627\u0633\u062A. \u062C\u0645\u0639 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 Port Forward\u0647\u0627 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u06CC\u06A9 \u062C\u0631\u06CC\u0627\u0646 \u0631\u0627 \u0686\u0646\u062F \u0628\u0627\u0631 \u0628\u0634\u0645\u0627\u0631\u062F. \u0628\u0631\u0627\u06CC \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627 \u0641\u0642\u0637 \u0634\u0645\u0627\u0631\u0646\u062F\u0647\u200C\u0647\u0627\u06CC \u0645\u0648\u062C\u0648\u062F \u062F\u0631 \u0645\u0648\u062C\u0648\u062F\u06CC API \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.</p>`;
  if (!eventsBound) {
    root.addEventListener("change", (event) => {
      const target = event.target;
      if (target.id === "trafficSort") sortMode = target.value;
      if (target.matches("[data-traffic-server]")) {
        if (!selectedServers) selectedServers = new Set(serverIds);
        const id = target.dataset.trafficServer;
        if (target.checked) selectedServers.add(id);
        else selectedServers.delete(id);
      }
      renderTrafficDashboard(state2);
    });
    root.addEventListener("input", (event) => {
      const target = event.target;
      if (target.id !== "trafficSearch") return;
      searchText = target.value.trim().toLocaleLowerCase();
      renderTrafficDashboard(state2);
      const input = root.querySelector("#trafficSearch");
      input?.focus();
      input?.setSelectionRange(searchText.length, searchText.length);
    });
    root.addEventListener("click", (event) => {
      const target = event.target;
      if (target.closest("[data-traffic-all]")) selectedServers = null;
      else if (target.closest("[data-traffic-none]")) selectedServers = /* @__PURE__ */ new Set();
      else return;
      renderTrafficDashboard(state2);
    });
    eventsBound = true;
  }
}

// web/src/panel/mesh-enrollment.ts
var states4 = {
  enabled: "\u0645\u062C\u0648\u0632 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A",
  disabled: "\u0645\u062C\u0648\u0632 \u0646\u062F\u0627\u0631\u062F",
  unsafe: "\u0641\u0627\u06CC\u0644 \u0645\u062C\u0648\u0632 \u06CC\u0627 \u067E\u0648\u0634\u0647\u0654 \u0622\u0646 \u0627\u0645\u0646 \u0646\u06CC\u0633\u062A",
  tools: "\u0627\u0628\u0632\u0627\u0631\u0647\u0627\u06CC wg\u060C ip \u0648 ping \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F",
  identity: "\u0647\u0648\u06CC\u062A \u0645\u062F\u06CC\u0631\u06CC\u062A\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A",
  pin: "\u06A9\u0644\u06CC\u062F \u0645\u06CC\u0632\u0628\u0627\u0646 \u062F\u0631 \u0641\u0647\u0631\u0633\u062A \u0645\u0648\u0631\u062F \u0627\u0639\u062A\u0645\u0627\u062F Core \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F",
  destination: "\u0645\u0642\u0635\u062F \u06CC\u0627 \u0631\u0648\u0634 \u0627\u062A\u0635\u0627\u0644 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F",
  incompatible: "\u0646\u0633\u062E\u0647 \u06CC\u0627 \u067E\u0627\u0633\u062E \u0645\u062F\u06CC\u0631 \u0646\u0648\u062F \u0633\u0627\u0632\u06AF\u0627\u0631 \u0646\u06CC\u0633\u062A",
  unknown: "\u0648\u0636\u0639\u06CC\u062A \u0646\u0627\u0645\u0639\u0644\u0648\u0645 \u0627\u0633\u062A. \u0627\u0631\u062A\u0628\u0627\u0637\u060C \u06A9\u0644\u06CC\u062F \u0645\u06CC\u0632\u0628\u0627\u0646 \u0648 \u0646\u0633\u062E\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F"
};
var outcomes = {
  complete: "\u0645\u062C\u0648\u0632 \u0647\u0645\u0647\u0654 \u0646\u0648\u062F\u0647\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F.",
  interrupted: "\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0645\u062C\u0648\u0632 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F \u0648 Apply \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u0648\u0636\u0639\u06CC\u062A \u0646\u0647\u0627\u06CC\u06CC \u0647\u0631 \u0646\u0648\u062F \u0631\u0627 \u062F\u0631 \u0641\u0647\u0631\u0633\u062A \u0628\u0628\u06CC\u0646\u06CC\u062F.",
  changed: "\u0634\u0631\u0627\u06CC\u0637 \u06CC\u0627 \u0641\u0647\u0631\u0633\u062A \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A \u0648 Apply \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u067E\u06CC\u0634 \u0627\u0632 \u062A\u0644\u0627\u0634 \u0645\u062C\u062F\u062F\u060C \u0641\u0647\u0631\u0633\u062A \u0631\u0627 \u0628\u0627\u0632\u0628\u06CC\u0646\u06CC \u06A9\u0646\u06CC\u062F.",
  cancelled: "\u0627\u062F\u0627\u0645\u0647\u0654 \u0639\u0645\u0644\u06CC\u0627\u062A \u067E\u06CC\u0634 \u0627\u0632 Apply \u0644\u063A\u0648 \u0634\u062F. \u0645\u062C\u0648\u0632\u0647\u0627\u06CC\u06CC \u06A9\u0647 \u062A\u0627 \u0627\u06CC\u0646 \u0644\u062D\u0638\u0647 \u062B\u0628\u062A \u0634\u062F\u0647\u200C\u0627\u0646\u062F \u0628\u0627\u0642\u06CC \u0645\u06CC\u200C\u0645\u0627\u0646\u0646\u062F."
};
function attachMeshEnrollment(api2, getRole, apply, output, build, refreshStatus) {
  const panel = document.createElement("section");
  panel.id = "meshWgConsent";
  panel.hidden = true;
  panel.className = "mesh-routed-result";
  panel.setAttribute("aria-live", "polite");
  const summary = document.createElement("p");
  const list = document.createElement("ul");
  const actions = document.createElement("div");
  actions.className = "mesh-routed-actions";
  const confirm2 = document.createElement("button");
  confirm2.id = "meshWgConfirm";
  confirm2.type = "button";
  confirm2.textContent = "\u062A\u0623\u06CC\u06CC\u062F \u0622\u06AF\u0627\u0647\u0627\u0646\u0647 \u0648 \u0633\u0627\u062E\u062A/\u0627\u0639\u0645\u0627\u0644 Mesh";
  const cancel = document.createElement("button");
  cancel.id = "meshWgCancel";
  cancel.type = "button";
  cancel.className = "ghost";
  cancel.textContent = "\u0644\u063A\u0648";
  actions.append(confirm2, cancel);
  panel.append(summary, list, actions);
  output.before(panel);
  const remove = document.createElement("button");
  remove.id = "meshRemove";
  remove.type = "button";
  remove.className = "ghost";
  remove.textContent = "\u062D\u0630\u0641 Mesh";
  apply.after(remove);
  apply.textContent = "\u0633\u0627\u062E\u062A/\u0627\u0639\u0645\u0627\u0644 Mesh";
  const plan = document.querySelector("#meshRoutedPlan");
  let ticket = "";
  let next;
  let running = false;
  let epoch = 0;
  let cancellable = false;
  let cancelled = false;
  let staleActiveDelete = false;
  function busy(value) {
    apply.disabled = remove.disabled = value;
    if (plan) plan.disabled = value;
  }
  function sync() {
    remove.hidden = getRole() !== "admin";
    if (remove.hidden) {
      ++epoch;
      next = void 0;
      running = false;
      cancellable = false;
      cancelled = false;
      staleActiveDelete = false;
      panel.hidden = true;
      list.replaceChildren();
      busy(false);
    }
  }
  function show(data) {
    list.replaceChildren();
    for (const row of data.nodes) {
      const item = document.createElement("li");
      item.dataset.nodeId = row.id;
      const name = document.createElement("bdi");
      name.dir = "ltr";
      name.textContent = row.id + (row.host ? " \xB7 " + row.host : "");
      const detail = row.outcome === "created" ? " \xB7 \u062F\u0631 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0641\u0639\u0627\u0644 \u0634\u062F" : row.outcome === "uncertain" ? " \xB7 \u067E\u0627\u0633\u062E \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0642\u0637\u0639\u06CC \u0646\u0628\u0648\u062F" : !data.result && data.ticket && row.state === "disabled" ? " \xB7 \u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC" : row.state === "enabled" ? " \xB7 \u0627\u0632 \u0642\u0628\u0644 \u0641\u0639\u0627\u0644" : "";
      item.append(name, " \u2014 " + (states4[row.state] || states4.unknown) + detail);
      list.append(item);
    }
  }
  function markFailedNode(message2) {
    const prefix = message2.includes(" \u2014 ") ? message2.split(" \u2014 ")[0] : "";
    const targetId = prefix === "Core (local)" ? "local" : prefix;
    if (!targetId) return;
    for (const item of Array.from(list.querySelectorAll("li"))) {
      if (item.dataset.nodeId === targetId && !item.textContent?.includes("\u0646\u0627\u0645\u0648\u0641\u0642 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC")) {
        item.append(" \xB7 \u0646\u0627\u0645\u0648\u0641\u0642 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC");
      }
    }
  }
  const post3 = (operation, body) => api2(
    "/api/v1/mesh/wg-consent-" + operation,
    { method: "POST", body: JSON.stringify(body) }
  );
  function ask(label3, key, action3) {
    ticket = key;
    next = action3;
    confirm2.textContent = label3;
    cancel.textContent = label3.includes("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u062F\u0646") ? "\u0628\u0633\u062A\u0646" : "\u0644\u063A\u0648";
    actions.hidden = cancel.disabled = confirm2.hidden = false;
  }
  async function step(fn) {
    if (running || getRole() !== "admin") return;
    const request = ++epoch;
    running = true;
    cancelled = false;
    staleActiveDelete = false;
    next = void 0;
    panel.hidden = false;
    actions.hidden = true;
    busy(true);
    try {
      await fn();
    } catch (error) {
      if (request === epoch) {
        const warning = cancellable ? " \u0648\u0636\u0639\u06CC\u062A \u0646\u0647\u0627\u06CC\u06CC \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F." : "";
        const message2 = (error instanceof Error ? error.message : "\u0627\u0631\u062A\u0628\u0627\u0637 \u0642\u0637\u0639 \u0634\u062F.") + warning;
        markFailedNode(message2);
        summary.textContent = message2;
        list.querySelectorAll("input").forEach((input) => {
          input.value = "";
        });
      }
    } finally {
      if (request === epoch) {
        cancellable = running = false;
        if (!next) {
          actions.hidden = true;
          busy(false);
        }
      }
    }
  }
  async function identities(done) {
    const request = epoch;
    list.replaceChildren();
    summary.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0645\u0648\u0631\u062F \u0627\u0639\u062A\u0645\u0627\u062F Core \u0648 \u0648\u0627\u0633\u0637\u0647\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647\u2026";
    const data = await post3("identities", {});
    if (request !== epoch) return;
    if (!data.ticket) return done();
    void post3("cancel", { ticket: data.ticket }).catch(() => {
    });
    summary.textContent = "\u0647\u0648\u06CC\u062A SSH \u0628\u0639\u0636\u06CC \u0646\u0648\u062F\u0647\u0627 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u062F\u0631 \xAB\u0633\u0631\u0648\u0631\u0647\u0627\xBB \u06CC\u06A9\u200C\u0628\u0627\u0631 \u0641\u0627\u06CC\u0644 \u0627\u0639\u062A\u0645\u0627\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F\u061B \u0627\u06CC\u0646\u062C\u0627 \u0646\u06CC\u0627\u0632\u06CC \u0628\u0647 \u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0646 \u0627\u062B\u0631\u0627\u0646\u06AF\u0634\u062A \u0646\u06CC\u0633\u062A.";
    for (const row2 of data.nodes) {
      if (!row2.unknown) continue;
      const item = document.createElement("li");
      item.textContent = row2.id + (row2.via ? " \u0627\u0632 \u0637\u0631\u06CC\u0642 " + row2.via : "");
      list.append(item);
    }
    const go = document.createElement("button");
    go.type = "button";
    go.textContent = "\u062B\u0628\u062A \u06AF\u0631\u0648\u0647\u06CC \u0647\u0648\u06CC\u062A \u062F\u0631 \u0633\u0631\u0648\u0631\u0647\u0627";
    go.addEventListener("click", () => {
      document.querySelector('[data-page="servers"]')?.click();
      const trust = document.querySelector("#serverMeshTrust");
      if (trust) {
        trust.open = true;
        trust.scrollIntoView({ block: "center" });
      }
    });
    const row = document.createElement("li");
    row.append(go);
    list.append(row);
  }
  async function checkReadyAndAsk(expectedGeneration, reviewedNodes) {
    const request = epoch;
    summary.textContent = "\u0645\u062C\u0648\u0632 \u0647\u0645\u0647\u0654 \u0646\u0648\u062F\u0647\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A. \u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0622\u0645\u0627\u062F\u06AF\u06CC \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u062E\u0635\u0648\u0635\u06CC \u0648 \u0648\u0636\u0639\u06CC\u062A \u0645\u0634\u2026";
    let check;
    try {
      check = await post3("ready", { generation: expectedGeneration });
    } catch (error) {
      if (request !== epoch) return;
      const message2 = error instanceof Error ? error.message : "\u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
      markFailedNode(message2);
      summary.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC \u067E\u06CC\u0634 \u0627\u0632 Apply \u0645\u062A\u0648\u0642\u0641 \u0634\u062F: " + message2;
      return;
    }
    if (request !== epoch) return;
    if (check.nodes?.length) show({ nodes: check.nodes });
    else show({ nodes: reviewedNodes });
    if (check.generation !== expectedGeneration) {
      if (check.ticket) void post3("cancel", { ticket: check.ticket }).catch(() => {
      });
      summary.textContent = "\u0641\u0647\u0631\u0633\u062A \u06CC\u0627 \u0646\u0633\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u067E\u06CC\u0634 \u0627\u0632 Apply \u0645\u062A\u0648\u0642\u0641 \u0634\u062F.";
      return;
    }
    summary.textContent = check.mode === "existing" ? "\u0647\u0648\u06CC\u062A\u060C \u0645\u062C\u0648\u0632 \u0648 \u0648\u0636\u0639\u06CC\u062A \u0645\u0634 \u0645\u0648\u062C\u0648\u062F \u0631\u0648\u06CC \u0647\u0645\u0647\u0654 \u0646\u0648\u062F\u0647\u0627 \u0628\u0631\u0631\u0633\u06CC \u0634\u062F. \u0628\u0627\u0632\u0628\u06CC\u0646\u06CC \u0648 \u0627\u0639\u0645\u0627\u0644 \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0647\u0645\u06CC\u0646 \u0641\u0647\u0631\u0633\u062A \u0648 \u0646\u0633\u0644 \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0645\u06CC\u200C\u06A9\u0646\u06CC\u062F\u061F" : "\u0647\u0648\u06CC\u062A\u060C \u0645\u062C\u0648\u0632 \u0648 \u0622\u0645\u0627\u062F\u06AF\u06CC " + (check.endpoints || 0) + " \u0633\u0631 \u062A\u0648\u0646\u0644 \u0631\u0648\u06CC \u0647\u0645\u0647\u0654 \u0646\u0648\u062F\u0647\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F. \u0628\u0627 \u0627\u06CC\u0646 \u062A\u0623\u06CC\u06CC\u062F\u060C \u0633\u0627\u062E\u062A/\u0627\u0639\u0645\u0627\u0644 \u0645\u0634 \u0631\u0648\u06CC \u0647\u0645\u06CC\u0646 \u0641\u0647\u0631\u0633\u062A\u060C \u0646\u0633\u0644 \u0648 \u0646\u0634\u0633\u062A \u0645\u062F\u06CC\u0631 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0627\u062F\u0627\u0645\u0647 \u0645\u06CC\u200C\u062F\u0647\u06CC\u062F\u061F";
    ask("\u062A\u0623\u06CC\u06CC\u062F \u0622\u06AF\u0627\u0647\u0627\u0646\u0647 \u0648 \u0633\u0627\u062E\u062A/\u0627\u0639\u0645\u0627\u0644 Mesh", check.ticket, async () => {
      panel.hidden = true;
      await build(check.ticket, check.generation);
    });
  }
  async function unifiedBuild() {
    const request = epoch;
    list.replaceChildren();
    summary.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0647\u0648\u06CC\u062A\u060C \u0622\u0645\u0627\u062F\u06AF\u06CC \u0648 \u0645\u062C\u0648\u0632 \u0646\u0648\u062F\u0647\u0627\u2026";
    const data = await post3("review", {});
    if (request !== epoch) return;
    show(data);
    if (!data.ticket) {
      if (!data.nodes.every((row) => row.state === "enabled")) {
        summary.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC \u0645\u062A\u0648\u0642\u0641 \u0634\u062F \u0648 Apply \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u0648\u0636\u0639\u06CC\u062A \u0647\u0631 \u0646\u0648\u062F \u0631\u0627 \u062F\u0631 \u0641\u0647\u0631\u0633\u062A \u0628\u0628\u06CC\u0646\u06CC\u062F \u0648 \u0645\u0648\u0627\u0631\u062F \u0646\u0627\u0645\u0648\u0641\u0642 \u0631\u0627 \u0628\u0631\u0637\u0631\u0641 \u06A9\u0646\u06CC\u062F.";
        return;
      }
      return checkReadyAndAsk(data.generation, data.nodes);
    }
    summary.textContent = "\u0648\u0636\u0639\u06CC\u062A \u0647\u0645\u0647\u0654 \u0646\u0648\u062F\u0647\u0627 \u0628\u0631\u0631\u0633\u06CC \u0634\u062F. \u0628\u0627 \u0627\u06CC\u0646 \u062A\u0623\u06CC\u06CC\u062F \u0622\u06AF\u0627\u0647\u0627\u0646\u0647 \u0628\u0631\u0627\u06CC \u0647\u0645\u06CC\u0646 \u0641\u0647\u0631\u0633\u062A\u060C \u0646\u0633\u0644 \u0648 \u0646\u0634\u0633\u062A \u0645\u062F\u06CC\u0631\u060C \u0627\u0628\u062A\u062F\u0627 \u0645\u062C\u0648\u0632\u0647\u0627\u06CC \u0645\u0634\u062E\u0635\u200C\u0634\u062F\u0647 \u062B\u0628\u062A \u0645\u06CC\u200C\u0634\u0648\u0646\u062F\u060C \u0633\u067E\u0633 \u0622\u0645\u0627\u062F\u06AF\u06CC \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u062A\u0646\u0647\u0627 \u067E\u0633 \u0627\u0632 \u0645\u0648\u0641\u0642\u06CC\u062A \u0647\u0645\u0647\u0654 \u0645\u0631\u0627\u062D\u0644\u060C \u0633\u0627\u062E\u062A/\u0627\u0639\u0645\u0627\u0644 Mesh \u0627\u062F\u0627\u0645\u0647 \u0645\u06CC\u200C\u06CC\u0627\u0628\u062F. \u0644\u063A\u0648 \u062D\u06CC\u0646 \u06A9\u0627\u0631 \u067E\u06CC\u0634 \u0627\u0632 \u0646\u0648\u062F \u0628\u0639\u062F\u06CC \u0627\u062B\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F.";
    ask("\u062A\u0623\u06CC\u06CC\u062F \u0622\u06AF\u0627\u0647\u0627\u0646\u0647 \u0648 \u0633\u0627\u062E\u062A/\u0627\u0639\u0645\u0627\u0644 Mesh", data.ticket, async () => {
      const active = epoch;
      cancellable = true;
      cancelled = false;
      actions.hidden = false;
      confirm2.hidden = true;
      cancel.disabled = false;
      summary.textContent = "\u0645\u0631\u062D\u0644\u0647\u0654 \u06F1 \u0627\u0632 \u06F2: \u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A \u0645\u062C\u0648\u0632 Mesh \u0631\u0648\u06CC \u0646\u0648\u062F\u0647\u0627\u06CC \u0645\u0634\u062E\u0635\u200C\u0634\u062F\u0647\u2026";
      const result = await post3("enable", { ticket, generation: data.generation, confirm: true });
      if (active !== epoch) return;
      show(result);
      if (cancelled || result.result !== "complete" || !result.continue_ticket || result.generation !== data.generation) {
        if (result.continue_ticket) void post3("cancel", { ticket: result.continue_ticket }).catch(() => {
        });
        cancellable = false;
        actions.hidden = true;
        summary.textContent = (cancelled ? outcomes.cancelled : outcomes[result.result || ""]) || "\u062B\u0628\u062A \u0645\u062C\u0648\u0632 \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F \u0648 Apply \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u0648\u0636\u0639\u06CC\u062A \u0646\u0647\u0627\u06CC\u06CC \u0647\u0631 \u0646\u0648\u062F \u0631\u0627 \u062F\u0631 \u0641\u0647\u0631\u0633\u062A \u0628\u0628\u06CC\u0646\u06CC\u062F.";
        return;
      }
      ticket = result.continue_ticket;
      summary.textContent = "\u0645\u0631\u062D\u0644\u0647\u0654 \u06F2 \u0627\u0632 \u06F2: \u0645\u062C\u0648\u0632 \u0647\u0645\u0647\u0654 \u0646\u0648\u062F\u0647\u0627 \u062B\u0628\u062A \u0634\u062F. \u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0622\u0645\u0627\u062F\u06AF\u06CC \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC \u0648 \u0648\u0636\u0639\u06CC\u062A \u0645\u0634\u2026";
      let check;
      try {
        check = await post3("ready", { ticket: result.continue_ticket, generation: data.generation, confirm: true });
      } catch (error) {
        if (active !== epoch) return;
        cancellable = false;
        actions.hidden = true;
        const message2 = error instanceof Error ? error.message : "\u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
        markFailedNode(message2);
        summary.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC \u067E\u06CC\u0634 \u0627\u0632 Apply \u0645\u062A\u0648\u0642\u0641 \u0634\u062F: " + message2;
        return;
      }
      if (active !== epoch) return;
      if (cancelled) {
        if (check.ticket) void post3("cancel", { ticket: check.ticket }).catch(() => {
        });
        cancellable = false;
        actions.hidden = true;
        summary.textContent = "\u0639\u0645\u0644\u06CC\u0627\u062A \u067E\u06CC\u0634 \u0627\u0632 Apply \u0644\u063A\u0648 \u0634\u062F. \u0645\u062C\u0648\u0632\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0628\u0627\u0642\u06CC \u0645\u06CC\u200C\u0645\u0627\u0646\u0646\u062F \u0648 Apply \u0627\u062C\u0631\u0627 \u0646\u0634\u062F.";
        return;
      }
      if (check.generation !== data.generation) {
        if (check.ticket) void post3("cancel", { ticket: check.ticket }).catch(() => {
        });
        cancellable = false;
        actions.hidden = true;
        summary.textContent = "\u0641\u0647\u0631\u0633\u062A \u06CC\u0627 \u0646\u0633\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u067E\u06CC\u0634 \u0627\u0632 Apply \u0645\u062A\u0648\u0642\u0641 \u0634\u062F.";
        return;
      }
      cancellable = false;
      actions.hidden = true;
      panel.hidden = true;
      await build(check.ticket, check.generation);
    });
  }
  const labels5 = {
    empty: "\u0628\u062F\u0648\u0646 \u0645\u0648\u0631\u062F",
    ready: "\u0622\u0645\u0627\u062F\u0647",
    blocked: "\u0645\u0627\u0644\u06A9\u06CC\u062A \u06CC\u0627 \u0627\u0645\u06A9\u0627\u0646 \u0628\u0627\u0632\u06AF\u0634\u062A \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F",
    removed: "\u062D\u0630\u0641 \u0634\u062F",
    restored: "\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u062F\u0647 \u0634\u062F",
    untouched: "\u0628\u062F\u0648\u0646 \u062A\u063A\u06CC\u06CC\u0631",
    uncertain: "\u0646\u062A\u06CC\u062C\u0647 \u0646\u0627\u0645\u0639\u0644\u0648\u0645\u060C \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC"
  };
  async function deletion(scope, op = "preview") {
    const request = epoch;
    summary.textContent = op === "preview" ? "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u0645\u0627\u0644\u06A9\u06CC\u062A \u0645\u0646\u0627\u0628\u0639 \u0648 \u0631\u0627\u0647 \u0628\u0631\u06AF\u0634\u062A\u2026" : op === "remove" && scope === "active" ? "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062D\u0630\u0641. \u0627\u06AF\u0631 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062F\u0631 \u062C\u0631\u06CC\u0627\u0646 \u0627\u0633\u062A\u060C \u067E\u0646\u0644 \u0645\u0646\u062A\u0638\u0631 \u067E\u0627\u06CC\u0627\u0646 \u0622\u0646 \u0645\u06CC\u200C\u0645\u0627\u0646\u062F." : "\u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627\u06CC \u0639\u0645\u0644\u06CC\u0627\u062A \u0631\u0648\u06CC \u0645\u0646\u0627\u0628\u0639 \u062A\u0623\u06CC\u06CC\u062F\u0634\u062F\u0647\u2026";
    let result;
    try {
      result = await post3(op, op === "preview" ? { scope } : { scope, ticket, confirm: true });
    } catch (error) {
      if (request === epoch && scope === "active") staleActiveDelete = true;
      if (op === "remove" && error instanceof Error && error.message === "\u0639\u0645\u0644\u06CC\u0627\u062A Mesh \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627 \u0627\u0633\u062A. \u067E\u0633 \u0627\u0632 \u067E\u0627\u06CC\u0627\u0646 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.") {
        throw new Error("\u0639\u0645\u0644\u06CC\u0627\u062A Mesh \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627 \u0627\u0633\u062A. \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062D\u0630\u0641 \u062B\u0628\u062A \u0646\u0634\u062F.");
      }
      throw error;
    }
    if (request !== epoch) return;
    list.replaceChildren();
    for (const row of result.nodes) {
      const item = document.createElement("li");
      const name = document.createElement("bdi");
      name.dir = "ltr";
      name.textContent = [row.id, row.host, ...row.items].join(" \xB7 ");
      item.append(name, " \u2014 " + labels5[row.state] + (row.boot ? " \xB7 \u0647\u0645\u0631\u0627\u0647 \u0628\u0627 \u062A\u0646\u0638\u06CC\u0645 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0647\u0646\u06AF\u0627\u0645 \u0628\u0648\u062A" : ""));
      list.append(item);
    }
    if (result.ticket) {
      const active = scope === "active";
      staleActiveDelete = active;
      summary.textContent = (active ? "\u062D\u0630\u0641 \u0645\u0634 \u0641\u0639\u0627\u0644\u060C \u0627\u0631\u062A\u0628\u0627\u0637 \u0631\u0648\u06CC \u0647\u0645\u0647\u0654 \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0627\u062E\u062A\u0635\u0627\u0635\u06CC \u0627\u06CC\u0646 \u0645\u0634 \u0631\u0627 \u0642\u0637\u0639 \u0645\u06CC\u200C\u06A9\u0646\u062F." : "\u0641\u0642\u0637 \u0633\u0648\u0627\u0628\u0642 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0648 \u062A\u0623\u06CC\u06CC\u062F\u0634\u062F\u0647\u0654 IPsec Mesh \u0628\u0627\u06CC\u06AF\u0627\u0646\u06CC \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.") + " \u0646\u0633\u062E\u0647\u0654 \u062E\u0635\u0648\u0635\u06CC \u0628\u0631\u06AF\u0634\u062A \u0631\u0648\u06CC \u0647\u0631 \u0646\u0648\u062F \u062D\u0641\u0638 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0645\u062D\u062F\u0648\u062F\u0647\u0654 \u0641\u0647\u0631\u0633\u062A \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u06A9\u0646\u06CC\u062F.";
      ask(active ? "\u062A\u0623\u06CC\u06CC\u062F \u062D\u0630\u0641 \u0645\u0634 \u0641\u0639\u0627\u0644" : "\u062A\u0623\u06CC\u06CC\u062F \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0633\u0648\u0627\u0628\u0642 \u0642\u062F\u06CC\u0645\u06CC", result.ticket, () => deletion(scope, "remove"));
    } else if (result.undo) {
      summary.textContent = (scope === "active" ? "\u0645\u0634 \u0641\u0639\u0627\u0644 WireGuard \u062D\u0630\u0641 \u0634\u062F." : "\u0633\u0648\u0627\u0628\u0642 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0645\u0634 \u0642\u062F\u06CC\u0645\u06CC \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0634\u062F.") + " \u062A\u0627 \u0633\u0647 \u062F\u0642\u06CC\u0642\u0647 \u062F\u0631 \u0647\u0645\u06CC\u0646 \u0646\u0634\u0633\u062A \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0645\u0646\u0627\u0628\u0639 \u0647\u0645\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC\u062F.";
      ask("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u062F\u0646 \u0647\u0645\u06CC\u0646 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A", result.undo, () => deletion(scope, "restore"));
    } else {
      if (op === "preview") {
        summary.textContent = result.nodes.some((row) => row.state === "blocked") ? "\u062D\u0630\u0641 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F \u0686\u0648\u0646 \u0628\u0631\u0631\u0633\u06CC \u06CC\u06A9\u06CC \u0627\u0632 \u0646\u0648\u062F\u0647\u0627 \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F. \u0647\u06CC\u0686 \u0646\u0648\u062F\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u0646\u06A9\u0631\u062F." : "\u062F\u0631 \u0627\u06CC\u0646 \u0645\u062D\u062F\u0648\u062F\u0647 \u0645\u0648\u0631\u062F\u06CC \u0628\u0631\u0627\u06CC \u062D\u0630\u0641 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.";
      } else {
        summary.textContent = result.result === "restored" ? "\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F." : "\u0639\u0645\u0644\u06CC\u0627\u062A \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F. \u0646\u062A\u06CC\u062C\u0647\u0654 \u0647\u0631 \u0646\u0648\u062F \u0648 \u0645\u0648\u0627\u0631\u062F \u0646\u0627\u0645\u0639\u0644\u0648\u0645 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.";
      }
    }
    if (op !== "preview") void refreshStatus(result.status).catch(() => {
    });
  }
  function onStatus(status2) {
    const noActiveMesh = status2.wireguard_removed === true || !status2.stale && (status2.installed === false || status2.state === "legacy");
    if (!running && staleActiveDelete && noActiveMesh) {
      staleActiveDelete = false;
      next = void 0;
      ticket = "";
      list.replaceChildren();
      actions.hidden = panel.hidden = true;
    }
  }
  remove.addEventListener("click", () => step(async () => {
    summary.textContent = "\u0645\u062D\u062F\u0648\u062F\u0647\u0654 \u062D\u0630\u0641 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F. \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u06CC\u062C\u0627\u062F \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F.";
    list.replaceChildren();
    const scope = document.createElement("select");
    scope.id = "meshRemoveScope";
    scope.setAttribute("aria-label", "\u0645\u062D\u062F\u0648\u062F\u0647\u0654 \u062D\u0630\u0641 Mesh");
    scope.add(new Option("\u0633\u0648\u0627\u0628\u0642 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0645\u0634 \u0642\u062F\u06CC\u0645\u06CC", "legacy"));
    scope.add(new Option("\u06A9\u0644 \u0645\u0634 \u0641\u0639\u0627\u0644 WireGuard", "active"));
    const item = document.createElement("li");
    item.append(scope);
    list.append(item);
    ask("\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062D\u0630\u0641", "", async () => {
      const chosen = scope.value;
      if (chosen === "active") await deletion(chosen);
      else await identities(() => deletion(chosen));
    });
  }));
  apply.addEventListener("click", () => step(() => identities(() => unifiedBuild())));
  confirm2.addEventListener("click", () => {
    if (next) void step(next);
  });
  cancel.addEventListener("click", async () => {
    if (getRole() !== "admin" || running && !cancellable) return;
    const request = epoch;
    cancelled = true;
    cancel.disabled = confirm2.hidden = true;
    next = void 0;
    summary.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0644\u063A\u0648\u2026";
    try {
      if (ticket) await post3("cancel", { ticket });
      if (request === epoch && !running) summary.textContent = "\u0644\u063A\u0648 \u0634\u062F. \u0647\u06CC\u0686 \u0645\u062C\u0648\u0632\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u0646\u06A9\u0631\u062F \u0648 Apply \u0627\u062C\u0631\u0627 \u0646\u0634\u062F.";
    } catch {
      if (request === epoch && !running) summary.textContent = "\u0644\u063A\u0648 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F. \u0648\u0636\u0639\u06CC\u062A \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.";
    } finally {
      if (request === epoch && !running) {
        actions.hidden = true;
        if (list.querySelector("input, select")) list.replaceChildren();
        busy(false);
      }
    }
  });
  sync();
  return { sync, onStatus, remove, hide: () => {
    panel.hidden = true;
  } };
}

// web/src/panel/mesh-maintenance.ts
function createMeshMaintenance({ api: api2, getRole, refreshStatus, t }) {
  const applyButton = document.querySelector("#meshRoutedApply");
  const planButton = document.querySelector("#meshRoutedPlan");
  const output = document.querySelector("#meshRoutedPlanResult");
  const jobButton = document.querySelector("#meshApplyJob");
  let building = false;
  const notice = document.createElement("div");
  notice.setAttribute("role", "status");
  notice.hidden = true;
  output?.before(notice);
  const enrollment = applyButton && output ? attachMeshEnrollment(api2, getRole, applyButton, output, build, refreshStatus) : null;
  for (const control of [enrollment?.remove, applyButton]) control?.addEventListener("click", () => {
    notice.hidden = true;
    notice.textContent = "";
  });
  jobButton?.addEventListener("click", async () => {
    if (!output || getRole() !== "admin") return;
    try {
      const job = await api2("/api/v1/mesh/routed-apply-status");
      if (!["queued", "running"].includes(job.state)) {
        output.textContent = job.error || (job.state === "completed" ? "\u0622\u062E\u0631\u06CC\u0646 \u0633\u0627\u062E\u062A \u06CC\u0627 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC Mesh \u062A\u06A9\u0645\u06CC\u0644 \u0634\u062F." : "\u0639\u0645\u0644\u06CC\u0627\u062A \u0641\u0639\u0627\u0644\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
        return;
      }
      const detail = [job.owner, phaseLabel(job.phase), job.pid && "PID " + job.pid].filter(Boolean).join(" \xB7 ");
      output.textContent = detail;
      if (!job.cancel_requested && window.confirm(detail + "\n\u0644\u063A\u0648 \u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u062F\u0631 \u0627\u0648\u0644\u06CC\u0646 \u0646\u0642\u0637\u0647\u0654 \u0627\u0645\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0634\u0648\u062F\u061F")) {
        await api2("/api/v1/mesh/routed-apply-cancel", { method: "POST", body: JSON.stringify({ id: job.id }) });
        output.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0644\u063A\u0648 \u062B\u0628\u062A \u0634\u062F. \u0645\u0631\u062D\u0644\u0647\u0654 \u062C\u0627\u0631\u06CC \u06CC\u0627 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0632\u0645\u0627\u0646 \u0628\u0628\u0631\u062F.";
      }
    } catch (error) {
      output.textContent = error instanceof Error ? error.message : String(error);
    }
  });
  function phaseLabel(phase) {
    const [key, ...values] = phase.split(":");
    if (key === "mesh.apply.phase.activate_ipsec_link") {
      return t(key, { server: values[0] || "", link: values.slice(1).join(":") });
    }
    if (key === "mesh.plan.phase.read_profile" || key === "mesh.status.phase.read_profile" || key === "mesh.delete.phase.delete_profile") {
      return t(key, { server: values[0] || "", profile: values.slice(1).join(":") });
    }
    const server = values.join(":");
    return t(key, server ? { server } : void 0);
  }
  function syncRole() {
    enrollment?.sync();
    const canManage = getRole() === "admin";
    if (jobButton) jobButton.hidden = !canManage;
    notice.hidden = !canManage || !notice.textContent;
    if (applyButton) applyButton.hidden = !canManage;
  }
  async function build(ticket, generation) {
    if (getRole() !== "admin" || !output || !applyButton) return;
    building = true;
    notice.textContent = "";
    notice.hidden = true;
    enrollment?.hide();
    const controls = [applyButton, planButton, enrollment?.remove].filter(
      (button5) => Boolean(button5)
    );
    controls.forEach((button5) => {
      button5.disabled = true;
    });
    output.className = "mesh-routed-result";
    output.textContent = t("mesh.apply.started");
    try {
      const payload = generation ? { ticket, generation, confirm: true } : { ticket, confirm: true };
      const started = await api2("/api/v1/mesh/routed-apply", { method: "POST", body: JSON.stringify(payload) });
      let failures = 0;
      while (true) {
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
        try {
          const operation = await api2("/api/v1/mesh/routed-apply-status", {
            method: "POST",
            body: JSON.stringify({ id: started.id })
          });
          failures = 0;
          if (operation.state === "completed") {
            const result = operation.result || {};
            const cleanupWarningCount = result.cleanup_warnings?.length || 0;
            await refreshStatus(result.status);
            const verified = result.forwarding_verified === true;
            const summary = document.createElement("p");
            summary.textContent = `Mesh \u0631\u0648\u06CC ${result.nodes || 0} \u0633\u0631\u0648\u0631 \u0648 ${result.links || 0} \u0644\u06CC\u0646\u06A9 \u0627\u0639\u0645\u0627\u0644 \u0634\u062F${verified && cleanupWarningCount === 0 ? "\u061B \u062A\u0623\u06CC\u06CC\u062F \u0646\u0647\u0627\u06CC\u06CC \u0645\u0648\u0641\u0642 \u0628\u0648\u062F" : `\u061B \u0648\u0636\u0639\u06CC\u062A \u06A9\u0627\u0645\u0644 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F${cleanupWarningCount ? ` \u0648 ${cleanupWarningCount} \u0645\u0648\u0631\u062F \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0628\u0627\u0642\u06CC \u0645\u0627\u0646\u062F\u0647` : ""}`}.`;
            const excluded = result.excluded_nodes || result.status?.excluded_nodes || [];
            if (excluded.length) {
              summary.textContent += " \u0646\u0648\u062F\u0647\u0627\u06CC \u062E\u0627\u0631\u062C \u0627\u0632 \u0627\u06CC\u0646 Mesh: " + excluded.map((id) => id === "local" ? "Core" : id).join("\u060C ") + ".";
            }
            if (verified && cleanupWarningCount === 0) {
              output.prepend(summary);
            } else {
              output.className = "mesh-routed-result is-incomplete";
              output.prepend(summary);
            }
            break;
          }
          if (["failed", "cancelled"].includes(operation.state)) throw new Error(operation.error || "\u0627\u0639\u0645\u0627\u0644 Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
          if (operation.state === "idle") {
            throw new Error(t("mesh.apply.lost"));
          }
          output.textContent = t("mesh.apply.progress", {
            phase: operation.phase ? phaseLabel(operation.phase) : phaseLabel("mesh.apply.phase.starting")
          });
        } catch (error) {
          if (!(error instanceof ApiNetworkError)) throw error;
          failures += 1;
          if (failures >= 12) throw new Error("\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u0627\u06CC \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0648\u0636\u0639\u06CC\u062A \u067E\u0627\u06CC\u062F\u0627\u0631 \u0646\u06CC\u0633\u062A\u061B \u0627\u062C\u0631\u0627\u06CC Mesh \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0647\u0645\u0686\u0646\u0627\u0646 \u062F\u0631 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0627\u062F\u0627\u0645\u0647 \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F. \u0635\u0641\u062D\u0647 \u0631\u0627 \u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u06A9\u0646 \u062A\u0627 \u0648\u0636\u0639\u06CC\u062A \u062F\u0648\u0628\u0627\u0631\u0647 \u062E\u0648\u0627\u0646\u062F\u0647 \u0634\u0648\u062F.");
        }
      }
    } catch (error) {
      output.textContent = "";
      notice.hidden = false;
      notice.className = "mesh-routed-result is-error";
      notice.textContent = `\u0627\u0639\u0645\u0627\u0644 Mesh \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      building = false;
      controls.forEach((button5) => {
        button5.disabled = false;
      });
    }
  }
  output?.addEventListener("click", (event) => {
    const target = event.target?.closest("[data-mesh-reapply]");
    if (!target || getRole() !== "admin" || !applyButton || applyButton.disabled) return;
    applyButton.click();
  });
  syncRole();
  return { syncRole, onStatus: (status2) => enrollment?.onStatus(status2), isDeleting: () => false, isBuilding: () => building };
}

// web/src/panel/mesh-status.ts
function parseRoutedMeshEnvelope(value) {
  if (!value || typeof value !== "object") throw new Error("\u067E\u0627\u0633\u062E cache \u0648\u0636\u0639\u06CC\u062A Mesh \u0633\u0627\u062E\u062A\u0627\u0631 \u0645\u0639\u062A\u0628\u0631\u06CC \u0646\u062F\u0627\u0631\u062F.");
  const envelope = value;
  if (typeof envelope.stale !== "boolean" || typeof envelope.refreshing !== "boolean" || envelope.status !== null && (!envelope.status || !Array.isArray(envelope.status.nodes))) {
    throw new Error("\u067E\u0627\u0633\u062E cache \u0648\u0636\u0639\u06CC\u062A Mesh \u0633\u0627\u062E\u062A\u0627\u0631 \u0645\u0639\u062A\u0628\u0631\u06CC \u0646\u062F\u0627\u0631\u062F.");
  }
  return {
    status: envelope.status ?? null,
    stale: envelope.stale,
    refreshing: envelope.refreshing,
    updated_at: envelope.updated_at ?? null,
    age_seconds: envelope.age_seconds ?? null,
    last_error: envelope.last_error ?? null
  };
}
var sleep = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));
async function readRoutedMeshStatus(api2, onProgress) {
  let operation = await api2("/api/v1/mesh/routed-status", {
    method: "POST",
    body: "{}"
  });
  let networkFailures = 0;
  while (true) {
    if (operation.state === "completed") {
      if (!Array.isArray(operation.result?.nodes)) {
        throw new Error("\u067E\u0627\u0633\u062E \u0648\u0636\u0639\u06CC\u062A Mesh \u0633\u0627\u062E\u062A\u0627\u0631 \u0645\u0639\u062A\u0628\u0631\u06CC \u0646\u062F\u0627\u0631\u062F.");
      }
      return operation.result;
    }
    if (operation.state === "failed") {
      throw new Error(operation.error || "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647\u0654 Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
    }
    if (operation.state === "idle") {
      throw new Error("\u0648\u0636\u0639\u06CC\u062A \u062E\u0648\u0627\u0646\u062F\u0646 Mesh \u0627\u0632 \u067E\u0646\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
    }
    onProgress(operation.phase);
    await sleep(1500);
    try {
      operation = await api2("/api/v1/mesh/routed-status-operation", {
        method: "POST",
        body: "{}"
      });
      networkFailures = 0;
    } catch (error) {
      if (!(error instanceof ApiNetworkError)) throw error;
      networkFailures += 1;
      if (networkFailures >= 12) {
        throw new Error("\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u0627\u06CC \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647\u0654 Mesh \u067E\u0627\u06CC\u062F\u0627\u0631 \u0646\u06CC\u0633\u062A\u061B \u0639\u0645\u0644\u06CC\u0627\u062A \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0647\u0646\u0648\u0632 \u0627\u062F\u0627\u0645\u0647 \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F.");
      }
    }
  }
}

// web/src/panel/mesh-plan.ts
var sleep2 = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));
async function readRoutedMeshPlan(api2, onProgress) {
  let operation = await api2("/api/v1/mesh/routed-inventory-plan", {
    method: "POST",
    body: "{}"
  });
  let networkFailures = 0;
  while (true) {
    if (operation.state === "completed") {
      if (!Array.isArray(operation.result?.nodes) || !Array.isArray(operation.result?.disconnected)) {
        throw new Error("\u067E\u0627\u0633\u062E \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh \u0633\u0627\u062E\u062A\u0627\u0631 \u0645\u0639\u062A\u0628\u0631\u06CC \u0646\u062F\u0627\u0631\u062F.");
      }
      return operation.result;
    }
    if (operation.state === "failed") {
      throw new Error(operation.error || "\u0633\u0627\u062E\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
    }
    if (operation.state === "idle") {
      throw new Error("\u0648\u0636\u0639\u06CC\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh \u0627\u0632 \u067E\u0646\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
    }
    onProgress(operation.phase);
    await sleep2(1500);
    try {
      operation = await api2("/api/v1/mesh/routed-inventory-plan-operation", {
        method: "POST",
        body: "{}"
      });
      networkFailures = 0;
    } catch (error) {
      if (!(error instanceof ApiNetworkError)) throw error;
      networkFailures += 1;
      if (networkFailures >= 12) {
        throw new Error("\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u0627\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh \u067E\u0627\u06CC\u062F\u0627\u0631 \u0646\u06CC\u0633\u062A\u061B \u0639\u0645\u0644\u06CC\u0627\u062A \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0647\u0646\u0648\u0632 \u0627\u062F\u0627\u0645\u0647 \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u062F.");
      }
    }
  }
}

// web/src/panel/mesh-viewport.ts
function meshViewport(width, height, nodes, zoom) {
  let left = 0, right = width, top = 0, bottom = height;
  for (const { x, y, label: label3, host, meshIp } of nodes) {
    const halfWidth = Math.max(100, Array.from(label3).length * 11, Array.from(host).length * 9, Array.from(meshIp).length * 9);
    left = Math.min(left, x - halfWidth - 28);
    right = Math.max(right, x + halfWidth + 28);
    top = Math.min(top, y - 148);
    bottom = Math.max(bottom, y + 105);
  }
  const fittedWidth = right - left, fittedHeight = bottom - top;
  const scale = Number.isFinite(zoom) ? Math.max(0.55, Math.min(1.4, zoom)) : 1;
  const viewWidth = fittedWidth / scale, viewHeight = fittedHeight / scale;
  return [left + (fittedWidth - viewWidth) / 2, top + (fittedHeight - viewHeight) / 2, viewWidth, viewHeight];
}

// web/src/panel/tunnel-config.ts
function secretUrl(server) {
  return server === "local" ? "/api/v1/tunnels/secrets" : `/api/v1/servers/${encodeURIComponent(server)}/secrets`;
}
function tunnelConfigUrl(server, id) {
  return server === "local" ? `/api/v1/tunnels/${encodeURIComponent(id)}/config` : `/api/v1/servers/${encodeURIComponent(server)}/tunnels/${encodeURIComponent(id)}/config`;
}
function endpointUrl(server, transport, id, operation = "create") {
  const prefix = server === "local" ? "/api/v1/tunnels" : `/api/v1/servers/${encodeURIComponent(server)}/tunnels`;
  if (operation === "delete") return `${prefix}/${encodeURIComponent(id)}/delete`;
  return transport === "backhaul" ? `${prefix}/backhaul` : `${prefix}/native`;
}
function activeTunnelOn(item) {
  return item?.live?.active === true || item?.health?.state === "up";
}
function nextHealthPort(tunnels2, server, base) {
  const used = new Set(tunnels2.filter((tunnel) => String(tunnel.server_id || "local") === server).map((tunnel) => Number(tunnel.metadata?.health_port)).filter(Boolean));
  while (used.has(base) && base < 65535) base += 1;
  return base;
}
function validIPv4(value) {
  const parts = String(value || "").trim().split(".");
  return parts.length === 4 && parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
}
function makePeerConfig(config, transport, direction) {
  const peer = { ...config };
  const pairs = [
    ["outer_local", "outer_peer"],
    ["local_ip", "peer_ip"],
    ["spoof_source", "expected_peer_source"],
    ["inner_local", "inner_peer"],
    ["tun_local", "tun_remote"],
    ["local_id", "remote_id"],
    ["tunnel_id", "peer_tunnel_id"],
    ["session_id", "peer_session_id"],
    ["udp_sport", "udp_dport"],
    ["spi", "peer_spi"],
    ["enc_key", "peer_enc_key"],
    ["auth_key", "peer_auth_key"]
  ];
  for (const [left, right] of pairs) {
    const originalLeft = peer[left];
    peer[left] = config[right];
    peer[right] = originalLeft;
  }
  const firstMode = direction === "direct" ? "client" : "server";
  const secondMode = firstMode === "client" ? "server" : "client";
  config.mode = firstMode;
  peer.mode = secondMode;
  if (transport.startsWith("ipsec-")) {
    config.role = firstMode;
    peer.role = secondMode;
  }
  if (transport === "erspan") {
    const mirror = config.mirror_interface;
    delete config.mirror_interface;
    delete peer.mirror_interface;
    if (direction === "direct") config.mirror_interface = mirror;
    else peer.mirror_interface = mirror;
  }
  return peer;
}

// web/src/panel/tunnel-presenters.ts
function tunnelTrafficCell(traffic) {
  const hasCounter2 = traffic && [traffic.received_bytes, traffic.sent_bytes, traffic.total_bytes].some((value) => typeof value === "number" && Number.isFinite(value) && value >= 0);
  return hasCounter2 ? transferTrafficCell(traffic) : '<small title="\u0647\u0646\u0648\u0632 \u0634\u0645\u0627\u0631\u0646\u062F\u0647\u200C\u0627\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u062A\u0648\u0646\u0644 \u06AF\u0632\u0627\u0631\u0634 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A">\u0628\u062F\u0648\u0646 \u0646\u0645\u0648\u0646\u0647\u0654 \u0622\u0645\u0627\u0631</small>';
}
function tunnelInactiveReason(tunnels2) {
  const local = tunnels2.find((tunnel) => String(tunnel.server_id || "local") === "local") || tunnels2[0];
  const metadata = local?.metadata || {};
  if (metadata.transport !== "sit-isatap") return "";
  const pair = [metadata.outer_local, metadata.outer_peer].filter(Boolean).sort().join("|");
  const sixToFour = tunnels2.find((tunnel) => tunnel.metadata?.transport === "sit-6to4" && tunnel.live?.active && [tunnel.metadata.outer_local, tunnel.metadata.outer_peer].filter(Boolean).sort().join("|") === pair);
  return sixToFour ? `\u062A\u062F\u0627\u062E\u0644 SIT \u0628\u0627 \u062A\u0648\u0646\u0644 \u0641\u0639\u0627\u0644 ${sixToFour.id}` : "";
}
function statusPill(health, active, reason = "") {
  if (health?.state === "up") return '<span class="pill up">\u25CF \u0628\u0631\u0642\u0631\u0627\u0631</span>';
  if (health?.state === "monitor-only") return active ? '<span class="pill warn" title="ERSPAN \u0628\u0633\u062A\u0647\u200C\u0647\u0627 \u0631\u0627 mirror \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 IP \u062F\u0627\u062E\u0644\u06CC \u06CC\u0627 \u067E\u06CC\u0646\u06AF \u0646\u062F\u0627\u0631\u062F">\u25CF \u0641\u0639\u0627\u0644 \xB7 \u067E\u0627\u06CC\u0634 \u062A\u0631\u0627\u0641\u06CC\u06A9</span>' : '<span class="pill">\u25CF \u063A\u06CC\u0631\u0641\u0639\u0627\u0644</span>';
  if (!active) return `<span class="pill warn" title="${escapeHtml(reason || "\u0633\u0631\u0648\u06CC\u0633 \u062A\u0648\u0646\u0644 \u0631\u0648\u06CC \u062F\u0633\u062A\u200C\u06A9\u0645 \u06CC\u06A9 \u0633\u0645\u062A \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A")}">\u25CF \u0645\u062A\u0648\u0642\u0641${reason ? " \xB7 \u062A\u062F\u0627\u062E\u0644 SIT" : ""}</span>`;
  if (health?.state === "down") return '<span class="pill down">\u25CF \u0642\u0637\u0639</span>';
  return '<span class="pill warn">\u25CF \u0641\u0639\u0627\u0644 \xB7 \u067E\u0627\u06CC\u0634 \u0646\u0627\u0645\u0648\u062C\u0648\u062F</span>';
}
var tunnelNames = {
  gre: "GRE",
  ipip: "IPIP",
  gretap: "GRETAP",
  geneve: "Geneve",
  vxlan: "VXLAN",
  erspan: "ERSPAN",
  wireguard: "WireGuard",
  openvpn: "OpenVPN",
  openconnect: "OpenConnect",
  "sit-6to4": "6to4",
  "sit-isatap": "ISATAP",
  "gre-fou": "GRE / FoU",
  "ipip-fou": "IPIP / FoU",
  "sit-fou": "SIT / FoU",
  l2tpv3: "L2TPv3",
  "ipsec-ikev2": "IPsec IKEv2",
  "ipsec-esp-udp": "ESP over UDP",
  esp: "ESP"
};
function tunnelType(tunnel) {
  const kind = String(tunnel.metadata?.transport || tunnel.kind || "");
  if (tunnel.metadata?.manager === "Pango") {
    const mode = tunnel.metadata?.pango_type === "no-tun" ? "No-TUN" : "TUN";
    const protocol = String(tunnel.metadata?.pango_transport || "");
    return `Pango ${mode}${protocol ? ` / ${protocol}` : ""}`;
  }
  const named = tunnelNames[kind];
  if (named) return named;
  if (kind === "backhaul" && tunnel.metadata?.carrier) {
    return `Backhaul \xB7 ${tunnel.metadata.tun_carrier ? `TUN / ${tunnel.metadata.tun_carrier}` : tunnel.metadata.carrier}`;
  }
  return kind.startsWith("backhaul") ? "Backhaul TUN" : kind || "\u2014";
}
function speedTestOf(tunnel) {
  return tunnel.speedtest || tunnel.metadata?.speedtest;
}
function tunnelEndpointIp(tunnel) {
  const serverId = String(tunnel?.server_id || "local");
  const speed = tunnel ? speedTestOf(tunnel) : void 0;
  const fromSpeed = speed?.a_server === serverId ? speed.a_local_ip : speed?.b_server === serverId ? speed.b_local_ip : "";
  const interfaceAddresses = tunnel?.interface_addresses;
  const tunAddresses = tunnel?.tun_addresses;
  const address = tunnel?.metadata?.tun_local || tunnel?.health?.interface_local_ip || tunnel?.health?.tun_local_ip || fromSpeed || interfaceAddresses?.find((item) => item.local)?.local || tunAddresses?.find((item) => item.local)?.local || "";
  return String(address).split("/")[0];
}
function pendingTunnelDesiredLabel(tunnels2) {
  const update = tunnels2.find((tunnel) => tunnel.desired_update?.pending)?.desired_update;
  if (!update?.desired_by_server) return "";
  const fields = ["inner_local", "inner_peer", "tun_local", "tun_remote", "local_ip", "peer_ip", "outer_local", "outer_peer"];
  const ids = update.servers?.length ? update.servers : Object.keys(update.desired_by_server);
  return ids.map((id) => {
    const config = update.desired_by_server?.[id] || {};
    const addresses = [...new Set(fields.map((field3) => config[field3]).filter(Boolean).map(String))];
    return addresses.length ? `${id}: ${addresses.join(" / ")}` : "";
  }).filter(Boolean).join(" \u21C4 ");
}
function tunnelSpeedTestText(tunnels2) {
  const test = tunnels2.map(speedTestOf).find((item) => Boolean(item));
  if (!test || test.state === "unsupported") return "\u2014";
  if (test.state !== "complete") return test.state === "error" ? "\u0646\u0627\u0645\u0648\u062C\u0648\u062F" : "\u2014";
  return `A\u2192B ${Number(test.a_to_b_mbps).toFixed(2)} \xB7 B\u2192A ${Number(test.b_to_a_mbps).toFixed(2)} Mbps`;
}
function speedTestEligible(tunnels2) {
  return tunnels2.every((tunnel) => {
    const metadata = tunnel.metadata || {};
    if (metadata.manager === "Pango") return metadata.pango_type === "tun" && metadata.pango_transport !== "ipx";
    if (metadata.manager === "Backhaul") return metadata.carrier === "tun";
    return !["erspan", "gretap", "geneve", "vxlan"].includes(String(metadata.transport || ""));
  });
}

// web/src/panel/app.ts
var routedMeshCacheKey = "avatun.routed-mesh-status.v2";
function loadCachedRoutedMeshStatus() {
  try {
    const value = JSON.parse(localStorage.getItem(routedMeshCacheKey) || "null");
    return value && Array.isArray(value.nodes) ? value : null;
  } catch {
    return null;
  }
}
function saveCachedRoutedMeshStatus(status2) {
  try {
    localStorage.setItem(routedMeshCacheKey, JSON.stringify(status2));
  } catch {
  }
}
var $ = (s) => document.querySelector(s);
var $$ = (s) => [...document.querySelectorAll(s)];
var state = { tunnels: [], servers: [], serverStatus: [], serverUpdateProgress: {}, sharedMeshView: null, meshLayout: {}, localGeo: null, localGeoBusy: false, localGeoCheckedAt: 0, forwards: [], proxyLines: [], proxyForwards: [], meshProxyForwards: [], routedMesh: loadCachedRoutedMeshStatus(), routedMeshBusy: false, xrayStatus: null, proxyXrayStatus: null, haproxy: null, panelUpdateStatus: null, role: "viewer", page: "overview", busy: false, mfaChallenge: null, mfaStatus: null, username: null };
var aiTokens = createAiTokens(document.querySelector("#aiTokensCard"), () => !$("#app").hidden && state.role === "admin" && state.page === "settings");
var assistant = createPanelAssistant(() => !$("#app").hidden && state.role === "admin" && (state.page === "settings" || state.page === "assistant") ? state.page : null);
var page = createPageNavigator(state, {
  onPageChange: () => {
    aiTokens.onPage();
    assistant.onPage();
    if (!panelVisible() || state.page !== "forwards") stopForwardLoad();
    if (!panelVisible()) return;
    if (state.page === "forwards") void loadForwards();
    void refreshSelfRoute();
    syncResourceEvents();
    renderPageVisuals();
    if (state.page !== "accounts") adminWalletEditor.close();
    loadPasarGuardDirectory("admins");
    syncMmdView();
    if (canViewAvaUsers()) avaSubscriptions.open();
    else avaSubscriptions.close();
    if (canViewAvaBilling()) {
      void avaBillingPage.open();
      mmdOwnerSection.hidden = false;
      if (mmdOwnerSection.open) mmdOwnerBilling.open();
    } else {
      avaBillingPage.close();
      mmdOwnerSection.hidden = true;
      mmdOwnerBilling.close();
    }
    if (!canViewAvaAdmins()) avaWalletAdmin.close();
    if (state.page === "mesh") void loadRoutedMeshSnapshot();
  },
  refreshRoutedMeshStatus: () => {
    if (state.page === "mesh") void loadRoutedMeshSnapshot();
  },
  renderOverviewGlobe: () => renderOverviewGlobe(),
  loadMfaSecurity: () => {
    void loadMfaSecurity();
  },
  loadPanelTls: () => {
    void loadPanelTls();
  },
  loadAvaService: () => {
    void loadAvaService();
  },
  loadTelegramSettings: () => {
    void loadTelegramSettings();
  },
  loadGithubUpdate: () => {
    void loadGithubUpdate();
  },
  loadGithubSettings: () => {
    void loadGithubSettings();
  }
});
var { refreshSelfRoute } = createSelfRouteControls(api, () => !$("#app").hidden && state.role === "admin" && state.page === "servers", () => Boolean(state.sharedMeshView));
$("#serverRefresh")?.addEventListener("click", () => {
  void refreshSelfRoute();
});
var { renderServers } = createServerRenderer(state, () => panelVersion());
var resourceEvents = null;
var tunnelEventsConnected = false;
var tunnelLiveStatus = null;
var latestTunnelLiveSnapshot = null;
var restMonitor = { tunnels: {}, servers: {} };
function stopResourceEvents() {
  resourceEvents?.close();
  resourceEvents = null;
}
function applyResourceItems(items) {
  const merged = new Map(state.serverStatus.map((status2) => [status2.id, status2]));
  for (const item of items || []) merged.set(item.id, { ...merged.get(item.id) || {}, ...item });
  state.serverStatus = [...merged.values()];
  if (!panelVisible()) return;
  if (state.page === "overview") {
    renderOverviewResources();
    renderOverviewServerSummary();
  }
  if (state.page === "traffic") renderTrafficDashboard(state);
}
function startResourceEvents() {
  if (resourceEvents || ["mfa_setup", "mfa_verify"].includes(state.role)) return;
  const stream = new EventSource("/api/v1/servers/resources/events");
  resourceEvents = stream;
  stream.addEventListener("resources", (event) => {
    try {
      const data = JSON.parse(event.data);
      applyResourceItems(data.items || []);
    } catch (error) {
      console.warn("resource event was invalid", error);
    }
  });
  stream.addEventListener("auth-expired", () => {
    stopResourceEvents();
    showLogin();
  });
}
function panelVisible() {
  return !document.hidden && !$("#app").hidden && !["mfa_setup", "mfa_verify"].includes(state.role);
}
function syncResourceEvents() {
  if (panelVisible() && ["overview", "traffic", "servers"].includes(state.page)) startResourceEvents();
  else stopResourceEvents();
}
function startLiveEvents() {
  if (panelVisible()) {
    syncResourceEvents();
    tunnelLiveStatus?.start();
  }
}
function renderPageVisuals() {
  if (state.page === "overview") {
    renderOverviewResources();
    renderOverviewServerSummary();
    renderOverviewTunnelSummary();
    renderOverviewGlobe();
    renderGraph($("#miniGraph"), 720, 330);
  } else if (state.page === "traffic") renderTrafficDashboard(state);
  else if (state.page === "tunnels") {
    renderTunnelCards();
    renderTunnelRows();
  } else if (state.page === "mesh") renderMeshGraph();
  else if (state.page === "servers") renderServers();
  else if (state.page === "forwards") renderForwards();
  else if (state.page === "accounts" && state.role === "admin") void loadAccounts();
}
function stopLiveEvents() {
  tunnelDetailGeneration++;
  stopResourceEvents();
  tunnelLiveStatus?.stop();
  tunnelEventsConnected = false;
  latestTunnelLiveSnapshot = null;
  restMonitor = { tunnels: {}, servers: {} };
}
function api(path4, options = {}) {
  return requestJson(path4, options, (requestPath, status2, payload) => {
    if (status2 === 401 && requestPath !== "/api/v1/auth/pasarguard" && (requestPath !== "/api/v1/auth/mfa/verify" || payload.restart_login)) showLogin();
    if (status2 === 429 && requestPath === "/api/v1/auth/mfa/verify") showLogin();
  });
}
var { renderGithubUpdate, loadGithubUpdate, loadGithubSidebar, loadGithubSettings, checkPanelGithubUpdate, runPanelUpdate } = createGithubFeatures({ state, api, page, panelVersion: () => panelVersion(), refreshAll: () => refreshAll(), renderServers: () => renderServers() });
var { loadTelegramSettings } = createTelegramSettings(api);
var { loadPanelTls } = createPanelTlsSettings(api);
var { loadAvaService, syncMmdView, closeMmdView } = createAvaService(
  api,
  () => !$("#app").hidden && state.role === "admin" && state.page === "service-users",
  () => page("service-users"),
  () => {
    clearPasarGuardDirectory();
    loadPasarGuardDirectory("users");
  }
);
var { runServerUpdate, showServerUpdateDialog } = createServerUpdates({ state, api, panelVersion: () => panelVersion(), refreshAll: () => refreshAll() });
var { loadMfaSecurity } = createMfaSecurity({ state, api, page, refreshAll: () => refreshAll() });
function showTunnelProgress(message2) {
  $("#tunnelProgressLabel").textContent = message2;
  $("#tunnelProgress").hidden = false;
}
function hideTunnelProgress() {
  $("#tunnelProgress").hidden = true;
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
var { showLogin, signed, finishAuthentication } = createAuthentication({
  state,
  api,
  page,
  loadMfaSecurity,
  refreshAll,
  loadGithubSidebar,
  checkPanelGithubUpdate,
  renderGithubUpdate,
  panelVersion,
  onSigned: () => {
    startLiveEvents();
    loadPasarGuardDirectory("users");
  },
  onLogout: () => {
    stopForwardLoad(true);
    assistant.clear();
    aiTokens.close();
    closeMmdView();
    clearPasarGuardDirectory();
    avaSubscriptions.close();
    avaBillingPage.close();
    mmdOwnerSection.hidden = true;
    mmdOwnerBilling.close();
    avaWalletAdmin.close();
    adminWalletEditor.close();
    avaManager.close();
    stopLiveEvents();
  }
});
tunnelLiveStatus = createTunnelLiveStatus((snapshot) => {
  const tunnels2 = liveSnapshotCanApply(snapshot, restMonitor.tunnels), servers = liveSnapshotCanApply(snapshot, restMonitor.servers);
  if (tunnels2 || servers) applyTunnelLiveSnapshot(snapshot, { tunnels: tunnels2, servers });
}, showLogin, (connected) => {
  tunnelEventsConnected = connected;
  if (!connected) latestTunnelLiveSnapshot = null;
  if (!$("#app").hidden) $("#connection").textContent = connected ? "\u25CF \u067E\u0627\u06CC\u0634 \u0632\u0646\u062F\u0647\u0654 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A" : "\u25CF \u0627\u062A\u0635\u0627\u0644 \u0632\u0646\u062F\u0647\u0654 \u062A\u0648\u0646\u0644 \u0642\u0637\u0639 \u0634\u062F\u061B \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647\u2026";
});
$("#nav").onclick = (e) => {
  const b = e.target?.closest("[data-page]");
  if (b?.dataset.page) page(b.dataset.page);
};
$$("[data-goto]").forEach((b) => b.onclick = () => {
  if (b.dataset.goto) page(b.dataset.goto);
});
$("#refresh").onclick = refreshAll;
$("#meshRefresh").onclick = () => {
  void refreshAll();
  void refreshRoutedMeshStatus();
};
$("#tunnelRefresh").onclick = refreshAll;
var routedMeshCard = document.createElement("div");
routedMeshCard.className = "card mesh-routed-card";
routedMeshCard.innerHTML = '<div class="mesh-routed-head"><div class="mesh-routed-copy"><h2>\u0645\u0633\u06CC\u0631\u06CC\u0627\u0628\u06CC \u0628\u06CC\u0646 \u0633\u0631\u0648\u0631\u0647\u0627</h2><p>\u0645\u0634 WireGuard \u0631\u0648\u06CC \u062A\u0648\u0646\u0644\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0645\u0648\u062C\u0648\u062F \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.</p></div><div class="mesh-routed-actions"><button class="ghost" id="meshRoutedStatus">\u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC Mesh</button><button class="ghost" id="meshRoutedPlan">\u0633\u0627\u062E\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0645\u0633\u06CC\u0631</button><button id="meshRoutedApply" hidden>\u0627\u0639\u0645\u0627\u0644 Mesh \u0631\u0648\u06CC \u0633\u0631\u0648\u0631\u0647\u0627</button><button class="ghost" id="meshApplyJob" hidden>\u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0639\u0645\u0644\u06CC\u0627\u062A Mesh</button></div></div><div id="meshRoutedPlanResult" class="mesh-routed-result">\u0628\u0631\u0627\u06CC \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647\u060C \xAB\u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC Mesh\xBB \u0631\u0627 \u0628\u0632\u0646. \u0622\u062E\u0631\u06CC\u0646 snapshot \u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC \u0647\u0646\u06AF\u0627\u0645 \u0628\u0627\u0632\u0634\u062F\u0646 \u0646\u0642\u0634\u0647 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.</div>';
var meshSection = document.querySelector('[data-page-view="mesh"] .mesh-redesign');
if (meshSection) {
  const meshWorkspace = meshSection.querySelector(".mesh-workspace");
  if (meshWorkspace) meshSection.insertBefore(routedMeshCard, meshWorkspace.nextSibling);
  else meshSection.append(routedMeshCard);
}
var meshLegendItem = document.createElement("span");
meshLegendItem.innerHTML = '<i class="legend-line routed-mesh-key"></i> \u0644\u06CC\u0646\u06A9 \u0645\u0634';
document.querySelector(".mesh-redesign .mesh-legend")?.prepend(meshLegendItem);
$("#meshRoutedPlan").onclick = async () => {
  const button5 = $("#meshRoutedPlan"), output = $("#meshRoutedPlanResult");
  button5.disabled = true;
  output.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u0634\u0628\u06A9\u0647\u200C\u0647\u0627\u06CC \u0633\u0631\u0648\u0631\u0647\u0627\u2026";
  try {
    const plan = await readRoutedMeshPlan(api, (phase) => {
      output.textContent = `\u062F\u0631 \u062D\u0627\u0644 \u062A\u0647\u06CC\u0647\u0654 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh: ${meshStatusPhaseLabel(phase)}\u2026`;
    });
    const routes = plan.nodes.map((node2) => `<details><summary><b>${escapeHtml(node2.id)}</b> \xB7 ${node2.routes.length} \u0645\u0633\u06CC\u0631 \xB7 mesh <code>${escapeHtml(node2.mesh_ip)}</code></summary><ul>${node2.routes.map((route) => `<li><code>${escapeHtml(route.prefix)}</code> \u2190 ${route.nexthops.map((hop) => `${escapeHtml(hop.via)} (${escapeHtml(hop.interface)})`).join("\u060C ")}</li>`).join("")}</ul></details>`).join("");
    const warnings = (plan.warnings || []).map((item) => `<li>${escapeHtml(item.server || item.tunnel || "\u0634\u0628\u06A9\u0647")}: ${escapeHtml(item.reason)}</li>`).join("");
    const excluded = (plan.excluded_nodes || []).map((id) => escapeHtml(id === "local" ? "Core" : id)).join("\u060C ");
    const notices = (plan.notices || []).map((item) => `<li>${escapeHtml(item.tunnel)} (${(item.servers || []).map(escapeHtml).join("\u060C ")}): ${escapeHtml(item.reason)}</li>`).join("");
    output.innerHTML = `<p><b>${plan.ready ? "\u0634\u0628\u06A9\u0647\u0654 \u0645\u0633\u06CC\u0631\u067E\u0630\u06CC\u0631 \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A" : "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0646\u0627\u0642\u0635 \u0627\u0633\u062A"}</b> \xB7 ${plan.nodes.length} \u0633\u0631\u0648\u0631 \xB7 ${plan.eligible_tunnel_count} \u0644\u06CC\u0646\u06A9 L3 \xB7 ${plan.disconnected.length} \u0632\u0648\u062C \u062C\u062F\u0627 \u0627\u0632 \u0647\u0645</p>${excluded ? `<p>\u0646\u0648\u062F\u0647\u0627\u06CC \u0628\u062F\u0648\u0646 \u0645\u0633\u06CC\u0631 \u067E\u0627\u06CC\u0647\u060C \u062E\u0627\u0631\u062C \u0627\u0632 Mesh: ${excluded}</p>` : ""}${routes}${warnings ? `<p>\u0645\u0648\u0627\u0631\u062F \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC:</p><ul>${warnings}</ul>` : ""}${notices ? `<p>\u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC \u06A9\u0646\u0627\u0631\u06AF\u0630\u0627\u0634\u062A\u0647\u200C\u0634\u062F\u0647 (\u0635\u0631\u0641\u0627\u064B \u0627\u0637\u0644\u0627\u0639):</p><ul>${notices}</ul>` : ""}`;
  } catch (error) {
    output.textContent = `\u0633\u0627\u062E\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: ${errorMessage(error)}`;
  } finally {
    button5.disabled = false;
  }
};
function meshStatusPhaseLabel(phase) {
  const [key, ...parts] = String(phase || "mesh.status.phase.check_topology").split(":");
  return window.avatunLanguage?.t(key, { server: parts[0] || "", profile: parts.slice(1).join(":") }) || key;
}
function meshStatusRepairHtml(status2) {
  const ids = new Set(status2.retryable_links || []);
  if (!ids.size) return "";
  const name = (id) => id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : state.servers.find((server) => server.id === id)?.name || id;
  const affected = (status2.links || []).filter((link) => ids.has(link.id)).map((link) => `${name(link.a)} \u2194 ${name(link.b)}`).join("\u060C ");
  return `<div class="mesh-routed-issue"><span>${affected ? `\u0622\u0632\u0645\u0648\u0646 \u0627\u062A\u0635\u0627\u0644 WireGuard \u0628\u0631\u0627\u06CC ${escapeHtml(affected)} \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F` : `\u0622\u0632\u0645\u0648\u0646 \u0627\u062A\u0635\u0627\u0644 ${ids.size} \u0644\u06CC\u0646\u06A9 WireGuard \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F`}</span></div>`;
}
function rememberRoutedMeshStatus(status2, merge = false) {
  const current = state.routedMesh;
  if (current?.publication != null && status2.publication != null && status2.publication < current.publication) return false;
  state.routedMesh = merge ? { ...current || { nodes: [] }, ...status2, wireguard_removed: status2.wireguard_removed } : status2;
  saveCachedRoutedMeshStatus(state.routedMesh);
  return true;
}
function renderRoutedMeshStatus(status2, cached = false) {
  if (status2 && !cached) meshMaintenance.onStatus(status2);
  const output = $("#meshRoutedPlanResult");
  if (output && !meshMaintenance.isDeleting()) {
    if (!status2) {
      output.className = "mesh-routed-result";
      output.textContent = "\u0647\u0646\u0648\u0632 \u0648\u0636\u0639\u06CC\u062A\u06CC \u0630\u062E\u06CC\u0631\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0628\u0631\u0627\u06CC \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647\u060C \xAB\u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC Mesh\xBB \u0631\u0627 \u0628\u0632\u0646.";
    } else if (status2.wireguard_removed) {
      output.className = "mesh-routed-result";
      output.textContent = "\u0645\u0634 \u0641\u0639\u0627\u0644 WireGuard \u062D\u0630\u0641 \u0634\u062F\u061B \u0648\u0636\u0639\u06CC\u062A \u0646\u0647\u0627\u06CC\u06CC \u0646\u0648\u062F\u0647\u0627 \u062F\u0631 \u062D\u0627\u0644 \u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u0627\u0633\u062A.";
    } else if (status2.installed === false) {
      output.className = "mesh-routed-result is-incomplete";
      output.innerHTML = `<div class="mesh-routed-overview"><b>\u0645\u0634 \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A</b><span>\u0647\u06CC\u0686 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 \u0645\u0634 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631\u0647\u0627 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F</span>${cached ? '<span class="pill warn">\u0622\u062E\u0631\u06CC\u0646 \u0648\u0636\u0639\u06CC\u062A \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u062F\u0631 \u0627\u06CC\u0646 \u0645\u0631\u0648\u0631\u06AF\u0631</span>' : ""}</div>`;
    } else if (Array.isArray(status2.nodes)) {
      const nodeCards = status2.nodes.map((node2) => `<div class="mesh-routed-node"><b><bdi dir="ltr">${escapeHtml(node2.id)}</bdi></b><code dir="ltr">${escapeHtml(node2.mesh_ip)}</code><span class="pill ${node2.active ? "up" : "down"}">${node2.active === true ? "\u0645\u0633\u06CC\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F" : node2.active === false ? "\u0645\u0633\u06CC\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F" : "\u0628\u0631\u0631\u0633\u06CC \u0646\u0634\u062F\u0647"}</span></div>`).join(""), stale = status2.stale_profiles?.length || 0, routeDrift = status2.nodes.filter((node2) => !node2.configured).length, drift = stale ? `${stale} \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 \u0642\u062F\u06CC\u0645\u06CC \u0628\u0627\u0642\u06CC \u0645\u0627\u0646\u062F\u0647` : routeDrift ? `\u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC Mesh \u0631\u0648\u06CC ${routeDrift} \u0633\u0631\u0648\u0631 \u0628\u0627 \u0637\u0631\u062D \u0641\u0639\u0644\u06CC \u0647\u0645\u06AF\u0627\u0645 \u0646\u06CC\u0633\u062A` : "", age = status2.age_seconds == null ? "" : `${Math.floor(status2.age_seconds / 60)} \u062F\u0642\u06CC\u0642\u0647 \u067E\u06CC\u0634`, freshness = status2.refreshing ? '<span class="pill">\u062F\u0631 \u062D\u0627\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u062F\u0631 \u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC\u2026</span>' : status2.stale ? '<span class="pill warn">\u062F\u0627\u062F\u0647\u0654 \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u0642\u062F\u06CC\u0645\u06CC \u0627\u0633\u062A</span>' : status2.updated_at ? `<span class="mesh-routed-freshness">\u0622\u062E\u0631\u06CC\u0646 \u0628\u0631\u0631\u0633\u06CC ${escapeHtml(age || "\u0647\u0645\u06CC\u0646 \u062D\u0627\u0644\u0627")}</span>` : "";
      output.className = `mesh-routed-result ${status2.applied ? "is-ready" : "is-incomplete"}${status2.stale ? " is-stale" : ""}`;
      output.innerHTML = `<div class="mesh-routed-overview"><span class="pill ${status2.applied ? "up" : "warn"}">${status2.state === "legacy" ? "\u0645\u0634 \u0642\u062F\u06CC\u0645\u06CC\u061B \u0645\u0647\u0627\u062C\u0631\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F\u0647" : status2.state === "mixed" ? status2.forwarding_verified ? "\u0645\u0633\u06CC\u0631\u0647\u0627\u06CC WireGuard \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F\u061B \u0645\u0634 \u0642\u062F\u06CC\u0645\u06CC \u0628\u0627\u0642\u06CC \u0627\u0633\u062A" : "\u0645\u0647\u0627\u062C\u0631\u062A \u0645\u0634 \u06A9\u0627\u0645\u0644 \u0646\u06CC\u0633\u062A" : status2.state === "unknown" ? "\u0648\u0636\u0639\u06CC\u062A \u0645\u0634 \u0642\u0627\u0628\u0644 \u062A\u0623\u06CC\u06CC\u062F \u0646\u06CC\u0633\u062A" : status2.applied ? "\u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0645\u0634 WireGuard \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F" : "\u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0645\u0634 \u06A9\u0627\u0645\u0644 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F"}</span><span>${status2.node_count ?? status2.nodes.length} \u0633\u0631\u0648\u0631</span><span>${status2.active_link_count ?? 0} \u0627\u0632 ${status2.link_count ?? status2.links?.length ?? 0} \u0644\u06CC\u0646\u06A9 Mesh</span><span>${status2.verified_route_count ?? 0} \u0627\u0632 ${status2.route_count ?? 0} \u0645\u0633\u06CC\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F</span>${freshness}${status2.last_error ? `<span class="pill down">\u062E\u0637\u0627\u06CC \u0622\u062E\u0631\u06CC\u0646 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC: ${escapeHtml(status2.last_error)}</span>` : ""}${cached ? '<span class="pill warn">\u06A9\u0634 \u0645\u0631\u0648\u0631\u06AF\u0631</span>' : ""}${status2.excluded_nodes?.length ? `<span class="pill">\u062E\u0627\u0631\u062C \u0627\u0632 Mesh: ${escapeHtml(status2.excluded_nodes.map((id) => id === "local" ? "Core" : id).join("\u060C "))}</span>` : ""}${drift ? `<span class="pill warn">${escapeHtml(drift)}</span>` : ""}</div>${meshStatusRepairHtml(status2)}<div class="mesh-routed-nodes">${nodeCards}</div>`;
    }
  }
  renderMeshGraph();
  if (state.page === "forwards") renderForwards();
}
var meshSnapshotRequest = null;
function loadRoutedMeshSnapshot() {
  if (meshSnapshotRequest) return meshSnapshotRequest;
  meshSnapshotRequest = (async () => {
    const output = $("#meshRoutedPlanResult");
    try {
      const snapshot = parseRoutedMeshEnvelope(await api("/api/v1/mesh/routed-status"));
      if (snapshot.status && Array.isArray(snapshot.status.nodes)) {
        rememberRoutedMeshStatus({ ...snapshot.status, stale: snapshot.stale, refreshing: snapshot.refreshing, updated_at: snapshot.updated_at ?? void 0, age_seconds: snapshot.age_seconds, last_error: snapshot.last_error });
        renderRoutedMeshStatus(state.routedMesh);
        if (snapshot.refreshing) void pollRoutedMeshCache();
      } else if (output) {
        output.className = "mesh-routed-result";
        output.textContent = snapshot.refreshing ? "\u062F\u0631 \u062D\u0627\u0644 \u0622\u0645\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0646\u0642\u0634\u0647\u0654 Mesh \u062F\u0631 \u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC\u2026" : "\u0647\u0646\u0648\u0632 snapshot\u06CC \u0622\u0645\u0627\u062F\u0647 \u0646\u06CC\u0633\u062A\u061B \u062E\u0648\u0627\u0646\u062F\u0646 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0622\u063A\u0627\u0632 \u0634\u062F.";
        if (snapshot.refreshing) void pollRoutedMeshCache();
      }
      return true;
    } catch (error) {
      if (state.routedMesh) {
        state.routedMesh = { ...state.routedMesh, stale: true };
        renderRoutedMeshStatus(state.routedMesh, true);
      }
      if (output) {
        output.className = state.routedMesh ? "mesh-routed-result is-incomplete is-stale" : "mesh-routed-result is-error";
        if (!state.routedMesh) output.textContent = `\u062F\u0631\u06CC\u0627\u0641\u062A snapshot Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: ${errorMessage(error)}`;
      }
      return false;
    }
  })();
  meshSnapshotRequest = meshSnapshotRequest.finally(() => {
    meshSnapshotRequest = null;
  });
  return meshSnapshotRequest;
}
var meshCachePollRequest = null;
function pollRoutedMeshCache() {
  if (meshCachePollRequest) return meshCachePollRequest;
  meshCachePollRequest = (async () => {
    for (let attempt = 0; attempt < 30 && state.page === "mesh"; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, 2e3));
      try {
        const snapshot = parseRoutedMeshEnvelope(await api("/api/v1/mesh/routed-status"));
        if (snapshot.status && Array.isArray(snapshot.status.nodes)) {
          rememberRoutedMeshStatus({ ...snapshot.status, stale: snapshot.stale, refreshing: snapshot.refreshing, updated_at: snapshot.updated_at ?? void 0, age_seconds: snapshot.age_seconds, last_error: snapshot.last_error });
          renderRoutedMeshStatus(state.routedMesh);
        }
        if (!snapshot.refreshing && !state.routedMesh?.wireguard_removed) return;
      } catch {
        return;
      }
    }
  })();
  meshCachePollRequest = meshCachePollRequest.finally(() => {
    meshCachePollRequest = null;
  });
  return meshCachePollRequest;
}
async function refreshRoutedMeshStatus(verifiedStatus, live = true) {
  if (!live) {
    if (verifiedStatus) state.routedMesh = verifiedStatus;
    renderRoutedMeshStatus(state.routedMesh, !!state.routedMesh);
    return;
  }
  if (verifiedStatus) {
    if (rememberRoutedMeshStatus(verifiedStatus)) renderRoutedMeshStatus(state.routedMesh);
    if (verifiedStatus.stale && state.page === "mesh") void pollRoutedMeshCache();
    return;
  }
  if (state.routedMeshBusy) return;
  const button5 = $("#meshRoutedStatus"), output = $("#meshRoutedPlanResult");
  state.routedMeshBusy = true;
  if (button5) button5.disabled = true;
  if (output && !meshMaintenance.isDeleting()) output.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC cache Mesh \u0627\u0632 \u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC\u2026";
  const readLive = async () => {
    const status2 = await readRoutedMeshStatus(api, (phase) => {
      if (output && !meshMaintenance.isDeleting()) output.textContent = `\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A Mesh: ${meshStatusPhaseLabel(phase)}\u2026`;
    });
    rememberRoutedMeshStatus({ ...status2, stale: false, refreshing: false, updated_at: Math.floor(Date.now() / 1e3), age_seconds: 0, last_error: null });
    renderRoutedMeshStatus(state.routedMesh);
  };
  try {
    try {
      await api("/api/v1/mesh/routed-status", { method: "POST", body: "{}" });
      if (!await loadRoutedMeshSnapshot()) await readLive();
      else if (state.page === "mesh") await pollRoutedMeshCache();
    } catch {
      await readLive();
    }
  } catch (error) {
    if (output && !meshMaintenance.isDeleting()) {
      output.className = state.routedMesh ? "mesh-routed-result is-incomplete is-stale" : "mesh-routed-result is-error";
      output.textContent = `\u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC \u0648\u0636\u0639\u06CC\u062A Mesh \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: ${errorMessage(error)}${state.routedMesh ? " \xB7 cache \u0645\u0648\u062C\u0648\u062F \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F." : ""}`;
    }
    renderMeshGraph();
    if (state.page === "forwards") renderForwards();
  } finally {
    state.routedMeshBusy = false;
    if (button5) button5.disabled = false;
  }
}
var meshMaintenance = createMeshMaintenance({ api, getRole: () => state.role, refreshStatus: (status2) => refreshRoutedMeshStatus(status2), t: (key, values) => window.avatunLanguage?.t(key, values) || key });
$("#meshRoutedStatus").onclick = () => {
  void refreshRoutedMeshStatus();
};
var { renderForwards, loadForwards, stopForwardLoad } = createForwardFeature({ state, api, isOpen: () => panelVisible() && state.page === "forwards" && state.role === "admin", refreshAll: () => refreshAll(), renderProxyLines: () => renderProxyLines(), tunnelType });
function renderOverviewServerSummary() {
  const { total, online } = overviewServerCounts(topologyServers(), state.serverStatus);
  $("#serverCount").textContent = String(total);
  $("#serverUp").textContent = online === null ? "\u2014" : String(online);
  $("#overviewHeroServers").textContent = $("#serverUp").textContent;
}
function renderOverviewTunnelSummary() {
  const groups = /* @__PURE__ */ new Map();
  for (const tunnel of state.tunnels) {
    const group = groups.get(tunnel.id) || [];
    group.push(tunnel);
    groups.set(tunnel.id, group);
  }
  const rows = [...groups].slice(0, 6).map(([id, all]) => {
    const peer = all.find((tunnel) => String(tunnel.server_id || "local") !== "local"), server = peer && state.servers.find((item) => item.id === peer.server_id), label3 = server?.id || peer?.server_id || all.find((tunnel) => tunnel.server_id === "local")?.metadata?.outer_peer || "\u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644", host = server?.host || peer?.metadata?.outer_local || "", type = [...new Set(all.map(tunnelType))].join(" + "), up = all.filter((tunnel) => tunnel.health?.state === "up").length, erspan = all.some((tunnel) => tunnel.metadata?.transport === "erspan"), monitorOnly = all.every((tunnel) => tunnel.health?.state === "monitor-only"), active = all.every((tunnel) => tunnel.live?.active !== false), health = up === all.length || erspan && up > 0 ? statusPill({ state: "up" }, active) : monitorOnly ? statusPill({ state: "monitor-only" }, active) : up ? '<span class="pill warn">\u067E\u0627\u06CC\u0634 \u06CC\u06A9\u200C\u0637\u0631\u0641\u0647</span>' : statusPill({ state: "down" }, active, tunnelInactiveReason(all)), rtts = all.map((tunnel) => tunnel.health?.rtt_ms).filter((value) => value != null);
    return `<tr><td class="code"><bdi dir="ltr">${escapeHtml(id)}</bdi></td><td><bdi dir="ltr">${escapeHtml(type)}</bdi></td><td>${escapeHtml(label3)}${host ? `<br><small class="code"><bdi dir="ltr">${escapeHtml(host)}</bdi></small>` : ""}</td><td>${health}</td><td class="code"><bdi dir="ltr">${rtts.length ? escapeHtml(Math.max(...rtts)) + " ms" : "\u2014"}</bdi></td></tr>`;
  });
  $("#overviewTunnels").innerHTML = rows.join("") || '<tr><td colspan="5" class="empty">\u062A\u0648\u0646\u0644\u06CC \u0628\u0631\u0627\u06CC \u067E\u0627\u06CC\u0634 \u0646\u06CC\u0633\u062A.</td></tr>';
}
function applyTunnelLiveSnapshot(snapshot, scope = { tunnels: true, servers: true }) {
  latestTunnelLiveSnapshot = snapshot;
  const updates = new Map((snapshot.tunnels || []).map((item) => [`${item.server_id || "local"}|${item.id}`, item]));
  const servers = new Map((snapshot.servers || []).map((server) => [server.id, server]));
  const merge = (tunnel) => {
    const update = updates.get(`${tunnel.server_id || "local"}|${tunnel.id}`);
    if (update) return { ...tunnel, ...update.health ? { health: update.health } : {}, ...update.live ? { live: update.live } : {} };
    if (servers.get(String(tunnel.server_id || "local"))?.reachable === false) return { ...tunnel, health: { state: "down", reachable: false, checked_at: snapshot.checked_at, probe_error: "\u0633\u0631\u0648\u0631 \u0645\u0642\u0627\u0628\u0644 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A" }, live: { active: false } };
    return tunnel;
  };
  if (scope.tunnels && !state.sharedMeshView) state.tunnels = state.tunnels.map(merge);
  if (scope.servers) state.serverStatus = state.serverStatus.map((server) => {
    const live = servers.get(server.id);
    return { ...server, ...live?.reachable !== void 0 ? { reachable: live.reachable } : {}, ...server.tunnels ? { tunnels: server.tunnels.map(merge) } : {} };
  });
  if (scope.tunnels && !state.sharedMeshView && snapshot.mesh && rememberRoutedMeshStatus(snapshot.mesh, true) && state.page === "mesh") {
    if (!meshMaintenance.isDeleting() && !meshMaintenance.isBuilding()) renderRoutedMeshStatus(state.routedMesh);
    if (snapshot.mesh.wireguard_removed) void pollRoutedMeshCache();
  }
  $("#tunnelCount").textContent = String(new Set(state.tunnels.map((tunnel) => tunnel.id)).size);
  $("#tunnelUp").textContent = String(new Set(state.tunnels.filter((tunnel) => !tunnel.desired_update?.pending && tunnel.health?.state === "up").map((tunnel) => tunnel.id)).size);
  if (state.page === "overview") {
    renderOverviewServerSummary();
    renderOverviewTunnelSummary();
  } else if (state.page === "tunnels") {
    renderTunnelCards();
    renderTunnelRows();
  } else if (state.page === "mesh") renderMeshGraph();
  else if (state.page === "servers") renderServers();
}
var tunnelDetailGeneration = 0;
function loadLocalTunnelDetails(inventory, generation) {
  const pending = inventory.filter((row) => String(row.server_id || "local") === "local").map((row) => row.id);
  const work = async () => {
    while (pending.length && generation === tunnelDetailGeneration && !state.sharedMeshView && !$("#app").hidden) {
      const id = pending.shift();
      const detail = await api("/api/v1/tunnels/" + encodeURIComponent(id), { signal: AbortSignal.timeout(6e3) }).catch(() => null);
      if (!detail || generation !== tunnelDetailGeneration || state.sharedMeshView || $("#app").hidden) continue;
      state.tunnels = state.tunnels.map((row) => row.server_id === "local" && row.id === id ? {
        ...row,
        live: detail.live ?? row.live,
        interface_addresses: detail.interface_addresses ?? row.interface_addresses,
        tun_addresses: detail.tun_addresses ?? row.tun_addresses
      } : row);
    }
  };
  if (!pending.length) return;
  void Promise.all(Array.from({ length: Math.min(4, pending.length) }, work)).then(() => {
    if (generation !== tunnelDetailGeneration || state.sharedMeshView || $("#app").hidden) return;
    if (state.page === "tunnels") renderTunnelRows();
    if (state.page === "overview") renderOverviewTunnelSummary();
  });
}
async function refreshAll() {
  meshMaintenance.syncRole();
  if (state.page === "forwards") void loadForwards();
  if (state.busy) return;
  state.busy = true;
  const generation = ++tunnelDetailGeneration;
  $("#connection").textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC\u2026";
  try {
    const mapOnly = state.page === "mesh";
    const proxyHost = $("#proxyForwardServer")?.value || "local";
    const [t, s, ss, df, pl, pf, mf, mv, ml] = await Promise.all([api("/api/v1/tunnels/snapshot"), api("/api/v1/servers"), api("/api/v1/servers/status").catch(() => ({ items: [] })), !mapOnly && state.role === "admin" ? api("/api/v1/forwards").catch(() => ({ items: [] })) : Promise.resolve({ items: [] }), state.role === "admin" ? api(mapOnly ? "/api/v1/proxy-lines?view=map" : "/api/v1/proxy-lines?view=host-status").catch(() => ({ items: [], service: null, failed: true })) : Promise.resolve(null), !mapOnly && state.role === "admin" && proxyHost !== "local" ? api("/api/v1/proxy-forwards?server_id=" + encodeURIComponent(proxyHost)).catch(() => ({ items: [], service: { state: "unreachable" } })) : Promise.resolve(null), state.role === "admin" ? api("/api/v1/proxy-forwards?server_id=all").catch(() => ({ items: [] })) : Promise.resolve({ items: [] }), api("/api/v1/mesh/shared-view").catch(() => ({ available: false })), api("/api/v1/mesh/layout").catch(() => null)]);
    const previousStatus = new Map(state.serverStatus.map((value) => [value.id, value]));
    const settingsByServer = new Map(s.items.map((value) => [value.id, value]));
    state.serverStatus = ss.items.map((value) => {
      const previous = previousStatus.get(value.id), settings = settingsByServer.get(value.id);
      return {
        ...value,
        resources: previous?.resources,
        telegram_resources_enabled: value.telegram_resources_enabled ?? settings?.telegram_resources_enabled ?? previous?.telegram_resources_enabled,
        telegram_resource_metrics: value.telegram_resource_metrics ?? settings?.telegram_resource_metrics ?? previous?.telegram_resource_metrics
      };
    });
    state.tunnels = t.items;
    state.servers = s.items;
    state.dashboardForwards = df.items || [];
    if (pl) {
      state.proxyLines = pl.items || [];
      if (!mapOnly) {
        state.xrayStatus = pl.service || null;
        state.proxyReadOnly = Boolean(pl.read_only);
        state.proxyStatusError = Boolean(pl.failed) || pl.service?.inventory_available !== true;
        state.proxyStatusHost = proxyHost;
        state.proxyForwards = proxyHost === "local" ? pl.forwards || [] : pf?.items || [];
        state.proxyXrayStatus = proxyHost === "local" ? state.xrayStatus : pf?.service || null;
      }
    }
    state.meshProxyForwards = mf.items || [];
    state.sharedMeshView = mv?.available && mv?.snapshot?.source === "central" ? mv.snapshot : null;
    if (state.sharedMeshView) {
      const snap = state.sharedMeshView;
      state.tunnels = snap.tunnels || [];
      state.routedMesh = { nodes: snap.mesh_nodes || [], links: snap.mesh_links || [] };
      if (mapOnly) {
        state.proxyLines = [];
        state.meshProxyForwards = [];
      }
      meshPositions = { ...snap.positions || {} };
    } else if (ml) {
      const positions = ml.positions || {};
      if (Object.keys(positions).length) meshPositions = { ...positions };
    }
    render();
    restMonitor = {
      tunnels: { monitor_epoch: t.monitor_epoch, revision: t.revision },
      servers: { monitor_epoch: ss.monitor_epoch, revision: ss.revision }
    };
    const live = latestTunnelLiveSnapshot;
    if (tunnelEventsConnected && live) {
      const newerTunnels = liveSnapshotIsNewer(live, t), newerServers = liveSnapshotIsNewer(live, ss);
      if (newerTunnels || newerServers) applyTunnelLiveSnapshot(live, { tunnels: newerTunnels, servers: newerServers });
    }
    if (!mapOnly && !state.sharedMeshView && ["tunnels", "overview"].includes(state.page)) loadLocalTunnelDetails(state.tunnels, generation);
    void refreshLocalGeo();
    $("#connection").textContent = tunnelEventsConnected ? "\u25CF \u067E\u0627\u06CC\u0634 \u0632\u0646\u062F\u0647\u0654 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A" : "\u25CF \u067E\u0627\u06CC\u0634 \u0641\u0639\u0627\u0644 \xB7 \u0645\u0646\u0627\u0628\u0639 \u0632\u0646\u062F\u0647\u060C \u0648\u0636\u0639\u06CC\u062A \u062A\u0648\u0646\u0644 \u0647\u0631 \u06F1\u06F0 \u062B\u0627\u0646\u06CC\u0647";
    $("#globalError").textContent = "";
  } catch (e) {
    $("#connection").textContent = "\u25CF \u0627\u062A\u0635\u0627\u0644 \u0646\u0627\u0645\u0648\u0641\u0642";
    $("#globalError").textContent = errorMessage(e);
  } finally {
    state.busy = false;
  }
}
async function refreshLocalGeo() {
  if (state.localGeoBusy || Date.now() - state.localGeoCheckedAt < 3e5) return;
  state.localGeoBusy = true;
  try {
    const result = await api("/api/v1/geoip/local");
    state.localGeo = result;
    renderOverviewGlobe();
  } catch {
  } finally {
    state.localGeoBusy = false;
    state.localGeoCheckedAt = Date.now();
  }
}
var { renderOverviewResources } = createOverviewResources({ state, getPositions: () => meshPositions });
var { renderOverviewGlobe } = createOverviewGlobe(state);
function renderProxyLines() {
  const endpoint3 = (host, port) => host?.includes(":") ? `[${host}]:${port ?? ""}` : `${host ?? ""}:${port ?? ""}`;
  const pill = (label3, up = false) => `<span class="pill ${up ? "up" : "warn"}">${escapeHtml(label3)}</span>`;
  const status2 = (item, service, isLine = false) => {
    if (isLine && item.private_ready === false) return pill("\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062E\u0635\u0648\u0635\u06CC \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A");
    if (item.installed === false) return pill("\u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F\u0647");
    if (["inactive", "failed"].includes(service?.state || "")) return pill("\u0633\u0631\u0648\u06CC\u0633 \u0645\u062A\u0648\u0642\u0641");
    if (item.listening === true) return pill("\u0634\u0646\u0648\u062F \u0641\u0639\u0627\u0644", true);
    if (item.listening === false) return pill("\u0634\u0646\u0648\u062F \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F");
    if (item.installed) return pill("\u0627\u0639\u0645\u0627\u0644\u200C\u0634\u062F\u0647 \xB7 \u0627\u062A\u0635\u0627\u0644 \u0645\u0642\u0635\u062F \u062A\u0633\u062A \u0646\u0634\u062F\u0647");
    return pill("\u0648\u0636\u0639\u06CC\u062A \u0646\u0627\u0645\u0634\u062E\u0635");
  };
  const localStatus = $("#xrayServiceState");
  const localInventory = proxyServicePresentation(state.xrayStatus, {
    inventoryError: state.proxyStatusError,
    configuredCount: state.proxyStatusHost === "local" ? state.proxyLines.length + state.proxyForwards.length : void 0
  });
  localStatus.className = "pill " + localInventory.tone;
  localStatus.textContent = "Xray \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631: " + localInventory.label;
  const notice = $("#proxyInventoryNotice");
  notice.hidden = !state.proxyReadOnly && !state.proxyStatusError;
  notice.textContent = state.proxyStatusError ? "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u06A9\u0627\u0645\u0644 Xray \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F." : "\u062E\u0637\u200C\u0647\u0627 \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC \u0627\u0639\u0645\u0627\u0644\u200C\u0634\u062F\u0647 \u0627\u0632 \u067E\u0646\u0644 \u062F\u06CC\u06AF\u0631 \u0627\u06CC\u0646\u062C\u0627 \u0641\u0642\u0637 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F. \u0628\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u0627\u0632 \u0647\u0645\u0627\u0646 \u067E\u0646\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.";
  const lineSelect = $("#proxyForwardLine"), selectedLine = lineSelect.value;
  lineSelect.innerHTML = '<option value="">\u0627\u0646\u062A\u062E\u0627\u0628 \u062E\u0637</option>' + state.proxyLines.filter((line) => !line.runtime_only && line.private_ready !== false).map((line) => `<option value="${escapeHtml(line.id)}">${escapeHtml(line.id)} \xB7 ${escapeHtml(line.protocol)} \xB7 ${escapeHtml(endpoint3(line.address, line.port))}</option>`).join("");
  lineSelect.value = selectedLine;
  const serverSelect = $("#proxyForwardServer"), selectedServer = serverSelect.value;
  serverSelect.innerHTML = '<option value="local">\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631</option>' + state.servers.map((server) => `<option value="${escapeHtml(server.id)}">${escapeHtml(server.id)} \xB7 ${escapeHtml(server.host)}</option>`).join("");
  serverSelect.value = [...serverSelect.options].some((option) => option.value === selectedServer) ? selectedServer : "local";
  const localLocked = Boolean(state.proxyReadOnly || state.proxyStatusError);
  const setReadOnly = (selector, readOnly) => {
    const button5 = $(selector);
    button5.dataset.readOnly = String(readOnly);
    button5.disabled = readOnly || button5.dataset.busy === "true";
  };
  setReadOnly("#proxyLineSubmit", localLocked);
  setReadOnly("#proxyForwardSubmit", serverSelect.value === "local" && localLocked);
  $("#proxyLineRows").innerHTML = state.proxyLines.map((line) => `<tr><td class="code">${escapeHtml(line.id)}<br><small>${escapeHtml(line.label || "")}</small></td><td>${escapeHtml(line.protocol)}</td><td class="code">${escapeHtml(endpoint3(line.address, line.port))}</td><td>${status2(line, state.xrayStatus, true)}</td><td>${line.runtime_only || localLocked || line.private_ready === false ? "<small>\u0641\u0642\u0637 \u0646\u0645\u0627\u06CC\u0634</small>" : `<button class="danger" data-proxy-line-delete="${escapeHtml(line.id)}">\u062D\u0630\u0641</button>`}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">${state.proxyStatusError ? "\u0641\u0647\u0631\u0633\u062A \u062E\u0637\u200C\u0647\u0627 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." : "\u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u062E\u0637\u06CC \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."}</td></tr>`;
  const selected = state.proxyStatusHost === serverSelect.value, forwardService = selected ? state.proxyXrayStatus : null;
  const forwardBadge = $("#proxyForwardServiceState");
  const forwardInventory = serverSelect.value === "local" && selected ? localInventory : proxyServicePresentation(forwardService, { pending: !selected });
  forwardBadge.className = "pill " + forwardInventory.tone;
  forwardBadge.textContent = "Xray \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0634\u0646\u0648\u062F: " + forwardInventory.label;
  const items = selected ? state.proxyForwards : [];
  $("#proxyForwardRows").innerHTML = items.map((item) => {
    const serverId = item.server_id || "local";
    const readOnly = Boolean(item.runtime_only || serverId === "local" && localLocked);
    return `<tr><td class="code">${escapeHtml(item.id)}</td><td>${escapeHtml(serverId === "local" ? "\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631" : serverId)}</td><td class="code">${escapeHtml(endpoint3(item.listen_ip, item.listen_port))} \xB7 ${escapeHtml(String(item.network || "").toUpperCase())}</td><td class="code">${escapeHtml(endpoint3(item.target_host, item.target_port))}</td><td>${escapeHtml(item.line_id)}</td><td>${status2(item, forwardService)}</td><td>${readOnly ? "<small>\u0641\u0642\u0637 \u0646\u0645\u0627\u06CC\u0634</small>" : `<button class="danger" data-proxy-forward-delete="${escapeHtml(item.id)}" data-server="${escapeHtml(serverId)}">\u062D\u0630\u0641</button>`}</td></tr>`;
  }).join("") || `<tr><td colspan="7" class="empty">${!selected ? "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0641\u0647\u0631\u0633\u062A\u2026" : (serverSelect.value === "local" ? state.proxyStatusError : !forwardService || forwardService.state === "unreachable") ? "\u0641\u0647\u0631\u0633\u062A \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." : "\u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0641\u0648\u0631\u0648\u0627\u0631\u062F Xray \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."}</td></tr>`;
}
function pendingFailureNotice(id) {
  const label3 = pendingTunnelDesiredLabel(state.tunnels.filter((tunnel) => tunnel.id === id));
  return label3 ? `
IP \u0645\u0637\u0644\u0648\u0628 (\u0647\u0646\u0648\u0632 \u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0647): ${label3} \xB7 runtime \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.` : "";
}
function render() {
  const ids = new Set(state.tunnels.map((t) => t.id)), up = new Set(state.tunnels.filter((t) => !t.desired_update?.pending && t.health?.state === "up").map((t) => t.id));
  $("#tunnelCount").textContent = String(ids.size);
  $("#tunnelUp").textContent = String(up.size);
  if (state.page !== "servers") renderServers();
  const serverOptions = '<option value="local">\u0633\u0631\u0648\u0631 \u067E\u0646\u0644</option>' + state.servers.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.id)} \xB7 ${escapeHtml(s.host)}</option>`).join("");
  for (const [sel, def] of [[$("#serverASelect"), "local"], [$("#serverBSelect"), state.servers[0]?.id || ""]]) {
    const old = sel.value;
    sel.innerHTML = serverOptions;
    sel.value = [...sel.options].some((o) => o.value === old) ? old : def;
  }
  const forwardServer = $("#forwardServer"), oldForwardServer = forwardServer.value;
  forwardServer.innerHTML = '<option value="local">' + (state.sharedMeshView ? "\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631" : "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC \u067E\u0646\u0644") + "</option>" + state.servers.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.id)} \xB7 ${escapeHtml(s.host)}</option>`).join("");
  forwardServer.value = [...forwardServer.options].some((o) => o.value === oldForwardServer) ? oldForwardServer : "local";
  $("#nav [data-page=forwards]").hidden = state.role !== "admin";
  $("#nav [data-page=settings]").hidden = state.role !== "admin";
  $("#nav [data-page=proxy-lines]").hidden = state.role !== "admin";
  if (panelVisible()) renderPageVisuals();
}
function renderTunnelCards() {
  const groups = /* @__PURE__ */ new Map();
  for (const t of state.tunnels) {
    const id = t.id || "unknown", list = groups.get(id) || [];
    list.push(t);
    groups.set(id, list);
  }
  const query = ($("#meshSearch")?.value || "").trim().toLocaleLowerCase("fa-IR"), cards = [...groups].filter(([id, all]) => !query || `${id} ${all.map(tunnelType).join(" ")} ${all.map((t) => state.servers.find((server) => server.id === t.server_id)?.name || t.server_id || "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC").join(" ")} ${all.map((t) => t.metadata?.peer || t.metadata?.outer_peer || "").join(" ")}`.toLocaleLowerCase("fa-IR").includes(query)).map(([id, all]) => {
    const nodes = [...new Map(all.map((t) => [String(t.server_id || "local"), t])).values()], local = nodes.find((t) => String(t.server_id || "local") === "local") || nodes[0], remote = nodes.find((t) => t !== local), server = remote && state.servers.find((s) => s.id === remote.server_id), host = server?.host || remote?.metadata?.outer_local || remote?.metadata?.peer || local?.metadata?.outer_peer || local?.metadata?.peer || "\u0645\u0642\u0635\u062F \u062B\u0628\u062A\u200C\u0634\u062F\u0647", serverName = server?.name || server?.id || remote?.server_id || "\u0645\u0642\u0635\u062F \u062A\u0648\u0646\u0644", pairKey = remote ? [String(local?.server_id || "local"), String(remote.server_id || "local")].sort().join("|") : "", type = [...new Set(all.map(tunnelType))].join(" + "), desiredLabel = pendingTunnelDesiredLabel(all), pending = Boolean(all.some((t) => t.desired_update?.pending)), isUp = !pending && all.some((t) => t.health?.state === "up"), live = all.every((t) => t.live?.active !== false), rtts = all.map((t) => t.health?.rtt_ms).filter((x) => x != null), rtt = rtts.length ? Math.max(...rtts) : null, localIp = tunnelEndpointIp(local) || "\u2014", remoteIp = tunnelEndpointIp(remote) || local?.health?.interface_peer_ip || local?.health?.tun_peer_ip || "\u2014", direction = tunnelType(local).startsWith("Backhaul") ? local?.mode === "client" ? "\u062F\u0627\u06CC\u0631\u06A9\u062A" : "\u0631\u06CC\u0648\u0631\u0633" : "\u062F\u0648\u0637\u0631\u0641\u0647", status2 = pending ? '<span class="pill warn">IP \u0645\u0637\u0644\u0648\u0628 \u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0647 \xB7 runtime \u062A\u0623\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647</span>' : statusPill({ state: isUp ? "up" : all.some((t) => t.health?.state === "down") ? "down" : "monitor-only" }, live, tunnelInactiveReason(all)), menus = `<select aria-label="\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644 ${escapeHtml(id)} \u0631\u0648\u06CC \u0647\u0645\u0647 \u0633\u0631\u0648\u0631\u0647\u0627" data-tunnel="${escapeHtml(id)}"><option value="">\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644</option><option value="edit">\u0648\u06CC\u0631\u0627\u06CC\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A</option><option value="logs">\u06AF\u0632\u0627\u0631\u0634 \u0633\u0631\u0648\u06CC\u0633</option><option value="start">\u0634\u0631\u0648\u0639 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="restart">\u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="stop">\u062A\u0648\u0642\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="delete">\u062D\u0630\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option></select>`;
    return `<article class="tunnel-card ${isUp ? "" : "is-down"}"><div class="tunnel-card-top"><button type="button" class="tunnel-peer mesh-pair-select" ${pairKey ? `data-mesh-select-pair="${escapeHtml(pairKey)}"` : "disabled"}><span class="tunnel-led"></span><span class="tunnel-peer-name">${escapeHtml(serverName)}</span><span class="tunnel-peer-host">${escapeHtml(host)}</span></button><div class="tunnel-badges"><span class="tunnel-badge">${escapeHtml(type)}</span><span class="tunnel-badge type">${escapeHtml(direction)}</span></div></div><div class="tunnel-card-bottom"><div class="tunnel-metrics">${status2}<span>${rtt === null ? "\u2014" : escapeHtml(rtt) + " ms"}</span><span class="muted">${escapeHtml(id)}</span></div><div class="tunnel-detail"><b>\u0645\u0648\u062C\u0648\u062F\u06CC \u0641\u0639\u0644\u06CC:</b> <span dir="ltr">${escapeHtml(localIp)}</span> \u21C4 <span dir="ltr">${escapeHtml(remoteIp)}</span></div>${pending ? `<div class="tunnel-detail"><b>IP \u0645\u0637\u0644\u0648\u0628 (\u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0647):</b> ${escapeHtml(desiredLabel || "\u0647\u0646\u0648\u0632 \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F\u0647")}</div>` : ""}</div><div class="tunnel-card-actions">${menus}</div></article>`;
  }).join("");
  $("#tunnelCards").innerHTML = cards || `<div class="empty">${query ? "\u062A\u0648\u0646\u0644\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F." : "\u0647\u0646\u0648\u0632 \u062A\u0648\u0646\u0644\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."}</div>`;
}
var meshLayoutKey = "tunnelmgr.mesh.layout.v2";
var meshZoomStorage = "tunnelmgr.mesh.zoom.v1";
var mesh3dStorage = "tunnelmgr.mesh.3d.v1";
var mesh3d = (() => {
  try {
    return localStorage.getItem(mesh3dStorage) !== "false";
  } catch {
    return true;
  }
})();
function applyMesh3d() {
  const canvas = $(".mesh-canvas"), button5 = $("#mesh3dToggle");
  canvas?.classList.toggle("is-3d", mesh3d);
  if (button5) {
    button5.textContent = mesh3d ? "\u062D\u0627\u0644\u062A \u062F\u0648\u0628\u0639\u062F\u06CC" : "\u062D\u0627\u0644\u062A \u0633\u0647\u200C\u0628\u0639\u062F\u06CC";
    button5.setAttribute("aria-pressed", String(mesh3d));
  }
}
var meshPositions = (() => {
  try {
    return JSON.parse(localStorage.getItem(meshLayoutKey) || "{}");
  } catch {
    return {};
  }
})();
var meshZoom = (() => {
  try {
    const z = Number(localStorage.getItem(meshZoomStorage));
    return Number.isFinite(z) && z >= 0.55 && z <= 1.4 ? z : 1;
  } catch {
    return 1;
  }
})();
function setMeshZoom(value) {
  meshZoom = Math.round(Math.max(0.55, Math.min(1.4, value)) * 100) / 100;
  try {
    localStorage.setItem(meshZoomStorage, String(meshZoom));
  } catch {
  }
  renderMeshGraph();
}
var meshLayoutSaveTimer = 0;
async function syncMeshLayout() {
  if (!["admin", "operator"].includes(state.role) || state.sharedMeshView) return;
  const validIds = /* @__PURE__ */ new Set(["local", ...state.servers.map((server) => String(server.id))]), positions = Object.fromEntries(Object.entries(meshPositions).filter(([id, point]) => validIds.has(id) && point && Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y))).map(([id, point]) => [id, { x: Math.max(0, Math.min(1520, Number(point.x))), y: Math.max(0, Math.min(5e3, Number(point.y))) }]));
  try {
    const saved = await api("/api/v1/mesh/layout", { method: "POST", body: JSON.stringify({ positions }) });
    state.meshLayout = saved.positions || positions;
    return true;
  } catch (error) {
    console.warn("Mesh layout sync failed:", error);
    return false;
  }
}
function saveMeshPositions(sync = false) {
  try {
    localStorage.setItem(meshLayoutKey, JSON.stringify(meshPositions));
  } catch {
  }
  if (sync && !state.sharedMeshView && ["admin", "operator"].includes(state.role)) {
    clearTimeout(meshLayoutSaveTimer);
    meshLayoutSaveTimer = setTimeout(() => void syncMeshLayout(), 350);
  }
}
function meshTunnelTone(items) {
  const types = [...new Set(items.map(tunnelType))].join(" ");
  if (/WireGuard|OpenVPN|Backhaul/.test(types)) return "vpn";
  if (/IPsec|ESP/.test(types)) return "secure";
  return "gre";
}
function renderMeshSummary(edges) {
  const online = 1 + state.serverStatus.filter((x) => x.id !== "local" && x.reachable).length;
  const tunnelEdges = edges.filter((e) => !e.kind), healthy = tunnelEdges.filter((e) => (e.items || []).some((t) => t.health?.state === "up")).length;
  const meshEdges = edges.filter((e) => e.kind === "routed-mesh"), meshActive = meshEdges.filter((e) => e.active).length;
  const rtts = tunnelEdges.flatMap((e) => (e.items || []).map((t) => Number(t.health?.rtt_ms)).filter(Number.isFinite));
  const avg = rtts.length ? (rtts.reduce((a, b) => a + b, 0) / rtts.length).toFixed(1) + " ms" : "\u2014";
  $("#meshSummary").innerHTML = `<div class="mesh-stat"><div><span class="mesh-stat-label">\u0633\u0631\u0648\u0631\u0647\u0627\u06CC \u0622\u0646\u0644\u0627\u06CC\u0646</span><b>${online} \u0627\u0632 ${state.servers.length + 1}</b></div><i class="mesh-stat-icon">\u25A3</i></div><div class="mesh-stat"><div><span class="mesh-stat-label">\u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC WireGuard Mesh</span><b>${state.routedMesh ? `${meshActive} \u0627\u0632 ${meshEdges.length}` : "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A\u2026"}</b></div><i class="mesh-stat-icon">\u27F7</i></div><div class="mesh-stat"><div><span class="mesh-stat-label">\u062A\u0648\u0646\u0644\u200C\u0647\u0627\u06CC \u0632\u06CC\u0631\u0633\u0627\u062E\u062A \u0628\u0631\u0642\u0631\u0627\u0631</span><b>${healthy} \u0627\u0632 ${tunnelEdges.length}</b></div><i class="mesh-stat-icon">\u25CF</i></div><div class="mesh-stat"><div><span class="mesh-stat-label">\u062E\u0637\u200C\u0647\u0627 \xB7 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627</span><b>${state.proxyLines.length} \xB7 ${state.meshProxyForwards.length}</b></div><i class="mesh-stat-icon">\u25F7</i></div>`;
}
function meshNodeLayout(kind) {
  const height = kind === "iran" ? 165 : kind === "central" ? 230 : 197.5;
  return { height, y: -height / 2, labelY: height / 2 - 2, top: -height / 2 + 4, bottom: height / 2 + 66 };
}
function meshServerArt(kind) {
  const layout = meshNodeLayout(kind);
  return `<image class="mesh-node-art" href="/assets/mesh-${kind}.svg" x="-100" y="${layout.y}" width="200" height="${layout.height}" preserveAspectRatio="xMidYMid meet"/>`;
}
var meshPairGroups = [];
function meshSearchNodeIds(allNodes, groups) {
  const query = ($("#meshSearch")?.value || "").trim().toLocaleLowerCase("fa-IR");
  if (!query) return new Set(allNodes.map((node2) => node2.id));
  const matches = new Set(allNodes.filter((node2) => `${node2.name} ${node2.id} ${node2.host} ${state.routedMesh?.nodes?.find((item) => item.id === node2.id)?.mesh_ip || ""}`.toLocaleLowerCase("fa-IR").includes(query)).map((node2) => node2.id));
  for (const group of groups) {
    const tunnelHit = group.tunnelIds?.some((id) => id.toLocaleLowerCase("fa-IR").includes(query) || state.tunnels.filter((tunnel) => tunnel.id === id).some((tunnel) => tunnelType(tunnel).toLocaleLowerCase("fa-IR").includes(query))) || group.meshLinks?.some((link) => String(link.label || "WireGuard Mesh").toLocaleLowerCase("fa-IR").includes(query));
    if (tunnelHit) {
      matches.add(group.a);
      matches.add(group.b);
    }
  }
  if (!matches.size) return matches;
  const direct = new Set(matches);
  for (const group of groups) if (direct.has(group.a) || direct.has(group.b)) {
    matches.add(group.a);
    matches.add(group.b);
  }
  return matches;
}
function renderMeshMatrix(allNodes) {
  const box = $("#meshMatrixView");
  if (!box) return;
  const visible = meshSearchNodeIds(allNodes, meshPairGroups), nodes = allNodes.filter((node2) => visible.has(node2.id));
  const groupByKey = new Map(meshPairGroups.map((group) => [group.key, group]));
  const rows = nodes.map((a) => `<tr><th scope="row" title="${escapeHtml(a.name)}"><button class="mesh-matrix-server ${selectedMeshNode === a.id ? "selected" : ""}" type="button" data-mesh-select-node="${escapeHtml(a.id)}">${escapeHtml(a.name)}</button></th>${nodes.map((b) => {
    if (a.id === b.id) return '<td><button class="mesh-matrix-cell" type="button" disabled aria-label="\u0647\u0645\u0627\u0646 \u0633\u0631\u0648\u0631">\u2014</button></td>';
    const group = groupByKey.get([a.id, b.id].sort().join("|"));
    if (!group) return '<td><button class="mesh-matrix-cell" type="button" disabled aria-label="\u0627\u0631\u062A\u0628\u0627\u0637\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647">\xB7</button></td>';
    const selected = selectedMeshPair === group.key && !selectedMeshNode;
    return `<td><button class="mesh-matrix-cell ${group.status} ${selected ? "selected" : ""}" type="button" data-mesh-select-pair="${escapeHtml(group.key)}" aria-label="${escapeHtml(a.name)} \u0648 ${escapeHtml(b.name)}: ${group.count} \u062A\u0648\u0646\u0644\u060C ${group.up} \u0628\u0631\u0642\u0631\u0627\u0631">${group.count}</button></td>`;
  }).join("")}</tr>`).join("");
  const headings = nodes.map((node2) => `<th scope="col" title="${escapeHtml(node2.name)}"><button class="matrix-col-label ${selectedMeshNode === node2.id ? "selected" : ""}" type="button" data-mesh-select-node="${escapeHtml(node2.id)}">${escapeHtml(node2.name)}</button></th>`).join("");
  box.innerHTML = nodes.length ? `<table class="mesh-matrix" aria-label="\u0645\u0627\u062A\u0631\u06CC\u0633 \u0627\u0631\u062A\u0628\u0627\u0637 ${nodes.length} \u0633\u0631\u0648\u0631"><thead><tr><th scope="col" class="matrix-corner">\u0633\u0631\u0648\u0631 / \u06A9\u062F \u0631\u0646\u06AF</th>${headings}</tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">\u0633\u0631\u0648\u0631\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.</div>';
}
function topologyServers() {
  return state.sharedMeshView ? (state.sharedMeshView.nodes || []).filter((node2) => node2.id !== "local") : state.servers;
}
function renderMeshGraph() {
  const svg = $("#meshGraph");
  const shared = !!state.sharedMeshView, root = document.querySelector('[data-page-view="mesh"] .mesh-redesign');
  root?.classList.toggle("shared-mesh-mode", shared);
  svg.classList.toggle("shared-readonly", shared);
  document.querySelectorAll('[data-page-view="mesh"] .mesh-tools,[data-page-view="mesh"] .mesh-view-toolbar,[data-page-view="mesh"] .mesh-hint,.mesh-routed-card').forEach((el3) => el3.hidden = shared);
  const inspector = $("#meshInspector");
  if (inspector) inspector.hidden = shared;
  const records = /* @__PURE__ */ new Map(), nodes = /* @__PURE__ */ new Map();
  const addNode = (id, name, host, registered = true, location2 = "abroad") => {
    if (!nodes.has(id)) nodes.set(id, { id, name, host, registered, location: location2 });
  };
  addNode("local", "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC", $("#panelHost").value.trim() || "\u0633\u0631\u0648\u0631 \u067E\u0646\u0644");
  for (const server of topologyServers()) addNode(server.id, server.name || server.id, server.host, true, server.location || "abroad");
  for (const tunnel of state.tunnels) {
    const list = records.get(tunnel.id) || [];
    list.push(tunnel);
    records.set(tunnel.id, list);
  }
  const edges = [];
  for (const [id, items] of records) {
    const endpoints = [...new Map(items.map((t) => [String(t.server_id || "local"), t])).values()];
    if (endpoints.length > 1) {
      for (let i = 1; i < endpoints.length; i++) edges.push({ id, source: String(endpoints[0].server_id || "local"), target: String(endpoints[i].server_id || "local"), items });
    } else {
      const item = endpoints[0], source = String(item.server_id || "local"), meta = item.metadata || {};
      let host = meta.outer_peer || meta.peer || "";
      if (host.includes(":")) host = host.split(":")[0];
      let target = [...nodes.values()].find((n) => n.host === host)?.id;
      if (!target) {
        target = host ? "peer-" + host : "peer-" + id;
        addNode(target, host || "Peer \u0646\u0627\u0645\u0634\u062E\u0635", host || "\u0622\u062F\u0631\u0633 \u062B\u0628\u062A\u200C\u0646\u0634\u062F\u0647", false);
      }
      edges.push({ id, source, target, items, unresolved: !nodes.get(target)?.registered });
    }
  }
  for (const link of state.routedMesh?.links || []) {
    if (!nodes.has(link.a) || !nodes.has(link.b)) continue;
    const inner = link.locals || {};
    edges.push({ id: "mesh-" + link.id, source: link.a, target: link.b, kind: "routed-mesh", active: link.active ?? void 0, locals: inner, label: `WireGuard Mesh \xB7 ${inner[link.a] || "\u2014"} \u21C4 ${inner[link.b] || "\u2014"}` });
  }
  const lineNodes = /* @__PURE__ */ new Map();
  const ensureLineNode = (lineId) => {
    const id = "proxy-line:" + lineId;
    let node2 = nodes.get(id);
    if (!node2) {
      const line = state.proxyLines.find((item) => item.id === lineId);
      node2 = { id, name: "Xray \xB7 " + lineId, host: line ? `${line.protocol} \xB7 ${line.address}:${line.port}` : "\u062E\u0637 Xray \u062B\u0628\u062A\u200C\u0646\u0634\u062F\u0647", registered: false, location: "abroad", kind: "proxy-line" };
      nodes.set(id, node2);
    }
    lineNodes.set(lineId, id);
    return id;
  };
  for (const line of state.proxyLines) {
    const target = ensureLineNode(line.id);
    edges.push({ id: "proxy-line:" + line.id, source: "local", target, kind: "proxy-line", label: `\u062E\u0637 ${line.id} \xB7 ${line.protocol} \xB7 ${line.address}:${line.port}` });
  }
  const normalizedHost = (value) => String(value || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  for (const forward of state.meshProxyForwards) {
    const lineId = forward.line_id || forward.proxy_line_id;
    if (!lineId) continue;
    const lineNode = ensureLineNode(lineId), source = String(forward.server_id || "local");
    if (!nodes.has(source)) continue;
    const targetHost = String(forward.target_host || "\u0645\u0642\u0635\u062F \u0646\u0627\u0645\u0634\u062E\u0635"), matched = [...nodes.values()].find((node2) => node2.registered && normalizedHost(node2.host) === normalizedHost(targetHost));
    let target = matched?.id;
    if (!target) {
      target = "proxy-target:" + source + ":" + forward.id;
      if (!nodes.has(target)) nodes.set(target, { id: target, name: "\u0645\u0642\u0635\u062F \xB7 " + (forward.id || ""), host: `${targetHost}:${forward.target_port || ""}`, registered: false, location: "abroad", kind: "proxy-target" });
    }
    edges.push({ id: "proxy-forward:" + forward.id + ":via", source, target: lineNode, kind: "proxy-forward", label: `${source === "local" ? "\u0645\u0631\u06A9\u0632\u06CC" : source} \u2192 \u062E\u0637 ${lineId}` });
    edges.push({ id: "proxy-forward:" + forward.id + ":target", source: lineNode, target, kind: "proxy-forward", label: `${forward.id} \xB7 ${String(forward.network || "tcp").toUpperCase()} ${forward.listen_port} \u2192 ${targetHost}:${forward.target_port}` });
  }
  const servers = [...nodes.values()].filter((node2) => node2.registered), groups = /* @__PURE__ */ new Map();
  for (const edge of edges) {
    if (edge.kind && edge.kind !== "routed-mesh") continue;
    if (!nodes.get(edge.source)?.registered || !nodes.get(edge.target)?.registered) continue;
    const key = [edge.source, edge.target].sort().join("|");
    let group = groups.get(key);
    if (!group) {
      group = { key, a: edge.source, b: edge.target, tunnelEdges: [], meshLinks: [] };
      groups.set(key, group);
    }
    if (edge.kind === "routed-mesh") group.meshLinks.push(edge);
    else group.tunnelEdges.push(edge);
  }
  meshPairGroups = [...groups.values()].map((group) => {
    const tunnelIds = [...new Set(group.tunnelEdges.map((edge) => edge.id))], tunnelHealth = tunnelIds.map((id) => state.tunnels.filter((tunnel) => tunnel.id === id)), upTunnels = tunnelHealth.filter((items) => items.some((tunnel) => tunnel.health?.state === "up")).length, downTunnels = tunnelHealth.filter((items) => items.length && items.every((tunnel) => ["down", "error"].includes(tunnel.health?.state || ""))).length, upMesh = group.meshLinks.filter((link) => link.active === true).length, count = tunnelIds.length + group.meshLinks.length, up = upTunnels + upMesh, down = downTunnels + group.meshLinks.filter((link) => link.active === false).length, status2 = up === count ? "good" : up ? "partial" : down === count ? "down" : "unknown";
    return { ...group, tunnelIds, count, up, down, status: status2 };
  });
  if (selectedMeshPair && !groups.has(selectedMeshPair)) selectedMeshPair = null;
  const W = 1520, H = Math.max(940, 920 + Math.max(0, servers.length - 8) * 14), cx = W / 2, cy = H / 2, ring = Math.max(1, servers.length - 1), rx = Math.min(630, Math.max(390, ring * 190 / (2 * Math.PI))), ry = Math.min(420, Math.max(270, ring * 150 / (2 * Math.PI))), defaultPos = /* @__PURE__ */ new Map([["local", { x: cx, y: cy }]]);
  servers.filter((node2) => node2.id !== "local").forEach((node2, index, arr) => {
    const angle = arr.length === 1 ? Math.PI : -Math.PI / 2 + 2 * Math.PI * index / arr.length;
    defaultPos.set(node2.id, { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
  });
  for (const node2 of servers) {
    const saved = meshPositions[node2.id];
    if (!saved || !Number.isFinite(Number(saved.x)) || !Number.isFinite(Number(saved.y))) meshPositions[node2.id] = defaultPos.get(node2.id) || { x: cx, y: cy };
    else meshPositions[node2.id] = { x: Math.max(115, Math.min(W - 115, Number(saved.x))), y: Math.max(125, Math.min(H - 125, Number(saved.y))) };
  }
  const positions = new Map(servers.map((node2) => [node2.id, meshPositions[node2.id] || { x: cx, y: cy }])), visible = meshSearchNodeIds(servers, meshPairGroups), visibleGroups = meshPairGroups.filter((group) => visible.has(group.a) && visible.has(group.b));
  const shownNodeText = new Map(servers.map((node2) => {
    const label3 = Array.from(node2.name || node2.id), host = Array.from(node2.host || ""), meshIp = state.routedMesh?.nodes?.find((item) => item.id === node2.id)?.mesh_ip || "";
    return [node2.id, { label: label3.length > 25 ? label3.slice(0, 23).join("") + "\u2026" : label3.join(""), host: host.length > 48 ? host.slice(0, 47).join("") + "\u2026" : host.join(""), meshIp }];
  }));
  const viewportNodes = servers.map((node2) => ({ ...positions.get(node2.id), ...shownNodeText.get(node2.id) }));
  let body = "";
  for (const group of visibleGroups) {
    const a = positions.get(group.a), b = positions.get(group.b), nodeA = nodes.get(group.a), nodeB = nodes.get(group.b);
    if (!a || !b || !nodeA || !nodeB) continue;
    const selected = selectedMeshPair === group.key && !selectedMeshNode, dx = b.x - a.x, dy = b.y - a.y, length = Math.max(1, Math.hypot(dx, dy)), nx = -dy / length, ny = dx / length, mx = (a.x + b.x) / 2 + nx * 16, my = (a.y + b.y) / 2 + ny * 16, d = `M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`, label3 = `${group.count} \u062A\u0648\u0646\u0644 \xB7 ${group.up} \u0628\u0631\u0642\u0631\u0627\u0631`, width = Math.max(126, Math.min(210, label3.length * 7.2 + 28)), status2 = group.status === "good" ? "up" : group.status === "down" ? "down" : group.status === "partial" ? "partial" : "unknown";
    body += `<g class="mesh-link grouped ${status2} ${selected ? "selected" : ""}" data-mesh-select-pair="${escapeHtml(group.key)}" tabindex="0" role="button" aria-label="${escapeHtml(nodeA.name)} \u0648 ${escapeHtml(nodeB.name)}\u060C ${group.count} \u062A\u0648\u0646\u0644\u060C ${group.up} \u0628\u0631\u0642\u0631\u0627\u0631"><title>${escapeHtml(nodeA.name)} \u2194 ${escapeHtml(nodeB.name)} \xB7 ${label3}</title><path class="mesh-edge-hit" d="${d}"/><path class="mesh-edge grouped ${status2}" d="${d}"/><rect class="mesh-edge-label-bg grouped" x="${mx - width / 2}" y="${my - 17}" width="${width}" height="34" rx="12"/><text class="mesh-edge-label grouped" x="${mx}" y="${my + 1}">${escapeHtml(label3)}</text></g>`;
  }
  for (const node2 of servers) {
    if (!visible.has(node2.id)) continue;
    const point = positions.get(node2.id);
    if (!point) continue;
    const local = node2.id === "local", kind = local ? "central" : node2.location === "iran" ? "iran" : "abroad", status2 = local ? "online" : state.serverStatus.find((item) => item.id === node2.id)?.reachable === true ? "online" : state.serverStatus.find((item) => item.id === node2.id)?.reachable === false ? "offline" : "unknown", text = shownNodeText.get(node2.id), selected = selectedMeshNode === node2.id;
    body += `<g class="mesh-node-card-wrap ${selected ? "selected" : ""}" data-mesh-drag="${escapeHtml(node2.id)}" data-node="${escapeHtml(node2.id)}" tabindex="0" role="button" aria-label="\u0627\u0646\u062A\u062E\u0627\u0628 ${escapeHtml(node2.name)} ${escapeHtml(node2.host)}"><title>${escapeHtml(node2.name)} \xB7 ${escapeHtml(node2.host || "")}</title><g transform="translate(${point.x} ${point.y})"><rect x="-88" y="-112" width="176" height="192" fill="transparent" pointer-events="all"/><g transform="translate(0 -56) scale(.5)">${meshServerArt(kind)}</g><circle class="mesh-node-status ${status2}" cx="67" cy="-102" r="5"/><text class="mesh-node-label" x="0" y="9">${escapeHtml(text.label)}</text><text class="mesh-node-host" x="0" y="28">${escapeHtml(text.host)}</text>${text.meshIp ? `<text class="mesh-node-meship" x="0" y="45">Mesh \xB7 ${escapeHtml(text.meshIp)}</text>` : ""}<text class="mesh-node-meta" x="0" y="${text.meshIp ? 62 : 47}">${meshPairGroups.filter((group) => group.a === node2.id || group.b === node2.id).length} \u0627\u0631\u062A\u0628\u0627\u0637 \xB7 ${local ? "\u067E\u0646\u0644 \u0641\u0639\u0627\u0644" : status2 === "online" ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : status2 === "offline" ? "\u0642\u0637\u0639" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u06CC\u0634"}</text></g></g>`;
  }
  if (!visibleGroups.length && !visible.size) body += `<text class="mesh-empty-label" x="${cx}" y="${cy}">\u0633\u0631\u0648\u0631\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.</text>`;
  else if (!visibleGroups.length) body += `<text class="mesh-empty-label" x="${cx}" y="${cy}">\u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631\u0647\u0627 \u0627\u0631\u062A\u0628\u0627\u0637\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</text>`;
  svg.dataset.width = String(W);
  svg.dataset.height = String(H);
  svg.setAttribute("viewBox", meshViewport(W, H, viewportNodes, meshZoom).join(" "));
  svg.innerHTML = body;
  const zoomValue = $("#meshZoomValue");
  if (zoomValue) zoomValue.textContent = Math.round(meshZoom * 100).toLocaleString("fa-IR") + "\u066A";
  saveMeshPositions();
  renderMeshMatrix(servers);
  renderMeshSummary(edges);
  renderMeshInspector();
}
var selectedMeshNode = null;
var selectedMeshPair = null;
var meshView = "map";
var wireSource = null;
var editingTunnel = null;
var mesh = $("#meshGraph");
function meshTunnelOperation(id) {
  if (!["admin", "operator"].includes(state.role)) return "";
  return `<select aria-label="\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644 ${escapeHtml(id)}" data-tunnel="${escapeHtml(id)}"><option value="">\u0639\u0645\u0644\u06CC\u0627\u062A</option><option value="edit">\u0648\u06CC\u0631\u0627\u06CC\u0634</option><option value="logs">\u06AF\u0632\u0627\u0631\u0634 \u0633\u0631\u0648\u06CC\u0633</option><option value="start">\u0634\u0631\u0648\u0639</option><option value="restart">\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F</option><option value="stop">\u062A\u0648\u0642\u0641</option><option value="delete">\u062D\u0630\u0641</option></select>`;
}
function renderMeshTunnelDetail(id, peerName, pairKey) {
  const endpoints = state.tunnels.filter((tunnel) => tunnel.id === id), states5 = endpoints.map((tunnel) => tunnel.health?.state || "unknown"), upCount = states5.filter((value) => value === "up").length, downCount = states5.filter((value) => value === "down" || value === "error").length, status2 = upCount === states5.length && states5.length ? "up" : upCount && downCount ? "partial" : upCount ? "warn" : downCount === states5.length && states5.length ? "down" : "unknown", statusText = status2 === "up" ? "\u0628\u0631\u0642\u0631\u0627\u0631" : status2 === "partial" ? "\u0646\u0627\u0642\u0635" : status2 === "warn" ? "\u06CC\u06A9\u200C\u0637\u0631\u0641\u0647" : status2 === "down" ? "\u0642\u0637\u0639" : "\u0646\u0627\u0645\u0634\u062E\u0635", pings = endpoints.map((tunnel) => Number(tunnel.health?.rtt_ms)).filter(Number.isFinite), local = endpoints.find((tunnel) => String(tunnel.server_id || "local") === "local") || endpoints[0], remote = endpoints.find((tunnel) => String(tunnel.server_id || "local") !== "local") || endpoints[1], localIp = tunnelEndpointIp(local) || local?.health?.interface_local_ip || "\u2014", remoteIp = String(local?.metadata?.tun_remote || "").split("/")[0] || tunnelEndpointIp(remote) || local?.health?.interface_peer_ip || local?.health?.tun_peer_ip || "\u2014", type = [...new Set(endpoints.map(tunnelType))].join(" + "), peerAction = pairKey ? `<button type="button" class="mesh-detail-peer" data-mesh-select-pair="${escapeHtml(pairKey)}">${escapeHtml(peerName || id)}</button>` : `<strong>${escapeHtml(peerName || id)}</strong>`;
  return `<article class="mesh-detail-tunnel"><div>${peerAction}<small>${escapeHtml(type)} \xB7 \u067E\u06CC\u0646\u06AF ${pings.length ? Math.max(...pings).toFixed(1) + " ms" : "\u2014"}</small></div><span class="pill ${status2 === "up" ? "up" : status2 === "down" ? "down" : status2 === "partial" ? "warn" : ""} mesh-detail-status">${statusText}</span><code>${escapeHtml(localIp)} \u21C4 ${escapeHtml(remoteIp)}</code>${meshTunnelOperation(id)}</article>`;
}
function renderMeshInspector() {
  const box = $("#meshInspector"), selectedGroup = meshPairGroups.find((group) => group.key === selectedMeshPair);
  if (selectedMeshPair && !selectedGroup) selectedMeshPair = null;
  if (selectedGroup && !selectedMeshNode) {
    const a = state.servers.find((server) => server.id === selectedGroup.a), b = state.servers.find((server) => server.id === selectedGroup.b), name = (id) => id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : state.servers.find((server) => server.id === id)?.name || id, displayTypes = [...new Set(selectedGroup.tunnelIds.flatMap((id) => state.tunnels.filter((tunnel) => tunnel.id === id).map(tunnelType)).concat(selectedGroup.meshLinks.map(() => "WireGuard Mesh")))], items = selectedGroup.tunnelIds.map((id) => renderMeshTunnelDetail(id, id, null)).join(""), routes = selectedGroup.meshLinks.map((link) => `<article class="mesh-detail-tunnel"><div><strong>WireGuard Mesh</strong><small>\u0644\u06CC\u0646\u06A9 \u0634\u0628\u06A9\u0647\u0654 \u0628\u06CC\u0646 \u062F\u0648 \u0633\u0631\u0648\u0631</small></div><span class="pill ${link.active ? "up" : "down"} mesh-detail-status">${link.active === true ? "\u0628\u0631\u0642\u0631\u0627\u0631" : link.active === false ? "\u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F" : "\u0628\u0631\u0631\u0633\u06CC \u0646\u0634\u062F\u0647"}</span><code>${escapeHtml(link.locals?.[selectedGroup.a] || a?.mesh_ip || "\u2014")} \u21C4 ${escapeHtml(link.locals?.[selectedGroup.b] || b?.mesh_ip || "\u2014")}</code></article>`).join(""), up = selectedGroup.up;
    box.className = "mesh-inspector";
    box.innerHTML = `<div class="mesh-inspector-title"><small>\u0627\u0631\u062A\u0628\u0627\u0637 \u06AF\u0631\u0648\u0647\u200C\u0628\u0646\u062F\u06CC\u200C\u0634\u062F\u0647</small><strong>${escapeHtml(name(selectedGroup.a))} \u2194 ${escapeHtml(name(selectedGroup.b))}</strong><div class="mesh-inspector-types">${displayTypes.map((type) => `<span class="mesh-type-chip">${escapeHtml(type)}</span>`).join("") || '<span class="mesh-type-chip">\u0628\u062F\u0648\u0646 \u0646\u0648\u0639 \u062A\u0648\u0646\u0644</span>'}</div></div><div class="mesh-inspector-summary"><b>${selectedGroup.count} \u062A\u0648\u0646\u0644 \xB7 ${up} \u0628\u0631\u0642\u0631\u0627\u0631</b><span>${selectedGroup.count - up} \u0642\u0637\u0639 \u06CC\u0627 \u0646\u0627\u0645\u0634\u062E\u0635</span></div><div class="mesh-detail-list">${items}${routes}</div>`;
  } else if (selectedMeshNode) {
    const local = selectedMeshNode === "local", server = state.servers.find((item) => item.id === selectedMeshNode), status2 = state.serverStatus.find((item) => item.id === selectedMeshNode), meshNode = state.routedMesh?.nodes?.find((item) => item.id === selectedMeshNode), name = local ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : server?.name || server?.id || selectedMeshNode, host = local ? $("#panelHost").value.trim() || "\u0633\u0631\u0648\u0631 \u067E\u0646\u0644" : server?.host || "\u0622\u062F\u0631\u0633 \u062B\u0628\u062A\u200C\u0646\u0634\u062F\u0647", groups = meshPairGroups.filter((group) => group.a === selectedMeshNode || group.b === selectedMeshNode), tunnelRows = groups.flatMap((group) => group.tunnelIds.map((id) => ({ id, group }))).map(({ id, group }) => renderMeshTunnelDetail(id, `${group.a === selectedMeshNode ? state.servers.find((item) => item.id === group.b)?.name || group.b : state.servers.find((item) => item.id === group.a)?.name || group.a}`, group.key)).join(""), routeRows = groups.flatMap((group) => group.meshLinks.map((link) => {
      const peer = group.a === selectedMeshNode ? group.b : group.a, ip = link.locals?.[selectedMeshNode] || meshNode?.mesh_ip || "\u2014", peerIp = link.locals?.[peer] || "\u2014";
      return `<article class="mesh-detail-tunnel"><div><button type="button" class="mesh-detail-peer" data-mesh-select-pair="${escapeHtml(group.key)}">${escapeHtml(state.servers.find((item) => item.id === peer)?.name || peer)}</button><small>WireGuard Mesh \xB7 ping \u2014</small></div><span class="pill ${link.active ? "up" : "down"} mesh-detail-status">${link.active === true ? "\u0628\u0631\u0642\u0631\u0627\u0631" : link.active === false ? "\u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F" : "\u0628\u0631\u0631\u0633\u06CC \u0646\u0634\u062F\u0647"}</span><code>${escapeHtml(ip)} \u21C4 ${escapeHtml(peerIp)}</code></article>`;
    })).join(""), up = groups.reduce((total2, group) => total2 + group.up, 0), total = groups.reduce((total2, group) => total2 + group.count, 0), reachable = local ? "\u067E\u0646\u0644 \u0641\u0639\u0627\u0644" : status2?.reachable === true ? "SSH \u0645\u062A\u0635\u0644" : status2?.reachable === false ? "SSH \u0642\u0637\u0639" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u06CC\u0634";
    box.className = "mesh-inspector";
    box.innerHTML = `<div class="mesh-inspector-title"><small>\u0633\u0631\u0648\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647</small><strong>${escapeHtml(name)}</strong><code dir="ltr">${escapeHtml(host)}</code></div><div class="mesh-inspector-summary"><b>${escapeHtml(reachable)}</b><span>${groups.length} \u0647\u0645\u0633\u0627\u06CC\u0647 \xB7 ${total} \u062A\u0648\u0646\u0644</span></div>${meshNode ? `<div class="mesh-inspector-summary"><small>IP Mesh</small><b dir="ltr">${escapeHtml(meshNode.mesh_ip)}</b><span>${meshNode.active ? "\u0645\u0633\u06CC\u0631\u0647\u0627 \u0641\u0639\u0627\u0644" : "\u0645\u0633\u06CC\u0631\u0647\u0627 \u0642\u0637\u0639"} \xB7 ${meshNode.routes} \u0645\u0633\u06CC\u0631</span></div>` : ""}<div class="mesh-inspector-summary"><span>${up} \u0628\u0631\u0642\u0631\u0627\u0631 \xB7 ${Math.max(0, total - up)} \u0642\u0637\u0639 \u06CC\u0627 \u0646\u0627\u0645\u0634\u062E\u0635</span></div><div class="mesh-detail-list">${tunnelRows}${routeRows || ""}</div>`;
  } else {
    const quickNodes = [{ id: "local", name: "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" }, ...state.servers.map((s) => ({ id: s.id, name: s.name || s.id }))];
    const chips = quickNodes.map((n) => {
      const st = n.id === "local" ? true : state.serverStatus.find((x) => x.id === n.id)?.reachable;
      const tone = st === true ? "up" : st === false ? "down" : "";
      return `<button type="button" class="ghost mesh-quick-node" data-mesh-select-node="${escapeHtml(n.id)}"><span class="mesh-quick-dot ${tone}" aria-hidden="true"></span><span>${escapeHtml(n.name)}</span></button>`;
    }).join("");
    box.className = "mesh-inspector empty";
    box.innerHTML = `<div class="mesh-inspector-empty-head"><span class="mesh-inspector-icon" aria-hidden="true">\u2316</span><div class="mesh-inspector-copy"><small>\u0628\u0627\u0632\u0631\u0633 \u062A\u0648\u067E\u0648\u0644\u0648\u0698\u06CC</small><b>\u06CC\u06A9 \u06AF\u0631\u0647 \u06CC\u0627 \u067E\u06CC\u0648\u0646\u062F \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646</b><span>\u0631\u0648\u06CC \u0647\u0631 \u0633\u0631\u0648\u0631 \u06CC\u0627 \u062E\u0637 \u062F\u0631 \u0646\u0642\u0634\u0647 \u06A9\u0644\u06CC\u06A9 \u06A9\u0646\u060C \u06CC\u0627 \u0627\u0632 \u0641\u0647\u0631\u0633\u062A \u0632\u06CC\u0631 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.</span></div></div><div class="mesh-quick-nodes" role="group" aria-label="\u0627\u0646\u062A\u062E\u0627\u0628 \u0633\u0631\u06CC\u0639 \u0633\u0631\u0648\u0631">${chips}</div>`;
    return;
  }
  if (!["admin", "operator"].includes(state.role)) return;
  const button5 = document.createElement("button");
  button5.className = "ghost mesh-connect" + (wireSource ? " connect-active" : "");
  button5.textContent = wireSource ? "\u0644\u063A\u0648 \u0633\u06CC\u0645\u200C\u06A9\u0634\u06CC" : "\u0633\u06CC\u0645\u200C\u06A9\u0634\u06CC \u0627\u0632 \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631";
  button5.onclick = () => {
    wireSource = wireSource ? null : selectedMeshNode;
    renderMeshInspector();
  };
  if (selectedMeshNode) box.append(button5);
  if (wireSource) {
    const note = document.createElement("span");
    note.className = "mesh-wire-note";
    note.textContent = "\u06AF\u0631\u0647 \u0645\u0642\u0635\u062F \u0631\u0627 \u0631\u0648\u06CC \u0646\u0642\u0634\u0647 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646";
    box.append(note);
  }
}
function selectMeshPair(key) {
  if (!meshPairGroups.some((group) => group.key === key)) return;
  selectedMeshPair = key;
  selectedMeshNode = null;
  wireSource = null;
  renderMeshGraph();
}
function setMeshView(view) {
  if (!["map", "matrix", "list"].includes(view)) return;
  meshView = view;
  document.querySelectorAll("[data-mesh-view]").forEach((button5) => {
    const active = button5.dataset.meshView === view;
    button5.classList.toggle("active", active);
    button5.setAttribute("aria-selected", String(active));
  });
  $("#meshMapView").hidden = view !== "map";
  $("#meshMatrixView").hidden = view !== "matrix";
  $("#meshListView").hidden = view !== "list";
  if (view === "map") applyMesh3d();
}
function selectMeshNode(id) {
  if (wireSource && id !== wireSource) {
    $("#serverASelect").value = wireSource;
    $("#serverBSelect").value = id;
    wireSource = null;
    openTunnel();
  }
  selectedMeshNode = id;
  selectedMeshPair = null;
  renderMeshGraph();
}
var meshExplorer = document.querySelector(".mesh-redesign");
meshExplorer?.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const tab = target.closest("[data-mesh-view]");
  if (tab?.dataset.meshView) {
    setMeshView(tab.dataset.meshView);
    return;
  }
  const node2 = target.closest("[data-mesh-select-node]");
  if (node2?.dataset.meshSelectNode) {
    selectMeshNode(node2.dataset.meshSelectNode);
    return;
  }
  const pair = target.closest("[data-mesh-select-pair]");
  if (pair?.dataset.meshSelectPair) {
    event.preventDefault();
    selectMeshPair(pair.dataset.meshSelectPair);
  }
});
meshExplorer?.addEventListener("keydown", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const pair = target?.closest("[data-mesh-select-pair]");
  if (pair?.dataset.meshSelectPair && ["Enter", " "].includes(event.key)) {
    event.preventDefault();
    selectMeshPair(pair.dataset.meshSelectPair);
  }
});
$("#meshSearch").addEventListener("input", () => {
  renderMeshGraph();
  renderTunnelCards();
});
setMeshView(meshView);
mesh.addEventListener("keydown", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const proxyLink = target.closest("[data-proxy-link]");
  if (proxyLink && ["Enter", " "].includes(event.key)) {
    event.preventDefault();
    page("proxy-lines");
    return;
  }
  const link = target.closest("[data-tunnel-id]");
  if (link && link.dataset.tunnelId && link.dataset.source && link.dataset.target && ["Enter", " "].includes(event.key)) {
    event.preventDefault();
    openTunnelEdit(link.dataset.tunnelId, link.dataset.source, link.dataset.target);
    return;
  }
  const node2 = target.closest("[data-node]");
  if (node2?.dataset.node && ["Enter", " "].includes(event.key)) {
    event.preventDefault();
    selectMeshNode(node2.dataset.node);
  }
});
mesh.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const proxyLink = target.closest("[data-proxy-link]");
  if (proxyLink) {
    page("proxy-lines");
    return;
  }
  const link = target.closest("[data-tunnel-id]");
  if (link?.dataset.tunnelId && link.dataset.source && link.dataset.target) openTunnelEdit(link.dataset.tunnelId, link.dataset.source, link.dataset.target);
});
var meshDrag = null;
mesh.addEventListener("pointerdown", (event) => {
  const node2 = event.target instanceof Element ? event.target.closest("[data-mesh-drag]") : null;
  if (!node2 || state.sharedMeshView || event.button !== 0 || !["admin", "operator"].includes(state.role)) return;
  const matrix = mesh.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const id = node2.dataset.meshDrag;
  if (!id) return;
  const current = meshPositions[id] || { x: 0, y: 0 };
  meshDrag = { id, node: node2, registered: node2.hasAttribute("data-node"), startX: point.x, startY: point.y, x: current.x, y: current.y, moved: false };
  mesh.setPointerCapture(event.pointerId);
});
mesh.addEventListener("pointermove", (event) => {
  if (!meshDrag) return;
  const matrix = mesh.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const dx = point.x - meshDrag.startX, dy = point.y - meshDrag.startY;
  if (Math.hypot(dx, dy) > 5) {
    meshDrag.moved = true;
    meshDrag.node.style.pointerEvents = "none";
  }
  if (meshDrag.moved) meshDrag.node.setAttribute("transform", `translate(${dx} ${dy})`);
});
mesh.addEventListener("pointerup", (event) => {
  if (!meshDrag) return;
  const drag = meshDrag;
  meshDrag = null;
  const target = drag.registered ? document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-node]")?.dataset.node : null;
  drag.node.style.pointerEvents = "";
  if (drag.moved && target && target !== drag.id) {
    drag.node.removeAttribute("transform");
    wireSource = drag.id;
    selectMeshNode(target);
    return;
  }
  if (drag.moved) {
    const matrix = mesh.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()), width = Number(mesh.dataset.width) || 1520, height = Number(mesh.dataset.height) || 1e3;
    meshPositions[drag.id] = { x: Math.max(130, Math.min(width - 130, drag.x + point.x - drag.startX)), y: Math.max(70, Math.min(height - 90, drag.y + point.y - drag.startY)) };
    saveMeshPositions(true);
    renderMeshGraph();
    if (drag.registered) selectMeshNode(drag.id);
  } else if (drag.registered) selectMeshNode(drag.id);
});
mesh.addEventListener("pointercancel", () => {
  if (meshDrag?.node) {
    meshDrag.node.removeAttribute("transform");
    meshDrag.node.style.pointerEvents = "";
  }
  meshDrag = null;
});
$("#meshZoomOut").onclick = () => setMeshZoom(meshZoom - 0.1);
$("#meshZoomIn").onclick = () => setMeshZoom(meshZoom + 0.1);
$("#meshZoomReset").onclick = () => setMeshZoom(1);
$("#meshAutoLayout").onclick = () => {
  meshPositions = {};
  renderMeshGraph();
  saveMeshPositions(true);
};
$("#mesh3dToggle").onclick = () => {
  mesh3d = !mesh3d;
  try {
    localStorage.setItem(mesh3dStorage, String(mesh3d));
  } catch {
  }
  applyMesh3d();
};
applyMesh3d();
async function measureAndApplyTunnelMtu(id, endpoints) {
  const pair = [...new Map(endpoints.map((t) => [String(t.server_id || "local"), t])).values()];
  if (pair.length !== 2) throw Error("\u0628\u0631\u0627\u06CC \u0633\u0646\u062C\u0634 MTU \u0628\u0627\u06CC\u062F \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u062A\u0648\u0646\u0644 \u062F\u0631 \u067E\u0646\u0644 \u062B\u0628\u062A \u0648 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0628\u0627\u0634\u0646\u062F.");
  const configs = await Promise.all(pair.map((t) => api(tunnelConfigUrl(String(t.server_id || "local"), id))));
  const transport = String(configs[0]?.["transport"] || configs[0]?.["kind"] || pair[0].metadata?.transport || "");
  if (!transport) throw Error("\u0646\u0648\u0639 \u062A\u0648\u0646\u0644 \u0627\u0632 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062F\u0648 \u0633\u0645\u062A \u062E\u0648\u0627\u0646\u062F\u0647 \u0646\u0634\u062F.");
  const hosts = configs.map((c, i) => String(c["outer_local"] || pair[i]?.metadata?.outer_local || "").replace(/^\[|\]$/g, ""));
  const peerHosts = configs.map((c, i) => String(c["outer_peer"] || pair[i]?.metadata?.outer_peer || "").replace(/^\[|\]$/g, ""));
  const hostA = hosts[0] || peerHosts[1], hostB = hosts[1] || peerHosts[0];
  if (!hostA || !hostB) throw Error("IP \u0628\u06CC\u0631\u0648\u0646\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u062A\u0648\u0646\u0644 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
  const measured = await api("/api/v1/tunnels/mtu-probe", { method: "POST", body: JSON.stringify({ server_a: String(pair[0].server_id || "local"), server_b: String(pair[1].server_id || "local"), host_a: hostA, host_b: hostB, transport }) });
  const mtu = Math.min(1400, Number(measured.mtu));
  if (!Number.isFinite(mtu) || mtu < 576) throw Error(`\u0645\u0642\u062F\u0627\u0631 MTU \u0633\u0646\u062C\u06CC\u062F\u0647\u200C\u0634\u062F\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A: ${measured.mtu}`);
  const changed = Object.fromEntries(pair.map((t, i) => {
    const cfg = { ...configs[i], transport };
    if (transport === "backhaul") cfg["tun_mtu"] = mtu;
    else cfg["mtu"] = mtu;
    return [String(t.server_id || "local"), cfg];
  }));
  await api("/api/v1/tunnels/rebuild", { method: "POST", body: JSON.stringify({ id, operation: "update", servers: Object.keys(changed), configs: changed }) });
  return { ...measured, mtu };
}
async function measureAllTunnelMtus() {
  const button5 = $("#measureAllMtu"), message2 = $("#mtuBatchMessage");
  if (!button5 || button5.disabled) return;
  const groups = /* @__PURE__ */ new Map();
  for (const t of state.tunnels) {
    const list = groups.get(t.id) || [];
    list.push(t);
    groups.set(t.id, list);
  }
  if (!groups.size) {
    message2.textContent = "\u062A\u0648\u0646\u0644\u06CC \u0628\u0631\u0627\u06CC \u0633\u0646\u062C\u0634 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.";
    return;
  }
  button5.disabled = true;
  const results = [];
  let index = 0;
  try {
    for (const [id, endpoints] of groups) {
      index++;
      message2.textContent = `\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 \u0645\u0633\u06CC\u0631 \u0648 \u0627\u0639\u0645\u0627\u0644 MTU \u062A\u0648\u0646\u0644 ${id} \xB7 ${index} \u0627\u0632 ${groups.size} \xB7 \u0633\u0642\u0641 \u06F1\u06F4\u06F0\u06F0`;
      try {
        const result = await measureAndApplyTunnelMtu(id, endpoints);
        results.push({ id, ok: true, mtu: result.mtu });
      } catch (error) {
        results.push({ id, ok: false, error: errorMessage(error) || "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635" });
      }
      message2.textContent = `\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 \u0645\u0633\u06CC\u0631 \u0648 \u0627\u0639\u0645\u0627\u0644 MTU \u062A\u0648\u0646\u0644 ${id} \xB7 ${index} \u0627\u0632 ${groups.size}
${results.filter((x) => x.ok).length} \u0645\u0648\u0641\u0642 \xB7 ${results.filter((x) => !x.ok).length} \u0646\u0627\u0645\u0648\u0641\u0642`;
    }
  } finally {
    button5.disabled = false;
    message2.textContent = `\u067E\u0627\u06CC\u0627\u0646 \u0633\u0646\u062C\u0634 MTU \u0647\u0645\u0647\u0654 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \xB7 ${results.filter((x) => x.ok).length} \u0645\u0648\u0641\u0642 \xB7 ${results.filter((x) => !x.ok).length} \u0646\u0627\u0645\u0648\u0641\u0642
${results.map((x) => x.ok ? `\u2713 ${x.id}: MTU ${x.mtu} \u0631\u0648\u06CC \u062F\u0648 \u0633\u0645\u062A \u0627\u0639\u0645\u0627\u0644 \u0634\u062F` : `\u2717 ${x.id}: ${x.error}`).join("\n")}`;
    await refreshAll();
  }
}
$("#measureAllMtu").addEventListener("click", measureAllTunnelMtus);
var renderTunnelRows = () => {
  const groups = /* @__PURE__ */ new Map();
  for (const tunnel of state.tunnels) {
    const group = groups.get(tunnel.id) || [];
    group.push(tunnel);
    groups.set(tunnel.id, group);
  }
  const html = [...groups].map(([id, all]) => {
    const local = all.find((tunnel) => String(tunnel.server_id || "local") === "local") || all[0];
    if (!local) return "";
    const remote = all.find((tunnel) => tunnel !== local), server = remote && state.servers.find((item) => item.id === remote.server_id), src = local.server_id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : state.servers.find((item) => item.id === local.server_id)?.id || local.server_id, dst = server?.id || remote?.server_id || local.metadata?.outer_peer || local.metadata?.peer || "\u0645\u0642\u0635\u062F \u0646\u0627\u0645\u0634\u062E\u0635", hosts = [local.metadata?.outer_local, server?.host || remote?.metadata?.outer_local || local.metadata?.outer_peer].filter(Boolean), ipA = tunnelEndpointIp(local), ipB = tunnelEndpointIp(remote) || local.health?.interface_peer_ip || local.health?.tun_peer_ip || "", ips = [ipA, ipB].filter(Boolean).join(" \u21C4 ") || "\u2014", ipLines = ipA && ipB ? `<span class="tunnel-ip-stack"><bdi dir="ltr">${escapeHtml(ipA)}</bdi><bdi dir="ltr" class="tunnel-ip-peer">\u21C4 ${escapeHtml(ipB)}</bdi></span>` : `<bdi dir="ltr">${escapeHtml(ips)}</bdi>`, desiredLabel = pendingTunnelDesiredLabel(all), pending = Boolean(all.some((tunnel) => tunnel.desired_update?.pending)), ipCell = pending ? `<small>\u0645\u0648\u062C\u0648\u062F\u06CC \u0641\u0639\u0644\u06CC: <bdi dir="ltr">${escapeHtml(ips)}</bdi></small><br><span class="pill warn">IP \u0645\u0637\u0644\u0648\u0628\u060C \u0647\u0646\u0648\u0632 \u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0647: <bdi dir="ltr">${escapeHtml(desiredLabel || "\u062F\u0631 \u062C\u0632\u0626\u06CC\u0627\u062A \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC")}</bdi></span>` : ipLines, mtu = all.map((tunnel) => tunnel.metadata?.mtu || tunnel.metadata?.tun_mtu || tunnel.mtu).find((value) => Number(value) > 0) || "\u2014", type = [...new Set(all.map(tunnelType))].join(" + "), isUp = all.some((tunnel) => tunnel.health?.state === "up"), active = all.every((tunnel) => tunnel.live?.active !== false), rtt = all.map((tunnel) => tunnel.health?.rtt_ms).filter((value) => value != null), canSpeedTest = Boolean(remote && String(local.server_id || "local") !== String(remote.server_id || "local") && speedTestEligible(all)), status2 = pending ? '<span class="pill warn" title="\u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u0645\u0637\u0644\u0648\u0628 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u0647 \u0648\u0644\u06CC runtime \u0647\u0646\u0648\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A">\u062A\u063A\u06CC\u06CC\u0631 IP \u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0647 \xB7 runtime \u062A\u0623\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647</span>' : statusPill({ state: isUp ? "up" : all.some((tunnel) => tunnel.health?.state === "down") ? "down" : "monitor-only" }, active, tunnelInactiveReason(all)), speedText = tunnelSpeedTestText(all), speedCell = `<div class="tunnel-speed-cell"><bdi dir="ltr" class="code tunnel-speed-value">${escapeHtml(speedText)}</bdi><button type="button" class="ghost tunnel-speedtest" data-tunnel-speedtest="${escapeHtml(id)}" ${canSpeedTest ? "" : 'disabled title="\u0627\u06CC\u0646 \u0646\u0648\u0639 \u062A\u0648\u0646\u0644 IP \u062F\u0627\u062E\u0644\u06CC \u0642\u0627\u0628\u0644 \u0622\u0632\u0645\u0648\u0646 \u0646\u062F\u0627\u0631\u062F"'}>\u062A\u0633\u062A \u062F\u0633\u062A\u06CC</button></div>`, menus = `<select aria-label="\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644 ${escapeHtml(id)} \u0631\u0648\u06CC \u0647\u0645\u0647 \u0633\u0631\u0648\u0631\u0647\u0627" data-tunnel="${escapeHtml(id)}"><option value="">\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644</option><option value="edit">\u0648\u06CC\u0631\u0627\u06CC\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A</option><option value="logs">\u06AF\u0632\u0627\u0631\u0634 \u0633\u0631\u0648\u06CC\u0633</option><option value="mtu">\u0633\u0646\u062C\u0634 \u0648 \u0627\u0639\u0645\u0627\u0644 MTU</option><option value="start">\u0634\u0631\u0648\u0639 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="restart">\u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="stop">\u062A\u0648\u0642\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="delete">\u062D\u0630\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option></select>`;
    return `<tr class="tunnel-row"><td data-label="\u0634\u0646\u0627\u0633\u0647" class="code"><bdi dir="ltr">${escapeHtml(id)}</bdi></td><td data-label="\u0633\u0631\u0648\u0631\u0647\u0627"><div class="tunnel-endpoints-cell"><strong>${escapeHtml(src)} \u21C4 <bdi dir="ltr">${escapeHtml(dst)}</bdi></strong><small class="code"><bdi dir="ltr">${escapeHtml(hosts.join(" \u21C4 ") || "IP \u062B\u0628\u062A \u0646\u0634\u062F\u0647")}</bdi></small></div></td><td data-label="\u0646\u0648\u0639"><bdi dir="ltr">${escapeHtml(type)}</bdi></td><td data-label="\u062C\u0647\u062A" class="tunnel-dir-cell">${tunnelType(local).startsWith("Backhaul") ? local.mode === "client" ? "\u062F\u0627\u06CC\u0631\u06A9\u062A" : "\u0631\u06CC\u0648\u0631\u0633" : "\u062F\u0648\u0637\u0631\u0641\u0647"}</td><td data-label="IP \u062F\u0627\u062E\u0644\u06CC" class="code">${ipCell}</td><td data-label="MTU" class="code"><bdi dir="ltr">${escapeHtml(mtu)}${mtu === "\u2014" ? "" : " B"}</bdi></td><td data-label="\u0648\u0636\u0639\u06CC\u062A">${status2}</td><td data-label="\u067E\u06CC\u0646\u06AF" class="code"><bdi dir="ltr">${rtt.length ? escapeHtml(Math.max(...rtt)) + " ms" : "\u2014"}</bdi></td><td data-label="\u062D\u062C\u0645 \u062A\u0628\u0627\u062F\u0644" class="traffic-cell">${tunnelTrafficCell(all.find((tunnel) => tunnel.traffic)?.traffic)}</td><td data-label="\u0633\u0631\u0639\u062A" class="tunnel-speed-td">${speedCell}</td><td data-label="\u0639\u0645\u0644\u06CC\u0627\u062A" class="tunnel-actions-td">${menus}</td></tr>`;
  }).join("");
  $("#tunnelRows").innerHTML = html || '<tr><td colspan="11" class="empty">\u0647\u0646\u0648\u0632 \u062A\u0648\u0646\u0644\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</td></tr>';
};
function renderGraph(element17, w, h) {
  if (!element17) return;
  const svg = element17;
  const W = 1100, nodes = /* @__PURE__ */ new Map();
  const add = (id, name, host, registered = true, location2 = "abroad") => {
    if (!nodes.has(id)) nodes.set(id, { id, name, host, registered, location: location2 });
  };
  add("local", "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC", $("#panelHost")?.value.trim() || "\u0633\u0631\u0648\u0631 \u067E\u0646\u0644");
  for (const s of topologyServers()) add(s.id, s.name || s.id, s.host, true, s.location || "abroad");
  const groups = /* @__PURE__ */ new Map();
  for (const t of state.tunnels) {
    const id = t.id || "unknown", list = groups.get(id) || [];
    if (!list.some((x) => String(x.server_id || "local") === String(t.server_id || "local"))) list.push(t);
    groups.set(id, list);
  }
  const edges = [];
  for (const [id, items] of groups) {
    if (items.length > 1) {
      for (let i = 1; i < items.length; i++) edges.push({ id, items, source: String(items[0].server_id || "local"), target: String(items[i].server_id || "local") });
      continue;
    }
    const item = items[0], source = String(item.server_id || "local"), meta = item.metadata || {};
    let host = String(meta.outer_peer || meta.peer || "");
    if (host.startsWith("[")) {
      const end = host.indexOf("]");
      if (end >= 0) host = host.slice(1, end);
    } else if ((host.match(/:/g) || []).length === 1) host = host.slice(0, host.lastIndexOf(":"));
    let target = [...nodes.values()].find((n) => n.host === host)?.id;
    if (!target) {
      target = host ? "peer-" + host : "peer-" + id;
      add(target, host || "Peer \u0646\u0627\u0645\u0634\u062E\u0635", host || "\u0622\u062F\u0631\u0633 \u062B\u0628\u062A \u0646\u0634\u062F\u0647", false);
    }
    if (target !== source) edges.push({ id, items, source, target, unresolved: !nodes.get(target)?.registered });
  }
  const peers = [...nodes.values()].filter((n) => n.id !== "local");
  const columns = 3, rows = Math.max(1, Math.ceil(peers.length / columns)), top = 138, H = Math.max(620, svg.id === "miniGraph" ? 900 : Number(h) || 620), rowGap = rows > 1 ? Math.min(220, (H - 220) / (rows - 1)) : 220;
  const fallback = /* @__PURE__ */ new Map([["local", { x: 130, y: H / 2 }]]);
  peers.forEach((n, i) => {
    const col = i % columns, row = Math.floor(i / columns);
    fallback.set(n.id, { x: 440 + col * 270, y: rows === 1 ? H / 2 : Math.min(H - 110, top + row * rowGap) });
  });
  const saved = [...nodes.values()].map((n) => meshPositions[n.id]).filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)));
  const savedMinX = saved.length ? Math.min(...saved.map((p) => Number(p.x))) : 0, savedMaxX = saved.length ? Math.max(...saved.map((p) => Number(p.x))) : 1, savedMinY = saved.length ? Math.min(...saved.map((p) => Number(p.y))) : 0, savedMaxY = saved.length ? Math.max(...saved.map((p) => Number(p.y))) : 1;
  const savedSpanX = Math.max(1, savedMaxX - savedMinX), savedSpanY = Math.max(1, savedMaxY - savedMinY), pos = /* @__PURE__ */ new Map();
  for (const node2 of nodes.values()) {
    const source = meshPositions[node2.id] || fallback.get(node2.id);
    if (!source) continue;
    const x = saved.length > 1 ? 120 + (Number(source.x) - savedMinX) / savedSpanX * 850 : source.x, y = saved.length > 1 ? 78 + (Number(source.y) - savedMinY) / savedSpanY * (H - 156) : source.y;
    pos.set(node2.id, { x, y });
  }
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.style.height = "";
  svg.style.aspectRatio = `${W}/${H}`;
  const pairTotals = /* @__PURE__ */ new Map();
  for (const e of edges) {
    const key = [e.source, e.target].sort().join("|");
    pairTotals.set(key, (pairTotals.get(key) || 0) + 1);
  }
  const pairIndex = /* @__PURE__ */ new Map();
  let body = "";
  for (const e of edges) {
    const a = pos.get(e.source), b = pos.get(e.target);
    if (!a || !b) continue;
    const key = [e.source, e.target].sort().join("|"), idx = pairIndex.get(key) || 0;
    pairIndex.set(key, idx + 1);
    const total = pairTotals.get(key) || 1, isOverview = svg.id === "miniGraph", offset = (idx - (total - 1) / 2) * (isOverview ? 64 : 34), dx = b.x - a.x, dy = b.y - a.y, len = Math.max(1, Math.hypot(dx, dy)), nx = -dy / len, ny = dx / len, midX = (a.x + b.x) / 2 + nx * offset * 0.72, midY = (a.y + b.y) / 2 + ny * offset * 0.72, c1x = a.x + (b.x - a.x) * 0.34 + nx * offset, c1y = a.y + (b.y - a.y) * 0.34 + ny * offset, c2x = a.x + (b.x - a.x) * 0.66 + nx * offset, c2y = a.y + (b.y - a.y) * 0.66 + ny * offset;
    const healthy = e.items.some((t) => t.health?.state === "up"), known = e.items.some((t) => ["up", "down"].includes(t.health?.state || "")), cls = e.unresolved ? "unknown" : healthy ? "up" : known ? "down" : "unknown", tone = meshTunnelTone(e.items), types = [...new Set(e.items.map(tunnelType))].join(" + "), rtts = e.items.map((t) => Number(t.health?.rtt_ms)).filter(Number.isFinite), latency = rtts.length ? ` \xB7 ${Math.max(...rtts).toFixed(1)} ms` : "", label3 = types + latency, idLabel = e.id.length > 23 ? e.id.slice(0, 22) + "\u2026" : e.id, labelWidth = isOverview ? Math.min(250, Math.max(148, idLabel.length * 8.5 + 32, label3.length * 6.5 + 34)) : Math.min(220, Math.max(128, label3.length * 6.2 + 30)), labelHeight = isOverview ? 42 : 28, labelMarkup = isOverview ? `<text class="mesh-edge-label" x="${midX}" y="${midY - 5}"><tspan x="${midX}" class="overview-tunnel-name">${escapeHtml(idLabel)}</tspan><tspan x="${midX}" dy="15" class="overview-tunnel-detail">${escapeHtml(label3)}</tspan></text>` : `<text class="mesh-edge-label" x="${midX}" y="${midY + 1}">${escapeHtml(label3)}</text>`;
    body += `<path class="mesh-edge ${cls}" d="M ${a.x} ${a.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.x} ${b.y}"/><rect class="mesh-edge-label-bg ${tone}" x="${midX - labelWidth / 2}" y="${midY - labelHeight / 2}" width="${labelWidth}" height="${labelHeight}" rx="${labelHeight / 2}"/><circle class="mesh-label-status ${cls}" cx="${midX + labelWidth / 2 - 11}" cy="${midY}" r="4"/>${labelMarkup}`;
  }
  for (const node2 of nodes.values()) {
    const p = pos.get(node2.id);
    if (!p) continue;
    const local = node2.id === "local", kind = local ? "central" : node2.location === "iran" ? "iran" : "abroad", serverState = state.serverStatus.find((s) => s.id === node2.id), status2 = local ? "online" : serverState?.reachable === true ? "online" : serverState?.reachable === false ? "offline" : "unknown", title = (node2.name || node2.id).length > 23 ? (node2.name || node2.id).slice(0, 21) + "\u2026" : node2.name || node2.id, connected = edges.filter((e) => e.source === node2.id || e.target === node2.id).length, layout = meshNodeLayout(kind), labelY = layout.labelY, liveLabel = local ? "\u067E\u0646\u0644 \u0641\u0639\u0627\u0644" : status2 === "online" ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : status2 === "offline" ? "\u0642\u0637\u0639" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u06CC\u0634";
    body += `<g class="mesh-node-card-wrap"><title>${escapeHtml(node2.name || node2.id)} \xB7 ${escapeHtml(node2.host || "")}</title><g transform="translate(${p.x} ${p.y}) scale(.78)"><rect x="-120" y="${layout.top}" width="240" height="${layout.bottom - layout.top}" fill="transparent" pointer-events="all"/>${meshServerArt(kind)}<circle class="mesh-node-status ${status2}" cx="80" cy="${layout.top + 12}" r="4"/><text class="mesh-node-label" x="0" y="${labelY}">${escapeHtml(title)}</text><text class="mesh-node-host" x="0" y="${labelY + 22}">${escapeHtml(node2.host || "")}</text><text class="mesh-node-meta" x="0" y="${labelY + 42}">${connected} \u062A\u0648\u0646\u0644 \xB7 ${liveLabel}</text></g></g>`;
  }
  if (!edges.length) body += `<text class="mesh-empty-label" x="${W / 2}" y="${H - 35}">\u0647\u0646\u0648\u0632 \u067E\u06CC\u0648\u0646\u062F \u062A\u0648\u0646\u0644\u06CC \u062F\u0631 \u0634\u0628\u06A9\u0647 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</text>`;
  svg.innerHTML = body;
}
var { runTunnelSpeedtest } = createTunnelActions(api, state, (id, source, target) => openTunnelEdit(id, source, target), () => refreshAll());
var runtimePanelVersion = "\u2014";
function panelVersion() {
  return runtimePanelVersion;
}
async function loadPanelVersion() {
  try {
    const data = await api("/api/v1/version");
    if (typeof data.version !== "string" || !/^([a-z]+\.\d{2}|\d+(?:\.\d+){2,3})$/.test(data.version)) return;
    runtimePanelVersion = data.version;
    document.title = `avameshsystem \xB7 ${runtimePanelVersion}`;
    for (const badge of document.querySelectorAll(".app-version")) badge.textContent = runtimePanelVersion;
  } catch (error) {
    console.warn("panel version unavailable", error);
  }
}
createProxyFeatures(api, () => refreshAll());
var { openResourceReportDialog } = createResourceReport({
  getSettings: (id) => state.serverStatus.find((item) => item.id === id) || state.servers.find((item) => item.id === id),
  api,
  refreshAll: () => refreshAll()
});
createServerManagement({ state, api, refreshAll: () => refreshAll(), runPanelUpdate: () => runPanelUpdate(), runServerUpdate: (id, button5) => runServerUpdate(id, button5), showServerUpdateDialog, openResourceReportDialog });
function setTunnelDialogMode(edit) {
  $("#tunnelDialogTitle").textContent = edit ? "\u0648\u06CC\u0631\u0627\u06CC\u0634 \u062A\u0648\u0646\u0644" : "\u0633\u0627\u062E\u062A \u062A\u0648\u0646\u0644";
  $("#tunnelDialogHelp").textContent = edit ? "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u06CC\u0646 \u062A\u0648\u0646\u0644 \u0631\u0648\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F." : "\u0646\u0648\u0639\u060C \u062C\u0647\u062A \u0627\u062A\u0635\u0627\u0644 \u0648 \u0645\u0634\u062E\u0635\u0627\u062A \u062F\u0648 \u0633\u0631 \u062A\u0648\u0646\u0644 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.";
  $("#submitTunnel").textContent = edit ? "\u0630\u062E\u06CC\u0631\u0647 \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A" : "\u0633\u0627\u062E\u062A \u0648 \u0627\u062C\u0631\u0627";
  $("#tunnelForm [name=id]").readOnly = edit;
  $("#nativeFields [name=interface]").readOnly = edit;
  $("#transport").disabled = edit;
  $("#backhaulCarrier").disabled = edit;
  $("#backhaulEncap").disabled = edit;
  $("#serverASelect").disabled = edit;
  $("#serverBSelect").disabled = edit;
}
function openTunnel() {
  void loadPangoCapabilities();
  editingTunnel = null;
  hideTunnelProgress();
  $("#submitTunnel").disabled = false;
  $("#submitTunnel").textContent = "\u0633\u0627\u062E\u062A \u0648 \u0627\u062C\u0631\u0627";
  $("#tunnelForm").reset();
  setTunnelDialogMode(false);
  $("#tunnelError").className = "error";
  $("#tunnelError").textContent = "";
  $("#tunnelDialog").hidden = false;
  updateTunnelOuterDefaults();
  updatePanelHostVisibility();
  $("#direction").dispatchEvent(new Event("change"));
  $("#transport").dispatchEvent(new Event("change"));
  updateBackhaulFields();
  updatePangoFields();
}
function closeTunnelDialog() {
  editingTunnel = null;
  hideTunnelProgress();
  $("#submitTunnel").disabled = false;
  $("#tunnelError").className = "error";
  setTunnelDialogMode(false);
  $("#tunnelDialog").hidden = true;
}
async function openTunnelEdit(id, source, target) {
  if (!["admin", "operator"].includes(state.role)) return;
  await loadPangoCapabilities();
  const pair = [.../* @__PURE__ */ new Set([source, target])].filter(Boolean);
  if (pair.length !== 2 || pair.some((s) => s !== "local" && !state.servers.some((x) => x.id === s))) {
    alert("\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0627\u06CC\u0646 \u0644\u06CC\u0646\u06A9 \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u062B\u0628\u062A \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u062F\u0631 \u067E\u0646\u0644 \u0627\u0633\u062A.");
    return;
  }
  try {
    const configs = await Promise.all(pair.map((server) => api(tunnelConfigUrl(server, id))));
    const primary = configs[0], transport = primary.transport;
    const form = $("#tunnelForm");
    form.reset();
    editingTunnel = { id, transport, endpoints: pair, configs };
    $("#submitTunnel").disabled = false;
    $("#tunnelError").className = "error";
    setTunnelDialogMode(true);
    $("#tunnelError").textContent = "";
    $("#tunnelDialog").hidden = false;
    $("#serverASelect").value = pair[0];
    $("#serverBSelect").value = pair[1];
    $("#tunnelForm [name=id]").value = id;
    $("#transport").value = transport;
    $("#direction").value = primary.mode === "dualway" ? "dualway" : primary.mode === "client" ? "direct" : "reverse";
    if (transport === "pango") {
      $("#pangoType").value = primary.pango_type || "tun";
      $("#pangoTransport").value = primary.pango_transport || "tcp";
    }
    $("#nativeFields [name=encap]").value = primary.encap || "udp";
    $("#direction").dispatchEvent(new Event("change"));
    $("#transport").dispatchEvent(new Event("change"));
    $("#nativeFields [name=encap]").dispatchEvent(new Event("change"));
    updateTunnelOuterDefaults();
    for (const [name, value] of Object.entries(primary)) {
      const fields = transport === "backhaul" ? $("#backhaulFields") : transport === "pango" ? $("#pangoFields") : $("#nativeFields");
      const field3 = Array.from(fields.querySelectorAll("[name]")).find((input) => input.name === name);
      if (field3 && value !== null && value !== void 0 && ["id", "transport", "mode", "kind", "server_id"].indexOf(name) < 0) field3.value = String(value);
    }
    if (transport === "pango") {
      const serverCfg = configs.find((c) => c.mode === "server") || primary;
      $("#pangoType").value = primary.pango_type || "tun";
      $("#pangoTransport").value = primary.pango_transport || "tcp";
      $("#pango_listen_port").value = serverCfg.listen_port || "";
      $("#pango_peer_port").value = (configs.find((c) => c.mode === "client") || primary).peer_port || "";
      $("#pango_listen_a").value = configs[0]?.listen_port || "";
      $("#pango_listen_b").value = configs[1]?.listen_port || "";
      $("#pango_pool").value = primary.pool || 2;
      $("#pango_mtu").value = primary.tun_mtu || primary.mtu || 1400;
      $("#pango_ipx_profile").value = primary.ipx_profile || "icmp";
      $("#pango_outer_interface").value = primary.interface || "";
      $("#pango_forward_ports").value = Array.isArray(serverCfg.forward_ports) ? serverCfg.forward_ports.join(",") : serverCfg.forward_ports || "";
      $("#pango_ws_path").value = primary.ws_path || "/ws";
      $("#pango_xhttp_path").value = primary.xhttp_path || "/xhttp";
      $("#pango_sni").value = primary.sni || "";
      $("#pango_tls_fingerprint").value = primary.tls_fingerprint || "chrome";
      $("#pango_reach_mode").value = primary.reach_mode || "simple";
      $("#pango_cdn_domain").value = primary.cdn_domain || "";
      $("#pango_edge_ip").value = primary.edge_ip || "";
      $("#pango_xhttp_cdn").checked = primary.xhttp_cdn === true;
      $("#pango_sni_spoof_names").value = primary.sni_spoof_names || "";
      $("#pango_sni_spoof_ttl").value = primary.sni_spoof_ttl || 0;
      $("#pango_sni_spoof_strict").checked = primary.sni_spoof_strict === true;
      $("#pango_auto_tuning").checked = primary.auto_tuning === true;
      $("#pango_tuning_profile").value = primary.tuning_profile || "balance";
      $("#pango_workers").value = primary.workers || 0;
      $("#pango_stream_window").value = primary.stream_window || 0;
      $("#pango_l4_header").value = primary.l4_header || "";
      updatePangoFields();
    }
    $("#tunnelForm [name=id]").value = id;
    $("#tunnelForm [name=transport]").value = transport;
    $("#tunnelForm [name=direction]").value = primary.mode === "dualway" ? "dualway" : primary.mode === "client" ? "direct" : "reverse";
    if (transport === "backhaul" && primary.encapsulation === "ipx" && (primary.spoof_source || primary.expected_peer_source)) {
      $("#backhaulSpoofEnabled").checked = true;
      $("#tunnelForm [name=spoof_source_a]").value = primary.spoof_source || "";
      $("#tunnelForm [name=spoof_source_b]").value = primary.expected_peer_source || "";
      updateBackhaulFields();
    }
    if (transport === "wireguard") {
      $("#nativeFields [name=peer_interface]").value = configs[1]?.interface || "wg1";
      $("#nativeFields [name=wg_port]").value = primary.listen_port || 51820;
      $("#nativeFields [name=mtu]").value = primary.mtu || 1400;
      $("#nativeFields [name=keepalive]").value = primary.keepalive ?? 25;
    }
    if (transport === "openconnect") {
      $("#nativeFields [name=peer_interface]").value = configs[1]?.interface || "oc1";
      $("#nativeFields [name=openconnect_port]").value = primary.port || 443;
      $("#nativeFields [name=mtu]").value = primary.mtu || 1350;
    }
    if (transport === "openvpn") {
      $("#nativeFields [name=peer_interface]").value = configs[1]?.interface || "ovpn1";
      $("#nativeFields [name=openvpn_port]").value = primary.port || 1194;
      $("#nativeFields [name=mtu]").value = primary.mtu || 1400;
    }
    if (transport === "backhaul") {
      const responder = configs.find((c) => c.mode === "server") || primary;
      $("#backhaulCarrier").value = primary.tun_carrier && primary.tun_carrier !== "tcp" ? primary.tun_carrier : primary.carrier || "tun";
      $("#backhaulEncap").value = primary.encapsulation || "tcp";
      updateBackhaulFields();
      $("#backhaulFields [name=endpoint]").value = responder.listen || "0.0.0.0:18443";
      $("#backhaulFields [name=ports]").value = responder.ports || "";
      $("#backhaulFields [name=pool]").value = primary.pool || 8;
      for (const cfg of configs) {
        if (cfg.mode === "server") {
          for (const key of ["cert", "key"]) if (cfg[key]) form.elements[key].value = cfg[key];
        } else {
          for (const key of ["ca", "sni", "edge"]) if (cfg[key]) form.elements[key].value = cfg[key];
        }
      }
    }
  } catch (error) {
    editingTunnel = null;
    setTunnelDialogMode(false);
    alert("\u062E\u0648\u0627\u0646\u062F\u0646 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062A\u0648\u0646\u0644 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: " + errorMessage(error));
  }
}
$("#newTunnel").onclick = openTunnel;
$("#closeTunnel").onclick = closeTunnelDialog;
$("#tunnelDialog").onclick = (e) => {
  if (e.target === e.currentTarget) closeTunnelDialog();
};
function tunnelEndpointHost(id) {
  if (id === "local") return $("#panelHost").value.trim();
  return state.servers.find((x) => x.id === id)?.host || "";
}
function speedtestNotice(result) {
  return result?.state === "unsupported" ? "" : result?.state === "complete" ? ` \xB7 \u0633\u0631\u0639\u062A \u062A\u0642\u0631\u06CC\u0628\u06CC A\u2192B ${Number(result.a_to_b_mbps).toFixed(2)} \u0648 B\u2192A ${Number(result.b_to_a_mbps).toFixed(2)} Mbps` : result?.error ? ` \xB7 \u062A\u0633\u062A \u0633\u0631\u0639\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F: ${result.error}` : "";
}
function updatePanelHostVisibility() {
  const required = $("#serverASelect").value === "local" || $("#serverBSelect").value === "local", field3 = $("#panelHostField"), input = $("#panelHost");
  if (field3) field3.hidden = !required;
  if (input) input.required = required;
}
function updateTunnelOuterDefaults() {
  const a = tunnelEndpointHost($("#serverASelect").value), b = tunnelEndpointHost($("#serverBSelect").value);
  if (a) $("#nativeFields [name=outer_local]").value = a;
  if (b) $("#nativeFields [name=outer_peer]").value = b;
}
$("#serverASelect").onchange = () => {
  updateTunnelOuterDefaults();
  updatePanelHostVisibility();
};
$("#serverBSelect").onchange = () => {
  updateTunnelOuterDefaults();
  updatePanelHostVisibility();
};
$("#panelHost").oninput = () => {
  if ($("#serverASelect").value === "local" || $("#serverBSelect").value === "local") updateTunnelOuterDefaults();
};
$("#direction").onchange = (e) => {
  const client = e.target.value === "direct";
  $('#backhaulFields [name="endpoint"]').value = "0.0.0.0:18443";
  $('#backhaulFields [name="endpoint"]').previousElementSibling.textContent = "\u0622\u062F\u0631\u0633 \u0634\u0646\u0648\u062F \u0633\u0645\u062A \u067E\u0627\u0633\u062E\u200C\u062F\u0647\u0646\u062F\u0647";
  $("#nativeFields [name=role]").value = client ? "client" : "server";
};
function updateBackhaulFields() {
  const carrier = $("#backhaulCarrier").value, tun = true, ipx = carrier === "tun" && $("#backhaulEncap")?.value === "ipx", tls = ["wss", "wssmux", "anytls"].includes(carrier), ws = ["ws", "wss", "wsmux", "wssmux", "xwsmux"].includes(carrier), spoof = $("#backhaulSpoofEnabled")?.checked === true;
  $$(".bh-encap").forEach((x) => x.hidden = carrier !== "tun");
  $$(".bh-tun").forEach((x) => x.hidden = !tun || ipx);
  $$(".bh-ipx").forEach((x) => x.hidden = !ipx);
  $$(".bh-spoof-value,.bh-spoof-note").forEach((x) => x.hidden = !ipx || !spoof);
  $$(".bh-tun-name,.bh-mtu").forEach((x) => x.hidden = !tun);
  $$(".bh-listen").forEach((x) => x.hidden = ipx);
  $$(".bh-carrier").forEach((x) => x.hidden = tun);
  $$(".bh-tls").forEach((x) => x.hidden = !tls);
  $$(".bh-ws").forEach((x) => x.hidden = !ws);
  const auto = $("#auto_mtu");
  if (auto) {
    auto.disabled = !tun || ipx;
    if (auto.disabled) auto.checked = false;
    auto.closest(".field")?.classList.toggle("disabled", auto.disabled);
  }
  $("#backhaulHint").textContent = ipx ? "IPX \u0627\u0632 \u0628\u0633\u062A\u0647\u200C\u0647\u0627\u06CC \u062E\u0627\u0645 \u0631\u0648\u06CC \u0631\u0627\u0628\u0637 \u0634\u0628\u06A9\u0647 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u06A9\u0646\u062F\u061B \u0627\u06CC\u0646 \u062D\u0627\u0644\u062A \u0628\u0627 \u0634\u0628\u06A9\u0647\u0654 \u0628\u06CC\u0631\u0648\u0646\u06CC IPv4 \u0648 \u062F\u0633\u062A\u0631\u0633\u06CC \u062E\u0627\u0645 \u0634\u0628\u06A9\u0647 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u067E\u06CC\u0646\u06AF IP \u062A\u0648\u0646\u0644 \u0645\u0639\u0645\u0648\u0644\u06CC \u0627\u0631\u0627\u0626\u0647 \u0646\u0645\u06CC\u200C\u062F\u0647\u062F." : tun ? "IP \u062F\u0627\u062E\u0644\u06CC \u0648 \u0646\u0627\u0645 \u0631\u0627\u0628\u0637 \u067E\u0633 \u0627\u0632 \u0628\u0631\u0631\u0633\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F." : "\u0628\u0631\u0627\u06CC carrier\u0647\u0627\u06CC \u0627\u0646\u062A\u0642\u0627\u0644\u060C \u0631\u0648\u06CC \u0633\u0645\u062A \u0634\u0646\u0648\u0646\u062F\u0647 \u067E\u0648\u0631\u062A\u200C\u0645\u067E \u0633\u0631\u0648\u06CC\u0633 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u061B \u0627\u06CC\u0646 \u062D\u0627\u0644\u062A \u0631\u0627\u0628\u0637 TUN \u0648 IP \u062F\u0627\u062E\u0644\u06CC \u0627\u06CC\u062C\u0627\u062F \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F.";
}
var pangoModeCapabilities = [];
function updatePangoFields() {
  const type = $("#pangoType")?.value || "tun", transport = $("#pangoTransport")?.value || "tcp", isPango = $("#transport")?.value === "pango", opts = $$("#pangoTransport option"), tunOptions = pangoModeCapabilities.find((mode) => mode.id === "tun")?.transports || ["tcp", "udp", "ipx", "dns", "ssh", "PGprotocol-NUM1", "PGprotocol-NUM2", "PGprotocol-NUM3"];
  for (const option of opts) {
    const tun = tunOptions.includes(option.value);
    option.hidden = type === "tun" ? !tun : tun;
    option.disabled = option.hidden;
  }
  if ($("#pangoTransport").selectedOptions[0]?.hidden) {
    const first = pangoModeCapabilities.find((mode) => mode.id === type)?.transports?.[0];
    if (first) $("#pangoTransport").value = first;
  }
  const selected = $("#pangoTransport").value, dual = isPango && type === "tun" && ["tcp", "udp"].includes(selected);
  $$(".pango-tun").forEach((el3) => el3.hidden = !isPango || type !== "tun");
  $$(".pango-ipx").forEach((el3) => el3.hidden = !isPango || type !== "tun" || selected !== "ipx");
  $$(".pango-l4").forEach((el3) => el3.hidden = !isPango || type !== "no-tun");
  $$(".pango-global").forEach((el3) => el3.hidden = !isPango);
  const web = ["ws", "wss"].includes(selected), xhttp = ["xhttp", "xhttps"].includes(selected), tls = ["tls", "wss", "xhttps"].includes(selected), reach = $("#pango_reach_mode"), spoof = reach?.value === "spoof" || reach?.value === "cdnspoof", cdn = reach?.value === "cdn" || reach?.value === "cdnspoof";
  $$(".pango-l4-web").forEach((el3) => el3.hidden = !isPango || type !== "no-tun" || !web);
  $$(".pango-l4-xhttp").forEach((el3) => el3.hidden = !isPango || type !== "no-tun" || !xhttp);
  $$(".pango-l4-tls").forEach((el3) => el3.hidden = !isPango || type !== "no-tun" || !tls);
  $$(".pango-l4-cdn").forEach((el3) => el3.hidden = !isPango || type !== "no-tun" || !cdn);
  $$(".pango-l4-spoof").forEach((el3) => el3.hidden = !isPango || type !== "no-tun" || !spoof);
  if (reach) {
    for (const option of Array.from(reach.options)) {
      const cdnAllowed = ["ws", "wss", "xhttp", "xhttps"].includes(selected), spoofAllowed = selected !== "tcpfwd" && $("#direction").value === "direct", restricted = (option.value === "cdn" || option.value === "cdnspoof") && !cdnAllowed || (option.value === "spoof" || option.value === "cdnspoof") && !spoofAllowed;
      option.hidden = restricted;
      option.disabled = restricted;
    }
    if (reach.selectedOptions[0]?.disabled) reach.value = "simple";
  }
  $$(".pango-tun-note").forEach((el3) => el3.hidden = !isPango || type !== "tun");
  $$(".pango-l4-note").forEach((el3) => el3.hidden = !isPango || type !== "no-tun");
  $$(".pango-port").forEach((el3) => el3.hidden = !isPango || dual);
  $$(".pango-dual").forEach((el3) => el3.hidden = !dual);
  $$(".pango-direction").forEach((el3) => el3.hidden = !dual);
  if (!dual && $("#direction").value === "dualway") $("#direction").value = "direct";
  $("#pangoFields").hidden = !isPango;
}
async function loadPangoCapabilities() {
  try {
    const caps = await api("/api/v1/tunnels/pango-capabilities");
    pangoModeCapabilities = caps.modes || [];
    const select = $("#pangoTransport"), labels5 = { tcp: "TCP", udp: "UDP", ipx: "IPX \u062E\u0627\u0645", dns: "DNS mimicry", ssh: "SSH mimicry", "PGprotocol-NUM1": "PGprotocol-NUM1", "PGprotocol-NUM2": "PGprotocol-NUM2", "PGprotocol-NUM3": "PGprotocol-NUM3", tcpfwd: "TCP Forward", tls: "TLS", ws: "WebSocket", wss: "WebSocket TLS", xhttp: "XHTTP", xhttps: "XHTTPS" };
    select.replaceChildren(...pangoModeCapabilities.flatMap((mode) => mode.transports.map((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = labels5[value] || value;
      return option;
    })));
    const profile = $("#pango_ipx_profile");
    profile.replaceChildren(...(caps.ipx_profiles || []).map((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value.toUpperCase();
      return option;
    }));
    updatePangoFields();
  } catch (error) {
    console.warn("Could not load bundled Pango capabilities", error);
  }
}
$("#pangoType").onchange = updatePangoFields;
$("#pangoTransport").onchange = updatePangoFields;
$("#pango_reach_mode").onchange = updatePangoFields;
$("#direction").addEventListener("change", updatePangoFields);
$("#backhaulCarrier").onchange = updateBackhaulFields;
$("#backhaulEncap").onchange = updateBackhaulFields;
$("#backhaulSpoofEnabled").onchange = updateBackhaulFields;
$("#nativeFields [name=encap]").onchange = () => $("#transport").dispatchEvent(new Event("change"));
$("#transport").addEventListener("change", (e) => {
  if (e.target.value !== "backhaul") $("#auto_mtu").disabled = false;
});
$("#transport").onchange = (e) => {
  const kind = e.target.value, native = kind !== "backhaul" && kind !== "pango", wireguardAuto = kind === "wireguard";
  $("#nativeFields [name=interface]").readOnly = Boolean(editingTunnel) || wireguardAuto;
  const wgPeerInterface = $('#nativeFields .native-extra[data-for="wireguard"] input[name=peer_interface]');
  if (wgPeerInterface) {
    wgPeerInterface.readOnly = Boolean(editingTunnel) || wireguardAuto;
    if (wireguardAuto) wgPeerInterface.placeholder = "\u0631\u0627\u0628\u0637 \u062A\u0635\u0627\u062F\u0641\u06CC \u067E\u0633 \u0627\u0632 \u0628\u0631\u0631\u0633\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631 \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F";
  }
  $("#direction").parentElement.hidden = kind === "wireguard";
  if (kind === "wireguard" && $("#nativeFields [name=interface]").value === "tun1") $("#nativeFields [name=interface]").value = "wg0";
  if (kind === "openvpn" && $("#nativeFields [name=interface]").value === "tun1") $("#nativeFields [name=interface]").value = "ovpn0";
  if (kind === "openconnect" && $("#nativeFields [name=interface]").value === "tun1") $("#nativeFields [name=interface]").value = "oc0";
  if (kind !== "openconnect" && $("#nativeFields [name=interface]").value === "oc0") $("#nativeFields [name=interface]").value = "tun1";
  if (kind !== "openvpn" && $("#nativeFields [name=interface]").value === "ovpn0") $("#nativeFields [name=interface]").value = "tun1";
  if (kind !== "wireguard" && $("#nativeFields [name=interface]").value === "wg0") $("#nativeFields [name=interface]").value = "tun1";
  $("#nativeFields").hidden = !native;
  $("#backhaulFields").hidden = native || kind === "pango";
  $("#nativeFields").hidden = !native || kind === "pango";
  $("#pangoFields").hidden = kind !== "pango";
  updatePangoFields();
  const ident = $("#tunnelForm [name=id]");
  ident.maxLength = native ? 41 : 48;
  ident.pattern = native ? "[a-z0-9][a-z0-9_-]{0,40}" : "[a-z0-9][a-z0-9_-]{0,47}";
  $$(".native-extra").forEach((el3) => {
    const show = (el3.dataset.for || "").split(",").includes(kind);
    el3.hidden = !show;
    el3.querySelectorAll("input,select").forEach((x) => x.required = show && (["fou_port", "vni", "erspan_index", "wg_port", "openvpn_port", "openconnect_port", "encap"].includes(x.name) || kind === "esp" && ["spi", "peer_spi", "enc_key", "auth_key", "peer_enc_key", "peer_auth_key"].includes(x.name)) && !(kind === "l2tpv3" && $("#nativeFields [name=encap]").value === "ip" && ["udp_sport", "udp_dport"].includes(x.name)) && !(["geneve", "vxlan"].includes(kind) && ["vni", "port"].includes(x.name)));
  });
  const autoVxlan = ["geneve", "vxlan"].includes(kind);
  for (const name of ["vni", "port"]) {
    const input = $(`#nativeFields [name=${name}]`);
    if (input) {
      input.readOnly = autoVxlan;
      input.placeholder = autoVxlan ? "\u0627\u0646\u062A\u062E\u0627\u0628 \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u0633 \u0627\u0632 \u0628\u0631\u0631\u0633\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631" : "";
    }
  }
  const ipv6 = ["sit-fou", "sit-isatap"].includes(kind), openconnect = kind === "openconnect", autoPair = ["gre", "ipip", "gretap", "gre-fou", "ipip-fou", "l2tpv3", "ipsec-ikev2", "ipsec-esp-udp", "esp", "geneve", "vxlan", "sit-isatap"].includes(kind), innerLocal = $('#nativeFields [name="inner_local"]'), innerPeer = $('#nativeFields [name="inner_peer"]');
  innerLocal.readOnly = autoPair;
  innerPeer.readOnly = autoPair;
  innerLocal.placeholder = autoPair ? "\u0628\u0639\u062F \u0627\u0632 \u0628\u0631\u0631\u0633\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631\u060C \u067E\u0646\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0645\u06CC\u200C\u0633\u0627\u0632\u062F" : ipv6 ? "2001:db8:1::1/64" : openconnect ? "10.250.0.2/30" : "10.250.0.1/30";
  innerPeer.placeholder = autoPair ? "\u0628\u0639\u062F \u0627\u0632 \u0628\u0631\u0631\u0633\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631\u060C \u067E\u0646\u0644 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0645\u06CC\u200C\u0633\u0627\u0632\u062F" : ipv6 ? "2001:db8:1::2/64" : openconnect ? "10.250.0.1/30" : "10.250.0.2/30";
  const dir = $("#direction").value;
  $("#nativeFields [name=role]").value = dir === "direct" ? "client" : "server";
  $("#formHint").textContent = ["ipsec-ikev2", "ipsec-esp-udp"].includes(kind) ? "\u067E\u0646\u0644 IP\u0647\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC\u060C \u0634\u0646\u0627\u0633\u0647\u200C\u0647\u0627\u06CC IKE\u060C PSK \u0645\u0634\u062A\u0631\u06A9 \u0648 \u0646\u0642\u0634 \u062F\u0648 peer \u0631\u0627 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0645\u06CC\u200C\u0633\u0627\u0632\u062F." : kind === "wireguard" ? "\u0631\u0627\u0628\u0637 \u0634\u0628\u06A9\u0647 \u0648 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC WireGuard \u067E\u0633 \u0627\u0632 \u0628\u0631\u0631\u0633\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0646\u062A\u062E\u0627\u0628 \u0648 \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F. \u067E\u0648\u0631\u062A UDP \u0628\u0627\u06CC\u062F \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u0645\u06CC\u0632\u0628\u0627\u0646 \u0648 \u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u0628\u0627\u0632 \u0628\u0627\u0634\u062F." : kind === "openvpn" ? "\u06AF\u0648\u0627\u0647\u06CC\u200C\u0647\u0627\u06CC CA \u0648 \u062F\u0648 peer \u062E\u0648\u062F\u06A9\u0627\u0631 \u0633\u0627\u062E\u062A\u0647 \u0648 \u0627\u0645\u0646 \u0645\u0646\u062A\u0642\u0644 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F\u061B \u062C\u0647\u062A Direct/Reverse \u0646\u0642\u0634 client \u0648 server \u0631\u0627 \u062A\u0639\u06CC\u06CC\u0646 \u0645\u06CC\u200C\u06A9\u0646\u062F. \u067E\u0648\u0631\u062A UDP \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u0633\u0631\u0648\u0631 \u0634\u0646\u0648\u0646\u062F\u0647 \u0628\u0627\u06CC\u062F \u0628\u0627\u0632 \u0628\u0627\u0634\u062F." : kind === "sit-isatap" ? "\u067E\u0646\u0644 \u06CC\u06A9 \u067E\u06CC\u0634\u0648\u0646\u062F IPv6 \u062E\u0635\u0648\u0635\u06CC \u0622\u0632\u0627\u062F \u0648 \u062F\u0648 \u0622\u062F\u0631\u0633 \u062C\u062F\u0627\u06AF\u0627\u0646\u0647 \u0628\u0631\u0627\u06CC \u062F\u0648 \u0633\u0631 ISATAP \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u06A9\u0646\u062F." : kind === "sit-fou" ? "\u0628\u0631\u0627\u06CC \u0647\u0631 \u0633\u0645\u062A \u06CC\u06A9 IPv6 \u062F\u0627\u062E\u0644\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u061B \u062F\u0648 \u0622\u062F\u0631\u0633 \u0628\u0627\u06CC\u062F \u0645\u062A\u0641\u0627\u0648\u062A \u0648 \u062F\u0631 \u06CC\u06A9 \u067E\u06CC\u0634\u0648\u0646\u062F \u0628\u0627\u0634\u0646\u062F\u060C \u0645\u062B\u0644 2001:db8:1::1/64 \u0648 2001:db8:1::2/64." : kind === "openconnect" ? "ocserv/OpenConnect \u0628\u0627 \u06AF\u0648\u0627\u0647\u06CC \u062F\u0648\u0637\u0631\u0641\u0647 \u0648 pool \u062B\u0627\u0628\u062A /30 \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u06CC\u06A9 IP \u0628\u0631\u0627\u06CC \u0633\u0645\u062A server \u0648 \u062A\u0646\u0647\u0627 IP \u0642\u0627\u0628\u0644 \u062A\u062E\u0635\u06CC\u0635 \u0628\u0631\u0627\u06CC client \u0627\u0633\u062A. \u067E\u0648\u0631\u062A TCP \u0648 UDP \u0628\u0627\u06CC\u062F \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u0633\u0645\u062A \u0633\u0631\u0648\u0631 \u0628\u0627\u0632 \u0628\u0627\u0634\u062F." : ["geneve", "vxlan"].includes(kind) ? "\u0631\u0627\u0628\u0637\u060C IP\u0647\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC\u060C VNI \u0648 \u067E\u0648\u0631\u062A UDP \u067E\u0633 \u0627\u0632 \u0628\u0631\u0631\u0633\u06CC \u062A\u062F\u0627\u062E\u0644 \u0634\u0628\u06A9\u0647\u200C\u0647\u0627 \u0648 \u067E\u0648\u0631\u062A\u200C\u0647\u0627\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F\u061B UDP port \u0631\u0627 \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0648 \u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u0628\u0627\u0632 \u06A9\u0646." : autoPair ? "\u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u0631\u0627\u0628\u0637 \u062A\u0635\u0627\u062F\u0641\u06CC \u0648 IP \u062F\u0627\u062E\u0644\u06CC \u062E\u0635\u0648\u0635\u06CC \u0631\u0627 \u0628\u0627 \u0628\u0631\u0631\u0633\u06CC \u0622\u062F\u0631\u0633\u200C\u0647\u0627 \u0648 \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u06A9\u0646\u062F\u061B \u0645\u0642\u062F\u0627\u0631 \u0646\u0647\u0627\u06CC\u06CC \u067E\u0633 \u0627\u0632 \u0633\u0627\u062E\u062A \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F." : kind === "erspan" ? "ERSPAN \u06CC\u06A9\u200C\u0637\u0631\u0641\u0647 \u0627\u0633\u062A: \u0631\u0627\u0628\u0637 \u0645\u0628\u062F\u0623 \u0631\u0627 \u062F\u0631 \u0641\u0631\u0633\u062A\u0646\u062F\u0647 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F \u0648 \u062F\u0631 \u06AF\u06CC\u0631\u0646\u062F\u0647 \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F." : kind === "l2tpv3" ? "\u0634\u0646\u0627\u0633\u0647\u200C\u0647\u0627\u06CC peer \u0648 \u067E\u0648\u0631\u062A\u200C\u0647\u0627\u06CC UDP \u0633\u0645\u062A \u0645\u0642\u0627\u0628\u0644 \u0631\u0627 \u062C\u0627\u0628\u0647\u200C\u062C\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." : kind.endsWith("-fou") ? "\u067E\u0648\u0631\u062A FoU \u062F\u0631 \u0647\u0631 \u062F\u0648 \u0637\u0631\u0641 \u0628\u0627\u06CC\u062F \u06CC\u06A9\u0633\u0627\u0646 \u0628\u0627\u0634\u062F." : "\u0628\u0631\u0627\u06CC \u0633\u0627\u062E\u062A \u0647\u0631 \u062F\u0648 \u0633\u0631\u060C local \u0648 peer \u0631\u0627 \u062F\u0631 \u0633\u0645\u062A \u0645\u0642\u0627\u0628\u0644 \u0645\u0639\u06A9\u0648\u0633 \u06A9\u0646\u06CC\u062F.";
};
async function listEndpointTunnels(server) {
  if (server === "local") {
    const result2 = await api("/api/v1/tunnels");
    return result2.items || [];
  }
  const result = await api(`/api/v1/servers/${encodeURIComponent(server)}/tunnels`);
  return result.items?.items || [];
}
$("#tunnelForm").onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.currentTarget), editing = Boolean(editingTunnel), transport = String(editing ? editingTunnel?.transport : f.get("transport") || "native"), native = transport !== "backhaul" && transport !== "pango", direction = String(f.get("direction") || "direct"), serverA = String(editing ? editingTunnel?.endpoints[0] : f.get("server_a") || ""), serverB = String(editing ? editingTunnel?.endpoints[1] : f.get("server_b") || ""), id = String(editing ? editingTunnel?.id : f.get("id") || ""), submit = $("#submitTunnel");
  if (transport === "sit-fou" && (!String(f.get("inner_local") || "").trim() || !String(f.get("inner_peer") || "").trim())) {
    $("#tunnelError").textContent = "\u0628\u0631\u0627\u06CC SIT FoU\u060C \u0622\u062F\u0631\u0633 IPv6 \u062F\u0627\u062E\u0644\u06CC \u0627\u06CC\u0646 \u0633\u0645\u062A \u0648 peer \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u061B \u0647\u0631 \u062F\u0648 \u0628\u0627\u06CC\u062F \u062F\u0631 \u06CC\u06A9 \u067E\u06CC\u0634\u0648\u0646\u062F \u0628\u0627\u0634\u0646\u062F.";
    return;
  }
  if (serverA === serverB) {
    $("#tunnelError").textContent = "\u0628\u0631\u0627\u06CC \u062A\u0648\u0646\u0644 \u062F\u0648\u0637\u0631\u0641\u0647\u060C \u062F\u0648 \u0633\u0631\u0648\u0631 \u0645\u062A\u0641\u0627\u0648\u062A \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
    return;
  }
  const hostA = tunnelEndpointHost(serverA), hostB = tunnelEndpointHost(serverB);
  if (!hostA || !hostB) {
    $("#tunnelError").textContent = "IP \u06CC\u0627 \u0646\u0627\u0645 \u0645\u06CC\u0632\u0628\u0627\u0646 \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0644\u0627\u0632\u0645 \u0627\u0633\u062A.";
    return;
  }
  let autoMtu = null;
  const mtuApplicable = native || (f.get("carrier") !== "tun" || f.get("encapsulation") !== "ipx"), autoMtuEnabled = !editing && transport !== "pango" && mtuApplicable && f.get("auto_mtu") === "on";
  if (autoMtuEnabled) {
    const status2 = $("#mtuStatus");
    submit.disabled = true;
    showTunnelProgress("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 MTU \u0645\u0633\u06CC\u0631 \u0627\u0632 \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631\u2026");
    $("#tunnelError").textContent = "";
    try {
      const measured = await api("/api/v1/tunnels/mtu-probe", { method: "POST", body: JSON.stringify({ server_a: serverA, server_b: serverB, host_a: hostA, host_b: hostB, transport }) });
      autoMtu = Math.min(1400, Number(measured.mtu));
      status2.textContent = `MTU \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC ${autoMtu} \xB7 \u0645\u0633\u06CC\u0631\u0647\u0627 ${measured.path_mtu_a}/${measured.path_mtu_b} \xB7 \u0633\u0631\u0628\u0627\u0631 ${measured.overhead} \xB7 ${measured.method_a}/${measured.method_b}`;
      $("#tunnelError").textContent = `MTU \u0645\u0633\u06CC\u0631 \u0627\u0646\u062F\u0627\u0632\u0647\u200C\u06AF\u06CC\u0631\u06CC \u0634\u062F: ${autoMtu}`;
      hideTunnelProgress();
    } catch (error) {
      hideTunnelProgress();
      $("#tunnelError").textContent = "\u062A\u0634\u062E\u06CC\u0635 MTU \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: " + errorMessage(error) + " \xB7 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC \u0645\u062D\u0627\u0633\u0628\u0647 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0631\u0627 \u062E\u0627\u0645\u0648\u0634 \u0648 \u0645\u0642\u062F\u0627\u0631 \u0631\u0627 \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC.";
      submit.disabled = false;
      return;
    }
  }
  if (transport === "pango") {
    const pangoType = String(f.get("pango_type") || "tun"), pangoTransport = String(f.get("pango_transport") || "tcp"), forwardPorts = String(f.get("pango_forward_ports") || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (pangoType === "no-tun" && !forwardPorts.length) {
      $("#tunnelError").textContent = "\u0628\u0631\u0627\u06CC \u062D\u0627\u0644\u062A No-TUN\u060C \u067E\u0648\u0631\u062A\u200C\u0647\u0627\u06CC \u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0633\u0645\u062A Server \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646.";
      return;
    }
    const reachMode = String(f.get("pango_reach_mode") || "simple"), request = { action: editing ? "update" : "create", id, server_a: serverA, server_b: serverB, host_a: hostA, host_b: hostB, direction, pango_type: pangoType, pango_transport: pangoTransport, listen_port: Number(f.get("pango_listen_port")) || null, peer_port: Number(f.get("pango_peer_port")) || null, listen_port_a: Number(f.get("pango_listen_a")) || null, listen_port_b: Number(f.get("pango_listen_b")) || null, pool: Number(f.get("pango_pool")) || 2, tun_mtu: Number(f.get("pango_mtu")) || 1400, ipx_profile: String(f.get("pango_ipx_profile") || "icmp"), outer_interface: String(f.get("pango_outer_interface") || ""), algorithm: String(f.get("pango_algorithm") || "aes-256-gcm"), license_key: String(f.get("pango_license_key") || ""), license_server: String(f.get("pango_license_server")) === "b" ? serverB : serverA, forward_ports: forwardPorts, l4_direction: direction, l4_header: String(f.get("pango_l4_header") || ""), ws_path: String(f.get("pango_ws_path") || "/ws"), xhttp_path: String(f.get("pango_xhttp_path") || "/xhttp"), sni: String(f.get("pango_sni") || ""), tls_fingerprint: String(f.get("pango_tls_fingerprint") || "chrome"), reach_mode: reachMode, cdn_domain: String(f.get("pango_cdn_domain") || ""), edge_ip: String(f.get("pango_edge_ip") || ""), xhttp_cdn: f.get("pango_xhttp_cdn") === "on", sni_spoof_names: String(f.get("pango_sni_spoof_names") || ""), sni_spoof_ttl: Number(f.get("pango_sni_spoof_ttl")) || 0, sni_spoof_strict: f.get("pango_sni_spoof_strict") === "on", auto_tuning: f.get("pango_auto_tuning") === "on", tuning_profile: String(f.get("pango_tuning_profile") || "balance"), workers: Number(f.get("pango_workers")) || 0, stream_window: Number(f.get("pango_stream_window")) || 0 };
    $("#tunnelError").textContent = "";
    submit.disabled = true;
    showTunnelProgress(editing ? "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u062F\u0648 \u0633\u0645\u062A Pango\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u062A\u062E\u0635\u06CC\u0635 \u0645\u0646\u0627\u0628\u0639 \u0648 \u0633\u0627\u062E\u062A \u062F\u0648 \u0633\u0645\u062A Pango\u2026");
    try {
      const result = await api("/api/v1/tunnels/pango-pair", { method: "POST", body: JSON.stringify(request) });
      const allocatedPorts = Object.entries(result.configs || {}).map(([sid, cfg]) => cfg.listen_port ? `${sid}:${cfg.listen_port}` : "").filter(Boolean).join("\u060C ");
      let speedNotice = "";
      if (pangoType === "tun" && pangoTransport !== "ipx") {
        showTunnelProgress("\u062A\u0648\u0646\u0644 Pango \u0633\u0627\u062E\u062A\u0647 \u0634\u062F\u061B \u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 IP \u062F\u0627\u062E\u0644\u06CC \u062F\u0648\u0637\u0631\u0641\u0647\u2026");
        try {
          speedNotice = speedtestNotice(await runTunnelSpeedtest(id, serverA, serverB));
        } catch (error) {
          speedNotice = " \xB7 \u0633\u0646\u062C\u0634 \u0633\u0631\u0639\u062A \u0627\u062C\u0631\u0627 \u0646\u0634\u062F: " + errorMessage(error);
        }
      }
      hideTunnelProgress();
      $("#tunnelError").className = "notice";
      $("#tunnelError").textContent = (pangoType === "tun" ? `Pango ${pangoTransport} \u0633\u0627\u062E\u062A\u0647 \u0634\u062F \xB7 \u0631\u0627\u0628\u0637 ${result.configs?.[serverA]?.tun_name || "\u062E\u0648\u062F\u06A9\u0627\u0631"} \u0648 IP \u062F\u0627\u062E\u0644\u06CC \u062A\u062E\u0635\u06CC\u0635 \u06CC\u0627\u0641\u062A \xB7 \u067E\u0648\u0631\u062A \u0634\u0646\u0648\u062F ${allocatedPorts || "\u062E\u0648\u062F\u06A9\u0627\u0631"}. \u067E\u0648\u0631\u062A \u062A\u062E\u0635\u06CC\u0635\u200C\u06CC\u0627\u0641\u062A\u0647 \u0631\u0627 \u062F\u0631 firewall \u0633\u0631\u0648\u0631 \u0634\u0646\u0648\u0646\u062F\u0647 \u0628\u0627\u0632 \u06A9\u0646.` : "Pango No-TUN \u0633\u0627\u062E\u062A\u0647 \u0634\u062F\u061B \u0627\u06CC\u0646 \u062D\u0627\u0644\u062A \u0628\u0647\u200C\u0648\u0633\u06CC\u0644\u0647\u0654 \u0641\u0648\u0631\u0648\u0627\u0631\u062F \u062F\u0627\u062E\u0644\u06CC \u0647\u0633\u062A\u0647 \u06A9\u0627\u0631 \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u062F\u0631 Mesh/HAProxy \u0642\u0627\u0628\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u06CC\u0633\u062A.") + speedNotice;
      await refreshAll();
      submit.disabled = true;
      submit.textContent = "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F";
    } catch (error) {
      hideTunnelProgress();
      if (editing) await refreshAll();
      $("#tunnelError").textContent = errorMessage(error) + pendingFailureNotice(id);
      submit.disabled = false;
    }
    return;
  }
  if (transport === "openconnect") {
    const request = { action: editing ? "update" : "create", id, server_a: serverA, server_b: serverB, host_a: hostA, host_b: hostB, inner_local: f.get("inner_local"), inner_peer: f.get("inner_peer"), interface: f.get("interface") || "oc0", peer_interface: f.get("peer_interface") || "oc1", port: Number(f.get("openconnect_port")) || 443, mtu: autoMtu || Number(f.get("mtu")) || 1350, direction };
    $("#tunnelError").textContent = "";
    submit.disabled = true;
    showTunnelProgress(editing ? "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC OpenConnect \u0631\u0648\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A OpenConnect \u0631\u0648\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631\u2026");
    try {
      const result = await api("/api/v1/tunnels/openconnect-pair", { method: "POST", body: JSON.stringify(request) });
      hideTunnelProgress();
      $("#tunnelError").className = "notice";
      $("#tunnelError").textContent = editing ? "OpenConnect \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F." : `OpenConnect \u0633\u0627\u062E\u062A\u0647 \u0634\u062F \xB7 pool ${result.pool} \xB7 \u067E\u0648\u0631\u062A TCP/UDP ${result.tcp_udp_port} \u0631\u0627 \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u0633\u0645\u062A \u0633\u0631\u0648\u0631 \u0628\u0627\u0632 \u06A9\u0646. \u067E\u0646\u062C\u0631\u0647 \u0631\u0627 \u062E\u0648\u062F\u062A \u0628\u0628\u0646\u062F.`;
      await refreshAll();
      submit.disabled = true;
      submit.textContent = "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F";
    } catch (error) {
      hideTunnelProgress();
      if (editing) await refreshAll();
      $("#tunnelError").textContent = errorMessage(error) + pendingFailureNotice(id);
      submit.disabled = false;
    }
    return;
  }
  if (transport === "openvpn") {
    const request = { action: editing ? "update" : "create", id, server_a: serverA, server_b: serverB, host_a: hostA, host_b: hostB, inner_local: f.get("inner_local"), inner_peer: f.get("inner_peer"), interface: f.get("interface") || "ovpn0", peer_interface: f.get("peer_interface") || "ovpn1", port: Number(f.get("openvpn_port")) || 1194, mtu: autoMtu || Number(f.get("mtu")) || 1400, direction };
    $("#tunnelError").textContent = "";
    submit.disabled = true;
    showTunnelProgress(editing ? "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC OpenVPN \u0631\u0648\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u06AF\u0648\u0627\u0647\u06CC \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC OpenVPN\u2026");
    try {
      const result = await api("/api/v1/tunnels/openvpn-pair", { method: "POST", body: JSON.stringify(request) });
      showTunnelProgress("\u062A\u0648\u0646\u0644 \u0622\u0645\u0627\u062F\u0647 \u0634\u062F\u061B \u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 \u0633\u0631\u0639\u062A \u062F\u0648\u0637\u0631\u0641\u0647\u2026");
      const speed2 = await runTunnelSpeedtest(id, serverA, serverB);
      hideTunnelProgress();
      $("#tunnelError").className = "notice";
      $("#tunnelError").textContent = (editing ? "OpenVPN \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F." : `OpenVPN \u0633\u0627\u062E\u062A\u0647 \u0634\u062F \xB7 \u067E\u0648\u0631\u062A UDP ${result.udp_port} \u0631\u0627 \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u0633\u0631\u0648\u0631 \u0634\u0646\u0648\u0646\u062F\u0647 \u0648 \u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u0628\u0627\u0632 \u06A9\u0646. \u067E\u0646\u062C\u0631\u0647 \u0631\u0627 \u062E\u0648\u062F\u062A \u0628\u0628\u0646\u062F.`) + speedtestNotice(speed2);
      await refreshAll();
      submit.disabled = true;
      submit.textContent = "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F";
    } catch (error) {
      hideTunnelProgress();
      if (editing) await refreshAll();
      $("#tunnelError").textContent = errorMessage(error) + pendingFailureNotice(id);
      submit.disabled = false;
    }
    return;
  }
  if (transport === "wireguard") {
    const request = { action: editing ? "update" : "create", id, server_a: serverA, server_b: serverB, host_a: hostA, host_b: hostB, inner_local: f.get("inner_local"), inner_peer: f.get("inner_peer"), interface: f.get("interface") || "wg0", peer_interface: f.get("peer_interface") || "wg1", port: Number(f.get("wg_port")) || 51820, keepalive: Number(f.get("keepalive")) || 0, mtu: autoMtu || Number(f.get("mtu")) || 1400, direction };
    $("#tunnelError").textContent = "";
    submit.disabled = true;
    showTunnelProgress(editing ? "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC WireGuard \u0631\u0648\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u06A9\u0644\u06CC\u062F\u0647\u0627 \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC WireGuard\u2026");
    try {
      const result = await api("/api/v1/tunnels/wireguard-pair", { method: "POST", body: JSON.stringify(request) });
      showTunnelProgress("\u062A\u0648\u0646\u0644 \u0622\u0645\u0627\u062F\u0647 \u0634\u062F\u061B \u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 \u0633\u0631\u0639\u062A \u062F\u0648\u0637\u0631\u0641\u0647\u2026");
      const speed2 = await runTunnelSpeedtest(id, serverA, serverB);
      hideTunnelProgress();
      $("#tunnelError").className = "notice";
      $("#tunnelError").textContent = (editing ? "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0647\u0631 \u062F\u0648 \u0647\u0645\u062A\u0627\u06CC WireGuard \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F." : `WireGuard \u0633\u0627\u062E\u062A\u0647 \u0634\u062F \xB7 \u067E\u0648\u0631\u062A UDP ${result.udp_port} \u0631\u0627 \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0648 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u0627\u0631\u0627\u0626\u0647\u200C\u062F\u0647\u0646\u062F\u0647 \u0628\u0627\u0632 \u06A9\u0646. \u067E\u0646\u062C\u0631\u0647 \u0631\u0627 \u062E\u0648\u062F\u062A \u0628\u0628\u0646\u062F.`) + speedtestNotice(speed2);
      await refreshAll();
      submit.disabled = true;
      submit.textContent = "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F";
    } catch (error) {
      hideTunnelProgress();
      if (editing) await refreshAll();
      $("#tunnelError").textContent = errorMessage(error) + pendingFailureNotice(id);
      submit.disabled = false;
    }
    return;
  }
  const a = { id, transport, mode: direction === "direct" ? "client" : "server" };
  let b, sharedSecret = null;
  if (native) {
    for (const k of ["outer_local", "outer_peer", "inner_local", "inner_peer", "key", "vni", "port", "erspan_index", "erspan_key", "mirror_interface", "fou_port", "tunnel_id", "peer_tunnel_id", "session_id", "peer_session_id", "encap", "udp_sport", "udp_dport", "role", "local_id", "remote_id", "psk", "spi", "peer_spi", "enc_key", "auth_key", "peer_enc_key", "peer_auth_key", "mtu"]) if (f.get(k) !== null && f.get(k) !== "") a[k] = ["mtu", "key", "vni", "port", "erspan_index", "erspan_key", "fou_port", "tunnel_id", "peer_tunnel_id", "session_id", "peer_session_id", "udp_sport", "udp_dport", "spi", "peer_spi"].includes(k) ? Number(f.get(k)) : f.get(k);
    a.interface = String($('#nativeFields [name="interface"]').value || "tun1").trim();
    if (autoMtu) a.mtu = autoMtu;
    a.outer_local = f.get("outer_local") || hostA;
    a.outer_peer = f.get("outer_peer") || hostB;
    if (["gre", "gretap", "gre-fou"].includes(transport) && !a.key) a.key = window.crypto?.getRandomValues ? window.crypto.getRandomValues(new Uint32Array(1))[0] || 1 : Math.floor(Math.random() * 4294967295) + 1;
    b = makePeerConfig(a, transport, direction);
  } else {
    const selectedCarrier = String(f.get("carrier") || "tun"), carrier = "tun", encapsulation = selectedCarrier === "tun" ? String(f.get("encapsulation") || "tcp") : "tcp", secretKind = carrier === "tun" && encapsulation === "ipx" ? "psk" : "token";
    a.carrier = carrier;
    a.encapsulation = encapsulation;
    if (encapsulation !== "ipx") a.tun_carrier = selectedCarrier === "tun" ? "tcp" : selectedCarrier;
    for (const k of ["tun_local", "tun_remote", "tun_name", "health_port", "local_ip", "peer_ip", "interface", "ipx_profile", "ports", "pool", "cert", "key", "ca", "sni", "edge", "source_bind"]) {
      const value = f.get(k);
      if (value !== null && value !== "") a[k] = k === "source_bind" ? String(value).split(",").map((x) => x.trim()).filter(Boolean) : ["health_port", "pool"].includes(k) ? Number(value) : String(value).trim();
    }
    if (encapsulation === "ipx" && f.get("spoof_enabled") === "on") {
      const spoofA = String(f.get("spoof_source_a") || "").trim(), spoofB = String(f.get("spoof_source_b") || "").trim();
      if (!spoofA && !spoofB) {
        $("#tunnelError").textContent = "\u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644\u200C\u06A9\u0631\u062F\u0646 \u062A\u063A\u06CC\u06CC\u0631 IP \u0645\u0628\u062F\u0623\u060C IP \u0633\u0627\u062E\u062A\u06AF\u06CC \u0633\u0631\u0648\u0631 A \u06CC\u0627 B \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646.";
        return;
      }
      if (spoofA) a.spoof_source = spoofA;
      if (spoofB) a.expected_peer_source = spoofB;
    }
    a.tun_mtu = Number(f.get("tun_mtu")) || (secretKind === "psk" ? 1320 : 1400);
    a.accept_udp = selectedCarrier === "tcp" && f.get("accept_udp") === "on";
    a.proxy_protocol = !["tun", "ws"].includes(selectedCarrier) && f.get("proxy_protocol") === "on";
    if (editing) {
      a.secret_managed = editingTunnel?.configs[0].secret_managed === true;
      a.secret_file = editingTunnel?.configs[0].secret_file || `/etc/backhaul/secrets/${id}.${secretKind}`;
    } else if (f.get("secret_file")) {
      a.secret_file = String(f.get("secret_file")).trim();
      a.secret_managed = false;
    } else {
      const bytes3 = new Uint8Array(32);
      window.crypto.getRandomValues(bytes3);
      a.secret_file = `/etc/backhaul/secrets/${id}.${secretKind}`;
      a.secret_managed = true;
      sharedSecret = secretKind === "psk" ? btoa(String.fromCharCode(...bytes3)) : [...bytes3].map((x) => x.toString(16).padStart(2, "0")).join("");
    }
    const listen = String(f.get("endpoint") || "0.0.0.0:18443"), port = listen.slice(listen.lastIndexOf(":") + 1);
    if (selectedCarrier !== "tun" && (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)) {
      if (direction === "reverse") {
        $("#tunnelError").textContent = "\u067E\u0648\u0631\u062A \u0634\u0646\u0648\u062F \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 1 \u062A\u0627 65535 \u0628\u0627\u0634\u062F.";
        return;
      }
    }
    if (carrier === "tun" && encapsulation === "ipx" && (!validIPv4(a.local_ip) || !validIPv4(a.peer_ip))) {
      $("#tunnelError").textContent = "IP \u0628\u06CC\u0631\u0648\u0646\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0631\u0627 \u0628\u0647\u200C\u0635\u0648\u0631\u062A IPv4 \u062E\u0627\u0644\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u061B /CIDR \u0645\u062B\u0644 /24 \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.";
      return;
    }
    const modeA = direction === "direct" ? "client" : "server", modeB = modeA === "client" ? "server" : "client";
    a.mode = modeA;
    b = makePeerConfig(a, transport, direction);
    b.mode = modeB;
    for (const cfg of [a, b]) {
      if (cfg.mode === "server") {
        delete cfg.ca;
        delete cfg.sni;
        delete cfg.edge;
      } else {
        delete cfg.cert;
        delete cfg.key;
        delete cfg.accept_udp;
        delete cfg.proxy_protocol;
        delete cfg.ports;
      }
    }
    if (carrier === "tun" && encapsulation === "tcp") {
      const baseHealth = Number(f.get("health_port")) || 19080;
      a.health_port = editing && editingTunnel?.configs[0].health_port ? Number(editingTunnel.configs[0].health_port) : nextHealthPort(state.tunnels, serverA, baseHealth);
      b.health_port = editing && editingTunnel?.configs[1].health_port ? Number(editingTunnel.configs[1].health_port) : nextHealthPort(state.tunnels, serverB, baseHealth);
    }
    if (selectedCarrier !== "tun") {
      delete a.tun_local;
      delete a.tun_remote;
      delete b.tun_local;
      delete b.tun_remote;
      delete a.tun_name;
      delete b.tun_name;
      delete a.tun_mtu;
      delete b.tun_mtu;
      delete a.health_port;
      delete b.health_port;
      a.ports = modeA === "server" ? String(f.get("ports") || "") : "";
      b.ports = modeB === "server" ? String(f.get("ports") || "") : "";
    }
    const peer = direction === "direct" ? hostB : hostA, formattedPeer = peer.includes(":") && !peer.startsWith("[") ? "[" + peer + "]" : peer;
    a[modeA === "server" ? "listen" : "peer"] = modeA === "server" ? listen : `${formattedPeer}:${port}`;
    b[modeB === "server" ? "listen" : "peer"] = modeB === "server" ? listen : `${formattedPeer}:${port}`;
  }
  if (native) {
    const request = { action: editing ? "update" : "create", id, transport, server_a: serverA, server_b: serverB, config_a: a, config_b: b };
    $("#tunnelError").textContent = "";
    submit.disabled = true;
    showTunnelProgress(editing ? "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631 \u0648 \u062A\u062E\u0635\u06CC\u0635 \u0631\u0627\u0628\u0637 \u0648 IP \u0622\u0632\u0627\u062F \u0628\u0631\u0627\u06CC \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631 \u0648 \u062A\u062E\u0635\u06CC\u0635 \u0631\u0627\u0628\u0637 \u0648 IP \u0622\u0632\u0627\u062F\u2026");
    try {
      const result = await api("/api/v1/tunnels/native-pair", { method: "POST", body: JSON.stringify(request) });
      showTunnelProgress("\u062A\u0648\u0646\u0644 \u0622\u0645\u0627\u062F\u0647 \u0634\u062F\u061B \u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 \u0633\u0631\u0639\u062A \u062F\u0648\u0637\u0631\u0641\u0647\u2026");
      const speed2 = await runTunnelSpeedtest(id, serverA, serverB);
      hideTunnelProgress();
      const udpNotice = transport === "l2tpv3" && result.udp_ports?.length ? ` \xB7 \u067E\u0648\u0631\u062A\u200C\u0647\u0627\u06CC UDP ${result.udp_ports.join(" \u0648 ")} \u0631\u0627 \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u062F\u0648 \u0633\u0631 \u0628\u0627\u0632 \u06A9\u0646` : ["gre-fou", "ipip-fou", "sit-fou"].includes(transport) && result.fou_port ? ` \xB7 FoU UDP ${result.fou_port} \u0631\u0627 \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u062F\u0648 \u0633\u0631 \u0628\u0627\u0632 \u06A9\u0646` : "";
      $("#tunnelError").className = "notice";
      $("#tunnelError").textContent = `${editing ? "\u062A\u0648\u0646\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F" : "\u062A\u0648\u0646\u0644 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F"} \xB7 \u0631\u0627\u0628\u0637 ${result.interface || "\u2014"} \xB7 IP\u0647\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC ${result.inner_local || "\u2014"} \u21C4 ${result.inner_peer || "\u2014"} \xB7 \u0648\u0636\u0639\u06CC\u062A \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u0628\u0631\u0631\u0633\u06CC \u0634\u062F${["vxlan", "geneve"].includes(transport) ? ` \xB7 VNI ${result.vni} \xB7 UDP ${result.port} \u0631\u0627 \u062F\u0631 \u0641\u0627\u06CC\u0631\u0648\u0627\u0644 \u062F\u0648 \u0633\u0631 \u0628\u0627\u0632 \u06A9\u0646` : ""}${udpNotice}${speedtestNotice(speed2)}.`;
      await refreshAll();
      submit.disabled = true;
      submit.textContent = "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F";
    } catch (error) {
      hideTunnelProgress();
      if (editing) await refreshAll();
      $("#tunnelError").textContent = errorMessage(error) + pendingFailureNotice(id);
      submit.disabled = false;
    }
    return;
  }
  const rows = [{ server: serverA, data: a }, { server: serverB, data: b }], ordered = rows.sort((x, y) => (x.data.mode === "server" ? -1 : 1) - (y.data.mode === "server" ? -1 : 1));
  $("#tunnelError").textContent = "";
  submit.disabled = true;
  showTunnelProgress(editing ? "\u062F\u0631 \u062D\u0627\u0644 \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u06A9\u0627\u0645\u0644 \u062F\u0648 \u0633\u0645\u062A \u0648 \u0633\u0627\u062E\u062A \u062F\u0648\u0628\u0627\u0631\u0647\u0654 \u062A\u0648\u0646\u0644\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u0633\u0627\u062E\u062A \u062F\u0648 \u0633\u0645\u062A \u062A\u0648\u0646\u0644\u061B \u0628\u0631\u0631\u0633\u06CC \u0633\u0631\u0648\u06CC\u0633 \u062A\u0627 \u06F2\u06F0 \u062B\u0627\u0646\u06CC\u0647\u2026");
  if (editing) {
    try {
      await api("/api/v1/tunnels/rebuild", { method: "POST", body: JSON.stringify({ id, operation: "update", servers: [serverA, serverB], configs: { [serverA]: a, [serverB]: b } }) });
    } catch (error) {
      hideTunnelProgress();
      $("#tunnelError").textContent = errorMessage(error);
      submit.disabled = false;
      await refreshAll();
      return;
    }
  } else {
    const created = [], createdSecrets = [], attempted = [];
    try {
      const before = await Promise.all([serverA, serverB].map(async (server) => [server, await listEndpointTunnels(server)]));
      const occupied = before.filter(([server, items]) => items.some((item) => item.id === id)).map(([server]) => server);
      if (occupied.length) throw Error(`\u0634\u0646\u0627\u0633\u0647\u0654 ${id} \u0627\u0632 \u0642\u0628\u0644 \u0631\u0648\u06CC ${occupied.join(" \u0648 ")} \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F\u061B \u0627\u0628\u062A\u062F\u0627 \u0647\u0645\u0627\u0646 \u062A\u0648\u0646\u0644 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06CC\u0627 \u062D\u0630\u0641 \u06A9\u0646.`);
      if (!native && a.secret_managed) {
        for (const server of [serverA, serverB]) {
          await api(secretUrl(server), { method: "POST", body: JSON.stringify({ id, action: "create", kind: a.encapsulation === "ipx" ? "psk" : "token", value: sharedSecret }) });
          createdSecrets.push({ server, kind: a.carrier === "tun" && a.encapsulation === "ipx" ? "psk" : "token" });
        }
      }
      attempted.push(serverA, serverB);
      const result = await api("/api/v1/tunnels/backhaul-pair", { method: "POST", body: JSON.stringify({ id, servers: [serverA, serverB], configs: { [serverA]: a, [serverB]: b } }) });
      Object.assign(a, result.configs[serverA]);
      Object.assign(b, result.configs[serverB]);
      created.push(serverA, serverB);
    } catch (error) {
      showTunnelProgress("\u062E\u0637\u0627\u06CC \u067E\u0627\u0633\u062E \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F\u061B \u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A \u0648\u0627\u0642\u0639\u06CC \u062F\u0648 \u0633\u0645\u062A \u062A\u0648\u0646\u0644\u2026");
      const checks = await Promise.allSettled(attempted.map(async (server) => {
        const items = await listEndpointTunnels(server), item = items.find((entry) => entry.id === id);
        if (!item) return null;
        const detailed = server === "local" ? await api(`/api/v1/tunnels/${encodeURIComponent(id)}`).catch(() => item) : item;
        return { ...detailed, server_id: server };
      }));
      const observed = checks.flatMap((result) => result.status === "fulfilled" && result.value ? [result.value] : []);
      const present = new Set(observed.map((item) => item.server_id));
      const bothPresent = [serverA, serverB].every((server) => present.has(server));
      const bothActive = bothPresent && [serverA, serverB].every((server) => observed.some((item) => item.server_id === server && activeTunnelOn(item)));
      if (bothActive) {
        hideTunnelProgress();
        $("#tunnelError").className = "notice";
        $("#tunnelError").textContent = `\u062A\u0648\u0646\u0644 ${id} \u0631\u0648\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u062B\u0628\u062A \u0648 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A. \u06CC\u06A9 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062E\u0637\u0627 \u0628\u0631\u06AF\u0631\u062F\u0627\u0646\u062F\u060C \u0627\u0645\u0627 \u0648\u0636\u0639\u06CC\u062A \u0648\u0627\u0642\u0639\u06CC \u062F\u0648 \u0633\u0645\u062A \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F\u061B \u067E\u0646\u062C\u0631\u0647 \u0631\u0627 \u062E\u0648\u062F\u062A \u0628\u0628\u0646\u062F.`;
        submit.disabled = true;
        submit.textContent = "\u0633\u0627\u062E\u062A\u0647 \u0634\u062F";
        await refreshAll();
        return;
      }
      const cleanupTargets = [.../* @__PURE__ */ new Set([...created, ...observed.map((item) => item.server_id)])];
      const rollback = await Promise.allSettled(cleanupTargets.map((server) => api(endpointUrl(server, transport, id, "delete"), { method: "POST", body: "{}" }))), secretsRollback = await Promise.allSettled(createdSecrets.map(({ server, kind }) => api(secretUrl(server), { method: "POST", body: JSON.stringify({ id, action: "delete", kind }) }))), failed = rollback.some((x) => x.status === "rejected") || secretsRollback.some((x) => x.status === "rejected");
      const cleanupMessage = !attempted.length ? " \xB7 \u0647\u06CC\u0686 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0631\u0648\u06CC \u0633\u0631\u0648\u0631\u0647\u0627 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F. " : bothPresent ? " \xB7 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u062B\u0628\u062A \u0634\u062F\u0647 \u0628\u0648\u062F\u0646\u062F \u0648\u0644\u06CC \u062F\u0633\u062A\u200C\u06A9\u0645 \u06CC\u06A9 \u0633\u0631\u0648\u06CC\u0633 \u0641\u0639\u0627\u0644 \u06AF\u0632\u0627\u0631\u0634 \u0646\u0634\u062F. " : " \xB7 ";
      hideTunnelProgress();
      $("#tunnelError").textContent = errorMessage(error) + cleanupMessage + (failed ? "\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F\u061B \u0648\u0636\u0639\u06CC\u062A \u062F\u0648 \u0633\u0631\u0648\u0631 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646." : "\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0633\u0645\u062A\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F.");
      submit.disabled = false;
      await refreshAll();
      return;
    }
  }
  showTunnelProgress("\u062A\u0648\u0646\u0644 \u0622\u0645\u0627\u062F\u0647 \u0634\u062F\u061B \u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 \u0633\u0631\u0639\u062A \u062F\u0648\u0637\u0631\u0641\u0647\u2026");
  const speed = await runTunnelSpeedtest(id, serverA, serverB);
  hideTunnelProgress();
  $("#tunnelError").className = "notice";
  $("#tunnelError").textContent = (editing ? "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062A\u0648\u0646\u0644 \u0631\u0648\u06CC \u062F\u0648 \u0633\u0631\u0648\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F. \u067E\u0646\u062C\u0631\u0647 \u0628\u0627\u0632 \u0645\u06CC\u200C\u0645\u0627\u0646\u062F\u061B \u0628\u0631\u0627\u06CC \u0628\u0633\u062A\u0646\u060C \u062E\u0648\u062F\u062A \xAB\u0628\u0633\u062A\u0646\xBB \u0631\u0627 \u0628\u0632\u0646." : `\u062A\u0648\u0646\u0644 ${id} \u0631\u0648\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631 \u0633\u0627\u062E\u062A\u0647 \u0648 \u0627\u062C\u0631\u0627 \u0634\u062F. \u067E\u0646\u062C\u0631\u0647 \u0628\u0627\u0632 \u0645\u06CC\u200C\u0645\u0627\u0646\u062F\u061B \u0628\u0631\u0627\u06CC \u0628\u0633\u062A\u0646\u060C \u062E\u0648\u062F\u062A \xAB\u0628\u0633\u062A\u0646\xBB \u0631\u0627 \u0628\u0632\u0646.`) + speedtestNotice(speed);
  submit.disabled = true;
  submit.textContent = "\u0627\u0646\u062C\u0627\u0645 \u0634\u062F";
  await refreshAll();
};
var { loadAccounts } = createAccountsFeature(api, state);
var canViewAvaUsers = () => !$("#app").hidden && state.role === "admin" && state.page === "service-users";
var avaSubscriptions = createAvaSubscriptions(api, canViewAvaUsers);
var canViewAvaBilling = () => !$("#app").hidden && state.role === "admin" && state.page === "service-billing";
var avaBillingPage = createAvaBillingPage($("#avaOwnerBilling"), $("#avaOwnerBillingStatus"), api, canViewAvaBilling);
var mmdOwnerSection = $("#avaMmdOwnerSection");
var mmdOwnerBilling = createMmdBilling($("#avaMmdOwnerBilling"), "owner");
mmdOwnerSection.ontoggle = () => {
  if (mmdOwnerSection.open && canViewAvaBilling()) mmdOwnerBilling.open();
  else mmdOwnerBilling.close();
};
var mmdRepresentative = createMmdRepresentative();
var canViewAvaAdmins = () => !$("#app").hidden && state.role === "admin" && state.page === "accounts";
var avaWalletAdmin = createAvaWalletAdmin(api, canViewAvaAdmins, () => void loadPasarGuardDirectory("admins"));
var avaManager = createAvaManager(api, () => {
  void api("/api/v1/auth/logout", { method: "POST", body: "{}" }).finally(showLogin);
}, () => location.reload());
var adminWalletEditor = createAdminWalletEditor(api, () => panelVisible() && state.role === "admin" && state.page === "accounts", () => loadPasarGuardDirectory("admins"));
var { loadPasarGuardDirectory, clearPasarGuardDirectory } = createPasarGuardDirectory(
  api,
  (kind) => !$("#app").hidden && state.role === "admin" && (kind === "users" || state.page === "accounts"),
  (id, action3) => {
    void avaSubscriptions.reveal(id, action3);
  },
  (admin) => adminWalletEditor.open(admin)
);
showLogin();
void loadPanelVersion();
var hash = location.hash.slice(1);
if (labels[hash]) page(hash);
if (mmdRepresentative.isRoute()) mmdRepresentative.start();
else api("/api/v1/auth/session").then(async (d) => {
  if (!d.ok) return;
  if (d.role === "ava_manager") {
    avaManager.open(d.username);
    return;
  }
  state.role = d.role;
  state.username = d.username;
  void refreshRoutedMeshStatus(state.routedMesh ?? void 0, false);
  if (["mfa_setup", "mfa_verify"].includes(state.role)) {
    signed();
    page("security");
    loadMfaSecurity();
    return;
  }
  try {
    await window.avatunTheme?.load?.();
  } catch (error) {
    console.warn("theme load failed", error);
  }
  signed();
  page(labels[hash] ? hash : "overview");
  refreshAll();
  void loadGithubSidebar();
  if (state.role === "admin") void checkPanelGithubUpdate().catch((error) => renderGithubUpdate({ state: "error", current_version: panelVersion(), update_available: false, error: errorMessage(error) }));
}).catch(() => {
});
var lastAutoRefresh = performance.now();
document.addEventListener("visibilitychange", () => {
  if (!panelVisible()) {
    stopForwardLoad();
    stopLiveEvents();
    return;
  }
  startLiveEvents();
  lastAutoRefresh = performance.now();
  void refreshAll();
  void refreshSelfRoute();
});
setInterval(() => {
  if (!panelVisible() || state.busy) return;
  const now = performance.now();
  if (now - lastAutoRefresh < (tunnelEventsConnected ? 3e4 : 1e4)) return;
  lastAutoRefresh = now;
  void refreshAll();
}, 5e3);
setInterval(() => {
  if (panelVisible() && state.role === "admin") void loadGithubUpdate();
}, 6e4);
setInterval(() => {
  if (panelVisible()) void refreshSelfRoute();
}, 4e3);
setInterval(() => {
  if (panelVisible()) void loadGithubSidebar();
}, 3e5);
