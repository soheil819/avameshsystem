import { requestJson } from '../shared/api';
import { escapeHtml } from '../shared/html';
import {
  createPreviewForwards,
  createPreviewServiceAdapter,
  createPreviewSnapshot,
  createPreviewUpdates,
} from './fixtures';
import { formatNumber, formatToman, t } from './i18n';
import { formatMmdExpiryTarget, paintLocalQr } from './presenters';
import {
  createTelegramServiceAdapter,
  decodeJpegReceiptBase64,
  type TelegramServiceAdapter,
} from './service-adapter';
import type {
  AuthResponse,
  BillingProvider,
  BillingRequestRow,
  DirectoryViewState,
  Forward,
  MmdUser,
  NetworkSubTab,
  PasarGuardAdmin,
  PasarGuardSortKey,
  PasarGuardUser,
  ServicesSubTab,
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
let activeReceiptUrl = '';
let activeModalAbort: AbortController | null = null;

function createEmptyDirectory<T>(): DirectoryViewState<T> {
  return {
    status: 'idle',
    items: [],
    offset: 0,
    trail: [],
    nextOffset: null,
    total: null,
    stale: false,
    syncedAt: null,
    syncProblem: null,
    configured: true,
    error: null,
    search: '',
    statusFilter: 'all',
    sort: 'username',
    direction: 'asc',
  };
}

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
  capabilities: { ok: false, directory: false, billing: false, loaded: false, error: null },
  pgUsers: createEmptyDirectory<PasarGuardUser>(),
  pgAdmins: createEmptyDirectory<PasarGuardAdmin>(),
  mmdUsers: createEmptyDirectory<MmdUser>(),
  billing: {
    pasarguard: { status: 'idle', requests: [], error: null, search: '', statusFilter: 'all' },
    mmd: { status: 'idle', requests: [], error: null, search: '', statusFilter: 'all' },
  },
  panelAccounts: { status: 'idle', items: [], error: null },
  busy: false,
  tab: 'home',
  networkSubTab: 'servers',
  servicesSubTab: 'pg-users',
  billingProvider: 'pasarguard',
  selectedTopologyId: null,
  lastUpdatedAt: null,
};

function api<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  if (isPreviewMode) return Promise.reject(new Error('Network requests are disabled in preview.'));
  return requestJson<T>(path, { credentials: 'include', ...options });
}

const previewCapsParam = searchParams.get('caps');
const previewCapsMode: 'all' | 'dir' | 'none' =
  previewCapsParam === 'none' || previewCapsParam === 'dir' ? previewCapsParam : 'all';

