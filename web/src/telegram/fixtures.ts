import type {
  BillingProvider,
  BillingQueueResponse,
  Forward,
  MmdDirectoryResponse,
  PanelAdminAccount,
  PasarGuardAdmin,
  PasarGuardDirectoryResponse,
  PasarGuardUser,
  ServiceCapabilities,
  Snapshot,
  UpdateStatus,
} from './types';
import type {
  MmdBillingAction,
  PasarGuardBillingAction,
  TelegramServiceAdapter,
} from './service-adapter';

/**
 * Minimal valid 1x1 JPEG for synthetic preview/test receipt rendering only.
 * Never used in production builds unless explicitly running localhost `?preview=1`.
 */
export const SYNTHETIC_RECEIPT_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

export function createPreviewSnapshot(nowSec = Math.floor(Date.now() / 1000)): Snapshot {
  return {
    servers: [
      { id: 'edge-de1', name: 'فرانکفورت ۰۱', host: '203.0.113.14', location: 'abroad', user: 'root' },
      { id: 'edge-tr1', name: 'استانبول ۰۲', host: '203.0.113.28', location: 'abroad', user: 'root' },
      { id: 'edge-ir2', name: 'تهران بکاپ', host: '198.51.100.42', location: 'iran', user: 'ubuntu' },
    ],
    statuses: [
      { id: 'local', reachable: true, app_version: 'delta.31', services: ['active'] },
      { id: 'edge-de1', reachable: true, app_version: 'delta.31', services: ['active'] },
      { id: 'edge-tr1', reachable: true, app_version: 'delta.31', services: ['active'] },
      { id: 'edge-ir2', reachable: false, app_version: 'delta.29', services: ['inactive'] },
    ],
    tunnels: [
      {
        id: 'mesh-de-core',
        server_id: 'local',
        kind: 'wireguard',
        metadata: { transport: 'WireGuard', mtu: 1400, tun_local: '10.20.0.1/30' },
        health: { state: 'up', rtt_ms: 48.2, interface_local_ip: '10.20.0.1' },
        traffic: {
          server_id: 'local',
          received_bytes: 18_420_000_000,
          sent_bytes: 9_140_000_000,
          total_bytes: 27_560_000_000,
          checked_at: nowSec,
        },
      },
      {
        id: 'mesh-de-core',
        server_id: 'edge-de1',
        kind: 'wireguard',
        metadata: { transport: 'WireGuard', mtu: 1400, tun_local: '10.20.0.2/30' },
        health: { state: 'up', rtt_ms: 49.0, interface_local_ip: '10.20.0.2' },
      },
      {
        id: 'mesh-tr-fast',
        server_id: 'local',
        kind: 'gre',
        metadata: { transport: 'GRE/IPsec', mtu: 1380, tun_local: '10.20.1.1/30' },
        health: { state: 'up', rtt_ms: 26.4, interface_local_ip: '10.20.1.1' },
        traffic: {
          server_id: 'local',
          received_bytes: 6_320_000_000,
          sent_bytes: 4_810_000_000,
          total_bytes: 11_130_000_000,
          checked_at: nowSec,
        },
      },
      {
        id: 'mesh-tr-fast',
        server_id: 'edge-tr1',
        kind: 'gre',
        metadata: { transport: 'GRE/IPsec', mtu: 1380, tun_local: '10.20.1.2/30' },
        health: { state: 'up', rtt_ms: 27.1, interface_local_ip: '10.20.1.2' },
      },
      {
        id: 'backup-ir-link',
        server_id: 'local',
        kind: 'wireguard',
        metadata: { transport: 'WireGuard', mtu: 1400, tun_local: '10.20.2.1/30' },
        health: { state: 'down', rtt_ms: undefined, interface_local_ip: '10.20.2.1' },
        traffic: {
          server_id: 'local',
          received_bytes: 940_000_000,
          sent_bytes: 512_000_000,
          total_bytes: 1_452_000_000,
          checked_at: nowSec,
        },
      },
      {
        id: 'backup-ir-link',
        server_id: 'edge-ir2',
        kind: 'wireguard',
        metadata: { transport: 'WireGuard', mtu: 1400, tun_local: '10.20.2.2/30' },
        health: { state: 'down', interface_local_ip: '10.20.2.2' },
      },
    ],
    resources: [
      {
        id: 'local',
        resources: {
          cpu_percent: 24.5,
          memory_percent: 46.8,
          disk_percent: 34.2,
          swap_percent: 2.0,
          load_1m: 0.48,
          memory_used_bytes: 4_019_500_000,
          memory_total_bytes: 8_589_934_592,
          disk_used_bytes: 18_360_000_000,
          disk_total_bytes: 53_687_091_200,
          download_bytes_per_sec: 1_480_000,
          upload_bytes_per_sec: 920_000,
          checked_at: nowSec,
        },
      },
      {
        id: 'edge-de1',
        resources: {
          cpu_percent: 68.4,
          memory_percent: 71.2,
          disk_percent: 41.5,
          swap_percent: 6.4,
          load_1m: 1.42,
          memory_used_bytes: 12_230_000_000,
          memory_total_bytes: 17_179_869_184,
          disk_used_bytes: 44_560_000_000,
          disk_total_bytes: 107_374_182_400,
          download_bytes_per_sec: 4_820_000,
          upload_bytes_per_sec: 3_110_000,
          checked_at: nowSec,
        },
      },
      {
        id: 'edge-tr1',
        resources: {
          cpu_percent: 33.1,
          memory_percent: 52.0,
          disk_percent: 28.9,
          swap_percent: 0,
          load_1m: 0.61,
          memory_used_bytes: 4_466_000_000,
          memory_total_bytes: 8_589_934_592,
          disk_used_bytes: 15_520_000_000,
          disk_total_bytes: 53_687_091_200,
          download_bytes_per_sec: 2_250_000,
          upload_bytes_per_sec: 1_710_000,
          checked_at: nowSec,
        },
      },
    ],
  };
}

