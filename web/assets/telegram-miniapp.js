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

// web/src/telegram/data.ts
var localServer = { id: "local", name: "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC", host: "\u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC" };
var emptyStatus = { id: "" };
var emptyResources = {};
function allServers(snapshot) {
  return [localServer, ...snapshot.servers];
}
function statusOf(snapshot, id) {
  return snapshot.statuses.find((item) => String(item.id) === String(id)) || { ...emptyStatus, id };
}
function resourceOf(snapshot, id) {
  const item = snapshot.resources.find((resource) => String(resource.id) === String(id));
  return item?.resources || item || emptyResources;
}
function groupedTunnels(snapshot) {
  const grouped = /* @__PURE__ */ new Map();
  for (const tunnel of snapshot.tunnels) {
    const group = grouped.get(tunnel.id) || [];
    group.push(tunnel);
    grouped.set(tunnel.id, group);
  }
  return [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right));
}
function healthState(value) {
  return value === "up" ? "ok" : value === "down" || value === "error" ? "bad" : "warn";
}

// web/src/telegram/presenters.ts
function percentage(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 0;
}
function formatBytes(value) {
  let amount = Number(value) || 0;
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  return `${amount.toLocaleString("en-US", { maximumFractionDigits: 1 })} ${units[unitIndex]}`;
}
function transferHtml(traffic, receivedLabel = "\u2193 \u062F\u0631\u06CC\u0627\u0641\u062A", sentLabel = "\u2191 \u0627\u0631\u0633\u0627\u0644") {
  if (!traffic) return "\u062F\u0631 \u062D\u0627\u0644 \u062C\u0645\u0639\u200C\u0622\u0648\u0631\u06CC \u062D\u062C\u0645 \u062A\u0628\u0627\u062F\u0644\u2026";
  return `${receivedLabel} ${escapeHtml(formatBytes(traffic.received_bytes))} \xB7 ${sentLabel} ${escapeHtml(formatBytes(traffic.sent_bytes))} \xB7 \u062C\u0645\u0639 ${escapeHtml(formatBytes(traffic.total_bytes))}`;
}
function healthPill(status, label) {
  const defaultLabels = { up: "\u0628\u0631\u0642\u0631\u0627\u0631", down: "\u0642\u0637\u0639", unknown: "\u0646\u0627\u0645\u0634\u062E\u0635" };
  return `<span class="pill ${healthState(status)}"><i class="dot"></i>${escapeHtml(label || defaultLabels[status] || status)}</span>`;
}