const serviceAdapter: TelegramServiceAdapter = isPreviewMode
  ? createPreviewServiceAdapter(previewCapsMode)
  : createTelegramServiceAdapter(api);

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
  activeModalAbort?.abort();
  activeModalAbort = null;
  if (activeReceiptUrl) {
    URL.revokeObjectURL(activeReceiptUrl);
    activeReceiptUrl = '';
  }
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

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function openSubscriptionModal(_provider: BillingProvider, username: string, safeUrl: string): void {
  const loc = state.locale;
  const wrap = document.createElement('div');
  wrap.className = 'modal-stack';

  const head = document.createElement('div');
  head.className = 'modal-head';
  const title = document.createElement('h3');
  title.textContent = `${t(loc, 'services.user.subTitle')} · ${username}`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'action ghost';
  closeBtn.textContent = t(loc, 'action.close');
  closeBtn.onclick = () => closeModal();
  head.append(title, closeBtn);

  const hint = document.createElement('p');
  hint.className = 'item-sub';
  hint.textContent = t(loc, 'services.user.subHint');

  const canvas = document.createElement('canvas');
  canvas.className = 'qr-canvas';
  paintLocalQr(safeUrl, canvas);

  const input = document.createElement('input');
  input.type = 'text';
  input.readOnly = true;
  input.dir = 'ltr';
  input.className = 'link-field';
  input.value = safeUrl;
  input.onclick = () => input.select();

  const status = document.createElement('p');
  status.className = 'item-sub';
  status.setAttribute('role', 'status');

  const actions = document.createElement('div');
  actions.className = 'modal-foot';

  const dlBtn = document.createElement('button');
  dlBtn.type = 'button';
  dlBtn.className = 'action';
  dlBtn.textContent = t(loc, 'action.downloadQr');
  dlBtn.onclick = () => {
    const a = document.createElement('a');
    a.download = `ava-sub-${username.replace(/[^a-zA-Z0-9_-]/g, '') || 'qr'}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  };

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'action primary';
  copyBtn.textContent = t(loc, 'action.copy');
  copyBtn.onclick = async () => {
    const ok = await copyText(safeUrl);
    status.textContent = ok ? t(loc, 'action.copied') : t(loc, 'action.copyFailed');
  };

  actions.append(dlBtn, copyBtn);
  wrap.append(head, hint, canvas, input, status, actions);
  openModal(wrap, title.textContent);
}

function openBillingReviewModal(provider: BillingProvider, row: BillingRequestRow): void {
  const loc = state.locale;
  const wrap = document.createElement('div');
  wrap.className = 'modal-stack';

  const head = document.createElement('div');
  head.className = 'modal-head';
  const title = document.createElement('h3');
  title.textContent = t(loc, 'billing.modalTitle');
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'action ghost';
  closeBtn.textContent = t(loc, 'action.close');
  closeBtn.onclick = () => closeModal();
  head.append(title, closeBtn);

  const summary = document.createElement('p');
  summary.className = 'item-sub';
  summary.textContent =
    `${row.username} · ${formatNumber(loc, row.days)} ${loc === 'en' ? 'days' : 'روز'} · ${formatNumber(loc, row.gb)} GB · ${formatToman(loc, row.total_toman)}` +
    (typeof row.charge_toman === 'number' ? ` · ${t(loc, 'billing.walletCharge')} ${formatToman(loc, row.charge_toman)}` : '');

  const status = document.createElement('p');
  status.className = 'item-sub';
  status.setAttribute('role', 'status');

  const img = document.createElement('img');
  img.className = 'receipt-img';
  img.alt = loc === 'en' ? 'Payment receipt' : 'تصویر رسید پرداخت';
  img.hidden = true;

  wrap.append(head, summary);

  // MMD manual confirmation plan (review / applying)
  const canManual =
    provider === 'mmd' &&
    (row.status === 'review' || row.status === 'applying') &&
    Boolean(row.manual_plan);
  let manualBtn: HTMLButtonElement | null = null;
  if (canManual && row.manual_plan) {
    const planBox = document.createElement('div');
    planBox.className = 'notice';
    const planTitle = document.createElement('strong');
    planTitle.textContent = t(loc, 'billing.manualTargetTitle');
    planBox.append(planTitle);
    if (typeof row.manual_plan.expiry_after_ms === 'number') {
      const p = document.createElement('p');
      p.textContent = formatMmdExpiryTarget(row.manual_plan.expiry_after_ms, loc);
      planBox.append(p);
    }
    if (typeof row.manual_plan.quota_after_bytes === 'number') {
      const gbVal = row.manual_plan.quota_after_bytes / 1_073_741_824;
      const p = document.createElement('p');
      p.textContent =
        loc === 'en'
          ? `Expected quota: ${formatNumber(loc, gbVal, { maximumFractionDigits: 2 })} GB`
          : `حجم کل مورد انتظار: ${formatNumber(loc, gbVal, { maximumFractionDigits: 2 })} گیگابایت`;
      planBox.append(p);
    }
    const planHint = document.createElement('p');
    planHint.className = 'item-sub';
    planHint.textContent = t(loc, 'billing.manualTargetHint');
    planBox.append(planHint);
    wrap.append(planBox);
  }

  wrap.append(status, img);

  let busy = false;
  let receiptLoaded = !row.receipt && row.total_toman === 0;
  let approveBtn: HTMLButtonElement | null = null;
  let rejectToggleBtn: HTMLButtonElement | null = null;
  let rejectSubmitBtn: HTMLButtonElement | null = null;

  const syncButtons = () => {
    closeBtn.disabled = busy;
    if (approveBtn) approveBtn.disabled = busy || (!receiptLoaded && row.total_toman !== 0);
    if (rejectToggleBtn) rejectToggleBtn.disabled = busy;
    if (rejectSubmitBtn) rejectSubmitBtn.disabled = busy;
    if (manualBtn) manualBtn.disabled = busy;
  };

  const actions = document.createElement('div');
  actions.className = 'action-bar';
  const mainActions = document.createElement('div');
  mainActions.className = 'action-bar-main';
  const dangerActions = document.createElement('div');
  dangerActions.className = 'action-bar-danger';

  if (canManual) {
    manualBtn = document.createElement('button');
    manualBtn.type = 'button';
    manualBtn.className = 'action primary';
    manualBtn.textContent = t(loc, 'billing.confirmManualBtn');
    manualBtn.onclick = async () => {
      if (busy) return;
      const msg =
        loc === 'en'
          ? 'Have you verified these final values directly in the MMD panel?'
          : 'آیا مقدارهای نهایی را در خود پنل MMD بررسی کرده‌ای؟';
      if (!(await confirmAction(msg))) return;
      busy = true;
      syncButtons();
      try {
        await serviceAdapter.postMmdBilling({ action: 'confirm_manual', id: row.id });
        closeModal();
        toast(t(loc, 'billing.manualConfirmedToast'));
        await loadBilling(provider);
      } catch (err) {
        status.textContent = errorMessage(err);
      } finally {
        busy = false;
        syncButtons();
      }
    };
    mainActions.append(manualBtn);
  }

  const rejectForm = document.createElement('form');
  rejectForm.className = 'reject-form';
  rejectForm.hidden = true;

  if (row.status === 'pending') {
    approveBtn = document.createElement('button');
    approveBtn.type = 'button';
    approveBtn.className = 'action primary';
    approveBtn.textContent = t(loc, 'billing.approveBtn');
    approveBtn.onclick = async () => {
      if (busy || (!receiptLoaded && row.total_toman !== 0)) return;
      const question =
        row.total_toman === 0
          ? (loc === 'en' ? 'Apply this free renewal?' : 'تمدید رایگان برای کاربر اعمال شود؟')
          : (loc === 'en'
              ? `Have you independently verified the transfer of ${formatToman(loc, row.total_toman)}?`
              : `واریز ${formatToman(loc, row.total_toman)} را جداگانه بررسی کردی؟ با تأیید، تمدید اعمال می‌شود.`);
      if (!(await confirmAction(question))) return;
      busy = true;
      syncButtons();
      try {
        if (provider === 'pasarguard') {
          await serviceAdapter.postPasarGuardBilling({ action: 'billing_accept', id: row.id });
        } else {
          await serviceAdapter.postMmdBilling({ action: 'approve', id: row.id });
        }
        closeModal();
        toast(t(loc, 'billing.approvedToast'));
        await loadBilling(provider);
      } catch (err) {
        status.textContent = errorMessage(err);
      } finally {
        busy = false;
        syncButtons();
      }
    };
    mainActions.append(approveBtn);

    rejectToggleBtn = document.createElement('button');
    rejectToggleBtn.type = 'button';
    rejectToggleBtn.className = 'action danger';
    rejectToggleBtn.textContent = t(loc, 'billing.rejectToggleBtn');
    rejectToggleBtn.onclick = () => {
      rejectForm.hidden = !rejectForm.hidden;
      if (!rejectForm.hidden) rejectForm.querySelector('textarea')?.focus();
    };
    dangerActions.append(rejectToggleBtn);

    const field = document.createElement('div');
    field.className = 'field';
    const label = document.createElement('label');
    label.textContent = t(loc, 'billing.rejectReasonLabel');
    const textarea = document.createElement('textarea');
    textarea.rows = 3;
    textarea.maxLength = 500;
    textarea.required = true;
    textarea.placeholder = t(loc, 'billing.rejectReasonPlaceholder');
    field.append(label, textarea);

    rejectSubmitBtn = document.createElement('button');
    rejectSubmitBtn.type = 'submit';
    rejectSubmitBtn.className = 'action danger';
    rejectSubmitBtn.textContent = t(loc, 'billing.rejectSubmitBtn');

    rejectForm.append(field, rejectSubmitBtn);
    rejectForm.onsubmit = async (ev) => {
      ev.preventDefault();
      if (busy) return;
      const reason = textarea.value.trim();
      if (!reason) {
        textarea.focus();
        return;
      }
      const confirmMsg =
        loc === 'en'
          ? `Reject request for ${row.username} and send this reason?`
          : `درخواست ${row.username} رد و این دلیل ثبت شود؟`;
      if (!(await confirmAction(confirmMsg))) return;
      busy = true;
      syncButtons();
      try {
        if (provider === 'pasarguard') {
          await serviceAdapter.postPasarGuardBilling({ action: 'billing_reject', id: row.id, reason });
        } else {
          await serviceAdapter.postMmdBilling({ action: 'reject', id: row.id, reason });
        }
        closeModal();
        toast(t(loc, 'billing.rejectedToast'));
        await loadBilling(provider);
      } catch (err) {
        status.textContent = errorMessage(err);
      } finally {
        busy = false;
        syncButtons();
      }
    };
  }

  if (mainActions.childElementCount || dangerActions.childElementCount) {
    actions.append(mainActions);
    if (dangerActions.childElementCount) actions.append(dangerActions);
    wrap.append(actions);
  }
  if (row.status === 'pending') wrap.append(rejectForm);

  openModal(wrap, title.textContent);
  syncButtons();

  if (!row.receipt) {
    status.textContent = row.total_toman === 0 ? t(loc, 'billing.freeInvoice') : t(loc, 'billing.noReceipt');
    return;
  }

  status.textContent = t(loc, 'billing.loadingReceipt');
  const controller = new AbortController();
  activeModalAbort = controller;
  const fetchPromise =
    provider === 'pasarguard'
      ? serviceAdapter.postPasarGuardBilling<{ image?: string }>({ action: 'billing_receipt', id: row.id }, controller.signal)
      : serviceAdapter.postMmdBilling<{ image?: string }>({ action: 'receipt', id: row.id }, controller.signal);

  void fetchPromise
    .then(async (res) => {
      if (controller.signal.aborted) return;
      const blob = decodeJpegReceiptBase64(res?.image);
      activeReceiptUrl = URL.createObjectURL(blob);
      img.src = activeReceiptUrl;
      await img.decode();
      if (controller.signal.aborted) return;
      img.hidden = false;
      receiptLoaded = true;
      status.textContent = t(loc, 'billing.receiptHint');
      syncButtons();
    })
    .catch((err) => {
      if (!controller.signal.aborted) {
        status.textContent = errorMessage(err);
      }
    });
}

async function loadCapabilities(): Promise<void> {
  state.capabilities = await serviceAdapter.getCapabilities();
  views.renderAll();
}

async function loadPasarGuardUsers(offset = 0, trail: number[] = []): Promise<void> {
  if (!state.capabilities.directory) return;
  const dir = state.pgUsers;
  dir.status = 'loading';
  dir.error = null;
  views.renderServices();
  try {
    const res = await serviceAdapter.getPasarGuardUsers({
      offset,
      sort: dir.sort,
      direction: dir.direction,
    });
    dir.offset = offset;
    dir.trail = trail;
    dir.status = res.state;
    dir.items = Array.isArray(res.items) ? res.items : [];
    dir.nextOffset = res.next_offset ?? null;
    dir.total = typeof res.total === 'number' ? res.total : dir.items.length;
    dir.stale = res.stale === true;
    dir.syncedAt = res.synced_at ?? null;
  } catch (err) {
    dir.status = 'error';
    dir.error = errorMessage(err);
  }
  views.renderServices();
}

async function loadPasarGuardAdmins(offset = 0, trail: number[] = []): Promise<void> {
  if (!state.capabilities.directory) return;
  const dir = state.pgAdmins;
  dir.status = 'loading';
  dir.error = null;
  views.renderServices();
  try {
    const res = await serviceAdapter.getPasarGuardAdmins({ offset });
    dir.offset = offset;
    dir.trail = trail;
    dir.status = res.state;
    dir.items = Array.isArray(res.items) ? res.items : [];
    dir.nextOffset = res.next_offset ?? null;
    dir.total = typeof res.total === 'number' ? res.total : dir.items.length;
    dir.syncedAt = res.synced_at ?? null;
  } catch (err) {
    dir.status = 'error';
    dir.error = errorMessage(err);
  }
  views.renderServices();
}

async function loadMmdUsers(offset = 0, trail: number[] = []): Promise<void> {
  if (!state.capabilities.directory) return;
  const dir = state.mmdUsers;
  dir.status = 'loading';
  dir.error = null;
  views.renderServices();
  try {
    const res = await serviceAdapter.getMmdUsers({ offset });
    dir.offset = offset;
    dir.trail = trail;
    dir.configured = res.configured === true;
    dir.status = res.configured ? 'connected' : 'unconfigured';
    dir.items = Array.isArray(res.users) ? res.users : [];
    dir.nextOffset = res.next_offset ?? null;
    dir.syncedAt = res.checked_at ?? null;
    dir.syncProblem = res.stale === true ? 'unavailable' : (res.sync_problem ?? null);
  } catch (err) {
    dir.status = 'error';
    dir.error = errorMessage(err);
  }
  views.renderServices();
}

async function loadBilling(provider: BillingProvider): Promise<void> {
  if (state.role !== 'admin' || !state.capabilities.billing) return;
  const bucket = state.billing[provider];
  bucket.status = 'loading';
  bucket.error = null;
  views.renderBilling();
  try {
    const res = await serviceAdapter.getBillingQueue(provider);
    bucket.requests = res.requests;
    bucket.status = 'ready';
  } catch (err) {
    bucket.status = 'error';
    bucket.error = errorMessage(err);
  }
  views.renderAll();
}

async function loadPanelAccounts(): Promise<void> {
  if (state.role !== 'admin') {
    state.panelAccounts = { status: 'unavailable', items: [], error: null };
    return;
  }
  state.panelAccounts.status = 'loading';
  views.renderMore();
  const result = await serviceAdapter.listPanelAccounts();
  state.panelAccounts = result.available
    ? { status: 'ready', items: result.items, error: null }
    : { status: 'unavailable', items: [], error: result.error ?? null };
  views.renderMore();
}

const views = createTelegramViews(state, {
  onOpenSubscription: openSubscriptionModal,
  onCopySubscription: async (url) => {
    const ok = await copyText(url);
    toast(t(state.locale, ok ? 'action.copied' : 'action.copyFailed'));
  },
  onOpenBillingReview: openBillingReviewModal,
  onSortPasarGuard: (key) => {
    const dir = state.pgUsers;
    dir.direction = dir.sort === key ? (dir.direction === 'asc' ? 'desc' : 'asc') : key === 'usage' ? 'desc' : 'asc';
    dir.sort = key;
    void loadPasarGuardUsers(0, []);
  },
  onDirectoryPage: (kind, dirAction) => {
    if (kind === 'pg-users') {
      const d = state.pgUsers;
      if (dirAction === 'next' && d.nextOffset !== null) void loadPasarGuardUsers(d.nextOffset, [...d.trail, d.offset]);
      else if (dirAction === 'prev' && d.trail.length) void loadPasarGuardUsers(d.trail[d.trail.length - 1], d.trail.slice(0, -1));
      else void loadPasarGuardUsers(d.offset, d.trail);
    } else if (kind === 'pg-admins') {
      const d = state.pgAdmins;
      if (dirAction === 'next' && d.nextOffset !== null) void loadPasarGuardAdmins(d.nextOffset, [...d.trail, d.offset]);
      else if (dirAction === 'prev' && d.trail.length) void loadPasarGuardAdmins(d.trail[d.trail.length - 1], d.trail.slice(0, -1));
      else void loadPasarGuardAdmins(d.offset, d.trail);
    } else {
      const d = state.mmdUsers;
      if (dirAction === 'next' && d.nextOffset !== null) void loadMmdUsers(d.nextOffset, [...d.trail, d.offset]);
      else if (dirAction === 'prev' && d.trail.length) void loadMmdUsers(d.trail[d.trail.length - 1], d.trail.slice(0, -1));
      else void loadMmdUsers(d.offset, d.trail);
    }
  },
  onRetryCapabilities: () => {
    void loadCapabilities().then(() => ensureTabDataLoaded());
  },
  onRefreshBilling: () => {
    void loadBilling(state.billingProvider);
  },
});

function ensureTabDataLoaded(): void {
  if (state.tab === 'services' && state.capabilities.directory) {
    if (state.servicesSubTab === 'pg-users' && state.pgUsers.status === 'idle') void loadPasarGuardUsers(0, []);
    if (state.servicesSubTab === 'mmd-users' && state.mmdUsers.status === 'idle') void loadMmdUsers(0, []);
    if (state.servicesSubTab === 'pg-admins' && state.pgAdmins.status === 'idle') void loadPasarGuardAdmins(0, []);
  }
  if (state.tab === 'billing' && state.role === 'admin' && state.capabilities.billing) {
    if (state.billing[state.billingProvider].status === 'idle') {
      void loadBilling(state.billingProvider);
    }
  }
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

function switchServicesSub(sub: ServicesSubTab): void {
  state.servicesSubTab = sub;
  views.syncNavigation();
  views.renderServices();
  ensureTabDataLoaded();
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
      await loadCapabilities();
      if (state.capabilities.billing && state.role === 'admin') {
        await Promise.all([loadBilling('pasarguard'), loadBilling('mmd')]);
      }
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
    await loadCapabilities();
    if (state.role === 'admin' && state.capabilities.billing) {
      await Promise.all([loadBilling('pasarguard'), loadBilling('mmd')]);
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
    if (tab === 'services' && sub) state.servicesSubTab = sub as ServicesSubTab;
    if (tab === 'billing' && (sub === 'pasarguard' || sub === 'mmd')) state.billingProvider = sub;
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

  const srvSub = target.closest<HTMLElement>('[data-services-sub]');
  if (srvSub?.dataset.servicesSub) {
    switchServicesSub(srvSub.dataset.servicesSub as ServicesSubTab);
    return;
  }

  const billProv = target.closest<HTMLElement>('[data-billing-provider]');
  if (billProv?.dataset.billingProvider) {
    state.billingProvider = billProv.dataset.billingProvider as BillingProvider;
    views.renderBilling();
    ensureTabDataLoaded();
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
$('#billingRefreshBtn').onclick = () => void loadBilling(state.billingProvider);

$('#modalLayer').onclick = (e: MouseEvent) => {
  if (e.target === e.currentTarget) closeModal();
};

$<HTMLInputElement>('#pgUsersSearch').oninput = (e) => {
  state.pgUsers.search = (e.currentTarget as HTMLInputElement).value;
  views.renderServices();
};
$<HTMLSelectElement>('#pgUsersStatusFilter').onchange = (e) => {
  state.pgUsers.statusFilter = (e.currentTarget as HTMLSelectElement).value;
  views.renderServices();
};
$<HTMLInputElement>('#mmdUsersSearch').oninput = (e) => {
  state.mmdUsers.search = (e.currentTarget as HTMLInputElement).value;
  views.renderServices();
};
$<HTMLSelectElement>('#mmdUsersStatusFilter').onchange = (e) => {
  state.mmdUsers.statusFilter = (e.currentTarget as HTMLSelectElement).value;
  views.renderServices();
};
$<HTMLInputElement>('#billingSearch').oninput = (e) => {
  state.billing[state.billingProvider].search = (e.currentTarget as HTMLInputElement).value;
  views.renderBilling();
};
$<HTMLSelectElement>('#billingStatusFilter').onchange = (e) => {
  state.billing[state.billingProvider].statusFilter = (e.currentTarget as HTMLSelectElement).value;
  views.renderBilling();
};

async function boot(): Promise<void> {
  applyTelegramChrome();
  views.renderAll();

  if (isPreviewMode) {
    const roleParam = searchParams.get('role');
    state.role = (roleParam === 'viewer' ? 'viewer' : 'admin') as TelegramRole;
    state.user = state.locale === 'en' ? 'Preview Admin' : 'مدیر پیش‌نمایش';

    const tabParam = searchParams.get('tab') as TelegramTab | null;
    if (tabParam && ['home', 'network', 'services', 'billing', 'more'].includes(tabParam)) {
      state.tab = tabParam;
    }
    const subParam = searchParams.get('sub');
    if (subParam && ['servers', 'tunnels', 'topology', 'resources'].includes(subParam)) {
      state.networkSubTab = subParam as NetworkSubTab;
    }
    if (subParam && ['pg-users', 'mmd-users', 'pg-admins'].includes(subParam)) {
      state.servicesSubTab = subParam as ServicesSubTab;
    }
    if (subParam === 'pasarguard' || subParam === 'mmd') {
      state.billingProvider = subParam;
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
