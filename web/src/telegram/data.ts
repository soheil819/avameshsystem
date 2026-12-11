import type {
  BillingRequestRow,
  ResourceMetrics,
  Server,
  ServerStatus,
  Snapshot,
  TelegramLocale,
  TelegramState,
  Tunnel,
} from './types';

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
  return item?.resources || (item as unknown as ResourceMetrics) || emptyResources;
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

export function roleLabel(state: Pick<TelegramState, 'role'> & { locale?: TelegramLocale }): string {
  if (state.locale === 'en') {
    return state.role === 'admin' ? 'Admin' : 'Viewer';
  }
  return state.role === 'admin' ? 'مدیر' : 'مشاهده‌گر';
}

export function tunnelGroupStatus(tunnels: Tunnel[]): 'up' | 'down' | 'unknown' {
  const states = tunnels.map((tunnel) => tunnel.health?.state || 'unknown');
  if (states.some((value) => value === 'down' || value === 'error')) return 'down';
  if (states.length > 1 && states.every((value) => value === 'up')) return 'up';
  return 'unknown';
}

export function pendingBillingCount(requests: BillingRequestRow[]): number {
  return requests.filter((row) => row.status === 'pending' || row.status === 'review' || row.status === 'applying').length;
}

export function totalPendingBilling(state: Pick<TelegramState, 'capabilities' | 'billing' | 'role'>): number {
  if (state.role !== 'admin' || !state.capabilities.billing) return 0;
  return pendingBillingCount(state.billing.pasarguard.requests) + pendingBillingCount(state.billing.mmd.requests);
}

export function networkSummary(snapshot: Snapshot): {
  serverTotal: number;
  serverOnline: number;
  tunnelTotal: number;
  tunnelHealthy: number;
  tunnelDegraded: number;
  alertCount: number;
} {
  const servers = allServers(snapshot);
  const statuses = servers.map((server) => statusOf(snapshot, server.id));
  const groups = groupedTunnels(snapshot);
  const serverOnline = statuses.filter((status) => status.reachable === true).length;
  const serverOffline = statuses.filter((status) => status.reachable === false).length;
  const tunnelHealthy = groups.filter(([, tunnels]) => tunnelGroupStatus(tunnels) === 'up').length;
  const tunnelDegraded = groups.filter(([, tunnels]) => tunnelGroupStatus(tunnels) === 'down').length;
  return {
    serverTotal: servers.length,
    serverOnline,
    tunnelTotal: groups.length,
    tunnelHealthy,
    tunnelDegraded,
    alertCount: serverOffline + tunnelDegraded,
  };
}