// web/src/telegram/views.ts
function element(selector) {
  const found = document.querySelector(selector);
  if (!found) throw new Error(`Mini App view element is missing: ${selector}`);
  return found;
}
function createTelegramViews(state2) {
  function renderStats() {
    const servers = allServers(state2.snapshot);
    const statuses = servers.map((server) => statusOf(state2.snapshot, server.id));
    const groups = groupedTunnels(state2.snapshot);
    const online = statuses.filter((status) => status.reachable === true).length;
    const up = groups.filter(([, tunnels]) => tunnels.length > 1 && tunnels.every((tunnel) => tunnel.health?.state === "up")).length;
    const down = groups.filter(([, tunnels]) => tunnels.some((tunnel) => ["down", "error"].includes(tunnel.health?.state || ""))).length;
    const alerts = down + statuses.filter((status) => status.reachable === false).length;
    element("#stats").innerHTML = `<div class="stat"><span>\u0633\u0631\u0648\u0631 \u0622\u0646\u0644\u0627\u06CC\u0646</span><b class="${online === servers.length ? "ok" : "warn"}">${online}<small> / ${servers.length}</small></b></div><div class="stat"><span>\u062A\u0648\u0646\u0644 \u0628\u0631\u0642\u0631\u0627\u0631</span><b class="${down ? "bad" : "ok"}">${up}<small> / ${groups.length}</small></b></div><div class="stat"><span>\u0627\u062E\u062A\u0644\u0627\u0644 \u0641\u0639\u0627\u0644</span><b class="${alerts ? "bad" : "ok"}">${alerts}</b></div><div class="stat"><span>\u0646\u0642\u0634 \u0634\u0645\u0627</span><b style="font-size:15px;margin-top:10px">${state2.role === "admin" ? "\u0645\u062F\u06CC\u0631" : "\u0645\u0634\u0627\u0647\u062F\u0647\u200C\u06AF\u0631"}</b></div>`;
    element("#alertCount").textContent = alerts ? `${alerts} \u0645\u0648\u0631\u062F \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u062A\u0648\u062C\u0647` : "\u0647\u0645\u0647\u200C\u0686\u06CC\u0632 \u067E\u0627\u06CC\u062F\u0627\u0631";
    element("#lastUpdated").textContent = (/* @__PURE__ */ new Date()).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
  }
  function renderHome() {
    const rows = [];
    for (const server of allServers(state2.snapshot)) {
      const status = statusOf(state2.snapshot, server.id);
      if (status.reachable === false) {
        rows.push(`<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(server.name || server.id)}</div><div class="item-sub">\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 ${escapeHtml(server.host || server.id)} \u0642\u0637\u0639 \u0627\u0633\u062A.</div></div>${healthPill("down", "\u0642\u0637\u0639")}</div></div>`);
      }
    }
    for (const [id, tunnels] of groupedTunnels(state2.snapshot)) {
      if (tunnels.some((tunnel) => ["down", "error"].includes(tunnel.health?.state || ""))) {
        rows.push(`<div class="item"><div class="item-main"><div><div class="item-title">\u062A\u0648\u0646\u0644 ${escapeHtml(id)}</div><div class="item-sub">\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9\u06CC \u0627\u0632 \u0633\u0645\u062A\u200C\u0647\u0627\u06CC \u062A\u0648\u0646\u0644 \u067E\u0627\u0633\u062E \u0646\u0645\u06CC\u200C\u062F\u0647\u062F.</div></div>${healthPill("down", "\u0627\u062E\u062A\u0644\u0627\u0644")}</div><div class="item-actions"><button class="action" data-op="restart" data-tunnel="${escapeHtml(id)}">\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F</button></div></div>`);
      }
    }
    element("#alerts").innerHTML = rows.join("") || '<div class="card empty">\u062F\u0631 \u062D\u0627\u0644 \u062D\u0627\u0636\u0631 \u0647\u0634\u062F\u0627\u0631 \u0641\u0639\u0627\u0644\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0634\u0628\u06A9\u0647 \u067E\u0627\u06CC\u062F\u0627\u0631 \u0627\u0633\u062A \u2726</div>';
  }
  function renderServers() {
    const rows = allServers(state2.snapshot).map((server) => {
      const status = statusOf(state2.snapshot, server.id);
      const resource = resourceOf(state2.snapshot, server.id);
      const count = state2.snapshot.tunnels.filter((tunnel) => String(tunnel.server_id || "local") === String(server.id)).length;
      const health = status.reachable === true ? "up" : status.reachable === false ? "down" : "unknown";
      return `<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(server.name || server.id)}</div><div class="item-sub">${escapeHtml(server.host || "\u2014")} \xB7 ${count} \u062A\u0648\u0646\u0644 \xB7 \u0646\u0633\u062E\u0647 ${escapeHtml(status.app_version || "\u2014")}</div></div>${healthPill(health, health === "up" ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : health === "down" ? "\u0642\u0637\u0639" : "\u0646\u0627\u0645\u0634\u062E\u0635")}</div><div class="metric-grid" style="margin-top:10px"><div class="metric"><div class="metric-row"><span>CPU</span><b>${Number(resource.cpu_percent || 0).toFixed(1)}%</b></div><div class="progress"><i style="width:${percentage(resource.cpu_percent)}%"></i></div></div><div class="metric"><div class="metric-row"><span>RAM</span><b>${Number(resource.memory_percent || 0).toFixed(1)}%</b></div><div class="progress"><i style="width:${percentage(resource.memory_percent)}%"></i></div></div></div><div class="item-actions">${state2.role === "admin" && server.id !== "local" ? `<button class="action" data-server-test="${escapeHtml(server.id)}">\u062A\u0633\u062A \u0627\u062A\u0635\u0627\u0644</button><button class="action danger" data-server-delete="${escapeHtml(server.id)}">\u062D\u0630\u0641</button>` : ""}<button class="action ghost" data-tab="resources">\u0645\u0646\u0627\u0628\u0639 \u0632\u0646\u062F\u0647</button></div></div>`;
    }).join("");
    element("#serversList").innerHTML = rows || '<div class="card empty">\u0647\u0646\u0648\u0632 \u0633\u0631\u0648\u0631\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>';
  }
  function renderTunnels() {
    const groups = groupedTunnels(state2.snapshot);
    element("#tunnelCount").textContent = `${groups.length} \u062A\u0648\u0646\u0644`;
    element("#tunnelsList").innerHTML = groups.map(([id, tunnels]) => {
      const states = tunnels.map((tunnel) => tunnel.health?.state || "unknown");
      const status = states.some((value) => ["down", "error"].includes(value)) ? "down" : states.length > 1 && states.every((value) => value === "up") ? "up" : "unknown";
      const ips = tunnels.map((tunnel) => tunnel.health?.interface_local_ip || tunnel.metadata?.tun_local || "\u2014").join(" \u21C4 ");
      const servers = tunnels.map((tunnel) => tunnel.server_id || "local").join(" \u21C4 ");
      const first = tunnels[0];
      const rtt = tunnels.map((tunnel) => tunnel.health?.rtt_ms).filter((value) => value != null).map((value) => `${Number(value).toFixed(1)}ms`).join(" / ") || "\u2014";
      return `<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(id)}</div><div class="item-sub">${escapeHtml(servers)} \xB7 ${escapeHtml(ips)}</div></div>${healthPill(status, status === "up" ? "\u0628\u0631\u0642\u0631\u0627\u0631" : status === "down" ? "\u0642\u0637\u0639" : "\u0646\u0627\u0645\u0634\u062E\u0635")}</div><div class="item-sub">${escapeHtml(first?.metadata?.transport || first?.kind || "\u062A\u0648\u0646\u0644")} \xB7 MTU ${escapeHtml(first?.metadata?.mtu || first?.metadata?.tun_mtu || "\u2014")} \xB7 \u067E\u06CC\u0646\u06AF ${escapeHtml(rtt)}</div><div class="item-sub">${transferHtml(tunnels.find((tunnel) => tunnel.traffic)?.traffic)}</div>${state2.role === "admin" ? `<div class="item-actions"><button class="action primary" data-op="start" data-tunnel="${escapeHtml(id)}">\u25B6 \u0634\u0631\u0648\u0639</button><button class="action" data-op="restart" data-tunnel="${escapeHtml(id)}">\u21BB \u0628\u0627\u0632\u0633\u0627\u0632\u06CC</button><button class="action danger" data-op="stop" data-tunnel="${escapeHtml(id)}">\u23F8 \u062A\u0648\u0642\u0641</button></div>` : ""}</div>`;
    }).join("") || '<div class="card empty">\u062A\u0648\u0646\u0644\u06CC \u0628\u0631\u0627\u06CC \u0646\u0645\u0627\u06CC\u0634 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.</div>';
  }
  function renderResources() {
    const metricLabels = [
      ["CPU", "cpu_percent"],
      ["RAM", "memory_percent"],
      ["\u062F\u06CC\u0633\u06A9", "disk_percent"],
      ["Swap", "swap_percent"]
    ];
    const rows = allServers(state2.snapshot).map((server) => {
      const resource = resourceOf(state2.snapshot, server.id);
      const status = statusOf(state2.snapshot, server.id);
      const sampleTime = resource.checked_at ? new Date(resource.checked_at * 1e3).toLocaleTimeString("fa-IR") : "\u0646\u0627\u0645\u0634\u062E\u0635";
      const metrics = metricLabels.map(([label, key]) => `<div class="metric"><div class="metric-row"><span>${label}</span><b>${Number(resource[key] || 0).toFixed(1)}%</b></div><div class="progress"><i style="width:${percentage(resource[key])}%"></i></div><small>${key === "cpu_percent" ? `Load ${Number(resource.load_1m || 0).toFixed(2)}` : key === "memory_percent" ? `${formatBytes(resource.memory_used_bytes)} / ${formatBytes(resource.memory_total_bytes)}` : key === "disk_percent" ? `${formatBytes(resource.disk_used_bytes)} / ${formatBytes(resource.disk_total_bytes)}` : `\u062A\u0631\u0627\u0641\u06CC\u06A9 \u2193 ${formatBytes(resource.download_bytes_per_sec)}/s`}</small></div>`).join("");
      return `<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(server.name || server.id)}</div><div class="item-sub">\u0646\u0645\u0648\u0646\u0647\u200C\u06CC ${sampleTime}</div></div>${healthPill(status.reachable === true ? "up" : "unknown", status.reachable === true ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : "\u0646\u0627\u0645\u0634\u062E\u0635")}</div><div class="metric-grid" style="margin-top:10px">${metrics}</div></div>`;
    }).join("");
    element("#resourcesList").innerHTML = rows || '<div class="card empty">\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0645\u0646\u0627\u0628\u0639 \u0647\u0646\u0648\u0632 \u0622\u0645\u0627\u062F\u0647 \u0646\u06CC\u0633\u062A.</div>';
  }
  function renderForwards() {
    const list = element("#forwardsList");
    if (state2.role !== "admin") {
      list.innerHTML = '<div class="card empty">\u0645\u062F\u06CC\u0631\u06CC\u062A \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0631 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.</div>';
      return;
    }
    list.innerHTML = state2.forwards.map((forward) => `<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(forward.id)}</div><div class="item-sub">${escapeHtml(forward.listen_ip)}:${forward.listen_port} \u2192 ${forward.backend_port} \xB7 ${escapeHtml(forward.algorithm || "leastconn")}</div></div>${healthPill(forward.enabled ? "up" : "unknown", forward.enabled ? "\u0641\u0639\u0627\u0644" : "\u0645\u062A\u0648\u0642\u0641")}</div><div class="item-sub">${(forward.backends || []).map((backend) => `${escapeHtml(backend.target_type === "mesh" ? `Mesh \xB7 ${backend.node_id || ""}` : backend.tunnel_id || "")} \u2192 ${escapeHtml(backend.address || "")}`).join(" \xB7 ")}</div><div class="item-sub">${transferHtml(forward.traffic, "\u2193 \u0627\u0632 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646", "\u2191 \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646")}</div><div class="item-actions"><button class="action" data-forward-toggle="${escapeHtml(forward.id)}" data-enabled="${forward.enabled ? "0" : "1"}">${forward.enabled ? "\u062A\u0648\u0642\u0641" : "\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC"}</button><button class="action danger" data-forward-delete="${escapeHtml(forward.id)}">\u062D\u0630\u0641</button></div></div>`).join("") || '<div class="card empty">\u0642\u0627\u0646\u0648\u0646\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</div>';
  }
  function renderActivity() {
    const status = state2.updates;
    element("#activityList").innerHTML = `<div class="card"><div class="item-title">\u0645\u0631\u06A9\u0632 \u0639\u0645\u0644\u06CC\u0627\u062A</div><div class="item-sub">\u0627\u0632 \u0627\u06CC\u0646\u062C\u0627 \u0648\u0636\u0639\u06CC\u062A \u0646\u0633\u062E\u0647\u060C \u067E\u0627\u06CC\u0634 \u0648 \u06A9\u0646\u062A\u0631\u0644\u200C\u0647\u0627\u06CC \u062D\u0633\u0627\u0633 \u0631\u0627 \u0645\u062F\u06CC\u0631\u06CC\u062A \u06A9\u0646. \u0639\u0645\u0644\u06CC\u0627\u062A \u0645\u062E\u0631\u0628 \u0647\u0645\u06CC\u0634\u0647 \u062A\u0623\u06CC\u06CC\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0646\u062F.</div><div class="item-actions"><button class="action primary" data-tab="tunnels">\u06A9\u0646\u062A\u0631\u0644 \u062A\u0648\u0646\u0644\u200C\u0647\u0627</button><button class="action" data-tab="resources">\u067E\u0627\u06CC\u0634 \u0645\u0646\u0627\u0628\u0639</button></div></div>`;
    element("#versionText").textContent = status ? `\u0646\u0633\u062E\u0647 \u0641\u0639\u0644\u06CC ${status.current_version || "\u2014"} \xB7 \u0622\u062E\u0631\u06CC\u0646 \u0646\u0633\u062E\u0647 ${status.latest_version || "\u2014"} \xB7 ${status.update_available ? "\u0646\u0633\u062E\u0647\u200C\u06CC \u062C\u062F\u06CC\u062F \u0645\u0648\u062C\u0648\u062F \u0627\u0633\u062A" : "\u0628\u0647\u200C\u0631\u0648\u0632 \u0627\u0633\u062A"}` : "\u0628\u0631\u0627\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u0636\u0639\u06CC\u062A \u0646\u0633\u062E\u0647\u060C \u062F\u06A9\u0645\u0647\u200C\u06CC \u0628\u0631\u0631\u0633\u06CC \u0631\u0627 \u0628\u0632\u0646.";
    element("#applyUpdateBtn").hidden = !(status?.update_available && state2.role === "admin");
  }
  function renderAll2() {
    renderStats();
    renderHome();
    renderServers();
    renderTunnels();
    renderResources();
    renderForwards();
    renderActivity();
    element("#roleLabel").textContent = state2.role === "admin" ? "\u0645\u062F\u06CC\u0631" : "\u0645\u0634\u0627\u0647\u062F\u0647\u200C\u06AF\u0631";
    element("#accessText").textContent = state2.role === "admin" ? "\u062F\u0633\u062A\u0631\u0633\u06CC \u06A9\u0627\u0645\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A\u060C \u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u0648 \u0639\u0645\u0644\u06CC\u0627\u062A \u0627\u062C\u0631\u0627\u06CC\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A." : "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0634\u0627\u0647\u062F\u0647\u200C\u06CC \u0648\u0636\u0639\u06CC\u062A\u060C \u0645\u0646\u0627\u0628\u0639 \u0648 \u06AF\u0632\u0627\u0631\u0634\u200C\u0647\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.";
  }
  return { renderAll: renderAll2, renderStats, renderHome, renderServers, renderTunnels, renderResources, renderForwards, renderActivity };
}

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

