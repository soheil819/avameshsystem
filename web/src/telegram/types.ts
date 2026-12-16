export type TelegramRole = 'admin' | 'viewer';
export type TelegramTheme = 'neon' | 'atlas';
export type TelegramLocale = 'fa' | 'en';

export type TelegramTab = 'home' | 'network' | 'more';
export type NetworkSubTab = 'servers' | 'tunnels' | 'topology' | 'resources';
export type TelegramThemeParams = {
  bg_color?: string;
  secondary_bg_color?: string;
  text_color?: string;
  hint_color?: string;
  button_color?: string;
  button_text_color?: string;
};

export type TelegramSafeArea = {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
};

export type TelegramWebApp = {
  initData: string;
  colorScheme?: 'light' | 'dark';
  themeParams?: TelegramThemeParams;
  safeAreaInset?: TelegramSafeArea;
  contentSafeAreaInset?: TelegramSafeArea;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  showConfirm?: (message: string, callback: (confirmed: boolean) => void) => void;
  onEvent?: (event: string, handler: () => void) => void;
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
  upload_bytes_per_sec?: number;
  checked_at?: number;
  [key: string]: number | undefined;
};

export type Server = {
  id: string;
  name?: string;
  host?: string;
  location?: string;
  user?: string;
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

export type MeshTopology = {
  nodes: Array<Server & { reachable?: boolean | null; mesh_ip?: string | null; app_version?: string | null }>;
  links: Array<{ id: string; a: string; b: string; count: number; active_count: number }>;
  positions: Record<string, { x: number; y: number }>;
};

export type Snapshot = {
  topology?: MeshTopology;
  servers: Server[];
  statuses: ServerStatus[];
  tunnels: Tunnel[];
  resources: ResourceSample[];
};

export type ForwardBackend = {
  target_type?: string;
  node_id?: string;
  tunnel_id?: string;
  address?: string;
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

export type PanelAdminAccount = {
  name: string;
  role: string;
  totp_enabled?: boolean;
};

export type PanelAccountsState = {
  status: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';
  items: PanelAdminAccount[];
  error: string | null;
};

export type TelegramState = {
  role: TelegramRole;
  user: string;
  preview: boolean;
  theme: TelegramTheme;
  locale: TelegramLocale;
  snapshot: Snapshot;
  forwards: Forward[];
  updates: UpdateStatus | null;
  panelAccounts: PanelAccountsState;
  busy: boolean;
  tab: TelegramTab;
  networkSubTab: NetworkSubTab;
  selectedTopologyId: string | null;
  lastUpdatedAt: number | null;
};
