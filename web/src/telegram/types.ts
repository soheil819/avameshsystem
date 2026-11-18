export type TelegramRole = 'admin' | 'viewer';
export type TelegramTab = 'home' | 'servers' | 'tunnels' | 'resources' | 'activity' | 'more';

export type TelegramWebApp = {
  initData: string;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  showConfirm?: (message: string, callback: (confirmed: boolean) => void) => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export type Traffic = {
  received_bytes?: number;
  sent_bytes?: number;
  total_bytes?: number;
  checked_at?: number;
  server_id?: string;
};

export type ResourceMetrics = {
  cpu_percent?: number;
  memory_percent?: number;
  swap_percent?: number;
  disk_percent?: number;
  load_1m?: number;
  memory_used_bytes?: number;
  memory_total_bytes?: number;
  disk_used_bytes?: number;
  disk_total_bytes?: number;
  download_bytes_per_sec?: number;
  checked_at?: number;
  [key: string]: number | undefined;
};

export type Server = {
  id: string;
  name?: string;
  host?: string;
  [key: string]: unknown;
};

export type ServerStatus = {
  id: string;
  reachable?: boolean;
  app_version?: string;
  services?: string[];
  resources?: ResourceMetrics;
  [key: string]: unknown;
};

export type TunnelHealth = {
  state?: string;
  rtt_ms?: number;
  interface_local_ip?: string;
  [key: string]: unknown;
};

export type Tunnel = {
  id: string;
  server_id?: string;
  kind?: string;
  mode?: string;
  metadata?: Record<string, unknown>;
  health?: TunnelHealth;
  traffic?: Traffic;
  live?: { active?: boolean };
  [key: string]: unknown;
};

export type ResourceSample = {
  id: string;
  resources?: ResourceMetrics;
  [key: string]: unknown;
};

export type Snapshot = {
  servers: Server[];
  statuses: ServerStatus[];
  tunnels: Tunnel[];
  resources: ResourceSample[];
};

export type Forward = {
  id: string;
  listen_ip?: string;
  listen_port?: number;
  backend_port?: number;
  algorithm?: string;
  enabled?: boolean;
  backends?: ForwardBackend[];
  traffic?: Traffic;
  [key: string]: unknown;
};

export type ForwardBackend = {
  target_type?: string;
  node_id?: string;
  tunnel_id?: string;
  address?: string;
};

export type UpdateStatus = {
  current_version?: string;
  latest_version?: string;
  latest_commit?: string;
  update_available?: boolean;
  [key: string]: unknown;
};

export type AuthResponse = {
  role: TelegramRole;
  display_name?: string;
};

export type TelegramState = {
  role: TelegramRole;
  user: string;
  snapshot: Snapshot;
  forwards: Forward[];
  updates: UpdateStatus | null;
  busy: boolean;
  tab: TelegramTab;
};
