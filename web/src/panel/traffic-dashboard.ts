import { panelHtml, panelLocale, panelText } from '../shared/language/panel';
import { escapeHtml as esc } from '../shared/html';
import { formatBytes, formatRate } from '../shared/format';

type Traffic = { received_bytes?: number; sent_bytes?: number; total_bytes?: number; server_id?: string; checked_at?: number };
type TrafficItem = { id: string; kind: 'tunnel' | 'forward'; server: string; traffic: Traffic };
type DashboardState = {
  tunnels: Array<{ id: string; server_id?: string; traffic?: Traffic }>;
  forwards: Array<{ id: string; server_id?: string; traffic?: unknown }>;
  dashboardForwards?: Array<{ id: string; server_id?: string; traffic?: unknown }>;
  servers: Array<{ id: string; name?: string }>;
  serverStatus?: Array<{ id?: string; resources?: { download_bytes_per_sec?: number; upload_bytes_per_sec?: number } }>;
};

function kindLabel(item: TrafficItem): string {
  return item.kind === 'tunnel' ? panelText('panel.tunnelKind') : panelText('panel.portForward');
}

function itemCount(count: number): string {
  return panelHtml(count === 1 ? 'panel.trafficItem' : 'panel.trafficItems', { count: count.toLocaleString(panelLocale()) });
}

let selectedServers: Set<string> | null = null;
let searchText = '';
let sortMode = 'total';
let eventsBound = false;
function amount(value: unknown): number { return Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0; }
function ratio(value: number, total: number): number { return total > 0 ? Math.max(0, Math.min(100, value / total * 100)) : 0; }
function counter(traffic: Traffic | undefined): number { return amount(traffic?.received_bytes) + amount(traffic?.sent_bytes); }
function trafficValue(value: string): string { return `<bdi dir="ltr" class="traffic-value">${esc(value)}</bdi>`; }
function trafficDirection(direction: 'rx' | 'tx', value: string): string {
  return `<span class="traffic-direction"><span aria-hidden="true">${direction === 'rx' ? '↓' : '↑'}</span>${direction === 'rx' ? panelText('panel.received') : panelText('panel.trafficSent')} ${trafficValue(value)}</span>`;
}
function hasCounter(value: unknown): boolean { return typeof value === 'number' && Number.isFinite(value) && value >= 0; }

