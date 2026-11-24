import type { RoutedMeshStatus } from './mesh-status';

export type TunnelLiveItem = {
  id: string;
  server_id: string;
  health?: Record<string, unknown>;
  live?: { active?: boolean };
};

export type TunnelLiveSnapshot = {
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
    current.onopen = () => onConnection(true);
    current.onerror = () => onConnection(false);
    current.addEventListener('tunnels', (event) => {
      try {
        onSnapshot(JSON.parse((event as MessageEvent<string>).data) as TunnelLiveSnapshot);
      } catch (error) {
        console.warn('tunnel status event was invalid', error);
      }
    });
    current.addEventListener('auth-expired', () => {
      stop();
      onAuthExpired();
    });
  }

  return { start, stop };
}
