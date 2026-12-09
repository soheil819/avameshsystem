export type DirectoryUser = {
  username: string; status: string | null; operator?: string | null; id?: number;
  used_bytes?: number; limit_bytes?: number; total_bytes?: number;
  expires_at?: string; last_activity?: string;
};

const labels = {
  en: { active: 'Active', disabled: 'Disabled', limited: 'Limited', expired: 'Expired', on_hold: 'On Hold', unknown: 'Unknown',
    by: 'Created by', total: 'Total', infinity: 'Unlimited', expires: 'Expires in', activity: 'Recent traffic',
    noActivity: 'No recent traffic reported', usage: 'Traffic usage', copy: 'Copy username', copied: 'Username copied', copyFailed: 'Could not copy username',
    link: 'Manage Ava subscription', details: 'More actions', expiry: 'Expiration' },
  fa: { active: 'فعال', disabled: 'غیرفعال', limited: 'سقف مصرف', expired: 'منقضی', on_hold: 'در انتظار', unknown: 'نامشخص',
    by: 'ساخته‌شده توسط', total: 'مصرف کل', infinity: 'نامحدود', expires: 'تا انقضا:', activity: 'ترافیک اخیر',
    noActivity: 'ترافیک اخیری گزارش نشده', usage: 'مصرف ترافیک', copy: 'کپی نام کاربری', copied: 'نام کاربری کپی شد', copyFailed: 'کپی نام کاربری ناموفق بود',
    link: 'مدیریت ساب Ava', details: 'گزینه‌های بیشتر', expiry: 'تاریخ انقضا' },
};
const paths = {
  link: 'M10 13a5 5 0 0 0 7.5 0l3-3a5 5 0 0 0-7-7l-1.7 1.7 M14 11a5 5 0 0 0-7.5 0l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  copy: 'M9 9h12v12H9z M15 5V3H3v12h2',
  details: 'M12 5h.01 M12 12h.01 M12 19h.01',
  active: 'M3 9a14 14 0 0 1 18 0 M6 13a9 9 0 0 1 12 0 M9 17a4 4 0 0 1 6 0 M12 20h.01',
  clock: 'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0 M12 6v6l4 2',
} as const;

function element<K extends keyof HTMLElementTagNameMap>(kind: K, name: string, value?: string) {
  const node = document.createElement(kind);
  if (name) node.className = name;
  if (value !== undefined) node.textContent = value;
  return node;
}
function icon(name: keyof typeof paths) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
function action(name: 'copy' | 'link', label: string, handler: () => void) {
  const button = element('button', 'ava-user-action');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(icon(name));
  button.addEventListener('click', handler);
  return button;
}
function num(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
export function directoryUsage(used: unknown, limit: unknown) {
  return num(used) && num(limit) && limit > 0 ? Math.min(100, used / limit * 100) : null;
}
function bytes(value: unknown, locale: string) {
  if (!num(value)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let amount = value, unit = 0;
  while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit++; }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(amount) + ' ' + units[unit];
}
export function createDirectoryUserRow(item: DirectoryUser, openLinks: (username: string) => void,
  notice: (text: string) => void, now = Date.now()) {
  const lang = document.documentElement.lang.startsWith('en') ? 'en' : 'fa';
  const t = labels[lang];
  const locale = lang === 'en' ? 'en' : 'fa-IR';
  const row = element('li', 'ava-user-row');
  const activity = Date.parse(item.last_activity ?? '');
  const recent = activity <= now && now - activity <= 120_000;
  const dot = element('span', 'ava-user-dot' + (recent ? ' is-recent' : ''));
  dot.setAttribute('role', 'img');
  dot.setAttribute('aria-label', recent ? t.activity : t.noActivity);
  dot.title = recent ? t.activity : t.noActivity;
  const identity = element('div', 'ava-user-identity');
  const title = element('div', 'ava-user-title');
  title.append(element('bdi', 'ava-user-name', item.username));
  if (num(item.id) && item.id > 0) title.append(element('bdi', 'ava-user-id', '#' + item.id));
  identity.append(title);
  if (item.operator) {
    const owner = element('div', 'ava-user-owner');
    owner.append(t.by + ' ', element('bdi', '', item.operator));
    identity.append(owner);
  }
  const status = element('div', 'ava-user-state');
  const state = (['active','disabled','limited','expired','on_hold'] as const).find(v => v === item.status) ?? 'unknown';
  const badge = element('span', 'ava-user-badge is-' + state);
  if (state === 'active' || state === 'on_hold') badge.append(icon(state === 'active' ? 'active' : 'clock'));
  badge.append(t[state]);
  status.append(badge);
  const expiry = Date.parse(item.expires_at ?? '');
  if (Number.isFinite(expiry) && state !== 'on_hold') {
    const days = Math.ceil((expiry - now) / 86_400_000);
    const expiryText = days > 0
      ? t.expires + ' ' + new Intl.NumberFormat(locale, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(days)
      : t.expired;
    const time = element('time', 'ava-user-expiry', expiryText);
    time.dateTime = new Date(expiry).toISOString();
    time.title = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(expiry);
    if (expiry > now || state !== 'expired') status.append(time);
  }
  const traffic = element('div', 'ava-user-traffic');
  const progress = element('progress', 'ava-user-meter');
  const percent = directoryUsage(item.used_bytes, item.limit_bytes);
  progress.max = 100;
  progress.value = percent ?? 0;
  progress.setAttribute('aria-label', t.usage + ': ' + item.username);
  if (percent === null) progress.setAttribute('aria-hidden', 'true');
  const totals = element('div', 'ava-user-totals');
  const usage = element('span', 'ava-user-usage');
  usage.dir = 'ltr';
  usage.append(element('bdi', '', bytes(item.used_bytes, locale)), ' / ',
    item.limit_bytes === 0 ? t.infinity : element('bdi', '', bytes(item.limit_bytes, locale)));
  const lifetime = element('span', 'ava-user-lifetime');
  lifetime.append(t.total + ': ', element('bdi', '', bytes(item.total_bytes, locale)));
  totals.append(usage, lifetime);
  traffic.append(progress, totals);
  const tools = element('div', 'ava-user-tools');
  tools.append(action('link', t.link, () => openLinks(item.username)), action('copy', t.copy, () => {
    const clipboard = navigator.clipboard;
    if (!clipboard) { notice(t.copyFailed); return; }
    void clipboard.writeText(item.username).then(() => notice(t.copied), () => notice(t.copyFailed));
  }));
  const more = element('details', 'ava-user-more');
  const summary = element('summary', 'ava-user-action');
  summary.title = t.details;
  summary.setAttribute('aria-label', t.details);
  summary.append(icon('details'));
  const info = element('div', 'ava-user-popover');
  info.append(element('bdi', 'ava-user-name', item.username),
    element('span', '', recent ? t.activity : t.noActivity));
  if (Number.isFinite(expiry)) {
    info.append(element('span', '', t.expiry + ': ' + new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(expiry)));
  }
  more.append(summary, info);
  tools.append(more);
  row.append(dot, identity, status, traffic, tools);
  return row;
}
