import { escapeHtml as esc } from '../shared/html';
import { meshViewport } from '../panel/mesh-viewport';
import { allServers, groupedTunnels, statusOf } from './data';
import { healthPill } from './presenters';
import { t } from './i18n';
import type { MeshTopology, Snapshot, TelegramLocale } from './types';

export type TopologyRenderOptions = { compact?: boolean; selectedId?: string | null };

const label = (value: string, limit: number) => {
  const chars = Array.from(value);
  return chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : value;
};

function fallback(snapshot: Snapshot): MeshTopology {
  // Synthetic preview and compatibility with an old server. Do not invent a peer.
  const nodes = allServers(snapshot).map((s) => ({ ...s, ...statusOf(snapshot, s.id), id: s.id }));
  const known = new Set(nodes.map(n => n.id));
  const links: MeshTopology['links'] = [];
  for (const [id, tunnels] of groupedTunnels(snapshot)) {
    const ids = [...new Set(tunnels.map(item => item.server_id || 'local'))].filter(id => known.has(id));
    for (const b of ids.slice(1)) {
      links.push({ id: ids.length > 2 ? id + ':' + b : id, a: ids[0], b, count: 1,
        active_count: tunnels.some(item => item.health?.state === 'up') ? 1 : 0 });
    }
  }
  return { nodes, links, positions: {} };
}

