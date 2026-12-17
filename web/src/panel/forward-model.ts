import { panelHtml, panelText } from '../shared/language/panel';
import { escapeHtml } from '../shared/html';

export type TunnelRecord = {
  id: string;
  server_id?: string;
  kind?: string;
  transport?: string;
  metadata?: Record<string, any>;
  health?: Record<string, any> & { state?: string; tun_peer_ip?: string };
  live?: { active?: boolean };
  desired_update?: { pending?: boolean; applied?: boolean; phase?: string; runtime_state?: string; desired_config?: Record<string, any>; desired_by_server?: Record<string, Record<string, any>>; servers?: string[] };
  speedtest?: Record<string, any>;
  interface_addresses?: any[];
  mtu?: number | string;
  tun_addresses?: unknown[];
  mode?: string;
  [key: string]: any;
};

export type MeshNode = { id: string; mesh_ip?: string; active?: boolean | null };
export type ForwardBackend = {
  target_type?: string;
  runtime_id?: string;
  port?: number;
  node_id?: string;
  tunnel_id?: string;
  address?: string;
  role?: string;
  weight?: number;
};
export type ForwardRule = {
  id: string;
  server_id?: string;
  enabled?: boolean;
  runtime_only?: boolean;
  listener_status?: string | null;
  listen_ip?: string;
  listen_port?: number;
  backend_port?: number;
  algorithm?: string;
  proxy_protocol?: string;
  check_send_proxy?: boolean;
  shutdown_sessions?: boolean;
  traffic?: unknown;
  backends: ForwardBackend[];
};
export type ForwardService = {
  active?: boolean;
  status?: string;
  stats_available?: boolean;
  inventory_available?: boolean;
  paths?: Record<string, Record<string, string>>;
};
export type PanelForwardState = {
  role: string;
  tunnels: TunnelRecord[];
  serverStatus: Array<{ id: string; tunnels?: TunnelRecord[] }>;
  servers: Array<{ id: string; name?: string; host?: string }>;
  forwards: ForwardRule[];
  routedMesh: { nodes?: MeshNode[] } | null;
  haproxy: ForwardService | null;
  forwardStatusServer?: string;
  forwardReadOnly?: boolean;
  forwardStatusError?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function createForwardModel(state: PanelForwardState) {
  function tunnelList(serverId: string): TunnelRecord[] {
    if (serverId === 'local') return state.tunnels.filter((tunnel) => String(tunnel.server_id || 'local') === 'local');
    return state.serverStatus.find((server) => server.id === serverId)?.tunnels || [];
  }

  function isIpx(tunnel: TunnelRecord): boolean {
    const metadata = tunnel.metadata || {};
    if (metadata.manager === 'Pango') return metadata.pango_type === 'tun' && metadata.pango_transport === 'ipx';
    return (tunnel.transport === 'backhaul' || tunnel.kind === 'backhaul' || metadata.manager === 'Backhaul' || metadata.transport === 'backhaul')
      && metadata.carrier === 'tun' && metadata.encapsulation === 'ipx';
  }

  function peerAddress(tunnel: TunnelRecord, serverId: string): string {
    const remote = tunnel.metadata?.tun_remote;
    if (remote) return String(remote).split('/')[0];
    if (!isIpx(tunnel)) return '';
    const probed = tunnel.health?.tun_peer_ip;
    if (probed) return probed;
    const peer = state.tunnels.find((item) => item.id === tunnel.id && String(item.server_id || 'local') !== serverId);
    const addresses = peer?.tun_addresses || [];
    const local = addresses.find((item) => isRecord(item) && item.local);
    if (isRecord(local)) return String(local.local);
    const textAddress = addresses.find((item): item is string => typeof item === 'string');
    return textAddress || '';
  }

  function tunnelOptions(serverId: string): TunnelRecord[] {
    return tunnelList(serverId).filter((tunnel) => String(tunnel.server_id || serverId) === serverId
      && (tunnel.metadata?.tun_remote || isIpx(tunnel)) && tunnel.metadata?.transport !== 'erspan'
      && !(tunnel.metadata?.manager === 'Pango' && tunnel.metadata?.pango_type !== 'tun'));
  }

  function backendId(backend: ForwardBackend): string | undefined {
    return backend.runtime_id || (backend.target_type === 'mesh' ? `mesh_${backend.node_id}` : backend.tunnel_id);
  }

  function pathBadge(rule: ForwardRule, backend: ForwardBackend): string {
    if (rule.enabled === false) return `<span class="pill warn">${panelHtml('panel.stopped')}</span>`;
    const service = !state.forwardStatusServer || state.forwardStatusServer === (rule.server_id || 'local') ? state.haproxy : null;
    const status = service?.active === false ? undefined : service?.paths?.[rule.id]?.[backendId(backend) || ''];
    const className = status === 'UP' ? 'up' : ['DOWN', 'MAINT', 'NOLB'].includes(status || '') ? 'down' : '';
    return `<span class="pill ${className}">${escapeHtml(status || (service?.active === false && service.status === 'inactive' ? panelText('panel.serviceStopped') : panelText('panel.unknown')))}</span>`;
  }

  return { tunnelList, isIpx, peerAddress, tunnelOptions, backendId, pathBadge };
}
