import { createDirectoryUserRow, type DirectoryUser } from './pasarguard-user-row';

type Kind = 'users' | 'admins';
type Directory = {
  state: 'connected' | 'unconfigured' | 'forbidden';
  items: DirectoryUser[];
  next_offset: number | null;
  total?: number;
};

const statuses: Record<string, string> = {
  active: 'فعال', disabled: 'غیرفعال', limited: 'محدود', expired: 'منقضی', on_hold: 'در انتظار',
};

export function createPasarGuardDirectory(
  api: <T>(path: string, options?: RequestInit) => Promise<T>,
  canView: (kind: Kind) => boolean,
  openLinks: (username: string) => void,
) {
  const loaders = new Map<Kind, () => void>();
  const clearers: (() => void)[] = [];
  for (const kind of ['users', 'admins'] as const) {
    const section = document.querySelector<HTMLElement>('#pasarGuardDirectory-' + kind);
    if (!section) continue;
    const message = section.querySelector<HTMLElement>('[role="status"]')!;
    const list = section.querySelector<HTMLUListElement>('ul')!;
    const feedback = section.querySelector<HTMLElement>('.ava-user-feedback');
    list.hidden = true;
    const actions = section.querySelector<HTMLElement>('.directory-pagination')!;
    const prev = section.querySelector<HTMLButtonElement>('[data-directory-prev]')!;
    const next = section.querySelector<HTMLButtonElement>('[data-directory-next]')!;
    const retry = section.querySelector<HTMLButtonElement>('[data-directory-retry]')!;
    let trail: number[] = [];
    let nextOffset: number | null = null;
    let offset = 0;
    let pending: AbortController | null = null;
    const clear = () => {
      pending?.abort();
      pending = null;
      list.replaceChildren();
      list.hidden = true;
      if (feedback) feedback.textContent = '';
      actions.hidden = true;
      message.textContent = '';
      retry.disabled = false;
    };
    clearers.push(clear);
    const load = async (target: number, history: number[]) => {
      clear();
      if (!canView(kind)) return;
      const request = new AbortController();
      pending = request;
      retry.disabled = true;
      message.textContent = 'در حال دریافت فهرست پاسارگارد…';
      try {
        const response = await api<Directory>('/api/v1/settings/ava-service/directory/' + kind + '?offset=' + target,
          { signal: request.signal });
        if (pending !== request || !canView(kind)) return;
        offset = target;
        trail = history;
        nextOffset = response.next_offset;
        if (response.state === 'unconfigured') {
          message.textContent = 'ابتدا آدرس پنل و کلید پاسارگارد را در تنظیمات سرویس آوا وارد کنید.';
          return;
        }
        if (response.state === 'forbidden') {
          message.textContent = kind === 'admins'
            ? 'کلید پاسارگارد نامعتبر است یا مجوز خواندن مدیران را ندارد.'
            : 'کلید پاسارگارد نامعتبر است یا مجوز خواندن کاربران را ندارد.';
          return;
        }
        if (response.state !== 'connected' || !Array.isArray(response.items)) throw new Error('Invalid directory');
        for (const item of response.items) {
          if (kind === 'users') {
            list.append(createDirectoryUserRow(item, openLinks, (text) => { if (feedback) feedback.textContent = text; }));
            continue;
          }
          const row = document.createElement('li');
          const username = document.createElement('bdi');
          username.textContent = item.username;
          row.append(username);
          if (item.status && Object.prototype.hasOwnProperty.call(statuses, item.status)) {
            row.append(' · ', statuses[item.status]);
          }
          list.append(row);
        }
        list.hidden = response.items.length === 0;
        message.textContent = response.items.length
          ? `${target + 1} تا ${target + response.items.length} از ${response.total}`
          : 'حسابی برای نمایش در این صفحه نیست.';
        prev.disabled = history.length === 0;
        next.disabled = nextOffset === null;
        actions.hidden = prev.disabled && next.disabled;
      } catch {
        if (pending === request && canView(kind)) {
          message.textContent = 'فهرست پاسارگارد در دسترس نیست یا این بخش فقط روی پنل مرکزی فعال است.';
        }
      } finally {
        if (pending === request) {
          retry.disabled = false;
          pending = null;
        }
      }
    };
    next.addEventListener('click', () => { if (nextOffset !== null) void load(nextOffset, [...trail, offset]); });
    prev.addEventListener('click', () => { if (trail.length) void load(trail[trail.length - 1], trail.slice(0, -1)); });
    retry.addEventListener('click', () => { void load(offset, trail); });
    loaders.set(kind, () => { void load(0, []); });
  }
  return {
    loadPasarGuardDirectory: (kind: Kind) => loaders.get(kind)?.(),
    clearPasarGuardDirectory: () => clearers.forEach((clear) => clear()),
  };
}