export function renderTopologyMarkup(snapshot: Snapshot, locale: TelegramLocale, options: TopologyRenderOptions = {}): string {
  const { nodes, links, positions } = snapshot.topology ?? fallback(snapshot);
  if (nodes.length <= 1 && links.length === 0) {
    return `<div class="empty-card">${esc(t(locale, 'network.topologyEmpty'))}</div>`;
  }
  // Match the web panel’s coordinate space and its default ring for any unsaved node.
  const W = 1520, H = Math.max(940, 920 + Math.max(0, nodes.length - 8) * 14);
  const cx = W / 2, cy = H / 2, peers = nodes.filter(n => n.id !== 'local');
  const rx = Math.min(630, Math.max(390, Math.max(1, peers.length) * 190 / (2 * Math.PI)));
  const ry = Math.min(420, Math.max(270, Math.max(1, peers.length) * 150 / (2 * Math.PI)));
  const defaults = new Map([['local', { x: cx, y: cy }]]);
  peers.forEach((n, i) => {
    const angle = peers.length === 1 ? Math.PI : -Math.PI / 2 + 2 * Math.PI * i / peers.length;
    defaults.set(n.id, { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
  });

  const fitted = nodes.map(n => {
    const p = Object.prototype.hasOwnProperty.call(positions, n.id) ? positions[n.id] : undefined;
    const valid = p && Number.isFinite(p.x) && Number.isFinite(p.y);
    const point = valid
      ? { x: Math.max(115, Math.min(W - 115, p.x)), y: Math.max(125, Math.min(H - 125, p.y)) }
      : defaults.get(n.id) ?? { x: cx, y: cy };
    const local = n.id === 'local';
    const name = local && locale === 'en' ? 'Central Core' : (n.name || n.id);
    const host = local && locale === 'en' ? 'Central Panel' : (n.host || '');
    return { ...point, id: n.id, label: label(name, 25), host: label(host, 48), name, fullHost: host, meshIp: n.mesh_ip || '',
      version: n.app_version || statusOf(snapshot, n.id).app_version || '—',
      kind: local ? 'central' : n.location === 'iran' ? 'iran' : 'abroad',
      status: local || n.reachable === true ? 'up' : n.reachable === false ? 'down' : 'unknown' };
  });
  const byId = new Map(fitted.map(n => [n.id, n]));
  const validLinks = links.filter(e => e.a !== e.b && byId.has(e.a) && byId.has(e.b) &&
    Number.isInteger(e.count) && Number.isInteger(e.active_count) && e.count > 0 && e.active_count >= 0 && e.active_count <= e.count);
  const summary = (e: typeof validLinks[number]) => locale === 'fa'
    ? `${e.count} تونل · ${e.active_count} برقرار`
    : `${e.count} links · ${e.active_count} up`;
  const edgesSvg = validLinks.map(e => {
    const a = byId.get(e.a)!, b = byId.get(e.b)!;
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.max(1, Math.hypot(dx, dy));
    const mx = (a.x+b.x)/2 - dy/len*16, my = (a.y+b.y)/2 + dx/len*16;
    const d = `M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`;
    const status = e.active_count === e.count ? 'up' : e.active_count ? 'partial' : 'down';
    const text = summary(e), w = Math.max(126, Math.min(210, text.length * 7.2 + 28));
    return `<g class="topo-edge-group ${options.selectedId === 'edge:'+e.id ? 'is-selected' : ''}" data-topo-select="edge:${esc(e.id)}" tabindex="0" role="button" aria-label="${esc(a.name+' ↔ '+b.name+' · '+text)}"><title>${esc(a.name+' ↔ '+b.name+' · '+text)}</title><path class="topo-edge-hit" d="${d}"/><path class="topo-edge is-${status}" d="${d}"/><rect class="topo-edge-pill is-${status}" x="${mx-w/2}" y="${my-17}" width="${w}" height="34" rx="12"/><text class="topo-edge-text" x="${mx}" y="${my+1}">${esc(text)}</text></g>`;
  }).join('');
  const nodesSvg = fitted.map(n => {
    const height = n.kind === 'iran' ? 165 : n.kind === 'central' ? 230 : 197.5;
    const degree = validLinks.filter(e => e.a === n.id || e.b === n.id).length;
    return `<g class="topo-node ${options.selectedId === 'node:'+n.id ? 'is-selected' : ''}" data-topo-select="node:${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.name)}"><title>${esc(n.name+' · '+n.fullHost)}</title><g transform="translate(${n.x} ${n.y})"><rect x="-88" y="-112" width="176" height="192" fill="transparent" pointer-events="all"/><g transform="translate(0 -56) scale(.5)"><image class="topo-node-art" href="/assets/mesh-${n.kind}.svg" x="-100" y="${-height/2}" width="200" height="${height}" preserveAspectRatio="xMidYMid meet"/></g><circle class="topo-node-dot is-${n.status}" cx="67" cy="-102" r="5"/><text class="topo-node-title" x="0" y="9" direction="auto">${esc(n.label)}</text><text class="topo-node-host" x="0" y="28" direction="ltr">${esc(n.host)}</text>${n.meshIp ? `<text class="topo-node-meta" x="0" y="45" direction="ltr">Mesh · ${esc(n.meshIp)}</text>` : ''}<text class="topo-node-meta" x="0" y="${n.meshIp ? 62 : 47}">${esc(t(locale, 'network.topologyLinks', { count: degree }))}</text></g></g>`;
  }).join('');

  const picked = options.selectedId ?? '';
  const n = picked.startsWith('node:') ? byId.get(picked.slice(5)) : undefined;
  const e = picked.startsWith('edge:') ? validLinks.find(edge => edge.id === picked.slice(5)) : undefined;
  const inspector = options.compact ? '' : n
    ? `<div class="topo-inspector"><div class="topo-inspector-main"><strong>${esc(n.name)}</strong>${healthPill(n.status, t(locale, n.status === 'up' ? 'network.online' : n.status === 'down' ? 'network.offline' : 'network.unknown'), locale)}</div><div class="topo-inspector-meta"><bdi dir="ltr">${esc(n.fullHost)}</bdi> · <bdi dir="ltr">${esc(n.version)}</bdi></div></div>`
    : e ? `<div class="topo-inspector"><strong>${esc(byId.get(e.a)!.name+' ↔ '+byId.get(e.b)!.name)}</strong><span>${esc(summary(e))}</span></div>`
    : `<div class="topo-inspector is-hint">${esc(t(locale, 'network.topologyHint'))}</div>`;
  const box = meshViewport(W,H,fitted,1).join(' ');
  return `<div class="topo-wrap ${options.compact ? 'is-compact' : ''}"><div class="topo-summary-strip"><span>${esc(t(locale, 'network.topologyNodes', { count: nodes.length }))}</span><span>${esc(t(locale, 'network.topologyLinks', { count: validLinks.length }))}</span><span class="is-ok">${esc(t(locale, 'network.topologyHealthy', { count: validLinks.filter(e => e.active_count === e.count).length }))}</span></div><div class="topo-canvas" tabindex="0"><svg viewBox="${box}" aria-label="${esc(t(locale, 'home.topology.title'))}">${edgesSvg}${nodesSvg}</svg></div>${inspector}</div>`;
}
