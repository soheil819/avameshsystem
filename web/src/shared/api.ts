export type ApiErrorPayload = {
  error?: string;
  restart_login?: boolean;
};

/** A transport failure raised before the server returns an HTTP response. */
export class ApiNetworkError extends Error {
  constructor(cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(detail || 'Network request failed');
    this.name = 'ApiNetworkError';
  }
}

type HttpErrorHandler = (path: string, status: number, payload: ApiErrorPayload) => void;

export async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  onHttpError?: HttpErrorHandler,
): Promise<T> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  new Headers(options.headers).forEach((value, key) => headers.set(key, value));

  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options,
      headers,
    });
  } catch (error) {
    throw new ApiNetworkError(error);
  }

  let data: unknown = {};
  try {
    data = await response.json();
  } catch {
    // Some successful API responses have no JSON body.
  }

  if (!response.ok) {
    const payload = typeof data === 'object' && data !== null
      ? data as ApiErrorPayload
      : {};
    onHttpError?.(path, response.status, payload);
    throw new Error(payload.error || `خطای ${response.status}`);
  }

  return data as T;
}
