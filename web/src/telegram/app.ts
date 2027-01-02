import { requestJson } from '../shared/api';
import { escapeHtml } from '../shared/html';
import {
  createPreviewForwards,
  createPreviewPanelAccounts,
  createPreviewSnapshot,
  createPreviewUpdates,
} from './fixtures';
import { formatNumber, t } from './i18n';
import { listPanelAccounts } from "./panel-accounts";
import type {
  AuthResponse,
  Forward,
  NetworkSubTab,
  Snapshot,
  TelegramLocale,
  TelegramRole,
  TelegramState,
  TelegramTab,
  TelegramTheme,
  TelegramWebApp,
  UpdateStatus,
} from './types';
import { createTelegramViews } from './views';

const tg: TelegramWebApp | undefined = window.Telegram?.WebApp;
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let lastFocusedBeforeModal: HTMLElement | null = null;
function resolveInitialTheme(params: URLSearchParams): TelegramTheme {
  const fromQuery = params.get('theme');
  if (fromQuery === 'atlas' || fromQuery === 'neon') return fromQuery;
  try {
    const saved = window.localStorage.getItem('avamesh_tg_theme');
    if (saved === 'atlas' || saved === 'neon') return saved;
  } catch {
    // Ignore storage errors in restricted webviews.
  }
  if (tg?.colorScheme === 'light') return 'atlas';
  return 'neon';
}

function resolveInitialLocale(params: URLSearchParams): TelegramLocale {
  const fromQuery = params.get('lang');
  if (fromQuery === 'en' || fromQuery === 'fa') return fromQuery;
  try {
    const saved = window.localStorage.getItem('avamesh_tg_locale');
    if (saved === 'en' || saved === 'fa') return saved;
  } catch {
    // Ignore storage errors.
  }
  return 'fa';
}

const searchParams = new URLSearchParams(window.location.search);
const isPreviewMode =
  ['127.0.0.1', 'localhost'].includes(window.location.hostname) &&
  searchParams.get('preview') === '1';

const state: TelegramState = {
  role: 'viewer',
  user: '',
  preview: isPreviewMode,
  theme: resolveInitialTheme(searchParams),
  locale: resolveInitialLocale(searchParams),
  snapshot: { servers: [], statuses: [], tunnels: [], resources: [] },
  forwards: [],
  updates: null,
  panelAccounts: { status: 'idle', items: [], error: null },
  busy: false,
  tab: 'home',
  networkSubTab: 'servers',
  selectedTopologyId: null,
  lastUpdatedAt: null,
};

function api<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  if (isPreviewMode) return Promise.reject(new Error('Network requests are disabled in preview.'));
  return requestJson<T>(path, { credentials: 'include', ...options });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toast(text: string): void {
  const el = $('#toast');
  const span = el.querySelector('span');
  if (span) span.textContent = text;
  el.style.display = 'flex';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.style.display = 'none';
  }, 3000);
}

function confirmAction(text: string): Promise<boolean> {
  return tg?.showConfirm
    ? new Promise((resolve) => tg.showConfirm?.(text, resolve))
    : Promise.resolve(window.confirm(text));
}

function applyTelegramChrome(): void {
  const bg = state.theme === 'atlas' ? '#eeeee7' : '#0b1118';
  const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = bg;
  tg?.setHeaderColor?.(bg);
  tg?.setBackgroundColor?.(bg);

  const safeTop = (tg?.safeAreaInset?.top || 0) + (tg?.contentSafeAreaInset?.top || 0);
  const safeBottom = (tg?.safeAreaInset?.bottom || 0) + (tg?.contentSafeAreaInset?.bottom || 0);
  if (safeTop > 0) document.documentElement.style.setProperty('--tg-safe-top', `${safeTop}px`);
  if (safeBottom > 0) document.documentElement.style.setProperty('--tg-safe-bottom', `${safeBottom}px`);
}

function setTheme(theme: TelegramTheme): void {
  state.theme = theme;
  try {
    window.localStorage.setItem('avamesh_tg_theme', theme);
  } catch {
    // Ignore storage errors.
  }
  applyTelegramChrome();
  views.renderAll();
}

function setLocale(locale: TelegramLocale): void {
  state.locale = locale;
  try {
    window.localStorage.setItem('avamesh_tg_locale', locale);
  } catch {
    // Ignore storage errors.
  }
  views.renderAll();
}

