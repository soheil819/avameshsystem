import type { PanelAdminAccount } from './types';

type ApiRequestFn = <T>(path: string, options?: RequestInit) => Promise<T>;

export async function listPanelAccounts(api: ApiRequestFn, signal?: AbortSignal) {
  try {
    const result = await api<{ items?: PanelAdminAccount[] }>('/api/v1/admin/accounts', {
      method: 'POST',
      body: JSON.stringify({ action: 'list' }),
      signal,
    });
    if (!Array.isArray(result?.items)) {
      return { available: false, items: [] };
    }
    return { available: true, items: result.items };
  } catch (error) {
    return {
      available: false,
      items: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
