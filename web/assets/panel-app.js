Warning: truncated output (original token count: 84183)
Total output lines: 4557

// web/src/panel/navigation.ts
var labels = {
  overview: "\u0646\u0645\u0627\u06CC \u06A9\u0644\u06CC",
  tunnels: "\u062A\u0648\u0646\u0644\u200C\u0647\u0627",
  forwards: "\u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F",
  "proxy-lines": "\u062E\u0637\u0648\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC",
  mesh: "\u0646\u0642\u0634\u0647 Mesh",
  servers: "\u0633\u0631\u0648\u0631\u0647\u0627",
  accounts: "\u06A9\u0627\u0631\u0628\u0631\u0627\u0646",
  settings: "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A",
  security: "\u0627\u0645\u0646\u06CC\u062A \u062D\u0633\u0627\u0628"
};
var subtitles = {
  overview: "\u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u06AF\u0631\u0647\u200C\u0647\u0627\u06CC \u0634\u0628\u06A9\u0647",
  tunnels: "\u0645\u062F\u06CC\u0631\u06CC\u062A\u060C \u0633\u0644\u0627\u0645\u062A \u0648 \u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627",
  mesh: "\u0646\u0645\u0627\u06CC\u0634 \u06AF\u0631\u0627\u0641\u06CC\u06A9\u06CC \u06AF\u0631\u0647\u200C\u0647\u0627 \u0648 \u067E\u06CC\u0648\u0646\u062F\u0647\u0627\u06CC \u0634\u0628\u06A9\u0647",
  servers: "\u062B\u0628\u062A\u060C \u0627\u062A\u0635\u0627\u0644 \u0648 \u0646\u0635\u0628 \u067E\u0646\u0644 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631\u0647\u0627",
  accounts: "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062F\u0633\u062A\u0631\u0633\u06CC \u06A9\u0627\u0631\u0628\u0631\u0627\u0646",
  forwards: "\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0648 \u062A\u0648\u0632\u06CC\u0639 TCP \u0631\u0648\u06CC \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u062A\u0648\u0646\u0644\u06CC",
  "proxy-lines": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062E\u0637\u0648\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC \u0622\u0646\u200C\u0647\u0627",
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
    state2.page = name;
    document.querySelectorAll("[data-page]").forEach((button) => {
      button.hidden = ["mfa_setup", "mfa_verify"].includes(state2.role) && button.dataset.page !== "settings";
      button.classList.toggle("active", button.dataset.page === name);
    });
    document.querySelectorAll("[data-page-view]").forEach((view) => {
      view.hidden = view.dataset.pageView !== name;
    });
    const pageTitle = document.querySelector("#pageTitle");
    if (pageTitle) pageTitle.textContent = name === "settings" ? "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A" : labels[name];
    const subtitle = document.querySelector("#subtitle");
    if (subtitle) subtitle.textContent = subtitles[name];
    location.hash = name;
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
    if (isAdmin) {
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
  const element14 = document.querySelector(selector);
  if (element14) element14.hidden = hidden;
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
    signed2();
    if (["mfa_setup", "mfa_verify"].includes(state2.role)) {
      page2("security");
      await loadMfaSecurity2();
      return;
    }
    try {
      await window.avatunTheme?.load?.();
    } catch (error) {
      console.warn("theme load failed", error);
    }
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

// web/src/shared/format.ts
function formatBytes(value) {
  let amount = Math.max(0, Number(value) || 0);
  const units = ["B", "KB", "MB", "GB", "TB"];
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  return `${amount.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}
function formatRate(value) {
  let amount = Math.max(0, Number(value) || 0);
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  return `${amount.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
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
  return `<span class="traffic-counter" title="\u0634\u0645\u0627\u0631\u0646\u062F\u0647\u0654 ${server} \xB7 \u0622\u062E\u0631\u06CC\u0646 \u0646\u0645\u0648\u0646\u0647 ${sampledAt}"><span>${receivedLabel} ${escapeHtml(received)}</span><span>${sentLabel} ${escapeHtml(sent)}</span><small>\u062C\u0645\u0639 ${escapeHtml(total)}</small></span>`;
}
function resourceMeter(icon, label, percentage, detail) {
  const value = Math.max(0, Math.min(100, Number(percentage) || 0));
  const tone = value >= 90 ? "high" : value >= 75 ? "mid" : "";
  return '<div class="resource-meter"><div class="resource-meter-top"><span class="resource-meter-label"><span class="resource-meter-icon">' + icon + "</span>" + label + "</span><b>" + value.toFixed(1) + '\u066A</b></div><div class="resource-track"><div class="resource-fill ' + tone + '" style="width:' + value + '%"></div></div><div class="resource-meter-foot">' + detail + "</div></div>";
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

// web/src/panel/github.ts
function messageFrom2(error) {
  return error instanceof Error ? error.message : String(error);
}
function element(selector) {
  return document.querySelector(selector);
}
function safeGithubUrl(value, fallback) {
  const url = String(value || "");
  return url.startsWith("https://github.com/") ? url : fallback;
}
function createGithubFeatures({ state: state2, api: api2, page: page2, panelVersion: panelVersion2, refreshAll: refreshAll2, renderServers: renderServers2 }) {
  function renderGithubUpdate2(data) {
    state2.panelUpdateStatus = data;
    const pill = element("#githubUpdateState");
    const message = element("#githubUpdateMessage");
    const button = element("#githubUpdateButton");
    const notice = element("#panelUpdateNotice");
    const noticeText = element("#panelUpdateNoticeText");
    if (!pill || !message || !button || !notice || !noticeText) return;
    button.hidden = false;
    button.disabled = data.state === "installing";
    button.textContent = data.update_available ? "\u0646\u0635\u0628 \u0646\u0633\u062E\u0647\u0654 \u062C\u062F\u06CC\u062F \u0631\u0648\u06CC \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC" : "\u0628\u0631\u0631\u0633\u06CC \u0648 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC";
    if (data.state === "available") {
      pill.className = "pill warn";
      pill.textContent = "\u0646\u0633\u062E\u0647\u0654 \u062C\u062F\u06CC\u062F \u0645\u0648\u062C\u0648\u062F \u0627\u0633\u062A";
      message.textContent = `\u0646\u0633\u062E\u0647\u0654 \u0641\u0639\u0644\u06CC ${data.current_version || ""} \xB7 \u0646\u0633\u062E\u0647\u0654 GitHub ${data.latest_version || ""}`;
    } else if (data.state === "installing") {
      pill.className = "pill warn";
      pill.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628";
      message.textContent = "\u067E\u0646\u0644 \u067E\u0633 \u0627\u0632 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u062F\u0648\u0628\u0627\u0631\u0647 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.";
    } else if (data.state === "error") {
      pill.className = "pill down";
      pill.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0646\u0627\u0645\u0648\u0641\u0642";
      message.textContent = data.error || "\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 GitHub \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
    } else if (data.state === "current" || data.state === "updated") {
      pill.className = "pill up";
      pill.textContent = "\u0628\u0647\u200C\u0631\u0648\u0632";
      message.textContent = `\u0646\u0633\u062E\u0647\u0654 ${data.current_version || ""} \u0646\u0635\u0628 \u0627\u0633\u062A.`;
    } else {
      pill.className = "pill";
      pill.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC";
      message.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0646\u0633\u062E\u0647\u0654 GitHub \u062F\u0631 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.";
    }
    const available = state2.role === "admin" && data.update_available === true && data.state === "available";
    notice.hidden = !available;
    if (available) noticeText.textContent = `\u0646\u0633\u062E\u0647\u0654 ${data.latest_version} \u0627\u0632 GitHub \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A\u061B \u0646\u0633\u062E\u0647\u0654 \u0641\u0639\u0644\u06CC \u067E\u0646\u0644 ${data.current_version} \u0627\u0633\u062A.`;
    if (state2.page === "servers" && data.state !== "checking" && data.state !== "installing") renderServers2();
  }
  async function loadGithubUpdate2() {
    try {
      renderGithubUpdate2(await api2("/api/v1/updates"));
    } catch (error) {
      renderGithubUpdate2({ state: "error", current_version: panelVersion2(), update_available: false, error: messageFrom2(error) });
    }
  }
  function renderGithubSidebar(data) {
    const stars = element("#githubStarCount");
    const count = element("#githubGoalCount");
    const status = element("#githubSidebarStatus");
    const list = element("#githubGoalsList");
    const connect = element("#githubConnectButton");
    const toggle = element("#githubGoalsToggle");
    if (!stars || !count || !status || !list || !connect || !toggle) return;
    if (!data.configured) {
      stars.textContent = "\u2014";
      count.textContent = "\u2014";
      status.textContent = state2.role === "admin" ? "\u0628\u0631\u0627\u06CC \u062F\u06CC\u062F\u0646 \u0622\u0645\u0627\u0631\u060C GitHub \u0631\u0627 \u0627\u0632 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0648\u0635\u0644 \u06A9\u0646." : "\u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 GitHub \u0627\u0632 \u0645\u062F\u06CC\u0631 \u067E\u0646\u0644 \u06A9\u0645\u06A9 \u0628\u06AF\u06CC\u0631.";
      connect.hidden = state2.role !== "admin";
      list.innerHTML = "";
      toggle.setAttribute("aria-expanded", "false");
      return;
    }
    connect.hidden = true;
    if (data.error) {
      stars.textContent = "\u2014";
      count.textContent = "\u2014";
      status.textContent = data.error;
      list.innerHTML = "";
      return;
    }
    const goalCount = Number(data.goal_count ?? data.goals?.length ?? 0);
    stars.textContent = Number(data.stars || 0).toLocaleString("fa-IR");
    count.textContent = goalCount.toLocaleString("fa-IR");
    status.textContent = `${goalCount.toLocaleString("fa-IR")} \u0647\u062F\u0641 \u0628\u0627\u0632 \xB7 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0647\u0631 \u06F5 \u062F\u0642\u06CC\u0642\u0647`;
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
      const status = element("#githubSidebarStatus");
      const stars = element("#githubStarCount");
      const count = element("#githubGoalCount");
      if (status) status.textContent = "\u0627\u062A\u0635\u0627\u0644 GitHub \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A";
      if (stars) stars.textContent = "\u2014";
      if (count) count.textContent = "\u2014";
    }
  }
  async function loadGithubSettings2() {
    const pill = element("#githubSettingsState");
    const message = element("#githubSettingsMessage");
    const disconnect = element("#githubSettingsDisconnect");
    if (!pill || !message || !disconnect) return;
    try {
      const data = await api2("/api/v1/settings/github");
      pill.className = data.configured ? "pill up" : "pill warn";
      pill.textContent = data.configured ? "\u0645\u062A\u0635\u0644 \xB7 \u062A\u0648\u06A9\u0646 \u0631\u0645\u0632\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647" : "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u062A\u0635\u0627\u0644";
      disconnect.hidden = !data.configured;
      message.textContent = data.configured ? "\u062A\u0648\u06A9\u0646 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u0647 \u0648 \u062F\u0631 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F." : "\u062A\u0648\u06A9\u0646 Fine-grained \u0647\u0645\u06CC\u0646 \u0645\u062E\u0632\u0646 \u0631\u0627 \u0628\u0627 Metadata\u060C Contents \u0648 Issues \u0641\u0642\u0637\u200C\u062E\u0648\u0627\u0646\u062F\u0646\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646.";
    } catch (error) {
      pill.className = "pill down";
      pill.textContent = "\u0648\u0636\u0639\u06CC\u062A \u0646\u0627\u0645\u0634\u062E\u0635";
      message.textContent = messageFrom2(error);
    }
  }
  async function checkPanelGithubUpdate2() {
    const beforeResponse = await api2("/api/v1/updates");
    const before = Number(beforeResponse.checked_at) || 0;
    await api2("/api/v1/updates", { method: "POST", body: JSON.stringify({ action: "check" }) });
    let data = null;
    for (let index = 0; index < 45; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1e3));
      data = await api2("/api/v1/updates");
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
      element("#githubUpdateButton"),
      ...document.querySelectorAll('[data-panel-action="update"]')
    ].filter((button) => button !== null);
    let installing = false;
    buttons().forEach((button) => {
      button.disabled = true;
      button.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC GitHub\u2026";
    });
    try {
      renderGithubUpdate2({ state: "checking", current_version: panelVersion2(), update_available: false });
      const data = await checkPanelGithubUpdate2();
      if (data.state === "error") throw new Error(data.error || "\u0628\u0631\u0631\u0633\u06CC GitHub \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
      if (!data.update_available) {
        const output2 = element("#globalError");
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
      const output = element("#globalError");
      if (output) output.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628 \u0646\u0633\u062E\u0647\u0654 \u062C\u062F\u06CC\u062F\u061B \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647 \u0648\u0636\u0639\u06CC\u062A \u0646\u0635\u0628 \u0631\u0627 \u062F\u0646\u0628\u0627\u0644 \u0645\u06CC\u200C\u06A9\u0646\u062F.";
      for (let index = 0; index < 600; index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2e3));
        try {
          const status = await api2("/api/v1/updates");
          renderGithubUpdate2(status);
          if (status.state === "updated") {
            installing = false;
            if (output) output.textContent = `avaTUN ${status.current_version} \u0646\u0635\u0628 \u0634\u062F.`;
            await refreshAll2();
            break;
          }
          if (status.state === "error") {
            installing = false;
            throw new Error(status.error || "\u0646\u0635\u0628 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
          }
        } catch (error) {
          if (!(error instanceof TypeError)) throw error;
          if (output) output.textContent = "\u067E\u0646\u0644 \u0647\u0646\u06AF\u0627\u0645 \u0646\u0635\u0628 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u062F\u0631 \u062D\u0627\u0644 \u0627\u062A\u0635\u0627\u0644 \u062F\u0648\u0628\u0627\u0631\u0647\u2026";
        }
      }
      if (installing) throw new Error("\u0646\u0635\u0628 \u0647\u0646\u0648\u0632 \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627\u0633\u062A\u061B \u0648\u0636\u0639\u06CC\u062A \u0631\u0627 \u06A9\u0645\u06CC \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.");
    } catch (error) {
      const message = messageFrom2(error);
      renderGithubUpdate2({ state: "error", current_version: panelVersion2(), update_available: false, error: message });
      const output = element("#globalError");
      if (output) output.textContent = message;
    } finally {
      buttons().forEach((button) => {
        button.disabled = installing;
        if (!installing) button.textContent = state2.panelUpdateStatus?.update_available ? `\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644 \u0628\u0647 ${state2.panelUpdateStatus.latest_version}` : "\u0628\u0631\u0631\u0633\u06CC \u0648 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644";
      });
    }
  }
  element("#githubGoalsToggle")?.addEventListener("click", () => {
    const list = element("#githubGoalsList");
    const toggle = element("#githubGoalsToggle");
    if (!list || !toggle) return;
    list.hidden = !list.hidden;
    toggle.setAttribute("aria-expanded", String(!list.hidden));
  });
  element("#githubConnectButton")?.addEventListener("click", () => {
    page2("settings");
    setTimeout(() => element("#githubSettingsCard")?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  });
  element("#githubSettingsForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const token = String(new FormData(form).get("token") || "").trim();
    const button = element("#githubSettingsSave");
    const message = element("#githubSettingsMessage");
    const pill = element("#githubSettingsState");
    const disconnect = element("#githubSettingsDisconnect");
    if (!button || !message || !pill || !disconnect) return;
    if (!token) {
      message.textContent = "\u062A\u0648\u06A9\u0646 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646.";
      return;
    }
    button.disabled = true;
    button.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC\u2026";
    message.textContent = "\u062F\u0633\u062A\u0631\u0633\u06CC read-only \u0645\u062E\u0632\u0646 \u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC \u0627\u0633\u062A\u2026";
    try {
      const result = await api2("/api/v1/settings/github", { method: "POST", body: JSON.stringify({ action: "connect", token }) });
      form.elements.namedItem("token").value = "";
      pill.className = "pill up";
      pill.textContent = "\u0645\u062A\u0635\u0644 \xB7 \u062A\u0648\u06A9\u0646 \u0631\u0645\u0632\u06AF\u0630\u0627\u0631\u06CC\u200C\u0634\u062F\u0647";
      disconnect.hidden = false;
      message.textContent = "GitHub \u0648\u0635\u0644 \u0634\u062F\u061B \u0633\u062A\u0627\u0631\u0647\u200C\u0647\u0627 \u0648 Goal\u0647\u0627\u06CC \u0628\u0627\u0632 \u062F\u0631 \u067E\u0627\u06CC\u06CC\u0646 \u0645\u0646\u0648 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.";
      renderGithubSidebar(result);
    } catch (error) {
      pill.className = "pill down";
      pill.textContent = "\u0627\u062A\u0635\u0627\u0644 \u0646\u0627\u0645\u0648\u0641\u0642";
      message.textContent = messageFrom2(error);
    } finally {
      button.disabled = false;
      button.textContent = "\u0627\u062A\u0635\u0627\u0644 \u0648 \u0630\u062E\u06CC\u0631\u0647\u0654 \u0627\u0645\u0646";
    }
  });
  element("#githubSettingsDisconnect")?.addEventListener("click", async () => {
    const button = element("#githubSettingsDisconnect");
    const pill = element("#githubSettingsState");
    const message = element("#githubSettingsMessage");
    const form = element("#githubSettingsForm");
    if (!button || !pill || !message || !form) return;
    button.disabled = true;
    try {
      const result = await api2("/api/v1/settings/github", { method: "POST", body: JSON.stringify({ action: "disconnect" }) });
      pill.className = "pill warn";
      pill.textContent = "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0627\u062A\u0635\u0627\u0644";
      message.textContent = "\u062A\u0648\u06A9\u0646 \u0627\u0632 \u067E\u0646\u0644 \u062D\u0630\u0641 \u0634\u062F.";
      button.hidden = true;
      renderGithubSidebar(result);
      form.elements.namedItem("token").value = "";
    } catch (error) {
      message.textContent = messageFrom2(error);
    } finally {
      button.disabled = false;
    }
  });
  element("#githubUpdateButton")?.addEventListener("click", () => void runPanelUpdate2());
  element("#panelUpdateNoticeButton")?.addEventListener("click", () => void runPanelUpdate2());
  element("#githubCheckButton")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC\u2026";
    try {
      await checkPanelGithubUpdate2();
    } catch (error) {
      renderGithubUpdate2({ state: "error", current_version: panelVersion2(), update_available: false, error: messageFrom2(error) });
    } finally {
      button.disabled = false;
      button.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0627\u06A9\u0646\u0648\u0646";
    }
  });
  return { renderGithubUpdate: renderGithubUpdate2, loadGithubUpdate: loadGithubUpdate2, loadGithubSidebar: loadGithubSidebar2, loadGithubSettings: loadGithubSettings2, checkPanelGithubUpdate: checkPanelGithubUpdate2, runPanelUpdate: runPanelUpdate2 };
}

