// web/src/panel/connection-indicator.ts
var connectionLabels = {
  syncing: "\u062F\u0631 \u062D\u0627\u0644 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC\u2026",
  live: "\u067E\u0627\u06CC\u0634 \u0632\u0646\u062F\u0647\u0654 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A",
  retrying: "\u0627\u062A\u0635\u0627\u0644 \u0632\u0646\u062F\u0647\u0654 \u062A\u0648\u0646\u0644 \u0642\u0637\u0639 \u0634\u062F\u061B \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647\u2026",
  polling: "\u067E\u0627\u06CC\u0634 \u0641\u0639\u0627\u0644 \xB7 \u0645\u0646\u0627\u0628\u0639 \u0632\u0646\u062F\u0647\u060C \u0648\u0636\u0639\u06CC\u062A \u062A\u0648\u0646\u0644 \u0647\u0631 \u06F1\u06F0 \u062B\u0627\u0646\u06CC\u0647",
  failed: "\u0627\u062A\u0635\u0627\u0644 \u0646\u0627\u0645\u0648\u0641\u0642"
};
function showConnection(state2) {
  const indicator = document.querySelector("#connection");
  if (!indicator) return;
  indicator.dataset.state = state2;
  indicator.dataset.i18n = "connection." + state2;
  indicator.textContent = window.avatunLanguage?.t(indicator.dataset.i18n) || connectionLabels[state2];
}

