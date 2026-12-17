import { panelLocale, panelText } from '../shared/language/panel';
import { parseRoutedMeshEnvelope } from './mesh-status';

type Health = 'up' | 'down' | 'unknown';
type Detail = {id: string; state: Health; endpoints: string[]; transport?: string; rtt?: number};
type Details = {counts: Record<Health, number>; rows: Detail[]};
type SideGroup = {states: Health[]; endpoints: Set<string>; types: Set<string>; rtt?: number};
type TunnelSide = {id?: unknown; server_id?: unknown; health?: {state?: unknown; rtt_ms?: unknown};
  live?: {active?: boolean}; metadata?: {transport?: unknown}; transport?: unknown; kind?: unknown};
type Visual = {checkedAt: number; tunnels: Details | null; mesh: Details | null;
  meshStale: boolean; meshUpdatedAt: number | null};

const statuses = ["up", "down", "unknown"] as const;
const stateLabels = { up: panelText('panel.up'), down: panelText('panel.down'), unknown: panelText('panel.unknown') };
function count(states: readonly Health[]) {
  const result = { up: 0, down: 0, unknown: 0 };
  for (const state2 of states) result[state2]++;
  return result;
}
function label(value: unknown) {
  return typeof value === "string" ? value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 120) : "";
}
function endpoint(value: unknown) {
  const name = label(value);
  return name === "local" ? panelText('panel.coreServer2') : name;
}
function makeDetails(rows: Detail[]): Details {
  const order = { down: 0, unknown: 1, up: 2 };
  return {
    counts: count(rows.map((row) => row.state)),
    rows: rows.sort((a, b) => order[a.state] - order[b.state] || a.id.localeCompare(b.id))
  };
}
export function summarizeTunnelSides(items: readonly unknown[]): Details {
  const groups = new Map<string, SideGroup>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const row = item as TunnelSide;
    const id = label(row.id);
    if (!id) continue;
    const health = row.health?.state;
    const side = row.live?.active === false || health === "down" || health === "error" ? "down" : health === "up" ? "up" : "unknown";
    const group: SideGroup = groups.get(id) || { states: [], endpoints: new Set<string>(), types: new Set<string>() };
    group.states.push(side);
    const node2 = endpoint(row.server_id);
    if (node2) group.endpoints.add(node2);
    const type = label(row.metadata?.transport) || label(row.transport) || label(row.kind);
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
function meshDetails(links: readonly {id?: unknown; a?: unknown; b?: unknown; active?: unknown}[]): Details {
  return makeDetails(links.map((link, index) => ({
    id: label(link?.id) || `${panelText('panel.link')} ` + (index + 1).toLocaleString(panelLocale()),
    state: link?.active === true ? "up" : link?.active === false ? "down" : "unknown",
    endpoints: [endpoint(link?.a), endpoint(link?.b)].filter(Boolean)
  })));
}
async function read(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { method: "GET", credentials: "same-origin", cache: "no-store", signal });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}
export async function readNetworkVisual(signal: AbortSignal): Promise<Visual> {
  const [tun, mesh2] = await Promise.allSettled([
    read("/api/v1/tunnels/snapshot", signal).then((response) => {
      const items = response && typeof response === 'object' && 'items' in response ? response.items : null;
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
export function renderNetworkVisual(data: Visual) {
  const card = document.createElement("section");
  card.className = "assistant-network-visual";
  card.setAttribute("aria-label", panelText('panel.networkStatusDiagram'));
  const title = document.createElement("h3");
  title.textContent = panelText('panel.networkStatus');
  const date = document.createElement("p");
  date.className = "help";
  date.textContent = `${panelText('panel.retrievedFromThePanelAt')} ` + new Date(data.checkedAt).toLocaleTimeString(panelLocale());
  const grid = document.createElement("div");
  grid.className = "assistant-network-grid";
  const renderGroup = (name: string, details: Details | null, note = "", states = stateLabels) => {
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
      empty.textContent = counts ? panelText('panel.noEntriesYet') : panelText('panel.statusUnavailable');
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
        row.textContent = states[status2] + " " + value.toLocaleString(panelLocale());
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
      summary.textContent = panelText('panel.connectionsCount', { count: details.rows.length.toLocaleString(panelLocale()) });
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
          state2.textContent = states[row.state];
          line.append(id, state2);
          item.append(line);
          const ends = document.createElement("div");
          ends.className = "assistant-network-meta";
          if (row.endpoints.length) {
            row.endpoints.forEach((value, i) => {
              if (i) ends.append(document.createTextNode(" ↔ "));
              const node2 = document.createElement("bdi");
              node2.textContent = value;
              ends.append(node2);
            });
          }
          if (row.endpoints.length === 1) ends.append(document.createTextNode(` ${panelText('panel.peerNotReported')}`));
          if (!row.endpoints.length) ends.textContent = panelText('panel.nodesNotReported');
          item.append(ends);
          if (row.transport || row.rtt !== void 0) {
            const meta = document.createElement("div");
            meta.className = "assistant-network-meta";
            const pieces = [];
            if (row.transport) pieces.push(row.transport);
            if (row.rtt !== void 0) pieces.push(`${panelText('panel.recordedPing')} ` + row.rtt.toLocaleString(panelLocale(), { maximumFractionDigits: 1 }) + " ms");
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
  const time = data.meshUpdatedAt === null ? "" : ` ${panelText('panel.recordedAt')} ` + new Date(data.meshUpdatedAt * 1e3).toLocaleString(panelLocale());
  grid.append(renderGroup(panelText('panel.tunnels'), data.tunnels), renderGroup(
    panelText('panel.meshLinks'),
    data.mesh,
    data.mesh === null ? "" : (data.meshStale ? panelText('panel.outdatedMeshData') : panelText('panel.lastRecordedMeshStatus')) + time,
    { up: panelText('panel.verified'), down: panelText('panel.unverified2'), unknown: panelText('panel.unchecked2') }
  ));
  card.append(title, date, grid);
  return card;
}
