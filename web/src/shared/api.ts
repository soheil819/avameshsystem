export type ApiErrorPayload = {
  error?: string;
  restart_login?: boolean;
};

type HttpErrorHandler = (path: string, status: number, payload: ApiErrorPayload) => void;

export async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  onHttpError?: HttpErrorHandler,
): Promise<T> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  new Headers(options.headers).forEach((value, key) => headers.set(key, value));

  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers,
  });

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