function openModal(contentNode: HTMLElement | string, ariaLabel?: string): void {
  closeModal(false);
  lastFocusedBeforeModal = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const layer = $('#modalLayer');
  const modal = $('#modal');
  modal.replaceChildren();
  if (ariaLabel) modal.setAttribute('aria-label', ariaLabel);
  if (typeof contentNode === 'string') {
    modal.innerHTML = contentNode;
  } else {
    modal.append(contentNode);
  }
  layer.classList.add('open');
  layer.setAttribute('aria-hidden', 'false');
  const firstFocusable = modal.querySelector<HTMLElement>('button, input, select, textarea, [tabindex="0"]');
  firstFocusable?.focus();
}

function closeModal(restoreFocus = true): void {
  const layer = $('#modalLayer');
  const modal = $('#modal');
  layer.classList.remove('open');
  layer.setAttribute('aria-hidden', 'true');
  modal.replaceChildren();
  if (restoreFocus && lastFocusedBeforeModal && document.contains(lastFocusedBeforeModal)) {
    lastFocusedBeforeModal.focus();
  }
  lastFocusedBeforeModal = null;
}

async function loadPanelAccounts(): Promise<void> {
  if (state.role !== 'admin') {
    state.panelAccounts = { status: 'unavailable', items: [], error: null };
    return;
  }
  state.panelAccounts.status = 'loading';
  views.renderMore();
  const result = (isPreviewMode ? { available: true, items: createPreviewPanelAccounts(), error: null } : await listPanelAccounts(api));
  state.panelAccounts = result.available
    ? { status: 'ready', items: result.items, error: null }
    : { status: 'unavailable', items: [], error: result.error ?? null };
  views.renderMore();
}

const views = createTelegramViews(state);

function ensureTabDataLoaded(): void {
  if (state.tab === 'more' && state.role === 'admin' && state.panelAccounts.status === 'idle') {
    void loadPanelAccounts();
  }
}

function switchTab(tab: TelegramTab): void {
  state.tab = tab;
  views.syncNavigation();
  ensureTabDataLoaded();
  window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function switchNetworkSub(sub: NetworkSubTab): void {
  state.networkSubTab = sub;
  views.syncNavigation();
  if (sub === 'topology') views.renderTopologyView();
}

async function auth(): Promise<AuthResponse> {
  if (!tg?.initData) throw new Error(t(state.locale, 'boot.needTelegram'));
  const data = await api<AuthResponse>('/api/v1/telegram/miniapp/auth', {
    method: 'POST',
    body: JSON.stringify({ init_data: tg.initData }),
  });
  state.role = data.role;
  state.user = data.display_name || '';
  return data;
}

async function loadForwards(): Promise<void> {
  if (state.role !== 'admin') {
    state.forwards = [];
    return;
  }
  try {
    state.forwards = (await api<{ items?: Forward[] }>('/api/v1/forwards?server_id=local')).items || [];
  } catch {
    state.forwards = [];
  }
}

async function refresh(): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  const btn = $<HTMLButtonElement>('#refreshBtn');
  btn.disabled = true;
  try {
    if (isPreviewMode) {
      state.snapshot = createPreviewSnapshot();
      state.forwards = state.role === 'admin' ? createPreviewForwards() : [];
      state.updates = createPreviewUpdates();
      state.lastUpdatedAt = Date.now();
      ensureTabDataLoaded();
      views.renderAll();
      return;
    }

    state.snapshot = await api<Snapshot>('/api/v1/telegram/snapshot');
    state.lastUpdatedAt = Date.now();
    await loadForwards();
    if (state.role === 'admin') {
      try {
        state.updates = await api<UpdateStatus>('/api/v1/updates');
      } catch {
        // Updates endpoint is optional for non-central or offline states.
      }
    }
    ensureTabDataLoaded();
    views.renderAll();
    toast(state.locale === 'en' ? 'Network status refreshed' : 'وضعیت شبکه تازه شد');
  } catch (e) {
    toast(errorMessage(e));
  } finally {
    state.busy = false;
    btn.disabled = false;
  }
}