// web/src/telegram/app.ts
var tg = window.Telegram?.WebApp;
var $ = (selector) => document.querySelector(selector);
var $$ = (selector) => Array.from(document.querySelectorAll(selector));
var toastTimer;
var state = { role: "viewer", user: "", snapshot: { servers: [], statuses: [], tunnels: [], resources: [] }, forwards: [], updates: null, busy: false, tab: "home" };
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function toast(text) {
  const el = $("#toast");
  el.querySelector("span").textContent = text;
  el.style.display = "flex";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.style.display = "none", 2800);
}
function confirmAction(text) {
  return tg?.showConfirm ? new Promise((resolve) => tg.showConfirm?.(text, resolve)) : Promise.resolve(window.confirm(text));
}
function api(path, options = {}) {
  return requestJson(path, { credentials: "include", ...options });
}
async function auth() {
  if (!tg?.initData) throw new Error("\u0627\u06CC\u0646 \u0635\u0641\u062D\u0647 \u0628\u0627\u06CC\u062F \u0627\u0632 \u062F\u0627\u062E\u0644 Telegram \u0628\u0627\u0632 \u0634\u0648\u062F.");
  const data = await api("/api/v1/telegram/miniapp/auth", { method: "POST", body: JSON.stringify({ init_data: tg.initData }) });
  state.role = data.role;
  state.user = data.display_name || "";
  return data;
}
async function loadForwards() {
  if (state.role !== "admin") {
    state.forwards = [];
    return;
  }
  try {
    state.forwards = (await api("/api/v1/forwards?server_id=local")).items || [];
  } catch {
    state.forwards = [];
  }
}
var { renderAll } = createTelegramViews(state);
async function refresh() {
  if (state.busy) return;
  state.busy = true;
  try {
    state.snapshot = await api("/api/v1/telegram/snapshot");
    await loadForwards();
    if (state.role === "admin") {
      try {
        state.updates = await api("/api/v1/updates");
      } catch {
      }
    }
    renderAll();
    toast("\u0648\u0636\u0639\u06CC\u062A \u0634\u0628\u06A9\u0647 \u062A\u0627\u0632\u0647 \u0634\u062F");
  } catch (e) {
    toast(errorMessage(e));
  } finally {
    state.busy = false;
  }
}
function switchTab(tab) {
  state.tab = tab;
  $$(".view").forEach((x) => x.classList.toggle("active", x.dataset.view === tab));
  $$(".tab").forEach((x) => x.classList.toggle("active", x.dataset.tab === tab));
  window.scrollTo({ top: 0, behavior: "smooth" });
}
async function tunnelOperation(id, action) {
  if (state.role !== "admin") return toast("\u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A");
  const ok = await confirmAction(`${action === "restart" ? "\u0628\u0627\u0632\u0633\u0627\u0632\u06CC" : action === "start" ? "\u0634\u0631\u0648\u0639" : "\u062A\u0648\u0642\u0641"} \u062A\u0648\u0646\u0644 ${id} \u0627\u062C\u0631\u0627 \u0634\u0648\u062F\u061F`);
  if (!ok) return;
  try {
    const servers = [...new Set((state.snapshot.tunnels || []).filter((x) => x.id === id).map((x) => x.server_id || "local"))];
    if (action === "restart") await api("/api/v1/tunnels/" + encodeURIComponent(id) + "/restart", { method: "POST", body: JSON.stringify({ servers }) });
    else await Promise.all(servers.map((server) => api(server === "local" ? `/api/v1/tunnels/${encodeURIComponent(id)}/${action}` : `/api/v1/servers/${encodeURIComponent(server)}/tunnels/${encodeURIComponent(id)}/${action}`, { method: "POST", body: "{}" })));
    toast("\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u062C\u0631\u0627 \u0634\u062F");
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}
async function checkUpdate() {
  if (state.role !== "admin") return;
  try {
    await api("/api/v1/updates", { method: "POST", body: JSON.stringify({ action: "check" }) });
    toast("\u0628\u0631\u0631\u0633\u06CC \u0646\u0633\u062E\u0647 \u062B\u0628\u062A \u0634\u062F");
    setTimeout(refresh, 1200);
  } catch (e) {
    toast(errorMessage(e));
  }
}
async function applyUpdate() {
  if (!state.updates?.latest_commit) return;
  const ok = await confirmAction(`\u0646\u0633\u062E\u0647 ${state.updates.latest_version || "\u062C\u062F\u06CC\u062F"} \u0646\u0635\u0628 \u0634\u0648\u062F\u061F \u067E\u0646\u0644 \u0647\u0646\u06AF\u0627\u0645 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0648\u062A\u0627\u0647\u0627\u064B \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0645\u06CC\u200C\u0634\u0648\u062F.`);
  if (!ok) return;
  try {
    await api("/api/v1/updates", { method: "POST", body: JSON.stringify({ action: "apply" }) });
    toast("\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u0635\u0628 \u062B\u0628\u062A \u0634\u062F");
  } catch (e) {
    toast(errorMessage(e));
  }
}
function closeModal() {
  $("#modalLayer").classList.remove("open");
  $("#modal").innerHTML = "";
}
function openServerModal() {
  if (state.role !== "admin") return toast("\u0627\u0641\u0632\u0648\u062F\u0646 \u0633\u0631\u0648\u0631 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A");
  $("#modal").innerHTML = `<h3>\u0627\u0641\u0632\u0648\u062F\u0646 \u0633\u0631\u0648\u0631 \u062C\u062F\u06CC\u062F</h3><form id="serverForm" class="form-grid"><div class="field"><label>\u0634\u0646\u0627\u0633\u0647</label><input name="id" pattern="[a-z0-9][a-z0-9_-]{0,47}" required placeholder="edge-01"></div><div class="field"><label>\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC SSH</label><input name="user" value="root" required></div><div class="field full"><label>\u0622\u062F\u0631\u0633 \u06CC\u0627 IP</label><input name="host" required placeholder="203.0.113.10"></div><div class="field full"><label>\u06AF\u0630\u0631\u0648\u0627\u0698\u0647\u200C\u06CC SSH \u06CC\u06A9\u200C\u0628\u0627\u0631 \u0645\u0635\u0631\u0641</label><input name="ssh_password" type="password" required></div><div class="field"><label>\u0645\u0648\u0642\u0639\u06CC\u062A</label><select name="location"><option value="iran">\u0627\u06CC\u0631\u0627\u0646</option><option value="abroad">\u062E\u0627\u0631\u062C</option></select></div><div class="field"><label>\u0646\u0635\u0628 avameshsystem</label><select name="install"><option value="yes">\u0628\u0644\u0647</option><option value="no">\u0628\u0639\u062F\u0627\u064B</option></select></div><div class="modal-foot field full"><button type="button" class="action ghost" data-close>\u0627\u0646\u0635\u0631\u0627\u0641</button><button class="action primary">\u062B\u0628\u062A \u0648 \u0627\u062A\u0635\u0627\u0644</button></div></form>`;
  $("#modalLayer").classList.add("open");
  $("#serverForm").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api("/api/v1/servers", { method: "POST", body: JSON.stringify({ action: "add", id: f.get("id"), host: f.get("host"), user: f.get("user"), ssh_password: f.get("ssh_password"), location: f.get("location"), install: f.get("install") === "yes", auto_geoip: true }) });
      closeModal();
      toast("\u0633\u0631\u0648\u0631 \u062B\u0628\u062A \u0634\u062F");
      await refresh();
    } catch (err) {
      toast(errorMessage(err));
    }
  };
}
async function serverTest(id) {
  try {
    await api("/api/v1/servers/" + encodeURIComponent(id) + "/test", { method: "POST", body: "{}" });
    toast("\u0627\u062A\u0635\u0627\u0644 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A");
  } catch (e) {
    toast(errorMessage(e));
  }
}
async function serverDelete(id) {
  if (!await confirmAction(`\u0633\u0631\u0648\u0631 ${id} \u062D\u0630\u0641 \u0634\u0648\u062F\u061F \u0627\u06CC\u0646 \u06A9\u0627\u0631 \u0642\u0627\u0628\u0644 \u0628\u0627\u0632\u06AF\u0634\u062A \u0646\u06CC\u0633\u062A.`)) return;
  try {
    await api("/api/v1/servers", { method: "POST", body: JSON.stringify({ action: "delete", id }) });
    toast("\u0633\u0631\u0648\u0631 \u062D\u0630\u0641 \u0634\u062F");
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}
function openForwardModal() {
  if (state.role !== "admin") return toast("\u0645\u062F\u06CC\u0631\u06CC\u062A \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0631 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A");
  const tunnels = (state.snapshot.tunnels || []).filter((x) => (x.server_id || "local") === "local");
  $("#modal").innerHTML = `<h3>\u0642\u0627\u0646\u0648\u0646 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0631 \u062C\u062F\u06CC\u062F</h3><form id="forwardForm" class="form-grid"><div class="field"><label>\u0634\u0646\u0627\u0633\u0647 \u0642\u0627\u0646\u0648\u0646</label><input name="id" pattern="[a-z0-9][a-z0-9_-]{0,47}" required placeholder="main-web"></div><div class="field"><label>IP \u0634\u0646\u0648\u062F</label><input name="listen_ip" value="0.0.0.0" required></div><div class="field"><label>\u067E\u0648\u0631\u062A \u0648\u0631\u0648\u062F\u06CC</label><input name="listen_port" type="number" min="1" max="65535" required></div><div class="field"><label>\u067E\u0648\u0631\u062A \u0645\u0642\u0635\u062F</label><input name="backend_port" type="number" min="1" max="65535" required></div><div class="field"><label>\u0627\u0644\u06AF\u0648\u0631\u06CC\u062A\u0645</label><select name="algorithm"><option value="leastconn">Least connections</option><option value="roundrobin">Round robin</option><option value="source">Source</option><option value="consistent">Consistent hash</option><option value="random">Random</option><option value="first">Failover</option></select></div><div class="field"><label>\u0645\u0633\u06CC\u0631 \u062A\u0648\u0646\u0644\u06CC</label><select name="tunnel_id" required>${tunnels.map((x) => `<option value="${escapeHtml(x.id)}">${escapeHtml(x.id)}</option>`).join("")}</select></div><div class="modal-foot field full"><button type="button" class="action ghost" data-close>\u0627\u0646\u0635\u0631\u0627\u0641</button><button class="action primary">\u0633\u0627\u062E\u062A \u0642\u0627\u0646\u0648\u0646</button></div></form>`;
  $("#modalLayer").classList.add("open");
  $("#forwardForm").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api("/api/v1/forwards", { method: "POST", body: JSON.stringify({ action: "create", server_id: "local", id: f.get("id"), listen_ip: f.get("listen_ip"), listen_port: Number(f.get("listen_port")), backend_port: Number(f.get("backend_port")), algorithm: f.get("algorithm"), backends: [{ tunnel_id: f.get("tunnel_id"), weight: 1, role: "primary" }], proxy_protocol: "none", check_send_proxy: false, shutdown_sessions: false }) });
      closeModal();
      toast("\u0642\u0627\u0646\u0648\u0646 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F");
      await refresh();
    } catch (err) {
      toast(errorMessage(err));
    }
  };
}
async function forwardToggle(id, enabled) {
  try {
    await api("/api/v1/forwards", { method: "POST", body: JSON.stringify({ action: "set-enabled", server_id: "local", id, enabled: Boolean(Number(enabled)) }) });
    toast("\u0648\u0636\u0639\u06CC\u062A \u0642\u0627\u0646\u0648\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F");
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}
async function forwardDelete(id) {
  if (!await confirmAction(`\u0642\u0627\u0646\u0648\u0646 ${id} \u062D\u0630\u0641 \u0634\u0648\u062F\u061F`)) return;
  try {
    await api("/api/v1/forwards", { method: "POST", body: JSON.stringify({ action: "delete", server_id: "local", id }) });
    toast("\u0642\u0627\u0646\u0648\u0646 \u062D\u0630\u0641 \u0634\u062F");
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}
document.addEventListener("click", (e) => {
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;
  const t = target.closest("[data-tab]");
  if (t) {
    switchTab(t.dataset.tab);
    return;
  }
  if (target.closest("[data-close]")) {
    closeModal();
    return;
  }
  const op = target.closest("[data-op]");
  if (op) {
    tunnelOperation(op.dataset.tunnel || "", op.dataset.op || "");
    return;
  }
  const st = target.closest("[data-server-test]");
  if (st) {
    serverTest(st.dataset.serverTest || "");
    return;
  }
  const sd = target.closest("[data-server-delete]");
  if (sd) {
    serverDelete(sd.dataset.serverDelete || "");
    return;
  }
  const ft = target.closest("[data-forward-toggle]");
  if (ft) {
    forwardToggle(ft.dataset.forwardToggle || "", ft.dataset.enabled);
    return;
  }
  const fd = target.closest("[data-forward-delete]");
  if (fd) {
    forwardDelete(fd.dataset.forwardDelete || "");
    return;
  }
});
$("#refreshBtn").onclick = refresh;
$("#addServerBtn").onclick = openServerModal;
$("#addForwardBtn").onclick = openForwardModal;
$("#checkUpdateBtn").onclick = checkUpdate;
$("#applyUpdateBtn").onclick = applyUpdate;
$("#themeBtn").onclick = () => {
  document.documentElement.style.setProperty("--bg", document.documentElement.style.getPropertyValue("--bg") === "#07111f" ? "#10131f" : "#07111f");
  toast("\u062A\u0645 Mini App \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F");
};
$("#modalLayer").onclick = (e) => {
  if (e.target === e.currentTarget) closeModal();
};
async function boot() {
  try {
    if (tg) {
      tg.ready();
      tg.expand();
      tg.setHeaderColor?.("#07111f");
      tg.setBackgroundColor?.("#07111f");
    }
    const user = await auth();
    $("#greeting").textContent = user.display_name ? `\u0633\u0644\u0627\u0645 ${user.display_name}\u061B \u0634\u0628\u06A9\u0647\u200C\u0627\u062A \u0622\u0645\u0627\u062F\u0647\u200C\u06CC \u067E\u0627\u06CC\u0634 \u0627\u0633\u062A.` : "\u062F\u0627\u0634\u0628\u0648\u0631\u062F \u0632\u0646\u062F\u0647\u200C\u06CC \u0634\u0628\u06A9\u0647\u200C\u0627\u062A \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A.";
    await refresh();
    $("#boot").hidden = true;
    $("#app").hidden = false;
    $("#bottomNav").hidden = false;
  } catch (e) {
    $("#bootText").textContent = errorMessage(e);
    $(".spinner").style.display = "none";
  }
}
var previewMode = ["127.0.0.1", "localhost"].includes(location.hostname) && new URLSearchParams(location.search).get("preview") === "1";
if (previewMode) {
  state.role = "admin";
  state.user = "Preview";
  state.snapshot = { servers: [{ id: "edge-01", name: "\u0644\u0628\u0647\u200C\u06CC \u062A\u0647\u0631\u0627\u0646", host: "203.0.113.10" }], statuses: [{ id: "local", reachable: true, app_version: "beta.11", services: ["active"] }, { id: "edge-01", reachable: true, app_version: "beta.11", services: ["active"] }], tunnels: [{ id: "iran-core", server_id: "local", kind: "wireguard", metadata: { transport: "wireguard", mtu: 1400, tun_local: "10.20.0.1/30" }, health: { state: "up", rtt_ms: 28, interface_local_ip: "10.20.0.1" }, traffic: { server_id: "local", received_bytes: 734003200, sent_bytes: 419430400, total_bytes: 1153433600, checked_at: Date.now() / 1e3 } }, { id: "iran-core", server_id: "edge-01", kind: "wireguard", metadata: { transport: "wireguard", mtu: 1400, tun_local: "10.20.0.2/30" }, health: { state: "up", rtt_ms: 31, interface_local_ip: "10.20.0.2" } }], resources: [{ id: "local", resources: { cpu_percent: 21.4, memory_percent: 48.2, disk_percent: 37.1, swap_percent: 0, load_1m: 0.42, memory_used_bytes: 4294967296, memory_total_bytes: 8589934592, disk_used_bytes: 21474836480, disk_total_bytes: 53687091200, download_bytes_per_sec: 193e3, checked_at: Date.now() / 1e3 } }, { id: "edge-01", resources: { cpu_percent: 64.8, memory_percent: 72.4, disk_percent: 44.1, swap_percent: 4, load_1m: 1.08, memory_used_bytes: 12348030976, memory_total_bytes: 17179869184, disk_used_bytes: 45097156608, disk_total_bytes: 107374182400, download_bytes_per_sec: 128e4, checked_at: Date.now() / 1e3 } }] };
  state.forwards = [{ id: "web-main", listen_ip: "0.0.0.0", listen_port: 443, backend_port: 8443, algorithm: "leastconn", enabled: true, backends: [{ tunnel_id: "iran-core", address: "10.20.0.2" }], traffic: { server_id: "local", received_bytes: 104857600, sent_bytes: 209715200, total_bytes: 314572800, checked_at: Date.now() / 1e3 } }];
  state.updates = { current_version: "beta.11", latest_version: "beta.11", update_available: false };
  renderAll();
  $("#boot").hidden = true;
  $("#app").hidden = false;
  $("#bottomNav").hidden = false;
} else boot();
