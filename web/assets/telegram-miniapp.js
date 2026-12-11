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

// web/src/telegram/fixtures.ts
var SYNTHETIC_RECEIPT_JPEG_BASE64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
function createPreviewSnapshot(nowSec = Math.floor(Date.now() / 1e3)) {
  return {
    servers: [
      { id: "edge-de1", name: "\u0641\u0631\u0627\u0646\u06A9\u0641\u0648\u0631\u062A \u06F0\u06F1", host: "203.0.113.14", location: "abroad", user: "root" },
      { id: "edge-tr1", name: "\u0627\u0633\u062A\u0627\u0646\u0628\u0648\u0644 \u06F0\u06F2", host: "203.0.113.28", location: "abroad", user: "root" },
      { id: "edge-ir2", name: "\u062A\u0647\u0631\u0627\u0646 \u0628\u06A9\u0627\u067E", host: "198.51.100.42", location: "iran", user: "ubuntu" }
    ],
    statuses: [
      { id: "local", reachable: true, app_version: "delta.31", services: ["active"] },
      { id: "edge-de1", reachable: true, app_version: "delta.31", services: ["active"] },
      { id: "edge-tr1", reachable: true, app_version: "delta.31", services: ["active"] },
      { id: "edge-ir2", reachable: false, app_version: "delta.29", services: ["inactive"] }
    ],
    tunnels: [
      {
        id: "mesh-de-core",
        server_id: "local",
        kind: "wireguard",
        metadata: { transport: "WireGuard", mtu: 1400, tun_local: "10.20.0.1/30" },
        health: { state: "up", rtt_ms: 48.2, interface_local_ip: "10.20.0.1" },
        traffic: {
          server_id: "local",
          received_bytes: 1842e7,
          sent_bytes: 914e7,
          total_bytes: 2756e7,
          checked_at: nowSec
        }
      },
      {
        id: "mesh-de-core",
        server_id: "edge-de1",
        kind: "wireguard",
        metadata: { transport: "WireGuard", mtu: 1400, tun_local: "10.20.0.2/30" },
        health: { state: "up", rtt_ms: 49, interface_local_ip: "10.20.0.2" }
      },
      {
        id: "mesh-tr-fast",
        server_id: "local",
        kind: "gre",
        metadata: { transport: "GRE/IPsec", mtu: 1380, tun_local: "10.20.1.1/30" },
        health: { state: "up", rtt_ms: 26.4, interface_local_ip: "10.20.1.1" },
        traffic: {
          server_id: "local",
          received_bytes: 632e7,
          sent_bytes: 481e7,
          total_bytes: 1113e7,
          checked_at: nowSec
        }
      },
      {
        id: "mesh-tr-fast",
        server_id: "edge-tr1",
        kind: "gre",
        metadata: { transport: "GRE/IPsec", mtu: 1380, tun_local: "10.20.1.2/30" },
        health: { state: "up", rtt_ms: 27.1, interface_local_ip: "10.20.1.2" }
      },
      {
        id: "backup-ir-link",
        server_id: "local",
        kind: "wireguard",
        metadata: { transport: "WireGuard", mtu: 1400, tun_local: "10.20.2.1/30" },
        health: { state: "down", rtt_ms: void 0, interface_local_ip: "10.20.2.1" },
        traffic: {
          server_id: "local",
          received_bytes: 94e7,
          sent_bytes: 512e6,
          total_bytes: 1452e6,
          checked_at: nowSec
        }
      },
      {
        id: "backup-ir-link",
        server_id: "edge-ir2",
        kind: "wireguard",
        metadata: { transport: "WireGuard", mtu: 1400, tun_local: "10.20.2.2/30" },
        health: { state: "down", interface_local_ip: "10.20.2.2" }
      }
    ],
    resources: [
      {
        id: "local",
        resources: {
          cpu_percent: 24.5,
          memory_percent: 46.8,
          disk_percent: 34.2,
          swap_percent: 2,
          load_1m: 0.48,
          memory_used_bytes: 40195e5,
          memory_total_bytes: 8589934592,
          disk_used_bytes: 1836e7,
          disk_total_bytes: 53687091200,
          download_bytes_per_sec: 148e4,
          upload_bytes_per_sec: 92e4,
          checked_at: nowSec
        }
      },
      {
        id: "edge-de1",
        resources: {
          cpu_percent: 68.4,
          memory_percent: 71.2,
          disk_percent: 41.5,
          swap_percent: 6.4,
          load_1m: 1.42,
          memory_used_bytes: 1223e7,
          memory_total_bytes: 17179869184,
          disk_used_bytes: 4456e7,
          disk_total_bytes: 107374182400,
          download_bytes_per_sec: 482e4,
          upload_bytes_per_sec: 311e4,
          checked_at: nowSec
        }
      },
      {
        id: "edge-tr1",
        resources: {
          cpu_percent: 33.1,
          memory_percent: 52,
          disk_percent: 28.9,
          swap_percent: 0,
          load_1m: 0.61,
          memory_used_bytes: 4466e6,
          memory_total_bytes: 8589934592,
          disk_used_bytes: 1552e7,
          disk_total_bytes: 53687091200,
          download_bytes_per_sec: 225e4,
          upload_bytes_per_sec: 171e4,
          checked_at: nowSec
        }
      }
    ]
  };
}
function createPreviewForwards(nowSec = Math.floor(Date.now() / 1e3)) {
  return [
    {
      id: "edge-https-443",
      listen_ip: "0.0.0.0",
      listen_port: 443,
      backend_port: 8443,
      algorithm: "leastconn",
      enabled: true,
      backends: [
        { target_type: "tunnel", tunnel_id: "mesh-de-core", address: "10.20.0.2" },
        { target_type: "tunnel", tunnel_id: "mesh-tr-fast", address: "10.20.1.2" }
      ],
      traffic: {
        server_id: "local",
        received_bytes: 4294967296,
        sent_bytes: 8589934592,
        total_bytes: 12884901888,
        checked_at: nowSec
      }
    },
    {
      id: "mesh-grpc-2053",
      listen_ip: "0.0.0.0",
      listen_port: 2053,
      backend_port: 2053,
      algorithm: "first",
      enabled: false,
      backends: [{ target_type: "mesh", node_id: "edge-de1", address: "10.20.0.2" }],
      traffic: {
        server_id: "local",
        received_bytes: 314572800,
        sent_bytes: 629145600,
        total_bytes: 943718400,
        checked_at: nowSec
      }
    }
  ];
}
function createPreviewUpdates() {
  return {
    current_version: "delta.31",
    latest_version: "delta.31",
    update_available: false
  };
}
function createPreviewServiceAdapter(capsMode = "all") {
  const now = Date.now();
  const pgUsers = [
    {
      id: 101,
      username: "sara_pro",
      status: "active",
      operator: "ali_rep",
      used_bytes: 34896609280,
      limit_bytes: 53687091200,
      total_bytes: 88583700480,
      expires_at: new Date(now + 19 * 864e5).toISOString(),
      last_activity: new Date(now - 35e3).toISOString(),
      ava_path: "/ava/sub/" + "A".repeat(43)
    },
    {
      id: 102,
      username: "reza_team",
      status: "limited",
      operator: "ali_rep",
      used_bytes: 107374182400,
      limit_bytes: 107374182400,
      total_bytes: 107374182400,
      expires_at: new Date(now + 5 * 864e5).toISOString(),
      last_activity: new Date(now - 42e4).toISOString(),
      ava_path: null
    },
    {
      id: 103,
      username: "nima_vip",
      status: "on_hold",
      operator: "root",
      used_bytes: 0,
      limit_bytes: 0,
      total_bytes: 0,
      ava_path: "/ava/sub/" + "B".repeat(43)
    },
    {
      id: 104,
      username: "elham_office",
      status: "expired",
      operator: "maryam_rep",
      used_bytes: 18253611008,
      limit_bytes: 32212254720,
      total_bytes: 49392123904,
      expires_at: new Date(now - 3 * 864e5).toISOString(),
      ava_path: null
    }
  ];
  const pgAdmins = [
    {
      id: 11,
      username: "ali_rep",
      status: "active",
      wallet: { mode: "wallet", balance: 485e4, custom: true, rates: { gb: 3500, day: 1200 } }
    },
    {
      id: 12,
      username: "maryam_rep",
      status: "active",
      wallet: { mode: "external", balance: 0, custom: false, rates: null }
    }
  ];
  const mmdUsers = {
    configured: true,
    checked_at: new Date(now - 9e4).toISOString(),
    sync_problem: null,
    users: [
      {
        id: 201,
        name: "mmd_arman",
        enabled: true,
        revoked: false,
        used_bytes: 21474836480,
        quota_bytes: 64424509440,
        expiry_ms: now + 24 * 864e5,
        ava_path: "/ava/mmd/sub/" + "C".repeat(43)
      },
      {
        id: 202,
        name: "mmd_leila",
        enabled: true,
        revoked: false,
        used_bytes: 5368709120,
        quota_bytes: 0,
        expiry_ms: -30 * 864e5,
        ava_path: null
      },
      {
        id: 203,
        name: "mmd_old_guest",
        enabled: false,
        revoked: true,
        used_bytes: 10737418240,
        quota_bytes: 10737418240,
        expiry_ms: now - 10 * 864e5,
        ava_path: null
      }
    ],
    next_offset: null
  };
  const billingStore = {
    pasarguard: {
      requests: [
        {
          id: "pg-req-401",
          username: "sara_pro",
          days: 30,
          gb: 50,
          total_toman: 245e3,
          charge_toman: 175e3,
          status: "pending",
          receipt: true,
          rejection_reason: null
        },
        {
          id: "pg-req-402",
          username: "reza_team",
          days: 60,
          gb: 100,
          total_toman: 46e4,
          status: "approved",
          receipt: true,
          rejection_reason: null
        },
        {
          id: "pg-req-403",
          username: "elham_office",
          days: 30,
          gb: 30,
          total_toman: 165e3,
          status: "rejected",
          receipt: true,
          rejection_reason: "\u0634\u0645\u0627\u0631\u0647 \u067E\u06CC\u06AF\u06CC\u0631\u06CC \u0648\u0627\u0631\u06CC\u0632 \u062F\u0631 \u06AF\u0631\u062F\u0634 \u062D\u0633\u0627\u0628 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F."
        }
      ]
    },
    mmd: {
      requests: [
        {
          id: "mmd-req-901",
          username: "mmd_arman",
          days: 30,
          gb: 60,
          total_toman: 29e4,
          status: "pending",
          receipt: true
        },
        {
          id: "mmd-req-902",
          username: "mmd_leila",
          days: 45,
          gb: 80,
          total_toman: 38e4,
          status: "review",
          receipt: true,
          review_reason: "\u067E\u0627\u0633\u062E MMD \u0647\u0646\u06AF\u0627\u0645 \u0627\u0639\u0645\u0627\u0644 \u062A\u0645\u062F\u06CC\u062F \u0628\u0627 \u0648\u0642\u0641\u0647 \u0631\u0648\u0628\u0647\u200C\u0631\u0648 \u0634\u062F.",
          manual_plan: {
            expiry_after_ms: now + 45 * 864e5,
            quota_after_bytes: 85899345920
          }
        }
      ]
    }
  };
  const panelAdmins = [
    { name: "sohei-owner", role: "admin", totp_enabled: true },
    { name: "ops-noc", role: "admin", totp_enabled: true },
    { name: "audit-read", role: "viewer", totp_enabled: false }
  ];
  const caps = {
    ok: capsMode !== "none",
    directory: capsMode === "all" || capsMode === "dir",
    billing: capsMode === "all",
    loaded: true,
    error: null
  };
  return {
    async getCapabilities() {
      return { ...caps };
    },
    async getPasarGuardUsers({ sort, direction }) {
      const items = [...pgUsers].sort((a, b) => {
        const sign = direction === "asc" ? 1 : -1;
        if (sort === "usage") return sign * ((a.used_bytes || 0) - (b.used_bytes || 0));
        if (sort === "status") return sign * String(a.status || "").localeCompare(String(b.status || ""));
        if (sort === "expire") return sign * ((Date.parse(a.expires_at || "") || 0) - (Date.parse(b.expires_at || "") || 0));
        return sign * a.username.localeCompare(b.username);
      });
      const response = {
        state: "connected",
        items,
        next_offset: null,
        total: items.length,
        synced_at: new Date(now - 45e3).toISOString(),
        stale: false
      };
      return response;
    },
    async getPasarGuardAdmins() {
      return {
        state: "connected",
        items: pgAdmins,
        next_offset: null,
        total: pgAdmins.length,
        synced_at: new Date(now - 45e3).toISOString()
      };
    },
    async getMmdUsers() {
      return mmdUsers;
    },
    async getBillingQueue(provider) {
      return { requests: billingStore[provider].requests.map((r) => ({ ...r })) };
    },
    async postPasarGuardBilling(body) {
      if (body.action === "billing_receipt") {
        return { image: SYNTHETIC_RECEIPT_JPEG_BASE64 };
      }
      const row = billingStore.pasarguard.requests.find((r) => r.id === body.id);
      if (row) {
        if (body.action === "billing_accept") row.status = "approved";
        if (body.action === "billing_reject") {
          row.status = "rejected";
          row.rejection_reason = body.reason;
        }
      }
      return { ok: true };
    },
    async postMmdBilling(body) {
      if (body.action === "receipt") {
        return { image: SYNTHETIC_RECEIPT_JPEG_BASE64 };
      }
      const row = billingStore.mmd.requests.find((r) => r.id === body.id);
      if (row) {
        if (body.action === "approve" || body.action === "confirm_manual") row.status = "approved";
        if (body.action === "reject") {
          row.status = "rejected";
          row.rejection_reason = body.reason;
        }
      }
      return { ok: true, status: row?.status };
    },
    async listPanelAccounts() {
      return { available: true, items: panelAdmins };
    }
  };
}