// web/src/panel/telegram-settings.ts
function messageFrom3(error) {
  return error instanceof Error ? error.message : String(error);
}
function element2(selector) {
  return document.querySelector(selector);
}
function createTelegramSettings(api2) {
  function renderStatus(data) {
    const pill = element2("#telegramSettingsState");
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
      const adminIds = element2('#telegramSettingsForm [name="admin_ids"]');
      if (adminIds) adminIds.value = (data.admin_ids || []).join(", ");
    } catch (error) {
      const pill = element2("#telegramSettingsState");
      if (pill) {
        pill.className = "pill down";
        pill.textContent = "\u0648\u0636\u0639\u06CC\u062A \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A";
      }
      const message = element2("#telegramSettingsMessage");
      if (message) message.textContent = messageFrom3(error);
    }
  }
  async function waitUntilReady(requestedAt) {
    for (let index = 0; index < 25; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      try {
        const status = await api2("/api/v1/settings/telegram");
        renderStatus(status);
        if (status.bot_state === "ready" && Number(status.bot_updated_at) >= requestedAt) {
          const message3 = element2("#telegramSettingsMessage");
          if (message3) message3.textContent = "\u0631\u0628\u0627\u062A \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0648\u0635\u0644 \u0634\u062F \u0648 \u0622\u0645\u0627\u062F\u0647\u0654 \u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC \u0627\u0633\u062A.";
          return;
        }
        if (status.bot_state === "ready") {
          const pill = element2("#telegramSettingsState");
          if (pill) {
            pill.className = "pill warn";
            pill.textContent = "\u0631\u0628\u0627\u062A \u062F\u0631 \u062D\u0627\u0644 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F";
          }
        }
        if (status.bot_state === "retrying") {
          const message3 = element2("#telegramSettingsMessage");
          const reason = status.bot_error ? ` (${status.bot_error})` : "";
          if (message3) message3.textContent = `\u0631\u0628\u0627\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0648\u0635\u0644 \u0646\u0634\u062F \u0648 \u062F\u0631 \u062D\u0627\u0644 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0633\u062A${reason}\u061B \u0648\u0636\u0639\u06CC\u062A \u0628\u0627\u0644\u0627 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.`;
          return;
        }
        const message2 = element2("#telegramSettingsMessage");
        if (message2) message2.textContent = "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u061B \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u062A\u0635\u0627\u0644 \u0631\u0628\u0627\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645\u2026";
      } catch (error) {
        const message2 = element2("#telegramSettingsMessage");
        if (message2) message2.textContent = `\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u060C \u0627\u0645\u0627 \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u0636\u0639\u06CC\u062A \u0631\u0628\u0627\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: ${messageFrom3(error)}`;
        return;
      }
    }
    const message = element2("#telegramSettingsMessage");
    if (message) message.textContent = "\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0628\u06CC\u0634 \u0627\u0632 \u06F2\u06F0 \u062B\u0627\u0646\u06CC\u0647 \u0637\u0648\u0644 \u06A9\u0634\u06CC\u062F\u061B \u0648\u0636\u0639\u06CC\u062A \u0641\u0639\u0644\u06CC \u062F\u0631 \u0646\u0634\u0627\u0646\u06AF\u0631 \u0628\u0627\u0644\u0627\u06CC \u0627\u06CC\u0646 \u0628\u062E\u0634 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.";
  }
  element2("#telegramSettingsForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const button = element2("#telegramSettingsSubmit");
    const message = element2("#telegramSettingsMessage");
    const pill = element2("#telegramSettingsState");
    if (!button || !message || !pill) return;
    const ids = String(data.get("admin_ids") || "").split(",").map((value) => Number(value.trim()));
    if (!ids.length || ids.some((value) => !Number.isSafeInteger(value) || value <= 0)) {
      message.textContent = "\u0634\u0646\u0627\u0633\u0647\u0654 \u0639\u062F\u062F\u06CC \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u061B \u0686\u0646\u062F \u0634\u0646\u0627\u0633\u0647 \u0631\u0627 \u0628\u0627 \u0648\u06CC\u0631\u06AF\u0648\u0644 \u062C\u062F\u0627 \u06A9\u0646.";
      return;
    }
    button.disabled = true;
    button.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0630\u062E\u06CC\u0631\u0647\u2026";
    message.textContent = "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0645\u0646 \u0630\u062E\u06CC\u0631\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F\u2026";
    try {
      const result = await api2("/api/v1/settings/telegram", {
        method: "POST",
        body: JSON.stringify({ bot_token: String(data.get("bot_token") || "").trim(), admin_ids: ids })
      });
      form.elements.namedItem("bot_token").value = "";
      form.elements.namedItem("admin_ids").value = (result.admin_ids || []).join(", ");
      pill.className = "pill warn";
      pill.textContent = "\u0631\u0628\u0627\u062A \u062F\u0631 \u062D\u0627\u0644 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC";
      message.textContent = "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u061B \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u062A\u0635\u0627\u0644 \u0631\u0628\u0627\u062A \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645\u2026";
      await waitUntilReady(Number(result.restart_requested_at) || Date.now() / 1e3);
    } catch (error) {
      pill.className = "pill down";
      pill.textContent = "\u0630\u062E\u06CC\u0631\u0647 \u0646\u0627\u0645\u0648\u0641\u0642";
      message.textContent = messageFrom3(error);
    } finally {
      button.disabled = false;
      button.textContent = "\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0631\u0628\u0627\u062A";
    }
  });
  return { loadTelegramSettings: loadTelegramSettings2 };
}