export function createPreviewForwards(nowSec = Math.floor(Date.now() / 1000)): Forward[] {
  return [
    {
      id: 'edge-https-443',
      listen_ip: '0.0.0.0',
      listen_port: 443,
      backend_port: 8443,
      algorithm: 'leastconn',
      enabled: true,
      backends: [
        { target_type: 'tunnel', tunnel_id: 'mesh-de-core', address: '10.20.0.2' },
        { target_type: 'tunnel', tunnel_id: 'mesh-tr-fast', address: '10.20.1.2' },
      ],
      traffic: {
        server_id: 'local',
        received_bytes: 4_294_967_296,
        sent_bytes: 8_589_934_592,
        total_bytes: 12_884_901_888,
        checked_at: nowSec,
      },
    },
    {
      id: 'mesh-grpc-2053',
      listen_ip: '0.0.0.0',
      listen_port: 2053,
      backend_port: 2053,
      algorithm: 'first',
      enabled: false,
      backends: [{ target_type: 'mesh', node_id: 'edge-de1', address: '10.20.0.2' }],
      traffic: {
        server_id: 'local',
        received_bytes: 314_572_800,
        sent_bytes: 629_145_600,
        total_bytes: 943_718_400,
        checked_at: nowSec,
      },
    },
  ];
}

export function createPreviewUpdates(): UpdateStatus {
  return {
    current_version: 'delta.31',
    latest_version: 'delta.31',
    update_available: false,
  };
}