// web/src/panel/self-route.ts
var path = "/api/v1/servers/self-route";
var label = (value) => value.startsWith("jump:") ? "\u067E\u0631\u0648\u06A9\u0633\u06CC SSH \xB7 " + value.slice(5) : value.startsWith("outbound:") ? "\u0627\u0648\u062A\u0628\u0627\u0646\u062F Xray \xB7 " + value.slice(9) : "\u0645\u0633\u062A\u0642\u06CC\u0645";
function createSelfRouteControls(api2, enabled, knownSlave) {
  const card = document.querySelector("#selfRouteCard");
  const form = document.querySelector("#selfRouteForm");
  const choice = document.querySelector("#selfRouteChoice");
  const submit = document.querySelector("#selfRouteSubmit");
  const message = document.querySelector("#selfRouteMessage");
  let saving = false, activeRead = null;
  let optionsKey = "", lastState = "";
  async function refreshSelfRoute2() {
    if (!enabled()) {
      activeRead?.abort();
      activeRead = null;
      card.hidden = true;
      choice.disabled = submit.disabled = true;
      choice.replaceChildren();
      message.textContent = "";
      optionsKey = lastState = "";
      return;
    }
    if (card.hidden && knownSlave()) {
      card.hidden = false;
      choice.disabled = submit.disabled = true;
      message.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0627\u062A\u0635\u0627\u0644\u2026";
    }
    if (activeRead || saving) return;
    const read2 = new AbortController();
    activeRead = read2;
    const deadline = setTimeout(() => read2.abort(), 5e3);
    try {
      const data = await api2(path, { signal: read2.signal });
      if (activeRead !== read2 || !enabled() || saving) return;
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
        message.textContent = data.pending ? "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0633\u062A \u0645\u0633\u06CC\u0631 \u062C\u062F\u06CC\u062F \u062A\u0648\u0633\u0637 \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC\u2026" : data.result?.message || (!offer ? "\u0647\u0646\u0648\u0632 \u06AF\u0632\u06CC\u0646\u0647\u200C\u0647\u0627\u06CC \u0645\u0633\u06CC\u0631 \u0627\u0632 \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F\u0647\u200C\u0627\u0646\u062F." : "");
        lastState = stateKey;
      }
    } catch {
      if (activeRead !== read2 || !enabled() || saving || card.hidden && !knownSlave()) return;
      choice.disabled = submit.disabled = true;
      card.hidden = false;
      lastState = "";
      message.textContent = "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u0627\u0631\u062A\u0628\u0627\u0637 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F\u061B \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0631\u0633\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.";
    } finally {
      clearTimeout(deadline);
      if (activeRead === read2) activeRead = null;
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
      message.textContent = result.pending ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062B\u0628\u062A \u0634\u062F\u061B \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u0645\u0633\u06CC\u0631 \u0631\u0627 \u062A\u0633\u062A \u0645\u06CC\u200C\u06A9\u0646\u062F." : "\u0648\u0636\u0639\u06CC\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u0627\u0645\u0634\u062E\u0635 \u0627\u0633\u062A.";
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : "\u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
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
  accounts: "\u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644",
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
  accounts: "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062D\u0633\u0627\u0628\u200C\u0647\u0627 \u0648 \u062F\u0633\u062A\u0631\u0633\u06CC\u200C\u0647\u0627\u06CC \u067E\u0646\u0644",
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
    const adminOnly = ["accounts", "assistant"];
    if (adminOnly.includes(name) && state2.role !== "admin") name = "overview";
    state2.page = name;
    document.querySelectorAll("[data-page]").forEach((button) => {
      button.hidden = ["mfa_setup", "mfa_verify"].includes(state2.role) && button.dataset.page !== "settings" || adminOnly.includes(button.dataset.page ?? "") && state2.role !== "admin";
      button.classList.toggle("active", button.dataset.page === name);
      if (button.dataset.page === name) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    document.querySelectorAll("[data-page-view]").forEach((view) => {
      view.hidden = view.dataset.pageView !== name;
    });
    const nav = document.querySelector("#nav");
    if (nav && nav.scrollWidth > nav.clientWidth) {
      const current = nav.querySelector('[aria-current="page"]');
      if (current) {
        const rail = nav.getBoundingClientRect(), item = current.getBoundingClientRect();
        if (item.left < rail.left || item.right > rail.right) {
          nav.scrollBy({ left: (item.left + item.right - rail.left - rail.right) / 2 });
        }
      }
    }
    const pageTitle = document.querySelector("#pageTitle");
    if (pageTitle) {
      pageTitle.dataset.i18n = "nav." + name;
      pageTitle.textContent = window.avatunLanguage?.t(pageTitle.dataset.i18n) || labels[name];
    }
    const subtitle = document.querySelector("#subtitle");
    if (subtitle) {
      subtitle.dataset.i18n = "subtitle." + name;
      subtitle.textContent = window.avatunLanguage?.t(subtitle.dataset.i18n) || subtitles[name];
    }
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
var names = {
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
var scopeLabel = (scope) => isTunnel(scope) ? tunnels[scope.slice(14)] || scope : names[scope] || scope;
function createAiTokens(element14, canUse) {
  if (!element14) return { onPage() {
  }, close() {
  } };
  const root = element14;
  const el = (key) => root.querySelector('[data-ai="' + key + '"]');
  const form = el("issue");
  const issue = el("submit");
  const message = el("message");
  const secret = el("token");
  let generation = 0;
  let request = 0;
  const text = (tag, value) => Object.assign(document.createElement(tag), { textContent: value });
  const stamp = (value) => new Date(value * 1e3).toLocaleString("fa");
  function clear() {
    secret.value = "";
    el("reveal").hidden = true;
  }
  function close() {
    generation++;
    request++;
    clear();
    form.reset();
    issue.disabled = true;
    message.textContent = "";
    for (const key of ["nodes", "operations", "tunnels", "outbound-refs", "tokens", "proposals"]) el(key).replaceChildren();
  }
  async function api2(path2, body) {
    const options2 = { cache: "no-store", credentials: "same-origin" };
    if (body !== void 0) Object.assign(options2, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const reply = await fetch("/api/v1/admin/ai/" + path2, options2);
    if (!reply.ok) throw new Error("request_failed");
    return await reply.json();
  }
  function options(key, values, name) {
    const host = el(key);
    const checked = new Set([...host.querySelectorAll("input:checked")].map((node) => node.value));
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
    el("outbound-group").hidden = !setGranted;
    el("outbound-refs").querySelectorAll("input").forEach((input) => {
      input.disabled = !setGranted;
    });
    const importGranted = !!form.querySelector('input[value="xray.outbound.import"]:checked');
    el("outbound-import-group").hidden = !importGranted;
    el("outbound-targets").disabled = !importGranted;
  }
  form.addEventListener("change", syncOutboundSources);
  const fail = () => {
    message.textContent = "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F. \u0648\u0631\u0648\u062F \u0627\u062F\u0645\u06CC\u0646 \u0648 \u0627\u062A\u0635\u0627\u0644 HTTPS \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.";
  };
  async function load() {
    if (!canUse()) return;
    if (location.protocol !== "https:") {
      message.textContent = "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062A\u0648\u06A9\u0646 \u0641\u0642\u0637 \u0628\u0627 HTTPS \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A.";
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
      el("outbound-empty").hidden = !!inventory.outbound_refs?.length;
      syncOutboundSources();
      el("tunnel-group").hidden = !inventory.execute.some(isTunnel);
      issue.disabled = !inventory.nodes.length;
      el("tokens").replaceChildren();
      for (const row of inventory.items) {
        const name = text("strong", row.label);
        const info = text("p", row.nodes.join("\u060C ") + " \xB7 \u0627\u0639\u062A\u0628\u0627\u0631 \u062A\u0627 " + stamp(row.expires_at));
        info.className = "help";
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
        item.append(name, info, scope);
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
        el("tokens").append(item);
      }
      if (!inventory.items.length) el("tokens").append(text("li", "\u0647\u0646\u0648\u0632 \u062A\u0648\u06A9\u0646 \u0641\u0639\u0627\u0644\u06CC \u0646\u06CC\u0633\u062A."));
      el("proposals").replaceChildren();
      for (const item of proposals.items) {
        const line = text("li", item.operation + " \xB7 " + item.nodes.join("\u060C ") + " \xB7 \u062A\u0627 " + stamp(item.expires_at));
        const details = text("pre", JSON.stringify(item.parameters, null, 2));
        details.dir = "ltr";
        line.append(details);
        el("proposals").append(line);
      }
      if (!proposals.items.length) el("proposals").append(text("li", "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0641\u0639\u0627\u0644\u06CC \u0646\u06CC\u0633\u062A."));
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
      message.textContent = "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0646\u0648\u062F \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
      return;
    }
    if (execute.some((op) => String(op).startsWith("xray.outbound.")) && !nodes.includes("local")) {
      message.textContent = "\u0628\u0631\u0627\u06CC \u0645\u062C\u0648\u0632 Outbound\u060C \u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
      return;
    }
    if (execute.includes("xray.outbound.set") && !refs.length) {
      message.textContent = "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0645\u0646\u0628\u0639 Outbound \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.";
      return;
    }
    const targets = String(data.get("outbound_targets") || "").split(/[\n,،]/).map((value) => value.trim()).filter(Boolean);
    if (execute.includes("xray.outbound.import") && (!targets.length || targets.length > 16)) {
      message.textContent = "\u0628\u0631\u0627\u06CC \u0648\u0631\u0648\u062F \u0644\u06CC\u0646\u06A9 \u062C\u062F\u06CC\u062F \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F1\u06F6 \u0645\u0642\u0635\u062F \u0628\u0647 \u0647\u0645\u0631\u0627\u0647 \u067E\u0648\u0631\u062A \u0648\u0627\u0631\u062F \u06A9\u0646.";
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
      el("reveal").hidden = false;
      secret.select();
      message.textContent = "\u062A\u0648\u06A9\u0646 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F.";
      await load();
    } catch {
      if (generation === current && canUse()) fail();
    } finally {
      if (generation === current && canUse()) issue.disabled = false;
    }
  });
  el("copy").addEventListener("click", async () => {
    if (!secret.value || !canUse()) return;
    const current = generation;
    try {
      await navigator.clipboard.writeText(secret.value);
      if (generation === current && canUse()) message.textContent = "\u062A\u0648\u06A9\u0646 \u06A9\u067E\u06CC \u0634\u062F.";
    } catch {
      if (generation === current && canUse()) {
        secret.select();
        message.textContent = "\u062A\u0648\u06A9\u0646 \u0631\u0627 \u0627\u0632 \u06A9\u0627\u062F\u0631 \u06A9\u067E\u06CC \u06A9\u0646.";
      }
    }
  });
  el("tunnel-all").addEventListener("click", () => {
    const selected = [...el("tunnels").querySelectorAll("input")];
    const check = selected.some((input) => !input.checked);
    selected.forEach((input) => {
      input.checked = check;
    });
  });
  el("clear").addEventListener("click", clear);
  el("reload").addEventListener("click", () => {
    clear();
    void load();
  });
  window.addEventListener("pagehide", close);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && canUse()) void load();
  });
  return { onPage: () => canUse() ? void load() : close(), close };
}

// web/src/shared/api.ts
var ApiNetworkError = class extends Error {
  constructor(cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(detail || "Network request failed");
    this.name = "ApiNetworkError";
  }
};
async function requestJson(path2, options = {}, onHttpError) {
  const headers = new Headers({ "Content-Type": "application/json" });
  new Headers(options.headers).forEach((value, key) => headers.set(key, value));
  let response;
  try {
    response = await fetch(path2, {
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
    onHttpError?.(path2, response.status, payload);
    throw new Error(payload.error || `\u062E\u0637\u0627\u06CC ${response.status}`);
  }
  return data;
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

// web/src/panel/assistant-network-visual.ts
var statuses = ["up", "down", "unknown"];
var stateLabels = { up: "\u0628\u0631\u0642\u0631\u0627\u0631", down: "\u0642\u0637\u0639", unknown: "\u0646\u0627\u0645\u0634\u062E\u0635" };
function count(states2) {
  const result = { up: 0, down: 0, unknown: 0 };
  for (const state2 of states2) result[state2]++;
  return result;
}
function label2(value) {
  return typeof value === "string" ? value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 120) : "";
}
function endpoint(value) {
  const name = label2(value);
  return name === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : name;
}
function makeDetails(rows) {
  const order = { down: 0, unknown: 1, up: 2 };
  return {
    counts: count(rows.map((row) => row.state)),
    rows: rows.sort((a, b) => order[a.state] - order[b.state] || a.id.localeCompare(b.id))
  };
}
function summarizeTunnelSides(items) {
  const groups = /* @__PURE__ */ new Map();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const row = item;
    const id = label2(row.id);
    if (!id) continue;
    const health = row.health?.state;
    const side = row.live?.active === false || health === "down" || health === "error" ? "down" : health === "up" ? "up" : "unknown";
    const group = groups.get(id) || { states: [], endpoints: /* @__PURE__ */ new Set(), types: /* @__PURE__ */ new Set() };
    group.states.push(side);
    const node2 = endpoint(row.server_id);
    if (node2) group.endpoints.add(node2);
    const type = label2(row.metadata?.transport) || label2(row.transport) || label2(row.kind);
    if (type) group.types.add(type);
    const rtt = row.health?.rtt_ms;
    if (side === "up" && typeof rtt === "number" && Number.isFinite(rtt) && rtt >= 0) group.rtt = Math.max(group.rtt ?? 0, rtt);
    groups.set(id, group);
  }
  return makeDetails(Array.from(groups, ([id, g]) => ({
    id,
    state: g.states.includes("down") ? "down" : g.states.every((x) => x === "up") ? "up" : "unknown",
    endpoints: [...g.endpoints],
    transport: [...g.types].join(" / "),
    rtt: g.rtt
  })));
}
function meshDetails(links) {
  return makeDetails(links.map((link, index) => ({
    id: label2(link?.id) || "\u0644\u06CC\u0646\u06A9 " + (index + 1).toLocaleString("fa-IR"),
    state: link?.active === true ? "up" : link?.active === false ? "down" : "unknown",
    endpoints: [endpoint(link?.a), endpoint(link?.b)].filter(Boolean)
  })));
}
async function read(path2, signal) {
  const response = await fetch(path2, { method: "GET", credentials: "same-origin", cache: "no-store", signal });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}
async function readNetworkVisual(signal) {
  const [tun, mesh2] = await Promise.allSettled([
    read("/api/v1/tunnels/snapshot", signal).then((response) => {
      const items = response && typeof response === "object" && "items" in response ? response.items : null;
      if (!Array.isArray(items)) throw new Error("invalid tunnel status");
      return summarizeTunnelSides(items);
    }),
    read("/api/v1/mesh/routed-status", signal).then(parseRoutedMeshEnvelope)
  ]);
  if (tun.status === "rejected" && mesh2.status === "rejected") throw new Error("network status unavailable");
  const snapshot = mesh2.status === "fulfilled" ? mesh2.value : null;
  const links = snapshot?.status?.links;
  return {
    checkedAt: Date.now(),
    tunnels: tun.status === "fulfilled" ? tun.value : null,
    mesh: Array.isArray(links) ? meshDetails(links) : snapshot?.status?.installed === false ? makeDetails([]) : null,
    meshStale: snapshot?.stale === true,
    meshUpdatedAt: typeof snapshot?.updated_at === "number" && Number.isFinite(snapshot.updated_at) ? snapshot.updated_at : null
  };
}
function renderNetworkVisual(data) {
  const card = document.createElement("section");
  card.className = "assistant-network-visual";
  card.setAttribute("aria-label", "\u0648\u0636\u0639\u06CC\u062A \u06AF\u0631\u0627\u0641\u06CC\u06A9\u06CC \u0634\u0628\u06A9\u0647");
  const title = document.createElement("h3");
  title.textContent = "\u0648\u0636\u0639\u06CC\u062A \u0634\u0628\u06A9\u0647";
  const date = document.createElement("p");
  date.className = "help";
  date.textContent = "\u062F\u0631\u06CC\u0627\u0641\u062A \u0627\u0632 \u067E\u0646\u0644\u060C \u0633\u0627\u0639\u062A " + new Date(data.checkedAt).toLocaleTimeString("fa-IR");
  const grid = document.createElement("div");
  grid.className = "assistant-network-grid";
  const renderGroup = (name, details, note = "", states2 = stateLabels) => {
    const counts = details?.counts;
    const group = document.createElement("section");
    group.className = "assistant-network-group";
    const heading = document.createElement("h4");
    heading.textContent = name;
    group.append(heading);
    const total = counts ? statuses.reduce((n, k) => n + counts[k], 0) : 0;
    if (!counts || total === 0) {
      const empty = document.createElement("p");
      empty.className = "help";
      empty.textContent = counts ? "\u0645\u0648\u0631\u062F\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647." : "\u0648\u0636\u0639\u06CC\u062A \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.";
      group.append(empty);
    } else {
      const bars = document.createElement("div");
      bars.className = "assistant-network-bars";
      bars.setAttribute("aria-hidden", "true");
      const list = document.createElement("ul");
      list.className = "assistant-network-legend";
      for (const status2 of statuses) {
        const value = counts[status2];
        if (value) {
          const bar = document.createElement("span");
          bar.dataset.health = status2;
          bar.style.flexGrow = String(value);
          bars.append(bar);
        }
        const row = document.createElement("li");
        row.dataset.health = status2;
        row.textContent = states2[status2] + " " + value.toLocaleString("fa-IR");
        list.append(row);
      }
      group.append(bars, list);
    }
    if (note) {
      const text = document.createElement("p");
      text.className = "help";
      text.textContent = note;
      group.append(text);
    }
    if (details?.rows.length) {
      const drawer = document.createElement("details");
      drawer.className = "assistant-network-drawer";
      const summary = document.createElement("summary");
      summary.textContent = "\u062C\u0632\u0626\u06CC\u0627\u062A " + details.rows.length.toLocaleString("fa-IR") + " \u0627\u062A\u0635\u0627\u0644";
      drawer.append(summary);
      drawer.addEventListener("toggle", () => {
        if (!drawer.open || drawer.children.length > 1) return;
        const list = document.createElement("ul");
        list.className = "assistant-network-rows";
        for (const row of details.rows) {
          const item = document.createElement("li");
          const line = document.createElement("div");
          line.className = "assistant-network-row-head";
          const id = document.createElement("bdi");
          id.textContent = row.id;
          const state2 = document.createElement("span");
          state2.dataset.health = row.state;
          state2.textContent = states2[row.state];
          line.append(id, state2);
          item.append(line);
          const ends = document.createElement("div");
          ends.className = "assistant-network-meta";
          if (row.endpoints.length) {
            row.endpoints.forEach((value, i) => {
              if (i) ends.append(document.createTextNode(" \u2194 "));
              const node2 = document.createElement("bdi");
              node2.textContent = value;
              ends.append(node2);
            });
          }
          if (row.endpoints.length === 1) ends.append(document.createTextNode(" \xB7 \u0633\u0645\u062A \u0645\u0642\u0627\u0628\u0644 \u06AF\u0632\u0627\u0631\u0634 \u0646\u0634\u062F\u0647"));
          if (!row.endpoints.length) ends.textContent = "\u0646\u0648\u062F\u0647\u0627 \u06AF\u0632\u0627\u0631\u0634 \u0646\u0634\u062F\u0647\u200C\u0627\u0646\u062F";
          item.append(ends);
          if (row.transport || row.rtt !== void 0) {
            const meta = document.createElement("div");
            meta.className = "assistant-network-meta";
            const pieces = [];
            if (row.transport) pieces.push(row.transport);
            if (row.rtt !== void 0) pieces.push("\u067E\u06CC\u0646\u06AF \u062B\u0628\u062A\u200C\u0634\u062F\u0647: " + row.rtt.toLocaleString("fa-IR", { maximumFractionDigits: 1 }) + " ms");
            meta.textContent = pieces.join(" \xB7 ");
            item.append(meta);
          }
          list.append(item);
        }
        drawer.append(list);
      });
      group.append(drawer);
    }
    return group;
  };
  const time = data.meshUpdatedAt === null ? "" : " \xB7 \u0632\u0645\u0627\u0646 \u062B\u0628\u062A: " + new Date(data.meshUpdatedAt * 1e3).toLocaleString("fa-IR");
  grid.append(renderGroup("\u062A\u0648\u0646\u0644\u200C\u0647\u0627", data.tunnels), renderGroup(
    "\u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC Mesh",
    data.mesh,
    data.mesh === null ? "" : (data.meshStale ? "\u062F\u0627\u062F\u0647\u0654 \u0642\u062F\u06CC\u0645\u06CC Mesh" : "\u0622\u062E\u0631\u06CC\u0646 \u0648\u0636\u0639\u06CC\u062A \u062B\u0628\u062A\u200C\u0634\u062F\u0647\u0654 Mesh") + time,
    { up: "\u062A\u0623\u06CC\u06CC\u062F\u0634\u062F\u0647", down: "\u062A\u0623\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647", unknown: "\u0628\u0631\u0631\u0633\u06CC\u200C\u0646\u0634\u062F\u0647" }
  ));
  card.append(title, date, grid);
  return card;
}

// web/src/panel/assistant-visual-intent.ts
function wantsNetworkVisual(input) {
  const clean = input.normalize("NFKC").toLowerCase().replace(/[يى]/g, "\u06CC").replace(/ك/g, "\u06A9").replace(/[ً-ٰٟـ\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (!clean) return false;
  const text = " " + clean + " ";
  if (/ (?:حذف|بازسازی|ریبوت|ریست|ریستارت|بساز|تغییر|پاک|ایجاد|اعمال|نصب|فعال کن|غیرفعال کن|قطع کن|دوباره وصل کن|delete|remove|rebuild|create|restart|install|apply|configure|disable|enable|disconnect|connect to) /u.test(text)) return false;
  if (/ (?:نگو|نده|نفرست|نمیخوام|نمی خوام|بدون|نه به صورت|متنی فقط|فقط متنی|not|don t|without|text only|چطور|چجوری|چگونه|چطوری|آموزش|how to|tutorial|کد|ترافیک|مصرف|traffic|bandwidth|usage|لوگو|پوستر|logo|poster) /u.test(text)) return false;
  const graphic = / (?:گرافیک(?:ی|یش)?|گراف|نمودار(?:ی|ش)?|تصویری(?:ش)?|چارت|دیاگرام|نقشه|ویژوال|visual(?:ly|ization|ise|ize)?|charts?|graphs?|diagrams?|maps?|topology) /u.test(text);
  if (!graphic) return false;
  const statusOrNetwork = / (?:وضعیت(?:ش|شون|مون)?|سلامت|خلاصه|شبکه(?:م|مون|مان)?|مش|مِش|تونل(?:ها|های|امون|مون)?|تانل(?:ها|های)?|نود(?:ها|های)?|گره(?:ها|های)?|سرور(?:ها|های)?|لینک(?:ها|های)?|status|health|summary|network|mesh|tunnels?|nodes?|servers?|links?) /u.test(text);
  if (statusOrNetwork) return true;
  const followup = clean.split(" ");
  return followup.length <= 9 && followup.every((word) => /^(?:لطفا|لطفاً|با|به|صورت|شکل|یه|یک|هم|اینو|این|اونو|اون|رو|را|همین|برام|برایم|واسم|تو|توی|داخل|چت|بده|بدین|نشون|نشان|ببینم|بفرست|بفرستش|کن|بکش|بکشین|نمایش|گرافیک(?:ی|یش)?|گراف|نمودار(?:ی|ش)?|تصویری(?:ش)?|چارت|دیاگرام|نقشه|ویژوال|show|display|as|a|the|with|me|it|in|please|visual(?:ly|ization|ise|ize)?|charts?|graphs?|diagrams?|maps?|topology)$/u.test(word));
}

// web/src/panel/assistant.ts
function createPanelAssistant(view) {
  const part = (name) => document.querySelector('[data-assist="' + name + '"]');
  const key = part("key"), model = part("model");
  const base = part("base-url"), mode = part("api-mode");
  const modelList = part("model-list"), catalog = part("model-catalog"), modelStatus = part("model-status");
  const message = part("message"), transcript = part("transcript");
  const settingsStatus = part("settings-status"), chatStatus = part("chat-status");
  const preview = part("preview"), details = part("details");
  const older = part("older-history");
  const visual = part("network-visual");
  let historyBefore = null;
  const controls = (where, locked) => where.querySelectorAll("button,input,select,textarea").forEach((el) => {
    el.disabled = locked;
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
  async function api2(path2, signal, body) {
    const options = { credentials: "same-origin", cache: "no-store", signal };
    if (body !== void 0) Object.assign(options, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const res = await fetch("/api/v1/admin/assistant/" + path2, options);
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
    key.value = message.value = "";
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
    if (visual) visual.disabled = busy || !!pending || active !== "assistant" || location.protocol !== "https:";
    part("setup-link").hidden = configured;
  }
  function current(turn) {
    return generation === turn && active === view() && location.protocol === "https:";
  }
  async function run(path2, body, status, done, failed) {
    if (busy || !active || active !== view() || location.protocol !== "https:") return;
    const turn = generation, controller = new AbortController();
    request = controller;
    busy = true;
    status.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062C\u0627\u0645\u2026";
    update();
    try {
      const result = await api2(path2, controller.signal, body);
      if (!current(turn)) return;
      status.textContent = "";
      done(result);
    } catch (error) {
      if (!current(turn)) return;
      const code = error instanceof Error ? error.message : "";
      status.textContent = tunnelErrors[code] || (code === "provider_key_or_access" ? "\u06A9\u0644\u06CC\u062F API \u06CC\u0627 \u0645\u062C\u0648\u0632 \u0645\u062F\u0644 \u062F\u0631 \u0633\u0631\u0648\u06CC\u0633 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646." : code === "provider_endpoint_or_model" ? "\u0627\u06CC\u0646 \u0645\u062F\u0644 \u06CC\u0627 \u0646\u0648\u0639 API \u062F\u0631 \u0622\u062F\u0631\u0633 \u062A\u0646\u0638\u06CC\u0645\u200C\u0634\u062F\u0647 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." : code === "provider_new_key_required" ? "\u0628\u0631\u0627\u06CC \u0622\u062F\u0631\u0633 \u062C\u062F\u06CC\u062F\u060C \u06A9\u0644\u06CC\u062F \u0647\u0645\u0627\u0646 \u0633\u0631\u0648\u06CC\u0633 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646." : code === "invalid_provider_base_url" || code === "public_outbound_target_required" ? "\u0622\u062F\u0631\u0633 \u0639\u0645\u0648\u0645\u06CC HTTPS \u0631\u0627 \u062A\u0627 /v1 \u0648\u0627\u0631\u062F \u06A9\u0646\u061B \u0646\u0634\u0627\u0646\u06CC \u062F\u0627\u062E\u0644\u06CC \u067E\u0630\u06CC\u0631\u0641\u062A\u0647 \u0646\u06CC\u0633\u062A." : code === "outbound_dns_unavailable" ? "\u062F\u0627\u0645\u0646\u0647\u0654 API \u0627\u0632 \u0633\u0631\u0648\u0631 \u067E\u0646\u0644 \u0642\u0627\u0628\u0644 \u067E\u06CC\u062F\u0627 \u06A9\u0631\u062F\u0646 \u0646\u06CC\u0633\u062A." : code === "provider_incomplete_response" ? "\u067E\u0627\u0633\u062E \u0645\u062F\u0644 \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F. \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0648\u062A\u0627\u0647\u200C\u062A\u0631\u06CC \u0631\u0627 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646." : code === "provider_refused" ? "\u0645\u062F\u0644 \u0628\u0647 \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u067E\u0627\u0633\u062E \u0646\u062F\u0627\u062F\u061B \u0647\u06CC\u0686 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F." : code === "sensitive_chat_content" ? "\u06A9\u0644\u06CC\u062F\u060C \u0631\u0645\u0632\u060C \u0646\u0634\u0627\u0646\u06CC \u062E\u0635\u0648\u0635\u06CC \u06CC\u0627 \u0644\u06CC\u0646\u06A9 \u0627\u062A\u0635\u0627\u0644 \u0631\u0627 \u062F\u0631 \u06AF\u0641\u062A\u06AF\u0648 \u0648\u0627\u0631\u062F \u0646\u06A9\u0646." : code === "429" ? "\u0633\u0647\u0645\u06CC\u0647 \u06CC\u0627 \u0633\u0642\u0641 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0633\u0631\u0648\u06CC\u0633 \u067E\u0631 \u0634\u062F\u0647. \u06A9\u0645\u06CC \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646." : code === "403" ? "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631 \u06CC\u0627 \u0646\u0634\u0633\u062A HTTPS \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." : code === "409" ? "\u0648\u0636\u0639\u06CC\u062A \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u06CC\u0627 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062F\u06CC\u06AF\u0631 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F. \u0627\u062A\u0635\u0627\u0644 \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.");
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
  async function showNetworkVisual(prompt) {
    if (busy || pending || active !== "assistant" || view() !== "assistant" || location.protocol !== "https:") return;
    const turn = generation, controller = new AbortController();
    request = controller;
    const timeout = window.setTimeout(() => controller.abort(), 9e3);
    busy = true;
    chatStatus.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u0636\u0639\u06CC\u062A \u0627\u0632 \u067E\u0646\u0644\u2026";
    update();
    try {
      const data = await readNetworkVisual(controller.signal);
      if (!current(turn)) return;
      if (prompt) display({ role: "user", content: prompt });
      const row = messageNode({ role: "panel", content: "" });
      row.querySelector(".assistant-body")?.replaceChildren(renderNetworkVisual(data));
      transcript.append(row);
      transcript.scrollTop = transcript.scrollHeight;
      chatStatus.textContent = "";
    } catch {
      if (current(turn)) chatStatus.textContent = "\u0648\u0636\u0639\u06CC\u062A \u0634\u0628\u06A9\u0647 \u0627\u0632 \u067E\u0646\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0646\u0634\u062F. \u06A9\u0645\u06CC \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u0627\u0645\u062A\u062D\u0627\u0646 \u06A9\u0646.";
    } finally {
      clearTimeout(timeout);
      if (current(turn)) {
        request = null;
        busy = false;
        update();
      }
    }
  }
  if (visual) visual.onclick = () => void showNetworkVisual();
  part("chat-form").onsubmit = (event) => {
    event.preventDefault();
    if (!configured || pending || busy || active !== "assistant") return;
    const content = message.value.trim();
    if (!content) return;
    const links = [...content.matchAll(/(?:vless|vmess|trojan):\/\/[^\s]+/gi)];
    if (links.length) {
      const link = links[0][0], target = content.replace(link, "").trim().replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
      if (links.length !== 1 || !/^(?:روی\s+)?(?:core|local|کور|سرور\s+مرکزی)(?:\s+(?:ست|ثبت|اضافه)\s+کن)?[.!؟]?$/i.test(target)) {
        chatStatus.textContent = "\u0628\u0631\u0627\u06CC \u062B\u0628\u062A \u062E\u0635\u0648\u0635\u06CC\u060C \u06CC\u06A9 \u0644\u06CC\u0646\u06A9 \u0648 \u0645\u0642\u0635\u062F \u062F\u0642\u06CC\u0642 \xAB\u0631\u0648\u06CC Core \u0633\u062A \u06A9\u0646\xBB \u0631\u0627 \u062F\u0631 \u0647\u0645\u0627\u0646 \u067E\u06CC\u0627\u0645 \u0628\u0641\u0631\u0633\u062A. \u0646\u0648\u062F \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.";
        return;
      }
      const id = "outbound-" + crypto.randomUUID().slice(0, 8);
      message.value = "";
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
    if (wantsNetworkVisual(content)) {
      message.value = "";
      void showNetworkVisual(content);
      return;
    }
    if (lastPanelResult && resultQuery.test(content)) {
      message.value = "";
      chatStatus.textContent = "";
      display({ role: "user", content });
      display({ role: "panel", content: lastPanelResult });
      return;
    }
    message.value = "";
    void run("chat", { message: content, history }, chatStatus, (result) => {
      const response = [{ role: "user", content }, { role: "assistant", content: result.reply }];
      response.forEach(display);
      history = [...history, ...response].slice(-8).map((turn) => ({ ...turn, content: turn.content.slice(0, 1200) }));
      if (result.proposal) showProposal(result.proposal);
      if (result.history_saved === false) chatStatus.textContent = "\u067E\u0627\u0633\u062E \u0631\u0633\u06CC\u062F\u060C \u0648\u0644\u06CC \u062F\u0631 \u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0646\u0634\u062F.";
    }, () => {
      message.value = content;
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
  function resolve(action) {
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
    if (action === "apply" && proposal.expires_at <= Date.now() / 1e3) {
      closePreview();
      report("\u0645\u0647\u0644\u062A \u062A\u0623\u06CC\u06CC\u062F \u062A\u0645\u0627\u0645 \u0634\u062F\u061B \u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u062C\u0631\u0627 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0628\u06AF\u06CC\u0631.");
      update();
      return;
    }
    void run(action, { id: proposal.id }, chatStatus, (result) => {
      closePreview();
      report(action === "cancel" ? result.ok ? "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0631\u062F \u0634\u062F \u0648 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F." : "\u0631\u062F \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F." : result.state === "applied" ? proposal.operation === "tunnel.rebuild" ? "\u067E\u0646\u0644 \u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u06A9\u0631\u062F. \u0648\u0636\u0639\u06CC\u062A \u0627\u062A\u0635\u0627\u0644 \u0631\u0627 \u062F\u0631 \u0628\u062E\u0634 \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646." : "\u067E\u0646\u0644 \u0627\u062C\u0631\u0627\u06CC \u0639\u0645\u0644\u06CC\u0627\u062A \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u06A9\u0631\u062F." : "\u0646\u062A\u06CC\u062C\u0647\u0654 \u0627\u062C\u0631\u0627 \u0642\u0637\u0639\u06CC \u0646\u06CC\u0633\u062A. \u0642\u0628\u0644 \u0627\u0632 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0648\u0636\u0639\u06CC\u062A \u067E\u0646\u0644 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.");
    }, (code) => {
      if ((code === "tunnel_change_busy" || code === "execution_busy") && proposal.expires_at > Date.now() / 1e3) {
        lastPanelResult = operation + id + ": \u0647\u0646\u0648\u0632 \u0627\u062C\u0631\u0627 \u0646\u0634\u062F\u0647. \u067E\u0646\u0644 \u0645\u0634\u063A\u0648\u0644 \u0627\u0633\u062A\u061B \u0627\u0632 \u0647\u0645\u06CC\u0646 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646.";
        chatStatus.textContent = lastPanelResult;
        return;
      }
      closePreview();
      report(tunnelErrors[code] || (action === "apply" ? "\u067E\u0627\u0633\u062E \u0642\u0637\u0639\u06CC \u0627\u0632 \u067E\u0646\u0644 \u0646\u0631\u0633\u06CC\u062F. \u0642\u0628\u0644 \u0627\u0632 \u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647 \u0648\u0636\u0639\u06CC\u062A \u067E\u0646\u0644 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646." : "\u067E\u0646\u0644 \u0631\u062F \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0646\u06A9\u0631\u062F."));
    });
    chatStatus.textContent = action === "apply" ? "\u062A\u0623\u06CC\u06CC\u062F \u0627\u0631\u0633\u0627\u0644 \u0634\u062F\u061B \u0645\u0646\u062A\u0638\u0631 \u067E\u0627\u0633\u062E \u067E\u0646\u0644\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u0631\u062F \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u2026";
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
function element(selector) {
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
    const channelSelect = element("#githubUpdateChannel");
    if (channelSelect) {
      if (data.channel) channelSelect.value = data.channel;
      channelSelect.disabled = state2.role !== "admin" || data.state === "installing";
    }
    data = {
      ...data,
      error: legacyNotice ? data.error?.slice(legacyBackhaulErrorPrefix.length) : data.error,
      backhaul_upgrade_skipped: data.backhaul_upgrade_skipped ?? (legacyNotice || state2.panelUpdateStatus?.backhaul_upgrade_skipped)
    };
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
      message.textContent = `\u0646\u0633\u062E\u0647\u0654 \u0641\u0639\u0644\u06CC ${data.current_version || ""} \xB7 \u0646\u0633\u062E\u0647\u0654 ${data.channel === "beta" ? "\u06A9\u0627\u0646\u0627\u0644 \u0628\u062A\u0627" : "\u06A9\u0627\u0646\u0627\u0644 \u067E\u0627\u06CC\u062F\u0627\u0631"} ${data.latest_version || ""}`;
    } else if (data.state === "installing") {
      pill.className = "pill warn";
      pill.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628";
      message.textContent = "\u067E\u0646\u0644 \u067E\u0633 \u0627\u0632 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u062F\u0648\u0628\u0627\u0631\u0647 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.";
    } else if (data.state === "error") {
      pill.className = "pill down";
      pill.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0646\u0627\u0645\u0648\u0641\u0642";
      message.textContent = data.error || "\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 GitHub \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
    } else if (data.state === "current" || data.state === "updated") {
      pill.className = data.backhaul_upgrade_skipped ? "pill warn" : "pill up";
      pill.textContent = data.backhaul_upgrade_skipped ? "\u067E\u0646\u0644 \u0628\u0647\u200C\u0631\u0648\u0632 \u0627\u0633\u062A" : "\u0628\u0647\u200C\u0631\u0648\u0632";
      message.textContent = `\u0646\u0633\u062E\u0647\u0654 ${data.current_version || ""} \u0646\u0635\u0628 \u0627\u0633\u062A.`;
    } else {
      pill.className = "pill";
      pill.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC";
      message.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0646\u0633\u062E\u0647\u0654 GitHub \u062F\u0631 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.";
    }
    const available = state2.role === "admin" && data.update_available === true && data.state === "available";
    const showBackhaulNotice = state2.role === "admin" && data.backhaul_upgrade_skipped && data.state !== "installing";
    notice.hidden = !available && !showBackhaulNotice;
    const noticeButton = element("#panelUpdateNoticeButton");
    if (noticeButton) noticeButton.hidden = !available;
    if (showBackhaulNotice) message.textContent += ` ${backhaulUpgradeNotice}`;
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
    const stars = element("#githubStarCount");
    const count2 = element("#githubGoalCount");
    const status = element("#githubSidebarStatus");
    const list = element("#githubGoalsList");
    const connect = element("#githubConnectButton");
    const toggle = element("#githubGoalsToggle");
    if (!stars || !count2 || !status || !list || !connect || !toggle) return;
    if (!data.configured) {
      stars.textContent = "\u2014";
      count2.textContent = "\u2014";
      status.textContent = state2.role === "admin" ? "\u0628\u0631\u0627\u06CC \u062F\u06CC\u062F\u0646 \u0622\u0645\u0627\u0631\u060C GitHub \u0631\u0627 \u0627\u0632 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0648\u0635\u0644 \u06A9\u0646." : "\u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 GitHub \u0627\u0632 \u0645\u062F\u06CC\u0631 \u067E\u0646\u0644 \u06A9\u0645\u06A9 \u0628\u06AF\u06CC\u0631.";
      connect.hidden = state2.role !== "admin";
      list.innerHTML = "";
      toggle.setAttribute("aria-expanded", "false");
      return;
    }
    connect.hidden = true;
    if (data.error) {
      stars.textContent = "\u2014";
      count2.textContent = "\u2014";
      status.textContent = data.error;
      list.innerHTML = "";
      return;
    }
    const goalCount = Number(data.goal_count ?? data.goals?.length ?? 0);
    stars.textContent = Number(data.stars || 0).toLocaleString("fa-IR");
    count2.textContent = goalCount.toLocaleString("fa-IR");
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
      const count2 = element("#githubGoalCount");
      if (status) status.textContent = "\u0627\u062A\u0635\u0627\u0644 GitHub \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A";
      if (stars) stars.textContent = "\u2014";
      if (count2) count2.textContent = "\u2014";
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
      if (!window.confirm(`\u0646\u0633\u062E\u0647\u0654 ${data.latest_version} \u0627\u0632 \u06A9\u0627\u0646\u0627\u0644 ${data.channel === "beta" ? "\u0628\u062A\u0627" : "\u067E\u0627\u06CC\u062F\u0627\u0631"} \u0646\u0635\u0628 \u0634\u0648\u062F\u061F \u067E\u0646\u0644 \u0647\u0646\u06AF\u0627\u0645 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0628\u0631\u0627\u06CC \u0686\u0646\u062F \u0644\u062D\u0638\u0647 \u062F\u0648\u0628\u0627\u0631\u0647 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.`)) return;
      await api2("/api/v1/updates", { method: "POST", body: JSON.stringify({ action: "apply" }) });
      installing = true;
      renderGithubUpdate2({ ...data, state: "installing" });
      const output = element("#globalError");
      if (output) output.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0646\u0635\u0628 \u0646\u0633\u062E\u0647\u0654 \u062C\u062F\u06CC\u062F\u061B \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647 \u0648\u0636\u0639\u06CC\u062A \u0646\u0635\u0628 \u0631\u0627 \u062F\u0646\u0628\u0627\u0644 \u0645\u06CC\u200C\u06A9\u0646\u062F.";
      let sawTargetInstalling = false;
      for (let index = 0; index < 600; index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2e3));
        try {
          const status = await readGithubUpdate();
          renderGithubUpdate2(status);
          if (status.state === "updated") {
            installing = false;
            if (output) output.textContent = `avameshsystem ${status.current_version} \u0646\u0635\u0628 \u0634\u062F.${state2.panelUpdateStatus?.backhaul_upgrade_skipped ? ` ${backhaulUpgradeNotice}` : ""}`;
            await refreshAll2();
            break;
          }
          if (status.state === "error") {
            installing = false;
            throw new Error(state2.panelUpdateStatus?.error || "\u0646\u0635\u0628 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.");
          }
          if (status.state === "installing" && status.current_version === data.latest_version) sawTargetInstalling = true;
          if (sawTargetInstalling && status.state !== "installing" && status.current_version && status.current_version !== data.latest_version) {
            installing = false;
            if (output) output.textContent = `\u0646\u0635\u0628 \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F. \u067E\u0646\u0644 \u0628\u0647 \u0646\u0633\u062E\u0647\u0654 ${status.current_version} \u0628\u0627\u0632\u06AF\u0634\u062A.${state2.panelUpdateStatus?.backhaul_upgrade_skipped ? ` ${backhaulUpgradeNotice}` : ""}`;
            break;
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
      if (output) output.textContent = state2.panelUpdateStatus?.backhaul_upgrade_skipped ? `${message} ${backhaulUpgradeNotice}` : message;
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
  element("#githubUpdateChannel")?.addEventListener("change", async (event) => {
    const select = event.currentTarget;
    if (state2.role !== "admin" || select.disabled) return;
    const channel = select.value === "beta" ? "beta" : "stable";
    const previous = state2.panelUpdateStatus?.channel || "stable";
    select.disabled = true;
    try {
      await api2("/api/v1/updates", { method: "POST", body: JSON.stringify({ action: "channel", channel }) });
    } catch (error) {
      select.value = previous;
      const message = element("#githubUpdateMessage");
      if (message) message.textContent = messageFrom2(error);
      select.disabled = false;
      return;
    }
    renderGithubUpdate2({ channel, state: "checking", current_version: panelVersion2(), update_available: false });
    select.disabled = true;
    try {
      await checkPanelGithubUpdate2();
    } catch (error) {
      renderGithubUpdate2({ channel, state: "error", current_version: panelVersion2(), error: messageFrom2(error) });
    } finally {
      select.disabled = state2.panelUpdateStatus?.state === "installing";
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
    if (!links) return;
    links.hidden = !domain;
    if (!domain) return;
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
    const policy = element3("#panelTlsPolicy");
    if (policy && typeof data.require_https === "boolean") {
      policy.textContent = data.require_https ? "\u0628\u0631\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0627\u0632 \u0634\u0628\u06A9\u0647\u060C HTTPS \u0627\u062C\u0628\u0627\u0631\u06CC \u0627\u0633\u062A." : "HTTPS \u0627\u062E\u062A\u06CC\u0627\u0631\u06CC \u0627\u0633\u062A. \u0627\u062A\u0635\u0627\u0644 HTTP \u0631\u0645\u0632\u0646\u06AF\u0627\u0631\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0641\u0642\u0637 \u062F\u0631 \u0634\u0628\u06A9\u0647\u0654 \u0645\u0648\u0631\u062F \u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.";
    }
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
function resourceMeter(icon, label3, percentage, detail) {
  const value = Math.max(0, Math.min(100, Number(percentage) || 0));
  const tone = value >= 90 ? "high" : value >= 75 ? "mid" : "";
  return '<div class="resource-meter"><div class="resource-meter-top"><span class="resource-meter-label"><span class="resource-meter-icon">' + icon + "</span>" + label3 + "</span><b>" + value.toFixed(1) + '\u066A</b></div><div class="resource-track"><div class="resource-fill ' + tone + '" style="width:' + value + '%"></div></div><div class="resource-meter-foot">' + detail + "</div></div>";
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
    const status = service?.active === false ? void 0 : service?.paths?.[rule.id]?.[backendId(backend) || ""];
    const className = status === "UP" ? "up" : ["DOWN", "MAINT", "NOLB"].includes(status || "") ? "down" : "";
    return `<span class="pill ${className}">${escapeHtml(status || (service?.active === false && service.status === "inactive" ? "\u0633\u0631\u0648\u06CC\u0633 \u0645\u062A\u0648\u0642\u0641" : "\u0646\u0627\u0645\u0634\u062E\u0635"))}</span>`;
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
  const selectedHost = () => element5("#forwardServer")?.value || "local";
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
    const status = selected ? state2.haproxy : null;
    const readOnly = selected && Boolean(state2.forwardReadOnly);
    const unavailable = selected && (state2.forwardStatusError || status?.inventory_available === false);
    const serverLabel = serverId === "local" ? "\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631" : serverId;
    const service = element5("#haproxyServiceState");
    if (service) {
      service.textContent = !selected ? "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0648\u0636\u0639\u06CC\u062A\u2026" : status?.active ? `HAProxy \u0641\u0639\u0627\u0644 \u0631\u0648\u06CC ${serverLabel}${status.stats_available === false ? " \xB7 \u0622\u0645\u0627\u0631 \u0632\u0646\u062F\u0647 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A" : ""}` : ["inactive", "failed", "deactivating"].includes(status?.status || "") ? `HAProxy \u0645\u062A\u0648\u0642\u0641 \u0631\u0648\u06CC ${serverLabel}` : `\u0648\u0636\u0639\u06CC\u062A HAProxy \u0631\u0648\u06CC ${serverLabel} \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A`;
      service.className = `pill ${status?.active ? "up" : "warn"}`;
    }
    const notice = element5("#forwardReadOnlyNotice");
    if (notice) {
      notice.hidden = !readOnly && !unavailable;
      notice.textContent = unavailable ? "\u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u06A9\u0627\u0645\u0644 \u067E\u0648\u0631\u062A\u200C\u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F." : "\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC\u06CC \u062F\u0627\u0631\u062F \u06A9\u0647 \u0627\u0632 \u067E\u0646\u0644 \u062F\u06CC\u06AF\u0631\u06CC \u0627\u0639\u0645\u0627\u0644 \u0634\u062F\u0647\u200C\u0627\u0646\u062F. \u0628\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u0642\u0648\u0627\u0646\u06CC\u0646 \u0627\u0632 \u0647\u0645\u0627\u0646 \u067E\u0646\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.";
    }
    const submit = element5("#forwardSubmit");
    if (submit) submit.disabled = !selected || readOnly || Boolean(unavailable);
    const jump = element5("#forwardCreateJump");
    if (jump) jump.disabled = !selected || readOnly || Boolean(unavailable) || Boolean(editingForward);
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
    const items = selected ? state2.forwards.filter((rule) => (rule.server_id || "local") === serverId) : [];
    const rows = items.map((rule) => {
      const ruleServerId = rule.server_id || "local";
      const tunnelById = new Map(model.tunnelList(ruleServerId).map((tunnel) => [tunnel.id, tunnel]));
      const paths = (rule.backends || []).map((backend) => {
        const tunnel = tunnelById.get(backend.tunnel_id || "") || { id: backend.tunnel_id || "" };
        const mesh2 = backend.target_type === "mesh";
        const role = rule.algorithm === "first" ? backend.role === "backup" ? "\u067E\u0634\u062A\u06CC\u0628\u0627\u0646" : "\u0627\u0635\u0644\u06CC" : "";
        const label3 = backend.runtime_id || (mesh2 ? backend.node_id || "" : backend.tunnel_id || "");
        const backendType = backend.runtime_id ? "HAProxy" : mesh2 ? "Mesh" : tunnelType2(tunnel);
        return `<div class="forward-path-item"><div class="forward-path-head"><strong>${escapeHtml(label3)}</strong><span class="pill">${escapeHtml(backendType)}</span>${role ? `<span class="pill path-role">${role}</span>` : ""}${model.pathBadge(rule, backend)}</div><code class="forward-path-address">${escapeHtml(endpoint2(backend.address, backend.port ?? rule.backend_port))}</code></div>`;
      }).join("");
      const algorithm = rule.algorithm === "first" ? "Failover \xB7 \u0627\u0635\u0644\u06CC \u0648 \u067E\u0634\u062A\u06CC\u0628\u0627\u0646" : rule.algorithm === "leastconn" ? "\u06A9\u0645\u062A\u0631\u06CC\u0646 \u0627\u062A\u0635\u0627\u0644" : rule.algorithm === "roundrobin" ? "\u0686\u0631\u062E\u0634\u06CC" : rule.algorithm === "source" ? "\u062B\u0628\u0627\u062A \u0628\u0631 \u0627\u0633\u0627\u0633 IP \u0645\u0628\u062F\u0623" : rule.algorithm === "consistent" ? "\u0647\u0634 \u067E\u0627\u06CC\u062F\u0627\u0631 IP \u0645\u0628\u062F\u0623" : rule.algorithm === "random" ? "\u062A\u0635\u0627\u062F\u0641\u06CC \xB7 \u062F\u0648 \u0627\u0646\u062A\u062E\u0627\u0628" : rule.algorithm || "";
      const listener = rule.enabled === false ? "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644" : status?.active === false && ["inactive", "failed", "deactivating"].includes(status.status || "") ? "\u0633\u0631\u0648\u06CC\u0633 \u0645\u062A\u0648\u0642\u0641" : status?.active && rule.listener_status === "OPEN" ? "\u0634\u0646\u0648\u062F \u0641\u0639\u0627\u0644" : status?.active && rule.listener_status ? rule.listener_status : status?.active && status.stats_available ? "\u0634\u0646\u0648\u062F \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F" : "\u0648\u0636\u0639\u06CC\u062A \u0634\u0646\u0648\u062F \u0646\u0627\u0645\u0634\u062E\u0635";
      const listenerClass = listener === "\u0634\u0646\u0648\u062F \u0641\u0639\u0627\u0644" ? "up" : "warn";
      const actions = rule.runtime_only || readOnly || unavailable ? "<small>\u0641\u0642\u0637 \u0646\u0645\u0627\u06CC\u0634</small>" : `<button class="ghost" data-forward-edit="${escapeHtml(rule.id)}">\u0648\u06CC\u0631\u0627\u06CC\u0634</button><button class="danger" data-forward-delete="${escapeHtml(rule.id)}" data-forward-server="${escapeHtml(ruleServerId)}">\u062D\u0630\u0641</button>`;
      return `<tr class="forward-rule-row"><td class="code"><strong>${escapeHtml(rule.id)}</strong><br><small>${escapeHtml(serverLabel)}</small><br><span class="pill ${listenerClass}">${escapeHtml(listener)}</span></td><td class="code">${escapeHtml(endpoint2(rule.listen_ip, rule.listen_port))}</td><td class="forward-paths-cell"><div class="forward-backend-grid">${paths}</div></td><td><span class="pill algorithm-pill">${escapeHtml(algorithm)}</span></td><td><div class="forward-actions">${actions}</div></td></tr>`;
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
    if (!rule || rule.runtime_only || state2.forwardReadOnly || !form || !server) return;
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
    if ((element5("#forwardServer")?.value || "local") === state2.forwardStatusServer && (state2.forwardReadOnly || state2.forwardStatusError)) return;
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
      const saved = await api2("/api/v1/forwards", { method: "POST", body: JSON.stringify(data) });
      resetForwardForm();
      await Promise.all([loadForwards2(true), refreshAll2()]);
      const skipped = saved.ha_apply?.skipped_ipx_backends || [];
      if (skipped.length) {
        const routes = skipped.map((item) => `${item.rule_id}/${item.tunnel_id}`).join("\u060C ");
        message.textContent = `\u062A\u063A\u06CC\u06CC\u0631 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u061B ${skipped.length} \u0645\u0633\u06CC\u0631 IPX \u0628\u062F\u0648\u0646 route \u0627\u0645\u0646 \u062F\u0631 HAProxy \u0641\u0639\u0627\u0644 \u0646\u0634\u062F (${routes}). \u067E\u0633 \u0627\u0632 \u0627\u0635\u0644\u0627\u062D route \u0648 \u0630\u062E\u06CC\u0631\u0647\u0654 \u062F\u0648\u0628\u0627\u0631\u0647 \u0641\u0639\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F.`;
      }
    } catch (error) {
      message.textContent = messageFrom6(error);
    } finally {
      renderForwards2();
    }
  });
  element5("#forwardForm [name=algorithm]")?.addEventListener("change", renderForwards2);
  element5("#forwardCancel")?.addEventListener("click", resetForwardForm);
  element5("#forwardCreateJump")?.addEventListener("click", () => {
    const field = element5("#forwardForm [name=id]");
    if (field && !field.readOnly) field.focus();
  });
  element5("#forwardRefresh")?.addEventListener("click", () => {
    void loadForwards2(true);
  });
  element5("#forwardServer")?.addEventListener("change", () => {
    void loadForwards2(true);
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
      await Promise.all([loadForwards2(true), refreshAll2()]);
    } catch (error) {
      window.alert(messageFrom6(error));
    }
  });
  return { renderForwards: renderForwards2, resetForwardForm, loadForwards: loadForwards2, stopForwardLoad: stopForwardLoad2 };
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
        return `<div class="account-list-row"><div class="account-list-identity"><bdi>${name}</bdi><span class="pill"><bdi>${role}</bdi></span>${mfa}</div><div class="account-list-actions">${resetMfa}<button class="ghost" data-password="${name}">\u062A\u063A\u06CC\u06CC\u0631 \u06AF\u0630\u0631\u0648\u0627\u0698\u0647</button></div><div class="account-list-revoke"><button class="danger" data-revoke="${name}">\u0644\u063A\u0648 \u062F\u0633\u062A\u0631\u0633\u06CC</button></div></div>`;
      }).join("") || '<p class="empty">\u06A9\u0627\u0631\u0628\u0631\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647</p>';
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
    if (!link || !button || !message || button.dataset.readOnly === "true") return;
    button.dataset.busy = "true";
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
      delete button.dataset.busy;
      button.disabled = button.dataset.readOnly === "true";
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
    if (!button || !message || button.dataset.readOnly === "true") return;
    button.dataset.busy = "true";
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
      delete button.dataset.busy;
      button.disabled = button.dataset.readOnly === "true";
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
        const path2 = serverId === "local" ? `/api/v1/tunnels/${encodeURIComponent(id)}/logs` : `/api/v1/servers/${encodeURIComponent(serverId)}/tunnels/${encodeURIComponent(id)}/logs`;
        const result = await api2(path2);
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
    const id = button.dataset.tunnelSpeedtest || "";
    const endpoints = uniqueEndpoints(state2.tunnels, id);
    if (endpoints.length !== 2) {
      window.alert("\u0628\u0631\u0627\u06CC \u062A\u0633\u062A \u0633\u0631\u0639\u062A \u0628\u0627\u06CC\u062F \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u062A\u0648\u0646\u0644 \u062F\u0631 \u067E\u0646\u0644 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0628\u0627\u0634\u0646\u062F.");
      return;
    }
    button.disabled = true;
    button.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062A\u0633\u062A\u2026";
    try {
      const result = await runSpeedtest(id, String(endpoints[0].server_id || "local"), String(endpoints[1].server_id || "local"));
      await refreshAll2();
      if (result.state === "error") window.alert(`\u062A\u0633\u062A \u0633\u0631\u0639\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F: ${result.error || "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635"}`);
      else if (result.state === "unsupported") window.alert("\u0627\u06CC\u0646 \u0646\u0648\u0639 \u062A\u0648\u0646\u0644 IP \u062F\u0627\u062E\u0644\u06CC \u0642\u0627\u0628\u0644 \u0622\u0632\u0645\u0648\u0646 \u0646\u062F\u0627\u0631\u062F.");
    } catch (error) {
      window.alert(`\u062A\u0633\u062A \u0633\u0631\u0639\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F: ${messageFrom10(error)}`);
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = "\u062A\u0633\u062A \u062F\u0633\u062A\u06CC";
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
function element9(selector) {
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
  const serverHost = element9("#serverHost");
  const serverForm = element9("#serverForm");
  const serverGeoHint = element9("#serverGeoipHint");
  serverHost?.addEventListener("change", () => {
    const location2 = serverForm?.elements.namedItem("location");
    if (location2 && serverGeoHint) void detectGeoIp(serverHost.value, location2, serverGeoHint);
  });
  const editHost = element9("#serverEditHost");
  const editForm = element9("#serverEditForm");
  const editGeoHint = element9("#serverEditGeoipHint");
  editHost?.addEventListener("change", () => {
    const location2 = editForm?.elements.namedItem("location");
    if (location2 && editGeoHint) void detectGeoIp(editHost.value, location2, editGeoHint);
  });
  const serverAutoGeo = element9("#serverForm [name=auto_geoip]");
  serverAutoGeo?.addEventListener("change", () => {
    const location2 = serverForm?.elements.namedItem("location");
    if (serverAutoGeo.checked && serverHost && location2 && serverGeoHint) void detectGeoIp(serverHost.value, location2, serverGeoHint);
  });
  const editAutoGeo = element9("#serverEditForm [name=auto_geoip]");
  editAutoGeo?.addEventListener("change", () => {
    const location2 = editForm?.elements.namedItem("location");
    if (editAutoGeo.checked && editHost && location2 && editGeoHint) void detectGeoIp(editHost.value, location2, editGeoHint);
  });
  function openServerEdit(id) {
    const server = state2.servers.find((item) => item.id === id);
    const form = element9("#serverEditForm");
    const dialog = element9("#serverEditDialog");
    if (!server || !form || !dialog) return;
    const setValue = (name, value) => {
      const field = form.elements.namedItem(name);
      if (field) field.value = value;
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
    const message = element9("#serverEditMessage");
    if (message) message.textContent = "";
    dialog.showModal();
  }
  function closeServerEdit() {
    const form = element9("#serverEditForm");
    const dialog = element9("#serverEditDialog");
    if (form) form.elements.namedItem("ssh_password").value = "";
    dialog?.close();
  }
  element9("#serverEditClose")?.addEventListener("click", closeServerEdit);
  element9("#serverEditCancel")?.addEventListener("click", closeServerEdit);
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
    const button = element9("#serverEditSubmit");
    const message = element9("#serverEditMessage");
    if (!button || !message) return;
    const status = state2.serverStatus.find((item) => item.id === id);
    const tunnelCount = (/* @__PURE__ */ new Set([
      ...state2.tunnels.filter((tunnel) => String(tunnel.server_id || "local") === id).map((tunnel) => tunnel.id),
      ...(status?.tunnels || []).map((tunnel) => tunnel.id)
    ])).size;
    if (old && host !== old.host && tunnelCount && !window.confirm(`IP \u0633\u0631\u0648\u0631 \u0639\u0648\u0636 \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u062A\u0646\u0638\u06CC\u0645\u0627\u062A ${tunnelCount} \u062A\u0648\u0646\u0644 \u0645\u0631\u062A\u0628\u0637 \u062F\u0631 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A \u0627\u0639\u0645\u0627\u0644 \u0648 endpoint\u0647\u0627\u06CC\u0634\u0627\u0646 restart \u0645\u06CC\u200C\u0634\u0648\u0646\u062F. \u0627\u062F\u0627\u0645\u0647 \u0645\u06CC\u200C\u062F\u0647\u06CC\u061F`)) return;
    const connectionChanged = Boolean(old && (host !== old.host || user !== old.user || proxyServerId !== (old.proxy_server_id || "") || proxyLineId !== (old.proxy_line_id || "") || password));
    button.disabled = true;
    message.textContent = connectionChanged ? "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0631\u0631\u0633\u06CC SSH \u0648 \u0627\u0639\u0645\u0627\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0627\u062A\u0635\u0627\u0644\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u0630\u062E\u06CC\u0631\u0647\u0654 \u0645\u0648\u0642\u0639\u06CC\u062A \u0633\u0631\u0648\u0631 \u0628\u0631\u0627\u06CC \u0646\u0642\u0634\u0647\u2026";
    const request = api2("/api/v1/servers", { method: "POST", body: JSON.stringify({ action: "update-connection", id, host, user, location: location2, auto_geoip: autoGeoIp, proxy_server_id: proxyServerId, proxy_line_id: proxyLineId, ssh_password: password }) });
    form.elements.namedItem("ssh_password").value = "";
    try {
      const result = await request;
      const geo = result.geoip ? ` GeoIP: ${result.geoip.country_name || ""} \xB7 ${result.geoip.country_code || ""}.` : result.geoip_error ? ` GeoIP \u062A\u0634\u062E\u06CC\u0635 \u0646\u062F\u0627\u062F: ${result.geoip_error}` : "";
      if (result.rewrite_state === "pending") {
        message.textContent = `IP \u062C\u062F\u06CC\u062F \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u060C \u0627\u0645\u0627 \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u062A\u0648\u0646\u0644/\u0641\u0648\u0631\u0648\u0627\u0631\u062F/Mesh \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F \u0648 \u0648\u0636\u0639\u06CC\u062A \u0633\u0631\u0648\u06CC\u0633 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u062E\u0637\u0627: ${result.error || "\u0646\u0627\u0645\u0634\u062E\u0635"} \xB7 \u0627\u0632 \u0631\u062F\u06CC\u0641 \u0633\u0631\u0648\u0631 \xAB\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647\xBB \u0631\u0627 \u0628\u0632\u0646.${geo}`;
        await refreshAll2();
        return;
      }
      message.textContent = `\u0627\u062A\u0635\u0627\u0644 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F. ${result.updated_tunnels || 0} \u062A\u0648\u0646\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0648 ${result.restarted_endpoints || 0} \u0633\u0645\u062A \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0634\u062F.${geo}`;
      await refreshAll2();
      setTimeout(() => {
        if (element9("#serverEditDialog")?.open) closeServerEdit();
      }, 1200);
    } catch (error) {
      message.textContent = messageFrom11(error);
      await refreshAll2();
    } finally {
      button.disabled = false;
    }
  });
  const trustForm = element9("#serverMeshTrustForm");
  const trustFile = element9("#serverMeshTrustFile");
  const trustReview = element9("#serverMeshTrustReview");
  const trustCommit = element9("#serverMeshTrustCommit");
  const trustStatus = element9("#serverMeshTrustStatus");
  const trustRows = element9("#serverMeshTrustRows");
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
      for (const node of result.nodes) {
        const item = document.createElement("li");
        item.textContent = node.id + " \xB7 " + (trustLabels[node.state] || "\u0648\u0636\u0639\u06CC\u062A \u0646\u0627\u0645\u0634\u062E\u0635");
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
  const installPanel = element9("#serverForm [name=install]");
  const registerSubmit = element9("#serverRegisterSubmit");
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
    const message = element9("#serverMessage");
    if (!message) return;
    message.textContent = shouldInstall ? "\u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A \u0633\u0631\u0648\u0631 \u0648 \u0646\u0635\u0628 \u067E\u0646\u0644 \u0627\u0632 \u0637\u0631\u06CC\u0642 SSH\u2026" : "\u062F\u0631 \u062D\u0627\u0644 \u062B\u0628\u062A \u0633\u0631\u0648\u0631\u2026";
    const payload = JSON.stringify(data);
    password.value = "";
    try {
      const result = await api2("/api/v1/servers", { method: "POST", body: payload });
      const geo = result.geoip ? ` \u0645\u0648\u0642\u0639\u06CC\u062A \u0628\u0627 GeoIP: ${result.geoip.country_name || ""} \xB7 ${result.geoip.country_code || ""}.` : result.geoip_error ? ` GeoIP \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u0628\u0648\u062F\u061B \u0645\u0648\u0642\u0639\u06CC\u062A \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u062D\u0641\u0638 \u0634\u062F (${result.geoip_error}).` : "";
      form.reset();
      form.elements.namedItem("user").value = "root";
      renderRegisterAction();
      message.textContent = `${shouldInstall ? "\u0633\u0631\u0648\u0631 \u062B\u0628\u062A \u0634\u062F \u0648 \u0646\u0635\u0628 / \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F." : "\u0633\u0631\u0648\u0631 \u062B\u0628\u062A \u0634\u062F\u061B \u067E\u0646\u0644 \u0646\u0635\u0628 \u06CC\u0627 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0634\u062F."}${geo}`;
      await refreshAll2();
    } catch (error) {
      message.textContent = messageFrom11(error);
      await refreshAll2();
    }
  });
  element9("#serverRows")?.addEventListener("click", async (event) => {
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
    const button = target.closest("[data-server-action]");
    if (!button) return;
    const id = button.dataset.id || "";
    const action = button.dataset.serverAction || "";
    if (action === "edit") {
      openServerEdit(id);
      return;
    }
    if (action === "delete" && !window.confirm(`\u0633\u0631\u0648\u0631 ${id} \u0627\u0632 \u0641\u0647\u0631\u0633\u062A \u062D\u0630\u0641 \u0634\u0648\u062F\u061F`)) return;
    if (action === "install") {
      await runServerUpdate2(id, button);
      return;
    }
    button.disabled = true;
    try {
      if (action === "host-rewrite-retry") {
        const result = await api2(`/api/v1/servers/${encodeURIComponent(id)}/host-rewrite/retry`, { method: "POST", body: "{}" });
        if (result.rewrite_state === "pending") window.alert(`\u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0647\u0646\u0648\u0632 \u0645\u0639\u0648\u0642 \u0627\u0633\u062A \u0648 IP \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062D\u0641\u0638 \u0634\u062F\u0647 \u0627\u0633\u062A. \u062E\u0637\u0627: ${result.error || "\u0646\u0627\u0645\u0634\u062E\u0635"}`);
      }
      if (action === "delete") {
        const result = await api2("/api/v1/servers", { method: "POST", body: JSON.stringify({ action: "delete", id }) });
        if (Array.isArray(result?.detached_proxy_servers) && result.detached_proxy_servers.length) {
          window.alert(`\u0633\u0631\u0648\u0631 \u062D\u0630\u0641 \u0634\u062F. \u0645\u0633\u06CC\u0631 SSH \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631\u0647\u0627 \u0645\u0633\u062A\u0642\u06CC\u0645 \u0634\u062F:
${result.detached_proxy_servers.join("\n")}`);
        }
        if (Array.isArray(result?.cleanup_warnings) && result.cleanup_warnings.length) {
          window.alert(`\u0633\u0631\u0648\u0631 \u062D\u0630\u0641 \u0634\u062F\u061B \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0686\u0646\u062F \u0633\u0631\u0648\u06CC\u0633 \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F:
${result.cleanup_warnings.join("\n")}`);
        }
      } else if (action !== "host-rewrite-retry") {
        await api2(`/api/v1/servers/${encodeURIComponent(id)}/${action}`, { method: "POST", body: "{}" });
        showServerUpdateDialog2({ title: "\u0627\u062A\u0635\u0627\u0644 SSH \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A", subtitle: id, body: "\u062F\u0633\u062A\u0631\u0633\u06CC SSH \u0633\u0631\u0648\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F." });
      }
      await refreshAll2();
    } catch (error) {
      if (action === "host-rewrite-retry" && error instanceof ApiNetworkError) {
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
      button.disabled = false;
    }
  });
  element9("#serverRefresh")?.addEventListener("click", () => {
    void refreshAll2();
  });
  return { openServerEdit, closeServerEdit, detectGeoIp };
}

// web/src/panel/server-rendering.ts
function element10(selector) {
  return document.querySelector(selector);
}
function updateOptions(select, html) {
  const selected = select.value;
  select.innerHTML = html;
  select.value = selected;
}
function rewritePhaseLabel(phase) {
  const labels2 = {
    discovering: "\u0634\u0646\u0627\u0633\u0627\u06CC\u06CC \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u0645\u0642\u0635\u062F\u0647\u0627\u06CC \u0645\u0631\u062A\u0628\u0637",
    rewriting_forwards: "\u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627",
    mesh_reconcile: "\u0647\u0645\u0627\u0647\u0646\u06AF\u200C\u0633\u0627\u0632\u06CC Mesh (\u0634\u0627\u0645\u0644 Pango)"
  };
  return phase ? labels2[phase] || `\u0645\u0631\u062D\u0644\u0647\u0654 \u06AF\u0632\u0627\u0631\u0634\u200C\u0634\u062F\u0647: ${phase}` : "\u0645\u0631\u062D\u0644\u0647 \u0627\u0632 \u0633\u0631\u0648\u0631 \u06AF\u0632\u0627\u0631\u0634 \u0646\u0634\u062F\u0647";
}
function renderSharedServerRows(view) {
  const listed = new Map((view.nodes || []).map((node) => [node.id, node]));
  const counts = /* @__PURE__ */ new Map();
  for (const tunnel of view.tunnels || []) {
    const id = String(tunnel.server_id || "local");
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const pill = (value, positive, negative) => value === true ? `<span class="pill up">${positive}</span>` : value === false ? `<span class="pill warn">${negative}</span>` : '<span class="pill">\u0646\u0627\u0645\u0634\u062E\u0635</span>';
  return [...listed.values()].map((node) => {
    const central = node.id === "local";
    const local = !central && node.id === view.recipient_id;
    const roleBadge = central ? '<span class="pill server-role-badge is-core">Core \xB7 \u0645\u0631\u06A9\u0632\u06CC</span>' : '<span class="pill server-role-badge is-slave">\u0627\u0633\u0644\u06CC\u0648</span>';
    const marker = local ? '<span class="pill up server-self-badge">\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631</span>' : "";
    const count2 = node.tunnel_count === void 0 && (central || node.reachable === true) ? counts.get(node.id) ?? 0 : Number.isInteger(node.tunnel_count) ? node.tunnel_count : "\u2014";
    const rowClass = central ? "server-row server-row-core" : "server-row server-row-slave";
    return `<tr class="${rowClass}"><td data-label="\u0634\u0646\u0627\u0633\u0647"><div class="server-id-cell"><bdi class="server-id-name">${escapeHtml(central ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : node.name || node.id)}</bdi><div class="server-meta-tags">${roleBadge}${marker}</div></div></td><td data-label="\u0645\u06CC\u0632\u0628\u0627\u0646" class="code"><bdi dir="ltr">${escapeHtml(node.host || "\u2014")}</bdi></td><td data-label="SSH">${central ? '<span class="server-muted-dash">\u0645\u062D\u0644\u06CC</span>' : pill(node.reachable, "SSH \u0645\u062A\u0635\u0644", "\u062F\u0631\u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A")}</td><td data-label="\u0633\u0631\u0648\u06CC\u0633 \u067E\u0646\u0644">${pill(node.panel_active, "\u0641\u0639\u0627\u0644", "\u0628\u0631\u0631\u0633\u06CC \u0634\u0648\u062F")}</td><td>${count2}</td><td data-label="\u0646\u0633\u062E\u0647"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(node.app_version || "\u0646\u0627\u0645\u0634\u062E\u0635")}</bdi></span></td><td data-label="\u06AF\u0632\u0627\u0631\u0634 \u062A\u0644\u06AF\u0631\u0627\u0645"><span class="server-muted-dash">\u2014</span></td><td data-label="\u0639\u0645\u0644\u06CC\u0627\u062A"><span class="server-readonly-tag">\u0641\u0642\u0637 \u0645\u0634\u0627\u0647\u062F\u0647</span></td></tr>`;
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
    const proxyServerSelect = element10("#proxyServerSelect");
    if (proxyServerSelect) updateOptions(proxyServerSelect, '<option value="">\u0628\u062F\u0648\u0646 \u067E\u0631\u0648\u06A9\u0633\u06CC</option>' + options);
    const editProxySelect = element10("#serverEditForm [name=proxy_server_id]");
    if (editProxySelect) updateOptions(editProxySelect, '<option value="">\u0628\u062F\u0648\u0646 \u067E\u0631\u0648\u06A9\u0633\u06CC</option>' + options);
    const lineOptions = state2.proxyLines.filter((line) => !line.runtime_only && line.private_ready !== false).map((line) => `<option value="${escapeHtml(line.id)}">${escapeHtml(line.id)} \xB7 ${escapeHtml(line.protocol)} \xB7 ${escapeHtml(line.address)}:${escapeHtml(line.port)}</option>`).join("");
    for (const selector of ["#proxyLineSelect", "#serverEditForm [name=proxy_line_id]"]) {
      const select = element10(selector);
      if (select) updateOptions(select, '<option value="">\u0628\u062F\u0648\u0646 \u062E\u0637 \u067E\u0631\u0648\u06A9\u0633\u06CC</option>' + lineOptions);
    }
    const addForm = element10("#serverForm");
    if (addForm) addForm.hidden = !isAdmin;
    const newTunnel = element10("#newTunnel");
    if (newTunnel) newTunnel.hidden = state2.role === "viewer";
    const accountsNav = element10('[data-page="accounts"]');
    if (accountsNav) accountsNav.hidden = !isAdmin;
    const shared = state2.sharedMeshView;
    const registration = element10("#serverRegistrationCard");
    if (registration) registration.hidden = Boolean(shared) || !isAdmin;
    const notice = element10("#sharedServerNotice");
    if (notice) {
      notice.hidden = !shared;
      if (shared) {
        const stamp = shared.generated_at;
        const stale = typeof stamp !== "number" || !Number.isFinite(stamp) || stamp <= 0 || Date.now() / 1e3 - stamp > 600;
        notice.textContent = stale ? "\u0641\u0647\u0631\u0633\u062A \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u0633\u062A\u061B \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0642\u062F\u06CC\u0645\u06CC \u0628\u0627\u0634\u062F." : "\u0641\u0647\u0631\u0633\u062A \u0634\u0628\u06A9\u0647 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u0634\u0627\u0647\u062F\u0647 \u0627\u0633\u062A. \u0648\u0636\u0639\u06CC\u062A SSH \u0627\u0632 \u062F\u06CC\u062F \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u0627\u0633\u062A.";
      }
    }
    if (shared) {
      const rows2 = element10("#serverRows");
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
      const status = statusById.get(server.id);
      const servicesActive = status?.services?.every((service) => service === "active");
      const location2 = server.location === "iran" ? "\u0627\u06CC\u0631\u0627\u0646" : "\u062E\u0627\u0631\u062C \u0627\u0632 \u0627\u06CC\u0631\u0627\u0646";
      const report = reportButton(server.id, status);
      const updateProgress = state2.serverUpdateProgress[server.id];
      const proxyRoute = server.proxy_server_id ? `<span class="server-route-chip">\u0627\u0632 \u0645\u0633\u06CC\u0631 SSH <bdi dir="ltr">${escapeHtml(server.proxy_server_id)}</bdi></span>` : "";
      const proxyLine = server.proxy_line_id ? `<span class="server-route-chip">\u0627\u0632 \u062E\u0637 Xray <bdi dir="ltr">${escapeHtml(server.proxy_line_id)}</bdi></span>` : "";
      const rewriteInfo = server.host_rewrite;
      const rewrite = rewriteInfo?.state === "pending" ? `<div class="server-rewrite-box"><div class="server-rewrite-head"><span class="pill warn">\u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC \u0645\u0639\u0648\u0642 \xB7 \u0633\u0631\u0648\u06CC\u0633 \u062A\u0623\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647</span><small>\u062A\u0644\u0627\u0634\u200C\u0647\u0627: ${Number.isFinite(rewriteInfo.attempts) ? rewriteInfo.attempts : 0}</small></div><small class="server-rewrite-ips">IP \u0642\u0628\u0644\u06CC: <bdi dir="ltr">${escapeHtml(rewriteInfo.old_host || "\u2014")}</bdi> \u2190 IP \u062C\u062F\u06CC\u062F: <bdi dir="ltr">${escapeHtml(rewriteInfo.new_host || server.host)}</bdi></small><small class="server-rewrite-phase">\u0645\u0631\u062D\u0644\u0647: ${escapeHtml(rewritePhaseLabel(rewriteInfo.phase))}</small>${rewriteInfo.error ? `<small class="server-rewrite-error">\u062E\u0637\u0627: <bdi dir="auto">${escapeHtml(rewriteInfo.error)}</bdi></small>` : ""}</div>` : "";
      const actions = isAdmin ? `<div class="server-actions"><div class="server-actions-main">${rewriteInfo?.state === "pending" ? `<button class="ghost" data-server-action="host-rewrite-retry" data-id="${escapeHtml(server.id)}">\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647\u0654 \u0628\u0627\u0632\u0646\u0648\u06CC\u0633\u06CC (${Number.isFinite(rewriteInfo.attempts) ? rewriteInfo.attempts : 0})</button>` : ""}<button class="ghost" data-server-action="test" data-id="${escapeHtml(server.id)}">\u062A\u0633\u062A SSH</button><button class="ghost server-install-btn${updateProgress?.phase === "running" ? " is-running" : ""}" data-server-action="install" data-id="${escapeHtml(server.id)}" data-idle-label="${escapeHtml(updateProgress?.idleLabel || `\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0628\u0647 ${currentVersion}`)}" ${updateProgress ? "disabled" : ""}><span class="server-install-fill" aria-hidden="true"${updateProgress?.phase === "done" ? ` style="width:100%;${updateProgress.succeeded ? "background:linear-gradient(90deg,#087f78,#20b89f)" : "background:linear-gradient(90deg,#a83d44,#e35c64)"}"` : ""}></span><span class="server-install-label">${escapeHtml(updateProgress?.label || `\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0628\u0647 ${currentVersion}`)}</span></button><button class="ghost" data-server-action="edit" data-id="${escapeHtml(server.id)}">\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0627\u062A\u0635\u0627\u0644</button></div><div class="server-actions-danger"><button class="danger" data-server-action="delete" data-id="${escapeHtml(server.id)}">\u062D\u0630\u0641</button></div></div>` : '<span class="server-readonly-tag">\u0641\u0642\u0637 \u0645\u0634\u0627\u0647\u062F\u0647</span>';
      const appVersion = status?.app_version || "\u0646\u0627\u0645\u0634\u062E\u0635";
      const needsUpdate = Boolean(status?.app_version && status.app_version !== currentVersion);
      const versionCell = `<div class="server-version-stack"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(appVersion)}</bdi></span>${needsUpdate ? '<span class="pill warn">\u0646\u06CC\u0627\u0632 \u0628\u0647 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC</span>' : ""}</div>`;
      const serviceLabel = server.host_rewrite?.state === "pending" ? '<span class="pill warn">\u0648\u0636\u0639\u06CC\u062A runtime \u062A\u0623\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647</span>' : servicesActive ? '<span class="pill up">\u0641\u0639\u0627\u0644</span>' : status?.reachable ? '<span class="pill warn">\u0628\u0631\u0631\u0633\u06CC \u0634\u0648\u062F</span>' : '<span class="server-muted-dash">\u2014</span>';
      const sshLabel = status?.reachable === true ? '<span class="pill up">SSH \u0645\u062A\u0635\u0644</span>' : status?.reachable === false ? '<span class="pill down">\u062F\u0631\u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A</span>' : '<span class="pill">\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC</span>';
      const rowClasses = ["server-row", "server-row-slave", status?.reachable === false ? "is-offline" : "", rewriteInfo?.state === "pending" ? "is-pending-rewrite" : ""].filter(Boolean).join(" ");
      return `<tr class="${rowClasses}"><td data-label="\u0634\u0646\u0627\u0633\u0647"><div class="server-id-cell"><bdi dir="ltr" class="server-id-name">${escapeHtml(server.id)}</bdi><span class="pill server-role-badge is-slave">\u0627\u0633\u0644\u06CC\u0648</span></div></td><td data-label="\u0645\u06CC\u0632\u0628\u0627\u0646"><div class="server-host-cell"><bdi dir="ltr" class="server-host-addr">${escapeHtml(server.user || "root")}@${escapeHtml(server.host)}</bdi><div class="server-meta-tags"><span class="pill server-loc-pill">${location2}</span>${proxyRoute}${proxyLine}</div>${rewrite}</div></td><td data-label="SSH">${sshLabel}</td><td data-label="\u0633\u0631\u0648\u06CC\u0633 \u067E\u0646\u0644">${serviceLabel}</td><td data-label="\u062A\u0648\u0646\u0644\u200C\u0647\u0627" class="server-count-cell">${status?.tunnels?.length ?? "\u2014"}</td><td data-label="\u0646\u0633\u062E\u0647">${versionCell}</td><td data-label="\u06AF\u0632\u0627\u0631\u0634 \u062A\u0644\u06AF\u0631\u0627\u0645">${report}</td><td data-label="\u0639\u0645\u0644\u06CC\u0627\u062A">${actions}</td></tr>`;
    }).join("");
    const rows = element10("#serverRows");
    if (rows) rows.innerHTML = localRow + (remoteRows || '<tr><td colspan="8" class="empty">\u0647\u0646\u0648\u0632 \u0633\u0631\u0648\u0631 \u0645\u062F\u06CC\u0631\u06CC\u062A\u200C\u0634\u062F\u0647\u200C\u0627\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</td></tr>');
  }
  return { renderServers: renderServers2 };
}

// web/src/panel/resource-report.ts
function element11(selector) {
  return document.querySelector(selector);
}
function messageFrom12(error) {
  return error instanceof Error ? error.message : String(error);
}
function createResourceReport({ getSettings, api: api2, refreshAll: refreshAll2 }) {
  function openResourceReportDialog2(id) {
    const settings = getSettings(id);
    const selected = new Set(settings?.telegram_resource_metrics || ["cpu", "memory", "swap", "disk", "network"]);
    const dialog = element11("#resourceReportDialog");
    const form = element11("#resourceReportForm");
    if (!dialog || !form) return;
    const serverId = form.elements.namedItem("server_id");
    const enabled = form.elements.namedItem("enabled");
    if (serverId) serverId.value = id;
    const subtitle = element11("#resourceReportSubtitle");
    if (subtitle) subtitle.textContent = `${id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC \u067E\u0646\u0644" : id} \xB7 \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u0627\u062E\u0635\u200C\u0647\u0627\u06CC \u06AF\u0632\u0627\u0631\u0634`;
    if (enabled) enabled.checked = settings?.telegram_resources_enabled !== false;
    form.querySelectorAll('input[name="metric"]').forEach((input) => {
      input.checked = selected.has(input.value);
    });
    const message = element11("#resourceReportMessage");
    if (message) message.textContent = "";
    dialog.showModal();
  }
  element11("#resourceReportCancel")?.addEventListener("click", () => {
    element11("#resourceReportDialog")?.close();
  });
  element11("#resourceReportDialog")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  element11("#resourceReportForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const serverId = form.elements.namedItem("server_id")?.value || "";
    const enabled = form.elements.namedItem("enabled")?.checked ?? true;
    const metrics = [...form.querySelectorAll('input[name="metric"]:checked')].map((input) => input.value);
    const button = element11("#resourceReportSubmit");
    const message = element11("#resourceReportMessage");
    if (!button || !message) return;
    button.disabled = true;
    message.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u0630\u062E\u06CC\u0631\u0647 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A\u2026";
    try {
      await api2("/api/v1/servers/resources", {
        method: "POST",
        body: JSON.stringify({ server_id: serverId, telegram_resources_enabled: enabled, telegram_resource_metrics: metrics })
      });
      element11("#resourceReportDialog")?.close();
      await refreshAll2();
    } catch (error) {
      message.textContent = messageFrom12(error);
    } finally {
      button.disabled = false;
    }
  });
  return { openResourceReportDialog: openResourceReportDialog2 };
}

// web/src/panel/overview-globe.ts
function element12(selector) {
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
  const $2 = element12;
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
      const status = state2.serverStatus.find((x) => x.id === server.id);
      nodes.push({ id: server.id, name: server.name || server.id, host: server.host || "", city: server.geo_city || "", country: server.geo_country_name || "", lat: Number(server.geo_latitude), lon: Number(server.geo_longitude), online: status?.reachable !== false });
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
    const count2 = $2("#overviewGlobeCount");
    if (count2) count2.textContent = `${nodes.length} \u0633\u0631\u0648\u0631 \xB7 ${overviewGlobeLinks.length} \u0645\u0633\u06CC\u0631`;
    const serverList = $2("#overviewGlobeServers");
    if (serverList) serverList.innerHTML = nodes.map((n) => `<span class="globe-server-chip ${n.online ? "" : "offline"}"><i></i><span>${escapeHtml(n.name)}</span><small>${escapeHtml([n.city, n.country].filter(Boolean).join(" \xB7 ") || "\u0645\u06A9\u0627\u0646 GeoIP")}</small></span>`).join("") || "";
    const missing = state2.servers.length + 1 - nodes.length, message = $2("#overviewGlobeMessage");
    if (!message) return;
    if (document.documentElement.dataset.layoutTheme !== "atlas" && overviewGlobeWebGL?.error) {
      message.textContent = "\u0628\u0627\u0641\u062A \u0646\u0642\u0634\u0647 \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0646\u0634\u062F.";
      message.hidden = false;
    } else if (missing) {
      message.textContent = `\u0645\u06A9\u0627\u0646 GeoIP \u0628\u0631\u0627\u06CC ${missing} \u0633\u0631\u0648\u0631 \u0647\u0646\u0648\u0632 \u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u0627\u06AF\u0631 \u062A\u0627\u0632\u0647 \u062B\u0628\u062A \u0634\u062F\u0647\u060C \u0686\u0646\u062F \u0644\u062D\u0638\u0647 \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0631\u0633\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F.`;
      message.hidden = false;
    } else message.hidden = true;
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
    for (const node of overviewGlobeNodes) {
      const q = project(globeVector(node.lat, node.lon));
      if (q.z < 0) continue;
      visible.push({ node, q, label: node.name.length > 18 ? node.name.slice(0, 17) + "\u2026" : node.name });
    }
    for (const item of visible) {
      const { node, q } = item;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = node.id === "local" ? "#66e0c0" : "#7de5ef";
      ctx.globalAlpha = 0.2;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = node.id === "local" ? "#66e0c0" : "#8beaf2";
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
function element13(selector) {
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
    const box = element13("#resourceCards");
    if (!box) return;
    const samples = state2.serverStatus.filter((server) => server.resources);
    const checked = Math.max(0, ...samples.map((server) => Number(server.resources?.checked_at) || 0));
    const now = Date.now() / 1e3;
    const isFresh = (server) => server.id === "local" || Boolean(server.resources?.checked_at && now - server.resources.checked_at <= 45);
    const activeTunnels = new Set(state2.tunnels.filter((tunnel) => tunnel.health?.state === "up").map((tunnel) => tunnel.id)).size;
    const central = state2.serverStatus.find((server) => server.id === "local")?.resources;
    const download = element13("#overviewDownload");
    const upload = element13("#overviewUpload");
    const tunnelCount = element13("#overviewHeroTunnels");
    const updated = element13("#overviewUpdated");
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
    const status = (state2.serverStatus || []).find((item) => (item.id || "local") === id);
    const download = amount(status?.resources?.download_bytes_per_sec), upload = amount(status?.resources?.upload_bytes_per_sec);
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
var states = {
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
      item.append(name, " \u2014 " + (states[row.state] || states.unknown) + detail);
      list.append(item);
    }
  }
  function markFailedNode(message) {
    const prefix = message.includes(" \u2014 ") ? message.split(" \u2014 ")[0] : "";
    const targetId = prefix === "Core (local)" ? "local" : prefix;
    if (!targetId) return;
    for (const item of Array.from(list.querySelectorAll("li"))) {
      if (item.dataset.nodeId === targetId && !item.textContent?.includes("\u0646\u0627\u0645\u0648\u0641\u0642 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC")) {
        item.append(" \xB7 \u0646\u0627\u0645\u0648\u0641\u0642 \u062F\u0631 \u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC");
      }
    }
  }
  const post = (operation, body) => api2(
    "/api/v1/mesh/wg-consent-" + operation,
    { method: "POST", body: JSON.stringify(body) }
  );
  function ask(label3, key, action) {
    ticket = key;
    next = action;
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
        const message = (error instanceof Error ? error.message : "\u0627\u0631\u062A\u0628\u0627\u0637 \u0642\u0637\u0639 \u0634\u062F.") + warning;
        markFailedNode(message);
        summary.textContent = message;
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
    const data = await post("identities", {});
    if (request !== epoch) return;
    if (!data.ticket) return done();
    void post("cancel", { ticket: data.ticket }).catch(() => {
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
      check = await post("ready", { generation: expectedGeneration });
    } catch (error) {
      if (request !== epoch) return;
      const message = error instanceof Error ? error.message : "\u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
      markFailedNode(message);
      summary.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC \u067E\u06CC\u0634 \u0627\u0632 Apply \u0645\u062A\u0648\u0642\u0641 \u0634\u062F: " + message;
      return;
    }
    if (request !== epoch) return;
    if (check.nodes?.length) show({ nodes: check.nodes });
    else show({ nodes: reviewedNodes });
    if (check.generation !== expectedGeneration) {
      if (check.ticket) void post("cancel", { ticket: check.ticket }).catch(() => {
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
    const data = await post("review", {});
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
      const result = await post("enable", { ticket, generation: data.generation, confirm: true });
      if (active !== epoch) return;
      show(result);
      if (cancelled || result.result !== "complete" || !result.continue_ticket || result.generation !== data.generation) {
        if (result.continue_ticket) void post("cancel", { ticket: result.continue_ticket }).catch(() => {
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
        check = await post("ready", { ticket: result.continue_ticket, generation: data.generation, confirm: true });
      } catch (error) {
        if (active !== epoch) return;
        cancellable = false;
        actions.hidden = true;
        const message = error instanceof Error ? error.message : "\u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F.";
        markFailedNode(message);
        summary.textContent = "\u0628\u0631\u0631\u0633\u06CC \u0622\u0645\u0627\u062F\u06AF\u06CC \u067E\u06CC\u0634 \u0627\u0632 Apply \u0645\u062A\u0648\u0642\u0641 \u0634\u062F: " + message;
        return;
      }
      if (active !== epoch) return;
      if (cancelled) {
        if (check.ticket) void post("cancel", { ticket: check.ticket }).catch(() => {
        });
        cancellable = false;
        actions.hidden = true;
        summary.textContent = "\u0639\u0645\u0644\u06CC\u0627\u062A \u067E\u06CC\u0634 \u0627\u0632 Apply \u0644\u063A\u0648 \u0634\u062F. \u0645\u062C\u0648\u0632\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u0628\u0627\u0642\u06CC \u0645\u06CC\u200C\u0645\u0627\u0646\u0646\u062F \u0648 Apply \u0627\u062C\u0631\u0627 \u0646\u0634\u062F.";
        return;
      }
      if (check.generation !== data.generation) {
        if (check.ticket) void post("cancel", { ticket: check.ticket }).catch(() => {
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
  const labels2 = {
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
      result = await post(op, op === "preview" ? { scope } : { scope, ticket, confirm: true });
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
      item.append(name, " \u2014 " + labels2[row.state] + (row.boot ? " \xB7 \u0647\u0645\u0631\u0627\u0647 \u0628\u0627 \u062A\u0646\u0638\u06CC\u0645 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0647\u0646\u06AF\u0627\u0645 \u0628\u0648\u062A" : ""));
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
  function onStatus(status) {
    const noActiveMesh = status.wireguard_removed === true || !status.stale && (status.installed === false || status.state === "legacy");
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
      if (ticket) await post("cancel", { ticket });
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
      (button) => Boolean(button)
    );
    controls.forEach((button) => {
      button.disabled = true;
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
      controls.forEach((button) => {
        button.disabled = false;
      });
    }
  }
  output?.addEventListener("click", (event) => {
    const target = event.target?.closest("[data-mesh-reapply]");
    if (!target || getRole() !== "admin" || !applyButton || applyButton.disabled) return;
    applyButton.click();
  });
  syncRole();
  return { syncRole, onStatus: (status) => enrollment?.onStatus(status), isDeleting: () => false, isBuilding: () => building };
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
    const addresses = [...new Set(fields.map((field) => config[field]).filter(Boolean).map(String))];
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
function saveCachedRoutedMeshStatus(status) {
  try {
    localStorage.setItem(routedMeshCacheKey, JSON.stringify(status));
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
  const merged = new Map(state.serverStatus.map((status) => [status.id, status]));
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
function api(path2, options = {}) {
  return requestJson(path2, options, (requestPath, status, payload) => {
    if (status === 401 && (requestPath !== "/api/v1/auth/mfa/verify" || payload.restart_login)) showLogin();
    if (status === 429 && requestPath === "/api/v1/auth/mfa/verify") showLogin();
  });
}
var { renderGithubUpdate, loadGithubUpdate, loadGithubSidebar, loadGithubSettings, checkPanelGithubUpdate, runPanelUpdate } = createGithubFeatures({ state, api, page, panelVersion: () => panelVersion(), refreshAll: () => refreshAll(), renderServers: () => renderServers() });
var { loadTelegramSettings } = createTelegramSettings(api);
var { loadPanelTls } = createPanelTlsSettings(api);
var { runServerUpdate, showServerUpdateDialog } = createServerUpdates({ state, api, panelVersion: () => panelVersion(), refreshAll: () => refreshAll() });
var { loadMfaSecurity } = createMfaSecurity({ state, api, page, refreshAll: () => refreshAll() });
function showTunnelProgress(message) {
  $("#tunnelProgressLabel").textContent = message;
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
  },
  onLogout: () => {
    stopForwardLoad(true);
    assistant.clear();
    aiTokens.close();
    stopLiveEvents();
  }
});
tunnelLiveStatus = createTunnelLiveStatus((snapshot) => {
  const tunnels2 = liveSnapshotCanApply(snapshot, restMonitor.tunnels), servers = liveSnapshotCanApply(snapshot, restMonitor.servers);
  if (tunnels2 || servers) applyTunnelLiveSnapshot(snapshot, { tunnels: tunnels2, servers });
}, showLogin, (connected) => {
  tunnelEventsConnected = connected;
  if (!connected) latestTunnelLiveSnapshot = null;
  if (!$("#app").hidden) showConnection(connected ? "live" : "retrying");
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
  const button = $("#meshRoutedPlan"), output = $("#meshRoutedPlanResult");
  button.disabled = true;
  output.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u0634\u0628\u06A9\u0647\u200C\u0647\u0627\u06CC \u0633\u0631\u0648\u0631\u0647\u0627\u2026";
  try {
    const plan = await readRoutedMeshPlan(api, (phase) => {
      output.textContent = `\u062F\u0631 \u062D\u0627\u0644 \u062A\u0647\u06CC\u0647\u0654 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 Mesh: ${meshStatusPhaseLabel(phase)}\u2026`;
    });
    const routes = plan.nodes.map((node) => `<details><summary><b>${escapeHtml(node.id)}</b> \xB7 ${node.routes.length} \u0645\u0633\u06CC\u0631 \xB7 mesh <code>${escapeHtml(node.mesh_ip)}</code></summary><ul>${node.routes.map((route) => `<li><code>${escapeHtml(route.prefix)}</code> \u2190 ${route.nexthops.map((hop) => `${escapeHtml(hop.via)} (${escapeHtml(hop.interface)})`).join("\u060C ")}</li>`).join("")}</ul></details>`).join("");
    const warnings = (plan.warnings || []).map((item) => `<li>${escapeHtml(item.server || item.tunnel || "\u0634\u0628\u06A9\u0647")}: ${escapeHtml(item.reason)}</li>`).join("");
    const excluded = (plan.excluded_nodes || []).map((id) => escapeHtml(id === "local" ? "Core" : id)).join("\u060C ");
    const notices = (plan.notices || []).map((item) => `<li>${escapeHtml(item.tunnel)} (${(item.servers || []).map(escapeHtml).join("\u060C ")}): ${escapeHtml(item.reason)}</li>`).join("");
    output.innerHTML = `<p><b>${plan.ready ? "\u0634\u0628\u06A9\u0647\u0654 \u0645\u0633\u06CC\u0631\u067E\u0630\u06CC\u0631 \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A" : "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0646\u0627\u0642\u0635 \u0627\u0633\u062A"}</b> \xB7 ${plan.nodes.length} \u0633\u0631\u0648\u0631 \xB7 ${plan.eligible_tunnel_count} \u0644\u06CC\u0646\u06A9 L3 \xB7 ${plan.disconnected.length} \u0632\u0648\u062C \u062C\u062F\u0627 \u0627\u0632 \u0647\u0645</p>${excluded ? `<p>\u0646\u0648\u062F\u0647\u0627\u06CC \u0628\u062F\u0648\u0646 \u0645\u0633\u06CC\u0631 \u067E\u0627\u06CC\u0647\u060C \u062E\u0627\u0631\u062C \u0627\u0632 Mesh: ${excluded}</p>` : ""}${routes}${warnings ? `<p>\u0645\u0648\u0627\u0631\u062F \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC:</p><ul>${warnings}</ul>` : ""}${notices ? `<p>\u0644\u06CC\u0646\u06A9\u200C\u0647\u0627\u06CC \u06A9\u0646\u0627\u0631\u06AF\u0630\u0627\u0634\u062A\u0647\u200C\u0634\u062F\u0647 (\u0635\u0631\u0641\u0627\u064B \u0627\u0637\u0644\u0627\u0639):</p><ul>${notices}</ul>` : ""}`;
  } catch (error) {
    output.textContent = `\u0633\u0627\u062E\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F: ${errorMessage(error)}`;
  } finally {
    button.disabled = false;
  }
};
function meshStatusPhaseLabel(phase) {
  const [key, ...parts] = String(phase || "mesh.status.phase.check_topology").split(":");
  return window.avatunLanguage?.t(key, { server: parts[0] || "", profile: parts.slice(1).join(":") }) || key;
}
function meshStatusRepairHtml(status) {
  const ids = new Set(status.retryable_links || []);
  if (!ids.size) return "";
  const name = (id) => id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : state.servers.find((server) => server.id === id)?.name || id;
  const affected = (status.links || []).filter((link) => ids.has(link.id)).map((link) => `${name(link.a)} \u2194 ${name(link.b)}`).join("\u060C ");
  return `<div class="mesh-routed-issue"><span>${affected ? `\u0622\u0632\u0645\u0648\u0646 \u0627\u062A\u0635\u0627\u0644 WireGuard \u0628\u0631\u0627\u06CC ${escapeHtml(affected)} \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F` : `\u0622\u0632\u0645\u0648\u0646 \u0627\u062A\u0635\u0627\u0644 ${ids.size} \u0644\u06CC\u0646\u06A9 WireGuard \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F`}</span></div>`;
}
function rememberRoutedMeshStatus(status, merge = false) {
  const current = state.routedMesh;
  if (current?.publication != null && status.publication != null && status.publication < current.publication) return false;
  state.routedMesh = merge ? { ...current || { nodes: [] }, ...status, wireguard_removed: status.wireguard_removed } : status;
  saveCachedRoutedMeshStatus(state.routedMesh);
  return true;
}
function renderRoutedMeshStatus(status, cached = false) {
  if (status && !cached) meshMaintenance.onStatus(status);
  const output = $("#meshRoutedPlanResult");
  if (output && !meshMaintenance.isDeleting()) {
    if (!status) {
      output.className = "mesh-routed-result";
      output.textContent = "\u0647\u0646\u0648\u0632 \u0648\u0636\u0639\u06CC\u062A\u06CC \u0630\u062E\u06CC\u0631\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0628\u0631\u0627\u06CC \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647\u060C \xAB\u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC Mesh\xBB \u0631\u0627 \u0628\u0632\u0646.";
    } else if (status.wireguard_removed) {
      output.className = "mesh-routed-result";
      output.textContent = "\u0645\u0634 \u0641\u0639\u0627\u0644 WireGuard \u062D\u0630\u0641 \u0634\u062F\u061B \u0648\u0636\u0639\u06CC\u062A \u0646\u0647\u0627\u06CC\u06CC \u0646\u0648\u062F\u0647\u0627 \u062F\u0631 \u062D\u0627\u0644 \u0628\u0627\u0632\u062E\u0648\u0627\u0646\u06CC \u0627\u0633\u062A.";
    } else if (status.installed === false) {
      output.className = "mesh-routed-result is-incomplete";
      output.innerHTML = `<div class="mesh-routed-overview"><b>\u0645\u0634 \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A</b><span>\u0647\u06CC\u0686 \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 \u0645\u0634 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631\u0647\u0627 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F</span>${cached ? '<span class="pill warn">\u0622\u062E\u0631\u06CC\u0646 \u0648\u0636\u0639\u06CC\u062A \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u062F\u0631 \u0627\u06CC\u0646 \u0645\u0631\u0648\u0631\u06AF\u0631</span>' : ""}</div>`;
    } else if (Array.isArray(status.nodes)) {
      const nodeCards = status.nodes.map((node) => `<div class="mesh-routed-node"><b><bdi dir="ltr">${escapeHtml(node.id)}</bdi></b><code dir="ltr">${escapeHtml(node.mesh_ip)}</code><span class="pill ${node.active ? "up" : "down"}">${node.active === true ? "\u0645\u0633\u06CC\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F" : node.active === false ? "\u0645\u0633\u06CC\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F" : "\u0628\u0631\u0631\u0633\u06CC \u0646\u0634\u062F\u0647"}</span></div>`).join(""), stale = status.stale_profiles?.length || 0, routeDrift = status.nodes.filter((node) => !node.configured).length, drift = stale ? `${stale} \u067E\u0631\u0648\u0641\u0627\u06CC\u0644 \u0642\u062F\u06CC\u0645\u06CC \u0628\u0627\u0642\u06CC \u0645\u0627\u0646\u062F\u0647` : routeDrift ? `\u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC Mesh \u0631\u0648\u06CC ${routeDrift} \u0633\u0631\u0648\u0631 \u0628\u0627 \u0637\u0631\u062D \u0641\u0639\u0644\u06CC \u0647\u0645\u06AF\u0627\u0645 \u0646\u06CC\u0633\u062A` : "", age = status.age_seconds == null ? "" : `${Math.floor(status.age_seconds / 60)} \u062F\u0642\u06CC\u0642\u0647 \u067E\u06CC\u0634`, freshness = status.refreshing ? '<span class="pill">\u062F\u0631 \u062D\u0627\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u062F\u0631 \u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC\u2026</span>' : status.stale ? '<span class="pill warn">\u062F\u0627\u062F\u0647\u0654 \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u0642\u062F\u06CC\u0645\u06CC \u0627\u0633\u062A</span>' : status.updated_at ? `<span class="mesh-routed-freshness">\u0622\u062E\u0631\u06CC\u0646 \u0628\u0631\u0631\u0633\u06CC ${escapeHtml(age || "\u0647\u0645\u06CC\u0646 \u062D\u0627\u0644\u0627")}</span>` : "";
      output.className = `mesh-routed-result ${status.applied ? "is-ready" : "is-incomplete"}${status.stale ? " is-stale" : ""}`;
      output.innerHTML = `<div class="mesh-routed-overview"><span class="pill ${status.applied ? "up" : "warn"}">${status.state === "legacy" ? "\u0645\u0634 \u0642\u062F\u06CC\u0645\u06CC\u061B \u0645\u0647\u0627\u062C\u0631\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F\u0647" : status.state === "mixed" ? status.forwarding_verified ? "\u0645\u0633\u06CC\u0631\u0647\u0627\u06CC WireGuard \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F\u061B \u0645\u0634 \u0642\u062F\u06CC\u0645\u06CC \u0628\u0627\u0642\u06CC \u0627\u0633\u062A" : "\u0645\u0647\u0627\u062C\u0631\u062A \u0645\u0634 \u06A9\u0627\u0645\u0644 \u0646\u06CC\u0633\u062A" : status.state === "unknown" ? "\u0648\u0636\u0639\u06CC\u062A \u0645\u0634 \u0642\u0627\u0628\u0644 \u062A\u0623\u06CC\u06CC\u062F \u0646\u06CC\u0633\u062A" : status.applied ? "\u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0645\u0634 WireGuard \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F" : "\u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u0645\u0634 \u06A9\u0627\u0645\u0644 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F"}</span><span>${status.node_count ?? status.nodes.length} \u0633\u0631\u0648\u0631</span><span>${status.active_link_count ?? 0} \u0627\u0632 ${status.link_count ?? status.links?.length ?? 0} \u0644\u06CC\u0646\u06A9 Mesh</span><span>${status.verified_route_count ?? 0} \u0627\u0632 ${status.route_count ?? 0} \u0645\u0633\u06CC\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F</span>${freshness}${status.last_error ? `<span class="pill down">\u062E\u0637\u0627\u06CC \u0622\u062E\u0631\u06CC\u0646 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC: ${escapeHtml(status.last_error)}</span>` : ""}${cached ? '<span class="pill warn">\u06A9\u0634 \u0645\u0631\u0648\u0631\u06AF\u0631</span>' : ""}${status.excluded_nodes?.length ? `<span class="pill">\u062E\u0627\u0631\u062C \u0627\u0632 Mesh: ${escapeHtml(status.excluded_nodes.map((id) => id === "local" ? "Core" : id).join("\u060C "))}</span>` : ""}${drift ? `<span class="pill warn">${escapeHtml(drift)}</span>` : ""}</div>${meshStatusRepairHtml(status)}<div class="mesh-routed-nodes">${nodeCards}</div>`;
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
  const button = $("#meshRoutedStatus"), output = $("#meshRoutedPlanResult");
  state.routedMeshBusy = true;
  if (button) button.disabled = true;
  if (output && !meshMaintenance.isDeleting()) output.textContent = "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC cache Mesh \u0627\u0632 \u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC\u2026";
  const readLive = async () => {
    const status = await readRoutedMeshStatus(api, (phase) => {
      if (output && !meshMaintenance.isDeleting()) output.textContent = `\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0648\u0636\u0639\u06CC\u062A Mesh: ${meshStatusPhaseLabel(phase)}\u2026`;
    });
    rememberRoutedMeshStatus({ ...status, stale: false, refreshing: false, updated_at: Math.floor(Date.now() / 1e3), age_seconds: 0, last_error: null });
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
    if (button) button.disabled = false;
  }
}
var meshMaintenance = createMeshMaintenance({ api, getRole: () => state.role, refreshStatus: (status) => refreshRoutedMeshStatus(status), t: (key, values) => window.avatunLanguage?.t(key, values) || key });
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
  showConnection("syncing");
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
    showConnection(tunnelEventsConnected ? "live" : "polling");
    $("#globalError").textContent = "";
  } catch (e) {
    showConnection("failed");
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
  const status = (item, service, isLine = false) => {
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
    const button = $(selector);
    button.dataset.readOnly = String(readOnly);
    button.disabled = readOnly || button.dataset.busy === "true";
  };
  setReadOnly("#proxyLineSubmit", localLocked);
  setReadOnly("#proxyForwardSubmit", serverSelect.value === "local" && localLocked);
  $("#proxyLineRows").innerHTML = state.proxyLines.map((line) => `<tr><td class="code">${escapeHtml(line.id)}<br><small>${escapeHtml(line.label || "")}</small></td><td>${escapeHtml(line.protocol)}</td><td class="code">${escapeHtml(endpoint3(line.address, line.port))}</td><td>${status(line, state.xrayStatus, true)}</td><td>${line.runtime_only || localLocked || line.private_ready === false ? "<small>\u0641\u0642\u0637 \u0646\u0645\u0627\u06CC\u0634</small>" : `<button class="danger" data-proxy-line-delete="${escapeHtml(line.id)}">\u062D\u0630\u0641</button>`}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">${state.proxyStatusError ? "\u0641\u0647\u0631\u0633\u062A \u062E\u0637\u200C\u0647\u0627 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." : "\u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u062E\u0637\u06CC \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A."}</td></tr>`;
  const selected = state.proxyStatusHost === serverSelect.value, forwardService = selected ? state.proxyXrayStatus : null;
  const forwardBadge = $("#proxyForwardServiceState");
  const forwardInventory = serverSelect.value === "local" && selected ? localInventory : proxyServicePresentation(forwardService, { pending: !selected });
  forwardBadge.className = "pill " + forwardInventory.tone;
  forwardBadge.textContent = "Xray \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0634\u0646\u0648\u062F: " + forwardInventory.label;
  const items = selected ? state.proxyForwards : [];
  $("#proxyForwardRows").innerHTML = items.map((item) => {
    const serverId = item.server_id || "local";
    const readOnly = Boolean(item.runtime_only || serverId === "local" && localLocked);
    return `<tr><td class="code">${escapeHtml(item.id)}</td><td>${escapeHtml(serverId === "local" ? "\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631" : serverId)}</td><td class="code">${escapeHtml(endpoint3(item.listen_ip, item.listen_port))} \xB7 ${escapeHtml(String(item.network || "").toUpperCase())}</td><td class="code">${escapeHtml(endpoint3(item.target_host, item.target_port))}</td><td>${escapeHtml(item.line_id)}</td><td>${status(item, forwardService)}</td><td>${readOnly ? "<small>\u0641\u0642\u0637 \u0646\u0645\u0627\u06CC\u0634</small>" : `<button class="danger" data-proxy-forward-delete="${escapeHtml(item.id)}" data-server="${escapeHtml(serverId)}">\u062D\u0630\u0641</button>`}</td></tr>`;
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
    const nodes = [...new Map(all.map((t) => [String(t.server_id || "local"), t])).values()], local = nodes.find((t) => String(t.server_id || "local") === "local") || nodes[0], remote = nodes.find((t) => t !== local), server = remote && state.servers.find((s) => s.id === remote.server_id), host = server?.host || remote?.metadata?.outer_local || remote?.metadata?.peer || local?.metadata?.outer_peer || local?.metadata?.peer || "\u0645\u0642\u0635\u062F \u062B\u0628\u062A\u200C\u0634\u062F\u0647", serverName = server?.name || server?.id || remote?.server_id || "\u0645\u0642\u0635\u062F \u062A\u0648\u0646\u0644", pairKey = remote ? [String(local?.server_id || "local"), String(remote.server_id || "local")].sort().join("|") : "", type = [...new Set(all.map(tunnelType))].join(" + "), desiredLabel = pendingTunnelDesiredLabel(all), pending = Boolean(all.some((t) => t.desired_update?.pending)), isUp = !pending && all.some((t) => t.health?.state === "up"), live = all.every((t) => t.live?.active !== false), rtts = all.map((t) => t.health?.rtt_ms).filter((x) => x != null), rtt = rtts.length ? Math.max(...rtts) : null, localIp = tunnelEndpointIp(local) || "\u2014", remoteIp = tunnelEndpointIp(remote) || local?.health?.interface_peer_ip || local?.health?.tun_peer_ip || "\u2014", direction = tunnelType(local).startsWith("Backhaul") ? local?.mode === "client" ? "\u062F\u0627\u06CC\u0631\u06A9\u062A" : "\u0631\u06CC\u0648\u0631\u0633" : "\u062F\u0648\u0637\u0631\u0641\u0647", status = pending ? '<span class="pill warn">IP \u0645\u0637\u0644\u0648\u0628 \u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0647 \xB7 runtime \u062A\u0623\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647</span>' : statusPill({ state: isUp ? "up" : all.some((t) => t.health?.state === "down") ? "down" : "monitor-only" }, live, tunnelInactiveReason(all)), menus = `<select aria-label="\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644 ${escapeHtml(id)} \u0631\u0648\u06CC \u0647\u0645\u0647 \u0633\u0631\u0648\u0631\u0647\u0627" data-tunnel="${escapeHtml(id)}"><option value="">\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644</option><option value="edit">\u0648\u06CC\u0631\u0627\u06CC\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A</option><option value="logs">\u06AF\u0632\u0627\u0631\u0634 \u0633\u0631\u0648\u06CC\u0633</option><option value="start">\u0634\u0631\u0648\u0639 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="restart">\u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="stop">\u062A\u0648\u0642\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="delete">\u062D\u0630\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option></select>`;
    return `<article class="tunnel-card ${isUp ? "" : "is-down"}"><div class="tunnel-card-top"><button type="button" class="tunnel-peer mesh-pair-select" ${pairKey ? `data-mesh-select-pair="${escapeHtml(pairKey)}"` : "disabled"}><span class="tunnel-led"></span><span class="tunnel-peer-name">${escapeHtml(serverName)}</span><span class="tunnel-peer-host">${escapeHtml(host)}</span></button><div class="tunnel-badges"><span class="tunnel-badge">${escapeHtml(type)}</span><span class="tunnel-badge type">${escapeHtml(direction)}</span></div></div><div class="tunnel-card-bottom"><div class="tunnel-metrics">${status}<span>${rtt === null ? "\u2014" : escapeHtml(rtt) + " ms"}</span><span class="muted">${escapeHtml(id)}</span></div><div class="tunnel-detail"><b>\u0645\u0648\u062C\u0648\u062F\u06CC \u0641\u0639\u0644\u06CC:</b> <span dir="ltr">${escapeHtml(localIp)}</span> \u21C4 <span dir="ltr">${escapeHtml(remoteIp)}</span></div>${pending ? `<div class="tunnel-detail"><b>IP \u0645\u0637\u0644\u0648\u0628 (\u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0647):</b> ${escapeHtml(desiredLabel || "\u0647\u0646\u0648\u0632 \u0627\u0639\u0645\u0627\u0644 \u0646\u0634\u062F\u0647")}</div>` : ""}</div><div class="tunnel-card-actions">${menus}</div></article>`;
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
  const canvas = $(".mesh-canvas"), button = $("#mesh3dToggle");
  canvas?.classList.toggle("is-3d", mesh3d);
  if (button) {
    button.textContent = mesh3d ? "\u062D\u0627\u0644\u062A \u062F\u0648\u0628\u0639\u062F\u06CC" : "\u062D\u0627\u0644\u062A \u0633\u0647\u200C\u0628\u0639\u062F\u06CC";
    button.setAttribute("aria-pressed", String(mesh3d));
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
  if (!query) return new Set(allNodes.map((node) => node.id));
  const matches = new Set(allNodes.filter((node) => `${node.name} ${node.id} ${node.host} ${state.routedMesh?.nodes?.find((item) => item.id === node.id)?.mesh_ip || ""}`.toLocaleLowerCase("fa-IR").includes(query)).map((node) => node.id));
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
  const visible = meshSearchNodeIds(allNodes, meshPairGroups), nodes = allNodes.filter((node) => visible.has(node.id));
  const groupByKey = new Map(meshPairGroups.map((group) => [group.key, group]));
  const rows = nodes.map((a) => `<tr><th scope="row" title="${escapeHtml(a.name)}"><button class="mesh-matrix-server ${selectedMeshNode === a.id ? "selected" : ""}" type="button" data-mesh-select-node="${escapeHtml(a.id)}">${escapeHtml(a.name)}</button></th>${nodes.map((b) => {
    if (a.id === b.id) return '<td><button class="mesh-matrix-cell" type="button" disabled aria-label="\u0647\u0645\u0627\u0646 \u0633\u0631\u0648\u0631">\u2014</button></td>';
    const group = groupByKey.get([a.id, b.id].sort().join("|"));
    if (!group) return '<td><button class="mesh-matrix-cell" type="button" disabled aria-label="\u0627\u0631\u062A\u0628\u0627\u0637\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647">\xB7</button></td>';
    const selected = selectedMeshPair === group.key && !selectedMeshNode;
    return `<td><button class="mesh-matrix-cell ${group.status} ${selected ? "selected" : ""}" type="button" data-mesh-select-pair="${escapeHtml(group.key)}" aria-label="${escapeHtml(a.name)} \u0648 ${escapeHtml(b.name)}: ${group.count} \u062A\u0648\u0646\u0644\u060C ${group.up} \u0628\u0631\u0642\u0631\u0627\u0631">${group.count}</button></td>`;
  }).join("")}</tr>`).join("");
  const headings = nodes.map((node) => `<th scope="col" title="${escapeHtml(node.name)}"><button class="matrix-col-label ${selectedMeshNode === node.id ? "selected" : ""}" type="button" data-mesh-select-node="${escapeHtml(node.id)}">${escapeHtml(node.name)}</button></th>`).join("");
  box.innerHTML = nodes.length ? `<table class="mesh-matrix" aria-label="\u0645\u0627\u062A\u0631\u06CC\u0633 \u0627\u0631\u062A\u0628\u0627\u0637 ${nodes.length} \u0633\u0631\u0648\u0631"><thead><tr><th scope="col" class="matrix-corner">\u0633\u0631\u0648\u0631 / \u06A9\u062F \u0631\u0646\u06AF</th>${headings}</tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">\u0633\u0631\u0648\u0631\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.</div>';
}
function topologyServers() {
  return state.sharedMeshView ? (state.sharedMeshView.nodes || []).filter((node) => node.id !== "local") : state.servers;
}
function renderMeshGraph() {
  const svg = $("#meshGraph");
  const shared = !!state.sharedMeshView, root = document.querySelector('[data-page-view="mesh"] .mesh-redesign');
  root?.classList.toggle("shared-mesh-mode", shared);
  svg.classList.toggle("shared-readonly", shared);
  document.querySelectorAll('[data-page-view="mesh"] .mesh-tools,[data-page-view="mesh"] .mesh-view-toolbar,[data-page-view="mesh"] .mesh-hint,.mesh-routed-card').forEach((el) => el.hidden = shared);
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
    let node = nodes.get(id);
    if (!node) {
      const line = state.proxyLines.find((item) => item.id === lineId);
      node = { id, name: "Xray \xB7 " + lineId, host: line ? `${line.protocol} \xB7 ${line.address}:${line.port}` : "\u062E\u0637 Xray \u062B\u0628\u062A\u200C\u0646\u0634\u062F\u0647", registered: false, location: "abroad", kind: "proxy-line" };
      nodes.set(id, node);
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
    const targetHost = String(forward.target_host || "\u0645\u0642\u0635\u062F \u0646\u0627\u0645\u0634\u062E\u0635"), matched = [...nodes.values()].find((node) => node.registered && normalizedHost(node.host) === normalizedHost(targetHost));
    let target = matched?.id;
    if (!target) {
      target = "proxy-target:" + source + ":" + forward.id;
      if (!nodes.has(target)) nodes.set(target, { id: target, name: "\u0645\u0642\u0635\u062F \xB7 " + (forward.id || ""), host: `${targetHost}:${forward.target_port || ""}`, registered: false, location: "abroad", kind: "proxy-target" });
    }
    edges.push({ id: "proxy-forward:" + forward.id + ":via", source, target: lineNode, kind: "proxy-forward", label: `${source === "local" ? "\u0645\u0631\u06A9\u0632\u06CC" : source} \u2192 \u062E\u0637 ${lineId}` });
    edges.push({ id: "proxy-forward:" + forward.id + ":target", source: lineNode, target, kind: "proxy-forward", label: `${forward.id} \xB7 ${String(forward.network || "tcp").toUpperCase()} ${forward.listen_port} \u2192 ${targetHost}:${forward.target_port}` });
  }
  const servers = [...nodes.values()].filter((node) => node.registered), groups = /* @__PURE__ */ new Map();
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
    const tunnelIds = [...new Set(group.tunnelEdges.map((edge) => edge.id))], tunnelHealth = tunnelIds.map((id) => state.tunnels.filter((tunnel) => tunnel.id === id)), upTunnels = tunnelHealth.filter((items) => items.some((tunnel) => tunnel.health?.state === "up")).length, downTunnels = tunnelHealth.filter((items) => items.length && items.every((tunnel) => ["down", "error"].includes(tunnel.health?.state || ""))).length, upMesh = group.meshLinks.filter((link) => link.active === true).length, count2 = tunnelIds.length + group.meshLinks.length, up = upTunnels + upMesh, down = downTunnels + group.meshLinks.filter((link) => link.active === false).length, status = up === count2 ? "good" : up ? "partial" : down === count2 ? "down" : "unknown";
    return { ...group, tunnelIds, count: count2, up, down, status };
  });
  if (selectedMeshPair && !groups.has(selectedMeshPair)) selectedMeshPair = null;
  const W = 1520, H = Math.max(940, 920 + Math.max(0, servers.length - 8) * 14), cx = W / 2, cy = H / 2, ring = Math.max(1, servers.length - 1), rx = Math.min(630, Math.max(390, ring * 190 / (2 * Math.PI))), ry = Math.min(420, Math.max(270, ring * 150 / (2 * Math.PI))), defaultPos = /* @__PURE__ */ new Map([["local", { x: cx, y: cy }]]);
  servers.filter((node) => node.id !== "local").forEach((node, index, arr) => {
    const angle = arr.length === 1 ? Math.PI : -Math.PI / 2 + 2 * Math.PI * index / arr.length;
    defaultPos.set(node.id, { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
  });
  for (const node of servers) {
    const saved = meshPositions[node.id];
    if (!saved || !Number.isFinite(Number(saved.x)) || !Number.isFinite(Number(saved.y))) meshPositions[node.id] = defaultPos.get(node.id) || { x: cx, y: cy };
    else meshPositions[node.id] = { x: Math.max(115, Math.min(W - 115, Number(saved.x))), y: Math.max(125, Math.min(H - 125, Number(saved.y))) };
  }
  const positions = new Map(servers.map((node) => [node.id, meshPositions[node.id] || { x: cx, y: cy }])), visible = meshSearchNodeIds(servers, meshPairGroups), visibleGroups = meshPairGroups.filter((group) => visible.has(group.a) && visible.has(group.b));
  const shownNodeText = new Map(servers.map((node) => {
    const label3 = Array.from(node.name || node.id), host = Array.from(node.host || ""), meshIp = state.routedMesh?.nodes?.find((item) => item.id === node.id)?.mesh_ip || "";
    return [node.id, { label: label3.length > 25 ? label3.slice(0, 23).join("") + "\u2026" : label3.join(""), host: host.length > 48 ? host.slice(0, 47).join("") + "\u2026" : host.join(""), meshIp }];
  }));
  const viewportNodes = servers.map((node) => ({ ...positions.get(node.id), ...shownNodeText.get(node.id) }));
  let body = "";
  for (const group of visibleGroups) {
    const a = positions.get(group.a), b = positions.get(group.b), nodeA = nodes.get(group.a), nodeB = nodes.get(group.b);
    if (!a || !b || !nodeA || !nodeB) continue;
    const selected = selectedMeshPair === group.key && !selectedMeshNode, dx = b.x - a.x, dy = b.y - a.y, length = Math.max(1, Math.hypot(dx, dy)), nx = -dy / length, ny = dx / length, mx = (a.x + b.x) / 2 + nx * 16, my = (a.y + b.y) / 2 + ny * 16, d = `M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`, label3 = `${group.count} \u062A\u0648\u0646\u0644 \xB7 ${group.up} \u0628\u0631\u0642\u0631\u0627\u0631`, width = Math.max(126, Math.min(210, label3.length * 7.2 + 28)), status = group.status === "good" ? "up" : group.status === "down" ? "down" : group.status === "partial" ? "partial" : "unknown";
    body += `<g class="mesh-link grouped ${status} ${selected ? "selected" : ""}" data-mesh-select-pair="${escapeHtml(group.key)}" tabindex="0" role="button" aria-label="${escapeHtml(nodeA.name)} \u0648 ${escapeHtml(nodeB.name)}\u060C ${group.count} \u062A\u0648\u0646\u0644\u060C ${group.up} \u0628\u0631\u0642\u0631\u0627\u0631"><title>${escapeHtml(nodeA.name)} \u2194 ${escapeHtml(nodeB.name)} \xB7 ${label3}</title><path class="mesh-edge-hit" d="${d}"/><path class="mesh-edge grouped ${status}" d="${d}"/><rect class="mesh-edge-label-bg grouped" x="${mx - width / 2}" y="${my - 17}" width="${width}" height="34" rx="12"/><text class="mesh-edge-label grouped" x="${mx}" y="${my + 1}">${escapeHtml(label3)}</text></g>`;
  }
  for (const node of servers) {
    if (!visible.has(node.id)) continue;
    const point = positions.get(node.id);
    if (!point) continue;
    const local = node.id === "local", kind = local ? "central" : node.location === "iran" ? "iran" : "abroad", status = local ? "online" : state.serverStatus.find((item) => item.id === node.id)?.reachable === true ? "online" : state.serverStatus.find((item) => item.id === node.id)?.reachable === false ? "offline" : "unknown", text = shownNodeText.get(node.id), selected = selectedMeshNode === node.id;
    body += `<g class="mesh-node-card-wrap ${selected ? "selected" : ""}" data-mesh-drag="${escapeHtml(node.id)}" data-node="${escapeHtml(node.id)}" tabindex="0" role="button" aria-label="\u0627\u0646\u062A\u062E\u0627\u0628 ${escapeHtml(node.name)} ${escapeHtml(node.host)}"><title>${escapeHtml(node.name)} \xB7 ${escapeHtml(node.host || "")}</title><g transform="translate(${point.x} ${point.y})"><rect x="-88" y="-112" width="176" height="192" fill="transparent" pointer-events="all"/><g transform="translate(0 -56) scale(.5)">${meshServerArt(kind)}</g><circle class="mesh-node-status ${status}" cx="67" cy="-102" r="5"/><text class="mesh-node-label" x="0" y="9">${escapeHtml(text.label)}</text><text class="mesh-node-host" x="0" y="28">${escapeHtml(text.host)}</text>${text.meshIp ? `<text class="mesh-node-meship" x="0" y="45">Mesh \xB7 ${escapeHtml(text.meshIp)}</text>` : ""}<text class="mesh-node-meta" x="0" y="${text.meshIp ? 62 : 47}">${meshPairGroups.filter((group) => group.a === node.id || group.b === node.id).length} \u0627\u0631\u062A\u0628\u0627\u0637 \xB7 ${local ? "\u067E\u0646\u0644 \u0641\u0639\u0627\u0644" : status === "online" ? "\u0622\u0646\u0644\u0627\u06CC\u0646" : status === "offline" ? "\u0642\u0637\u0639" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u06CC\u0634"}</text></g></g>`;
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
  const endpoints = state.tunnels.filter((tunnel) => tunnel.id === id), states2 = endpoints.map((tunnel) => tunnel.health?.state || "unknown"), upCount = states2.filter((value) => value === "up").length, downCount = states2.filter((value) => value === "down" || value === "error").length, status = upCount === states2.length && states2.length ? "up" : upCount && downCount ? "partial" : upCount ? "warn" : downCount === states2.length && states2.length ? "down" : "unknown", statusText = status === "up" ? "\u0628\u0631\u0642\u0631\u0627\u0631" : status === "partial" ? "\u0646\u0627\u0642\u0635" : status === "warn" ? "\u06CC\u06A9\u200C\u0637\u0631\u0641\u0647" : status === "down" ? "\u0642\u0637\u0639" : "\u0646\u0627\u0645\u0634\u062E\u0635", pings = endpoints.map((tunnel) => Number(tunnel.health?.rtt_ms)).filter(Number.isFinite), local = endpoints.find((tunnel) => String(tunnel.server_id || "local") === "local") || endpoints[0], remote = endpoints.find((tunnel) => String(tunnel.server_id || "local") !== "local") || endpoints[1], localIp = tunnelEndpointIp(local) || local?.health?.interface_local_ip || "\u2014", remoteIp = String(local?.metadata?.tun_remote || "").split("/")[0] || tunnelEndpointIp(remote) || local?.health?.interface_peer_ip || local?.health?.tun_peer_ip || "\u2014", type = [...new Set(endpoints.map(tunnelType))].join(" + "), peerAction = pairKey ? `<button type="button" class="mesh-detail-peer" data-mesh-select-pair="${escapeHtml(pairKey)}">${escapeHtml(peerName || id)}</button>` : `<strong>${escapeHtml(peerName || id)}</strong>`;
  return `<article class="mesh-detail-tunnel"><div>${peerAction}<small>${escapeHtml(type)} \xB7 \u067E\u06CC\u0646\u06AF ${pings.length ? Math.max(...pings).toFixed(1) + " ms" : "\u2014"}</small></div><span class="pill ${status === "up" ? "up" : status === "down" ? "down" : status === "partial" ? "warn" : ""} mesh-detail-status">${statusText}</span><code>${escapeHtml(localIp)} \u21C4 ${escapeHtml(remoteIp)}</code>${meshTunnelOperation(id)}</article>`;
}
function renderMeshInspector() {
  const box = $("#meshInspector"), selectedGroup = meshPairGroups.find((group) => group.key === selectedMeshPair);
  if (selectedMeshPair && !selectedGroup) selectedMeshPair = null;
  if (selectedGroup && !selectedMeshNode) {
    const a = state.servers.find((server) => server.id === selectedGroup.a), b = state.servers.find((server) => server.id === selectedGroup.b), name = (id) => id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : state.servers.find((server) => server.id === id)?.name || id, displayTypes = [...new Set(selectedGroup.tunnelIds.flatMap((id) => state.tunnels.filter((tunnel) => tunnel.id === id).map(tunnelType)).concat(selectedGroup.meshLinks.map(() => "WireGuard Mesh")))], items = selectedGroup.tunnelIds.map((id) => renderMeshTunnelDetail(id, id, null)).join(""), routes = selectedGroup.meshLinks.map((link) => `<article class="mesh-detail-tunnel"><div><strong>WireGuard Mesh</strong><small>\u0644\u06CC\u0646\u06A9 \u0634\u0628\u06A9\u0647\u0654 \u0628\u06CC\u0646 \u062F\u0648 \u0633\u0631\u0648\u0631</small></div><span class="pill ${link.active ? "up" : "down"} mesh-detail-status">${link.active === true ? "\u0628\u0631\u0642\u0631\u0627\u0631" : link.active === false ? "\u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F" : "\u0628\u0631\u0631\u0633\u06CC \u0646\u0634\u062F\u0647"}</span><code>${escapeHtml(link.locals?.[selectedGroup.a] || a?.mesh_ip || "\u2014")} \u21C4 ${escapeHtml(link.locals?.[selectedGroup.b] || b?.mesh_ip || "\u2014")}</code></article>`).join(""), up = selectedGroup.up;
    box.className = "mesh-inspector";
    box.innerHTML = `<div class="mesh-inspector-title"><small>\u0627\u0631\u062A\u0628\u0627\u0637 \u06AF\u0631\u0648\u0647\u200C\u0628\u0646\u062F\u06CC\u200C\u0634\u062F\u0647</small><strong>${escapeHtml(name(selectedGroup.a))} \u2194 ${escapeHtml(name(selectedGroup.b))}</strong><div class="mesh-inspector-types">${displayTypes.map((type) => `<span class="mesh-type-chip">${escapeHtml(type)}</span>`).join("") || '<span class="mesh-type-chip">\u0628\u062F\u0648\u0646 \u0646\u0648\u0639 \u062A\u0648\u0646\u0644</span>'}</div></div><div class="mesh-inspector-summary"><b>${selectedGroup.count} \u062A\u0648\u0646\u0644 \xB7 ${up} \u0628\u0631\u0642\u0631\u0627\u0631</b><span>${selectedGroup.count - up} \u0642\u0637\u0639 \u06CC\u0627 \u0646\u0627\u0645\u0634\u062E\u0635</span></div><div class="mesh-detail-list">${items}${routes}</div>`;
  } else if (selectedMeshNode) {
    const local = selectedMeshNode === "local", server = state.servers.find((item) => item.id === selectedMeshNode), status = state.serverStatus.find((item) => item.id === selectedMeshNode), meshNode = state.routedMesh?.nodes?.find((item) => item.id === selectedMeshNode), name = local ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : server?.name || server?.id || selectedMeshNode, host = local ? $("#panelHost").value.trim() || "\u0633\u0631\u0648\u0631 \u067E\u0646\u0644" : server?.host || "\u0622\u062F\u0631\u0633 \u062B\u0628\u062A\u200C\u0646\u0634\u062F\u0647", groups = meshPairGroups.filter((group) => group.a === selectedMeshNode || group.b === selectedMeshNode), tunnelRows = groups.flatMap((group) => group.tunnelIds.map((id) => ({ id, group }))).map(({ id, group }) => renderMeshTunnelDetail(id, `${group.a === selectedMeshNode ? state.servers.find((item) => item.id === group.b)?.name || group.b : state.servers.find((item) => item.id === group.a)?.name || group.a}`, group.key)).join(""), routeRows = groups.flatMap((group) => group.meshLinks.map((link) => {
      const peer = group.a === selectedMeshNode ? group.b : group.a, ip = link.locals?.[selectedMeshNode] || meshNode?.mesh_ip || "\u2014", peerIp = link.locals?.[peer] || "\u2014";
      return `<article class="mesh-detail-tunnel"><div><button type="button" class="mesh-detail-peer" data-mesh-select-pair="${escapeHtml(group.key)}">${escapeHtml(state.servers.find((item) => item.id === peer)?.name || peer)}</button><small>WireGuard Mesh \xB7 ping \u2014</small></div><span class="pill ${link.active ? "up" : "down"} mesh-detail-status">${link.active === true ? "\u0628\u0631\u0642\u0631\u0627\u0631" : link.active === false ? "\u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F" : "\u0628\u0631\u0631\u0633\u06CC \u0646\u0634\u062F\u0647"}</span><code>${escapeHtml(ip)} \u21C4 ${escapeHtml(peerIp)}</code></article>`;
    })).join(""), up = groups.reduce((total2, group) => total2 + group.up, 0), total = groups.reduce((total2, group) => total2 + group.count, 0), reachable = local ? "\u067E\u0646\u0644 \u0641\u0639\u0627\u0644" : status?.reachable === true ? "SSH \u0645\u062A\u0635\u0644" : status?.reachable === false ? "SSH \u0642\u0637\u0639" : "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u067E\u0627\u06CC\u0634";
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
  for (const tunnel of state.tunnels) {
    const group = groups.get(tunnel.id) || [];
    group.push(tunnel);
    groups.set(tunnel.id, group);
  }
  const html = [...groups].map(([id, all]) => {
    const local = all.find((tunnel) => String(tunnel.server_id || "local") === "local") || all[0];
    if (!local) return "";
    const remote = all.find((tunnel) => tunnel !== local), server = remote && state.servers.find((item) => item.id === remote.server_id), src = local.server_id === "local" ? "\u0633\u0631\u0648\u0631 \u0645\u0631\u06A9\u0632\u06CC" : state.servers.find((item) => item.id === local.server_id)?.id || local.server_id, dst = server?.id || remote?.server_id || local.metadata?.outer_peer || local.metadata?.peer || "\u0645\u0642\u0635\u062F \u0646\u0627\u0645\u0634\u062E\u0635", hosts = [local.metadata?.outer_local, server?.host || remote?.metadata?.outer_local || local.metadata?.outer_peer].filter(Boolean), ipA = tunnelEndpointIp(local), ipB = tunnelEndpointIp(remote) || local.health?.interface_peer_ip || local.health?.tun_peer_ip || "", ips = [ipA, ipB].filter(Boolean).join(" \u21C4 ") || "\u2014", ipLines = ipA && ipB ? `<span class="tunnel-ip-stack"><bdi dir="ltr">${escapeHtml(ipA)}</bdi><bdi dir="ltr" class="tunnel-ip-peer">\u21C4 ${escapeHtml(ipB)}</bdi></span>` : `<bdi dir="ltr">${escapeHtml(ips)}</bdi>`, desiredLabel = pendingTunnelDesiredLabel(all), pending = Boolean(all.some((tunnel) => tunnel.desired_update?.pending)), ipCell = pending ? `<small>\u0645\u0648\u062C\u0648\u062F\u06CC \u0641\u0639\u0644\u06CC: <bdi dir="ltr">${escapeHtml(ips)}</bdi></small><br><span class="pill warn">IP \u0645\u0637\u0644\u0648\u0628\u060C \u0647\u0646\u0648\u0632 \u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0647: <bdi dir="ltr">${escapeHtml(desiredLabel || "\u062F\u0631 \u062C\u0632\u0626\u06CC\u0627\u062A \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC")}</bdi></span>` : ipLines, mtu = all.map((tunnel) => tunnel.metadata?.mtu || tunnel.metadata?.tun_mtu || tunnel.mtu).find((value) => Number(value) > 0) || "\u2014", type = [...new Set(all.map(tunnelType))].join(" + "), isUp = all.some((tunnel) => tunnel.health?.state === "up"), active = all.every((tunnel) => tunnel.live?.active !== false), rtt = all.map((tunnel) => tunnel.health?.rtt_ms).filter((value) => value != null), canSpeedTest = Boolean(remote && String(local.server_id || "local") !== String(remote.server_id || "local") && speedTestEligible(all)), status = pending ? '<span class="pill warn" title="\u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u0645\u0637\u0644\u0648\u0628 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u0647 \u0648\u0644\u06CC runtime \u0647\u0646\u0648\u0632 \u062A\u0623\u06CC\u06CC\u062F \u0646\u0634\u062F\u0647 \u0627\u0633\u062A">\u062A\u063A\u06CC\u06CC\u0631 IP \u0627\u0639\u0645\u0627\u0644\u200C\u0646\u0634\u062F\u0647 \xB7 runtime \u062A\u0623\u06CC\u06CC\u062F\u0646\u0634\u062F\u0647</span>' : statusPill({ state: isUp ? "up" : all.some((tunnel) => tunnel.health?.state === "down") ? "down" : "monitor-only" }, active, tunnelInactiveReason(all)), speedText = tunnelSpeedTestText(all), speedCell = `<div class="tunnel-speed-cell"><bdi dir="ltr" class="code tunnel-speed-value">${escapeHtml(speedText)}</bdi><button type="button" class="ghost tunnel-speedtest" data-tunnel-speedtest="${escapeHtml(id)}" ${canSpeedTest ? "" : 'disabled title="\u0627\u06CC\u0646 \u0646\u0648\u0639 \u062A\u0648\u0646\u0644 IP \u062F\u0627\u062E\u0644\u06CC \u0642\u0627\u0628\u0644 \u0622\u0632\u0645\u0648\u0646 \u0646\u062F\u0627\u0631\u062F"'}>\u062A\u0633\u062A \u062F\u0633\u062A\u06CC</button></div>`, menus = `<select aria-label="\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644 ${escapeHtml(id)} \u0631\u0648\u06CC \u0647\u0645\u0647 \u0633\u0631\u0648\u0631\u0647\u0627" data-tunnel="${escapeHtml(id)}"><option value="">\u0639\u0645\u0644\u06CC\u0627\u062A \u062A\u0648\u0646\u0644</option><option value="edit">\u0648\u06CC\u0631\u0627\u06CC\u0634 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A</option><option value="logs">\u06AF\u0632\u0627\u0631\u0634 \u0633\u0631\u0648\u06CC\u0633</option><option value="mtu">\u0633\u0646\u062C\u0634 \u0648 \u0627\u0639\u0645\u0627\u0644 MTU</option><option value="start">\u0634\u0631\u0648\u0639 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="restart">\u0628\u0627\u0632\u0633\u0627\u0632\u06CC \u0648 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="stop">\u062A\u0648\u0642\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option><option value="delete">\u062D\u0630\u0641 \u0647\u0631 \u062F\u0648 \u0633\u0645\u062A</option></select>`;
    return `<tr class="tunnel-row"><td data-label="\u0634\u0646\u0627\u0633\u0647" class="code"><bdi dir="ltr">${escapeHtml(id)}</bdi></td><td data-label="\u0633\u0631\u0648\u0631\u0647\u0627"><div class="tunnel-endpoints-cell"><strong>${escapeHtml(src)} \u21C4 <bdi dir="ltr">${escapeHtml(dst)}</bdi></strong><small class="code"><bdi dir="ltr">${escapeHtml(hosts.join(" \u21C4 ") || "IP \u062B\u0628\u062A \u0646\u0634\u062F\u0647")}</bdi></small></div></td><td data-label="\u0646\u0648\u0639"><bdi dir="ltr">${escapeHtml(type)}</bdi></td><td data-label="\u062C\u0647\u062A" class="tunnel-dir-cell">${tunnelType(local).startsWith("Backhaul") ? local.mode === "client" ? "\u062F\u0627\u06CC\u0631\u06A9\u062A" : "\u0631\u06CC\u0648\u0631\u0633" : "\u062F\u0648\u0637\u0631\u0641\u0647"}</td><td data-label="IP \u062F\u0627\u062E\u0644\u06CC" class="code">${ipCell}</td><td data-label="MTU" class="code"><bdi dir="ltr">${escapeHtml(mtu)}${mtu === "\u2014" ? "" : " B"}</bdi></td><td data-label="\u0648\u0636\u0639\u06CC\u062A">${status}</td><td data-label="\u067E\u06CC\u0646\u06AF" class="code"><bdi dir="ltr">${rtt.length ? escapeHtml(Math.max(...rtt)) + " ms" : "\u2014"}</bdi></td><td data-label="\u062D\u062C\u0645 \u062A\u0628\u0627\u062F\u0644" class="traffic-cell">${tunnelTrafficCell(all.find((tunnel) => tunnel.traffic)?.traffic)}</td><td data-label="\u0633\u0631\u0639\u062A" class="tunnel-speed-td">${speedCell}</td><td data-label="\u0639\u0645\u0644\u06CC\u0627\u062A" class="tunnel-actions-td">${menus}</td></tr>`;
  }).join("");
  $("#tunnelRows").innerHTML = html || '<tr><td colspan="11" class="empty">\u0647\u0646\u0648\u0632 \u062A\u0648\u0646\u0644\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.</td></tr>';
};
function renderGraph(element14, w, h) {
  if (!element14) return;
  const svg = element14;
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
    const total = pairTotals.get(key) || 1, isOverview = svg.id === "miniGraph", offset = (idx - (total - 1) / 2) * (isOverview ? 64 : 34), dx = b.x - a.x, dy = b.y - a.y, len = Math.max(1, Math.hypot(dx, dy)), nx = -dy / len, ny = dx / len, midX = (a.x + b.x) / 2 + nx * offset * 0.72, midY = (a.y + b.y) / 2 + ny * offset * 0.72, c1x = a.x + (b.x - a.x) * 0.34 + nx * offset, c1y = a.y + (b.y - a.y) * 0.34 + ny * offset, c2x = a.x + (b.x - a.x) * 0.66 + nx * offset, c2y = a.y + (b.y - a.y) * 0.66 + ny * offset;
    const healthy = e.items.some((t) => t.health?.state === "up"), known = e.items.some((t) => ["up", "down"].includes(t.health?.state || "")), cls = e.unresolved ? "unknown" : healthy ? "up" : known ? "down" : "unknown", tone = meshTunnelTone(e.items), types = [...new Set(e.items.map(tunnelType))].join(" + "), rtts = e.items.map((t) => Number(t.health?.rtt_ms)).filter(Number.isFinite), latency = rtts.length ? ` \xB7 ${Math.max(...rtts).toFixed(1)} ms` : "", label3 = types + latency, idLabel = e.id.length > 23 ? e.id.slice(0, 22) + "\u2026" : e.id, labelWidth = isOverview ? Math.min(250, Math.max(148, idLabel.length * 8.5 + 32, label3.length * 6.5 + 34)) : Math.min(220, Math.max(128, label3.length * 6.2 + 30)), labelHeight = isOverview ? 42 : 28, labelMarkup = isOverview ? `<text class="mesh-edge-label" x="${midX}" y="${midY - 5}"><tspan x="${midX}" class="overview-tunnel-name">${escapeHtml(idLabel)}</tspan><tspan x="${midX}" dy="15" class="overview-tunnel-detail">${escapeHtml(label3)}</tspan></text>` : `<text class="mesh-edge-label" x="${midX}" y="${midY + 1}">${escapeHtml(label3)}</text>`;
    body += `<path class="mesh-edge ${cls}" d="M ${a.x} ${a.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.x} ${b.y}"/><rect class="mesh-edge-label-bg ${tone}" x="${midX - labelWidth / 2}" y="${midY - labelHeight / 2}" width="${labelWidth}" height="${labelHeight}" rx="${labelHeight / 2}"/><circle class="mesh-label-status ${cls}" cx="${midX + labelWidth / 2 - 11}" cy="${midY}" r="4"/>${labelMarkup}`;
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
showLogin();
void loadPanelVersion();
var hash = location.hash.slice(1);
if (labels[hash]) page(hash);
api("/api/v1/auth/session").then(async (d) => {
  if (!d.ok) return;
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