// web/src/telegram/i18n.ts
var faMessages = {
  "brand.subtitle": "\u0645\u0631\u06A9\u0632 \u06A9\u0646\u062A\u0631\u0644 \u0634\u0628\u06A9\u0647",
  "role.admin": "\u0645\u062F\u06CC\u0631",
  "role.viewer": "\u0645\u0634\u0627\u0647\u062F\u0647\u200C\u06AF\u0631",
  "status.live": "\u0632\u0646\u062F\u0647",
  "status.preview": "\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634",
  "action.refresh": "\u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC",
  "action.retry": "\u062A\u0644\u0627\u0634 \u062F\u0648\u0628\u0627\u0631\u0647",
  "action.close": "\u0628\u0633\u062A\u0646",
  "action.cancel": "\u0627\u0646\u0635\u0631\u0627\u0641",
  "action.save": "\u0630\u062E\u06CC\u0631\u0647",
  "action.add": "\u0627\u0641\u0632\u0648\u062F\u0646",
  "action.delete": "\u062D\u0630\u0641",
  "action.prev": "\u0635\u0641\u062D\u0647 \u0642\u0628\u0644",
  "action.next": "\u0635\u0641\u062D\u0647 \u0628\u0639\u062F",
  "action.copy": "\u06A9\u067E\u06CC \u0644\u06CC\u0646\u06A9",
  "action.qr": "\u0644\u06CC\u0646\u06A9 \u0648 QR",
  "action.copied": "\u0644\u06CC\u0646\u06A9 \u0627\u0634\u062A\u0631\u0627\u06A9 \u06A9\u067E\u06CC \u0634\u062F.",
  "action.copyFailed": "\u06A9\u067E\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F\u061B \u0644\u06CC\u0646\u06A9 \u0631\u0627 \u062F\u0633\u062A\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646.",
  "action.downloadQr": "\u062F\u0627\u0646\u0644\u0648\u062F QR",
  "boot.title": "\u0645\u0631\u06A9\u0632 \u06A9\u0646\u062A\u0631\u0644 avameshsystem",
  "boot.authenticating": "\u062F\u0631 \u062D\u0627\u0644 \u0627\u062D\u0631\u0627\u0632 \u0647\u0648\u06CC\u062A \u0628\u0627 \u062A\u0644\u06AF\u0631\u0627\u0645\u2026",
  "boot.needTelegram": "\u0627\u06CC\u0646 \u0635\u0641\u062D\u0647 \u0628\u0627\u06CC\u062F \u0627\u0632 \u062F\u0627\u062E\u0644 Telegram \u0628\u0627\u0632 \u0634\u0648\u062F.",
  "nav.home": "\u062E\u0627\u0646\u0647",
  "nav.network": "\u0634\u0628\u06A9\u0647",
  "nav.services": "\u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627",
  "nav.billing": "\u062A\u0645\u062F\u06CC\u062F\u0647\u0627",
  "nav.more": "\u0628\u06CC\u0634\u062A\u0631",
  "home.eyebrow": "TELEGRAM MINI APP",
  "home.title": "\u067E\u0627\u06CC\u0634 \u0633\u0631\u06CC\u0639 \u0634\u0628\u06A9\u0647 \u0648 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627",
  "home.greetingDefault": "\u0648\u0636\u0639\u06CC\u062A \u0633\u0631\u0648\u0631\u0647\u0627\u060C \u062A\u0648\u0646\u0644\u200C\u0647\u0627\u060C \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0633\u0631\u0648\u06CC\u0633 \u0648 \u0635\u0641 \u062A\u0645\u062F\u06CC\u062F \u0631\u0627 \u06CC\u06A9\u200C\u062C\u0627 \u0645\u062F\u06CC\u0631\u06CC\u062A \u06A9\u0646.",
  "home.greetingUser": "\u0633\u0644\u0627\u0645 {name}\u061B \u0634\u0628\u06A9\u0647 \u0648 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627 \u0622\u0645\u0627\u062F\u0647\u200C\u06CC \u067E\u0627\u06CC\u0634 \u0647\u0633\u062A\u0646\u062F.",
  "home.stat.servers": "\u0633\u0631\u0648\u0631 \u0622\u0646\u0644\u0627\u06CC\u0646",
  "home.stat.tunnels": "\u062A\u0648\u0646\u0644 \u0628\u0631\u0642\u0631\u0627\u0631",
  "home.stat.alerts": "\u0647\u0634\u062F\u0627\u0631 \u0641\u0639\u0627\u0644",
  "home.stat.pending": "\u0631\u0633\u06CC\u062F \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631",
  "home.stat.role": "\u0646\u0642\u0634 \u0646\u0634\u0633\u062A",
  "home.quick.title": "\u062F\u0633\u062A\u0631\u0633\u06CC \u0633\u0631\u06CC\u0639",
  "home.quick.sub": "\u0627\u0642\u062F\u0627\u0645\u0627\u062A \u067E\u0631\u06A9\u0627\u0631\u0628\u0631\u062F",
  "home.quick.servers": "\u0633\u0631\u0648\u0631\u0647\u0627",
  "home.quick.serversSub": "\u0648\u0636\u0639\u06CC\u062A \u0645\u0631\u06A9\u0632\u06CC \u0648 \u0627\u0633\u0644\u06CC\u0648\u0647\u0627",
  "home.quick.tunnels": "\u062A\u0648\u0646\u0644\u200C\u0647\u0627",
  "home.quick.tunnelsSub": "\u0633\u0644\u0627\u0645\u062A\u060C \u062A\u0631\u0627\u0641\u06CC\u06A9 \u0648 \u06A9\u0646\u062A\u0631\u0644",
  "home.quick.services": "\u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0633\u0631\u0648\u06CC\u0633",
  "home.quick.servicesSub": "\u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F \u0648 MMD",
  "home.quick.billing": "\u0635\u0641 \u062A\u0645\u062F\u06CC\u062F \u0648 \u0631\u0633\u06CC\u062F",
  "home.quick.billingSub": "\u0628\u0631\u0631\u0633\u06CC \u0648 \u062A\u0623\u06CC\u06CC\u062F \u067E\u0631\u062F\u0627\u062E\u062A",
  "home.quick.resources": "\u0645\u0646\u0627\u0628\u0639 \u0632\u0646\u062F\u0647",
  "home.quick.resourcesSub": "CPU\u060C RAM \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0631\u0647\u0627",
  "home.alerts.title": "\u0647\u0634\u062F\u0627\u0631\u0647\u0627\u06CC \u0645\u0647\u0645",
  "home.alerts.stable": "\u0647\u0645\u0647\u200C\u0686\u06CC\u0632 \u067E\u0627\u06CC\u062F\u0627\u0631",
  "home.alerts.count": "{count} \u0645\u0648\u0631\u062F \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u062A\u0648\u062C\u0647",
  "home.alerts.empty": "\u062F\u0631 \u062D\u0627\u0644 \u062D\u0627\u0636\u0631 \u0647\u0634\u062F\u0627\u0631 \u0641\u0639\u0627\u0644\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0634\u0628\u06A9\u0647 \u067E\u0627\u06CC\u062F\u0627\u0631 \u0627\u0633\u062A.",
  "home.alerts.serverDown": "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 {host} \u0642\u0637\u0639 \u0627\u0633\u062A.",
  "home.alerts.tunnelDown": "\u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9\u06CC \u0627\u0632 \u0633\u0645\u062A\u200C\u0647\u0627\u06CC \u062A\u0648\u0646\u0644 \u067E\u0627\u0633\u062E \u0646\u0645\u06CC\u200C\u062F\u0647\u062F.",
  "home.topology.title": "\u0646\u0645\u0627\u06CC \u062A\u0648\u067E\u0648\u0644\u0648\u0698\u06CC \u0634\u0628\u06A9\u0647",
  "home.topology.open": "\u0646\u0645\u0627\u06CC \u06A9\u0627\u0645\u0644",
  "network.servers": "\u0633\u0631\u0648\u0631\u0647\u0627",
  "network.tunnels": "\u062A\u0648\u0646\u0644\u200C\u0647\u0627",
  "network.topology": "\u062A\u0648\u067E\u0648\u0644\u0648\u0698\u06CC",
  "network.resources": "\u0645\u0646\u0627\u0628\u0639 \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F",
  "network.addServer": "\u0627\u0641\u0632\u0648\u062F\u0646 \u0633\u0631\u0648\u0631",
  "network.addForward": "\u0642\u0627\u0646\u0648\u0646 \u062C\u062F\u06CC\u062F",
  "network.core": "\u0645\u0631\u06A9\u0632\u06CC \xB7 Core",
  "network.slave": "\u0627\u0633\u0644\u06CC\u0648",
  "network.online": "\u0622\u0646\u0644\u0627\u06CC\u0646",
  "network.offline": "\u0642\u0637\u0639",
  "network.unknown": "\u0646\u0627\u0645\u0634\u062E\u0635",
  "network.up": "\u0628\u0631\u0642\u0631\u0627\u0631",
  "network.down": "\u0627\u062E\u062A\u0644\u0627\u0644",
  "network.active": "\u0641\u0639\u0627\u0644",
  "network.stopped": "\u0645\u062A\u0648\u0642\u0641",
  "network.serverTest": "\u062A\u0633\u062A \u0627\u062A\u0635\u0627\u0644",
  "network.serverResources": "\u0645\u0646\u0627\u0628\u0639",
  "network.tunnelStart": "\u0634\u0631\u0648\u0639",
  "network.tunnelRestart": "\u0628\u0627\u0632\u0633\u0627\u0632\u06CC",
  "network.tunnelStop": "\u062A\u0648\u0642\u0641",
  "network.tunnelsCount": "{count} \u062A\u0648\u0646\u0644",
  "network.noServers": "\u0647\u0646\u0648\u0632 \u0633\u0631\u0648\u0631\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
  "network.noTunnels": "\u062A\u0648\u0646\u0644\u06CC \u0628\u0631\u0627\u06CC \u0646\u0645\u0627\u06CC\u0634 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.",
  "network.noResources": "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0645\u0646\u0627\u0628\u0639 \u0647\u0646\u0648\u0632 \u0622\u0645\u0627\u062F\u0647 \u0646\u06CC\u0633\u062A.",
  "network.noForwards": "\u0642\u0627\u0646\u0648\u0646 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
  "network.forwardsAdminOnly": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0631\u0647\u0627 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.",
  "network.forwardsTitle": "\u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0631\u0647\u0627",
  "network.resourcesTitle": "\u0645\u0646\u0627\u0628\u0639 \u0632\u0646\u062F\u0647 \u0633\u0631\u0648\u0631\u0647\u0627",
  "network.sampleTime": "\u0646\u0645\u0648\u0646\u0647 {time}",
  "network.trafficReceived": "\u2193 \u062F\u0631\u06CC\u0627\u0641\u062A",
  "network.trafficSent": "\u2191 \u0627\u0631\u0633\u0627\u0644",
  "network.trafficTotal": "\u062C\u0645\u0639",
  "network.trafficPending": "\u062F\u0631 \u062D\u0627\u0644 \u062C\u0645\u0639\u200C\u0622\u0648\u0631\u06CC \u062D\u062C\u0645 \u062A\u0628\u0627\u062F\u0644\u2026",
  "network.trafficFromUsers": "\u2193 \u0627\u0632 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646",
  "network.trafficToUsers": "\u2191 \u0628\u0647 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646",
  "network.topologyEmpty": "\u062F\u0627\u062F\u0647\u0654 \u06A9\u0627\u0641\u06CC \u0628\u0631\u0627\u06CC \u062A\u0631\u0633\u06CC\u0645 \u062A\u0648\u067E\u0648\u0644\u0648\u0698\u06CC \u0634\u0628\u06A9\u0647 \u062F\u0631 snapshot \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A.",
  "network.topologyHint": "\u0628\u0631\u0627\u06CC \u062F\u06CC\u062F\u0646 \u062C\u0632\u0626\u06CC\u0627\u062A\u060C \u0631\u0648\u06CC \u0647\u0631 \u06AF\u0631\u0647 \u06CC\u0627 \u0645\u0633\u06CC\u0631 \u0636\u0631\u0628\u0647 \u0628\u0632\u0646.",
  "network.topologyNodes": "{count} \u06AF\u0631\u0647",
  "network.topologyLinks": "{count} \u0645\u0633\u06CC\u0631",
  "network.topologyHealthy": "{count} \u0628\u0631\u0642\u0631\u0627\u0631",
  "services.title": "\u062F\u0627\u06CC\u0631\u06A9\u062A\u0648\u0631\u06CC \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627",
  "services.pgUsers": "\u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F",
  "services.mmdUsers": "\u06A9\u0627\u0631\u0628\u0631\u0627\u0646 MMD",
  "services.pgAdmins": "\u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F",
  "services.pgAdminsNote": "\u0645\u062F\u06CC\u0631\u0627\u0646 \u0648 \u0646\u0645\u0627\u06CC\u0646\u062F\u06AF\u0627\u0646 \u0633\u0631\u0648\u06CC\u0633 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F (\u0645\u062A\u0645\u0627\u06CC\u0632 \u0627\u0632 \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644 \u0622\u0648\u0627\u0645\u0634 \u062F\u0631 \u0628\u062E\u0634 \u0628\u06CC\u0634\u062A\u0631).",
  "services.unavailableTitle": "\u062F\u0627\u06CC\u0631\u06A9\u062A\u0648\u0631\u06CC \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A",
  "services.unavailableBody": "\u067E\u0644 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0646\u0634\u0633\u062A \u0642\u0627\u0628\u0644\u06CC\u062A \u062E\u0648\u0627\u0646\u062F\u0646 \u062F\u0627\u06CC\u0631\u06A9\u062A\u0648\u0631\u06CC \u0633\u0631\u0648\u06CC\u0633 \u0631\u0627 \u0641\u0639\u0627\u0644 \u0646\u06A9\u0631\u062F\u0647 \u06CC\u0627 \u0633\u0631\u0648\u06CC\u0633 \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
  "services.loading": "\u062F\u0631 \u062D\u0627\u0644 \u062E\u0648\u0627\u0646\u062F\u0646 \u0641\u0647\u0631\u0633\u062A \u0627\u0632 \u0633\u0631\u0648\u0631\u2026",
  "services.syncing": "\u0622\u0648\u0627\u0645\u0634 \u062F\u0631 \u067E\u0633\u200C\u0632\u0645\u06CC\u0646\u0647 \u0627\u0648\u0644\u06CC\u0646 \u0641\u0647\u0631\u0633\u062A \u0631\u0627 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0645\u06CC\u200C\u06A9\u0646\u062F.",
  "services.unconfigured": "\u0627\u06CC\u0646 \u0633\u0631\u0648\u06CC\u0633 \u0647\u0646\u0648\u0632 \u062F\u0631 \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u067E\u06CC\u06A9\u0631\u0628\u0646\u062F\u06CC \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
  "services.forbidden": "\u062F\u0633\u062A\u0631\u0633\u06CC \u062E\u0648\u0627\u0646\u062F\u0646 \u0627\u06CC\u0646 \u062F\u0627\u06CC\u0631\u06A9\u062A\u0648\u0631\u06CC \u0628\u0631\u0627\u06CC \u0646\u0634\u0633\u062A \u0641\u0639\u0644\u06CC \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.",
  "services.unavailable": "\u0633\u0631\u0648\u06CC\u0633 \u0645\u0648\u0642\u062A\u0627\u064B \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A \u0648 \u0641\u0647\u0631\u0633\u062A \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647\u200C\u0627\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.",
  "services.stale": "\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u062A\u0627\u0632\u0647 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F\u061B \u0622\u062E\u0631\u06CC\u0646 \u0641\u0647\u0631\u0633\u062A \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.",
  "services.reauth": "\u0646\u0634\u0633\u062A MMD \u0646\u06CC\u0627\u0632 \u0628\u0647 \u0648\u0631\u0648\u062F \u0645\u062C\u062F\u062F \u062F\u0631 \u067E\u0646\u0644 \u0627\u0635\u0644\u06CC \u062F\u0627\u0631\u062F.",
  "services.empty": "\u0645\u0648\u0631\u062F\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
  "services.filterEmpty": "\u0647\u06CC\u0686 \u0645\u0648\u0631\u062F\u06CC \u0628\u0627 \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u06CC\u0627 \u0641\u06CC\u0644\u062A\u0631 \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0645\u0637\u0627\u0628\u0642\u062A \u0646\u062F\u0627\u0631\u062F.",
  "services.searchPlaceholder": "\u062C\u0633\u062A\u200C\u0648\u062C\u0648\u06CC \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC\u2026",
  "services.allStatuses": "\u0647\u0645\u0647 \u0648\u0636\u0639\u06CC\u062A\u200C\u0647\u0627",
  "services.range": "{from} \u062A\u0627 {to} \u0627\u0632 {total}",
  "services.sort.username": "\u0646\u0627\u0645",
  "services.sort.status": "\u0648\u0636\u0639\u06CC\u062A",
  "services.sort.expire": "\u0627\u0646\u0642\u0636\u0627",
  "services.sort.usage": "\u0645\u0635\u0631\u0641",
  "services.user.active": "\u0641\u0639\u0627\u0644",
  "services.user.disabled": "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644",
  "services.user.limited": "\u0633\u0642\u0641 \u0645\u0635\u0631\u0641",
  "services.user.expired": "\u0645\u0646\u0642\u0636\u06CC",
  "services.user.on_hold": "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631",
  "services.user.revoked": "\u0644\u063A\u0648\u0634\u062F\u0647",
  "services.user.unknown": "\u0646\u0627\u0645\u0634\u062E\u0635",
  "services.user.unlimited": "\u0646\u0627\u0645\u062D\u062F\u0648\u062F",
  "services.user.noExpiry": "\u0628\u062F\u0648\u0646 \u0627\u0646\u0642\u0636\u0627",
  "services.user.fromFirstUse": "\u0627\u0632 \u0627\u0648\u0644\u06CC\u0646 \u0627\u062A\u0635\u0627\u0644",
  "services.user.daysLeft": "{days} \u0631\u0648\u0632 \u0628\u0627\u0642\u06CC\u200C\u0645\u0627\u0646\u062F\u0647",
  "services.user.by": "\u0646\u0645\u0627\u06CC\u0646\u062F\u0647:",
  "services.user.total": "\u06A9\u0644:",
  "services.user.subRedacted": "\u0644\u06CC\u0646\u06A9 \u0627\u0634\u062A\u0631\u0627\u06A9 \u062F\u0631 \u067E\u0644 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u062E\u0641\u06CC \u0627\u0633\u062A",
  "services.user.subTitle": "\u0644\u06CC\u0646\u06A9 \u0648 QR \u0627\u0634\u062A\u0631\u0627\u06A9",
  "services.user.subHint": "\u0644\u06CC\u0646\u06A9 \u0631\u0627 \u0641\u0642\u0637 \u062F\u0631 \u0627\u062E\u062A\u06CC\u0627\u0631 \u0635\u0627\u062D\u0628 \u0627\u0634\u062A\u0631\u0627\u06A9 \u0642\u0631\u0627\u0631 \u0628\u062F\u0647. QR \u0628\u0647 \u0635\u0648\u0631\u062A \u06A9\u0627\u0645\u0644\u0627\u064B \u0645\u062D\u0644\u06CC \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.",
  "services.wallet.external": "\u06A9\u0646\u062A\u0631\u0644 \u0645\u0627\u0644\u06CC \u0628\u06CC\u0631\u0648\u0646\u06CC \xB7 \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u062A\u0623\u06CC\u06CC\u062F \u0645\u062F\u06CC\u0631 \u06A9\u0644",
  "services.wallet.mode": "\u06A9\u06CC\u0641 \u067E\u0648\u0644\u200C\u062F\u0627\u0631",
  "services.wallet.balance": "\u0645\u0648\u062C\u0648\u062F\u06CC:",
  "services.wallet.customRate": "\u062A\u0639\u0631\u0641\u0647 \u0627\u062E\u062A\u0635\u0627\u0635\u06CC",
  "services.wallet.defaultRate": "\u062A\u0639\u0631\u0641\u0647 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636",
  "services.wallet.noRate": "\u062A\u0639\u0631\u0641\u0647 \u062A\u0639\u06CC\u06CC\u0646 \u0646\u0634\u062F\u0647",
  "services.wallet.readOnly": "\u062A\u063A\u06CC\u06CC\u0631 \u06A9\u06CC\u0641 \u067E\u0648\u0644 \u0648 \u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632\u06CC \u0646\u0645\u0627\u06CC\u0646\u062F\u0647 \u062F\u0631 Mini App \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.",
  "billing.title": "\u062A\u0645\u062F\u06CC\u062F\u0647\u0627 \u0648 \u0635\u0641 \u0631\u0633\u06CC\u062F",
  "billing.pasarguard": "\u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F",
  "billing.mmd": "MMD",
  "billing.unavailableTitle": "\u062F\u0633\u062A\u0631\u0633\u06CC \u0635\u0641 \u062A\u0645\u062F\u06CC\u062F \u0648 \u0631\u0633\u06CC\u062F \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A",
  "billing.unavailableBody": "\u0628\u0631\u0631\u0633\u06CC \u0631\u0633\u06CC\u062F\u0647\u0627 \u0648 \u062A\u0623\u06CC\u06CC\u062F \u062A\u0645\u062F\u06CC\u062F \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0645\u062C\u0648\u0632 \u062C\u062F\u0627\u06AF\u0627\u0646\u0647\u0654 \u0645\u062F\u06CC\u0631 \u0645\u0627\u0644\u06CC \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u0633\u062A. \u062F\u0631 \u0635\u0648\u0631\u062A \u0646\u06CC\u0627\u0632\u060C \u062F\u0633\u062A\u0631\u0633\u06CC \u0631\u0627 \u062F\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645 \u067E\u0646\u0644 \u0645\u0631\u06A9\u0632\u06CC \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.",
  "billing.panelOnlyNotice": "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0634\u0645\u0627\u0631\u0647 \u06A9\u0627\u0631\u062A\u060C \u062A\u0639\u0631\u0641\u0647 \u0648 \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC \u0633\u0631\u0648\u06CC\u0633 \u062F\u0631 Mini App \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u0646\u062F \u0648 \u0641\u0642\u0637 \u0627\u0632 \u067E\u0646\u0644 \u0648\u0628 \u0627\u0635\u0644\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.",
  "billing.loading": "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u0635\u0641 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u062A\u0645\u062F\u06CC\u062F\u2026",
  "billing.empty": "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u0628\u0631\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC \u062F\u0631 \u0627\u06CC\u0646 \u0633\u0631\u0648\u06CC\u0633 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
  "billing.filterEmpty": "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u0641\u06CC\u0644\u062A\u0631 \u06CC\u0627 \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.",
  "billing.searchPlaceholder": "\u062C\u0633\u062A\u200C\u0648\u062C\u0648\u06CC \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u062F\u0644\u06CC\u0644\u2026",
  "billing.filter.all": "\u0647\u0645\u0647 \u0648\u0636\u0639\u06CC\u062A\u200C\u0647\u0627",
  "billing.filter.pending": "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 / \u0628\u0631\u0631\u0633\u06CC",
  "billing.filter.approved": "\u062A\u0623\u06CC\u06CC\u062F\u0634\u062F\u0647",
  "billing.filter.rejected": "\u0631\u062F\u0634\u062F\u0647",
  "billing.state.pending": "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0631\u0631\u0633\u06CC",
  "billing.state.review": "\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC \u062F\u0633\u062A\u06CC",
  "billing.state.applying": "\u062F\u0631 \u062D\u0627\u0644 \u0627\u0639\u0645\u0627\u0644",
  "billing.state.approved": "\u062A\u0623\u06CC\u06CC\u062F \u0634\u062F",
  "billing.state.rejected": "\u0631\u062F \u0634\u062F",
  "billing.state.expired": "\u0645\u0646\u0642\u0636\u06CC \u0634\u062F",
  "billing.reviewBtn": "\u0628\u0631\u0631\u0633\u06CC \u0631\u0633\u06CC\u062F \u0648 \u0627\u0642\u062F\u0627\u0645",
  "billing.viewReceiptBtn": "\u0645\u0634\u0627\u0647\u062F\u0647 \u062C\u0632\u0626\u06CC\u0627\u062A",
  "billing.manualCheckBtn": "\u0628\u0631\u0631\u0633\u06CC \u0648\u0636\u0639\u06CC\u062A MMD",
  "billing.modalTitle": "\u0628\u0631\u0631\u0633\u06CC \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0645\u062F\u06CC\u062F",
  "billing.loadingReceipt": "\u062F\u0631 \u062D\u0627\u0644 \u062F\u0631\u06CC\u0627\u0641\u062A \u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F\u2026",
  "billing.freeInvoice": "\u0641\u0627\u06A9\u062A\u0648\u0631 \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0627\u0633\u062A \u0648 \u0646\u06CC\u0627\u0632\u06CC \u0628\u0647 \u0631\u0633\u06CC\u062F \u0628\u0627\u0646\u06A9\u06CC \u0646\u062F\u0627\u0631\u062F.",
  "billing.noReceipt": "\u062A\u0635\u0648\u06CC\u0631\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
  "billing.receiptHint": "\u0631\u0633\u06CC\u062F \u0631\u0627 \u0628\u0627 \u0648\u0627\u0631\u06CC\u0632 \u0628\u0627\u0646\u06A9\u06CC \u062A\u0637\u0628\u06CC\u0642 \u0628\u062F\u0647\u061B \u0622\u0648\u0627\u0645\u0634 \u062A\u0623\u06CC\u06CC\u062F \u0628\u0627\u0646\u06A9\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0627\u0646\u062C\u0627\u0645 \u0646\u0645\u06CC\u200C\u062F\u0647\u062F.",
  "billing.approveBtn": "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0639\u0645\u0627\u0644 \u062A\u0645\u062F\u06CC\u062F",
  "billing.rejectToggleBtn": "\u0631\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0627 \u062F\u0644\u06CC\u0644",
  "billing.rejectReasonLabel": "\u062F\u0644\u06CC\u0644 \u0631\u062F (\u0642\u0627\u0628\u0644 \u0645\u0634\u0627\u0647\u062F\u0647 \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631)",
  "billing.rejectReasonPlaceholder": "\u0645\u062B\u0644\u0627\u064B \u0645\u0628\u0644\u063A \u0648\u0627\u0631\u06CC\u0632\u06CC \u0628\u0627 \u0641\u0627\u06A9\u062A\u0648\u0631 \u0645\u0637\u0627\u0628\u0642\u062A \u0646\u062F\u0627\u0631\u062F\u2026",
  "billing.rejectSubmitBtn": "\u062B\u0628\u062A \u0631\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A",
  "billing.manualTargetTitle": "\u0645\u0642\u0627\u062F\u06CC\u0631 \u0646\u0647\u0627\u06CC\u06CC \u0645\u0648\u0631\u062F \u0627\u0646\u062A\u0638\u0627\u0631 \u062F\u0631 MMD",
  "billing.manualTargetHint": "\u0627\u0628\u062A\u062F\u0627 \u0645\u0642\u062F\u0627\u0631\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u0631\u0627 \u062F\u0631 \u062E\u0648\u062F \u067E\u0646\u0644 MMD \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646. \u0627\u06CC\u0646 \u062F\u06A9\u0645\u0647 \u0641\u0642\u0637 \u062A\u0623\u06CC\u06CC\u062F \u062F\u0633\u062A\u06CC \u062B\u0628\u062A \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u062A\u0645\u062F\u06CC\u062F \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u0646\u0645\u06CC\u200C\u0641\u0631\u0633\u062A\u062F.",
  "billing.confirmManualBtn": "\u062B\u0628\u062A \u062A\u0623\u06CC\u06CC\u062F \u062F\u0633\u062A\u06CC MMD",
  "billing.walletCharge": "\u06A9\u0633\u0631 \u0627\u0632 \u06A9\u06CC\u0641 \u067E\u0648\u0644:",
  "billing.rejectionReason": "\u062F\u0644\u06CC\u0644 \u0631\u062F:",
  "billing.reviewWarning": "\u0646\u062A\u06CC\u062C\u0647 \u0627\u0639\u0645\u0627\u0644 \u0642\u0637\u0639\u06CC \u0646\u06CC\u0633\u062A\u061B \u0642\u0628\u0644 \u0627\u0632 \u0647\u0631 \u0627\u0642\u062F\u0627\u0645 \u0648\u0636\u0639\u06CC\u062A \u0631\u0627 \u062F\u0631 MMD \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.",
  "billing.approvedToast": "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0645\u062F\u06CC\u062F \u062A\u0623\u06CC\u06CC\u062F \u0634\u062F.",
  "billing.rejectedToast": "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u062F \u0634\u062F \u0648 \u062F\u0644\u06CC\u0644 \u062B\u0628\u062A \u06AF\u0631\u062F\u06CC\u062F.",
  "billing.manualConfirmedToast": "\u062A\u0623\u06CC\u06CC\u062F \u062F\u0633\u062A\u06CC MMD \u062B\u0628\u062A \u0634\u062F.",
  "more.title": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062F\u0633\u062A\u0631\u0633\u06CC \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A",
  "more.userManagerTitle": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644 (User Manager)",
  "more.userManagerSub": "\u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u0648\u0631\u0648\u062F \u0628\u0647 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0622\u0648\u0627\u0645\u0634\u061B \u06A9\u0627\u0645\u0644\u0627\u064B \u0645\u062C\u0632\u0627 \u0627\u0632 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0633\u0631\u0648\u06CC\u0633 \u0648 \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u0631\u062F.",
  "more.userManagerViewer": "\u0641\u0647\u0631\u0633\u062A \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0646\u0642\u0634 \u0645\u062F\u06CC\u0631 \u0642\u0627\u0628\u0644 \u0628\u0631\u0631\u0633\u06CC \u0627\u0633\u062A.",
  "more.userManagerUnavailable": "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u067E\u0646\u0644 \u0631\u0648\u06CC \u0646\u0634\u0633\u062A Mini App \u0645\u062D\u062F\u0648\u062F \u0634\u062F\u0647 \u0627\u0633\u062A. \u0628\u0631\u0627\u06CC \u0633\u0627\u062E\u062A\u060C \u062A\u063A\u06CC\u06CC\u0631 \u06AF\u0630\u0631\u0648\u0627\u0698\u0647 \u06CC\u0627 \u0644\u063A\u0648 \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644 \u0627\u0632 \u067E\u0646\u0644 \u0648\u0628 \u0627\u0635\u0644\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.",
  "more.userManagerPanelOnly": "\u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u062D\u0633\u0627\u0633 \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644 (\u0633\u0627\u062E\u062A\u060C \u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC MFA\u060C \u0644\u063A\u0648) \u0628\u0631\u0627\u06CC \u0627\u0645\u0646\u06CC\u062A \u0628\u06CC\u0634\u062A\u0631 \u062F\u0631 \u067E\u0646\u0644 \u0648\u0628 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.",
  "more.mfaOn": "MFA \u0641\u0639\u0627\u0644",
  "more.mfaOff": "MFA \u062E\u0627\u0645\u0648\u0634",
  "more.permissionsTitle": "\u0645\u062D\u062F\u0648\u062F\u06CC\u062A\u200C\u0647\u0627\u06CC \u0646\u0642\u0634 \u0648 \u0645\u062C\u0648\u0632 \u0646\u0634\u0633\u062A",
  "more.cap.network": "\u067E\u0627\u06CC\u0634 \u0634\u0628\u06A9\u0647 \u0648 \u0633\u0631\u0648\u0631\u0647\u0627",
  "more.cap.networkOps": "\u0639\u0645\u0644\u06CC\u0627\u062A \u0633\u0631\u0648\u0631\u060C \u062A\u0648\u0646\u0644 \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F",
  "more.cap.directory": "\u062F\u0627\u06CC\u0631\u06A9\u062A\u0648\u0631\u06CC \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0633\u0631\u0648\u06CC\u0633",
  "more.cap.billing": "\u0635\u0641 \u062A\u0645\u062F\u06CC\u062F \u0648 \u062A\u0623\u06CC\u06CC\u062F \u0631\u0633\u06CC\u062F",
  "more.cap.secrets": "\u0622\u062F\u0631\u0633 \u067E\u0646\u0644\u060C \u06A9\u0644\u06CC\u062F\u0647\u0627 \u0648 \u06A9\u0627\u0631\u062A \u0628\u0627\u0646\u06A9\u06CC",
  "more.cap.allowed": "\u0645\u062C\u0627\u0632",
  "more.cap.denied": "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644 / \u0645\u062D\u062F\u0648\u062F",
  "more.cap.redacted": "\u0645\u062E\u0641\u06CC (\u0641\u0642\u0637 \u067E\u0646\u0644 \u0648\u0628)",
  "more.appearanceTitle": "\u0638\u0627\u0647\u0631 \u0648 \u0632\u0628\u0627\u0646",
  "more.themeLabel": "\u067E\u0648\u0633\u062A\u0647 \u0628\u0635\u0631\u06CC",
  "more.theme.neon": "Neon (\u062A\u06CC\u0631\u0647)",
  "more.theme.atlas": "Atlas (\u0631\u0648\u0634\u0646)",
  "more.langLabel": "\u0632\u0628\u0627\u0646 \u0631\u0627\u0628\u0637",
  "more.updatesTitle": "\u0646\u0633\u062E\u0647 \u0648 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC",
  "more.updatesIdle": "\u0628\u0631\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC \u0622\u062E\u0631\u06CC\u0646 \u0646\u0633\u062E\u0647\u060C \u062F\u06A9\u0645\u0647 \u0628\u0631\u0631\u0633\u06CC \u0631\u0627 \u0628\u0632\u0646.",
  "more.updatesCheck": "\u0628\u0631\u0631\u0633\u06CC \u0646\u0633\u062E\u0647",
  "more.updatesApply": "\u0646\u0635\u0628 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC",
  "more.updatesAvailable": "\u0646\u0633\u062E\u0647 \u062C\u062F\u06CC\u062F \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A",
  "more.updatesCurrent": "\u0628\u0647\u200C\u0631\u0648\u0632 \u0627\u0633\u062A"
};
var enMessages = {
  "brand.subtitle": "Network Control Center",
  "role.admin": "Admin",
  "role.viewer": "Viewer",
  "status.live": "Live",
  "status.preview": "Preview",
  "action.refresh": "Refresh",
  "action.retry": "Retry",
  "action.close": "Close",
  "action.cancel": "Cancel",
  "action.save": "Save",
  "action.add": "Add",
  "action.delete": "Delete",
  "action.prev": "Previous",
  "action.next": "Next",
  "action.copy": "Copy link",
  "action.qr": "Link & QR",
  "action.copied": "Subscription link copied.",
  "action.copyFailed": "Automatic copy failed; select the link manually.",
  "action.downloadQr": "Download QR",
  "boot.title": "avameshsystem Control Center",
  "boot.authenticating": "Authenticating with Telegram\u2026",
  "boot.needTelegram": "This page must be opened from inside Telegram.",
  "nav.home": "Home",
  "nav.network": "Network",
  "nav.services": "Services",
  "nav.billing": "Billing",
  "nav.more": "More",
  "home.eyebrow": "TELEGRAM MINI APP",
  "home.title": "Network & Service Control",
  "home.greetingDefault": "Monitor servers, tunnels, service directories, and renewal receipts in one mobile workspace.",
  "home.greetingUser": "Hello {name}; your network and services are ready to inspect.",
  "home.stat.servers": "Servers Online",
  "home.stat.tunnels": "Tunnels Healthy",
  "home.stat.alerts": "Active Alerts",
  "home.stat.pending": "Pending Receipts",
  "home.stat.role": "Session Role",
  "home.quick.title": "Quick Access",
  "home.quick.sub": "Most-used actions",
  "home.quick.servers": "Servers",
  "home.quick.serversSub": "Core & slave host health",
  "home.quick.tunnels": "Tunnels",
  "home.quick.tunnelsSub": "Status, traffic & controls",
  "home.quick.services": "Service Users",
  "home.quick.servicesSub": "PasarGuard & MMD",
  "home.quick.billing": "Receipt Queue",
  "home.quick.billingSub": "Review & approve renewals",
  "home.quick.resources": "Live Resources",
  "home.quick.resourcesSub": "CPU, RAM & forwards",
  "home.alerts.title": "Active Alerts",
  "home.alerts.stable": "All systems stable",
  "home.alerts.count": "{count} items need attention",
  "home.alerts.empty": "No active alerts right now. The network is healthy.",
  "home.alerts.serverDown": "Host {host} is unreachable.",
  "home.alerts.tunnelDown": "At least one tunnel endpoint is not responding.",
  "home.topology.title": "Network Topology Overview",
  "home.topology.open": "Full view",
  "network.servers": "Servers",
  "network.tunnels": "Tunnels",
  "network.topology": "Topology",
  "network.resources": "Resources & Forwards",
  "network.addServer": "Add server",
  "network.addForward": "New rule",
  "network.core": "Core \xB7 Central",
  "network.slave": "Slave",
  "network.online": "Online",
  "network.offline": "Offline",
  "network.unknown": "Unknown",
  "network.up": "Up",
  "network.down": "Degraded",
  "network.active": "Active",
  "network.stopped": "Stopped",
  "network.serverTest": "Test SSH",
  "network.serverResources": "Resources",
  "network.tunnelStart": "Start",
  "network.tunnelRestart": "Restart",
  "network.tunnelStop": "Stop",
  "network.tunnelsCount": "{count} tunnels",
  "network.noServers": "No servers registered yet.",
  "network.noTunnels": "No tunnels available to display.",
  "network.noResources": "Resource samples are not ready yet.",
  "network.noForwards": "No forward rules configured.",
  "network.forwardsAdminOnly": "Forward rule management is restricted to admins.",
  "network.forwardsTitle": "Forward Rules",
  "network.resourcesTitle": "Live Server Resources",
  "network.sampleTime": "Sample {time}",
  "network.trafficReceived": "\u2193 RX",
  "network.trafficSent": "\u2191 TX",
  "network.trafficTotal": "Total",
  "network.trafficPending": "Collecting traffic counters\u2026",
  "network.trafficFromUsers": "\u2193 From users",
  "network.trafficToUsers": "\u2191 To users",
  "network.topologyEmpty": "Not enough snapshot data to render a network topology.",
  "network.topologyHint": "Tap any node or link to inspect live metrics.",
  "network.topologyNodes": "{count} nodes",
  "network.topologyLinks": "{count} links",
  "network.topologyHealthy": "{count} healthy",
  "services.title": "Service Directories",
  "services.pgUsers": "PasarGuard Users",
  "services.mmdUsers": "MMD Users",
  "services.pgAdmins": "PasarGuard Admins",
  "services.pgAdminsNote": "PasarGuard service admins & representatives (distinct from AvaMesh panel admins in More).",
  "services.unavailableTitle": "Service Directory Unavailable",
  "services.unavailableBody": "The Telegram bridge has not enabled directory access for this session, or the service is not configured.",
  "services.loading": "Loading directory from server\u2026",
  "services.syncing": "AvaMesh is preparing the initial directory sync in the background.",
  "services.unconfigured": "This service provider is not configured on the central panel yet.",
  "services.forbidden": "Directory access is not permitted for the current session.",
  "services.unavailable": "Provider is temporarily unreachable and no cached directory is available.",
  "services.stale": "Latest sync failed; showing the last cached directory.",
  "services.reauth": "MMD session requires re-authentication in the main web panel.",
  "services.empty": "No entries on this page.",
  "services.filterEmpty": "No entries match your search or status filter.",
  "services.searchPlaceholder": "Search username\u2026",
  "services.allStatuses": "All statuses",
  "services.range": "{from}\u2013{to} of {total}",
  "services.sort.username": "Name",
  "services.sort.status": "Status",
  "services.sort.expire": "Expiry",
  "services.sort.usage": "Usage",
  "services.user.active": "Active",
  "services.user.disabled": "Disabled",
  "services.user.limited": "Limited",
  "services.user.expired": "Expired",
  "services.user.on_hold": "On Hold",
  "services.user.revoked": "Revoked",
  "services.user.unknown": "Unknown",
  "services.user.unlimited": "Unlimited",
  "services.user.noExpiry": "No expiry",
  "services.user.fromFirstUse": "On first use",
  "services.user.daysLeft": "{days}d left",
  "services.user.by": "Owner:",
  "services.user.total": "Total:",
  "services.user.subRedacted": "Subscription link redacted by Telegram bridge",
  "services.user.subTitle": "Subscription Link & QR",
  "services.user.subHint": "Share this link only with the subscriber. QR is rendered locally in your browser.",
  "services.wallet.external": "External billing \xB7 Requires owner approval",
  "services.wallet.mode": "Wallet",
  "services.wallet.balance": "Balance:",
  "services.wallet.customRate": "Custom rate",
  "services.wallet.defaultRate": "Default rate",
  "services.wallet.noRate": "No rate configured",
  "services.wallet.readOnly": "Wallet editing and representative emulation are not exposed in Mini App.",
  "billing.title": "Renewals & Receipt Queue",
  "billing.pasarguard": "PasarGuard",
  "billing.mmd": "MMD",
  "billing.unavailableTitle": "Billing Queue Restricted",
  "billing.unavailableBody": "Reviewing receipts and approving renewals requires separate Telegram admin billing entitlement.",
  "billing.panelOnlyNotice": "Bank card, tariff settings, and provider credentials are redacted from Mini App and managed in the main web panel only.",
  "billing.loading": "Loading renewal requests\u2026",
  "billing.empty": "No renewal requests recorded for this provider.",
  "billing.filterEmpty": "No requests match the current filter or search.",
  "billing.searchPlaceholder": "Search username or reason\u2026",
  "billing.filter.all": "All statuses",
  "billing.filter.pending": "Pending / Review",
  "billing.filter.approved": "Approved",
  "billing.filter.rejected": "Rejected",
  "billing.state.pending": "Pending review",
  "billing.state.review": "Manual review needed",
  "billing.state.applying": "Applying",
  "billing.state.approved": "Approved",
  "billing.state.rejected": "Rejected",
  "billing.state.expired": "Expired",
  "billing.reviewBtn": "Review & Receipt",
  "billing.viewReceiptBtn": "View Details",
  "billing.manualCheckBtn": "Verify MMD Status",
  "billing.modalTitle": "Review Renewal Request",
  "billing.loadingReceipt": "Loading receipt image\u2026",
  "billing.freeInvoice": "Free invoice \u2014 no bank receipt required.",
  "billing.noReceipt": "No receipt image was attached to this request.",
  "billing.receiptHint": "Verify the bank transfer independently; AvaMesh does not auto-verify bank payments.",
  "billing.approveBtn": "Approve & Apply Renewal",
  "billing.rejectToggleBtn": "Reject with Reason",
  "billing.rejectReasonLabel": "Rejection reason (visible to user)",
  "billing.rejectReasonPlaceholder": "e.g., Transfer amount does not match invoice\u2026",
  "billing.rejectSubmitBtn": "Submit Rejection",
  "billing.manualTargetTitle": "Expected Final Values in MMD",
  "billing.manualTargetHint": "Check the current values in the MMD panel first. This button only records manual confirmation and will not re-send the renewal.",
  "billing.confirmManualBtn": "Confirm Manual MMD Status",
  "billing.walletCharge": "Wallet deduction:",
  "billing.rejectionReason": "Rejection reason:",
  "billing.reviewWarning": "Apply outcome is uncertain; verify directly in MMD before acting.",
  "billing.approvedToast": "Renewal request approved.",
  "billing.rejectedToast": "Request rejected and reason recorded.",
  "billing.manualConfirmedToast": "Manual MMD confirmation recorded.",
  "more.title": "Access & Settings",
  "more.userManagerTitle": "Panel Admins (User Manager)",
  "more.userManagerSub": "AvaMesh panel login accounts \u2014 strictly separate from service users and PasarGuard admins.",
  "more.userManagerViewer": "Panel admin accounts are only visible to admin sessions.",
  "more.userManagerUnavailable": "Panel account management is gated to full web panel admin sessions. Use the main web panel to create, reset MFA, or revoke panel admins.",
  "more.userManagerPanelOnly": "Sensitive panel account mutations (create, MFA reset, revoke) remain exclusive to the main web panel.",
  "more.mfaOn": "MFA On",
  "more.mfaOff": "MFA Off",
  "more.permissionsTitle": "Session Role & Entitlements",
  "more.cap.network": "Network & server telemetry",
  "more.cap.networkOps": "Server, tunnel & forward controls",
  "more.cap.directory": "Service user directories",
  "more.cap.billing": "Renewal & receipt approvals",
  "more.cap.secrets": "Origin URLs, credentials & bank card",
  "more.cap.allowed": "Enabled",
  "more.cap.denied": "Restricted",
  "more.cap.redacted": "Redacted (web panel only)",
  "more.appearanceTitle": "Appearance & Language",
  "more.themeLabel": "Visual Theme",
  "more.theme.neon": "Neon (Dark)",
  "more.theme.atlas": "Atlas (Light)",
  "more.langLabel": "Interface Language",
  "more.updatesTitle": "Version & Updates",
  "more.updatesIdle": "Tap Check to inspect the latest release status.",
  "more.updatesCheck": "Check version",
  "more.updatesApply": "Apply update",
  "more.updatesAvailable": "Update available",
  "more.updatesCurrent": "Up to date"
};
function t(locale, key, params) {
  const table = locale === "en" ? enMessages : faMessages;
  let text = table[key] ?? faMessages[key] ?? key;
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${name}\\}`, "g"), String(value));
    }
  }
  return text;
}
function formatNumber(locale, value, options) {
  return new Intl.NumberFormat(locale === "en" ? "en-US" : "fa-IR", options).format(value);
}
function formatToman(locale, value) {
  return locale === "en" ? `${formatNumber(locale, value)} Toman` : `${formatNumber(locale, value)} \u062A\u0648\u0645\u0627\u0646`;
}
function formatShortTime(locale, timestampMs) {
  return new Date(timestampMs).toLocaleTimeString(locale === "en" ? "en-US" : "fa-IR", {
    hour: "2-digit",
    minute: "2-digit"
  });
}
function formatShortDate(locale, timestampMs) {
  return new Date(timestampMs).toLocaleDateString(locale === "en" ? "en-US" : "fa-IR", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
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
  const bytes = [];
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    bytes.push(c & 255);
  }
  return bytes;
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
    const bytes = [];
    for (let i = 0; i < s.length; i += 1) {
      const c = s.charCodeAt(i);
      if (c < 128) {
        bytes.push(c);
      } else {
        const b = unicodeMap[s.charAt(i)];
        if (typeof b == "number") {
          if ((b & 255) == b) {
            bytes.push(b);
          } else {
            bytes.push(b >>> 8);
            bytes.push(b & 255);
          }
        } else {
          bytes.push(unknownChar);
        }
      }
    }
    return bytes;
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
    const ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
    lostPoint += ratio * 10;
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
var qrPolynomial = function(num, shift) {
  if (typeof num.length == "undefined") {
    throw num.length + "/" + shift;
  }
  const _num = (function() {
    let offset = 0;
    while (offset < num.length && num[offset] == 0) {
      offset += 1;
    }
    const _num2 = new Array(num.length - offset + shift);
    for (let i = 0; i < num.length - offset; i += 1) {
      _num2[i] = num[i + offset];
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
    const num2 = new Array(_this.getLength() + e.getLength() - 1);
    for (let i = 0; i < _this.getLength(); i += 1) {
      for (let j = 0; j < e.getLength(); j += 1) {
        num2[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i)) + QRMath.glog(e.getAt(j)));
      }
    }
    return qrPolynomial(num2, 0);
  };
  _this.mod = function(e) {
    if (_this.getLength() - e.getLength() < 0) {
      return _this;
    }
    const ratio = QRMath.glog(_this.getAt(0)) - QRMath.glog(e.getAt(0));
    const num2 = new Array(_this.getLength());
    for (let i = 0; i < _this.getLength(); i += 1) {
      num2[i] = _this.getAt(i);
    }
    for (let i = 0; i < e.getLength(); i += 1) {
      num2[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i)) + ratio);
    }
    return qrPolynomial(num2, 0).mod(e);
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
  _this.put = function(num, length) {
    for (let i = 0; i < length; i += 1) {
      _this.putBit((num >>> length - i - 1 & 1) == 1);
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
    let num = 0;
    for (let i = 0; i < s.length; i += 1) {
      num = num * 10 + chatToNum(s.charAt(i));
    }
    return num;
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
  const bytes = b.toByteArray();
  for (let i = 0; i < bytes.length; i += 1) {
    base64.writeByte(bytes[i]);
  }
  base64.flush();
  return "data:image/gif;base64," + base64;
};
var qrcode_default = qrcode;
var stringToBytes = qrcode.stringToBytes;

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
function roleLabel(state2) {
  if (state2.locale === "en") {
    return state2.role === "admin" ? "Admin" : "Viewer";
  }
  return state2.role === "admin" ? "\u0645\u062F\u06CC\u0631" : "\u0645\u0634\u0627\u0647\u062F\u0647\u200C\u06AF\u0631";
}
function tunnelGroupStatus(tunnels) {
  const states = tunnels.map((tunnel) => tunnel.health?.state || "unknown");
  if (states.some((value) => value === "down" || value === "error")) return "down";
  if (states.length > 1 && states.every((value) => value === "up")) return "up";
  return "unknown";
}
function pendingBillingCount(requests) {
  return requests.filter((row) => row.status === "pending" || row.status === "review" || row.status === "applying").length;
}
function totalPendingBilling(state2) {
  if (state2.role !== "admin" || !state2.capabilities.billing) return 0;
  return pendingBillingCount(state2.billing.pasarguard.requests) + pendingBillingCount(state2.billing.mmd.requests);
}
function networkSummary(snapshot) {
  const servers = allServers(snapshot);
  const statuses = servers.map((server) => statusOf(snapshot, server.id));
  const groups = groupedTunnels(snapshot);
  const serverOnline = statuses.filter((status) => status.reachable === true).length;
  const serverOffline = statuses.filter((status) => status.reachable === false).length;
  const tunnelHealthy = groups.filter(([, tunnels]) => tunnelGroupStatus(tunnels) === "up").length;
  const tunnelDegraded = groups.filter(([, tunnels]) => tunnelGroupStatus(tunnels) === "down").length;
  return {
    serverTotal: servers.length,
    serverOnline,
    tunnelTotal: groups.length,
    tunnelHealthy,
    tunnelDegraded,
    alertCount: serverOffline + tunnelDegraded
  };
}

// web/src/telegram/presenters.ts
var SUB_PATHS = {
  pasarguard: /^\/ava\/sub\/[A-Za-z0-9_-]{43}$/,
  mmd: /^\/ava\/mmd\/sub\/[A-Za-z0-9_-]{43}$/
};
function percentage(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 0;
}
function meterTone(value) {
  if (value >= 85) return "high";
  if (value >= 65) return "mid";
  return "";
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
function formatBytesLocale(value, locale) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "\u2014";
  let amount = value;
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  const formatted = new Intl.NumberFormat(locale === "en" ? "en-US" : "fa-IR", { maximumFractionDigits: 1 }).format(amount);
  return `${formatted} ${units[unitIndex]}`;
}
function transferHtml(traffic, receivedLabel = "\u2193 \u062F\u0631\u06CC\u0627\u0641\u062A", sentLabel = "\u2191 \u0627\u0631\u0633\u0627\u0644", totalLabel = "\u062C\u0645\u0639", pendingLabel = "\u062F\u0631 \u062D\u0627\u0644 \u062C\u0645\u0639\u200C\u0622\u0648\u0631\u06CC \u062D\u062C\u0645 \u062A\u0628\u0627\u062F\u0644\u2026") {
  if (!traffic) return escapeHtml(pendingLabel);
  const rx = Number(traffic.received_bytes) || 0;
  const tx = Number(traffic.sent_bytes) || 0;
  const total = Number(traffic.total_bytes) || rx + tx;
  const rxPct = total > 0 ? Math.round(rx / total * 100) : 50;
  const txPct = total > 0 ? 100 - rxPct : 50;
  return `<div class="traffic-summary"><div class="traffic-nums"><span>${escapeHtml(receivedLabel)} <bdi dir="ltr">${escapeHtml(formatBytes(rx))}</bdi></span><span>${escapeHtml(sentLabel)} <bdi dir="ltr">${escapeHtml(formatBytes(tx))}</bdi></span><span>${escapeHtml(totalLabel)} <bdi dir="ltr">${escapeHtml(formatBytes(total))}</bdi></span></div><div class="traffic-split-bar" aria-hidden="true"><i class="rx" style="width:${rxPct}%"></i><i class="tx" style="width:${txPct}%"></i></div></div>`;
}
function healthPill(status, label2, locale = "fa") {
  const defaultLabels = {
    up: t(locale, "network.up"),
    down: t(locale, "network.offline"),
    unknown: t(locale, "network.unknown")
  };
  return `<span class="pill ${healthState(status)}"><i class="dot" aria-hidden="true"></i>${escapeHtml(label2 || defaultLabels[status] || status)}</span>`;
}
function quotaPercent(used, limit) {
  if (typeof used !== "number" || typeof limit !== "number" || !Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) {
    return null;
  }
  return Math.max(0, Math.min(100, used / limit * 100));
}
function safeSubscriptionUrl(raw, origin, provider, allowPreviewLocal = false) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const candidate = trimmed.startsWith("/") ? `${origin}${trimmed}` : trimmed;
    const parsed = new URL(candidate);
    const allowedProtocol = parsed.protocol === "https:" || allowPreviewLocal && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (!allowedProtocol || parsed.origin !== origin || parsed.username || parsed.password || parsed.search || parsed.hash || !SUB_PATHS[provider].test(parsed.pathname)) {
      return null;
    }
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}
function paintLocalQr(value, canvas) {
  const ctx = canvas.getContext("2d");
  if (!value || !ctx) return false;
  const code = qrcode_default(0, "M");
  code.addData(value, "Byte");
  code.make();
  const modules = code.getModuleCount();
  const quiet = 4;
  const pixel = 8;
  const size = (modules + quiet * 2) * pixel;
  canvas.width = size;
  canvas.height = size;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#000000";
  for (let y = 0; y < modules; y += 1) {
    for (let x = 0; x < modules; x += 1) {
      if (code.isDark(y, x)) {
        ctx.fillRect((x + quiet) * pixel, (y + quiet) * pixel, pixel, pixel);
      }
    }
  }
  return true;
}
function formatMmdExpiryTarget(milliseconds, locale) {
  if (milliseconds >= 0) {
    const date = new Date(milliseconds);
    const localStr = date.toLocaleString(locale === "en" ? "en-US" : "fa-IR");
    return locale === "en" ? `Expiry date: ${localStr} (${date.toISOString()})` : `\u062A\u0627\u0631\u06CC\u062E \u0627\u0646\u0642\u0636\u0627: ${localStr} \xB7 ${date.toISOString()}`;
  }
  let left = -milliseconds;
  const units = [
    [864e5, "\u0631\u0648\u0632", "d"],
    [36e5, "\u0633\u0627\u0639\u062A", "h"],
    [6e4, "\u062F\u0642\u06CC\u0642\u0647", "m"],
    [1e3, "\u062B\u0627\u0646\u06CC\u0647", "s"]
  ];
  const fmt = new Intl.NumberFormat(locale === "en" ? "en-US" : "fa-IR");
  const parts = [];
  for (const [factor, faUnit, enUnit] of units) {
    const count = Math.floor(left / factor);
    if (count > 0) {
      parts.push(locale === "en" ? `${fmt.format(count)}${enUnit}` : `${fmt.format(count)} ${faUnit}`);
      left %= factor;
    }
  }
  return locale === "en" ? `Duration after first use: ${parts.join(" ") || "0s"}` : `\u0645\u0647\u0644\u062A \u067E\u0633 \u0627\u0632 \u0627\u0648\u0644\u06CC\u0646 \u0627\u0633\u062A\u0641\u0627\u062F\u0647: ${parts.join(" \u0648 ") || "\u06F0 \u062B\u0627\u0646\u06CC\u0647"}`;
}

// web/src/telegram/service-adapter.ts
var AVA_SERVICE_PREFIX = "/api/v1/telegram/ava-service";
var MAX_RECEIPT_BYTES = 2 * 1024 * 1024;
function decodeJpegReceiptBase64(encoded) {
  if (typeof encoded !== "string") {
    throw new Error("\u0641\u0631\u0645\u062A \u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  const base64 = encoded.trim().replace(/^data:image\/jpeg;base64,/i, "");
  if (!base64 || base64.length > Math.ceil(MAX_RECEIPT_BYTES / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new Error("\u0641\u0631\u0645\u062A \u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  const raw = atob(base64);
  if (raw.length > MAX_RECEIPT_BYTES || raw.length < 4) {
    throw new Error("\u0627\u0646\u062F\u0627\u0632\u0647 \u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) {
    throw new Error("\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u0628\u0627\u06CC\u062F \u062F\u0631 \u0642\u0627\u0644\u0628 JPEG \u0628\u0627\u0634\u062F.");
  }
  return new Blob([bytes], { type: "image/jpeg" });
}
function createFailClosedCapabilities(error) {
  return {
    ok: false,
    directory: false,
    billing: false,
    loaded: true,
    error: error ?? null
  };
}
function parseCapabilitiesPayload(payload) {
  if (typeof payload !== "object" || payload === null) {
    return createFailClosedCapabilities("Invalid capabilities response");
  }
  const raw = payload;
  if (raw.ok !== true) {
    return createFailClosedCapabilities();
  }
  return {
    ok: true,
    directory: raw.directory === true,
    billing: raw.billing === true,
    loaded: true,
    error: null
  };
}
function createTelegramServiceAdapter(api2) {
  return {
    async getCapabilities(signal) {
      try {
        const data = await api2(`${AVA_SERVICE_PREFIX}/capabilities`, { signal });
        return parseCapabilitiesPayload(data);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return createFailClosedCapabilities(message);
      }
    },
    async getPasarGuardUsers({ offset, sort, direction }, signal) {
      const query = new URLSearchParams({
        offset: String(Math.max(0, Math.floor(offset))),
        sort,
        direction
      });
      return api2(
        `${AVA_SERVICE_PREFIX}/directory/pasarguard/users?${query.toString()}`,
        { signal }
      );
    },
    async getPasarGuardAdmins({ offset }, signal) {
      const query = new URLSearchParams({
        offset: String(Math.max(0, Math.floor(offset)))
      });
      return api2(
        `${AVA_SERVICE_PREFIX}/directory/pasarguard/admins?${query.toString()}`,
        { signal }
      );
    },
    async getMmdUsers({ offset }, signal) {
      const query = new URLSearchParams({
        offset: String(Math.max(0, Math.floor(offset)))
      });
      return api2(
        `${AVA_SERVICE_PREFIX}/directory/mmd/users?${query.toString()}`,
        { signal }
      );
    },
    async getBillingQueue(provider, signal) {
      const data = await api2(
        `${AVA_SERVICE_PREFIX}/billing/${provider}`,
        { signal }
      );
      return {
        requests: Array.isArray(data?.requests) ? data.requests : []
      };
    },
    async postPasarGuardBilling(body, signal) {
      return api2(`${AVA_SERVICE_PREFIX}/billing/pasarguard`, {
        method: "POST",
        body: JSON.stringify(body),
        signal
      });
    },
    async postMmdBilling(body, signal) {
      return api2(`${AVA_SERVICE_PREFIX}/billing/mmd`, {
        method: "POST",
        body: JSON.stringify(body),
        signal
      });
    },
    async listPanelAccounts(signal) {
      try {
        const result = await api2("/api/v1/admin/accounts", {
          method: "POST",
          body: JSON.stringify({ action: "list" }),
          signal
        });
        if (!Array.isArray(result?.items)) {
          return { available: false, items: [] };
        }
        return { available: true, items: result.items };
      } catch (error) {
        return {
          available: false,
          items: [],
          error: error instanceof Error ? error.message : String(error)
        };
      }
    }
  };
}

// web/src/panel/mesh-viewport.ts
function meshViewport(width, height, nodes, zoom) {
  let left = 0, right = width, top = 0, bottom = height;
  for (const { x, y, label: label2, host, meshIp } of nodes) {
    const halfWidth = Math.max(100, Array.from(label2).length * 11, Array.from(host).length * 9, Array.from(meshIp).length * 9);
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

// web/src/telegram/topology.ts
var label = (value, limit) => {
  const chars = Array.from(value);
  return chars.length > limit ? chars.slice(0, limit - 1).join("") + "\u2026" : value;
};
function fallback(snapshot) {
  const nodes = allServers(snapshot).map((s) => ({ ...s, ...statusOf(snapshot, s.id), id: s.id }));
  const known = new Set(nodes.map((n) => n.id));
  const links = [];
  for (const [id, tunnels] of groupedTunnels(snapshot)) {
    const ids = [...new Set(tunnels.map((item) => item.server_id || "local"))].filter((id2) => known.has(id2));
    for (const b of ids.slice(1)) {
      links.push({
        id: ids.length > 2 ? id + ":" + b : id,
        a: ids[0],
        b,
        count: 1,
        active_count: tunnels.some((item) => item.health?.state === "up") ? 1 : 0
      });
    }
  }
  return { nodes, links, positions: {} };
}
function renderTopologyMarkup(snapshot, locale, options = {}) {
  const { nodes, links, positions } = snapshot.topology ?? fallback(snapshot);
  if (nodes.length <= 1 && links.length === 0) {
    return `<div class="empty-card">${escapeHtml(t(locale, "network.topologyEmpty"))}</div>`;
  }
  const W = 1520, H = Math.max(940, 920 + Math.max(0, nodes.length - 8) * 14);
  const cx = W / 2, cy = H / 2, peers = nodes.filter((n2) => n2.id !== "local");
  const rx = Math.min(630, Math.max(390, Math.max(1, peers.length) * 190 / (2 * Math.PI)));
  const ry = Math.min(420, Math.max(270, Math.max(1, peers.length) * 150 / (2 * Math.PI)));
  const defaults = /* @__PURE__ */ new Map([["local", { x: cx, y: cy }]]);
  peers.forEach((n2, i) => {
    const angle = peers.length === 1 ? Math.PI : -Math.PI / 2 + 2 * Math.PI * i / peers.length;
    defaults.set(n2.id, { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
  });
  const fitted = nodes.map((n2) => {
    const p = Object.prototype.hasOwnProperty.call(positions, n2.id) ? positions[n2.id] : void 0;
    const valid = p && Number.isFinite(p.x) && Number.isFinite(p.y);
    const point = valid ? { x: Math.max(115, Math.min(W - 115, p.x)), y: Math.max(125, Math.min(H - 125, p.y)) } : defaults.get(n2.id) ?? { x: cx, y: cy };
    const local = n2.id === "local";
    const name = local && locale === "en" ? "Central Core" : n2.name || n2.id;
    const host = local && locale === "en" ? "Central Panel" : n2.host || "";
    return {
      ...point,
      id: n2.id,
      label: label(name, 25),
      host: label(host, 48),
      name,
      fullHost: host,
      meshIp: n2.mesh_ip || "",
      version: n2.app_version || statusOf(snapshot, n2.id).app_version || "\u2014",
      kind: local ? "central" : n2.location === "iran" ? "iran" : "abroad",
      status: local || n2.reachable === true ? "up" : n2.reachable === false ? "down" : "unknown"
    };
  });
  const byId = new Map(fitted.map((n2) => [n2.id, n2]));
  const validLinks = links.filter((e2) => e2.a !== e2.b && byId.has(e2.a) && byId.has(e2.b) && Number.isInteger(e2.count) && Number.isInteger(e2.active_count) && e2.count > 0 && e2.active_count >= 0 && e2.active_count <= e2.count);
  const summary = (e2) => locale === "fa" ? `${e2.count} \u062A\u0648\u0646\u0644 \xB7 ${e2.active_count} \u0628\u0631\u0642\u0631\u0627\u0631` : `${e2.count} links \xB7 ${e2.active_count} up`;
  const edgesSvg = validLinks.map((e2) => {
    const a = byId.get(e2.a), b = byId.get(e2.b);
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.max(1, Math.hypot(dx, dy));
    const mx = (a.x + b.x) / 2 - dy / len * 16, my = (a.y + b.y) / 2 + dx / len * 16;
    const d = `M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`;
    const status = e2.active_count === e2.count ? "up" : e2.active_count ? "partial" : "down";
    const text = summary(e2), w = Math.max(126, Math.min(210, text.length * 7.2 + 28));
    return `<g class="topo-edge-group ${options.selectedId === "edge:" + e2.id ? "is-selected" : ""}" data-topo-select="edge:${escapeHtml(e2.id)}" tabindex="0" role="button" aria-label="${escapeHtml(a.name + " \u2194 " + b.name + " \xB7 " + text)}"><title>${escapeHtml(a.name + " \u2194 " + b.name + " \xB7 " + text)}</title><path class="topo-edge-hit" d="${d}"/><path class="topo-edge is-${status}" d="${d}"/><rect class="topo-edge-pill is-${status}" x="${mx - w / 2}" y="${my - 17}" width="${w}" height="34" rx="12"/><text class="topo-edge-text" x="${mx}" y="${my + 1}">${escapeHtml(text)}</text></g>`;
  }).join("");
  const nodesSvg = fitted.map((n2) => {
    const height = n2.kind === "iran" ? 165 : n2.kind === "central" ? 230 : 197.5;
    const degree = validLinks.filter((e2) => e2.a === n2.id || e2.b === n2.id).length;
    return `<g class="topo-node ${options.selectedId === "node:" + n2.id ? "is-selected" : ""}" data-topo-select="node:${escapeHtml(n2.id)}" tabindex="0" role="button" aria-label="${escapeHtml(n2.name)}"><title>${escapeHtml(n2.name + " \xB7 " + n2.fullHost)}</title><g transform="translate(${n2.x} ${n2.y})"><rect x="-88" y="-112" width="176" height="192" fill="transparent" pointer-events="all"/><g transform="translate(0 -56) scale(.5)"><image class="topo-node-art" href="/assets/mesh-${n2.kind}.svg" x="-100" y="${-height / 2}" width="200" height="${height}" preserveAspectRatio="xMidYMid meet"/></g><circle class="topo-node-dot is-${n2.status}" cx="67" cy="-102" r="5"/><text class="topo-node-title" x="0" y="9" direction="auto">${escapeHtml(n2.label)}</text><text class="topo-node-host" x="0" y="28" direction="ltr">${escapeHtml(n2.host)}</text>${n2.meshIp ? `<text class="topo-node-meta" x="0" y="45" direction="ltr">Mesh \xB7 ${escapeHtml(n2.meshIp)}</text>` : ""}<text class="topo-node-meta" x="0" y="${n2.meshIp ? 62 : 47}">${escapeHtml(t(locale, "network.topologyLinks", { count: degree }))}</text></g></g>`;
  }).join("");
  const picked = options.selectedId ?? "";
  const n = picked.startsWith("node:") ? byId.get(picked.slice(5)) : void 0;
  const e = picked.startsWith("edge:") ? validLinks.find((edge) => edge.id === picked.slice(5)) : void 0;
  const inspector = options.compact ? "" : n ? `<div class="topo-inspector"><div class="topo-inspector-main"><strong>${escapeHtml(n.name)}</strong>${healthPill(n.status, t(locale, n.status === "up" ? "network.online" : n.status === "down" ? "network.offline" : "network.unknown"), locale)}</div><div class="topo-inspector-meta"><bdi dir="ltr">${escapeHtml(n.fullHost)}</bdi> \xB7 <bdi dir="ltr">${escapeHtml(n.version)}</bdi></div></div>` : e ? `<div class="topo-inspector"><strong>${escapeHtml(byId.get(e.a).name + " \u2194 " + byId.get(e.b).name)}</strong><span>${escapeHtml(summary(e))}</span></div>` : `<div class="topo-inspector is-hint">${escapeHtml(t(locale, "network.topologyHint"))}</div>`;
  const box = meshViewport(W, H, fitted, 1).join(" ");
  return `<div class="topo-wrap ${options.compact ? "is-compact" : ""}"><div class="topo-summary-strip"><span>${escapeHtml(t(locale, "network.topologyNodes", { count: nodes.length }))}</span><span>${escapeHtml(t(locale, "network.topologyLinks", { count: validLinks.length }))}</span><span class="is-ok">${escapeHtml(t(locale, "network.topologyHealthy", { count: validLinks.filter((e2) => e2.active_count === e2.count).length }))}</span></div><div class="topo-canvas" tabindex="0"><svg viewBox="${box}" aria-label="${escapeHtml(t(locale, "home.topology.title"))}">${edgesSvg}${nodesSvg}</svg></div>${inspector}</div>`;
}

// web/src/telegram/views.ts
function el(selector) {
  const found = document.querySelector(selector);
  if (!found) throw new Error(`Mini App view element is missing: ${selector}`);
  return found;
}
function make(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== void 0) node.textContent = text;
  return node;
}
function createTelegramViews(state2, callbacks) {
  function syncStaticI18n() {
    const loc = state2.locale;
    document.documentElement.lang = loc;
    document.documentElement.dir = loc === "en" ? "ltr" : "rtl";
    document.documentElement.dataset.layoutTheme = state2.theme;
    for (const node of document.querySelectorAll("[data-i18n]")) {
      const key = node.dataset.i18n;
      if (key) node.textContent = t(loc, key);
    }
    for (const node of document.querySelectorAll("[data-i18n-placeholder]")) {
      const key = node.dataset.i18nPlaceholder;
      if (key) node.placeholder = t(loc, key);
    }
    for (const node of document.querySelectorAll("[data-i18n-aria]")) {
      const key = node.dataset.i18nAria;
      if (key) node.setAttribute("aria-label", t(loc, key));
    }
    el("#roleLabel").textContent = roleLabel(state2);
    el("#liveBadgeText").textContent = state2.preview ? t(loc, "status.preview") : t(loc, "status.live");
    el("#langToggleBtn").textContent = loc === "fa" ? "EN" : "FA";
    el("#themeToggleBtn").textContent = state2.theme === "atlas" ? "Neon" : "Atlas";
    el("#greeting").textContent = state2.user ? t(loc, "home.greetingUser", { name: state2.user }) : t(loc, "home.greetingDefault");
    const pendingTotal = totalPendingBilling(state2);
    const badge = el("#billingNavBadge");
    badge.hidden = pendingTotal <= 0;
    badge.textContent = pendingTotal > 99 ? "99+" : formatNumber(loc, pendingTotal);
  }
  function renderStats() {
    const loc = state2.locale;
    const summary = networkSummary(state2.snapshot);
    const pendingTotal = totalPendingBilling(state2);
    const fourthStat = state2.role === "admin" && state2.capabilities.billing ? `<div class="stat"><span>${escapeHtml(t(loc, "home.stat.pending"))}</span><b class="${pendingTotal ? "warn" : "ok"}">${escapeHtml(formatNumber(loc, pendingTotal))}</b></div>` : `<div class="stat"><span>${escapeHtml(t(loc, "home.stat.role"))}</span><b class="role-val">${escapeHtml(roleLabel(state2))}</b></div>`;
    el("#stats").innerHTML = `
      <div class="stat"><span>${escapeHtml(t(loc, "home.stat.servers"))}</span><b class="${summary.serverOnline === summary.serverTotal ? "ok" : "warn"}">${escapeHtml(formatNumber(loc, summary.serverOnline))}<small> / ${escapeHtml(formatNumber(loc, summary.serverTotal))}</small></b></div>
      <div class="stat"><span>${escapeHtml(t(loc, "home.stat.tunnels"))}</span><b class="${summary.tunnelDegraded ? "bad" : "ok"}">${escapeHtml(formatNumber(loc, summary.tunnelHealthy))}<small> / ${escapeHtml(formatNumber(loc, summary.tunnelTotal))}</small></b></div>
      <div class="stat"><span>${escapeHtml(t(loc, "home.stat.alerts"))}</span><b class="${summary.alertCount ? "bad" : "ok"}">${escapeHtml(formatNumber(loc, summary.alertCount))}</b></div>
      ${fourthStat}
    `;
    el("#alertCount").textContent = summary.alertCount ? t(loc, "home.alerts.count", { count: formatNumber(loc, summary.alertCount) }) : t(loc, "home.alerts.stable");
    el("#lastUpdated").textContent = state2.lastUpdatedAt ? formatShortTime(loc, state2.lastUpdatedAt) : "\u2014";
  }
  function renderHome() {
    const loc = state2.locale;
    const rows = [];
    for (const server of allServers(state2.snapshot)) {
      const status = statusOf(state2.snapshot, server.id);
      if (status.reachable === false) {
        const displayName = loc === "en" && server.id === "local" ? "Central Core" : server.name || server.id;
        rows.push(`<article class="item is-alert">
          <div class="item-main">
            <div>
              <div class="item-title">${escapeHtml(displayName)}</div>
              <div class="item-sub">${escapeHtml(t(loc, "home.alerts.serverDown", { host: server.host || server.id }))}</div>
            </div>
            ${healthPill("down", t(loc, "network.offline"), loc)}
          </div>
        </article>`);
      }
    }
    for (const [id, tunnels] of groupedTunnels(state2.snapshot)) {
      if (tunnelGroupStatus(tunnels) === "down") {
        rows.push(`<article class="item is-alert">
          <div class="item-main">
            <div>
              <div class="item-title"><bdi dir="ltr">${escapeHtml(id)}</bdi></div>
              <div class="item-sub">${escapeHtml(t(loc, "home.alerts.tunnelDown"))}</div>
            </div>
            ${healthPill("down", t(loc, "network.down"), loc)}
          </div>
          ${state2.role === "admin" ? `<div class="action-bar"><div class="action-bar-main"><button type="button" class="action" data-op="restart" data-tunnel="${escapeHtml(id)}">\u21BB ${escapeHtml(t(loc, "network.tunnelRestart"))}</button></div></div>` : ""}
        </article>`);
      }
    }
    el("#alerts").innerHTML = rows.join("") || `<div class="empty-card">${escapeHtml(t(loc, "home.alerts.empty"))}</div>`;
    el("#homeTopology").innerHTML = renderTopologyMarkup(state2.snapshot, loc, { compact: true });
  }
  function renderServers() {
    const loc = state2.locale;
    const addBtn = el("#addServerBtn");
    addBtn.hidden = state2.role !== "admin";
    const rows = allServers(state2.snapshot).map((server) => {
      const isCore = server.id === "local";
      const status = statusOf(state2.snapshot, server.id);
      const resource = resourceOf(state2.snapshot, server.id);
      const count = state2.snapshot.tunnels.filter((tunnel) => String(tunnel.server_id || "local") === String(server.id)).length;
      const health = status.reachable === true ? "up" : status.reachable === false ? "down" : "unknown";
      const displayName = loc === "en" && isCore ? "Central Core" : server.name || server.id;
      const displayHost = loc === "en" && isCore ? "Central Panel" : server.host || "\u2014";
      const cpu = Number(resource.cpu_percent || 0);
      const ram = Number(resource.memory_percent || 0);
      const canManage = state2.role === "admin" && !isCore;
      return `<article class="item server-card ${isCore ? "is-core" : "is-slave"}">
        <div class="item-main">
          <div class="item-head-stack">
            <div class="item-title-row">
              <span class="item-title">${escapeHtml(displayName)}</span>
              <span class="role-badge ${isCore ? "is-core" : "is-slave"}">${escapeHtml(isCore ? t(loc, "network.core") : t(loc, "network.slave"))}</span>
            </div>
            <div class="item-sub">
              <bdi dir="ltr">${escapeHtml(displayHost)}</bdi> \xB7 ${escapeHtml(t(loc, "network.tunnelsCount", { count: formatNumber(loc, count) }))} \xB7 <bdi dir="ltr">${escapeHtml(status.app_version || "\u2014")}</bdi>
            </div>
          </div>
          ${healthPill(health, health === "up" ? t(loc, "network.online") : health === "down" ? t(loc, "network.offline") : t(loc, "network.unknown"), loc)}
        </div>
        <div class="metric-grid">
          <div class="metric">
            <div class="metric-row"><span>CPU</span><b>${cpu.toFixed(1)}%</b></div>
            <div class="progress"><i class="${meterTone(cpu)}" style="width:${percentage(cpu)}%"></i></div>
          </div>
          <div class="metric">
            <div class="metric-row"><span>RAM</span><b>${ram.toFixed(1)}%</b></div>
            <div class="progress"><i class="${meterTone(ram)}" style="width:${percentage(ram)}%"></i></div>
          </div>
        </div>
        <div class="action-bar">
          <div class="action-bar-main">
            ${canManage ? `<button type="button" class="action" data-server-test="${escapeHtml(server.id)}">${escapeHtml(t(loc, "network.serverTest"))}</button>` : ""}
            <button type="button" class="action ghost" data-nav-target="network:resources">${escapeHtml(t(loc, "network.serverResources"))}</button>
          </div>
          ${canManage ? `<div class="action-bar-danger"><button type="button" class="action danger" data-server-delete="${escapeHtml(server.id)}">${escapeHtml(t(loc, "action.delete"))}</button></div>` : ""}
        </div>
      </article>`;
    }).join("");
    el("#serversList").innerHTML = rows || `<div class="empty-card">${escapeHtml(t(loc, "network.noServers"))}</div>`;
  }
  function renderTunnels() {
    const loc = state2.locale;
    const groups = groupedTunnels(state2.snapshot);
    el("#tunnelCount").textContent = t(loc, "network.tunnelsCount", { count: formatNumber(loc, groups.length) });
    el("#tunnelsList").innerHTML = groups.map(([id, tunnels]) => {
      const status = tunnelGroupStatus(tunnels);
      const ips = tunnels.map((tunnel) => tunnel.health?.interface_local_ip || tunnel.metadata?.tun_local || "\u2014").join(" \u21C4 ");
      const servers = tunnels.map((tunnel) => tunnel.server_id || "local").join(" \u21C4 ");
      const first = tunnels[0];
      const rtt = tunnels.map((tunnel) => tunnel.health?.rtt_ms).filter((value) => typeof value === "number" && Number.isFinite(value)).map((value) => `${value.toFixed(1)}ms`).join(" / ") || "\u2014";
      const traffic = tunnels.find((tunnel) => tunnel.traffic)?.traffic;
      return `<article class="item">
        <div class="item-main">
          <div class="item-head-stack">
            <div class="item-title"><bdi dir="ltr">${escapeHtml(id)}</bdi></div>
            <div class="item-sub"><bdi dir="ltr">${escapeHtml(servers)}</bdi> \xB7 <bdi dir="ltr">${escapeHtml(ips)}</bdi></div>
          </div>
          ${healthPill(status, status === "up" ? t(loc, "network.up") : status === "down" ? t(loc, "network.down") : t(loc, "network.unknown"), loc)}
        </div>
        <div class="item-meta-chips">
          <span class="badge-chip"><bdi dir="ltr">${escapeHtml(first?.metadata?.transport || first?.kind || "tunnel")}</bdi></span>
          <span class="badge-chip">MTU <bdi dir="ltr">${escapeHtml(first?.metadata?.mtu || first?.metadata?.tun_mtu || "\u2014")}</bdi></span>
          <span class="badge-chip">RTT <bdi dir="ltr">${escapeHtml(rtt)}</bdi></span>
        </div>
        <div class="item-traffic">${transferHtml(traffic, t(loc, "network.trafficReceived"), t(loc, "network.trafficSent"), t(loc, "network.trafficTotal"), t(loc, "network.trafficPending"))}</div>
        ${state2.role === "admin" ? `<div class="action-bar">
          <div class="action-bar-main">
            <button type="button" class="action primary" data-op="start" data-tunnel="${escapeHtml(id)}">\u25B6 ${escapeHtml(t(loc, "network.tunnelStart"))}</button>
            <button type="button" class="action" data-op="restart" data-tunnel="${escapeHtml(id)}">\u21BB ${escapeHtml(t(loc, "network.tunnelRestart"))}</button>
          </div>
          <div class="action-bar-danger">
            <button type="button" class="action danger" data-op="stop" data-tunnel="${escapeHtml(id)}">\u23F8 ${escapeHtml(t(loc, "network.tunnelStop"))}</button>
          </div>
        </div>` : ""}
      </article>`;
    }).join("") || `<div class="empty-card">${escapeHtml(t(loc, "network.noTunnels"))}</div>`;
  }
  function renderTopologyView() {
    el("#networkTopology").innerHTML = renderTopologyMarkup(state2.snapshot, state2.locale, {
      compact: false,
      selectedId: state2.selectedTopologyId
    });
  }
  function renderResourcesAndForwards() {
    const loc = state2.locale;
    const metricLabels = [
      ["CPU", "cpu_percent"],
      ["RAM", "memory_percent"],
      [loc === "en" ? "Disk" : "\u062F\u06CC\u0633\u06A9", "disk_percent"],
      ["Swap", "swap_percent"]
    ];
    const resRows = allServers(state2.snapshot).map((server) => {
      const resource = resourceOf(state2.snapshot, server.id);
      const status = statusOf(state2.snapshot, server.id);
      const displayName = loc === "en" && server.id === "local" ? "Central Core" : server.name || server.id;
      const sampleTime = resource.checked_at ? formatShortTime(loc, resource.checked_at * 1e3) : t(loc, "network.unknown");
      const health = status.reachable === true ? "up" : status.reachable === false ? "down" : "unknown";
      const metrics = metricLabels.map(([label2, key]) => {
        const val = Number(resource[key] || 0);
        const foot = key === "cpu_percent" ? `Load ${Number(resource.load_1m || 0).toFixed(2)}` : key === "memory_percent" ? `${formatBytes(resource.memory_used_bytes)} / ${formatBytes(resource.memory_total_bytes)}` : key === "disk_percent" ? `${formatBytes(resource.disk_used_bytes)} / ${formatBytes(resource.disk_total_bytes)}` : `\u2193 ${formatBytes(resource.download_bytes_per_sec)}/s`;
        return `<div class="metric">
          <div class="metric-row"><span>${escapeHtml(label2)}</span><b>${val.toFixed(1)}%</b></div>
          <div class="progress"><i class="${meterTone(val)}" style="width:${percentage(val)}%"></i></div>
          <small><bdi dir="ltr">${escapeHtml(foot)}</bdi></small>
        </div>`;
      }).join("");
      return `<article class="item">
        <div class="item-main">
          <div>
            <div class="item-title">${escapeHtml(displayName)}</div>
            <div class="item-sub">${escapeHtml(t(loc, "network.sampleTime", { time: sampleTime }))}</div>
          </div>
          ${healthPill(health, health === "up" ? t(loc, "network.online") : health === "down" ? t(loc, "network.offline") : t(loc, "network.unknown"), loc)}
        </div>
        <div class="metric-grid">${metrics}</div>
      </article>`;
    }).join("");
    el("#resourcesList").innerHTML = resRows || `<div class="empty-card">${escapeHtml(t(loc, "network.noResources"))}</div>`;
    const addFwdBtn = el("#addForwardBtn");
    addFwdBtn.hidden = state2.role !== "admin";
    const fwdList = el("#forwardsList");
    if (state2.role !== "admin") {
      fwdList.innerHTML = `<div class="empty-card">${escapeHtml(t(loc, "network.forwardsAdminOnly"))}</div>`;
      return;
    }
    fwdList.innerHTML = state2.forwards.map((forward) => {
      const backends = (forward.backends || []).map((b) => `${b.target_type === "mesh" ? `Mesh \xB7 ${b.node_id || ""}` : b.tunnel_id || ""} \u2192 ${b.address || ""}`).join(" \xB7 ");
      return `<article class="item">
        <div class="item-main">
          <div class="item-head-stack">
            <div class="item-title"><bdi dir="ltr">${escapeHtml(forward.id)}</bdi></div>
            <div class="item-sub"><bdi dir="ltr">${escapeHtml(forward.listen_ip || "0.0.0.0")}:${escapeHtml(forward.listen_port)} \u2192 ${escapeHtml(forward.backend_port)}</bdi> \xB7 <bdi dir="ltr">${escapeHtml(forward.algorithm || "leastconn")}</bdi></div>
          </div>
          ${healthPill(forward.enabled ? "up" : "unknown", forward.enabled ? t(loc, "network.active") : t(loc, "network.stopped"), loc)}
        </div>
        ${backends ? `<div class="item-sub"><bdi dir="ltr">${escapeHtml(backends)}</bdi></div>` : ""}
        <div class="item-traffic">${transferHtml(forward.traffic, t(loc, "network.trafficFromUsers"), t(loc, "network.trafficToUsers"), t(loc, "network.trafficTotal"), t(loc, "network.trafficPending"))}</div>
        <div class="action-bar">
          <div class="action-bar-main">
            <button type="button" class="action" data-forward-toggle="${escapeHtml(forward.id)}" data-enabled="${forward.enabled ? "0" : "1"}">${escapeHtml(forward.enabled ? t(loc, "network.tunnelStop") : t(loc, "network.active"))}</button>
          </div>
          <div class="action-bar-danger">
            <button type="button" class="action danger" data-forward-delete="${escapeHtml(forward.id)}">${escapeHtml(t(loc, "action.delete"))}</button>
          </div>
        </div>
      </article>`;
    }).join("") || `<div class="empty-card">${escapeHtml(t(loc, "network.noForwards"))}</div>`;
  }
  function renderServices() {
    const loc = state2.locale;
    const gate = el("#servicesGate");
    const content = el("#servicesContent");
    if (!state2.capabilities.directory) {
      gate.hidden = false;
      content.hidden = true;
      gate.replaceChildren();
      const card = make("div", "gate-card");
      card.append(
        make("h3", "", t(loc, "services.unavailableTitle")),
        make("p", "item-sub", t(loc, "services.unavailableBody"))
      );
      if (state2.capabilities.error) {
        card.append(make("p", "notice error", state2.capabilities.error));
      }
      const retry = make("button", "action", t(loc, "action.retry"));
      retry.type = "button";
      retry.onclick = callbacks.onRetryCapabilities;
      const foot = make("div", "action-bar");
      foot.append(retry);
      card.append(foot);
      gate.append(card);
      return;
    }
    gate.hidden = true;
    content.hidden = false;
    for (const pane of content.querySelectorAll("[data-service-pane]")) {
      pane.hidden = pane.dataset.servicePane !== state2.servicesSubTab;
    }
    renderPasarGuardUsers();
    renderMmdUsers();
    renderPasarGuardAdmins();
  }
  function renderPasarGuardUsers() {
    const loc = state2.locale;
    const dir = state2.pgUsers;
    const statusEl = el("#pgUsersStatus");
    const listEl = el("#pgUsersList");
    const pagerEl = el("#pgUsersPager");
    const sortBar = el("#pgUsersSort");
    sortBar.replaceChildren();
    const sortKeys = ["username", "status", "expire", "usage"];
    for (const key of sortKeys) {
      const btn = make("button", "sort-chip" + (dir.sort === key ? " active" : ""));
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(dir.sort === key));
      const arrow = dir.sort === key ? dir.direction === "asc" ? " \u2191" : " \u2193" : "";
      btn.textContent = t(loc, `services.sort.${key}`) + arrow;
      btn.onclick = () => callbacks.onSortPasarGuard(key);
      sortBar.append(btn);
    }
    listEl.replaceChildren();
    pagerEl.replaceChildren();
    if (dir.status === "loading" && dir.items.length === 0) {
      statusEl.textContent = t(loc, "services.loading");
      listEl.append(make("div", "skeleton-card"), make("div", "skeleton-card"));
      return;
    }
    if (dir.status === "syncing" || dir.status === "unconfigured" || dir.status === "forbidden" || dir.status === "unavailable" || dir.status === "error") {
      const msgKey = dir.status === "syncing" ? "services.syncing" : dir.status === "unconfigured" ? "services.unconfigured" : dir.status === "forbidden" ? "services.forbidden" : dir.status === "unavailable" ? "services.unavailable" : "services.unavailable";
      statusEl.textContent = dir.error || t(loc, msgKey);
      const box = make("div", "empty-card");
      box.append(make("p", "", dir.error || t(loc, msgKey)));
      const retry = make("button", "action", t(loc, "action.retry"));
      retry.type = "button";
      retry.onclick = () => callbacks.onDirectoryPage("pg-users", "retry");
      box.append(retry);
      listEl.append(box);
      return;
    }
    const q = dir.search.trim().toLocaleLowerCase();
    const filtered = dir.items.filter((item) => {
      const st = item.status || "unknown";
      const matchStatus = dir.statusFilter === "all" || st === dir.statusFilter;
      const hay = `${item.username} ${item.id ?? ""} ${item.operator || ""}`.toLocaleLowerCase();
      return matchStatus && (!q || hay.includes(q));
    });
    if (dir.items.length > 0 && dir.total != null) {
      statusEl.textContent = t(loc, "services.range", {
        from: formatNumber(loc, dir.offset + 1),
        to: formatNumber(loc, dir.offset + dir.items.length),
        total: formatNumber(loc, dir.total)
      }) + (dir.stale ? ` \xB7 ${t(loc, "services.stale")}` : "");
    } else {
      statusEl.textContent = dir.items.length ? "" : t(loc, "services.empty");
    }
    if (filtered.length === 0) {
      listEl.append(make("div", "empty-card", dir.items.length ? t(loc, "services.filterEmpty") : t(loc, "services.empty")));
    } else {
      for (const item of filtered) {
        listEl.append(buildPasarGuardUserCard(item));
      }
    }
    renderPager(pagerEl, dir.trail.length > 0, dir.nextOffset !== null, "pg-users");
  }
  function buildPasarGuardUserCard(item) {
    const loc = state2.locale;
    const card = make("article", "item user-card");
    const main = make("div", "item-main");
    const head = make("div", "item-head-stack");
    const titleRow = make("div", "item-title-row");
    const nameBdi = make("bdi", "item-title", item.username);
    nameBdi.dir = "auto";
    titleRow.append(nameBdi);
    if (typeof item.id === "number" && item.id > 0) {
      const idBdi = make("bdi", "badge-chip", `#${item.id}`);
      idBdi.dir = "ltr";
      titleRow.append(idBdi);
    }
    head.append(titleRow);
    if (item.operator) {
      const opRow = make("div", "item-sub");
      const opBdi = make("bdi", "", item.operator);
      opBdi.dir = "auto";
      opRow.append(`${t(loc, "services.user.by")} `, opBdi);
      head.append(opRow);
    }
    const validStates = ["active", "disabled", "limited", "expired", "on_hold"];
    const st = validStates.find((v) => v === item.status) ?? "unknown";
    const pillTone = st === "active" ? "ok" : st === "disabled" || st === "expired" ? "bad" : "warn";
    const badge = make("span", `pill ${pillTone}`);
    badge.append(make("i", "dot"), t(loc, `services.user.${st}`));
    main.append(head, badge);
    card.append(main);
    const pct = quotaPercent(item.used_bytes, item.limit_bytes);
    const meta = make("div", "quota-block");
    const quotaRow = make("div", "metric-row");
    const usageBdi = make("bdi", "", `${formatBytesLocale(item.used_bytes, loc)} / ${item.limit_bytes === 0 ? t(loc, "services.user.unlimited") : formatBytesLocale(item.limit_bytes, loc)}`);
    usageBdi.dir = "ltr";
    quotaRow.append(usageBdi);
    const expMs = item.expires_at ? Date.parse(item.expires_at) : NaN;
    const expText = Number.isFinite(expMs) ? expMs > Date.now() ? t(loc, "services.user.daysLeft", { days: formatNumber(loc, Math.ceil((expMs - Date.now()) / 864e5)) }) : t(loc, "services.user.expired") : t(loc, "services.user.noExpiry");
    quotaRow.append(make("span", "expiry-tag", expText));
    meta.append(quotaRow);
    if (pct !== null) {
      const prog = make("div", "progress");
      const fill = make("i", meterTone(pct));
      fill.style.width = `${pct.toFixed(1)}%`;
      prog.append(fill);
      meta.append(prog);
    }
    card.append(meta);
    const rawLink = item.subscription_url || item.ava_path || null;
    const safeUrl = safeSubscriptionUrl(rawLink, window.location.origin, "pasarguard", state2.preview);
    const actions = make("div", "action-bar");
    const mainActions = make("div", "action-bar-main");
    if (safeUrl) {
      const copyBtn = make("button", "action", t(loc, "action.copy"));
      copyBtn.type = "button";
      copyBtn.onclick = () => callbacks.onCopySubscription(safeUrl);
      const qrBtn = make("button", "action primary", t(loc, "action.qr"));
      qrBtn.type = "button";
      qrBtn.onclick = () => callbacks.onOpenSubscription("pasarguard", item.username, safeUrl);
      mainActions.append(qrBtn, copyBtn);
    } else {
      const redactedNote = make("span", "redacted-note", t(loc, "services.user.subRedacted"));
      mainActions.append(redactedNote);
    }
    actions.append(mainActions);
    card.append(actions);
    return card;
  }
  function renderMmdUsers() {
    const loc = state2.locale;
    const dir = state2.mmdUsers;
    const statusEl = el("#mmdUsersStatus");
    const listEl = el("#mmdUsersList");
    const pagerEl = el("#mmdUsersPager");
    listEl.replaceChildren();
    pagerEl.replaceChildren();
    if (dir.status === "loading" && dir.items.length === 0) {
      statusEl.textContent = t(loc, "services.loading");
      listEl.append(make("div", "skeleton-card"), make("div", "skeleton-card"));
      return;
    }
    if (dir.status === "error" || dir.status === "forbidden" || dir.status === "unconfigured") {
      const msg = dir.error || t(loc, dir.status === "unconfigured" ? "services.unconfigured" : "services.forbidden");
      statusEl.textContent = msg;
      const box = make("div", "empty-card");
      box.append(make("p", "", msg));
      const retry = make("button", "action", t(loc, "action.retry"));
      retry.type = "button";
      retry.onclick = () => callbacks.onDirectoryPage("mmd-users", "retry");
      box.append(retry);
      listEl.append(box);
      return;
    }
    const problemText = dir.syncProblem === "reauth" ? `${t(loc, "services.reauth")} \xB7 ` : dir.syncProblem === "unavailable" ? `${t(loc, "services.stale")} \xB7 ` : "";
    const syncTime = dir.syncedAt ? formatShortTime(loc, Date.parse(dir.syncedAt)) : "\u2014";
    statusEl.textContent = !dir.configured ? t(loc, "services.unconfigured") : `${problemText}${t(loc, "network.sampleTime", { time: syncTime })}`;
    const q = dir.search.trim().toLocaleLowerCase();
    const filtered = dir.items.filter((u) => {
      const st = u.revoked ? "revoked" : u.enabled ? "active" : "disabled";
      const matchStatus = dir.statusFilter === "all" || st === dir.statusFilter;
      return matchStatus && (!q || u.name.toLocaleLowerCase().includes(q));
    });
    if (filtered.length === 0) {
      listEl.append(make("div", "empty-card", dir.items.length ? t(loc, "services.filterEmpty") : t(loc, "services.empty")));
    } else {
      for (const user of filtered) {
        listEl.append(buildMmdUserCard(user));
      }
    }
    renderPager(pagerEl, dir.trail.length > 0, dir.nextOffset !== null, "mmd-users");
  }
  function buildMmdUserCard(entry) {
    const loc = state2.locale;
    const card = make("article", "item user-card");
    const main = make("div", "item-main");
    const nameBdi = make("bdi", "item-title", entry.name);
    nameBdi.dir = "auto";
    const stateKey = entry.revoked ? "revoked" : entry.enabled ? "active" : "disabled";
    const tone = entry.revoked ? "bad" : entry.enabled ? "ok" : "warn";
    const badge = make("span", `pill ${tone}`);
    badge.append(make("i", "dot"), t(loc, `services.user.${stateKey}`));
    main.append(nameBdi, badge);
    card.append(main);
    const pct = quotaPercent(entry.used_bytes, entry.quota_bytes);
    const meta = make("div", "quota-block");
    const quotaRow = make("div", "metric-row");
    const quotaStr = entry.quota_bytes === 0 ? t(loc, "services.user.unlimited") : formatBytesLocale(entry.quota_bytes, loc);
    const usageBdi = make("bdi", "", `${formatBytesLocale(entry.used_bytes, loc)} / ${quotaStr}`);
    usageBdi.dir = "ltr";
    quotaRow.append(usageBdi);
    const expText = entry.expiry_ms === 0 ? t(loc, "services.user.noExpiry") : entry.expiry_ms == null ? "\u2014" : entry.expiry_ms < 0 ? t(loc, "services.user.fromFirstUse") : formatShortDate(loc, entry.expiry_ms);
    quotaRow.append(make("span", "expiry-tag", expText));
    meta.append(quotaRow);
    if (pct !== null) {
      const prog = make("div", "progress");
      const fill = make("i", meterTone(pct));
      fill.style.width = `${pct.toFixed(1)}%`;
      prog.append(fill);
      meta.append(prog);
    }
    card.append(meta);
    const rawLink = entry.subscription_url || entry.ava_path || null;
    const safeUrl = !entry.revoked ? safeSubscriptionUrl(rawLink, window.location.origin, "mmd", state2.preview) : null;
    const actions = make("div", "action-bar");
    const mainActions = make("div", "action-bar-main");
    if (safeUrl) {
      const copyBtn = make("button", "action", t(loc, "action.copy"));
      copyBtn.type = "button";
      copyBtn.onclick = () => callbacks.onCopySubscription(safeUrl);
      const qrBtn = make("button", "action primary", t(loc, "action.qr"));
      qrBtn.type = "button";
      qrBtn.onclick = () => callbacks.onOpenSubscription("mmd", entry.name, safeUrl);
      mainActions.append(qrBtn, copyBtn);
    } else if (!entry.revoked) {
      mainActions.append(make("span", "redacted-note", t(loc, "services.user.subRedacted")));
    }
    if (mainActions.childElementCount > 0) {
      actions.append(mainActions);
      card.append(actions);
    }
    return card;
  }
  function renderPasarGuardAdmins() {
    const loc = state2.locale;
    const dir = state2.pgAdmins;
    const statusEl = el("#pgAdminsStatus");
    const listEl = el("#pgAdminsList");
    const pagerEl = el("#pgAdminsPager");
    listEl.replaceChildren();
    pagerEl.replaceChildren();
    if (dir.status === "loading" && dir.items.length === 0) {
      statusEl.textContent = t(loc, "services.loading");
      listEl.append(make("div", "skeleton-card"));
      return;
    }
    if (dir.status === "error" || dir.status === "forbidden" || dir.status === "unconfigured" || dir.status === "unavailable" || dir.status === "syncing") {
      const msg = dir.error || t(loc, dir.status === "syncing" ? "services.syncing" : dir.status === "unconfigured" ? "services.unconfigured" : "services.forbidden");
      statusEl.textContent = msg;
      const box = make("div", "empty-card");
      box.append(make("p", "", msg));
      const retry = make("button", "action", t(loc, "action.retry"));
      retry.type = "button";
      retry.onclick = () => callbacks.onDirectoryPage("pg-admins", "retry");
      box.append(retry);
      listEl.append(box);
      return;
    }
    statusEl.textContent = t(loc, "services.pgAdminsNote");
    if (dir.items.length === 0) {
      listEl.append(make("div", "empty-card", t(loc, "services.empty")));
    } else {
      for (const admin of dir.items) {
        listEl.append(buildPasarGuardAdminCard(admin));
      }
    }
    renderPager(pagerEl, dir.trail.length > 0, dir.nextOffset !== null, "pg-admins");
  }
  function buildPasarGuardAdminCard(admin) {
    const loc = state2.locale;
    const card = make("article", "item");
    const main = make("div", "item-main");
    const nameBdi = make("bdi", "item-title", admin.username);
    nameBdi.dir = "auto";
    const active = admin.status === "active";
    const badge = make("span", `pill ${active ? "ok" : "warn"}`);
    badge.append(make("i", "dot"), t(loc, active ? "services.user.active" : "services.user.unknown"));
    main.append(nameBdi, badge);
    card.append(main);
    if (admin.wallet) {
      const w = admin.wallet;
      const info = make("div", "item-sub");
      if (w.mode === "external") {
        info.textContent = t(loc, "services.wallet.external");
      } else {
        const rateText = w.rates ? `${w.custom ? t(loc, "services.wallet.customRate") : t(loc, "services.wallet.defaultRate")}: GB ${formatToman(loc, w.rates.gb)} / Day ${formatToman(loc, w.rates.day)}` : t(loc, "services.wallet.noRate");
        info.textContent = `${t(loc, "services.wallet.mode")} \xB7 ${t(loc, "services.wallet.balance")} ${formatToman(loc, w.balance)} \xB7 ${rateText}`;
      }
      card.append(info);
    }
    card.append(make("div", "redacted-note", t(loc, "services.wallet.readOnly")));
    return card;
  }
  function renderPager(host, hasPrev, hasNext, kind) {
    const loc = state2.locale;
    host.hidden = !hasPrev && !hasNext;
    if (host.hidden) return;
    const prev = make("button", "action", t(loc, "action.prev"));
    prev.type = "button";
    prev.disabled = !hasPrev;
    prev.onclick = () => callbacks.onDirectoryPage(kind, "prev");
    const next = make("button", "action", t(loc, "action.next"));
    next.type = "button";
    next.disabled = !hasNext;
    next.onclick = () => callbacks.onDirectoryPage(kind, "next");
    host.append(prev, next);
  }
  function renderBilling() {
    const loc = state2.locale;
    const gate = el("#billingGate");
    const content = el("#billingContent");
    if (state2.role !== "admin" || !state2.capabilities.billing) {
      gate.hidden = false;
      content.hidden = true;
      gate.replaceChildren();
      const card = make("div", "gate-card");
      card.append(
        make("h3", "", t(loc, "billing.unavailableTitle")),
        make("p", "item-sub", t(loc, "billing.unavailableBody"))
      );
      const retry = make("button", "action", t(loc, "action.retry"));
      retry.type = "button";
      retry.onclick = callbacks.onRetryCapabilities;
      const foot = make("div", "action-bar");
      foot.append(retry);
      card.append(foot);
      gate.append(card);
      return;
    }
    gate.hidden = true;
    content.hidden = false;
    const provider = state2.billingProvider;
    const bucket = state2.billing[provider];
    const pgPending = pendingBillingCount(state2.billing.pasarguard.requests);
    const mmdPending = pendingBillingCount(state2.billing.mmd.requests);
    el("#billingTabPg").textContent = pgPending > 0 ? `${t(loc, "billing.pasarguard")} (${formatNumber(loc, pgPending)})` : t(loc, "billing.pasarguard");
    el("#billingTabMmd").textContent = mmdPending > 0 ? `${t(loc, "billing.mmd")} (${formatNumber(loc, mmdPending)})` : t(loc, "billing.mmd");
    for (const btn of content.querySelectorAll("[data-billing-provider]")) {
      const active = btn.dataset.billingProvider === provider;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    const listEl = el("#billingList");
    const statusEl = el("#billingStatus");
    listEl.replaceChildren();
    if (bucket.status === "loading" && bucket.requests.length === 0) {
      statusEl.textContent = t(loc, "billing.loading");
      listEl.append(make("div", "skeleton-card"), make("div", "skeleton-card"));
      return;
    }
    if (bucket.status === "forbidden" || bucket.status === "error") {
      const msg = bucket.error || t(loc, "billing.unavailableBody");
      statusEl.textContent = msg;
      const box = make("div", "empty-card");
      box.append(make("p", "", msg));
      const retry = make("button", "action", t(loc, "action.retry"));
      retry.type = "button";
      retry.onclick = callbacks.onRefreshBilling;
      box.append(retry);
      listEl.append(box);
      return;
    }
    statusEl.textContent = "";
    const q = bucket.search.trim().toLocaleLowerCase();
    const filtered = bucket.requests.filter((row) => {
      const matchFilter = bucket.statusFilter === "all" || row.status === bucket.statusFilter || bucket.statusFilter === "pending" && (row.status === "review" || row.status === "applying");
      const hay = `${row.username} ${row.rejection_reason || ""} ${row.review_reason || ""}`.toLocaleLowerCase();
      return matchFilter && (!q || hay.includes(q));
    });
    if (filtered.length === 0) {
      listEl.append(make("div", "empty-card", bucket.requests.length ? t(loc, "billing.filterEmpty") : t(loc, "billing.empty")));
      return;
    }
    for (const row of filtered) {
      listEl.append(buildBillingCard(provider, row));
    }
  }
  function buildBillingCard(provider, row) {
    const loc = state2.locale;
    const card = make("article", "item billing-card");
    const main = make("div", "item-main");
    const nameBdi = make("bdi", "item-title", row.username);
    nameBdi.dir = "auto";
    const stateTone = row.status === "approved" ? "ok" : row.status === "rejected" ? "bad" : "warn";
    const stateKey = `billing.state.${row.status}`;
    const badge = make("span", `pill ${stateTone}`);
    badge.append(make("i", "dot"), t(loc, stateKey));
    main.append(nameBdi, badge);
    card.append(main);
    const summary = make(
      "div",
      "item-sub",
      `${formatNumber(loc, row.days)} ${loc === "en" ? "days" : "\u0631\u0648\u0632"} \xB7 ${formatNumber(loc, row.gb)} GB \xB7 ${formatToman(loc, row.total_toman)}` + (typeof row.charge_toman === "number" ? ` \xB7 ${t(loc, "billing.walletCharge")} ${formatToman(loc, row.charge_toman)}` : "")
    );
    card.append(summary);
    if (row.status === "review") {
      card.append(make("div", "notice", t(loc, "billing.reviewWarning")));
    }
    if (row.review_reason) {
      card.append(make("div", "item-sub", row.review_reason));
    }
    if (row.rejection_reason) {
      card.append(make("div", "notice error", `${t(loc, "billing.rejectionReason")} ${row.rejection_reason}`));
    }
    const canManual = provider === "mmd" && (row.status === "review" || row.status === "applying") && Boolean(row.manual_plan);
    if (row.receipt || row.status === "pending" || canManual) {
      const actions = make("div", "action-bar");
      const mainActions = make("div", "action-bar-main");
      const btnLabel = row.status === "pending" ? t(loc, "billing.reviewBtn") : canManual ? t(loc, "billing.manualCheckBtn") : t(loc, "billing.viewReceiptBtn");
      const btn = make("button", row.status === "pending" || canManual ? "action primary" : "action", btnLabel);
      btn.type = "button";
      btn.onclick = () => callbacks.onOpenBillingReview(provider, row);
      mainActions.append(btn);
      actions.append(mainActions);
      card.append(actions);
    }
    return card;
  }
  function renderMore() {
    const loc = state2.locale;
    const accountsHost = el("#panelAdminsList");
    accountsHost.replaceChildren();
    if (state2.role !== "admin") {
      accountsHost.append(make("div", "empty-card", t(loc, "more.userManagerViewer")));
    } else if (state2.panelAccounts.status === "loading") {
      accountsHost.append(make("div", "skeleton-card"));
    } else if (state2.panelAccounts.status === "ready" && state2.panelAccounts.items.length > 0) {
      for (const account of state2.panelAccounts.items) {
        const row = make("div", "account-row");
        const ident = make("div", "account-ident");
        const nameBdi = make("bdi", "item-title", account.name);
        nameBdi.dir = "auto";
        const roleBadge = make("span", "badge-chip", account.role);
        ident.append(nameBdi, roleBadge);
        const mfaPill = make("span", `pill ${account.totp_enabled ? "ok" : "warn"}`);
        mfaPill.append(make("i", "dot"), t(loc, account.totp_enabled ? "more.mfaOn" : "more.mfaOff"));
        row.append(ident, mfaPill);
        accountsHost.append(row);
      }
      accountsHost.append(make("p", "redacted-note", t(loc, "more.userManagerPanelOnly")));
    } else {
      accountsHost.append(make("div", "notice", t(loc, "more.userManagerUnavailable")));
    }
    const matrix = el("#permissionsMatrix");
    matrix.replaceChildren();
    const rows = [
      [t(loc, "more.cap.network"), "allowed"],
      [t(loc, "more.cap.networkOps"), state2.role === "admin" ? "allowed" : "denied"],
      [t(loc, "more.cap.directory"), state2.capabilities.directory ? "allowed" : "denied"],
      [t(loc, "more.cap.billing"), state2.role === "admin" && state2.capabilities.billing ? "allowed" : "denied"],
      [t(loc, "more.cap.secrets"), "redacted"]
    ];
    for (const [label2, status2] of rows) {
      const line = make("div", "cap-row");
      line.append(make("span", "", label2));
      const pill = make("span", `pill ${status2 === "allowed" ? "ok" : status2 === "redacted" ? "neutral" : "warn"}`);
      pill.textContent = t(loc, `more.cap.${status2}`);
      line.append(pill);
      matrix.append(line);
    }
    for (const btn of document.querySelectorAll("[data-set-theme]")) {
      const active = btn.dataset.setTheme === state2.theme;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    for (const btn of document.querySelectorAll("[data-set-locale]")) {
      const active = btn.dataset.setLocale === state2.locale;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    const status = state2.updates;
    el("#versionText").textContent = status ? `${status.current_version || "\u2014"} \xB7 ${status.latest_version || "\u2014"} \xB7 ${status.update_available ? t(loc, "more.updatesAvailable") : t(loc, "more.updatesCurrent")}` : t(loc, "more.updatesIdle");
    el("#checkUpdateBtn").hidden = state2.role !== "admin";
    el("#applyUpdateBtn").hidden = !(status?.update_available && state2.role === "admin");
  }
  function syncNavigation() {
    for (const view of document.querySelectorAll(".view")) {
      view.classList.toggle("active", view.dataset.view === state2.tab);
    }
    for (const tabBtn of document.querySelectorAll(".bottom-nav .tab")) {
      const active = tabBtn.dataset.tab === state2.tab;
      tabBtn.classList.toggle("active", active);
      tabBtn.setAttribute("aria-current", active ? "page" : "false");
    }
    for (const subBtn of document.querySelectorAll("[data-network-sub]")) {
      const active = subBtn.dataset.networkSub === state2.networkSubTab;
      subBtn.classList.toggle("active", active);
      subBtn.setAttribute("aria-pressed", String(active));
    }
    for (const pane of document.querySelectorAll("[data-network-pane]")) {
      pane.hidden = pane.dataset.networkPane !== state2.networkSubTab;
    }
    for (const subBtn of document.querySelectorAll("[data-services-sub]")) {
      const active = subBtn.dataset.servicesSub === state2.servicesSubTab;
      subBtn.classList.toggle("active", active);
      subBtn.setAttribute("aria-pressed", String(active));
    }
  }
  function renderAll() {
    syncStaticI18n();
    syncNavigation();
    renderStats();
    renderHome();
    renderServers();
    renderTunnels();
    renderTopologyView();
    renderResourcesAndForwards();
    renderServices();
    renderBilling();
    renderMore();
  }
  return {
    renderAll,
    syncNavigation,
    renderStats,
    renderHome,
    renderServers,
    renderTunnels,
    renderTopologyView,
    renderResourcesAndForwards,
    renderServices,
    renderBilling,
    renderMore
  };
}

// web/src/telegram/app.ts
var tg = window.Telegram?.WebApp;
var $ = (selector) => document.querySelector(selector);
var toastTimer;
var lastFocusedBeforeModal = null;
var activeReceiptUrl = "";
var activeModalAbort = null;
function createEmptyDirectory() {
  return {
    status: "idle",
    items: [],
    offset: 0,
    trail: [],
    nextOffset: null,
    total: null,
    stale: false,
    syncedAt: null,
    syncProblem: null,
    configured: true,
    error: null,
    search: "",
    statusFilter: "all",
    sort: "username",
    direction: "asc"
  };
}
function resolveInitialTheme(params) {
  const fromQuery = params.get("theme");
  if (fromQuery === "atlas" || fromQuery === "neon") return fromQuery;
  try {
    const saved = window.localStorage.getItem("avamesh_tg_theme");
    if (saved === "atlas" || saved === "neon") return saved;
  } catch {
  }
  if (tg?.colorScheme === "light") return "atlas";
  return "neon";
}
function resolveInitialLocale(params) {
  const fromQuery = params.get("lang");
  if (fromQuery === "en" || fromQuery === "fa") return fromQuery;
  try {
    const saved = window.localStorage.getItem("avamesh_tg_locale");
    if (saved === "en" || saved === "fa") return saved;
  } catch {
  }
  return "fa";
}
var searchParams = new URLSearchParams(window.location.search);
var isPreviewMode = ["127.0.0.1", "localhost"].includes(window.location.hostname) && searchParams.get("preview") === "1";
var state = {
  role: "viewer",
  user: "",
  preview: isPreviewMode,
  theme: resolveInitialTheme(searchParams),
  locale: resolveInitialLocale(searchParams),
  snapshot: { servers: [], statuses: [], tunnels: [], resources: [] },
  forwards: [],
  updates: null,
  capabilities: { ok: false, directory: false, billing: false, loaded: false, error: null },
  pgUsers: createEmptyDirectory(),
  pgAdmins: createEmptyDirectory(),
  mmdUsers: createEmptyDirectory(),
  billing: {
    pasarguard: { status: "idle", requests: [], error: null, search: "", statusFilter: "all" },
    mmd: { status: "idle", requests: [], error: null, search: "", statusFilter: "all" }
  },
  panelAccounts: { status: "idle", items: [], error: null },
  busy: false,
  tab: "home",
  networkSubTab: "servers",
  servicesSubTab: "pg-users",
  billingProvider: "pasarguard",
  selectedTopologyId: null,
  lastUpdatedAt: null
};
function api(path, options = {}) {
  if (isPreviewMode) return Promise.reject(new Error("Network requests are disabled in preview."));
  return requestJson(path, { credentials: "include", ...options });
}
var previewCapsParam = searchParams.get("caps");
var previewCapsMode = previewCapsParam === "none" || previewCapsParam === "dir" ? previewCapsParam : "all";
var serviceAdapter = isPreviewMode ? createPreviewServiceAdapter(previewCapsMode) : createTelegramServiceAdapter(api);
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function toast(text) {
  const el2 = $("#toast");
  const span = el2.querySelector("span");
  if (span) span.textContent = text;
  el2.style.display = "flex";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el2.style.display = "none";
  }, 3e3);
}
function confirmAction(text) {
  return tg?.showConfirm ? new Promise((resolve) => tg.showConfirm?.(text, resolve)) : Promise.resolve(window.confirm(text));
}
function applyTelegramChrome() {
  const bg = state.theme === "atlas" ? "#eeeee7" : "#0b1118";
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = bg;
  tg?.setHeaderColor?.(bg);
  tg?.setBackgroundColor?.(bg);
  const safeTop = (tg?.safeAreaInset?.top || 0) + (tg?.contentSafeAreaInset?.top || 0);
  const safeBottom = (tg?.safeAreaInset?.bottom || 0) + (tg?.contentSafeAreaInset?.bottom || 0);
  if (safeTop > 0) document.documentElement.style.setProperty("--tg-safe-top", `${safeTop}px`);
  if (safeBottom > 0) document.documentElement.style.setProperty("--tg-safe-bottom", `${safeBottom}px`);
}
function setTheme(theme) {
  state.theme = theme;
  try {
    window.localStorage.setItem("avamesh_tg_theme", theme);
  } catch {
  }
  applyTelegramChrome();
  views.renderAll();
}
function setLocale(locale) {
  state.locale = locale;
  try {
    window.localStorage.setItem("avamesh_tg_locale", locale);
  } catch {
  }
  views.renderAll();
}
function openModal(contentNode, ariaLabel) {
  closeModal(false);
  lastFocusedBeforeModal = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const layer = $("#modalLayer");
  const modal = $("#modal");
  modal.replaceChildren();
  if (ariaLabel) modal.setAttribute("aria-label", ariaLabel);
  if (typeof contentNode === "string") {
    modal.innerHTML = contentNode;
  } else {
    modal.append(contentNode);
  }
  layer.classList.add("open");
  layer.setAttribute("aria-hidden", "false");
  const firstFocusable = modal.querySelector('button, input, select, textarea, [tabindex="0"]');
  firstFocusable?.focus();
}
function closeModal(restoreFocus = true) {
  activeModalAbort?.abort();
  activeModalAbort = null;
  if (activeReceiptUrl) {
    URL.revokeObjectURL(activeReceiptUrl);
    activeReceiptUrl = "";
  }
  const layer = $("#modalLayer");
  const modal = $("#modal");
  layer.classList.remove("open");
  layer.setAttribute("aria-hidden", "true");
  modal.replaceChildren();
  if (restoreFocus && lastFocusedBeforeModal && document.contains(lastFocusedBeforeModal)) {
    lastFocusedBeforeModal.focus();
  }
  lastFocusedBeforeModal = null;
}
async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
function openSubscriptionModal(_provider, username, safeUrl) {
  const loc = state.locale;
  const wrap = document.createElement("div");
  wrap.className = "modal-stack";
  const head = document.createElement("div");
  head.className = "modal-head";
  const title = document.createElement("h3");
  title.textContent = `${t(loc, "services.user.subTitle")} \xB7 ${username}`;
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "action ghost";
  closeBtn.textContent = t(loc, "action.close");
  closeBtn.onclick = () => closeModal();
  head.append(title, closeBtn);
  const hint = document.createElement("p");
  hint.className = "item-sub";
  hint.textContent = t(loc, "services.user.subHint");
  const canvas = document.createElement("canvas");
  canvas.className = "qr-canvas";
  paintLocalQr(safeUrl, canvas);
  const input = document.createElement("input");
  input.type = "text";
  input.readOnly = true;
  input.dir = "ltr";
  input.className = "link-field";
  input.value = safeUrl;
  input.onclick = () => input.select();
  const status = document.createElement("p");
  status.className = "item-sub";
  status.setAttribute("role", "status");
  const actions = document.createElement("div");
  actions.className = "modal-foot";
  const dlBtn = document.createElement("button");
  dlBtn.type = "button";
  dlBtn.className = "action";
  dlBtn.textContent = t(loc, "action.downloadQr");
  dlBtn.onclick = () => {
    const a = document.createElement("a");
    a.download = `ava-sub-${username.replace(/[^a-zA-Z0-9_-]/g, "") || "qr"}.png`;
    a.href = canvas.toDataURL("image/png");
    a.click();
  };
  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "action primary";
  copyBtn.textContent = t(loc, "action.copy");
  copyBtn.onclick = async () => {
    const ok = await copyText(safeUrl);
    status.textContent = ok ? t(loc, "action.copied") : t(loc, "action.copyFailed");
  };
  actions.append(dlBtn, copyBtn);
  wrap.append(head, hint, canvas, input, status, actions);
  openModal(wrap, title.textContent);
}
function openBillingReviewModal(provider, row) {
  const loc = state.locale;
  const wrap = document.createElement("div");
  wrap.className = "modal-stack";
  const head = document.createElement("div");
  head.className = "modal-head";
  const title = document.createElement("h3");
  title.textContent = t(loc, "billing.modalTitle");
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "action ghost";
  closeBtn.textContent = t(loc, "action.close");
  closeBtn.onclick = () => closeModal();
  head.append(title, closeBtn);
  const summary = document.createElement("p");
  summary.className = "item-sub";
  summary.textContent = `${row.username} \xB7 ${formatNumber(loc, row.days)} ${loc === "en" ? "days" : "\u0631\u0648\u0632"} \xB7 ${formatNumber(loc, row.gb)} GB \xB7 ${formatToman(loc, row.total_toman)}` + (typeof row.charge_toman === "number" ? ` \xB7 ${t(loc, "billing.walletCharge")} ${formatToman(loc, row.charge_toman)}` : "");
  const status = document.createElement("p");
  status.className = "item-sub";
  status.setAttribute("role", "status");
  const img = document.createElement("img");
  img.className = "receipt-img";
  img.alt = loc === "en" ? "Payment receipt" : "\u062A\u0635\u0648\u06CC\u0631 \u0631\u0633\u06CC\u062F \u067E\u0631\u062F\u0627\u062E\u062A";
  img.hidden = true;
  wrap.append(head, summary);
  const canManual = provider === "mmd" && (row.status === "review" || row.status === "applying") && Boolean(row.manual_plan);
  let manualBtn = null;
  if (canManual && row.manual_plan) {
    const planBox = document.createElement("div");
    planBox.className = "notice";
    const planTitle = document.createElement("strong");
    planTitle.textContent = t(loc, "billing.manualTargetTitle");
    planBox.append(planTitle);
    if (typeof row.manual_plan.expiry_after_ms === "number") {
      const p = document.createElement("p");
      p.textContent = formatMmdExpiryTarget(row.manual_plan.expiry_after_ms, loc);
      planBox.append(p);
    }
    if (typeof row.manual_plan.quota_after_bytes === "number") {
      const gbVal = row.manual_plan.quota_after_bytes / 1073741824;
      const p = document.createElement("p");
      p.textContent = loc === "en" ? `Expected quota: ${formatNumber(loc, gbVal, { maximumFractionDigits: 2 })} GB` : `\u062D\u062C\u0645 \u06A9\u0644 \u0645\u0648\u0631\u062F \u0627\u0646\u062A\u0638\u0627\u0631: ${formatNumber(loc, gbVal, { maximumFractionDigits: 2 })} \u06AF\u06CC\u06AF\u0627\u0628\u0627\u06CC\u062A`;
      planBox.append(p);
    }
    const planHint = document.createElement("p");
    planHint.className = "item-sub";
    planHint.textContent = t(loc, "billing.manualTargetHint");
    planBox.append(planHint);
    wrap.append(planBox);
  }
  wrap.append(status, img);
  let busy = false;
  let receiptLoaded = !row.receipt && row.total_toman === 0;
  let approveBtn = null;
  let rejectToggleBtn = null;
  let rejectSubmitBtn = null;
  const syncButtons = () => {
    closeBtn.disabled = busy;
    if (approveBtn) approveBtn.disabled = busy || !receiptLoaded && row.total_toman !== 0;
    if (rejectToggleBtn) rejectToggleBtn.disabled = busy;
    if (rejectSubmitBtn) rejectSubmitBtn.disabled = busy;
    if (manualBtn) manualBtn.disabled = busy;
  };
  const actions = document.createElement("div");
  actions.className = "action-bar";
  const mainActions = document.createElement("div");
  mainActions.className = "action-bar-main";
  const dangerActions = document.createElement("div");
  dangerActions.className = "action-bar-danger";
  if (canManual) {
    manualBtn = document.createElement("button");
    manualBtn.type = "button";
    manualBtn.className = "action primary";
    manualBtn.textContent = t(loc, "billing.confirmManualBtn");
    manualBtn.onclick = async () => {
      if (busy) return;
      const msg = loc === "en" ? "Have you verified these final values directly in the MMD panel?" : "\u0622\u06CC\u0627 \u0645\u0642\u062F\u0627\u0631\u0647\u0627\u06CC \u0646\u0647\u0627\u06CC\u06CC \u0631\u0627 \u062F\u0631 \u062E\u0648\u062F \u067E\u0646\u0644 MMD \u0628\u0631\u0631\u0633\u06CC \u06A9\u0631\u062F\u0647\u200C\u0627\u06CC\u061F";
      if (!await confirmAction(msg)) return;
      busy = true;
      syncButtons();
      try {
        await serviceAdapter.postMmdBilling({ action: "confirm_manual", id: row.id });
        closeModal();
        toast(t(loc, "billing.manualConfirmedToast"));
        await loadBilling(provider);
      } catch (err) {
        status.textContent = errorMessage(err);
      } finally {
        busy = false;
        syncButtons();
      }
    };
    mainActions.append(manualBtn);
  }
  const rejectForm = document.createElement("form");
  rejectForm.className = "reject-form";
  rejectForm.hidden = true;
  if (row.status === "pending") {
    approveBtn = document.createElement("button");
    approveBtn.type = "button";
    approveBtn.className = "action primary";
    approveBtn.textContent = t(loc, "billing.approveBtn");
    approveBtn.onclick = async () => {
      if (busy || !receiptLoaded && row.total_toman !== 0) return;
      const question = row.total_toman === 0 ? loc === "en" ? "Apply this free renewal?" : "\u062A\u0645\u062F\u06CC\u062F \u0631\u0627\u06CC\u06AF\u0627\u0646 \u0628\u0631\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631 \u0627\u0639\u0645\u0627\u0644 \u0634\u0648\u062F\u061F" : loc === "en" ? `Have you independently verified the transfer of ${formatToman(loc, row.total_toman)}?` : `\u0648\u0627\u0631\u06CC\u0632 ${formatToman(loc, row.total_toman)} \u0631\u0627 \u062C\u062F\u0627\u06AF\u0627\u0646\u0647 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0631\u062F\u06CC\u061F \u0628\u0627 \u062A\u0623\u06CC\u06CC\u062F\u060C \u062A\u0645\u062F\u06CC\u062F \u0627\u0639\u0645\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F.`;
      if (!await confirmAction(question)) return;
      busy = true;
      syncButtons();
      try {
        if (provider === "pasarguard") {
          await serviceAdapter.postPasarGuardBilling({ action: "billing_accept", id: row.id });
        } else {
          await serviceAdapter.postMmdBilling({ action: "approve", id: row.id });
        }
        closeModal();
        toast(t(loc, "billing.approvedToast"));
        await loadBilling(provider);
      } catch (err) {
        status.textContent = errorMessage(err);
      } finally {
        busy = false;
        syncButtons();
      }
    };
    mainActions.append(approveBtn);
    rejectToggleBtn = document.createElement("button");
    rejectToggleBtn.type = "button";
    rejectToggleBtn.className = "action danger";
    rejectToggleBtn.textContent = t(loc, "billing.rejectToggleBtn");
    rejectToggleBtn.onclick = () => {
      rejectForm.hidden = !rejectForm.hidden;
      if (!rejectForm.hidden) rejectForm.querySelector("textarea")?.focus();
    };
    dangerActions.append(rejectToggleBtn);
    const field = document.createElement("div");
    field.className = "field";
    const label2 = document.createElement("label");
    label2.textContent = t(loc, "billing.rejectReasonLabel");
    const textarea = document.createElement("textarea");
    textarea.rows = 3;
    textarea.maxLength = 500;
    textarea.required = true;
    textarea.placeholder = t(loc, "billing.rejectReasonPlaceholder");
    field.append(label2, textarea);
    rejectSubmitBtn = document.createElement("button");
    rejectSubmitBtn.type = "submit";
    rejectSubmitBtn.className = "action danger";
    rejectSubmitBtn.textContent = t(loc, "billing.rejectSubmitBtn");
    rejectForm.append(field, rejectSubmitBtn);
    rejectForm.onsubmit = async (ev) => {
      ev.preventDefault();
      if (busy) return;
      const reason = textarea.value.trim();
      if (!reason) {
        textarea.focus();
        return;
      }
      const confirmMsg = loc === "en" ? `Reject request for ${row.username} and send this reason?` : `\u062F\u0631\u062E\u0648\u0627\u0633\u062A ${row.username} \u0631\u062F \u0648 \u0627\u06CC\u0646 \u062F\u0644\u06CC\u0644 \u062B\u0628\u062A \u0634\u0648\u062F\u061F`;
      if (!await confirmAction(confirmMsg)) return;
      busy = true;
      syncButtons();
      try {
        if (provider === "pasarguard") {
          await serviceAdapter.postPasarGuardBilling({ action: "billing_reject", id: row.id, reason });
        } else {
          await serviceAdapter.postMmdBilling({ action: "reject", id: row.id, reason });
        }
        closeModal();
        toast(t(loc, "billing.rejectedToast"));
        await loadBilling(provider);
      } catch (err) {
        status.textContent = errorMessage(err);
      } finally {
        busy = false;
        syncButtons();
      }
    };
  }
  if (mainActions.childElementCount || dangerActions.childElementCount) {
    actions.append(mainActions);
    if (dangerActions.childElementCount) actions.append(dangerActions);
    wrap.append(actions);
  }
  if (row.status === "pending") wrap.append(rejectForm);
  openModal(wrap, title.textContent);
  syncButtons();
  if (!row.receipt) {
    status.textContent = row.total_toman === 0 ? t(loc, "billing.freeInvoice") : t(loc, "billing.noReceipt");
    return;
  }
  status.textContent = t(loc, "billing.loadingReceipt");
  const controller = new AbortController();
  activeModalAbort = controller;
  const fetchPromise = provider === "pasarguard" ? serviceAdapter.postPasarGuardBilling({ action: "billing_receipt", id: row.id }, controller.signal) : serviceAdapter.postMmdBilling({ action: "receipt", id: row.id }, controller.signal);
  void fetchPromise.then(async (res) => {
    if (controller.signal.aborted) return;
    const blob = decodeJpegReceiptBase64(res?.image);
    activeReceiptUrl = URL.createObjectURL(blob);
    img.src = activeReceiptUrl;
    await img.decode();
    if (controller.signal.aborted) return;
    img.hidden = false;
    receiptLoaded = true;
    status.textContent = t(loc, "billing.receiptHint");
    syncButtons();
  }).catch((err) => {
    if (!controller.signal.aborted) {
      status.textContent = errorMessage(err);
    }
  });
}
async function loadCapabilities() {
  state.capabilities = await serviceAdapter.getCapabilities();
  views.renderAll();
}
async function loadPasarGuardUsers(offset = 0, trail = []) {
  if (!state.capabilities.directory) return;
  const dir = state.pgUsers;
  dir.status = "loading";
  dir.error = null;
  views.renderServices();
  try {
    const res = await serviceAdapter.getPasarGuardUsers({
      offset,
      sort: dir.sort,
      direction: dir.direction
    });
    dir.offset = offset;
    dir.trail = trail;
    dir.status = res.state;
    dir.items = Array.isArray(res.items) ? res.items : [];
    dir.nextOffset = res.next_offset ?? null;
    dir.total = typeof res.total === "number" ? res.total : dir.items.length;
    dir.stale = res.stale === true;
    dir.syncedAt = res.synced_at ?? null;
  } catch (err) {
    dir.status = "error";
    dir.error = errorMessage(err);
  }
  views.renderServices();
}
async function loadPasarGuardAdmins(offset = 0, trail = []) {
  if (!state.capabilities.directory) return;
  const dir = state.pgAdmins;
  dir.status = "loading";
  dir.error = null;
  views.renderServices();
  try {
    const res = await serviceAdapter.getPasarGuardAdmins({ offset });
    dir.offset = offset;
    dir.trail = trail;
    dir.status = res.state;
    dir.items = Array.isArray(res.items) ? res.items : [];
    dir.nextOffset = res.next_offset ?? null;
    dir.total = typeof res.total === "number" ? res.total : dir.items.length;
    dir.syncedAt = res.synced_at ?? null;
  } catch (err) {
    dir.status = "error";
    dir.error = errorMessage(err);
  }
  views.renderServices();
}
async function loadMmdUsers(offset = 0, trail = []) {
  if (!state.capabilities.directory) return;
  const dir = state.mmdUsers;
  dir.status = "loading";
  dir.error = null;
  views.renderServices();
  try {
    const res = await serviceAdapter.getMmdUsers({ offset });
    dir.offset = offset;
    dir.trail = trail;
    dir.configured = res.configured === true;
    dir.status = res.configured ? "connected" : "unconfigured";
    dir.items = Array.isArray(res.users) ? res.users : [];
    dir.nextOffset = res.next_offset ?? null;
    dir.syncedAt = res.checked_at ?? null;
    dir.syncProblem = res.stale === true ? "unavailable" : res.sync_problem ?? null;
  } catch (err) {
    dir.status = "error";
    dir.error = errorMessage(err);
  }
  views.renderServices();
}
async function loadBilling(provider) {
  if (state.role !== "admin" || !state.capabilities.billing) return;
  const bucket = state.billing[provider];
  bucket.status = "loading";
  bucket.error = null;
  views.renderBilling();
  try {
    const res = await serviceAdapter.getBillingQueue(provider);
    bucket.requests = res.requests;
    bucket.status = "ready";
  } catch (err) {
    bucket.status = "error";
    bucket.error = errorMessage(err);
  }
  views.renderAll();
}
async function loadPanelAccounts() {
  if (state.role !== "admin") {
    state.panelAccounts = { status: "unavailable", items: [], error: null };
    return;
  }
  state.panelAccounts.status = "loading";
  views.renderMore();
  const result = await serviceAdapter.listPanelAccounts();
  state.panelAccounts = result.available ? { status: "ready", items: result.items, error: null } : { status: "unavailable", items: [], error: result.error ?? null };
  views.renderMore();
}
var views = createTelegramViews(state, {
  onOpenSubscription: openSubscriptionModal,
  onCopySubscription: async (url) => {
    const ok = await copyText(url);
    toast(t(state.locale, ok ? "action.copied" : "action.copyFailed"));
  },
  onOpenBillingReview: openBillingReviewModal,
  onSortPasarGuard: (key) => {
    const dir = state.pgUsers;
    dir.direction = dir.sort === key ? dir.direction === "asc" ? "desc" : "asc" : key === "usage" ? "desc" : "asc";
    dir.sort = key;
    void loadPasarGuardUsers(0, []);
  },
  onDirectoryPage: (kind, dirAction) => {
    if (kind === "pg-users") {
      const d = state.pgUsers;
      if (dirAction === "next" && d.nextOffset !== null) void loadPasarGuardUsers(d.nextOffset, [...d.trail, d.offset]);
      else if (dirAction === "prev" && d.trail.length) void loadPasarGuardUsers(d.trail[d.trail.length - 1], d.trail.slice(0, -1));
      else void loadPasarGuardUsers(d.offset, d.trail);
    } else if (kind === "pg-admins") {
      const d = state.pgAdmins;
      if (dirAction === "next" && d.nextOffset !== null) void loadPasarGuardAdmins(d.nextOffset, [...d.trail, d.offset]);
      else if (dirAction === "prev" && d.trail.length) void loadPasarGuardAdmins(d.trail[d.trail.length - 1], d.trail.slice(0, -1));
      else void loadPasarGuardAdmins(d.offset, d.trail);
    } else {
      const d = state.mmdUsers;
      if (dirAction === "next" && d.nextOffset !== null) void loadMmdUsers(d.nextOffset, [...d.trail, d.offset]);
      else if (dirAction === "prev" && d.trail.length) void loadMmdUsers(d.trail[d.trail.length - 1], d.trail.slice(0, -1));
      else void loadMmdUsers(d.offset, d.trail);
    }
  },
  onRetryCapabilities: () => {
    void loadCapabilities().then(() => ensureTabDataLoaded());
  },
  onRefreshBilling: () => {
    void loadBilling(state.billingProvider);
  }
});
function ensureTabDataLoaded() {
  if (state.tab === "services" && state.capabilities.directory) {
    if (state.servicesSubTab === "pg-users" && state.pgUsers.status === "idle") void loadPasarGuardUsers(0, []);
    if (state.servicesSubTab === "mmd-users" && state.mmdUsers.status === "idle") void loadMmdUsers(0, []);
    if (state.servicesSubTab === "pg-admins" && state.pgAdmins.status === "idle") void loadPasarGuardAdmins(0, []);
  }
  if (state.tab === "billing" && state.role === "admin" && state.capabilities.billing) {
    if (state.billing[state.billingProvider].status === "idle") {
      void loadBilling(state.billingProvider);
    }
  }
  if (state.tab === "more" && state.role === "admin" && state.panelAccounts.status === "idle") {
    void loadPanelAccounts();
  }
}
function switchTab(tab) {
  state.tab = tab;
  views.syncNavigation();
  ensureTabDataLoaded();
  window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function switchNetworkSub(sub) {
  state.networkSubTab = sub;
  views.syncNavigation();
  if (sub === "topology") views.renderTopologyView();
}
function switchServicesSub(sub) {
  state.servicesSubTab = sub;
  views.syncNavigation();
  views.renderServices();
  ensureTabDataLoaded();
}
async function auth() {
  if (!tg?.initData) throw new Error(t(state.locale, "boot.needTelegram"));
  const data = await api("/api/v1/telegram/miniapp/auth", {
    method: "POST",
    body: JSON.stringify({ init_data: tg.initData })
  });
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
async function refresh() {
  if (state.busy) return;
  state.busy = true;
  const btn = $("#refreshBtn");
  btn.disabled = true;
  try {
    if (isPreviewMode) {
      state.snapshot = createPreviewSnapshot();
      state.forwards = state.role === "admin" ? createPreviewForwards() : [];
      state.updates = createPreviewUpdates();
      state.lastUpdatedAt = Date.now();
      await loadCapabilities();
      if (state.capabilities.billing && state.role === "admin") {
        await Promise.all([loadBilling("pasarguard"), loadBilling("mmd")]);
      }
      ensureTabDataLoaded();
      views.renderAll();
      return;
    }
    state.snapshot = await api("/api/v1/telegram/snapshot");
    state.lastUpdatedAt = Date.now();
    await loadForwards();
    if (state.role === "admin") {
      try {
        state.updates = await api("/api/v1/updates");
      } catch {
      }
    }
    await loadCapabilities();
    if (state.role === "admin" && state.capabilities.billing) {
      await Promise.all([loadBilling("pasarguard"), loadBilling("mmd")]);
    }
    ensureTabDataLoaded();
    views.renderAll();
    toast(state.locale === "en" ? "Network status refreshed" : "\u0648\u0636\u0639\u06CC\u062A \u0634\u0628\u06A9\u0647 \u062A\u0627\u0632\u0647 \u0634\u062F");
  } catch (e) {
    toast(errorMessage(e));
  } finally {
    state.busy = false;
    btn.disabled = false;
  }
}
async function tunnelOperation(id, action) {
  if (state.role !== "admin") {
    toast(state.locale === "en" ? "Admin role required" : "\u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A");
    return;
  }
  const opName = state.locale === "en" ? action : action === "restart" ? "\u0628\u0627\u0632\u0633\u0627\u0632\u06CC" : action === "start" ? "\u0634\u0631\u0648\u0639" : "\u062A\u0648\u0642\u0641";
  const ok = await confirmAction(
    state.locale === "en" ? `Run ${opName} on tunnel ${id}?` : `${opName} \u062A\u0648\u0646\u0644 ${id} \u0627\u062C\u0631\u0627 \u0634\u0648\u062F\u061F`
  );
  if (!ok) return;
  if (isPreviewMode) {
    toast(state.locale === "en" ? "Preview mode: action simulated" : "\u062D\u0627\u0644\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634: \u0639\u0645\u0644\u06CC\u0627\u062A \u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632\u06CC \u0634\u062F");
    return;
  }
  try {
    const servers = [...new Set((state.snapshot.tunnels || []).filter((x) => x.id === id).map((x) => x.server_id || "local"))];
    if (action === "restart") {
      await api("/api/v1/tunnels/" + encodeURIComponent(id) + "/restart", {
        method: "POST",
        body: JSON.stringify({ servers })
      });
    } else {
      await Promise.all(
        servers.map(
          (server) => api(
            server === "local" ? `/api/v1/tunnels/${encodeURIComponent(id)}/${action}` : `/api/v1/servers/${encodeURIComponent(server)}/tunnels/${encodeURIComponent(id)}/${action}`,
            { method: "POST", body: "{}" }
          )
        )
      );
    }
    toast(state.locale === "en" ? "Request submitted" : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u062C\u0631\u0627 \u0634\u062F");
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}
async function checkUpdate() {
  if (state.role !== "admin") return;
  if (isPreviewMode) {
    toast(state.locale === "en" ? "Preview mode: version is up to date" : "\u062D\u0627\u0644\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634: \u0646\u0633\u062E\u0647 \u0628\u0647\u200C\u0631\u0648\u0632 \u0627\u0633\u062A");
    return;
  }
  try {
    await api("/api/v1/updates", { method: "POST", body: JSON.stringify({ action: "check" }) });
    toast(state.locale === "en" ? "Update check queued" : "\u0628\u0631\u0631\u0633\u06CC \u0646\u0633\u062E\u0647 \u062B\u0628\u062A \u0634\u062F");
    setTimeout(() => void refresh(), 1200);
  } catch (e) {
    toast(errorMessage(e));
  }
}
async function applyUpdate() {
  if (!state.updates?.latest_commit) return;
  const ok = await confirmAction(
    state.locale === "en" ? `Install version ${state.updates.latest_version || "latest"}? The panel will briefly restart.` : `\u0646\u0633\u062E\u0647 ${state.updates.latest_version || "\u062C\u062F\u06CC\u062F"} \u0646\u0635\u0628 \u0634\u0648\u062F\u061F \u067E\u0646\u0644 \u0647\u0646\u06AF\u0627\u0645 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u06A9\u0648\u062A\u0627\u0647 \u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u0645\u062C\u062F\u062F \u0645\u06CC\u200C\u0634\u0648\u062F.`
  );
  if (!ok || isPreviewMode) return;
  try {
    await api("/api/v1/updates", { method: "POST", body: JSON.stringify({ action: "apply" }) });
    toast(state.locale === "en" ? "Update installation requested" : "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0646\u0635\u0628 \u062B\u0628\u062A \u0634\u062F");
  } catch (e) {
    toast(errorMessage(e));
  }
}
function openServerModal() {
  if (state.role !== "admin") {
    toast(state.locale === "en" ? "Admin role required" : "\u0627\u0641\u0632\u0648\u062F\u0646 \u0633\u0631\u0648\u0631 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A");
    return;
  }
  const loc = state.locale;
  openModal(
    `<div class="modal-head"><h3>${escapeHtml(t(loc, "network.addServer"))}</h3><button type="button" class="action ghost" data-close>${escapeHtml(t(loc, "action.close"))}</button></div>
    <form id="serverForm" class="form-grid">
      <div class="field"><label>${loc === "en" ? "Server ID" : "\u0634\u0646\u0627\u0633\u0647"}</label><input name="id" dir="ltr" pattern="[a-z0-9][a-z0-9_-]{0,47}" required placeholder="edge-01"></div>
      <div class="field"><label>${loc === "en" ? "SSH User" : "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC SSH"}</label><input name="user" dir="ltr" value="root" required></div>
      <div class="field full"><label>${loc === "en" ? "Host or IP" : "\u0622\u062F\u0631\u0633 \u06CC\u0627 IP"}</label><input name="host" dir="ltr" required placeholder="203.0.113.10"></div>
      <div class="field full"><label>${loc === "en" ? "One-time SSH Password" : "\u06AF\u0630\u0631\u0648\u0627\u0698\u0647\u200C\u06CC SSH \u06CC\u06A9\u200C\u0628\u0627\u0631 \u0645\u0635\u0631\u0641"}</label><input name="ssh_password" type="password" required></div>
      <div class="field"><label>${loc === "en" ? "Location" : "\u0645\u0648\u0642\u0639\u06CC\u062A"}</label><select name="location"><option value="iran">${loc === "en" ? "Iran" : "\u0627\u06CC\u0631\u0627\u0646"}</option><option value="abroad">${loc === "en" ? "Abroad" : "\u062E\u0627\u0631\u062C"}</option></select></div>
      <div class="field"><label>${loc === "en" ? "Install avameshsystem" : "\u0646\u0635\u0628 avameshsystem"}</label><select name="install"><option value="yes">${loc === "en" ? "Yes" : "\u0628\u0644\u0647"}</option><option value="no">${loc === "en" ? "Later" : "\u0628\u0639\u062F\u0627\u064B"}</option></select></div>
      <div class="modal-foot field full"><button type="button" class="action ghost" data-close>${escapeHtml(t(loc, "action.cancel"))}</button><button type="submit" class="action primary">${loc === "en" ? "Add & Connect" : "\u062B\u0628\u062A \u0648 \u0627\u062A\u0635\u0627\u0644"}</button></div>
    </form>`,
    t(loc, "network.addServer")
  );
  const form = $("#serverForm");
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (isPreviewMode) {
      closeModal();
      toast(loc === "en" ? "Preview mode: server registration disabled" : "\u062D\u0627\u0644\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634: \u062B\u0628\u062A \u0633\u0631\u0648\u0631 \u0648\u0627\u0642\u0639\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A");
      return;
    }
    const f = new FormData(form);
    try {
      await api("/api/v1/servers", {
        method: "POST",
        body: JSON.stringify({
          action: "add",
          id: f.get("id"),
          host: f.get("host"),
          user: f.get("user"),
          ssh_password: f.get("ssh_password"),
          location: f.get("location"),
          install: f.get("install") === "yes",
          auto_geoip: true
        })
      });
      closeModal();
      toast(loc === "en" ? "Server added" : "\u0633\u0631\u0648\u0631 \u062B\u0628\u062A \u0634\u062F");
      await refresh();
    } catch (err) {
      toast(errorMessage(err));
    }
  };
}
async function serverTest(id) {
  if (isPreviewMode) {
    toast(state.locale === "en" ? `Preview mode: ${id} reachable` : `\u062D\u0627\u0644\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634: \u0627\u062A\u0635\u0627\u0644 ${id} \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A`);
    return;
  }
  try {
    await api("/api/v1/servers/" + encodeURIComponent(id) + "/test", { method: "POST", body: "{}" });
    toast(state.locale === "en" ? "Server connection verified" : "\u0627\u062A\u0635\u0627\u0644 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A");
  } catch (e) {
    toast(errorMessage(e));
  }
}
async function serverDelete(id) {
  const ok = await confirmAction(
    state.locale === "en" ? `Delete server ${id}? This action cannot be undone.` : `\u0633\u0631\u0648\u0631 ${id} \u062D\u0630\u0641 \u0634\u0648\u062F\u061F \u0627\u06CC\u0646 \u06A9\u0627\u0631 \u0642\u0627\u0628\u0644 \u0628\u0627\u0632\u06AF\u0634\u062A \u0646\u06CC\u0633\u062A.`
  );
  if (!ok || isPreviewMode) return;
  try {
    await api("/api/v1/servers", { method: "POST", body: JSON.stringify({ action: "delete", id }) });
    toast(state.locale === "en" ? "Server deleted" : "\u0633\u0631\u0648\u0631 \u062D\u0630\u0641 \u0634\u062F");
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}
function openForwardModal() {
  if (state.role !== "admin") {
    toast(state.locale === "en" ? "Admin role required" : "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0631 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A");
    return;
  }
  const loc = state.locale;
  const tunnels = (state.snapshot.tunnels || []).filter((x) => (x.server_id || "local") === "local");
  openModal(
    `<div class="modal-head"><h3>${escapeHtml(t(loc, "network.addForward"))}</h3><button type="button" class="action ghost" data-close>${escapeHtml(t(loc, "action.close"))}</button></div>
    <form id="forwardForm" class="form-grid">
      <div class="field"><label>${loc === "en" ? "Rule ID" : "\u0634\u0646\u0627\u0633\u0647 \u0642\u0627\u0646\u0648\u0646"}</label><input name="id" dir="ltr" pattern="[a-z0-9][a-z0-9_-]{0,47}" required placeholder="main-web"></div>
      <div class="field"><label>${loc === "en" ? "Listen IP" : "IP \u0634\u0646\u0648\u062F"}</label><input name="listen_ip" dir="ltr" value="0.0.0.0" required></div>
      <div class="field"><label>${loc === "en" ? "Listen Port" : "\u067E\u0648\u0631\u062A \u0648\u0631\u0648\u062F\u06CC"}</label><input name="listen_port" dir="ltr" type="number" min="1" max="65535" required></div>
      <div class="field"><label>${loc === "en" ? "Target Port" : "\u067E\u0648\u0631\u062A \u0645\u0642\u0635\u062F"}</label><input name="backend_port" dir="ltr" type="number" min="1" max="65535" required></div>
      <div class="field"><label>${loc === "en" ? "Algorithm" : "\u0627\u0644\u06AF\u0648\u0631\u06CC\u062A\u0645"}</label><select name="algorithm"><option value="leastconn">Least connections</option><option value="roundrobin">Round robin</option><option value="source">Source</option><option value="consistent">Consistent hash</option><option value="random">Random</option><option value="first">Failover</option></select></div>
      <div class="field"><label>${loc === "en" ? "Tunnel Route" : "\u0645\u0633\u06CC\u0631 \u062A\u0648\u0646\u0644\u06CC"}</label><select name="tunnel_id" required>${tunnels.map((x) => `<option value="${escapeHtml(x.id)}">${escapeHtml(x.id)}</option>`).join("")}</select></div>
      <div class="modal-foot field full"><button type="button" class="action ghost" data-close>${escapeHtml(t(loc, "action.cancel"))}</button><button type="submit" class="action primary">${loc === "en" ? "Create Rule" : "\u0633\u0627\u062E\u062A \u0642\u0627\u0646\u0648\u0646"}</button></div>
    </form>`,
    t(loc, "network.addForward")
  );
  const form = $("#forwardForm");
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (isPreviewMode) {
      closeModal();
      toast(loc === "en" ? "Preview mode: forward mutation disabled" : "\u062D\u0627\u0644\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634: \u0633\u0627\u062E\u062A \u0642\u0627\u0646\u0648\u0646 \u0648\u0627\u0642\u0639\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A");
      return;
    }
    const f = new FormData(form);
    try {
      await api("/api/v1/forwards", {
        method: "POST",
        body: JSON.stringify({
          action: "create",
          server_id: "local",
          id: f.get("id"),
          listen_ip: f.get("listen_ip"),
          listen_port: Number(f.get("listen_port")),
          backend_port: Number(f.get("backend_port")),
          algorithm: f.get("algorithm"),
          backends: [{ tunnel_id: f.get("tunnel_id"), weight: 1, role: "primary" }],
          proxy_protocol: "none",
          check_send_proxy: false,
          shutdown_sessions: false
        })
      });
      closeModal();
      toast(loc === "en" ? "Forward rule created" : "\u0642\u0627\u0646\u0648\u0646 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F");
      await refresh();
    } catch (err) {
      toast(errorMessage(err));
    }
  };
}
async function forwardToggle(id, enabled) {
  if (isPreviewMode) {
    const item = state.forwards.find((f) => f.id === id);
    if (item) item.enabled = Boolean(Number(enabled));
    views.renderResourcesAndForwards();
    return;
  }
  try {
    await api("/api/v1/forwards", {
      method: "POST",
      body: JSON.stringify({ action: "set-enabled", server_id: "local", id, enabled: Boolean(Number(enabled)) })
    });
    toast(state.locale === "en" ? "Rule state updated" : "\u0648\u0636\u0639\u06CC\u062A \u0642\u0627\u0646\u0648\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F");
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}
async function forwardDelete(id) {
  const ok = await confirmAction(
    state.locale === "en" ? `Delete forward rule ${id}?` : `\u0642\u0627\u0646\u0648\u0646 ${id} \u062D\u0630\u0641 \u0634\u0648\u062F\u061F`
  );
  if (!ok || isPreviewMode) return;
  try {
    await api("/api/v1/forwards", { method: "POST", body: JSON.stringify({ action: "delete", server_id: "local", id }) });
    toast(state.locale === "en" ? "Rule deleted" : "\u0642\u0627\u0646\u0648\u0646 \u062D\u0630\u0641 \u0634\u062F");
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}
document.addEventListener("click", (e) => {
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;
  const navTarget = target.closest("[data-nav-target]");
  if (navTarget?.dataset.navTarget) {
    const [tab, sub] = navTarget.dataset.navTarget.split(":");
    if (tab === "network" && sub) state.networkSubTab = sub;
    if (tab === "services" && sub) state.servicesSubTab = sub;
    if (tab === "billing" && (sub === "pasarguard" || sub === "mmd")) state.billingProvider = sub;
    switchTab(tab);
    return;
  }
  const tabBtn = target.closest("[data-tab]");
  if (tabBtn?.dataset.tab) {
    switchTab(tabBtn.dataset.tab);
    return;
  }
  const netSub = target.closest("[data-network-sub]");
  if (netSub?.dataset.networkSub) {
    switchNetworkSub(netSub.dataset.networkSub);
    return;
  }
  const srvSub = target.closest("[data-services-sub]");
  if (srvSub?.dataset.servicesSub) {
    switchServicesSub(srvSub.dataset.servicesSub);
    return;
  }
  const billProv = target.closest("[data-billing-provider]");
  if (billProv?.dataset.billingProvider) {
    state.billingProvider = billProv.dataset.billingProvider;
    views.renderBilling();
    ensureTabDataLoaded();
    return;
  }
  const topoSelect = target.closest("[data-topo-select]");
  if (topoSelect?.dataset.topoSelect) {
    state.selectedTopologyId = state.selectedTopologyId === topoSelect.dataset.topoSelect ? null : topoSelect.dataset.topoSelect;
    views.renderTopologyView();
    return;
  }
  const themeBtn = target.closest("[data-set-theme]");
  if (themeBtn?.dataset.setTheme === "atlas" || themeBtn?.dataset.setTheme === "neon") {
    setTheme(themeBtn.dataset.setTheme);
    return;
  }
  const locBtn = target.closest("[data-set-locale]");
  if (locBtn?.dataset.setLocale === "fa" || locBtn?.dataset.setLocale === "en") {
    setLocale(locBtn.dataset.setLocale);
    return;
  }
  if (target.closest("[data-close]")) {
    closeModal();
    return;
  }
  const op = target.closest("[data-op]");
  if (op) {
    void tunnelOperation(op.dataset.tunnel || "", op.dataset.op || "");
    return;
  }
  const st = target.closest("[data-server-test]");
  if (st) {
    void serverTest(st.dataset.serverTest || "");
    return;
  }
  const sd = target.closest("[data-server-delete]");
  if (sd) {
    void serverDelete(sd.dataset.serverDelete || "");
    return;
  }
  const ft = target.closest("[data-forward-toggle]");
  if (ft) {
    void forwardToggle(ft.dataset.forwardToggle || "", ft.dataset.enabled);
    return;
  }
  const fd = target.closest("[data-forward-delete]");
  if (fd) {
    void forwardDelete(fd.dataset.forwardDelete || "");
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#modalLayer").classList.contains("open")) {
    closeModal();
    return;
  }
  if ((e.key === "Enter" || e.key === " ") && e.target instanceof Element) {
    const topo = e.target.closest("[data-topo-select]");
    if (topo?.dataset.topoSelect) {
      e.preventDefault();
      state.selectedTopologyId = state.selectedTopologyId === topo.dataset.topoSelect ? null : topo.dataset.topoSelect;
      views.renderTopologyView();
    }
  }
});
$("#refreshBtn").onclick = () => void refresh();
$("#langToggleBtn").onclick = () => setLocale(state.locale === "fa" ? "en" : "fa");
$("#themeToggleBtn").onclick = () => setTheme(state.theme === "atlas" ? "neon" : "atlas");
$("#addServerBtn").onclick = openServerModal;
$("#addForwardBtn").onclick = openForwardModal;
$("#checkUpdateBtn").onclick = () => void checkUpdate();
$("#applyUpdateBtn").onclick = () => void applyUpdate();
$("#billingRefreshBtn").onclick = () => void loadBilling(state.billingProvider);
$("#modalLayer").onclick = (e) => {
  if (e.target === e.currentTarget) closeModal();
};
$("#pgUsersSearch").oninput = (e) => {
  state.pgUsers.search = e.currentTarget.value;
  views.renderServices();
};
$("#pgUsersStatusFilter").onchange = (e) => {
  state.pgUsers.statusFilter = e.currentTarget.value;
  views.renderServices();
};
$("#mmdUsersSearch").oninput = (e) => {
  state.mmdUsers.search = e.currentTarget.value;
  views.renderServices();
};
$("#mmdUsersStatusFilter").onchange = (e) => {
  state.mmdUsers.statusFilter = e.currentTarget.value;
  views.renderServices();
};
$("#billingSearch").oninput = (e) => {
  state.billing[state.billingProvider].search = e.currentTarget.value;
  views.renderBilling();
};
$("#billingStatusFilter").onchange = (e) => {
  state.billing[state.billingProvider].statusFilter = e.currentTarget.value;
  views.renderBilling();
};
async function boot() {
  applyTelegramChrome();
  views.renderAll();
  if (isPreviewMode) {
    const roleParam = searchParams.get("role");
    state.role = roleParam === "viewer" ? "viewer" : "admin";
    state.user = state.locale === "en" ? "Preview Admin" : "\u0645\u062F\u06CC\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634";
    const tabParam = searchParams.get("tab");
    if (tabParam && ["home", "network", "services", "billing", "more"].includes(tabParam)) {
      state.tab = tabParam;
    }
    const subParam = searchParams.get("sub");
    if (subParam && ["servers", "tunnels", "topology", "resources"].includes(subParam)) {
      state.networkSubTab = subParam;
    }
    if (subParam && ["pg-users", "mmd-users", "pg-admins"].includes(subParam)) {
      state.servicesSubTab = subParam;
    }
    if (subParam === "pasarguard" || subParam === "mmd") {
      state.billingProvider = subParam;
    }
    await refresh();
    $("#boot").hidden = true;
    $("#app").hidden = false;
    $("#bottomNav").hidden = false;
    return;
  }
  try {
    if (tg) {
      tg.ready();
      tg.expand();
      applyTelegramChrome();
      tg.onEvent?.("themeChanged", applyTelegramChrome);
    }
    await auth();
    await refresh();
    $("#boot").hidden = true;
    $("#app").hidden = false;
    $("#bottomNav").hidden = false;
  } catch (e) {
    $("#bootText").textContent = errorMessage(e);
    const spinner = document.querySelector(".spinner");
    if (spinner) spinner.style.display = "none";
  }
}
void boot();
