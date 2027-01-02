import type { RoutedMeshStatus } from './mesh-status';

export type TunnelLiveItem = {
  id: string;
  server_id: string;
  health?: Record<string, unknown>;
  live?: { active?: boolean };
};

export type MonitorCursor = { revision?: number; monitor_epoch?: string };

export function liveSnapshotIsNewer(live: MonitorCursor, rest: MonitorCursor): boolean {
  return typeof live.monitor_epoch === 'string' && live.monitor_epoch !== ''
    && live.monitor_epoch === rest.monitor_epoch
    && typeof live.revision === 'number' && Number.isSafeInteger(live.revision)
    && typeof rest.revision === 'number' && Number.isSafeInteger(rest.revision)
    && rest.revision >= 0 && live.revision > rest.revision;
}

// A live connection may be first to observe a restarted monitor. A queued
// frame from the same monitor must still be newer than the latest REST read.
export function liveSnapshotCanApply(live: MonitorCursor, rest: MonitorCursor): boolean {
  return !rest.monitor_epoch || live.monitor_epoch !== rest.monitor_epoch || liveSnapshotIsNewer(live, rest);
}

export type TunnelLiveSnapshot = MonitorCursor & {
  revision: number;
  checked_at: number;
  tunnels: TunnelLiveItem[];
  servers: Array<{ id: string; reachable?: boolean }>;
  mesh?: RoutedMeshStatus & { stale?: boolean; stale_reason?: string };
};

export function createTunnelLiveStatus(
  onSnapshot: (snapshot: TunnelLiveSnapshot) => void,
  onAuthExpired: () => void,
  onConnection: (connected: boolean) => void,
): { start: () => void; stop: () => void } {
  let stream: EventSource | null = null;

  function stop(): void {
    stream?.close();
    stream = null;
  }

  function start(): void {
    if (stream) return;
    const current = new EventSource('/api/v1/tunnels/events');
    stream = current;
    current.onopen = () => { if (stream === current) onConnection(true); };
    current.onerror = () => { if (stream === current) onConnection(false); };
    current.addEventListener('tunnels', (event) => {
      if (stream !== current) return;
      try {
        onSnapshot(JSON.parse((event as MessageEvent<string>).data) as TunnelLiveSnapshot);
      } catch (error) {
        console.warn('tunnel status event was invalid', error);
      }
    });
    current.addEventListener('auth-expired', () => {
      if (stream !== current) return;
      stop();
      onAuthExpired();
    });
  }

  return { start, stop };
}