export function renderTrafficDashboard(state: DashboardState): void {
  const root = document.querySelector<HTMLElement>('#trafficDashboard');
  if (!root) return;
  const tunnels: TrafficItem[] = state.tunnels.filter(item => item.traffic).map(item => ({
    id: item.id, kind: 'tunnel', server: item.server_id || item.traffic?.server_id || 'local', traffic: item.traffic!,
  }));
  const forwards: TrafficItem[] = (state.dashboardForwards || state.forwards).filter(item => item.traffic).map(item => ({
    id: item.id, kind: 'forward', server: item.server_id || 'local', traffic: item.traffic as Traffic,
  }));
  const allItems = [...tunnels, ...forwards];
  const serverIds = [...new Set(['local', ...state.servers.map(server => server.id), ...allItems.map(item => item.server)])];
  if (selectedServers && [...selectedServers].some(id => !serverIds.includes(id))) selectedServers = new Set([...selectedServers].filter(id => serverIds.includes(id)));
  const selected = selectedServers || new Set(serverIds);
  const items = allItems.filter(item => selected.has(item.server) && (!searchText || `${item.id} ${kindLabel(item)} ${item.server}`.toLocaleLowerCase().includes(searchText)));
  const totalReceived = items.reduce((sum, item) => sum + amount(item.traffic.received_bytes), 0);
  const totalSent = items.reduce((sum, item) => sum + amount(item.traffic.sent_bytes), 0);
  const liveServers = (state.serverStatus || []).filter(server => selected.has(server.id || 'local'));
  const serverDownload = liveServers.reduce((sum, server) => sum + amount(server.resources?.download_bytes_per_sec), 0);
  const serverUpload = liveServers.reduce((sum, server) => sum + amount(server.resources?.upload_bytes_per_sec), 0);
  const latest = items.map(item => amount(item.traffic.checked_at)).filter(Boolean).sort((a, b) => b - a)[0];
  const sampled = latest ? new Date(latest * 1000).toLocaleString(panelLocale()) : panelText('panel.sampleTimeUnavailable');
  const summary = (label: string, value: number, received: number, sent: number, available = true) => `<article class="traffic-summary-card"><span>${esc(label)}</span>${available ? `<b>${trafficValue(formatBytes(value))}</b><div class="traffic-summary-split">${trafficDirection('rx', formatBytes(received))}${trafficDirection('tx', formatBytes(sent))}</div>` : `<p class="traffic-summary-unavailable">${panelHtml('panel.counterUnavailable')}</p>`}</article>`;
  const selectedForwards = forwards.filter(item => selected.has(item.server));
  const serverLabel = (id: string): string => id === 'local' ? panelText('panel.panelServer') : state.servers.find(value => value.id === id)?.name || id;
  const visibleServerIds = serverIds.filter(id => selected.has(id) && (!searchText || `${id} ${serverLabel(id)} ${allItems.filter(item => item.server === id).map(item => item.id).join(' ')}`.toLocaleLowerCase().includes(searchText))).sort((a, b) => sortMode === 'name' ? serverLabel(a).localeCompare(serverLabel(b), panelLocale()) : allItems.filter(item => item.server === b).reduce((sum, item) => sum + counter(item.traffic), 0) - allItems.filter(item => item.server === a).reduce((sum, item) => sum + counter(item.traffic), 0));
  const grouped = visibleServerIds.map(id => {
    const serverItems = items.filter(item => item.server === id).sort((a, b) => sortMode === 'name' ? a.id.localeCompare(b.id) : counter(b.traffic) - counter(a.traffic));
    const serverTunnels = serverItems.filter(item => item.kind === 'tunnel');
    const serverForwards = serverItems.filter(item => item.kind === 'forward');
    const status = (state.serverStatus || []).find(item => (item.id || 'local') === id);
    const download = amount(status?.resources?.download_bytes_per_sec), upload = amount(status?.resources?.upload_bytes_per_sec);
    const label = serverLabel(id);
    const sum = serverItems.reduce((n, item) => n + counter(item.traffic), 0);
    const rx = serverItems.reduce((n, item) => n + amount(item.traffic.received_bytes), 0);
    const tx = serverItems.reduce((n, item) => n + amount(item.traffic.sent_bytes), 0);
    return `<section class="traffic-server"><header><div><h3>${esc(label)}</h3><small dir="ltr">${esc(id)}</small></div><b>${trafficValue(formatBytes(sum))}</b></header><div class="traffic-server-stats"><span>${panelHtml('panel.totalTraffic')} ${trafficValue(formatBytes(sum))} <small>(${panelHtml('panel.received')} ${trafficValue(formatBytes(rx))} · ${panelHtml('panel.trafficSent')} ${trafficValue(formatBytes(tx))})</small></span><span class="traffic-live-directions">${panelHtml('panel.liveRate')} ${trafficDirection('rx', formatRate(download))} ${trafficDirection('tx', formatRate(upload))}</span></div><div class="traffic-kind-head"><strong>${panelHtml('panel.tunnels')}</strong><small>${itemCount(serverTunnels.length)}</small></div><div class="traffic-items">${serverTunnels.map(item => card(item)).join('') || `<div class="traffic-empty">${panelHtml('panel.noTunnelCountersForThisServer')}</div>`}</div><div class="traffic-kind-head"><strong>${panelHtml('panel.portForwards')}</strong><small>${itemCount(serverForwards.length)}</small></div><div class="traffic-items">${serverForwards.map(item => card(item)).join('') || `<div class="traffic-empty">${panelHtml('panel.noPortForwardingCountersForThis')}</div>`}</div></section>`;
  }).join('');
  function card(item: TrafficItem): string {
    if (searchText && !`${item.id} ${kindLabel(item)} ${item.server}`.toLocaleLowerCase().includes(searchText)) return '';
    const rx = amount(item.traffic.received_bytes), tx = amount(item.traffic.sent_bytes), sum = rx + tx;
    return `<article class="traffic-item"><div class="traffic-item-head"><div><strong>${esc(item.id)}</strong><small>${esc(kindLabel(item))}</small></div><b>${trafficValue(formatBytes(sum))}</b></div><div class="traffic-bar" role="img" aria-label="${panelHtml('panel.trafficBarLabel', { received: formatBytes(rx), sent: formatBytes(tx) })}"><i class="traffic-bar-received" style="width:${ratio(rx,sum)}%"></i><i class="traffic-bar-sent" style="width:${ratio(tx,sum)}%"></i></div><div class="traffic-item-foot">${trafficDirection('rx', formatBytes(rx))}${trafficDirection('tx', formatBytes(tx))}</div></article>`;
  }
  root.innerHTML = `<div class="traffic-dashboard-head"><div><span class="section-kicker">${panelHtml('panel.cumulativeUsage')}</span><h2 id="trafficDashboardTitle">${panelHtml('panel.networkTraffic')}</h2><p>${panelHtml('panel.currentApiCountersOnlyHistoricalData')}</p></div><div class="traffic-bar-legend" aria-hidden="true"><span><i class="traffic-bar-received"></i>${panelHtml('panel.received')}</span><span><i class="traffic-bar-sent"></i>${panelHtml('panel.trafficSent')}</span></div></div><div class="traffic-controls"><label>${panelHtml('panel.search')} <input id="trafficSearch" type="search" value="${esc(searchText)}" placeholder="${panelHtml('panel.serverTunnelOrForwardId')}"></label><label>${panelHtml('panel.sortBy')} <select id="trafficSort"><option value="total" ${sortMode === 'total' ? 'selected' : ''}>${panelHtml('panel.highestUsage')}</option><option value="name" ${sortMode === 'name' ? 'selected' : ''}>${panelHtml('panel.itemName')}</option></select></label><div class="traffic-server-picker"><strong>${panelHtml('panel.servers')}</strong><button type="button" class="ghost" data-traffic-all>${panelHtml('panel.selectAll')}</button><button type="button" class="ghost" data-traffic-none>${panelHtml('panel.clear')}</button><div>${serverIds.map(id => `<label><input type="checkbox" data-traffic-server="${esc(id)}" ${selected.has(id) ? 'checked' : ''}><span>${esc(id === 'local' ? panelText('panel.panelServer') : state.servers.find(server => server.id === id)?.name || id)}</span></label>`).join('')}</div></div></div><div class="traffic-summary">${summary(panelText('panel.visibleTrafficCountersMayOverlap'), totalReceived + totalSent, totalReceived, totalSent)}<article class="traffic-summary-card"><span>${panelHtml('panel.liveRateForSelectedServers')}</span><b>${trafficValue(formatRate(serverDownload + serverUpload))}</b><div class="traffic-summary-split">${trafficDirection('rx', formatRate(serverDownload))}${trafficDirection('tx', formatRate(serverUpload))}</div></article>${summary(panelText('panel.tunnels'), tunnels.filter(item => selected.has(item.server)).reduce((n,item)=>n+counter(item.traffic),0), tunnels.filter(item=>selected.has(item.server)).reduce((n,item)=>n+amount(item.traffic.received_bytes),0), tunnels.filter(item=>selected.has(item.server)).reduce((n,item)=>n+amount(item.traffic.sent_bytes),0))}${summary(panelText('panel.portForwards'), selectedForwards.reduce((n,item)=>n+counter(item.traffic),0), selectedForwards.reduce((n,item)=>n+amount(item.traffic.received_bytes),0), selectedForwards.reduce((n,item)=>n+amount(item.traffic.sent_bytes),0), selectedForwards.some(({traffic})=>hasCounter(traffic.received_bytes)||hasCounter(traffic.sent_bytes)))}</div><div class="traffic-detail-head"><strong>${panelHtml('panel.trafficByServerTunnelAndPort')}</strong><small>${panelHtml('panel.latestSample', { time: sampled })}</small></div><div class="traffic-server-list">${grouped || `<div class="traffic-empty">${panelHtml(selected.size ? 'panel.trafficNoMatches' : 'panel.noServersSelected')}</div>`}</div><p class="traffic-note">${panelHtml('panel.theApiProvidesNoHistoricalData')}</p>`;
  if (!eventsBound) {
    root.addEventListener('change', event => {
      const target = event.target as HTMLInputElement | HTMLSelectElement;
      if (target.id === 'trafficSort') sortMode = target.value;
      if (target.matches('[data-traffic-server]')) {
        if (!selectedServers) selectedServers = new Set(serverIds);
        const id = (target as HTMLInputElement).dataset.trafficServer!;
        if ((target as HTMLInputElement).checked) selectedServers.add(id); else selectedServers.delete(id);
      }
      renderTrafficDashboard(state);
    });
    root.addEventListener('input', event => {
      const target = event.target as HTMLInputElement;
      if (target.id !== 'trafficSearch') return;
      searchText = target.value.trim().toLocaleLowerCase();
      renderTrafficDashboard(state);
      const input = root.querySelector<HTMLInputElement>('#trafficSearch'); input?.focus(); input?.setSelectionRange(searchText.length, searchText.length);
    });
    root.addEventListener('click', event => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-traffic-all]')) selectedServers = null;
      else if (target.closest('[data-traffic-none]')) selectedServers = new Set();
      else return;
      renderTrafficDashboard(state);
    });
    eventsBound = true;
  }
}