async function tunnelOperation(id: string, action: string): Promise<void> {
  if (state.role !== 'admin') {
    toast(state.locale === 'en' ? 'Admin role required' : 'این عملیات فقط برای مدیر مجاز است');
    return;
  }
  const opName =
    state.locale === 'en'
      ? action
      : action === 'restart' ? 'بازسازی' : action === 'start' ? 'شروع' : 'توقف';
  const ok = await confirmAction(
    state.locale === 'en' ? `Run ${opName} on tunnel ${id}?` : `${opName} تونل ${id} اجرا شود؟`,
  );
  if (!ok) return;
  if (isPreviewMode) {
    toast(state.locale === 'en' ? 'Preview mode: action simulated' : 'حالت پیش‌نمایش: عملیات شبیه‌سازی شد');
    return;
  }
  try {
    const servers = [...new Set((state.snapshot.tunnels || []).filter((x) => x.id === id).map((x) => x.server_id || 'local'))];
    if (action === 'restart') {
      await api('/api/v1/tunnels/' + encodeURIComponent(id) + '/restart', {
        method: 'POST',
        body: JSON.stringify({ servers }),
      });
    } else {
      await Promise.all(
        servers.map((server) =>
          api(
            server === 'local'
              ? `/api/v1/tunnels/${encodeURIComponent(id)}/${action}`
              : `/api/v1/servers/${encodeURIComponent(server)}/tunnels/${encodeURIComponent(id)}/${action}`,
            { method: 'POST', body: '{}' },
          ),
        ),
      );
    }
    toast(state.locale === 'en' ? 'Request submitted' : 'درخواست اجرا شد');
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}

async function checkUpdate(): Promise<void> {
  if (state.role !== 'admin') return;
  if (isPreviewMode) {
    toast(state.locale === 'en' ? 'Preview mode: version is up to date' : 'حالت پیش‌نمایش: نسخه به‌روز است');
    return;
  }
  try {
    await api('/api/v1/updates', { method: 'POST', body: JSON.stringify({ action: 'check' }) });
    toast(state.locale === 'en' ? 'Update check queued' : 'بررسی نسخه ثبت شد');
    setTimeout(() => void refresh(), 1200);
  } catch (e) {
    toast(errorMessage(e));
  }
}

async function applyUpdate(): Promise<void> {
  if (!state.updates?.latest_commit) return;
  const ok = await confirmAction(
    state.locale === 'en'
      ? `Install version ${state.updates.latest_version || 'latest'}? The panel will briefly restart.`
      : `نسخه ${state.updates.latest_version || 'جدید'} نصب شود؟ پنل هنگام به‌روزرسانی کوتاه راه‌اندازی مجدد می‌شود.`,
  );
  if (!ok || isPreviewMode) return;
  try {
    await api('/api/v1/updates', { method: 'POST', body: JSON.stringify({ action: 'apply' }) });
    toast(state.locale === 'en' ? 'Update installation requested' : 'درخواست نصب ثبت شد');
  } catch (e) {
    toast(errorMessage(e));
  }
}

function openServerModal(): void {
  if (state.role !== 'admin') {
    toast(state.locale === 'en' ? 'Admin role required' : 'افزودن سرور فقط برای مدیر مجاز است');
    return;
  }
  const loc = state.locale;
  openModal(
    `<div class="modal-head"><h3>${escapeHtml(t(loc, 'network.addServer'))}</h3><button type="button" class="action ghost" data-close>${escapeHtml(t(loc, 'action.close'))}</button></div>
    <form id="serverForm" class="form-grid">
      <div class="field"><label>${loc === 'en' ? 'Server ID' : 'شناسه'}</label><input name="id" dir="ltr" pattern="[a-z0-9][a-z0-9_-]{0,47}" required placeholder="edge-01"></div>
      <div class="field"><label>${loc === 'en' ? 'SSH User' : 'نام کاربری SSH'}</label><input name="user" dir="ltr" value="root" required></div>
      <div class="field full"><label>${loc === 'en' ? 'Host or IP' : 'آدرس یا IP'}</label><input name="host" dir="ltr" required placeholder="203.0.113.10"></div>
      <div class="field full"><label>${loc === 'en' ? 'One-time SSH Password' : 'گذرواژه‌ی SSH یک‌بار مصرف'}</label><input name="ssh_password" type="password" required></div>
      <div class="field"><label>${loc === 'en' ? 'Location' : 'موقعیت'}</label><select name="location"><option value="iran">${loc === 'en' ? 'Iran' : 'ایران'}</option><option value="abroad">${loc === 'en' ? 'Abroad' : 'خارج'}</option></select></div>
      <div class="field"><label>${loc === 'en' ? 'Install avameshsystem' : 'نصب avameshsystem'}</label><select name="install"><option value="yes">${loc === 'en' ? 'Yes' : 'بله'}</option><option value="no">${loc === 'en' ? 'Later' : 'بعداً'}</option></select></div>
      <div class="modal-foot field full"><button type="button" class="action ghost" data-close>${escapeHtml(t(loc, 'action.cancel'))}</button><button type="submit" class="action primary">${loc === 'en' ? 'Add & Connect' : 'ثبت و اتصال'}</button></div>
    </form>`,
    t(loc, 'network.addServer'),
  );
  const form = $<HTMLFormElement>('#serverForm');
  form.onsubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (isPreviewMode) {
      closeModal();
      toast(loc === 'en' ? 'Preview mode: server registration disabled' : 'حالت پیش‌نمایش: ثبت سرور واقعی غیرفعال است');
      return;
    }
    const f = new FormData(form);
    try {
      await api('/api/v1/servers', {
        method: 'POST',
        body: JSON.stringify({
          action: 'add',
          id: f.get('id'),
          host: f.get('host'),
          user: f.get('user'),
          ssh_password: f.get('ssh_password'),
          location: f.get('location'),
          install: f.get('install') === 'yes',
          auto_geoip: true,
        }),
      });
      closeModal();
      toast(loc === 'en' ? 'Server added' : 'سرور ثبت شد');
      await refresh();
    } catch (err) {
      toast(errorMessage(err));
    }
  };
}

