import { panelText } from '../shared/language/panel';
import { ApiNetworkError } from '../shared/api';

export type RoutedMeshStatus = {
  nodes: Array<{ id: string; mesh_ip?: string; active?: boolean | null; configured?: boolean; routes?: number }>;
  links?: Array<{ id: string; a: string; b: string; locals?: Record<string,string>; active?: boolean | null }>;
  stale_profiles?: unknown[];
  retryable_links?: string[];
  installed?: boolean;
  publication?: number;
  wireguard_removed?: boolean;
  excluded_nodes?: string[];
  state?: 'absent' | 'legacy' | 'mixed' | 'unknown' | 'verified' | 'degraded';
  verified_route_count?: number;
  forwarding_verified?: boolean;
  applied?: boolean;
  node_count?: number;
  active_link_count?: number;
  link_count?: number;
  route_count?: number;
  error?: string;
  stale?: boolean;
  refreshing?: boolean;
  updated_at?: number;
  age_seconds?: number | null;
  last_error?: string | null;
};

export type RoutedMeshEnvelope = {
  status: RoutedMeshStatus | null;
  stale: boolean;
  refreshing: boolean;
  updated_at: number | null;
  age_seconds: number | null;
  last_error: string | null;
};

export function parseRoutedMeshEnvelope(value: unknown): RoutedMeshEnvelope {
  if (!value || typeof value !== 'object') throw new Error(panelText('panel.invalidCachedMeshStatusResponse'));
  const envelope = value as Partial<RoutedMeshEnvelope>;
  if (typeof envelope.stale !== 'boolean' || typeof envelope.refreshing !== 'boolean'
    || (envelope.status !== null && (!envelope.status || !Array.isArray(envelope.status.nodes)))) {
    throw new Error(panelText('panel.invalidCachedMeshStatusResponse'));
  }
  return {
    status: envelope.status ?? null,
    stale: envelope.stale,
    refreshing: envelope.refreshing,
    updated_at: envelope.updated_at ?? null,
    age_seconds: envelope.age_seconds ?? null,
    last_error: envelope.last_error ?? null,
  };
}

type Operation = {
  state: 'idle' | 'queued' | 'running' | 'completed' | 'failed';
  phase?: string;
  result?: RoutedMeshStatus;
  error?: string;
};

type ApiClient = (path: string, options?: RequestInit) => Promise<any>;

const sleep = (milliseconds: number) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

/** Start a live Mesh read in the backend and poll its short-lived job endpoint. */
export async function readRoutedMeshStatus(
  api: ApiClient,
  onProgress: (phase?: string) => void,
): Promise<RoutedMeshStatus> {
  let operation = await api('/api/v1/mesh/routed-status', {
    method: 'POST', body: '{}',
  }) as Operation;
  let networkFailures = 0;

  while (true) {
    if (operation.state === 'completed') {
      if (!Array.isArray(operation.result?.nodes)) {
        throw new Error(panelText('panel.invalidMeshStatusResponse'));
      }
      return operation.result;
    }
    if (operation.state === 'failed') {
      throw new Error(operation.error || panelText('panel.couldnTReadLiveMeshStatus'));
    }
    if (operation.state === 'idle') {
      throw new Error(panelText('panel.noMeshStatusUpdateReceivedFrom'));
    }

    onProgress(operation.phase);
    await sleep(1500);
    try {
      operation = await api('/api/v1/mesh/routed-status-operation', {
        method: 'POST', body: '{}',
      }) as Operation;
      networkFailures = 0;
    } catch (error) {
      if (!(error instanceof ApiNetworkError)) throw error;
      networkFailures += 1;
      if (networkFailures >= 12) {
        throw new Error(panelText('panel.connectionUnstableTheLiveMeshStatus'));
      }
    }
  }
}
