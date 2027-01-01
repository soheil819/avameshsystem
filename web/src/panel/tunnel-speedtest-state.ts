import type { TunnelRecord } from './forward-model';

export type SpeedtestResult = {
  state: 'complete' | 'error' | 'unsupported';
  error?: string;
  a_to_b_mbps?: number;
  b_to_a_mbps?: number;
  a_server?: string;
  b_server?: string;
  checked_at?: number;
};
export type SpeedtestView = { state: 'running' } | SpeedtestResult;

// Only the existing displayed pair is scoped to a manual measurement.
// Include interface/address identity so an edited or recreated pair cannot
// inherit an in-flight result from a different configuration.
export function tunnelSpeedtestKey(tunnels: TunnelRecord[]): string | null {
  const endpoints = [...new Map(tunnels.map(t => [String(t.server_id || 'local'), t])).entries()];
  if (endpoints.length !== 2 || endpoints.some(([, t]) => t.id !== endpoints[0][1].id)) return null;
  return JSON.stringify([endpoints[0][1].id, ...endpoints.sort(([a], [b]) => a.localeCompare(b)).map(([sid, t]) => {
    const m = t.metadata || {};
    return [sid, m.manager, m.transport, m.carrier, m.backpack_carrier, m.pango_transport, m.native_profile,
      m.interface, m.tun_name, m.tun_local, m.tun_remote, m.backpack_peer_server];
  })]);
}

export function normalizedSpeedtest(value: unknown): SpeedtestResult {
  const r = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  if (r.state === 'complete' &&
      typeof r.a_to_b_mbps === 'number' && Number.isFinite(r.a_to_b_mbps) && r.a_to_b_mbps >= 0 &&
      typeof r.b_to_a_mbps === 'number' && Number.isFinite(r.b_to_a_mbps) && r.b_to_a_mbps >= 0) {
    return { state: 'complete', a_to_b_mbps: r.a_to_b_mbps, b_to_a_mbps: r.b_to_a_mbps,
      ...(typeof r.a_server === 'string' ? { a_server: r.a_server } : {}),
      ...(typeof r.b_server === 'string' ? { b_server: r.b_server } : {}),
      ...(typeof r.checked_at === 'number' ? { checked_at: r.checked_at } : {}) };
  }
  if (r.state === 'unsupported') return { state: 'unsupported' };
  return { state: 'error', error: typeof r.error === 'string' ? r.error.slice(-500) : undefined };
}

export function createTunnelSpeedtestTracker() {
  const records = new Map<string, { token: number; view: SpeedtestView }>();
  let nextToken = 0;
  return {
    read(key: string | null): SpeedtestView | undefined { return key ? records.get(key)?.view : undefined; },
    begin(key: string): number | null {
      if (records.get(key)?.view.state === 'running') return null;
      const token = ++nextToken;
      records.set(key, { token, view: { state: 'running' } });
      return token;
    },
    finish(key: string, token: number, result: SpeedtestResult): boolean {
      if (records.get(key)?.token !== token) return false;
      records.set(key, { token, view: result });
      return true;
    },
    clear(): void { records.clear(); },
  };
}