// web/src/panel/panel-tls.ts
function messageFrom4(error) {
  return error instanceof Error ? error.message : String(error);
}
function element3(selector) {
  return document.querySelector(selector);
}
function createPanelTlsSettings(api2) {
  function renderLinks(data) {
    const domain = String(data.domain || "");
    const port = Number(data.port) || 8765;
    const links = element3("#panelTlsLinks");
    if (!domain || !links) return;
    const safeDomain = escapeHtml(domain);
    links.hidden = false;
    links.innerHTML = `HTTP: <a href="http://${safeDomain}:${port}/">http://${safeDomain}:${port}</a> &nbsp; HTTPS: <a href="https://${safeDomain}:${port}/">https://${safeDomain}:${port}</a><br><small>\u0647\u0631 \u062F\u0648 \u0646\u0634\u0627\u0646\u06CC \u0631\u0648\u06CC \u06CC\u06A9 \u067E\u0648\u0631\u062A \u0647\u0633\u062A\u0646\u062F\u061B HTTP \u0628\u062F\u0648\u0646 \u0627\u062C\u0628\u0627\u0631 \u0628\u0647 HTTPS \u0641\u0639\u0627\u0644 \u0645\u06CC\u200C\u0645\u0627\u0646\u062F.</small>`;
  }
  function render2(data) {
    const pill = element3("#panelTlsState");
    const form = element3("#panelTlsForm");
    const message = element3("#panelTlsMessage");
    const progress = element3("#panelTlsProgress");
    const progressText = element3("#panelTlsProgressText");
    if (!pill || !form || !message || !progress || !progressText) return;
    const domain = form.elements.namedItem("domain");
    const email = form.elements.namedItem("email");
    const port = form.elements.namedItem("port");
    if (data.domain) domain.value = data.domain;
    if (data.email) email.value = data.email;
    if (data.port) port.value = String(data.port);
    if (data.state === "ready") {
      pill.className = "pill up";
      pill.textContent = `HTTPS \u0641\u0639\u0627\u0644 \xB7 ${data.certificate_expires || ""}`;
      message.textContent = data.message || "\u06AF\u0648\u0627\u0647\u06CC \u0646\u0635\u0628 \u0648 \u062A\u0645\u062F\u06CC\u062F \u062E\u0648\u062F\u06A9\u0627\u0631 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.";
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
      message.textContent = data.message || "\u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
    } else {
      pill.className = "pill up";
      pill.textContent = "HTTPS \u0641\u0639\u0627\u0644 \xB7 \u06AF\u0648\u0627\u0647\u06CC \u062F\u0627\u0645\u0646\u0647 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647";
      message.textContent = "HTTPS \u0628\u0627 \u06AF\u0648\u0627\u0647\u06CC \u062E\u0648\u062F\u0627\u0645\u0636\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A\u061B \u0628\u0631\u0627\u06CC \u062D\u0630\u0641 \u0647\u0634\u062F\u0627\u0631 \u0645\u0631\u0648\u0631\u06AF\u0631\u060C \u06AF\u0648\u0627\u0647\u06CC \u0645\u0639\u062A\u0628\u0631 \u062F\u0627\u0645\u0646\u0647 \u0646\u0635\u0628 \u06A9\u0646.";
      progress.hidden = true;
      port.value = String(data.port || 8765);
    }
  }
  async function loadPanelTls2() {
    try {
      render2(await api2("/api/v1/settings/panel-tls"));
    } catch {
      const pill = element3("#panelTlsState");
      const message = element3("#panelTlsMessage");
      if (pill) {
        pill.className = "pill down";
        pill.textContent = "\u0648\u0636\u0639\u06CC\u062A \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A";
      }
      if (message) message.textContent = "\u0648\u0636\u0639\u06CC\u062A TLS \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.";
    }
  }
  async function waitUntilComplete() {
    for (let index = 0; index < 240; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      try {
        const data = await api2("/api/v1/settings/panel-tls");
        render2(data);
        const button2 = element3("#panelTlsSubmit");
        const message2 = element3("#panelTlsMessage");
        if (data.state === "ready") {
          if (button2) {
            button2.disabled = false;
            button2.textContent = "\u0630\u062E\u06CC\u0631\u0647 \u0648 \u062A\u0645\u062F\u06CC\u062F \u06AF\u0648\u0627\u0647\u06CC";
          }
          return;
        }
        if (data.state === "error" || data.state === "unconfigured") {
          if (button2) {
            button2.disabled = false;
            button2.textContent = "\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647";
          }
          if (data.state === "unconfigured" && message2) message2.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062B\u0628\u062A \u0634\u062F\u060C \u0627\u0645\u0627 \u0633\u0631\u0648\u06CC\u0633 \u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC \u0634\u0631\u0648\u0639 \u0646\u0634\u062F. \u0648\u0636\u0639\u06CC\u062A \u0633\u0631\u0648\u0631 \u0631\u0627 \u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u06A9\u0646.";
          return;
        }
      } catch {
        const progressText = element3("#panelTlsProgressText");
        if (progressText) progressText.textContent = "\u0633\u0631\u0648\u06CC\u0633 \u067E\u0646\u0644 \u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062A\u0642\u0627\u0644 \u0628\u0647 \u067E\u0648\u0631\u062A \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0627\u0633\u062A\u061B \u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0632 \u067E\u06CC\u0648\u0646\u062F\u0647\u0627\u06CC \u0628\u0627\u0644\u0627 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.";
      }
    }
    const button = element3("#panelTlsSubmit");
    const message = element3("#panelTlsMessage");
    if (button) button.disabled = false;
    if (message) message.textContent = "\u0639\u0645\u0644\u06CC\u0627\u062A \u0647\u0646\u0648\u0632 \u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627\u0633\u062A\u061B \u0686\u0646\u062F \u0644\u062D\u0638\u0647\u0654 \u062F\u06CC\u06AF\u0631 \u0648\u0636\u0639\u06CC\u062A \u0631\u0627 \u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u06A9\u0646.";
  }
  element3("#panelTlsForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const button = element3("#panelTlsSubmit");
    const message = element3("#panelTlsMessage");
    const progress = element3("#panelTlsProgress");
    const progressText = element3("#panelTlsProgressText");
    const links = element3("#panelTlsLinks");
    if (!button || !message || !progress || !progressText || !links) return;
    const body = {
      domain: String(fields.get("domain") || "").trim(),
      email: String(fields.get("email") || "").trim(),
      port: Number(fields.get("port"))
    };
    button.disabled = true;
    button.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0634\u0631\u0648\u0639\u2026";
    message.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0641\u0631\u0633\u062A\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F\u2026";
    progress.hidden = false;
    progressText.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0622\u0645\u0627\u062F\u0647\u200C\u0633\u0627\u0632\u06CC \u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC\u2026";
    links.hidden = true;
    try {
      const queued = await api2("/api/v1/settings/panel-tls", { method: "POST", body: JSON.stringify(body) });
      render2(queued);
      button.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC\u2026";
      await waitUntilComplete();
    } catch (error) {
      button.disabled = false;
      button.textContent = "\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647";
      progress.hidden = true;
      message.textContent = messageFrom4(error);
    }
  });
  return { loadPanelTls: loadPanelTls2 };
}

// web/src/panel/mfa.ts
function element4(selector) {
  return document.querySelector(selector);
}
function messageFrom5(error) {
  return error instanceof Error ? error.message : String(error);
}
function createMfaSecurity({ state: state2, api: api2, page: page2, refreshAll: refreshAll2 }) {
  function showRecoveryCodes(codes = []) {
    const output = element4("#mfaRecoveryCodes");
    const panel = element4("#mfaRecoveryPanel");
    if (!output || !panel) return;
    output.innerHTML = codes.map((code) => `<code>${escapeHtml(code)}</code>`).join("");
    panel.hidden = false;
  }
  async function loadMfaSecurity2() {
    try {
      const data = await api2("/api/v1/auth/mfa");
      state2.mfaStatus = data;
      const info = element4("#mfaSecurityInfo");
      if (info) info.textContent = data.required ? "\u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631\u0647\u0627 \u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0627\u062C\u0628\u0627\u0631\u06CC \u0627\u0633\u062A." : "\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC \u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0631\u0627 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 \u06A9\u0646\u06CC.";
      const secure = location.protocol === "https:";
      const setHidden2 = (selector, hidden) => {
        const node = element4(selector);
        if (node) node.hidden = hidden;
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
      const info = element4("#mfaSecurityInfo");
      if (info) info.textContent = messageFrom5(error);
    }
  }
  element4("#mfaTlsSettingsButton")?.addEventListener("click", () => page2("settings"));
  element4("#mfaBeginForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = element4("#mfaActionMessage");
    if (message) message.textContent = "";
    try {
      const password = element4("#mfaCurrentPassword")?.value || "";
      const result = await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "begin", current_password: password }) });
      const qr = element4("#mfaQr");
      const key = element4("#mfaManualKey");
      const form = element4("#mfaBeginForm");
      const enrollment = element4("#mfaEnrollment");
      if (qr) qr.src = `data:image/svg+xml;base64,${result.qr_svg_base64 || ""}`;
      if (key) key.textContent = result.secret || "";
      if (form) form.hidden = true;
      if (enrollment) enrollment.hidden = false;
    } catch (error) {
      if (message) message.textContent = messageFrom5(error);
    }
  });
  element4("#mfaConfirmForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const form = event.currentTarget;
      const result = await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "confirm", code: new FormData(form).get("code") }) });
      state2.role = result.role || state2.role;
      showRecoveryCodes(result.recovery_codes);
      const enrollment = element4("#mfaEnrollment");
      const enabled = element4("#mfaEnabledActions");
      const message = element4("#mfaActionMessage");
      if (enrollment) enrollment.hidden = true;
      if (enabled) enabled.hidden = true;
      if (message) message.textContent = "\u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0641\u0639\u0627\u0644 \u0634\u062F.";
    } catch (error) {
      const message = element4("#mfaEnrollMessage");
      if (message) message.textContent = messageFrom5(error);
    }
  });
  element4("#mfaVerifySessionForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const form = event.currentTarget;
      const result = await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "verify-session", code: new FormData(form).get("code") }) });
      state2.role = result.role || state2.role;
      state2.username = result.username || state2.username;
      page2("overview");
      await refreshAll2();
    } catch (error) {
      const message = element4("#mfaVerifyMessage");
      if (message) message.textContent = messageFrom5(error);
    }
  });
  element4("#mfaRotateForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const result = await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "rotate-recovery", code: new FormData(form).get("code") }) });
      showRecoveryCodes(result.recovery_codes);
      form.reset();
    } catch (error) {
      const message = element4("#mfaActionMessage");
      if (message) message.textContent = messageFrom5(error);
    }
  });
  element4("#mfaDisableForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!window.confirm("\u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u0648\u062F\u061F")) return;
    const form = event.currentTarget;
    try {
      const values = Object.fromEntries(new FormData(form));
      await api2("/api/v1/auth/mfa", { method: "POST", body: JSON.stringify({ action: "disable", ...values }) });
      const message = element4("#mfaActionMessage");
      if (message) message.textContent = "\u0648\u0631\u0648\u062F \u062F\u0648\u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F.";
      await loadMfaSecurity2();
    } catch (error) {
      const message = element4("#mfaActionMessage");
      if (message) message.textContent = messageFrom5(error);
    }
  });
  element4("#mfaRecoveryDone")?.addEventListener("click", () => {
    const panel = element4("#mfaRecoveryPanel");
    if (panel) panel.hidden = true;
    if (state2.role === "mfa_setup") state2.role = "admin";
    page2("overview");
    void refreshAll2();
  });
  return { loadMfaSecurity: loadMfaSecurity2 };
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
    return backend.target_type === "mesh" ? `mesh_${backend.node_id}` : backend.tunnel_id;
  }
  function pathBadge(rule, backend) {
    if (rule.enabled === false) return '<span class="pill warn">\u0645\u062A\u0648\u0642\u0641</span>';
    const status = state2.haproxy?.paths?.[rule.id]?.[backendId(backend) || ""];
    const className = status === "UP" ? "up" : ["DOWN", "MAINT", "NOLB"].includes(status || "") ? "down" : "";
    return `<span class="pill ${className}">${escapeHtml(status || "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC")}</span>`;
  }
  return { tunnelList, isIpx, peerAddress, tunnelOptions, backendId, pathBadge };
}

