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
function createPreviewPanelAccounts() {
  return [
    { name: "preview-owner", role: "admin", totp_enabled: true },
    { name: "preview-audit", role: "viewer", totp_enabled: false }
  ];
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
  "nav.more": "\u0628\u06CC\u0634\u062A\u0631",
  "home.eyebrow": "TELEGRAM MINI APP",
  "home.title": "\u067E\u0627\u06CC\u0634 \u0633\u0631\u06CC\u0639 \u0634\u0628\u06A9\u0647 \u0648 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627",
  "home.greetingDefault": "\u0633\u0631\u0648\u0631\u0647\u0627\u060C \u062A\u0648\u0646\u0644\u200C\u0647\u0627 \u0648 \u0648\u0636\u0639\u06CC\u062A \u0645\u0634 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646.",
  "home.greetingUser": "\u0633\u0644\u0627\u0645 {name}\u061B \u0634\u0628\u06A9\u0647 \u0648 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627 \u0622\u0645\u0627\u062F\u0647\u200C\u06CC \u067E\u0627\u06CC\u0634 \u0647\u0633\u062A\u0646\u062F.",
  "home.stat.servers": "\u0633\u0631\u0648\u0631 \u0622\u0646\u0644\u0627\u06CC\u0646",
  "home.stat.tunnels": "\u062A\u0648\u0646\u0644 \u0628\u0631\u0642\u0631\u0627\u0631",
  "home.stat.alerts": "\u0647\u0634\u062F\u0627\u0631 \u0641\u0639\u0627\u0644",
  "home.stat.role": "\u0646\u0642\u0634 \u0646\u0634\u0633\u062A",
  "home.quick.title": "\u062F\u0633\u062A\u0631\u0633\u06CC \u0633\u0631\u06CC\u0639",
  "home.quick.sub": "\u0627\u0642\u062F\u0627\u0645\u0627\u062A \u067E\u0631\u06A9\u0627\u0631\u0628\u0631\u062F",
  "home.quick.servers": "\u0633\u0631\u0648\u0631\u0647\u0627",
  "home.quick.serversSub": "\u0648\u0636\u0639\u06CC\u062A \u0645\u0631\u06A9\u0632\u06CC \u0648 \u0627\u0633\u0644\u06CC\u0648\u0647\u0627",
  "home.quick.tunnels": "\u062A\u0648\u0646\u0644\u200C\u0647\u0627",
  "home.quick.tunnelsSub": "\u0633\u0644\u0627\u0645\u062A\u060C \u062A\u0631\u0627\u0641\u06CC\u06A9 \u0648 \u06A9\u0646\u062A\u0631\u0644",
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
  "more.title": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u062F\u0633\u062A\u0631\u0633\u06CC \u0648 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A",
  "more.userManagerTitle": "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644 (User Manager)",
  "more.userManagerSub": "\u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u0648\u0631\u0648\u062F \u0628\u0647 \u067E\u0646\u0644 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0622\u0648\u0627\u0645\u0634.",
  "more.userManagerViewer": "\u0641\u0647\u0631\u0633\u062A \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0646\u0642\u0634 \u0645\u062F\u06CC\u0631 \u0642\u0627\u0628\u0644 \u0628\u0631\u0631\u0633\u06CC \u0627\u0633\u062A.",
  "more.userManagerUnavailable": "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u067E\u0646\u0644 \u0631\u0648\u06CC \u0646\u0634\u0633\u062A Mini App \u0645\u062D\u062F\u0648\u062F \u0634\u062F\u0647 \u0627\u0633\u062A. \u0628\u0631\u0627\u06CC \u0633\u0627\u062E\u062A\u060C \u062A\u063A\u06CC\u06CC\u0631 \u06AF\u0630\u0631\u0648\u0627\u0698\u0647 \u06CC\u0627 \u0644\u063A\u0648 \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644 \u0627\u0632 \u067E\u0646\u0644 \u0648\u0628 \u0627\u0635\u0644\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646.",
  "more.userManagerPanelOnly": "\u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u062D\u0633\u0627\u0633 \u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644 (\u0633\u0627\u062E\u062A\u060C \u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC MFA\u060C \u0644\u063A\u0648) \u0628\u0631\u0627\u06CC \u0627\u0645\u0646\u06CC\u062A \u0628\u06CC\u0634\u062A\u0631 \u062F\u0631 \u067E\u0646\u0644 \u0648\u0628 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.",
  "more.mfaOn": "MFA \u0641\u0639\u0627\u0644",
  "more.mfaOff": "MFA \u062E\u0627\u0645\u0648\u0634",
  "more.permissionsTitle": "\u0645\u062D\u062F\u0648\u062F\u06CC\u062A\u200C\u0647\u0627\u06CC \u0646\u0642\u0634 \u0648 \u0645\u062C\u0648\u0632 \u0646\u0634\u0633\u062A",
  "more.cap.network": "\u067E\u0627\u06CC\u0634 \u0634\u0628\u06A9\u0647 \u0648 \u0633\u0631\u0648\u0631\u0647\u0627",
  "more.cap.networkOps": "\u0639\u0645\u0644\u06CC\u0627\u062A \u0633\u0631\u0648\u0631\u060C \u062A\u0648\u0646\u0644 \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F",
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
  "nav.more": "More",
  "home.eyebrow": "TELEGRAM MINI APP",
  "home.title": "Network & Service Control",
  "home.greetingDefault": "Monitor your servers, tunnels, and Mesh.",
  "home.greetingUser": "Hello {name}; your network is ready to inspect.",
  "home.stat.servers": "Servers Online",
  "home.stat.tunnels": "Tunnels Healthy",
  "home.stat.alerts": "Active Alerts",
  "home.stat.role": "Session Role",
  "home.quick.title": "Quick Access",
  "home.quick.sub": "Most-used actions",
  "home.quick.servers": "Servers",
  "home.quick.serversSub": "Core & slave host health",
  "home.quick.tunnels": "Tunnels",
  "home.quick.tunnelsSub": "Status, traffic & controls",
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
  "more.title": "Access & Settings",
  "more.userManagerTitle": "Panel Admins (User Manager)",
  "more.userManagerSub": "AvaMesh panel login accounts.",
  "more.userManagerViewer": "Panel admin accounts are only visible to admin sessions.",
  "more.userManagerUnavailable": "Panel account management is gated to full web panel admin sessions. Use the main web panel to create, reset MFA, or revoke panel admins.",
  "more.userManagerPanelOnly": "Sensitive panel account mutations (create, MFA reset, revoke) remain exclusive to the main web panel.",
  "more.mfaOn": "MFA On",
  "more.mfaOff": "MFA Off",
  "more.permissionsTitle": "Session Role & Entitlements",
  "more.cap.network": "Network & server telemetry",
  "more.cap.networkOps": "Server, tunnel & forward controls",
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
function formatShortTime(locale, timestampMs) {
  return new Date(timestampMs).toLocaleTimeString(locale === "en" ? "en-US" : "fa-IR", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

// web/src/telegram/panel-accounts.ts
async function listPanelAccounts(api2, signal) {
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
function createTelegramViews(state2) {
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
  }
  function renderStats() {
    const loc = state2.locale;
    const summary = networkSummary(state2.snapshot);
    const fourthStat = `<div class="stat"><span>${escapeHtml(t(loc, "home.stat.role"))}</span><b class="role-val">${escapeHtml(roleLabel(state2))}</b></div>`;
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
    renderMore
  };
}

// web/src/telegram/app.ts
var tg = window.Telegram?.WebApp;
var $ = (selector) => document.querySelector(selector);
var toastTimer;
var lastFocusedBeforeModal = null;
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
  panelAccounts: { status: "idle", items: [], error: null },
  busy: false,
  tab: "home",
  networkSubTab: "servers",
  selectedTopologyId: null,
  lastUpdatedAt: null
};
function api(path, options = {}) {
  if (isPreviewMode) return Promise.reject(new Error("Network requests are disabled in preview."));
  return requestJson(path, { credentials: "include", ...options });
}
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
async function loadPanelAccounts() {
  if (state.role !== "admin") {
    state.panelAccounts = { status: "unavailable", items: [], error: null };
    return;
  }
  state.panelAccounts.status = "loading";
  views.renderMore();
  const result = isPreviewMode ? { available: true, items: createPreviewPanelAccounts(), error: null } : await listPanelAccounts(api);
  state.panelAccounts = result.available ? { status: "ready", items: result.items, error: null } : { status: "unavailable", items: [], error: result.error ?? null };
  views.renderMore();
}
var views = createTelegramViews(state);
function ensureTabDataLoaded() {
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
$("#modalLayer").onclick = (e) => {
  if (e.target === e.currentTarget) closeModal();
};
async function boot() {
  applyTelegramChrome();
  views.renderAll();
  if (isPreviewMode) {
    const roleParam = searchParams.get("role");
    state.role = roleParam === "viewer" ? "viewer" : "admin";
    state.user = state.locale === "en" ? "Preview Admin" : "\u0645\u062F\u06CC\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634";
    const tabParam = searchParams.get("tab");
    if (tabParam && ["home", "network", "more"].includes(tabParam)) {
      state.tab = tabParam;
    }
    const subParam = searchParams.get("sub");
    if (subParam && ["servers", "tunnels", "topology", "resources"].includes(subParam)) {
      state.networkSubTab = subParam;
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
