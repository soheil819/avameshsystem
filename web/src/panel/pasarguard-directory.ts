import { createDirectoryUserRow, type DirectoryUser } from './pasarguard-user-row';
import type { AdminWalletView } from './ava-manager';

type Kind = 'users' | 'admins';
type Directory = {
  state: 'connected' | 'unconfigured' | 'forbidden' | 'syncing' | 'unavailable';
  items: (DirectoryUser & {wallet?:AdminWalletView})[];
  next_offset: number | null;
  total?: number;
  synced_at?: string;
  stale?: boolean;
};

const sortKeys = ['username', 'status', 'expire', 'usage'] as const;
type SortKey = typeof sortKeys[number];
type SortDirection = 'asc' | 'desc';
const sortCopy = {
  en: {username: 'Username', status: 'Status', expire: 'Expiry', usage: 'Data usage',
    asc: 'ascending', desc: 'descending', group: 'Sort PasarGuard users'},
  fa: {username: 'نام کاربری', status: 'وضعیت', expire: 'انقضا', usage: 'مصرف داده',
    asc: 'صعودی', desc: 'نزولی', group: 'مرتب‌سازی کاربران پاسارگارد'},
};

const statuses: Record<string, string> = {
  active: 'فعال', disabled: 'غیرفعال', limited: 'محدود', expired: 'منقضی', on_hold: 'در انتظار',
};

