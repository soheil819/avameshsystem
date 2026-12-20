import { panelHtml, panelLocale, panelText } from '../shared/language/panel';
import { formatBytes, formatRate, formatUptime, resourceMeter } from '../shared/format';
import { escapeHtml } from '../shared/html';

type ResourceSnapshot = {
  checked_at?: number;
  cpu_percent?: number;
  load_1m?: number;
  memory_percent?: number;
  memory_used_bytes?: number;
  memory_total_bytes?: number;
  swap_percent?: number;
  swap_used_bytes?: number;
  swap_total_bytes?: number;
  disk_mount?: string;
  disk_percent?: number;
  disk_used_bytes?: number;
  disk_total_bytes?: number;
  net_interfaces?: string[];
  download_bytes_per_sec?: number;
  upload_bytes_per_sec?: number;
  uptime_seconds?: number;
};
type ServerStatus = { id: string; host?: string; reachable?: boolean; error?: string; resources?: ResourceSnapshot };
type Server = { id: string; name?: string; host?: string };
type TunnelStatus = { id: string; health?: { state?: string } };
type Position = { x: number; y: number };
type Dependencies = {
  state: { serverStatus: ServerStatus[]; servers: Server[]; tunnels: TunnelStatus[] };
  getPositions: () => Record<string, Position> | null | undefined;
};
function element<T extends HTMLElement>(selector: string): T | null { return document.querySelector<T>(selector); }

// The hero and status cards use the same monitored inventory, including the panel host.
export function overviewServerCounts(
  servers: ReadonlyArray<{ id: string }>,
  statuses: ReadonlyArray<{ id: string; reachable?: boolean }>,
): { total: number; online: number | null } {
  const ids = new Set(['local', ...servers.map((server) => server.id)]);
  const known = new Map(statuses.filter((server) => ids.has(server.id) && typeof server.reachable === 'boolean')
    .map((server) => [server.id, server.reachable]));
  return { total: ids.size, online: known.size ? [...known.values()].filter(Boolean).length : null };
}