async function serverTest(id: string): Promise<void> {
  if (isPreviewMode) {
    toast(state.locale === 'en' ? `Preview mode: ${id} reachable` : `حالت پیش‌نمایش: اتصال ${id} برقرار است`);
    return;
  }
  try {
    await api('/api/v1/servers/' + encodeURIComponent(id) + '/test', { method: 'POST', body: '{}' });
    toast(state.locale === 'en' ? 'Server connection verified' : 'اتصال سرور برقرار است');
  } catch (e) {
    toast(errorMessage(e));
  }
}

async function serverDelete(id: string): Promise<void> {
  const ok = await confirmAction(
    state.locale === 'en'
      ? `Delete server ${id}? This action cannot be undone.`
      : `سرور ${id} حذف شود؟ این کار قابل بازگشت نیست.`,
  );
  if (!ok || isPreviewMode) return;
  try {
    await api('/api/v1/servers', { method: 'POST', body: JSON.stringify({ action: 'delete', id }) });
    toast(state.locale === 'en' ? 'Server deleted' : 'سرور حذف شد');
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}

function openForwardModal(): void {
  if (state.role !== 'admin') {
    toast(state.locale === 'en' ? 'Admin role required' : 'مدیریت فورواردر فقط برای مدیر مجاز است');
    return;
  }
  const loc = state.locale;
  const tunnels = (state.snapshot.tunnels || []).filter((x) => (x.server_id || 'local') === 'local');
  openModal(
    `<div class="modal-head"><h3>${escapeHtml(t(loc, 'network.addForward'))}</h3><button type="button" class="action ghost" data-close>${escapeHtml(t(loc, 'action.close'))}</button></div>
    <form id="forwardForm" class="form-grid">
      <div class="field"><label>${loc === 'en' ? 'Rule ID' : 'شناسه قانون'}</label><input name="id" dir="ltr" pattern="[a-z0-9][a-z0-9_-]{0,47}" required placeholder="main-web"></div>
      <div class="field"><label>${loc === 'en' ? 'Listen IP' : 'IP شنود'}</label><input name="listen_ip" dir="ltr" value="0.0.0.0" required></div>
      <div class="field"><label>${loc === 'en' ? 'Listen Port' : 'پورت ورودی'}</label><input name="listen_port" dir="ltr" type="number" min="1" max="65535" required></div>
      <div class="field"><label>${loc === 'en' ? 'Target Port' : 'پورت مقصد'}</label><input name="backend_port" dir="ltr" type="number" min="1" max="65535" required></div>
      <div class="field"><label>${loc === 'en' ? 'Algorithm' : 'الگوریتم'}</label><select name="algorithm"><option value="leastconn">Least connections</option><option value="roundrobin">Round robin</option><option value="source">Source</option><option value="consistent">Consistent hash</option><option value="random">Random</option><option value="first">Failover</option></select></div>
      <div class="field"><label>${loc === 'en' ? 'Tunnel Route' : 'مسیر تونلی'}</label><select name="tunnel_id" required>${tunnels.map((x) => `<option value="${escapeHtml(x.id)}">${escapeHtml(x.id)}</option>`).join('')}</select></div>
      <div class="modal-foot field full"><button type="button" class="action ghost" data-close>${escapeHtml(t(loc, 'action.cancel'))}</button><button type="submit" class="action primary">${loc === 'en' ? 'Create Rule' : 'ساخت قانون'}</button></div>
    </form>`,
    t(loc, 'network.addForward'),
  );
  const form = $<HTMLFormElement>('#forwardForm');
  form.onsubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (isPreviewMode) {
      closeModal();
      toast(loc === 'en' ? 'Preview mode: forward mutation disabled' : 'حالت پیش‌نمایش: ساخت قانون واقعی غیرفعال است');
      return;
    }
    const f = new FormData(form);
    try {
      await api('/api/v1/forwards', {
        method: 'POST',
        body: JSON.stringify({
          action: 'create',
          server_id: 'local',
          id: f.get('id'),
          listen_ip: f.get('listen_ip'),
          listen_port: Number(f.get('listen_port')),
          backend_port: Number(f.get('backend_port')),
          algorithm: f.get('algorithm'),
          backends: [{ tunnel_id: f.get('tunnel_id'), weight: 1, role: 'primary' }],
          proxy_protocol: 'none',
          check_send_proxy: false,
          shutdown_sessions: false,
        }),
      });
      closeModal();
      toast(loc === 'en' ? 'Forward rule created' : 'قانون ساخته شد');
      await refresh();
    } catch (err) {
      toast(errorMessage(err));
    }
  };
}