export function createPasarGuardDirectory(
  api: <T>(path: string, options?: RequestInit) => Promise<T>,
  canView: (kind: Kind) => boolean,
  openLink: (id: number, action: 'show' | 'copy') => void,
  editWallet?: (admin:{id:number;username:string;wallet:AdminWalletView}) => void,
) {
  const loaders = new Map<Kind, () => void>();
  const clearers: (() => void)[] = [];
  for (const kind of ['users', 'admins'] as const) {
    const section = document.querySelector<HTMLElement>('#pasarGuardDirectory-' + kind);
    if (!section) continue;
    const message = section.querySelector<HTMLElement>('[role="status"]')!;
    const list = section.querySelector<HTMLUListElement>('ul')!;
    list.hidden = true;
    const actions = section.querySelector<HTMLElement>('.directory-pagination')!;
    const prev = section.querySelector<HTMLButtonElement>('[data-directory-prev]')!;
    const next = section.querySelector<HTMLButtonElement>('[data-directory-next]')!;
    const retry = section.querySelector<HTMLButtonElement>('[data-directory-retry]')!;
    const sortGroup = section.querySelector<HTMLElement>('[data-directory-sort-group]');
    const sortButtons = Array.from(sortGroup?.querySelectorAll<HTMLButtonElement>('[data-directory-sort]') ?? []);
    const searchInput = kind === 'users' ? section.querySelector<HTMLInputElement>('#pasarGuardUsersSearch') : null;
    const statusFilter = kind === 'users' ? section.querySelector<HTMLSelectElement>('#pasarGuardUsersStatusFilter') : null;
    const filterEmpty = kind === 'users' ? section.querySelector<HTMLElement>('#pasarGuardUsersFilterEmpty') : null;
    let sort: SortKey = 'username';
    let direction: SortDirection = 'asc';
    const renderSort = () => {
      const t = document.documentElement.lang.startsWith('en') ? sortCopy.en : sortCopy.fa;
      sortGroup?.setAttribute('aria-label', t.group);
      for (const button of sortButtons) {
        const key = sortKeys.find(value => value === button.dataset.directorySort);
        if (!key) continue;
        const selected = key === sort;
        button.setAttribute('aria-pressed', String(selected));
        button.setAttribute('aria-label', selected ? `${t[key]} · ${t[direction]}` : t[key]);
        button.querySelector('span')!.textContent = t[key];
        button.querySelector('i')!.textContent = !selected ? '↕' : direction === 'asc' ? '↑' : '↓';
      }
    };
    let trail: number[] = [];
    let nextOffset: number | null = null;
    let offset = 0;
    let loadedOnce = false;
    let awaitingFirstSync = false;
    let pending: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let searchTimer: ReturnType<typeof setTimeout> | null = null;
    const stop = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (searchTimer !== null) clearTimeout(searchTimer);
      searchTimer = null;
      pending?.abort();
      pending = null;
      retry.disabled = false;
    };
    const resetRows = () => {
      list.replaceChildren();
      list.inert = false;
      list.hidden = true;
      actions.hidden = true;
      if (filterEmpty) filterEmpty.hidden = true;
      nextOffset = null;
    };
    const clear = () => {
      stop();
      resetRows();
      loadedOnce = false;
      awaitingFirstSync = false;
      offset = 0;
      trail = [];
      message.textContent = '';
      if (searchInput) searchInput.value = '';
      if (statusFilter) statusFilter.value = 'all';
    };
    clearers.push(clear);
    const load = async (target: number, history: number[], automatic = false) => {
      stop();
      if (!canView(kind)) { clear(); return; }
      renderSort();
      if (!automatic && list.hidden) message.textContent = 'در حال خواندن فهرست از آوامش…';
      const request = new AbortController();
      pending = request;
      retry.disabled = true;
      try {
        const query = new URLSearchParams({ offset: String(target) });
        if (kind === 'users') { query.set('sort', sort); query.set('direction', direction); }
        const search = searchInput?.value.trim() || '';
        const status = statusFilter?.value || 'all';
        const filtered = kind === 'users' && (!!search || status !== 'all');
        const base = '/api/v1/settings/ava-service/directory/' + kind;
        const response = await api<Directory>(filtered ? base + '/search' : base + '?' + query, filtered ? {
          method: 'POST', headers: {'Content-Type': 'application/json'}, cache: 'no-store',
          signal: request.signal, body: JSON.stringify({offset: target,sort,direction,search,status}),
        } : {signal: request.signal});
        if (pending !== request || !canView(kind)) return;
        offset = target;
        trail = history;
        loadedOnce = true;
        awaitingFirstSync = response.state === 'syncing';
        if (response.state === 'syncing' || response.state === 'unavailable') {
          resetRows();
          message.textContent = response.state === 'syncing'
            ? 'آوامش در پس‌زمینه اولین فهرست پاسارگارد را آماده می‌کند.'
            : 'پاسارگارد در دسترس نبود و هنوز فهرستی ذخیره نشده است. آوامش دوباره امتحان می‌کند.';
          return;
        }
        if (response.state === 'unconfigured') {
          resetRows();
          message.textContent = 'ابتدا آدرس پنل و کلید پاسارگارد را در تنظیمات سرویس آوا وارد کنید.';
          return;
        }
        if (response.state === 'forbidden') {
          resetRows();
          message.textContent = kind === 'admins'
            ? 'کلید پاسارگارد نامعتبر است یا مجوز خواندن مدیران را ندارد.'
            : 'کلید پاسارگارد نامعتبر است یا مجوز خواندن کاربران را ندارد.';
          return;
        }
        if (response.state !== 'connected' || !Array.isArray(response.items)) throw new Error('Invalid directory');
        if (!response.items.length && target > 0) {
          void load(history[history.length - 1] ?? 0, history.slice(0, -1), automatic);
          return;
        }
        nextOffset = response.next_offset;
        const rows = document.createDocumentFragment();
        for (const item of response.items) {
          if (kind === 'users') {
            const userRow = createDirectoryUserRow(item, openLink);
            rows.append(userRow);
            continue;
          }
          const row = document.createElement('li');
          const username = document.createElement('bdi');
          username.textContent = item.username;
          row.append(username);
          if (item.status && Object.prototype.hasOwnProperty.call(statuses, item.status)) {
            row.append(' · ', statuses[item.status]);
          }
          if(editWallet&&typeof item.id==='number'&&item.wallet){
            const metadata=item.wallet, id=item.id;
            row.className='ava-admin-wallet-row';
            const amount=document.createElement('span');amount.className='help';
            const toman=(n:number)=>new Intl.NumberFormat('fa-IR').format(n)+' تومان';
            amount.textContent=metadata.mode==='external'?'کنترل مالی بیرونی · نیازمند تأیید مدیر کل':'کیف پول‌دار · موجودی: '+toman(metadata.balance)+' · '+(metadata.rates
              ? (metadata.custom?'تعرفهٔ اختصاصی':'تعرفهٔ پیش‌فرض')+': گیگ '+toman(metadata.rates.gb)+' / روز '+toman(metadata.rates.day)
              : 'تعرفه تعیین نشده');
            const edit=document.createElement('button');edit.type='button';edit.className='ghost';
            edit.textContent='تنظیم نوع و کیف پول';edit.setAttribute('aria-label','تنظیم نوع و کیف پول '+item.username);
            edit.onclick=()=>{if(canView(kind))editWallet({id,username:item.username,wallet:metadata});};
            row.append(amount,edit);
          }
          rows.append(row);
        }
        // Avoid stealing keyboard focus when a background read yields the same content.
        const html = Array.from(rows.children).map(row => row.outerHTML).join('');
        if (html !== list.innerHTML) list.replaceChildren(rows);
        list.inert = false;
        list.hidden = response.items.length === 0;
        if (filterEmpty) filterEmpty.hidden = !filtered || response.items.length > 0;
        message.textContent = response.items.length
          ? `${target + 1} تا ${target + response.items.length} از ${response.total}`
          : filtered ? '۰ نتیجه' : 'حسابی برای نمایش نیست.';
        if (kind === 'users' && response.stale) {
          message.textContent += ' · همگام‌سازی ناموفق بود؛ آخرین فهرست ذخیره‌شده نمایش داده می‌شود.';
          list.inert = true;
        }
        prev.disabled = history.length === 0;
        next.disabled = nextOffset === null;
        actions.hidden = prev.disabled && next.disabled;
      } catch {
        if (pending === request && canView(kind)) {
          message.textContent = list.hidden
            ? 'فهرست پاسارگارد در دسترس نیست یا این بخش فقط روی پنل مرکزی فعال است.'
            : 'دریافت اطلاعات جدید ناموفق بود؛ فهرست قبلی نمایش داده می‌شود.';
          if (!list.hidden) {
            // Do not allow actions against a stale directory until it has refreshed.
            list.inert = true;
          }
        }
      } finally {
        if (pending === request) {
          retry.disabled = false;
          pending = null;
          if (canView(kind)) timer = setTimeout(function refresh() {
            if (!canView(kind)) return;
            if (document.hidden) {
              timer = setTimeout(refresh, 30000);
              return;
            }
            void load(offset, trail, true);
          }, awaitingFirstSync ? 5000 : 30000);
        }
      }
    };
    const filterChanged = (delay: number) => {
      if (!canView(kind)) return;
      stop();
      offset = 0;
      trail = [];
      resetRows();
      message.textContent = 'در حال جست‌وجو در فهرست کاربران…';
      searchTimer = setTimeout(() => { searchTimer = null; void load(0, []); }, delay);
    };
    searchInput?.addEventListener('input', () => filterChanged(275));
    statusFilter?.addEventListener('change', () => filterChanged(0));
    for (const button of sortButtons) {
      button.addEventListener('click', () => {
        if (!canView(kind)) return;
        const key = sortKeys.find(value => value === button.dataset.directorySort);
        if (!key) return;
        direction = key === sort ? (direction === 'asc' ? 'desc' : 'asc') : key === 'usage' ? 'desc' : 'asc';
        sort = key;
        offset = 0;
        trail = [];
        resetRows();
        void load(0, []);
      });
    }
    next.addEventListener('click', () => { if (nextOffset !== null) void load(nextOffset, [...trail, offset]); });
    prev.addEventListener('click', () => { if (trail.length) void load(trail[trail.length - 1], trail.slice(0, -1)); });
    retry.addEventListener('click', () => { void load(offset, trail); });
    loaders.set(kind, () => {
      if (!canView(kind)) { clear(); return; }
      // Users are preloaded at login and retained between tabs; admins stay page-scoped.
      if (kind === 'users' && (loadedOnce || pending)) return;
      clear();
      void load(0, []);
    });
  }
  return {
    loadPasarGuardDirectory: (kind: Kind) => loaders.get(kind)?.(),
    clearPasarGuardDirectory: () => clearers.forEach((clear) => clear()),
  };
}