export function createPreviewServiceAdapter(capsMode: 'all' | 'dir' | 'none' = 'all'): TelegramServiceAdapter {
  const now = Date.now();
  const pgUsers: PasarGuardUser[] = [
    {
      id: 101,
      username: 'sara_pro',
      status: 'active',
      operator: 'ali_rep',
      used_bytes: 34_896_609_280,
      limit_bytes: 53_687_091_200,
      total_bytes: 88_583_700_480,
      expires_at: new Date(now + 19 * 86_400_000).toISOString(),
      last_activity: new Date(now - 35_000).toISOString(),
      ava_path: '/ava/sub/' + 'A'.repeat(43),
    },
    {
      id: 102,
      username: 'reza_team',
      status: 'limited',
      operator: 'ali_rep',
      used_bytes: 107_374_182_400,
      limit_bytes: 107_374_182_400,
      total_bytes: 107_374_182_400,
      expires_at: new Date(now + 5 * 86_400_000).toISOString(),
      last_activity: new Date(now - 420_000).toISOString(),
      ava_path: null,
    },
    {
      id: 103,
      username: 'nima_vip',
      status: 'on_hold',
      operator: 'root',
      used_bytes: 0,
      limit_bytes: 0,
      total_bytes: 0,
      ava_path: '/ava/sub/' + 'B'.repeat(43),
    },
    {
      id: 104,
      username: 'elham_office',
      status: 'expired',
      operator: 'maryam_rep',
      used_bytes: 18_253_611_008,
      limit_bytes: 32_212_254_720,
      total_bytes: 49_392_123_904,
      expires_at: new Date(now - 3 * 86_400_000).toISOString(),
      ava_path: null,
    },
  ];

  const pgAdmins: PasarGuardAdmin[] = [
    {
      id: 11,
      username: 'ali_rep',
      status: 'active',
      wallet: { mode: 'wallet', balance: 4_850_000, custom: true, rates: { gb: 3_500, day: 1_200 } },
    },
    {
      id: 12,
      username: 'maryam_rep',
      status: 'active',
      wallet: { mode: 'external', balance: 0, custom: false, rates: null },
    },
  ];

  const mmdUsers: MmdDirectoryResponse = {
    configured: true,
    checked_at: new Date(now - 90_000).toISOString(),
    sync_problem: null,
    users: [
      {
        id: 201,
        name: 'mmd_arman',
        enabled: true,
        revoked: false,
        used_bytes: 21_474_836_480,
        quota_bytes: 64_424_509_440,
        expiry_ms: now + 24 * 86_400_000,
        ava_path: '/ava/mmd/sub/' + 'C'.repeat(43),
      },
      {
        id: 202,
        name: 'mmd_leila',
        enabled: true,
        revoked: false,
        used_bytes: 5_368_709_120,
        quota_bytes: 0,
        expiry_ms: -30 * 86_400_000,
        ava_path: null,
      },
      {
        id: 203,
        name: 'mmd_old_guest',
        enabled: false,
        revoked: true,
        used_bytes: 10_737_418_240,
        quota_bytes: 10_737_418_240,
        expiry_ms: now - 10 * 86_400_000,
        ava_path: null,
      },
    ],
    next_offset: null,
  };

  const billingStore: Record<BillingProvider, BillingQueueResponse> = {
    pasarguard: {
      requests: [
        {
          id: 'pg-req-401',
          username: 'sara_pro',
          days: 30,
          gb: 50,
          total_toman: 245_000,
          charge_toman: 175_000,
          status: 'pending',
          receipt: true,
          rejection_reason: null,
        },
        {
          id: 'pg-req-402',
          username: 'reza_team',
          days: 60,
          gb: 100,
          total_toman: 460_000,
          status: 'approved',
          receipt: true,
          rejection_reason: null,
        },
        {
          id: 'pg-req-403',
          username: 'elham_office',
          days: 30,
          gb: 30,
          total_toman: 165_000,
          status: 'rejected',
          receipt: true,
          rejection_reason: 'شماره پیگیری واریز در گردش حساب یافت نشد.',
        },
      ],
    },
    mmd: {
      requests: [
        {
          id: 'mmd-req-901',
          username: 'mmd_arman',
          days: 30,
          gb: 60,
          total_toman: 290_000,
          status: 'pending',
          receipt: true,
        },
        {
          id: 'mmd-req-902',
          username: 'mmd_leila',
          days: 45,
          gb: 80,
          total_toman: 380_000,
          status: 'review',
          receipt: true,
          review_reason: 'پاسخ MMD هنگام اعمال تمدید با وقفه روبه‌رو شد.',
          manual_plan: {
            expiry_after_ms: now + 45 * 86_400_000,
            quota_after_bytes: 85_899_345_920,
          },
        },
      ],
    },
  };

  const panelAdmins: PanelAdminAccount[] = [
    { name: 'sohei-owner', role: 'admin', totp_enabled: true },
    { name: 'ops-noc', role: 'admin', totp_enabled: true },
    { name: 'audit-read', role: 'viewer', totp_enabled: false },
  ];

  const caps: ServiceCapabilities = {
    ok: capsMode !== 'none',
    directory: capsMode === 'all' || capsMode === 'dir',
    billing: capsMode === 'all',
    loaded: true,
    error: null,
  };

  return {
    async getCapabilities() {
      return { ...caps };
    },
    async getPasarGuardUsers({ sort, direction }) {
      const items = [...pgUsers].sort((a, b) => {
        const sign = direction === 'asc' ? 1 : -1;
        if (sort === 'usage') return sign * ((a.used_bytes || 0) - (b.used_bytes || 0));
        if (sort === 'status') return sign * String(a.status || '').localeCompare(String(b.status || ''));
        if (sort === 'expire') return sign * ((Date.parse(a.expires_at || '') || 0) - (Date.parse(b.expires_at || '') || 0));
        return sign * a.username.localeCompare(b.username);
      });
      const response: PasarGuardDirectoryResponse<PasarGuardUser> = {
        state: 'connected',
        items,
        next_offset: null,
        total: items.length,
        synced_at: new Date(now - 45_000).toISOString(),
        stale: false,
      };
      return response;
    },
    async getPasarGuardAdmins() {
      return {
        state: 'connected',
        items: pgAdmins,
        next_offset: null,
        total: pgAdmins.length,
        synced_at: new Date(now - 45_000).toISOString(),
      };
    },
    async getMmdUsers() {
      return mmdUsers;
    },
    async getBillingQueue(provider) {
      return { requests: billingStore[provider].requests.map((r) => ({ ...r })) };
    },
    async postPasarGuardBilling<T = Record<string, unknown>>(body: PasarGuardBillingAction) {
      if (body.action === 'billing_receipt') {
        return { image: SYNTHETIC_RECEIPT_JPEG_BASE64 } as T;
      }
      const row = billingStore.pasarguard.requests.find((r) => r.id === body.id);
      if (row) {
        if (body.action === 'billing_accept') row.status = 'approved';
        if (body.action === 'billing_reject') {
          row.status = 'rejected';
          row.rejection_reason = body.reason;
        }
      }
      return { ok: true } as T;
    },
    async postMmdBilling<T = Record<string, unknown>>(body: MmdBillingAction) {
      if (body.action === 'receipt') {
        return { image: SYNTHETIC_RECEIPT_JPEG_BASE64 } as T;
      }
      const row = billingStore.mmd.requests.find((r) => r.id === body.id);
      if (row) {
        if (body.action === 'approve' || body.action === 'confirm_manual') row.status = 'approved';
        if (body.action === 'reject') {
          row.status = 'rejected';
          row.rejection_reason = body.reason;
        }
      }
      return { ok: true, status: row?.status } as T;
    },
    async listPanelAccounts() {
      return { available: true, items: panelAdmins };
    },
  };
}
