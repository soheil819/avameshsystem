import type { ResourceMetrics, Server, ServerStatus, Snapshot, TelegramState, Tunnel } from './types';

const localServer: Server = { id: 'local', name: 'سرور مرکزی', host: 'پنل مرکزی' };
const emptyStatus: ServerStatus = { id: '' };
const emptyResources: ResourceMetrics = {};

export function allServers(snapshot: Snapshot): Server[] {
  return [localServer, ...snapshot.servers];
}

export function statusOf(snapshot: Snapshot, id: string): ServerStatus {
  return snapshot.statuses.find((item) => String(item.id) === String(id)) || { ...emptyStatus, id };
}

export function resourceOf(snapshot: Snapshot, id: string): ResourceMetrics {
  const item = snapshot.resources.find((resource) => String(resource.id) === String(id));
  return item?.resources || item as unknown as ResourceMetrics || emptyResources;
}

export function groupedTunnels(snapshot: Snapshot): Array<[string, Tunnel[]]> {
  const grouped = new Map<string, Tunnel[]>();
  for (const tunnel of snapshot.tunnels) {
    const group = grouped.get(tunnel.id) || [];
    group.push(tunnel);
    grouped.set(tunnel.id, group);
  }
  return [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right));
}

export function healthState(value: string | null | undefined): 'ok' | 'bad' | 'warn' {
  return value === 'up' ? 'ok' : value === 'down' || value === 'error' ? 'bad' : 'warn';
}

export function roleLabel(state: TelegramState): string {
  return state.role === 'admin' ? 'مدیر' : 'مشاهده‌گر';
}