async function forwardToggle(id: string, enabled: string | undefined): Promise<void> {
  if (isPreviewMode) {
    const item = state.forwards.find((f) => f.id === id);
    if (item) item.enabled = Boolean(Number(enabled));
    views.renderResourcesAndForwards();
    return;
  }
  try {
    await api('/api/v1/forwards', {
      method: 'POST',
      body: JSON.stringify({ action: 'set-enabled', server_id: 'local', id, enabled: Boolean(Number(enabled)) }),
    });
    toast(state.locale === 'en' ? 'Rule state updated' : 'وضعیت قانون تغییر کرد');
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}

async function forwardDelete(id: string): Promise<void> {
  const ok = await confirmAction(
    state.locale === 'en' ? `Delete forward rule ${id}?` : `قانون ${id} حذف شود؟`,
  );
  if (!ok || isPreviewMode) return;
  try {
    await api('/api/v1/forwards', { method: 'POST', body: JSON.stringify({ action: 'delete', server_id: 'local', id }) });
    toast(state.locale === 'en' ? 'Rule deleted' : 'قانون حذف شد');
    await refresh();
  } catch (e) {
    toast(errorMessage(e));
  }
}

// Event delegation
document.addEventListener('click', (e: MouseEvent) => {
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;

  const navTarget = target.closest<HTMLElement>('[data-nav-target]');
  if (navTarget?.dataset.navTarget) {
    const [tab, sub] = navTarget.dataset.navTarget.split(':');
    if (tab === 'network' && sub) state.networkSubTab = sub as NetworkSubTab;
    switchTab(tab as TelegramTab);
    return;
  }

  const tabBtn = target.closest<HTMLElement>('[data-tab]');
  if (tabBtn?.dataset.tab) {
    switchTab(tabBtn.dataset.tab as TelegramTab);
    return;
  }

  const netSub = target.closest<HTMLElement>('[data-network-sub]');
  if (netSub?.dataset.networkSub) {
    switchNetworkSub(netSub.dataset.networkSub as NetworkSubTab);
    return;
  }

  const topoSelect = target.closest<HTMLElement>('[data-topo-select]');
  if (topoSelect?.dataset.topoSelect) {
    state.selectedTopologyId =
      state.selectedTopologyId === topoSelect.dataset.topoSelect ? null : topoSelect.dataset.topoSelect;
    views.renderTopologyView();
    return;
  }

  const themeBtn = target.closest<HTMLElement>('[data-set-theme]');
  if (themeBtn?.dataset.setTheme === 'atlas' || themeBtn?.dataset.setTheme === 'neon') {
    setTheme(themeBtn.dataset.setTheme);
    return;
  }

  const locBtn = target.closest<HTMLElement>('[data-set-locale]');
  if (locBtn?.dataset.setLocale === 'fa' || locBtn?.dataset.setLocale === 'en') {
    setLocale(locBtn.dataset.setLocale);
    return;
  }

  if (target.closest('[data-close]')) {
    closeModal();
    return;
  }

  const op = target.closest<HTMLElement>('[data-op]');
  if (op) {
    void tunnelOperation(op.dataset.tunnel || '', op.dataset.op || '');
    return;
  }
  const st = target.closest<HTMLElement>('[data-server-test]');
  if (st) {
    void serverTest(st.dataset.serverTest || '');
    return;
  }
  const sd = target.closest<HTMLElement>('[data-server-delete]');
  if (sd) {
    void serverDelete(sd.dataset.serverDelete || '');
    return;
  }
  const ft = target.closest<HTMLElement>('[data-forward-toggle]');
  if (ft) {
    void forwardToggle(ft.dataset.forwardToggle || '', ft.dataset.enabled);
    return;
  }
  const fd = target.closest<HTMLElement>('[data-forward-delete]');
  if (fd) {
    void forwardDelete(fd.dataset.forwardDelete || '');
  }
});

document.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.key === 'Escape' && $('#modalLayer').classList.contains('open')) {
    closeModal();
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element) {
    const topo = e.target.closest<HTMLElement>('[data-topo-select]');
    if (topo?.dataset.topoSelect) {
      e.preventDefault();
      state.selectedTopologyId =
        state.selectedTopologyId === topo.dataset.topoSelect ? null : topo.dataset.topoSelect;
      views.renderTopologyView();
    }
  }
});

