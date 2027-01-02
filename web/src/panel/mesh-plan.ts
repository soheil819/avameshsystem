import { panelText } from '../shared/language/panel';
import { ApiNetworkError } from '../shared/api';

export type RoutedMeshInventoryPlan = {
  excluded_nodes?: string[];
  ready: boolean;
  nodes: Array<{ id: string; mesh_ip?: string; routes: Array<{ prefix: string; nexthops: Array<{ via: string; interface: string }> }> }>;
  eligible_tunnel_count: number;
  disconnected: unknown[];
  warnings?: Array<{ server?: string; tunnel?: string; reason: string }>;
  notices?: Array<{ tunnel: string; servers?: string[]; reason: string }>;
};

type Operation = {
  state: 'idle' | 'queued' | 'running' | 'completed' | 'failed';
  phase?: string;
  result?: RoutedMeshInventoryPlan;
  error?: string;
};

type ApiClient = (path: string, options?: RequestInit) => Promise<any>;
const sleep = (milliseconds: number) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

/** Start a live inventory preview in the backend and poll its job endpoint. */
export async function readRoutedMeshPlan(
  api: ApiClient,
  onProgress: (phase?: string) => void,
): Promise<RoutedMeshInventoryPlan> {
  let operation = await api('/api/v1/mesh/routed-inventory-plan', {
    method: 'POST', body: '{}',
  }) as Operation;
  let networkFailures = 0;

  while (true) {
    if (operation.state === 'completed') {
      if (!Array.isArray(operation.result?.nodes) || !Array.isArray(operation.result?.disconnected)) {
        throw new Error(panelText('panel.invalidMeshPreviewResponse'));
      }
      return operation.result;
    }
    if (operation.state === 'failed') {
      throw new Error(operation.error || panelText('panel.couldnTPrepareTheMeshPreview'));
    }
    if (operation.state === 'idle') {
      throw new Error(panelText('panel.noMeshPreviewStatusReceivedFrom'));
    }

    onProgress(operation.phase);
    await sleep(1500);
    try {
      operation = await api('/api/v1/mesh/routed-inventory-plan-operation', {
        method: 'POST', body: '{}',
      }) as Operation;
      networkFailures = 0;
    } catch (error) {
      if (!(error instanceof ApiNetworkError)) throw error;
      networkFailures += 1;
      if (networkFailures >= 12) {
        throw new Error(panelText('panel.connectionUnstableTheMeshPreviewMay'));
      }
    }
  }
}
