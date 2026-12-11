import type {
  BillingProvider,
  BillingQueueResponse,
  MmdDirectoryResponse,
  PanelAdminAccount,
  PasarGuardAdmin,
  PasarGuardDirectoryResponse,
  PasarGuardSortKey,
  PasarGuardUser,
  ServiceCapabilities,
  SortDirection,
} from './types';

export const AVA_SERVICE_PREFIX = '/api/v1/telegram/ava-service';

export type ApiRequestFn = <T>(path: string, options?: RequestInit) => Promise<T>;

export type PasarGuardBillingAction =
  | { action: 'billing_receipt'; id: string }
  | { action: 'billing_accept'; id: string }
  | { action: 'billing_reject'; id: string; reason: string };

export type MmdBillingAction =
  | { action: 'receipt'; id: string }
  | { action: 'approve'; id: string }
  | { action: 'reject'; id: string; reason: string }
  | { action: 'confirm_manual'; id: string };

export type TelegramServiceAdapter = {
  getCapabilities: (signal?: AbortSignal) => Promise<ServiceCapabilities>;
  getPasarGuardUsers: (
    params: { offset: number; sort: PasarGuardSortKey; direction: SortDirection },
    signal?: AbortSignal,
  ) => Promise<PasarGuardDirectoryResponse<PasarGuardUser>>;
  getPasarGuardAdmins: (
    params: { offset: number },
    signal?: AbortSignal,
  ) => Promise<PasarGuardDirectoryResponse<PasarGuardAdmin>>;
  getMmdUsers: (
    params: { offset: number },
    signal?: AbortSignal,
  ) => Promise<MmdDirectoryResponse>;
  getBillingQueue: (
    provider: BillingProvider,
    signal?: AbortSignal,
  ) => Promise<BillingQueueResponse>;
  postPasarGuardBilling: <T = Record<string, unknown>>(
    body: PasarGuardBillingAction,
    signal?: AbortSignal,
  ) => Promise<T>;
  postMmdBilling: <T = Record<string, unknown>>(
    body: MmdBillingAction,
    signal?: AbortSignal,
  ) => Promise<T>;
  listPanelAccounts: (signal?: AbortSignal) => Promise<{ available: boolean; items: PanelAdminAccount[]; error?: string }>;
};

const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;

export function decodeJpegReceiptBase64(encoded: unknown): Blob {
  if (typeof encoded !== 'string') {
    throw new Error('فرمت تصویر رسید معتبر نیست.');
  }
  const base64 = encoded.trim().replace(/^data:image\/jpeg;base64,/i, '');
  if (
    !base64 ||
    base64.length > Math.ceil(MAX_RECEIPT_BYTES / 3) * 4 + 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
  ) {
    throw new Error('فرمت تصویر رسید معتبر نیست.');
  }
  const raw = atob(base64);
  if (raw.length > MAX_RECEIPT_BYTES || raw.length < 4) {
    throw new Error('اندازه تصویر رسید معتبر نیست.');
  }
  const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new Error('تصویر رسید باید در قالب JPEG باشد.');
  }
  return new Blob([bytes], { type: 'image/jpeg' });
}

export function createFailClosedCapabilities(error?: string | null): ServiceCapabilities {
  return {
    ok: false,
    directory: false,
    billing: false,
    loaded: true,
    error: error ?? null,
  };
}

export function parseCapabilitiesPayload(payload: unknown): ServiceCapabilities {
  if (typeof payload !== 'object' || payload === null) {
    return createFailClosedCapabilities('Invalid capabilities response');
  }
  const raw = payload as Record<string, unknown>;
  if (raw.ok !== true) {
    return createFailClosedCapabilities();
  }
  return {
    ok: true,
    directory: raw.directory === true,
    billing: raw.billing === true,
    loaded: true,
    error: null,
  };
}

export function createTelegramServiceAdapter(api: ApiRequestFn): TelegramServiceAdapter {
  return {
    async getCapabilities(signal?: AbortSignal): Promise<ServiceCapabilities> {
      try {
        const data = await api<unknown>(`${AVA_SERVICE_PREFIX}/capabilities`, { signal });
        return parseCapabilitiesPayload(data);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return createFailClosedCapabilities(message);
      }
    },

    async getPasarGuardUsers({ offset, sort, direction }, signal?: AbortSignal) {
      const query = new URLSearchParams({
        offset: String(Math.max(0, Math.floor(offset))),
        sort,
        direction,
      });
      return api<PasarGuardDirectoryResponse<PasarGuardUser>>(
        `${AVA_SERVICE_PREFIX}/directory/pasarguard/users?${query.toString()}`,
        { signal },
      );
    },

    async getPasarGuardAdmins({ offset }, signal?: AbortSignal) {
      const query = new URLSearchParams({
        offset: String(Math.max(0, Math.floor(offset))),
      });
      return api<PasarGuardDirectoryResponse<PasarGuardAdmin>>(
        `${AVA_SERVICE_PREFIX}/directory/pasarguard/admins?${query.toString()}`,
        { signal },
      );
    },

    async getMmdUsers({ offset }, signal?: AbortSignal) {
      const query = new URLSearchParams({
        offset: String(Math.max(0, Math.floor(offset))),
      });
      return api<MmdDirectoryResponse>(
        `${AVA_SERVICE_PREFIX}/directory/mmd/users?${query.toString()}`,
        { signal },
      );
    },

    async getBillingQueue(provider, signal?: AbortSignal) {
      const data = await api<Partial<BillingQueueResponse>>(
        `${AVA_SERVICE_PREFIX}/billing/${provider}`,
        { signal },
      );
      return {
        requests: Array.isArray(data?.requests) ? data.requests : [],
      };
    },

    async postPasarGuardBilling<T = Record<string, unknown>>(body: PasarGuardBillingAction, signal?: AbortSignal) {
      return api<T>(`${AVA_SERVICE_PREFIX}/billing/pasarguard`, {
        method: 'POST',
        body: JSON.stringify(body),
        signal,
      });
    },

    async postMmdBilling<T = Record<string, unknown>>(body: MmdBillingAction, signal?: AbortSignal) {
      return api<T>(`${AVA_SERVICE_PREFIX}/billing/mmd`, {
        method: 'POST',
        body: JSON.stringify(body),
        signal,
      });
    },

    async listPanelAccounts(signal?: AbortSignal) {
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
    },
  };
}