$('#refreshBtn').onclick = () => void refresh();
$('#langToggleBtn').onclick = () => setLocale(state.locale === 'fa' ? 'en' : 'fa');
$('#themeToggleBtn').onclick = () => setTheme(state.theme === 'atlas' ? 'neon' : 'atlas');
$('#addServerBtn').onclick = openServerModal;
$('#addForwardBtn').onclick = openForwardModal;
$('#checkUpdateBtn').onclick = () => void checkUpdate();
$('#applyUpdateBtn').onclick = () => void applyUpdate();

$('#modalLayer').onclick = (e: MouseEvent) => {
  if (e.target === e.currentTarget) closeModal();
};

async function boot(): Promise<void> {
  applyTelegramChrome();
  views.renderAll();

  if (isPreviewMode) {
    const roleParam = searchParams.get('role');
    state.role = (roleParam === 'viewer' ? 'viewer' : 'admin') as TelegramRole;
    state.user = state.locale === 'en' ? 'Preview Admin' : 'مدیر پیش‌نمایش';

    const tabParam = searchParams.get('tab') as TelegramTab | null;
    if (tabParam && ['home', 'network', 'more'].includes(tabParam)) {
      state.tab = tabParam;
    }
    const subParam = searchParams.get('sub');
    if (subParam && ['servers', 'tunnels', 'topology', 'resources'].includes(subParam)) {
      state.networkSubTab = subParam as NetworkSubTab;
    }
    await refresh();
    $('#boot').hidden = true;
    $('#app').hidden = false;
    $('#bottomNav').hidden = false;
    return;
  }

  try {
    if (tg) {
      tg.ready();
      tg.expand();
      applyTelegramChrome();
      tg.onEvent?.('themeChanged', applyTelegramChrome);
    }
    await auth();
    await refresh();
    $('#boot').hidden = true;
    $('#app').hidden = false;
    $('#bottomNav').hidden = false;
  } catch (e) {
    $('#bootText').textContent = errorMessage(e);
    const spinner = document.querySelector<HTMLElement>('.spinner');
    if (spinner) spinner.style.display = 'none';
  }
}

void boot();