export function createOverviewResources({ state, getPositions }: Dependencies): { renderOverviewResources: () => void } {
  function orderedStatuses(items: ServerStatus[]): ServerStatus[] {
    const fallback: Record<string, Position> = { local: { x: 760, y: 500 } };
    const positions = getPositions();
    return [...items].sort((left, right) => {
      if (left.id === 'local') return -1;
      if (right.id === 'local') return 1;
      const a = positions?.[left.id] || fallback[left.id];
      const b = positions?.[right.id] || fallback[right.id];
      if (!a && !b) return left.id.localeCompare(right.id);
      if (!a) return 1;
      if (!b) return -1;
      return Number(a.y) - Number(b.y) || Number(b.x) - Number(a.x);
    });
  }

  function renderOverviewResources(): void {
    const box = element<HTMLElement>('#resourceCards');
    if (!box) return;
    const samples = state.serverStatus.filter((server) => server.resources);
    const checked = Math.max(0, ...samples.map((server) => Number(server.resources?.checked_at) || 0));
    const now = Date.now() / 1000;
    const isFresh = (server: ServerStatus): boolean => server.id === 'local' || Boolean(server.resources?.checked_at && now - server.resources.checked_at <= 45);
    const activeTunnels = new Set(state.tunnels.filter((tunnel) => tunnel.health?.state === 'up').map((tunnel) => tunnel.id)).size;
    const central = state.serverStatus.find((server) => server.id === 'local')?.resources;
    const download = element<HTMLElement>('#overviewDownload');
    const upload = element<HTMLElement>('#overviewUpload');
    const tunnelCount = element<HTMLElement>('#overviewHeroTunnels');
    const updated = element<HTMLElement>('#overviewUpdated');
    if (download) download.textContent = central ? formatRate(central.download_bytes_per_sec) : '—';
    if (upload) upload.textContent = central ? formatRate(central.upload_bytes_per_sec) : '—';
    if (tunnelCount) tunnelCount.textContent = String(activeTunnels);
    if (updated) updated.textContent = checked
      ? panelText('panel.lastSample', { time: new Date(checked * 1000).toLocaleTimeString(panelLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })
      : panelText('panel.waitingForTheFirstSample');

    const items = orderedStatuses(state.serverStatus);
    if (!items.length) {
      box.innerHTML = `<div class="resource-empty is-loading" role="status">${panelHtml('panel.collectingTheFirstServerSamples')}</div>`;
      return;
    }
    box.innerHTML = items.map((server) => {
      const resource = server.resources;
      const fresh = isFresh(server);
      const isCore = server.id === 'local';
      const name = isCore ? panelText('panel.coreServer2') : (state.servers.find((item) => item.id === server.id)?.name || server.id);
      const host = isCore ? panelText('panel.panelHostCore') : (state.servers.find((item) => item.id === server.id)?.host || server.host || '');
      const stateClass = server.reachable === false ? ' is-offline' : !fresh && resource ? ' is-stale' : '';
      const badge = server.reachable && fresh
        ? `<span class="pill resource-state up">${panelHtml('panel.online')}</span>`
        : server.reachable === false
          ? `<span class="pill resource-state down">${panelHtml('panel.down')}</span>`
          : `<span class="pill resource-state warn">${panelHtml('panel.staleData')}</span>`;
      const head = `<article class="resource-server${isCore ? ' is-core' : ''}${stateClass}"><div class="resource-server-head"><div class="resource-server-name"><span class="resource-server-icon" aria-hidden="true">${isCore ? '◈' : '▣'}</span><div><strong>${escapeHtml(name)}</strong><small>${isCore ? escapeHtml(host) : `<bdi dir="ltr">${escapeHtml(host)}</bdi>`}</small></div></div>${badge}</div>`;
      if (!resource) return `${head}<div class="resource-empty ${server.reachable === false ? 'is-error' : 'is-loading'}">${server.reachable === false ? panelText('panel.serverConnectionFailed', { value: server.error ? ` · <bdi dir="auto">${escapeHtml(server.error)}</bdi>` : '' }) : panelText('panel.waitingForResourceData')}</div></article>`;
      if (!fresh) return `${head}<div class="resource-empty is-stale">${panelHtml('panel.resourceDataIsStaleLastResponse', { time: resource.checked_at ? new Date(resource.checked_at * 1000).toLocaleTimeString(panelLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : panelText('panel.unknown') })}</div></article>`;
      const swap = resource.swap_total_bytes
        ? resourceMeter('⇅', 'Swap', resource.swap_percent, `<bdi dir="ltr">${formatBytes(resource.swap_used_bytes)}</bdi> ${panelHtml('panel.ofTotal')} <bdi dir="ltr">${formatBytes(resource.swap_total_bytes)}</bdi>`)
        : resourceMeter('⇅', 'Swap', 0, panelText('panel.inactiveOnThisServer'));
      const interfaces = (resource.net_interfaces || []).join(', ') || panelText('panel.noPhysicalNetworkInterfaceFound');
      const checkedAt = resource.checked_at
        ? new Date(resource.checked_at * 1000).toLocaleTimeString(panelLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        : '';
      return `${head}<div class="resource-metrics">${resourceMeter('◉', 'CPU', resource.cpu_percent, `${panelHtml('panel.cpuLoad')} · <bdi dir="ltr">${Number(resource.load_1m || 0).toFixed(2)}</bdi>`)}${resourceMeter('▤', 'RAM', resource.memory_percent, `<bdi dir="ltr">${formatBytes(resource.memory_used_bytes)}</bdi> ${panelHtml('panel.ofTotal')} <bdi dir="ltr">${formatBytes(resource.memory_total_bytes)}</bdi>`)}${swap}${resourceMeter('▧', `${panelHtml('panel.disk')} <bdi dir="ltr">${escapeHtml(resource.disk_mount || '/')}</bdi>`, resource.disk_percent, `<bdi dir="ltr">${formatBytes(resource.disk_used_bytes)}</bdi> ${panelHtml('panel.ofTotal')} <bdi dir="ltr">${formatBytes(resource.disk_total_bytes)}</bdi>`)}<div class="resource-network"><span class="resource-network-title">${panelHtml('panel.networkInterfaceTraffic')} <bdi dir="ltr">${escapeHtml(interfaces)}</bdi></span><span class="resource-network-item download"><span><i>↓</i> ${panelHtml('panel.download')}</span><b dir="ltr">${formatRate(resource.download_bytes_per_sec)}</b></span><span class="resource-network-item"><span><i>↑</i> ${panelHtml('panel.upload')}</span><b dir="ltr">${formatRate(resource.upload_bytes_per_sec)}</b></span></div></div><div class="resource-server-foot"><span>${panelHtml('panel.uptime', { uptime: formatUptime(resource.uptime_seconds) })}</span><span>${checkedAt}</span></div></article>`;
    }).join('');
  }

  return { renderOverviewResources };
}
