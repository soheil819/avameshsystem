import type { Forward, PanelAdminAccount, Snapshot, UpdateStatus } from './types';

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

export function createPreviewPanelAccounts(): PanelAdminAccount[] {
  return [
    { name: 'preview-owner', role: 'admin', totp_enabled: true },
    { name: 'preview-audit', role: 'viewer', totp_enabled: false },
  ];
}
