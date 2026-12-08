import { escapeHtml } from '../shared/html';
import { transferTrafficCell, type TrafficSnapshot } from '../shared/format';

export function tunnelTrafficCell(traffic: TrafficSnapshot | null | undefined): string {
  const hasCounter = traffic && [traffic.received_bytes, traffic.sent_bytes, traffic.total_bytes]
    .some((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0);
  return hasCounter ? transferTrafficCell(traffic)
    : '<small title="هنوز شمارنده‌ای برای این تونل گزارش نشده است">بدون نمونهٔ آمار</small>';
}
import type { TunnelRecord } from './forward-model';

export function tunnelInactiveReason(tunnels: TunnelRecord[]): string {
  const local = tunnels.find((tunnel) => String(tunnel.server_id || 'local') === 'local') || tunnels[0];
  const metadata = local?.metadata || {};
  if (metadata.transport !== 'sit-isatap') return '';
  const pair = [metadata.outer_local, metadata.outer_peer].filter(Boolean).sort().join('|');
  const sixToFour = tunnels.find((tunnel) => tunnel.metadata?.transport === 'sit-6to4'
    && tunnel.live?.active
    && [tunnel.metadata.outer_local, tunnel.metadata.outer_peer].filter(Boolean).sort().join('|') === pair);
  return sixToFour ? `تداخل SIT با تونل فعال ${sixToFour.id}` : '';
}

export function statusPill(health: { state?: string } | null | undefined, active: boolean, reason = ''): string {
  if (health?.state === 'up') return '<span class="pill up">● برقرار</span>';
  if (health?.state === 'monitor-only') return active
    ? '<span class="pill warn" title="ERSPAN بسته‌ها را mirror می‌کند و IP داخلی یا پینگ ندارد">● فعال · پایش ترافیک</span>'
    : '<span class="pill">● غیرفعال</span>';
  if (!active) return `<span class="pill warn" title="${escapeHtml(reason || 'سرویس تونل روی دست‌کم یک سمت فعال نیست')}">● متوقف${reason ? ' · تداخل SIT' : ''}</span>`;
  if (health?.state === 'down') return '<span class="pill down">● قطع</span>';
  return '<span class="pill warn">● فعال · پایش ناموجود</span>';
}

const tunnelNames: Record<string, string> = {
  gre: 'GRE', ipip: 'IPIP', gretap: 'GRETAP', geneve: 'Geneve', vxlan: 'VXLAN', erspan: 'ERSPAN',
  wireguard: 'WireGuard', openvpn: 'OpenVPN', openconnect: 'OpenConnect', 'sit-6to4': '6to4',
  'sit-isatap': 'ISATAP', 'gre-fou': 'GRE / FoU', 'ipip-fou': 'IPIP / FoU', 'sit-fou': 'SIT / FoU',
  l2tpv3: 'L2TPv3', 'ipsec-ikev2': 'IPsec IKEv2', 'ipsec-esp-udp': 'ESP over UDP', esp: 'ESP',
};

export function tunnelType(tunnel: TunnelRecord): string {
  const kind = String(tunnel.metadata?.transport || tunnel.kind || '');
  if (tunnel.metadata?.manager === 'Pango') {
    const mode = tunnel.metadata?.pango_type === 'no-tun' ? 'No-TUN' : 'TUN';
    const protocol = String(tunnel.metadata?.pango_transport || '');
    return `Pango ${mode}${protocol ? ` / ${protocol}` : ''}`;
  }
  const named = tunnelNames[kind];
  if (named) return named;
  if (kind === 'backhaul' && tunnel.metadata?.carrier) {
    return `Backhaul · ${tunnel.metadata.tun_carrier ? `TUN / ${tunnel.metadata.tun_carrier}` : tunnel.metadata.carrier}`;
  }
  return kind.startsWith('backhaul') ? 'Backhaul TUN' : kind || '—';
}

type SpeedTest = { state?: string; a_server?: string; b_server?: string; a_local_ip?: string; b_local_ip?: string; a_to_b_mbps?: number; b_to_a_mbps?: number };
function speedTestOf(tunnel: TunnelRecord): SpeedTest | undefined {
  return (tunnel.speedtest || tunnel.metadata?.speedtest) as SpeedTest | undefined;
}

export function tunnelEndpointIp(tunnel: TunnelRecord | undefined): string {
  const serverId = String(tunnel?.server_id || 'local');
  const speed = tunnel ? speedTestOf(tunnel) : undefined;
  const fromSpeed = speed?.a_server === serverId ? speed.a_local_ip : speed?.b_server === serverId ? speed.b_local_ip : '';
  const interfaceAddresses = tunnel?.interface_addresses as Array<{ local?: string }> | undefined;
  const tunAddresses = tunnel?.tun_addresses as Array<{ local?: string }> | undefined;
  const address = tunnel?.metadata?.tun_local || tunnel?.health?.interface_local_ip || tunnel?.health?.tun_local_ip
    || fromSpeed || interfaceAddresses?.find((item) => item.local)?.local || tunAddresses?.find((item) => item.local)?.local || '';
  return String(address).split('/')[0];
}

export function pendingTunnelDesiredLabel(tunnels: TunnelRecord[]): string {
  const update = tunnels.find((tunnel) => tunnel.desired_update?.pending)?.desired_update;
  if (!update?.desired_by_server) return '';
  const fields = ['inner_local', 'inner_peer', 'tun_local', 'tun_remote', 'local_ip', 'peer_ip', 'outer_local', 'outer_peer'];
  const ids = update.servers?.length ? update.servers : Object.keys(update.desired_by_server);
  return ids.map((id) => {
    const config = update.desired_by_server?.[id] || {};
    const addresses = [...new Set(fields.map((field) => config[field]).filter(Boolean).map(String))];
    return addresses.length ? `${id}: ${addresses.join(' / ')}` : '';
  }).filter(Boolean).join(' ⇄ ');
}

export function tunnelSpeedTestText(tunnels: TunnelRecord[]): string {
  const test = tunnels.map(speedTestOf).find((item): item is SpeedTest => Boolean(item));
  if (!test || test.state === 'unsupported') return '—';
  if (test.state !== 'complete') return test.state === 'error' ? 'ناموجود' : '—';
  return `A→B ${Number(test.a_to_b_mbps).toFixed(2)} · B→A ${Number(test.b_to_a_mbps).toFixed(2)} Mbps`;
}

export function speedTestEligible(tunnels: TunnelRecord[]): boolean {
  return tunnels.every((tunnel) => {
    const metadata = tunnel.metadata || {};
    if (metadata.manager === 'Pango') return metadata.pango_type === 'tun' && metadata.pango_transport !== 'ipx';
    if (metadata.manager === 'Backhaul') return metadata.carrier === 'tun';
    return !['erspan', 'gretap', 'geneve', 'vxlan'].includes(String(metadata.transport || ''));
  });
}
