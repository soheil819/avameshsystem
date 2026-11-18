import type { TunnelRecord } from './forward-model';

export type TunnelConfig = Record<string, unknown>;
export type TunnelDirection = 'direct' | 'reverse';

export function secretUrl(server: string): string {
  return server === 'local' ? '/api/v1/tunnels/secrets' : `/api/v1/servers/${encodeURIComponent(server)}/secrets`;
}
export function tunnelConfigUrl(server: string, id: string): string {
  return server === 'local'
    ? `/api/v1/tunnels/${encodeURIComponent(id)}/config`
    : `/api/v1/servers/${encodeURIComponent(server)}/tunnels/${encodeURIComponent(id)}/config`;
}
export function updateEndpointUrl(server: string, id: string): string {
  return server === 'local'
    ? `/api/v1/tunnels/${encodeURIComponent(id)}/update`
    : `/api/v1/servers/${encodeURIComponent(server)}/tunnels/${encodeURIComponent(id)}/update`;
}
export function endpointUrl(server: string, transport: string, id: string, operation = 'create'): string {
  const prefix = server === 'local' ? '/api/v1/tunnels' : `/api/v1/servers/${encodeURIComponent(server)}/tunnels`;
  if (operation === 'delete') return `${prefix}/${encodeURIComponent(id)}/delete`;
  return transport === 'backhaul' ? `${prefix}/backhaul` : `${prefix}/native`;
}

export function activeTunnelOn(item: { live?: { active?: boolean }; health?: { state?: string } } | null | undefined): boolean {
  return item?.live?.active === true || item?.health?.state === 'up';
}

export function nextHealthPort(tunnels: TunnelRecord[], server: string, base: number): number {
  const used = new Set(tunnels
    .filter((tunnel) => String(tunnel.server_id || 'local') === server)
    .map((tunnel) => Number((tunnel.metadata as Record<string, unknown> | undefined)?.health_port))
    .filter(Boolean));
  while (used.has(base) && base < 65535) base += 1;
  return base;
}

export function validIPv4(value: unknown): boolean {
  const parts = String(value || '').trim().split('.');
  return parts.length === 4 && parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
}

export function makePeerConfig(
  config: TunnelConfig,
  transport: string,
  direction: TunnelDirection,
): TunnelConfig {
  const peer: TunnelConfig = { ...config };
  const pairs: Array<[string, string]> = [
    ['outer_local', 'outer_peer'], ['local_ip', 'peer_ip'], ['spoof_source', 'expected_peer_source'],
    ['inner_local', 'inner_peer'], ['tun_local', 'tun_remote'], ['local_id', 'remote_id'],
    ['tunnel_id', 'peer_tunnel_id'], ['session_id', 'peer_session_id'], ['udp_sport', 'udp_dport'],
    ['spi', 'peer_spi'], ['enc_key', 'peer_enc_key'], ['auth_key', 'peer_auth_key'],
  ];
  for (const [left, right] of pairs) {
    const originalLeft = peer[left];
    peer[left] = config[right];
    peer[right] = originalLeft;
  }
  const firstMode = direction === 'direct' ? 'client' : 'server';
  const secondMode = firstMode === 'client' ? 'server' : 'client';
  config.mode = firstMode;
  peer.mode = secondMode;
  if (transport.startsWith('ipsec-')) {
    config.role = firstMode;
    peer.role = secondMode;
  }
  if (transport === 'erspan') {
    const mirror = config.mirror_interface;
    delete config.mirror_interface;
    delete peer.mirror_interface;
    if (direction === 'direct') config.mirror_interface = mirror;
    else peer.mirror_interface = mirror;
  }
  return peer;
}