// web/src/panel/forward-feature.ts
function element5(selector) {
  return document.querySelector(selector);
}
function messageFrom6(error) {
  return error instanceof Error ? error.message : String(error);
}
function checkedValues(name) {
  return [...document.querySelectorAll(`input[name="${name}"]:checked`)];
}
function createForwardFeature({ state: state2, api: api2, refreshAll: refreshAll2, renderProxyLines: renderProxyLines2, tunnelType: tunnelType2 }) {
  const model = createForwardModel(state2);
  let editingForward = null;
  function renderForwards2() {
    const serverId = element5("#forwardServer")?.value || "local";
    const service = element5("#haproxyServiceState");
    if (service) {
      service.textContent = state2.haproxy?.active ? `HAProxy \u0641\u0639\u0627\u0644 \u0631\u0648\u06CC ${serverId === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : serverId}` : state2.haproxy?.status === "inactive" ? "HAProxy \u0646\u0635\u0628 \u0627\u0633\u062A \xB7 \u0647\u0646\u0648\u0632 \u0642\u0627\u0646\u0648\u0646 \u0641\u0639\u0627\u0644\u06CC \u0646\u06CC\u0633\u062A" : `HAProxy \u0646\u0635\u0628/\u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A \u0631\u0648\u06CC ${serverId === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : serverId}`;
      service.className = `pill ${state2.haproxy?.active ? "up" : "warn"}`;
    }
    const choices = element5("#forwardTunnelChoices");
    if (choices) {
      const selectedTunnels = new Set(checkedValues("forward_tunnels").map((input) => input.value));
      const selectedMesh = new Set(checkedValues("forward_mesh_nodes").map((input) => input.value));
      const weights = new Map([...document.querySelectorAll("input[data-forward-weight]")].map((input) => [input.dataset.forwardWeight, input.value]));
      const addresses = new Map([...document.querySelectorAll("input[data-forward-address]")].map((input) => [input.dataset.forwardAddress, input.value]));
      const roles = new Map([...document.querySelectorAll("select[data-forward-role]")].map((select) => [select.dataset.forwardRole, select.value]));
      const algorithm = element5("#forwardForm [name=algorithm]")?.value || "leastconn";
      const failover = algorithm === "first";
      const hint = element5("#forwardAlgorithmHint");
      if (hint) hint.textContent = algorithm === "first" ? "\u062F\u0631 Failover \u062F\u0642\u06CC\u0642\u0627\u064B \u06CC\u06A9 \u0645\u0633\u06CC\u0631 \u0631\u0627 \xAB\u0627\u0635\u0644\u06CC\xBB \u0648 \u0628\u0642\u06CC\u0647 \u0631\u0627 \xAB\u067E\u0634\u062A\u06CC\u0628\u0627\u0646\xBB \u06A9\u0646. \u067E\u0634\u062A\u06CC\u0628\u0627\u0646 \u0641\u0642\u0637 \u0648\u0642\u062A\u06CC \u0645\u0633\u06CC\u0631 \u0627\u0635\u0644\u06CC \u0646\u0627\u0633\u0627\u0644\u0645 \u0628\u0627\u0634\u062F \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0627\u062A\u0635\u0627\u0644\u200C\u0647\u0627\u06CC TCP \u0642\u0637\u0639\u200C\u0634\u062F\u0647 \u0628\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u0645\u0633\u06CC\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0632 \u0627\u0628\u062A\u062F\u0627 \u0648\u0635\u0644 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F." : algorithm === "consistent" ? "\u0647\u0634 \u067E\u0627\u06CC\u062F\u0627\u0631\u060C \u0627\u062A\u0635\u0627\u0644\u200C\u0647\u0627\u06CC \u0647\u0631 IP \u0645\u0628\u062F\u0623 \u0631\u0627 \u0628\u0647 \u0645\u0642\u0635\u062F \u062B\u0627\u0628\u062A\u06CC \u0645\u06CC\u200C\u0641\u0631\u0633\u062A\u062F \u0648 \u0647\u0646\u06AF\u0627\u0645 \u0627\u0636\u0627\u0641\u0647 \u06CC\u0627 \u062D\u0630\u0641 \u0645\u0633\u06CC\u0631\u0647\u0627 \u062C\u0627\u0628\u0647\u200C\u062C\u0627\u06CC\u06CC \u0645\u0642\u0635\u062F\u0647\u0627 \u0631\u0627 \u0645\u062D\u062F\u0648\u062F \u0645\u06CC\u200C\u06A9\u0646\u062F." : algorithm === "source" ? "Source \u0628\u0631 \u0627\u0633\u0627\u0633 IP \u0645\u0628\u062F\u0623 \u0645\u0642\u0635\u062F \u062B\u0627\u0628\u062A\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u06A9\u0646\u062F\u061B \u0628\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u062A\u0639\u062F\u0627\u062F \u0645\u0642\u0635\u062F\u0647\u0627 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u062A\u0639\u062F\u0627\u062F \u0632\u06CC\u0627\u062F\u06CC \u0627\u0632 IP\u0647\u0627 \u0628\u0647 \u0645\u0642\u0635\u062F \u062F\u06CC\u06AF\u0631\u06CC \u0628\u0631\u0648\u0646\u062F." : algorithm === "random" ? "HAProxy \u062F\u0648 \u0645\u0642\u0635\u062F \u0631\u0627 \u062A\u0635\u0627\u062F\u0641\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u0627\u062A\u0635\u0627\u0644 \u0631\u0627 \u0628\u0647 \u06A9\u0645\u200C\u0628\u0627\u0631\u062A\u0631\u0634\u0627\u0646 \u0645\u06CC\u200C\u0641\u0631\u0633\u062A\u062F\u061B \u0648\u0632\u0646 \u0645\u0633\u06CC\u0631\u0647\u0627 \u0647\u0645 \u062F\u0631 \u0627\u0646\u062A\u062E\u0627\u0628 \u0627\u062B\u0631 \u062F\u0627\u0631\u062F." : algorithm === "roundrobin" ? "\u0627\u062A\u0635\u0627\u0644\u200C\u0647\u0627\u06CC \u062C\u062F\u06CC\u062F \u0628\u0647\u200C\u062A\u0631\u062A\u06CC\u0628 \u0628\u06CC\u0646 \u0645\u0642\u0635\u062F\u0647\u0627\u06CC \u0633\u0627\u0644\u0645 \u067E\u062E\u0634 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F\u061B \u0648\u0632\u0646 \u0647\u0631 \u0645\u0633\u06CC\u0631 \u0633\u0647\u0645 \u0622\u0646 \u0631\u0627 \u0645\u0634\u062E\u0635 \u0645\u06CC\u200C\u06A9\u0646\u062F." : "\u0647\u0631 \u0627\u062A\u0635\u0627\u0644 \u062C\u062F\u06CC\u062F \u0628\u0647 \u0645\u0633\u06CC\u0631\u06CC \u0628\u0627 \u06A9\u0645\u062A\u0631\u06CC\u0646 \u062A\u0639\u062F\u0627\u062F \u0627\u062A\u0635\u0627\u0644 \u0641\u0639\u0627\u0644 \u0647\u062F\u0627\u06CC\u062A \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644\u200C\u0647\u0627\u06CC \u0637\u0648\u0644\u0627\u0646\u06CC\u200C\u0645\u062F\u062A \u0645\u0646\u0627\u0633\u0628 \u0627\u0633\u062A.";
      const tunnelHtml = model.tunnelOptions(serverId).map((tunnel) => {
        const id = escapeHtml(tunnel.id);
        const role = roles.get(tunnel.id);
        const peer = model.peerAddress(tunnel, serverId);
        return `<label class="path-option"><input type="checkbox" name="forward_tunnels" value="${id}" ${selectedTunnels.has(tunnel.id) ? "checked" : ""}><b>${id}</b><span class="pill path-type">${escapeHtml(tunnelType2(tunnel))}</span><span class="path-distribution"><span class="path-priority" ${failover ? "" : "hidden"}>\u0646\u0642\u0634 <select data-forward-role="${id}"><option value="primary" ${role !== "backup" ? "selected" : ""}>\u0627\u0635\u0644\u06CC</option><option value="backup" ${role === "backup" ? "selected" : ""}>\u067E\u0634\u062A\u06CC\u0628\u0627\u0646</option></select></span><span class="path-weight-control" ${failover ? "hidden" : ""}>\u0648\u0632\u0646 <input type="number" min="1" max="256" value="${escapeHtml(weights.get(tunnel.id) || "1")}" data-forward-weight="${id}"></span></span><span class="pill path-health ${tunnel.health?.state === "up" ? "up" : tunnel.health?.state === "down" ? "down" : ""}">${escapeHtml(tunnel.health?.state || "\u0646\u0627\u0645\u0634\u062E\u0635")}</span><code>${escapeHtml(peer || "IP \u0645\u0642\u0635\u062F \u0645\u0633\u06CC\u0631 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646")}</code><input class="path-target" type="text" dir="ltr" placeholder="${model.isIpx(tunnel) ? "IP \u0645\u0642\u0635\u062F \u0627\u0632 \u0645\u0633\u06CC\u0631 \u0631\u0627\u0628\u0637 TUN/IPX" : "IP \u0645\u0642\u0635\u062F \u0645\u0633\u06CC\u0631 (\u0627\u062E\u062A\u06CC\u0627\u0631\u06CC)"}" value="${escapeHtml(addresses.get(tunnel.id) || peer)}" data-forward-address="${id}"></label>`;
      }).join("");
      const meshHtml = (state2.routedMesh?.nodes || []).filter((node) => node.id !== serverId).map((node) => {
        const key = `mesh_${node.id}`;
        const role = roles.get(key);
        return `<label class="path-option"><input type="checkbox" name="forward_mesh_nodes" value="${escapeHtml(node.id)}" ${selectedMesh.has(node.id) ? "checked" : ""}><b>${escapeHtml(node.id)}</b><span class="pill path-type">Mesh</span><span class="path-distribution"><span class="path-priority" ${failover ? "" : "hidden"}>\u0646\u0642\u0634 <select data-forward-role="${escapeHtml(key)}"><option value="primary" ${role !== "backup" ? "selected" : ""}>\u0627\u0635\u0644\u06CC</option><option value="backup" ${role === "backup" ? "selected" : ""}>\u067E\u0634\u062A\u06CC\u0628\u0627\u0646</option></select></span><span class="path-weight-control" ${failover ? "hidden" : ""}>\u0648\u0632\u0646 <input type="number" min="1" max="256" value="${escapeHtml(weights.get(key) || "1")}" data-forward-weight="${escapeHtml(key)}"></span></span><span class="pill path-health ${node.active ? "up" : "down"}">${node.active ? "route \u0641\u0639\u0627\u0644" : "route \u063A\u06CC\u0631\u0641\u0639\u0627\u0644"}</span><code>${escapeHtml(node.mesh_ip || "")}</code></label>`;
      }).join("");
      choices.innerHTML = tunnelHtml || meshHtml ? tunnelHtml + meshHtml : '<div class="empty">\u062A\u0648\u0646\u0644 \u06CC\u0627 \u06AF\u0631\u0647 Mesh \u062F\u06CC\u06AF\u0631\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.</div>';
    }
    const body = element5("#forwardRows");
    if (!body) return;
    const rows = state2.forwards.map((rule) => {
      const ruleServerId = rule.server_id || "local";
      const tunnelById = new Map(model.tunnelList(ruleServerId).map((tunnel) => [tunnel.id, tunnel]));
      const paths = (rule.backends || []).map((backend) => {
        const tunnel = tunnelById.get(backend.tunnel_id || "") || { id: backend.tunnel_id || "" };
        const mesh2 = backend.target_type === "mesh";
        const role = rule.algorithm === "first" ? backend.role === "backup" ? "\u067E\u0634\u062A\u06CC\u0628\u0627\u0646" : "\u0627\u0635\u0644\u06CC" : "";
        const label = mesh2 ? backend.node_id || "" : backend.tunnel_id || "";
        const backendType = mesh2 ? "Mesh" : tunnelType2(tunnel);
        return `<div class="forward-path-item"><div class="forward-path-head"><strong>${escapeHtml(label)}</strong><span class="pill">${escapeHtml(backendType)}</span>${role ? `<span class="pill path-role">${role}</span>` : ""}${model.pathBadge(rule, backend)}</div><code class="forward-path-address">${escapeHtml(backend.address || "")}:${escapeHtml(rule.backend_port)}</code></div>`;
      }).join("");
      const algorithm = rule.algorithm === "first" ? "Failover \xB7 \u0627\u0635\u0644\u06CC \u0648 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646" : rule.algorithm === "leastconn" ? "\u06A9\u0645\u062A\u0631\u06CC\u0646 \u0627\u062A\u0635\u0627\u0644" : rule.algorithm === "roundrobin" ? "\u0686\u0631\u062E\u0634\u06CC" : rule.algorithm === "source" ? "\u062B\u0628\u0627\u062A \u0628\u0631 \u0627\u0633\u0627\u0633 IP \u0645\u0628\u062F\u0623" : rule.algorithm === "consistent" ? "\u0647\u0634 \u067E\u0627\u06CC\u062F\u0627\u0631 IP \u0645\u0628\u062F\u0623" : rule.algorithm === "random" ? "\u062A\u0635\u0627\u062F\u0641\u06CC \xB7 \u062F\u0648 \u0627\u0646\u062A\u062E\u0627\u0628" : rule.algorithm || "";
      const serverLabel = ruleServerId === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : ruleServerId;
      return `<tr class="forward-rule-row"><td class="code"><strong>${escapeHtml(rule.id)}</strong><br><small>${escapeHtml(serverLabel)}</small>${rule.enabled === false ? '<br><span class="pill warn">\u063A\u06CC\u0631\u0641\u0639\u0627\u0644</span>' : ""}</td><td class="code">${escapeHtml(rule.listen_ip)}:${escapeHtml(rule.listen_port)}</td><td class="forward-paths-cell"><div class="forward-backend-grid">${paths}</div></td><td><span class="pill algorithm-pill">${escapeHtml(algorithm)}</span></td><td><div class="forward-actions"><button class="ghost" data-forward-edit="${escapeHtml(rule.id)}">\u0648\u06CC\u0631\u0627\u06CC\u0634</button><button class="danger" data-forward-delete="${escapeHtml(rule.id)}" data-forward-server="${escapeHtml(ruleServerId)}">\u062D\u0630\u0641</button></div></td></tr>`;
    }).join("");
    body.innerHTML = rows || '<tr><td colspan="6" class="empty">\u0647\u0646\u0648\u0632 \u0642\u0627\u0646\u0648\u0646 \u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F\u06CC \u0646\u0633\u0627\u062E\u062A\u0647\u200C\u0627\u06CC.</td></tr>';
    for (const row of body.rows) {
      if (row.cells.length < 3) continue;
      const id = row.cells[0].querySelector("strong")?.textContent;
      const rule = state2.forwards.find((item) => item.id === id);
      const cell = row.insertCell(4);
      cell.className = "traffic-cell";
      cell.innerHTML = transferTrafficCell(rule?.traffic, "\u2193 \u0627\u0632 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646", "\u2191 \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646");
    }
  }
  function resetForwardForm() {
    const form = element5("#forwardForm");
    const server = element5("#forwardServer");
    if (!form || !server) return;
    const serverId = server.value;
    editingForward = null;
    form.reset();
    server.disabled = false;
    server.value = serverId;
    form.elements.namedItem("listen_ip").value = "";
    form.elements.namedItem("id").readOnly = false;
    const submit = element5("#forwardSubmit");
    const cancel = element5("#forwardCancel");
    const message = element5("#forwardMessage");
    if (submit) submit.textContent = "\u0633\u0627\u062E\u062A \u0648 \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC";
    if (cancel) cancel.hidden = true;
    if (message) message.textContent = "";
    renderForwards2();
    renderProxyLines2();
  }
  function editForward(id) {
    const rule = state2.forwards.find((item) => item.id === id);
    const form = element5("#forwardForm");
    const server = element5("#forwardServer");
    if (!rule || !form || !server) return;
    editingForward = { id: rule.id, server_id: rule.server_id || "local" };
    server.value = editingForward.server_id;
    server.disabled = true;
    renderForwards2();
    const setValue = (name, value) => {
      const field = form.elements.namedItem(name);
      if (field) field.value = value;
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
      const weight = element5(`[data-forward-weight="${CSS.escape(key)}"]`);
      const role = element5(`[data-forward-role="${CSS.escape(key)}"]`);
      const address = element5(`[data-forward-address="${CSS.escape(key)}"]`);
      if (weight) weight.value = String(backend?.weight || 1);
      if (role) role.value = backend?.role || "primary";
      if (address) address.value = backend?.address || "";
    }
    for (const input of document.querySelectorAll('input[name="forward_mesh_nodes"]')) {
      const backend = rule.backends.find((item) => item.target_type === "mesh" && item.node_id === input.value);
      input.checked = Boolean(backend);
      const key = `mesh_${input.value}`;
      const weight = element5(`[data-forward-weight="${CSS.escape(key)}"]`);
      const role = element5(`[data-forward-role="${CSS.escape(key)}"]`);
      if (weight) weight.value = String(backend?.weight || 1);
      if (role) role.value = backend?.role || "primary";
    }
    const submit = element5("#forwardSubmit");
    const cancel = element5("#forwardCancel");
    const message = element5("#forwardMessage");
    if (submit) submit.textContent = "\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644";
    if (cancel) cancel.hidden = false;
    if (message) message.textContent = "";
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  element5("#forwardForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const tunnelBackends = checkedValues("forward_tunnels").map((input) => {
      const key = input.value;
      return {
        tunnel_id: key,
        weight: Number(element5(`[data-forward-weight="${CSS.escape(key)}"]`)?.value) || 1,
        address: element5(`[data-forward-address="${CSS.escape(key)}"]`)?.value.trim() || void 0,
        role: element5(`[data-forward-role="${CSS.escape(key)}"]`)?.value || "primary"
      };
    });
    const meshBackends = checkedValues("forward_mesh_nodes").map((input) => {
      const key = `mesh_${input.value}`;
      const node = state2.routedMesh?.nodes?.find((item) => item.id === input.value);
      return {
        target_type: "mesh",
        node_id: input.value,
        address: node?.mesh_ip,
        weight: Number(element5(`[data-forward-weight="${CSS.escape(key)}"]`)?.value) || 1,
        role: element5(`[data-forward-role="${CSS.escape(key)}"]`)?.value || "primary"
      };
    });
    const backends = [...tunnelBackends, ...meshBackends];
    const message = element5("#forwardMessage");
    const button = element5("#forwardSubmit");
    if (!message || !button) return;
    if (!backends.length) {
      message.textContent = "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0645\u0633\u06CC\u0631 \u062A\u0648\u0646\u0644\u06CC \u06CC\u0627 Mesh \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
      return;
    }
    const server = element5("#forwardServer");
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
    button.disabled = true;
    message.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0648 \u0627\u0639\u0645\u0627\u0644 HAProxy \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647\u2026";
    try {
      await api2("/api/v1/forwards", { method: "POST", body: JSON.stringify(data) });
      resetForwardForm();
      await refreshAll2();
    } catch (error) {
      message.textContent = messageFrom6(error);
    } finally {
      button.disabled = false;
    }
  });
  element5("#forwardForm [name=algorithm]")?.addEventListener("change", renderForwards2);
  element5("#forwardCancel")?.addEventListener("click", resetForwardForm);
  element5("#forwardRefresh")?.addEventListener("click", () => {
    void refreshAll2();
  });
  element5("#forwardServer")?.addEventListener("change", () => {
    renderForwards2();
    void refreshAll2();
  });
  element5("#forwardRows")?.addEventListener("click", async (event) => {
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
      await refreshAll2();
    } catch (error) {
      window.alert(messageFrom6(error));
    }
  });
  return { renderForwards: renderForwards2, resetForwardForm };
}

