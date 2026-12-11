export type TelegramRole = 'admin' | 'viewer';
export type TelegramTheme = 'neon' | 'atlas';
export type TelegramLocale = 'fa' | 'en';

export type TelegramTab = 'home' | 'network' | 'services' | 'billing' | 'more';
export type NetworkSubTab = 'servers' | 'tunnels' | 'topology' | 'resources';
export type ServicesSubTab = 'pg-users' | 'mmd-users' | 'pg-admins';
export type BillingProvider = 'pasarguard' | 'mmd';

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

export type ServiceCapabilities = {
  ok: boolean;
  directory: boolean;
  billing: boolean;
  loaded: boolean;
  error?: string | null;
};

export type PasarGuardSortKey = 'username' | 'status' | 'expire' | 'usage';
export type SortDirection = 'asc' | 'desc';

export type AdminWalletSummary = {
  mode: 'wallet' | 'external' | string;
  balance: number;
  custom?: boolean;
  rates?: { gb: number; day: number } | null;
};

export type PasarGuardUser = {
  id?: number;
  username: string;
  status: string | null;
  operator?: string | null;
  used_bytes?: number;
  limit_bytes?: number;
  total_bytes?: number;
  expires_at?: string;
  last_activity?: string;
  subscription_url?: string | null;
  ava_path?: string | null;
};

export type PasarGuardAdmin = {
  id?: number;
  username: string;
  status?: string | null;
  wallet?: AdminWalletSummary | null;
};

export type PasarGuardDirectoryState =
  | 'idle'
  | 'loading'
  | 'connected'
  | 'unconfigured'
  | 'forbidden'
  | 'syncing'
  | 'unavailable'
  | 'error';

export type PasarGuardDirectoryResponse<T> = {
  state: Exclude<PasarGuardDirectoryState, 'idle' | 'loading' | 'error'>;
  items: T[];
  next_offset: number | null;
  total?: number;
  synced_at?: string;
  stale?: boolean;
};

export type MmdUser = {
  id: number;
  name: string;
  enabled: boolean;
  revoked: boolean;
  used_bytes: number | null;
  quota_bytes: number | null;
  expiry_ms: number | null;
  subscription_url?: string | null;
  ava_path?: string | null;
};

export type MmdDirectoryResponse = {
  configured: boolean;
  checked_at: string | null;
  stale?: boolean;
  sync_problem?: 'reauth' | 'unavailable' | null;
  users: MmdUser[];
  next_offset: number | null;
};

export type BillingStatus = 'pending' | 'review' | 'applying' | 'approved' | 'rejected' | 'expired' | string;

export type MmdManualPlan = {
  expiry_after_ms: number | null;
  quota_after_bytes: number | null;
};

export type BillingRequestRow = {
  id: string;
  username: string;
  days: number;
  gb: number;
  total_toman: number;
  charge_toman?: number | null;
  status: BillingStatus;
  receipt: boolean;
  rejection_reason?: string | null;
  review_reason?: string | null;
  manual_plan?: MmdManualPlan | null;
};

export type BillingQueueResponse = {
  requests: BillingRequestRow[];
};

export type PanelAdminAccount = {
  name: string;
  role: string;
  totp_enabled?: boolean;
};

export type DirectoryViewState<T> = {
  status: PasarGuardDirectoryState;
  items: T[];
  offset: number;
  trail: number[];
  nextOffset: number | null;
  total: number | null;
  stale: boolean;
  syncedAt: string | null;
  syncProblem: 'reauth' | 'unavailable' | null;
  configured: boolean;
  error: string | null;
  search: string;
  statusFilter: string;
  sort: PasarGuardSortKey;
  direction: SortDirection;
};

export type BillingViewState = {
  status: 'idle' | 'loading' | 'ready' | 'forbidden' | 'error';
  requests: BillingRequestRow[];
  error: string | null;
  search: string;
  statusFilter: string;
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
  capabilities: ServiceCapabilities;
  pgUsers: DirectoryViewState<PasarGuardUser>;
  pgAdmins: DirectoryViewState<PasarGuardAdmin>;
  mmdUsers: DirectoryViewState<MmdUser>;
  billing: Record<BillingProvider, BillingViewState>;
  panelAccounts: PanelAccountsState;
  busy: boolean;
  tab: TelegramTab;
  networkSubTab: NetworkSubTab;
  servicesSubTab: ServicesSubTab;
  billingProvider: BillingProvider;
  selectedTopologyId: string | null;
  lastUpdatedAt: number | null;
};