// web/src/panel/accounts.ts
function element6(selector) {
  return document.querySelector(selector);
}
function messageFrom7(error) {
  return error instanceof Error ? error.message : String(error);
}
function createAccountsFeature(api2, state2) {
  async function loadAccounts2() {
    const rows = element6("#accountRows");
    if (!rows) return;
    try {
      const result = await api2("/api/v1/admin/accounts", { method: "POST", body: JSON.stringify({ action: "list" }) });
      rows.innerHTML = (result.items || []).map((account) => {
        const name = escapeHtml(account.name);
        const role = escapeHtml(account.role);
        const resetMfa = account.name !== state2.username ? `<button class="ghost" data-reset-mfa="${name}">\u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC MFA</button> ` : "";
        const mfa = account.totp_enabled ? '<span class="pill up">MFA \u0641\u0639\u0627\u0644</span>' : '<span class="pill warn">MFA \u062E\u0627\u0645\u0648\u0634</span>';
        return `<div class="row" style="padding:9px;border-bottom:1px solid var(--line)"><span>${name} <span class="pill">${role}</span> ${mfa}</span><span>${resetMfa}<button class="ghost" data-password="${name}">\u062A\u063A\u06CC\u06CC\u0631 \u06AF\u0630\u0631\u0648\u0627\u0698\u0647</button> <button class="danger" data-revoke="${name}">\u0644\u063A\u0648 \u062F\u0633\u062A\u0631\u0633\u06CC</button></span></div>`;
      }).join("") || "\u06A9\u0627\u0631\u0628\u0631\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647";
    } catch (error) {
      rows.textContent = messageFrom7(error);
    }
  }
  element6("#accountForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const message = element6("#accountMessage");
    try {
      await api2("/api/v1/admin/accounts", { method: "POST", body: JSON.stringify({ ...data, action: "create" }) });
      if (message) message.textContent = "\u06A9\u0627\u0631\u0628\u0631 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F.";
      form.reset();
      await loadAccounts2();
    } catch (error) {
      if (message) message.textContent = messageFrom7(error);
    }
  });
  element6("#accountRows")?.addEventListener("click", async (event) => {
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

// web/src/panel/proxy-features.ts
function element7(selector) {
  return document.querySelector(selector);
}
function messageFrom8(error) {
  return error instanceof Error ? error.message : String(error);
}
function createProxyFeatures(api2, refreshAll2) {
  element7("#proxyLineRefresh")?.addEventListener("click", () => {
    void refreshAll2();
  });
  element7("#proxyForwardRefresh")?.addEventListener("click", () => {
    void refreshAll2();
  });
  element7("#proxyForwardServer")?.addEventListener("change", () => {
    void refreshAll2();
  });
  element7("#proxyLineForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const id = String(form.elements.namedItem("id").value).trim();
    const link = String(form.elements.namedItem("link").value).trim();
    const button = element7("#proxyLineSubmit");
    const message = element7("#proxyLineMessage");
    if (!link || !button || !message) return;
    button.disabled = true;
    form.elements.namedItem("link").value = "";
    message.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0644\u06CC\u0646\u06A9 \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC Xray \u0645\u0631\u06A9\u0632\u06CC\u2026";
    try {
      await api2("/api/v1/proxy-lines", { method: "POST", body: JSON.stringify({ action: "create", id, link }) });
      form.reset();
      message.textContent = "\u062E\u0637 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F \u0648 Xray \u0645\u0631\u06A9\u0632\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.";
      await refreshAll2();
    } catch (error) {
      message.textContent = messageFrom8(error);
      await refreshAll2();
    } finally {
      button.disabled = false;
    }
  });
  element7("#proxyLineRows")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest("[data-proxy-line-delete]");
    if (!button) return;
    const id = button.dataset.proxyLineDelete || "";
    if (!window.confirm(`\u062E\u0637 ${id} \u062D\u0630\u0641 \u0634\u0648\u062F\u061F`)) return;
    try {
      await api2("/api/v1/proxy-lines", { method: "POST", body: JSON.stringify({ action: "delete", id }) });
      await refreshAll2();
    } catch (error) {
      window.alert(messageFrom8(error));
    }
  });
  element7("#proxyForwardForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    const payload = { ...data, action: "create", listen_port: Number(data.listen_port), target_port: Number(data.target_port) };
    const button = element7("#proxyForwardSubmit");
    const message = element7("#proxyForwardMessage");
    if (!button || !message) return;
    button.disabled = true;
    message.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0648 \u0627\u0639\u0645\u0627\u0644 Xray \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0634\u0646\u0648\u062F\u2026";
    try {
      await api2("/api/v1/proxy-forwards", { method: "POST", body: JSON.stringify(payload) });
      form.reset();
      form.elements.namedItem("listen_ip").value = "0.0.0.0";
      message.textContent = "\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0633\u0627\u062E\u062A\u0647 \u0648 Xray \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0634\u062F.";
      await refreshAll2();
    } catch (error) {
      message.textContent = messageFrom8(error);
      await refreshAll2();
    } finally {
      button.disabled = false;
    }
  });
  for (const form of [element7("#serverForm"), element7("#serverEditForm")]) {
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
  element7("#proxyForwardRows")?.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest("[data-proxy-forward-delete]");
    if (!button) return;
    const id = button.dataset.proxyForwardDelete || "";
    const serverId = button.dataset.server || "";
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
function element8(selector) {
  return document.querySelector(selector);
}
function messageFrom9(error) {
  return error instanceof Error ? error.message : String(error);
}
function createServerUpdates({ state: state2, api: api2, panelVersion: panelVersion2, refreshAll: refreshAll2 }) {
  async function runServerUpdate2(id, button) {
    const desired = panelVersion2();
    const idleLabel = button.dataset.idleLabel || `\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0628\u0647 ${desired}`;
    state2.serverUpdateProgress[id] = { label: "\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628 \u0648 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0627\u0633\u0644\u06CC\u0648\u2026", idleLabel, phase: "running" };
    const selector = `#serverRows [data-server-action="install"][data-id="${CSS.escape(id)}"]`;
    const findButton = () => element8(selector);
    const paintProgress = (text, done = false) => {
      state2.serverUpdateProgress[id] = { label: text, idleLabel, phase: done ? "done" : "running", succeeded: done ? text === "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0627\u0645\u0644 \u0634\u062F" : void 0 };
      const current = findButton() || button;
      current.disabled = true;
      current.classList.toggle("is-running", !done);
      const fill = current.querySelector(".server-install-fill");
      const label = current.querySelector(".server-install-label");
      if (fill) fill.style.width = done ? "100%" : "34%";
      if (label) label.textContent = text;
    };
    paintProgress("\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628 \u0648 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0627\u0633\u0644\u06CC\u0648\u2026");
    let result = null;
    let error = "";
    try {
      result = await api2(`/api/v1/servers/${encodeURIComponent(id)}/install`, { method: "POST", body: "{}" });
    } catch (reason) {
      error = messageFrom9(reason) || "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635";
    }
    paintProgress("\u062F\u0631 \u062D\u0627\u0644 \u062A\u0623\u06CC\u06CC\u062F \u0646\u062A\u06CC\u062C\u0647\u0654 \u0646\u0635\u0628\u2026");
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        await refreshAll2();
      } catch {
      }
      const currentVersion = state2.serverStatus.find((item) => item.id === id)?.app_version;
      if (currentVersion === desired || attempt === 7) break;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    const status = state2.serverStatus.find((item) => item.id === id);
    const verifiedVersion = result?.ok === true ? result.app_version : void 0;
    if (status && verifiedVersion) status.app_version = verifiedVersion;
    const installed = status?.app_version || verifiedVersion || "\u0646\u0627\u0645\u0634\u062E\u0635";
    const upToDate = installed === desired;
    const succeeded = !error && result?.ok === true && verifiedVersion === desired && upToDate;
    const details = error || result?.output || "";
    paintProgress(succeeded ? "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0627\u0645\u0644 \u0634\u062F" : "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F", true);
    const finalButton = findButton() || button;
    const finalFill = finalButton.querySelector(".server-install-fill");
    if (finalFill) finalFill.style.background = succeeded ? "linear-gradient(90deg,#087f78,#20b89f)" : "linear-gradient(90deg,#a83d44,#e35c64)";
    await new Promise((resolve) => setTimeout(resolve, 450));
    if (succeeded) {
      showServerUpdateDialog2({ title: "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0627\u0646\u062C\u0627\u0645 \u0634\u062F", subtitle: `${id} \xB7 avatun ${desired}`, body: `\u0646\u0635\u0628\u200C\u06A9\u0646\u0646\u062F\u0647 \u0628\u062F\u0648\u0646 \u062E\u0637\u0627 \u062A\u0645\u0627\u0645 \u0634\u062F \u0648 \u0646\u0633\u062E\u0647\u0654 ${desired} \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F.` });
    } else if (error || result?.ok === false) {
      const versionNote = upToDate ? `\u0634\u0645\u0627\u0631\u0647\u0654 \u0646\u0633\u062E\u0647 \u0627\u0632 \u0642\u0628\u0644 ${desired} \u0628\u0648\u062F\u060C \u0627\u0645\u0627 \u0627\u06CC\u0646 \u0628\u0647\u200C\u062A\u0646\u0647\u0627\u06CC\u06CC \u0645\u0648\u0641\u0642\u06CC\u062A \u0646\u0635\u0628 \u0648\u0627\u0628\u0633\u062A\u06AF\u06CC\u200C\u0647\u0627 \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F.` : `\u0646\u0633\u062E\u0647\u0654 \u06AF\u0632\u0627\u0631\u0634\u200C\u0634\u062F\u0647 ${installed} \u0627\u0633\u062A \u0648 \u0646\u0633\u062E\u0647\u0654 \u0645\u0648\u0631\u062F \u0627\u0646\u062A\u0638\u0627\u0631 ${desired} \u0645\u06CC\u200C\u0628\u0627\u0634\u062F.`;
      showServerUpdateDialog2({ title: "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F", subtitle: `${id} \xB7 \u0646\u0635\u0628 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F`, body: `\u0646\u0635\u0628\u200C\u06A9\u0646\u0646\u062F\u0647 \u0628\u0627 \u062E\u0637\u0627 \u0645\u062A\u0648\u0642\u0641 \u0634\u062F. ${versionNote} \u062C\u0632\u0626\u06CC\u0627\u062A \u062E\u0637\u0627 \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646 \u0648 \u067E\u0633 \u0627\u0632 \u0631\u0641\u0639 \u0622\u0646 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646.`, details, retryId: id });
    } else {
      showServerUpdateDialog2({ title: "\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F", subtitle: `${id} \xB7 \u0646\u0633\u062E\u0647\u0654 \u0641\u0639\u0644\u06CC ${installed}`, body: "\u0646\u0635\u0628\u200C\u06A9\u0646\u0646\u062F\u0647 \u067E\u0627\u06CC\u0627\u0646 \u06CC\u0627\u0641\u062A\u060C \u0627\u0645\u0627 \u0646\u0633\u062E\u0647\u0654 \u0645\u0648\u0631\u062F \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F. \u0627\u062A\u0635\u0627\u0644 SSH \u0648 \u0633\u0631\u0648\u06CC\u0633 \u067E\u0646\u0644 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646 \u0648 \u0633\u067E\u0633 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0631\u0627 \u0628\u0632\u0646.", details, retryId: id });
    }
    const resetButton = findButton() || button;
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
    const dialog = element8("#serverUpdateDialog");
    const titleElement = element8("#serverUpdateTitle");
    const subtitleElement = element8("#serverUpdateSubtitle");
    const bodyElement = element8("#serverUpdateBody");
    const detailsElement = element8("#serverUpdateDetails");
    const log = element8("#serverUpdateLog");
    const retry = element8("#serverUpdateRetry");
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
      const button = element8(`#serverRows [data-server-action="install"][data-id="${CSS.escape(id)}"]`);
      if (button) void runServerUpdate2(id, button);
    };
    if (!dialog.open) dialog.showModal();
  }
  element8("#serverUpdateClose")?.addEventListener("click", () => element8("#serverUpdateDialog")?.close());
  element8("#serverUpdateDialog")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  return { runServerUpdate: runServerUpdate2, showServerUpdateDialog: showServerUpdateDialog2 };
}

// web/src/panel/tunnel-actions.ts
function messageFrom10(error) {
  return error instanceof Error ? error.message : String(error);
}
function uniqueEndpoints(tunnels, id) {
  return [...new Map(tunnels.filter((tunnel) => tunnel.id === id).map((tunnel) => [String(tunnel.server_id || "local"), tunnel])).values()];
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
        const path = serverId === "local" ? `/api/v1/tunnels/${encodeURIComponent(id)}/logs` : `/api/v1/servers/${encodeURIComponent(serverId)}/tunnels/${encodeURIComponent(id)}/logs`;
        const result = await api2(path);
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
    const button = target?.closest("[data-tunnel-speedtest]");
    if (!button) return;
    c…34183 tokens truncated…e ? "online" : state.serverStatus.find((item) => item.id === node.id)?.reachable === false ? "offline" : "unknown", title = (node.name || node.id).length > 25 ? (node.name || node.id).slice(0, 23) + "\u2026" : node.name || node.id, meshIp = state.routedMesh?.nodes?.find((item) => item.id === node.id)?.mesh_ip || "", selected = selectedMeshNode === node.id, layout = meshNodeLayout(kind), labelY = layout.labelY;
    body += `<g class="mesh-node-card-wrap ${selected ? "selected" : ""}" data-mesh-drag="${escapeHtml(node.id)}" data-node="${escapeHtml(node.id)}" tabindex="0" role="button" aria-label="\u0627\u0646\u062A\u062E\u0627\u0628 ${escapeHtml(node.name)} ${escapeHtml(node.host)}"><title>${escapeHtml(node.name)} \xB7 ${escapeHtml(node.host || "")}</title><g transform="translate(${point.x} ${point.y})"><rect x="-88" y="-112" width="176" height="192" fill="transparent" pointer-events="all"/><g transform="translate(0 -56) scale(.5)">${meshServerArt(kind)}</g><circle class="mesh-node-status ${status}" cx="67" cy="-102" r="5"/><text class="mesh-node-label" x="0" y="9">${escapeHtml(title)}</text><text class="mesh-node-host" x="0" y="28">${escapeHtml(node.host || "")}</text>${meshIp ? `<text class="mesh-node-meship" x="0" y="45">Mesh \xB7 ${escapeHtml(meshIp)}</text>` : ""}<text class="mesh-node-meta" x="0" y="${meshIp ? 62 : 47}">${meshPairGroups.filter((group) => group.a === node.id || group.b === node.id).length} \u0627\u0631\u062A\u0628\u0627\u0637 \xB7 ${local ? "\u067E\u0646\u0644 \u0641\u0639\u0627\u0644" : status === "online" ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : status === "offline" ? "\u0642\u0637\u0639" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u06CC\u0634"}</text></g></g>`;
  }
  if (!visibleGroups.length && !visible.size) body += `<text class="mesh-empty-label" x="${cx}" y="${cy}">\u0633\u0631\u0648\u0631\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.</text>`;
  else if (!visibleGroups.length) body += `<text class="mesh-empty-label" x="${cx}" y="${cy}">\u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631\u0647\u0627 \u0627\u0631\u062A\u0628\u0627\u0637\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</text>`;
  svg.dataset.width = String(W);
  svg.dataset.height = String(H);
  svg.setAttribute("viewBox", meshZoomViewBox(W, H));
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
  const endpoints = state.tunnels.filter((tunnel) => tunnel.id === id), states = endpoints.map((tunnel) => tunnel.health?.state || "unknown"), upCount = states.filter((value) => value === "up").length, downCount = states.filter((value) => value === "down" || value === "error").length, status = upCount === states.length && states.length ? "up" : upCount && downCount ? "partial" : upCount ? "warn" : downCount === states.length && states.length ? "down" : "unknown", statusText = status === "up" ? "\u0628\u0631\u0642\u0631\u0627\u0631" : status === "partial" ? "\u0646\u0627\u0642\u0635" : status === "warn" ? "\u06CC\u06A9\u200C\u0637\u0631\u0641\u0647" : status === "down" ? "\u0642\u0637\u0639" : "\u0646\u0627\u0645\u0634\u062E\u0635", pings = endpoints.map((tunnel) => Number(tunnel.health?.rtt_ms)).filter(Number.isFinite), local = endpoints.find((tunnel) => String(tunnel.server_id || "local") === "local") || endpoints[0], remote = endpoints.find((tunnel) => String(tunnel.server_id || "local") !== "local") || endpoints[1], localIp = tunnelEndpointIp(local) || local?.health?.interface_local_ip || "\u2014", remoteIp = String(local?.metadata?.tun_remote || "").split("/")[0] || tunnelEndpointIp(remote) || local?.health?.interface_peer_ip || local?.health?.tun_peer_ip || "\u2014", type = [...new Set(endpoints.map(tunnelType))].join(" + "), peerAction = pairKey ? `<button type="button" class="mesh-detail-peer" data-mesh-select-pair="${escapeHtml(pairKey)}">${escapeHtml(peerName || id)}</button>` : `<strong>${escapeHtml(peerName || id)}</strong>`;
  return `<article class="mesh-detail-tunnel"><div>${peerAction}<small>${escapeHtml(type)} \xB7 \u067E\u06CC\u0646\u06AF ${pings.length ? Math.max(...pings).toFixed(1) + " ms" : "\u2014"}</small></div><span class="pill ${status === "up" ? "up" : status === "down" ? "down" : status === "partial" ? "warn" : ""} mesh-detail-status">${statusText}</span><code>${escapeHtml(localIp)} \u21C4 ${escapeHtml(remoteIp)}</code>${meshTunnelOperation(id)}</article>`;
}
function renderMeshInspector() {
  const box = $("#meshInspector"), selectedGroup = meshPairGroups.find((group) => group.key === selectedMeshPair);
  if (selectedMeshPair && !selectedGroup) selectedMeshPair = null;
  if (selectedGroup && !selectedMeshNode) {
    const a = state.servers.find((server) => server.id === selectedGroup.a), b = state.servers.find((server) => server.id === selectedGroup.b), name = (id) => id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : state.servers.find((server) => server.id === id)?.name || id, displayTypes = [...new Set(selectedGroup.tunnelIds.flatMap((id) => state.tunnels.filter((tunnel) => tunnel.id === id).map(tunnelType)).concat(selectedGroup.meshLinks.map(() => "IPsec/BGP Mesh")))], items = selectedGroup.tunnelIds.map((id) => renderMeshTunnelDetail(id, id, null)).join(""), routes = selectedGroup.meshLinks.map((link) => `<article class="mesh-detail-tunnel"><div><strong>IPsec/BGP Mesh</strong><small>\u0644\u06CC\u0646\u06A9 \u0634\u0628\u06A9\u0647\u0654 \u0628\u06CC\u0646 \u062F\u0648 \u0633\u0631\u0648\u0631</small></div><span class="pill ${link.active ? "up" : "down"} mesh-detail-status">${link.active ? "\u0628\u0631\u0642\u0631\u0627\u0631" : "\u0642\u0637\u0639"}</span><code>${escapeHtml(link.locals?.[selectedGroup.a] || a?.mesh_ip || "\u2014")} \u21C4 ${escapeHtml(link.locals?.[selectedGroup.b] || b?.mesh_ip || "\u2014")}</code></article>`).join(""), up = selectedGroup.up;
    box.className = "mesh-inspector";
    box.innerHTML = `<div class="mesh-inspector-title"><small>\u0627\u0631\u062A\u0628\u0627\u0637 \u06AF\u0631\u0648\u0647\u200C\u0628\u0646\u062F\u06CC\u200C\u0634\u062F\u0647</small><strong>${escapeHtml(name(selectedGroup.a))} \u2194 ${escapeHtml(name(selectedGroup.b))}</strong><div class="mesh-inspector-types">${displayTypes.map((type) => `<span class="mesh-type-chip">${escapeHtml(type)}</span>`).join("") || '<span class="mesh-type-chip">\u0628\u062F\u0648\u0646 \u0646\u0648\u0639 \u062A\u0648\u0646\u0644</span>'}</div></div><div class="mesh-inspector-summary"><b>${selectedGroup.count} \u062A\u0648\u0646\u0644 \xB7 ${up} \u0628\u0631\u0642\u0631\u0627\u0631</b><span>${selectedGroup.count - up} \u0642\u0637\u0639 \u06CC\u0627 \u0646\u0627\u0645\u0634\u062E\u0635</span></div><div class="mesh-detail-list">${items}${routes}</div>`;
  } else if (selectedMeshNode) {
    const local = selectedMeshNode === "local", server = state.servers.find((item) => item.id === selectedMeshNode), status = state.serverStatus.find((item) => item.id === selectedMeshNode), meshNode = state.routedMesh?.nodes?.find((item) => item.id === selectedMeshNode), name = local ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : server?.name || server?.id || selectedMeshNode, host = local ? $("#panelHost").value.trim() || "\u0633\u0631\u0648\u0631 \u067E\u0646\u0644" : server?.host || "\u0622\u062F\u0631\u0633 \u062B\u0628\u062A\u200C\u0646\u0634\u062F\u0647", groups = meshPairGroups.filter((group) => group.a === selectedMeshNode || group.b === selectedMeshNode), tunnelRows = groups.flatMap((group) => group.tunnelIds.map((id) => ({ id, group }))).map(({ id, group }) => renderMeshTunnelDetail(id, `${group.a === selectedMeshNode ? state.servers.find((item) => item.id === group.b)?.name || group.b : state.servers.find((item) => item.id === group.a)?.name || group.a}`, group.key)).join(""), routeRows = groups.flatMap((group) => group.meshLinks.map((link) => {
      const peer = group.a === selectedMeshNode ? group.b : group.a, ip = link.locals?.[selectedMeshNode] || meshNode?.mesh_ip || "\u2014", peerIp = link.locals?.[peer] || "\u2014";
      return `<article class="mesh-detail-tunnel"><div><button type="button" class="mesh-detail-peer" data-mesh-select-pair="${escapeHtml(group.key)}">${escapeHtml(state.servers.find((item) => item.id === peer)?.name || peer)}</button><small>IPsec/BGP Mesh \xB7 ping \u2014</small></div><span class="pill ${link.active ? "up" : "down"} mesh-detail-status">${link.active ? "\u0628\u0631\u0642\u0631\u0627\u0631" : "\u0642\u0637\u0639"}</span><code>${escapeHtml(ip)} \u21C4 ${escapeHtml(peerIp)}</code></article>`;
    })).join(""), up = groups.reduce((total2, group) => total2 + group.up, 0), total = groups.reduce((total2, group) => total2 + group.count, 0), reachable = local ? "\u067E\u0646\u0644 \u0641\u0639\u0627\u0644" : status?.reachable === true ? "SSH \u0645\u062A\u0635\u0644" : status?.reachable === false ? "SSH \u0642\u0637\u0639" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u06CC\u0634";
    box.className = "mesh-inspector";
    box.innerHTML = `<div class="mesh-inspector-title"><small>\u0633\u0631\u0648\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647</small><strong>${escapeHtml(name)}</strong><code dir="ltr">${escapeHtml(host)}</code></div><div class="mesh-inspector-summary"><b>${escapeHtml(reachable)}</b><span>${groups.length} \u0647\u0645\u0633\u0627\u06CC\u0647 \xB7 ${total} \u062A\u0648\u0646\u0644</span></div>${meshNode ? `<div class="mesh-inspector-summary"><small>IP Mesh</small><b dir="ltr">${escapeHtml(meshNode.mesh_ip)}</b><span>${meshNode.active ? "\u0645\u0633\u06CC\u0631\u0647\u0627 \u0641\u0639\u0627\u0644" : "\u0645\u0633\u06CC\u0631\u0647\u0627 \u0642\u0637\u0639"} \xB7 ${meshNode.routes} \u0645\u0633\u06CC\u0631</span></div>` : ""}<div class="mesh-inspector-summary"><span>${up} \u0628\u0631\u0642\u0631\u0627\u0631 \xB7 ${Math.max(0, total - up)} \u0642\u0637\u0639 \u06CC\u0627 \u0646\u0627\u0645\u0634\u062E\u0635</span></div><div class="mesh-detail-list">${tunnelRows}${routeRows || ""}</div>`;
  } else {
    box.className = "mesh-inspector empty";
    box.innerHTML = '<span class="mesh-inspector-icon">\u2316</span><div class="mesh-inspector-copy"><small>\u062C\u0632\u0626\u06CC\u0627\u062A \u0634\u0628\u06A9\u0647</small><b>\u06CC\u06A9 \u0633\u0631\u0648\u0631 \u06CC\u0627 \u062E\u0637 \u0627\u0631\u062A\u0628\u0627\u0637\u06CC \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646</b><span>\u0641\u0647\u0631\u0633\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627\u060C \u0646\u0648\u0639\u060C \u067E\u06CC\u0646\u06AF\u060C \u0648\u0636\u0639\u06CC\u062A \u0648 \u0639\u0645\u0644\u06CC\u0627\u062A \u062F\u0631 \u0627\u06CC\u0646 \u0628\u062E\u0634 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.</span></div>';
    return;
  }
  if (!["admin", "operator"].includes(state.role)) return;
  const button = document.createElement("button");
  button.className = "ghost mesh-connect" + (wireSource ? " connect-active" : "");
  button.textContent = wireSource ? "\u0644\u063A\u0648 \u0633\u06CC\u0645\u200C\u06A9\u0634\u06CC" : "\u0633\u06CC\u0645\u200C\u06A9\u0634\u06CC \u0627\u0632 \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631";
  button.onclick = () => {
    wireSource = wireSource ? null : selectedMeshNode;
    renderMeshInspector();
  };
  if (selectedMeshNode) box.append(button);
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
  document.querySelectorAll("[data-mesh-view]").forEach((button) => {
    const active = button.dataset.meshView === view;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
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
  const node = target.closest("[data-mesh-select-node]");
  if (node?.dataset.meshSelectNode) {
    selectMeshNode(node.dataset.meshSelectNode);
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
  const node = target.closest("[data-node]");
  if (node?.dataset.node && ["Enter", " "].includes(event.key)) {
    event.preventDefault();
    selectMeshNode(node.dataset.node);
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
  const node = event.target instanceof Element ? event.target.closest("[data-mesh-drag]") : null;
  if (!node || state.sharedMeshView || event.button !== 0 || !["admin", "operator"].includes(state.role)) return;
  const matrix = mesh.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const id = node.dataset.meshDrag;
  if (!id) return;
  const current = meshPositions[id] || { x: 0, y: 0 };
  meshDrag = { id, node, registered: node.hasAttribute("data-node"), startX: point.x, startY: point.y, x: current.x, y: current.y, moved: false };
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
    localStorage.setItem(mesh3dKey, String(mesh3d));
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
  const button = $("#measureAllMtu"), message = $("#mtuBatchMessage");
  if (!button || button.disabled) return;
  const groups = /* @__PURE__ */ new Map();
  for (const t of state.tunnels) {
    const list = groups.get(t.id) || [];
    list.push(t);
    groups.set(t.id, list);
  }
  if (!groups.size) {
    message.textContent = "\u062A\u0648\u0646\u0644\u06CC \u0628\u0631\u0627\u06CC \u0633\u0646\u062C\u0634 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.";
    return;
  }
  button.disabled = true;
  const results = [];
  let index = 0;
  try {
    for (const [id, endpoints] of groups) {
      index++;
      message.textContent = `\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 \u0645\u0633\u06CC\u0631 \u0648 \u0627\u0639\u0645\u0627\u0644 MTU \u062A\u0648\u0646\u0644 ${id} \xB7 ${index} \u0627\u0632 ${groups.size} \xB7 \u0633\u0642\u0641 \u06F1\u06F4\u06F0\u06F0`;
      try {
        const result = await measureAndApplyTunnelMtu(id, endpoints);
        results.push({ id, ok: true, mtu: result.mtu });
      } catch (error) {
        results.push({ id, ok: false, error: errorMessage(error) || "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635" });
      }
      message.textContent = `\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 \u0645\u0633\u06CC\u0631 \u0648 \u0627\u0639\u0645\u0627\u0644 MTU \u062A\u0648\u0646\u0644 ${id} \xB7 ${index} \u0627\u0632 ${groups.size}
${results.filter((x) => x.ok).length} \u0645\u0648\u0641\u0642 \xB7 ${results.filter((x) => !x.ok).length} \u0646\u0627\u0645\u0648\u0641\u0642`;
    }
  } finally {
    button.disabled = false;
    message.textContent = `\u067E\u0627\u06CC\u0627\u0646 \u0633\u0646\u062C\u0634 MTU \u0647\u0645\u0647\u0654 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \xB7 ${results.filter((x) => x.ok).length} \u0645\u0648\u0641\u0642 \xB7 ${results.filter((x) => !x.ok).length} \u0646\u0627\u0645\u0648\u0641\u0642
${results.map((x) => x.ok ? `\u2713 ${x.id}: MTU ${x.mtu} \u0631\u0648\u06CC \u062F\u0648 \u0633\u0645\u062A \u0627\u0639\u0645\u0627\u0644 \u0634\u062F` : `\u2717 ${x.id}: ${x.error}`).join("\n")}`;
    await refreshAll();
  }
}
$("#measureAllMtu").addEventListener("click", measureAllTunnelMtus);
var renderTunnelRows = () => {
  const groups = /* @__PURE__ */ new Map();
  for (const t of state.tunnels) {
    const a = groups.get(t.id) || [];
    a.push(t);
    groups.set(t.id, a);
  }
  const html = [...groups].map(([id, all]) => {
    const local = all.find((t) => String(t.server_id || "local") === "local") || all[0];
    if (!local) return "";
    const remote = all.find((t) => t !== local), server = remote && state.servers.find((x) => x.id === remote.server_id), src = local.server_id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : state.servers.find((x) => x.id === local.server_id)?.id || local.server_id, dst = server?.id || remote?.server_id || local.metadata?.outer_peer || local.metadata?.peer || "\u0645\u0642\u0635\u062F \u0646\u0627\u0645\u0634\u062E\u0635", hosts = [local.metadata?.outer_local, server?.host || remote?.metadata?.outer_local || local.metadata?.outer_peer].filter(Boolean), ips = [tunnelEndpointIp(local), tunnelEndpointIp(remote) || local.health?.interface_peer_ip || local.health?.tun_peer_ip].filter(Boolean).join(" \u21C4 ") || "\u2014", mtu = all.map((t) => t.metadata?.mtu || t.metadata?.tun_mtu || t.mtu).find((v) => Number(v) > 0) || "\u2014", type = [...new Set(all.map(tunnelType))].join(" + "), isUp = all.some((t) => t.health?.state === "up"), active = all.every((t) => t.live?.active !== false), rtt = all.map((t) => t.health?.rtt_ms).filter((x) => x != null), canSpeedTest = Boolean(remote && String(local.server_id || "local") !== String(remote.server_id || "local") && speedTestEligible(all)), speedCell = `<span class="code">${escapeHtml(tunnelSpeedTestText(all))}</span><br><button type="button" class="ghost tunnel-speedtest" data-tunnel-speedtest="${escapeHtml(id)}" ${canSpeedTest ? "" : 'disabled title="\u0627\u06CC\u0646 \u0646\u0648\u0639 \u062A\u0648\u0646\u0644 IP \u062F\u0627\u062E\u0644\u06CC \u0642\u0627\u0628\u0644 \u0622\u0632\u0645\u0648\u0646 \u0646\u062F\u0627\u0631\u062F"'}>\u062A\u0633\u062A \u062F\u0633\u062A\u06CC</button>`, menus = `<select aria-label="\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644 ${escapeHtml(id)} \u0631\u0648\u06CC \u0647\u0645\u0647 \u0633\u0631\u0648\u0631\u0647\u0627" data-tunnel="${escapeHtml(id)}"><option value="">\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644</option><option value="edit">\u0648\u06CC\u0631\u0627\u06CC\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A</option><option value="logs">\u06AF\u0632\u0627\u0631\u0634 \u0633\u0631\u0648\u06CC\u0633</option><option value="mtu">\u0633\u0646\u062C\u0634 \u0648 \u0627\u0639\u0645\u0627\u0644 MTU</option><option value="start">\u0634\u0631\u0648\u0639 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="restart">\u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="stop">\u062A\u0648\u0642\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="delete">\u062D\u0630\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option></select>`;
    return `<tr><td class="code">${escapeHtml(id)}</td><td>${escapeHtml(src)} \u21C4 ${escapeHtml(dst)}<br><small class="code">${escapeHtml(hosts.join(" \u21C4 ") || "IP \u062B\u0628\u062A \u0646\u0634\u062F\u0647")}</small></td><td>${escapeHtml(type)}</td><td>${tunnelType(local).startsWith("Backhaul") ? local.mode === "client" ? "\u062F\u0627\u06CC\u0631\u06A9\u062A" : "\u0631\u06CC\u0648\u0631\u0633" : "\u062F\u0648\u0637\u0631\u0641\u0647"}</td><td class="code">${escapeHtml(ips)}</td><td class="code">${escapeHtml(mtu)}${mtu === "\u2014" ? "" : " B"}</td><td>${statusPill({ state: isUp ? "up" : all.some((t) => t.health?.state === "down") ? "down" : "monitor-only" }, active, tunnelInactiveReason(all))}</td><td class="code">${rtt.length ? escapeHtml(Math.max(...rtt)) + " ms" : "\u2014"}</td><td>${speedCell}</td><td>${menus}</td></tr>`;
  }).join("");
  $("#tunnelRows").innerHTML = html || '<tr><td colspan="11" class="empty">\u0647\u0646\u0648\u0632 \u062A\u0648\u0646\u0644\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</td></tr>';
};
var renderTunnelRowsWithoutTraffic = renderTunnelRows;
renderTunnelRows = function() {
  renderTunnelRowsWithoutTraffic();
  for (const row of $("#tunnelRows").rows) {
    if (row.cells.length < 2) continue;
    const id = row.cells[0].textContent.trim(), traffic = state.tunnels.find((item) => item.id === id && item.traffic)?.traffic, cell = row.insertCell(8);
    cell.className = "traffic-cell";
    cell.innerHTML = transferTrafficCell(traffic);
  }
};
function renderGraph(element14, w, h) {
  if (!element14) return;
  const svg = element14;
  const W = 1100, nodes = /* @__PURE__ */ new Map();
  const add = (id, name, host, registered = true, location2 = "abroad") => {
    if (!nodes.has(id)) nodes.set(id, { id, name, host, registered, location: location2 });
  };
  add("local", "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC", $("#panelHost")?.value.trim() || "\u0633\u0631\u0648\u0631 \u067E\u0646\u0644");
  for (const s of state.servers) add(s.id, s.name || s.id, s.host, true, s.location || "abroad");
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
  for (const node of nodes.values()) {
    const source = meshPositions[node.id] || fallback.get(node.id);
    if (!source) continue;
    const x = saved.length > 1 ? 120 + (Number(source.x) - savedMinX) / savedSpanX * 850 : source.x, y = saved.length > 1 ? 78 + (Number(source.y) - savedMinY) / savedSpanY * (H - 156) : source.y;
    pos.set(node.id, { x, y });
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
    const total = pairTotals.get(key) || 1, offset = (idx - (total - 1) / 2) * 34, dx = b.x - a.x, dy = b.y - a.y, len = Math.max(1, Math.hypot(dx, dy)), nx = -dy / len, ny = dx / len, midX = (a.x + b.x) / 2 + nx * offset * 0.72, midY = (a.y + b.y) / 2 + ny * offset * 0.72, c1x = a.x + (b.x - a.x) * 0.34 + nx * offset, c1y = a.y + (b.y - a.y) * 0.34 + ny * offset, c2x = a.x + (b.x - a.x) * 0.66 + nx * offset, c2y = a.y + (b.y - a.y) * 0.66 + ny * offset;
    const healthy = e.items.some((t) => t.health?.state === "up"), known = e.items.some((t) => ["up", "down"].includes(t.health?.state || "")), cls = e.unresolved ? "unknown" : healthy ? "up" : known ? "down" : "unknown", tone = meshTunnelTone(e.items), types = [...new Set(e.items.map(tunnelType))].join(" + "), rtts = e.items.map((t) => Number(t.health?.rtt_ms)).filter(Number.isFinite), latency = rtts.length ? ` \xB7 ${Math.max(...rtts).toFixed(1)} ms` : "", label = types + latency, labelWidth = Math.min(220, Math.max(128, label.length * 6.2 + 30));
    body += `<path class="mesh-edge ${cls}" d="M ${a.x} ${a.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.x} ${b.y}"/><rect class="mesh-edge-label-bg ${tone}" x="${midX - labelWidth / 2}" y="${midY - 14}" width="${labelWidth}" height="28" rx="14"/><circle class="mesh-label-status ${cls}" cx="${midX + labelWidth / 2 - 11}" cy="${midY}" r="4"/><text class="mesh-edge-label" x="${midX}" y="${midY + 1}">${escapeHtml(label)}</text>`;
  }
  for (const node of nodes.values()) {
    const p = pos.get(node.id);
    if (!p) continue;
    const local = node.id === "local", kind = local ? "central" : node.location === "iran" ? "iran" : "abroad", serverState = state.serverStatus.find((s) => s.id === node.id), status = local ? "online" : serverState?.reachable === true ? "online" : serverState?.reachable === false ? "offline" : "unknown", title = (node.name || node.id).length > 23 ? (node.name || node.id).slice(0, 21) + "\u2026" : node.name || node.id, connected = edges.filter((e) => e.source === node.id || e.target === node.id).length, layout = meshNodeLayout(kind), labelY = layout.labelY, liveLabel = local ? "\u067E\u0646\u0644 \u0641\u0639\u0627\u0644" : status === "online" ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : status === "offline" ? "\u0642\u0637\u0639" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u06CC\u0634";
    body += `<g class="mesh-node-card-wrap"><title>${escapeHtml(node.name || node.id)} \xB7 ${escapeHtml(node.host || "")}</title><g transform="translate(${p.x} ${p.y}) scale(.78)"><rect x="-120" y="${layout.top}" width="240" height="${layout.bottom - layout.top}" fill="transparent" pointer-events="all"/>${meshServerArt(kind)}<circle class="mesh-node-status ${status}" cx="80" cy="${layout.top + 12}" r="4"/><text class="mesh-node-label" x="0" y="${labelY}">${escapeHtml(title)}</text><text class="mesh-node-host" x="0" y="${labelY + 22}">${escapeHtml(node.host || "")}</text><text class="mesh-node-meta" x="0" y="${labelY + 42}">${connected} \u062A\u0648\u0646\u0644 \xB7 ${liveLabel}</text></g></g>`;
  }
  if (!edges.length) body += `<text class="mesh-empty-label" x="${W / 2}" y="${H - 35}">\u0647\u0646\u0648\u0632 \u067E\u06CC\u0648\u0646\u062F \u062A\u0648\u0646\u0644\u06CC \u062F\u0631 \u0634\u0628\u06A9\u0647 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</text>`;
  svg.innerHTML = body;
}
var { runTunnelSpeedtest } = createTunnelActions(api, state, (id, source, target) => openTunnelEdit(id, source, target), () => refreshAll());
function panelVersion() {
  return state.serverStatus.find((x) => x.id === "local")?.app_version || "gamma.13";
}
createProxyFeatures(api, () => refreshAll());
var { openResourceReportDialog } = createResourceReport({
  getSettings: (id) => state.serverStatus.find((item) => item.id === id) || state.servers.find((item) => item.id === id),
  api,
  refreshAll: () => refreshAll()
});
createServerManagement({ state, api, refreshAll: () => refreshAll(), runPanelUpdate: () => runPanelUpdate(), runServerUpdate: (id, button) => runServerUpdate(id, button), showServerUpdateDialog, openResourceReportDialog });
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
      const field = Array.from(fields.querySelectorAll("[name]")).find((input) => input.name === name);
      if (field && value !== null && value !== void 0 && ["id", "transport", "mode", "kind", "server_id"].indexOf(name) < 0) field.value = String(value);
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
  const required = $("#serverASelect").value === "local" || $("#serverBSelect").value === "local", field = $("#panelHostField"), input = $("#panelHost");
  if (field) field.hidden = !required;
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
  $$(".pango-tun").forEach((el) => el.hidden = !isPango || type !== "tun");
  $$(".pango-ipx").forEach((el) => el.hidden = !isPango || type !== "tun" || selected !== "ipx");
  $$(".pango-l4").forEach((el) => el.hidden = !isPango || type !== "no-tun");
  $$(".pango-global").forEach((el) => el.hidden = !isPango);
  const web = ["ws", "wss"].includes(selected), xhttp = ["xhttp", "xhttps"].includes(selected), tls = ["tls", "wss", "xhttps"].includes(selected), reach = $("#pango_reach_mode"), spoof = reach?.value === "spoof" || reach?.value === "cdnspoof", cdn = reach?.value === "cdn" || reach?.value === "cdnspoof";
  $$(".pango-l4-web").forEach((el) => el.hidden = !isPango || type !== "no-tun" || !web);
  $$(".pango-l4-xhttp").forEach((el) => el.hidden = !isPango || type !== "no-tun" || !xhttp);
  $$(".pango-l4-tls").forEach((el) => el.hidden = !isPango || type !== "no-tun" || !tls);
  $$(".pango-l4-cdn").forEach((el) => el.hidden = !isPango || type !== "no-tun" || !cdn);
  $$(".pango-l4-spoof").forEach((el) => el.hidden = !isPango || type !== "no-tun" || !spoof);
  if (reach) {
    for (const option of Array.from(reach.options)) {
      const cdnAllowed = ["ws", "wss", "xhttp", "xhttps"].includes(selected), spoofAllowed = selected !== "tcpfwd" && $("#direction").value === "direct", restricted = (option.value === "cdn" || option.value === "cdnspoof") && !cdnAllowed || (option.value === "spoof" || option.value === "cdnspoof") && !spoofAllowed;
      option.hidden = restricted;
      option.disabled = restricted;
    }
    if (reach.selectedOptions[0]?.disabled) reach.value = "simple";
  }
  $$(".pango-tun-note").forEach((el) => el.hidden = !isPango || type !== "tun");
  $$(".pango-l4-note").forEach((el) => el.hidden = !isPango || type !== "no-tun");
  $$(".pango-port").forEach((el) => el.hidden = !isPango || dual);
  $$(".pango-dual").forEach((el) => el.hidden = !dual);
  $$(".pango-direction").forEach((el) => el.hidden = !dual);
  if (!dual && $("#direction").value === "dualway") $("#direction").value = "direct";
  $("#pangoFields").hidden = !isPango;
}
async function loadPangoCapabilities() {
  try {
    const caps = await api("/api/v1/tunnels/pango-capabilities");
    pangoModeCapabilities = caps.modes || [];
    const select = $("#pangoTransport"), labels2 = { tcp: "TCP", udp: "UDP", ipx: "IPX \u062E\u0627\u0645", dns: "DNS mimicry", ssh: "SSH mimicry", "PGprotocol-NUM1": "PGprotocol-NUM1", "PGprotocol-NUM2": "PGprotocol-NUM2", "PGprotocol-NUM3": "PGprotocol-NUM3", tcpfwd: "TCP Forward", tls: "TLS", ws: "WebSocket", wss: "WebSocket TLS", xhttp: "XHTTP", xhttps: "XHTTPS" };
    select.replaceChildren(...pangoModeCapabilities.flatMap((mode) => mode.transports.map((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = labels2[value] || value;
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
  $$(".native-extra").forEach((el) => {
    const show = (el.dataset.for || "").split(",").includes(kind);
    el.hidden = !show;
    el.querySelectorAll("input,select").forEach((x) => x.required = show && (["fou_port", "vni", "erspan_index", "wg_port", "openvpn_port", "openconnect_port", "encap"].includes(x.name) || kind === "esp" && ["spi", "peer_spi", "enc_key", "auth_key", "peer_enc_key", "peer_auth_key"].includes(x.name)) && !(kind === "l2tpv3" && $("#nativeFields [name=encap]").value === "ip" && ["udp_sport", "udp_dport"].includes(x.name)) && !(["geneve", "vxlan"].includes(kind) && ["vni", "port"].includes(x.name)));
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
    const status = $("#mtuStatus");
    submit.disabled = true;
    showTunnelProgress("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 MTU \u0645\u0633\u06CC\u0631 \u0627\u0632 \u0647\u0631 \u062F\u0648 \u0633\u0631\u0648\u0631\u2026");
    $("#tunnelError").textContent = "";
    try {
      const measured = await api("/api/v1/tunnels/mtu-probe", { method: "POST", body: JSON.stringify({ server_a: serverA, server_b: serverB, host_a: hostA, host_b: hostB, transport }) });
      autoMtu = Math.min(1400, Number(measured.mtu));
      status.textContent = `MTU \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC ${autoMtu} \xB7 \u0645\u0633\u06CC\u0631\u0647\u0627 ${measured.path_mtu_a}/${measured.path_mtu_b} \xB7 \u0633\u0631\u0628\u0627\u0631 ${measured.overhead} \xB7 ${measured.method_a}/${measured.method_b}`;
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
      $("#tunnelError").textContent = errorMessage(error);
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
      $("#tunnelError").textContent = errorMessage(error);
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
      $("#tunnelError").textContent = errorMessage(error);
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
      $("#tunnelError").textContent = errorMessage(error);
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
      const bytes = new Uint8Array(32);
      window.crypto.getRandomValues(bytes);
      a.secret_file = `/etc/backhaul/secrets/${id}.${secretKind}`;
      a.secret_managed = true;
      sharedSecret = secretKind === "psk" ? btoa(String.fromCharCode(...bytes)) : [...bytes].map((x) => x.toString(16).padStart(2, "0")).join("");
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
      $("#tunnelError").textContent = errorMessage(error);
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
showLogin();
var hash = location.hash.slice(1);
if (labels[hash]) page(hash);
api("/api/v1/auth/session").then(async (d) => {
  if (d.ok) {
    state.role = d.role;
    state.username = d.username;
    signed();
    void refreshRoutedMeshStatus(state.routedMesh ?? void 0, false);
    if (["mfa_setup", "mfa_verify"].includes(state.role)) {
      page("security");
      loadMfaSecurity();
    } else {
      try {
        await window.avatunTheme?.load?.();
      } catch (error) {
        console.warn("theme load failed", error);
      }
      page(labels[hash] ? hash : "overview");
      refreshAll();
      void loadGithubSidebar();
      if (state.role === "admin") void checkPanelGithubUpdate().catch((error) => renderGithubUpdate({ state: "error", current_version: panelVersion(), update_available: false, error: errorMessage(error) }));
    }
  }
}).catch(() => {
});
setInterval(() => {
  if (!$("#app").hidden && !["mfa_setup", "mfa_verify"].includes(state.role)) {
    refreshAll();
    if (state.role === "admin") loadGithubUpdate();
  }
}, 6e4);
setInterval(() => {
  if (!$("#app").hidden && !["mfa_setup", "mfa_verify"].includes(state.role)) refreshAll();
}, 1e4);
setInterval(() => {
  if (!$("#app").hidden) refreshReportButtons();
}, 2e3);
setInterval(() => {
  if (!$("#app").hidden) void loadGithubSidebar();
}, 3e5);
