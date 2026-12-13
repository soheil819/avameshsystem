import { escapeHtml } from '../shared/html';
import { ApiNetworkError } from '../shared/api';
import type { TunnelRecord } from './forward-model';

type Server = {
  id: string;
  name?: string;
  host: string;
  user: string;
  location?: string;
  auto_geoip?: boolean;
  proxy_server_id?: string;
  proxy_line_id?: string;
  host_rewrite?: { state: string; phase?: string; old_host: string; new_host: string; error?: string; attempts?: number } | null;
};
type ServerStatus = {
  id: string;
  app_version?: string;
  reachable?: boolean;
  tunnels?: TunnelRecord[];
  telegram_resources_enabled?: boolean;
  telegram_resource_metrics?: string[];
};
type ProxyLine = { runtime_only?: boolean; private_ready?: boolean; id: string; protocol: string; address: string; port: number };
type ServerState = { role: string; servers: Server[]; serverStatus: ServerStatus[]; tunnels: TunnelRecord[]; proxyLines: ProxyLine[] };
type ApiClient = (path: string, options?: RequestInit) => Promise<any>;
type Dependencies = {
  state: ServerState;
  api: ApiClient;
  refreshAll: () => Promise<void>;
  runPanelUpdate: () => Promise<void>;
  runServerUpdate: (id: string, button: HTMLButtonElement) => Promise<void>;
  showServerUpdateDialog: (data: { title: string; subtitle: string; body: string; details?: string }) => void;
  openResourceReportDialog: (id: string) => void;
};

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}
function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createServerManagement({ state, api, refreshAll, runPanelUpdate, runServerUpdate, showServerUpdateDialog, openResourceReportDialog }: Dependencies) {
  async function detectGeoIp(host: string, select: HTMLSelectElement, hint: HTMLElement): Promise<void> {
    const form = select.form;
    const automatic = form?.elements.namedItem('auto_geoip') as HTMLInputElement | null;
    const normalizedHost = host.trim();
    if (!normalizedHost || !automatic?.checked) return;
    hint.textContent = 'در حال بررسی GeoIP…';
    try {
      const result = await api('/api/v1/servers', { method: 'POST', body: JSON.stringify({ action: 'geoip', host: normalizedHost }) }) as { location: string; country_name?: string; country_code?: string };
      select.value = result.location;
      hint.textContent = `موقعیت تشخیص‌داده‌شده: ${result.country_name || ''} · ${result.country_code || ''} · ${result.location === 'iran' ? 'ایران' : 'خارج از ایران'}`;
    } catch (error) { hint.textContent = `GeoIP انجام نشد: ${messageFrom(error)} · موقعیت را دستی انتخاب کن.`; }
  }

  const serverHost = element<HTMLInputElement>('#serverHost');
  const serverForm = element<HTMLFormElement>('#serverForm');
  const serverGeoHint = element<HTMLElement>('#serverGeoipHint');
  serverHost?.addEventListener('change', () => {
    const location = serverForm?.elements.namedItem('location') as HTMLSelectElement | null;
    if (location && serverGeoHint) void detectGeoIp(serverHost.value, location, serverGeoHint);
  });
  const editHost = element<HTMLInputElement>('#serverEditHost');
  const editForm = element<HTMLFormElement>('#serverEditForm');
  const editGeoHint = element<HTMLElement>('#serverEditGeoipHint');
  editHost?.addEventListener('change', () => {
    const location = editForm?.elements.namedItem('location') as HTMLSelectElement | null;
    if (location && editGeoHint) void detectGeoIp(editHost.value, location, editGeoHint);
  });
  const serverAutoGeo = element<HTMLInputElement>('#serverForm [name=auto_geoip]');
  serverAutoGeo?.addEventListener('change', () => {
    const location = serverForm?.elements.namedItem('location') as HTMLSelectElement | null;
    if (serverAutoGeo.checked && serverHost && location && serverGeoHint) void detectGeoIp(serverHost.value, location, serverGeoHint);
  });
  const editAutoGeo = element<HTMLInputElement>('#serverEditForm [name=auto_geoip]');
  editAutoGeo?.addEventListener('change', () => {
    const location = editForm?.elements.namedItem('location') as HTMLSelectElement | null;
    if (editAutoGeo.checked && editHost && location && editGeoHint) void detectGeoIp(editHost.value, location, editGeoHint);
  });

  function openServerEdit(id: string): void {
    const server = state.servers.find((item) => item.id === id);
    const form = element<HTMLFormElement>('#serverEditForm');
    const dialog = element<HTMLDialogElement>('#serverEditDialog');
    if (!server || !form || !dialog) return;
    const setValue = (name: string, value: string): void => {
      const field = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
      if (field) field.value = value;
    };
    setValue('id', id);
    setValue('id_view', id);
    setValue('host', server.host);
    setValue('user', server.user);
    setValue('location', server.location || 'abroad');
    (form.elements.namedItem('auto_geoip') as HTMLInputElement).checked = Boolean(server.auto_geoip ?? true);
    (form.elements.namedItem('ssh_password') as HTMLInputElement).value = '';
    if (editGeoHint) editGeoHint.textContent = 'با تغییر IP، موقعیت از GeoIP دوباره تشخیص داده می‌شود؛ در صورت خطا این انتخاب حفظ می‌شود.';
    const proxies = form.elements.namedItem('proxy_server_id') as HTMLSelectElement;
    proxies.innerHTML = '<option value="">بدون پروکسی</option>' + state.servers.filter((item) => item.id !== id).map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.id)} · ${escapeHtml(item.host)}</option>`).join('');
    proxies.value = server.proxy_server_id || '';
    const lines = form.elements.namedItem('proxy_line_id') as HTMLSelectElement;
    lines.innerHTML = '<option value="">بدون خط پروکسی</option>' + state.proxyLines.filter((line) => !line.runtime_only && line.private_ready !== false).map((line) => `<option value="${escapeHtml(line.id)}">${escapeHtml(line.id)} · ${escapeHtml(line.protocol)} · ${escapeHtml(line.address)}:${escapeHtml(line.port)}</option>`).join('');
    lines.value = server.proxy_line_id || '';
    const message = element<HTMLElement>('#serverEditMessage');
    if (message) message.textContent = '';
    dialog.showModal();
  }

  function closeServerEdit(): void {
    const form = element<HTMLFormElement>('#serverEditForm');
    const dialog = element<HTMLDialogElement>('#serverEditDialog');
    if (form) (form.elements.namedItem('ssh_password') as HTMLInputElement).value = '';
    dialog?.close();
  }
  element<HTMLButtonElement>('#serverEditClose')?.addEventListener('click', closeServerEdit);
  element<HTMLButtonElement>('#serverEditCancel')?.addEventListener('click', closeServerEdit);

  editForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fields = new FormData(form);
    const id = String(fields.get('id') || '');
    const old = state.servers.find((item) => item.id === id);
    const host = String(fields.get('host') || '').trim();
    const user = String(fields.get('user') || '').trim();
    const location = String(fields.get('location') || 'abroad');
    const autoGeoIp = (form.elements.namedItem('auto_geoip') as HTMLInputElement).checked;
    const proxyServerId = String(fields.get('proxy_server_id') || '');
    const proxyLineId = String(fields.get('proxy_line_id') || '');
    const password = String(fields.get('ssh_password') || '');
    const button = element<HTMLButtonElement>('#serverEditSubmit');
    const message = element<HTMLElement>('#serverEditMessage');
    if (!button || !message) return;
    const status = state.serverStatus.find((item) => item.id === id);
    const tunnelCount = new Set([
      ...state.tunnels.filter((tunnel) => String(tunnel.server_id || 'local') === id).map((tunnel) => tunnel.id),
      ...(status?.tunnels || []).map((tunnel) => tunnel.id),
    ]).size;
    if (old && host !== old.host && tunnelCount && !window.confirm(`IP سرور عوض می‌شود؛ تنظیمات ${tunnelCount} تونل مرتبط در هر دو سمت اعمال و endpointهایشان restart می‌شوند. ادامه می‌دهی؟`)) return;
    const connectionChanged = Boolean(old && (host !== old.host || user !== old.user || proxyServerId !== (old.proxy_server_id || '') || proxyLineId !== (old.proxy_line_id || '') || password));
    button.disabled = true;
    message.textContent = connectionChanged ? 'در حال بررسی SSH و اعمال تغییر اتصال…' : 'در حال ذخیرهٔ موقعیت سرور برای نقشه…';
    const request = api('/api/v1/servers', { method: 'POST', body: JSON.stringify({ action: 'update-connection', id, host, user, location, auto_geoip: autoGeoIp, proxy_server_id: proxyServerId, proxy_line_id: proxyLineId, ssh_password: password }) });
    (form.elements.namedItem('ssh_password') as HTMLInputElement).value = '';
    try {
      const result = await request as { geoip?: { country_name?: string; country_code?: string }; geoip_error?: string; updated_tunnels?: number; restarted_endpoints?: number; rewrite_state?: string; error?: string };
      const geo = result.geoip ? ` GeoIP: ${result.geoip.country_name || ''} · ${result.geoip.country_code || ''}.` : result.geoip_error ? ` GeoIP تشخیص نداد: ${result.geoip_error}` : '';
      if (result.rewrite_state === 'pending') {
        message.textContent = `IP جدید ذخیره شد، اما بازنویسی تونل/فوروارد/Mesh کامل نشد و وضعیت سرویس تأیید نشده است. خطا: ${result.error || 'نامشخص'} · از ردیف سرور «تلاش دوباره» را بزن.${geo}`;
        await refreshAll();
        return;
      }
      message.textContent = `اتصال ذخیره شد. ${result.updated_tunnels || 0} تونل به‌روزرسانی و ${result.restarted_endpoints || 0} سمت راه‌اندازی مجدد شد.${geo}`;
      await refreshAll();
      setTimeout(() => { if (element<HTMLDialogElement>('#serverEditDialog')?.open) closeServerEdit(); }, 1200);
    } catch (error) { message.textContent = messageFrom(error); await refreshAll(); }
    finally { button.disabled = false; }
  });

  const trustForm = element<HTMLFormElement>('#serverMeshTrustForm');
  const trustFile = element<HTMLInputElement>('#serverMeshTrustFile');
  const trustReview = element<HTMLButtonElement>('#serverMeshTrustReview');
  const trustCommit = element<HTMLButtonElement>('#serverMeshTrustCommit');
  const trustStatus = element<HTMLElement>('#serverMeshTrustStatus');
  const trustRows = element<HTMLElement>('#serverMeshTrustRows');
  let trustTicket = '';
  let trustBusy = false;
  const trustPost = (body: object) => api('/api/v1/mesh/wg-consent-trustfile', {
    method: 'POST', body: JSON.stringify(body),
  });
  const trustLabels: Record<string, string> = {
    known: 'از قبل معتبر', matched: 'آمادهٔ تطبیق', missing: 'کلید نود یا واسطه در فایل پیدا نشد',
  };

  function clearTrustReview() {
    trustTicket = '';
    if (trustCommit) trustCommit.hidden = true;
    trustRows?.replaceChildren();
  }
  trustFile?.addEventListener('change', clearTrustReview);
  trustForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.role !== 'admin' || trustBusy || !trustFile || !trustCommit || !trustStatus || !trustReview || !trustRows) return;
    clearTrustReview();
    const file = trustFile.files?.[0];
    if (!file || file.size < 1 || file.size > 32768) {
      trustStatus.textContent = 'یک فایل known_hosts تا ۳۲ کیلوبایت انتخاب کن.';
      return;
    }
    trustBusy = trustReview.disabled = trustFile.disabled = true;
    try {
      const knownHosts = await file.text();
      if (/-----BEGIN [^\r\n]*PRIVATE KEY-----/.test(knownHosts)) {
        throw new Error('این فایل کلید خصوصی است؛ هیچ چیزی ارسال نشد.');
      }
      const result = await trustPost({ known_hosts: knownHosts }) as {
        nodes: {id:string; host:string; state:string}[]; ticket?: string;
      };
      for (const node of result.nodes) {
        const item = document.createElement('li');
        item.textContent = node.id + ' · ' + (trustLabels[node.state] || 'وضعیت نامشخص');
        trustRows.append(item);
      }
      trustTicket = result.ticket || '';
      trustCommit.hidden = !trustTicket;
      trustStatus.textContent = trustTicket ? 'فهرست را بررسی کن. ثبت فقط بعد از تطبیق زندهٔ کلیدها انجام می‌شود.'
        : result.nodes.every(n => n.state === 'known') ? 'هویت همهٔ نودها از قبل ثبت شده است.' : 'کلید جدید قابل تطبیق پیدا نشد.';
    } catch (error) {
      trustStatus.textContent = messageFrom(error);
    } finally {
      trustBusy = trustReview.disabled = trustFile.disabled = false;
      trustFile.value = '';
    }
  });
  trustCommit?.addEventListener('click', async () => {
    if (state.role !== 'admin' || trustBusy || !trustTicket || !trustStatus || !trustReview || !trustFile) return;
    const ticket = trustTicket;
    trustTicket = '';
    trustCommit.hidden = true;
    trustBusy = trustReview.disabled = trustFile.disabled = true;
    trustStatus.textContent = 'در حال تطبیق زندهٔ کلید نودها و واسطه‌های ثبت‌شده…';
    try {
      const result = await trustPost({ ticket, confirm: true }) as { registered: number; remaining: number };
      trustRows?.replaceChildren();
      trustStatus.textContent = result.registered + ' هویت ثبت شد. ' + (result.remaining
        ? result.remaining + ' نود هنوز کلید معتبر ندارد.' : 'هویت همهٔ نودها آماده است؛ Mesh تغییری نکرد.');
    } catch (error) {
      trustStatus.textContent = messageFrom(error);
    } finally {
      trustBusy = trustReview.disabled = trustFile.disabled = false;
    }
  });

  const installPanel = element<HTMLInputElement>('#serverForm [name=install]');
  const registerSubmit = element<HTMLButtonElement>('#serverRegisterSubmit');
  function renderRegisterAction(): void {
    if (registerSubmit) registerSubmit.textContent = installPanel?.checked ? 'ثبت سرور و نصب / به‌روزرسانی پنل' : 'فقط ثبت سرور';
  }
  installPanel?.addEventListener('change', renderRegisterAction);
  renderRegisterAction();

  serverForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fields = new FormData(form);
    const data: Record<string, FormDataEntryValue | string | boolean> = Object.fromEntries(fields);
    const identityFile = fields.get('identity_file');
    delete data.identity_file;
    if (identityFile instanceof File && identityFile.size) {
      data.identity_key = await identityFile.text();
      (form.elements.namedItem('identity_file') as HTMLInputElement).value = '';
    }
    data.action = 'add';
    const shouldInstall = (form.elements.namedItem('install') as HTMLInputElement).checked;
    data.install = shouldInstall;
    data.auto_geoip = (form.elements.namedItem('auto_geoip') as HTMLInputElement).checked;
    const password = form.elements.namedItem('ssh_password') as HTMLInputElement;
    const message = element<HTMLElement>('#serverMessage');
    if (!message) return;
    message.textContent = shouldInstall ? 'در حال ثبت سرور و نصب پنل از طریق SSH…' : 'در حال ثبت سرور…';
    const payload = JSON.stringify(data);
    password.value = '';
    try {
      const result = await api('/api/v1/servers', { method: 'POST', body: payload }) as { geoip?: { country_name?: string; country_code?: string }; geoip_error?: string };
      const geo = result.geoip ? ` موقعیت با GeoIP: ${result.geoip.country_name || ''} · ${result.geoip.country_code || ''}.` : result.geoip_error ? ` GeoIP در دسترس نبود؛ موقعیت انتخابی حفظ شد (${result.geoip_error}).` : '';
      form.reset();
      (form.elements.namedItem('user') as HTMLInputElement).value = 'root';
      renderRegisterAction();
      message.textContent = `${shouldInstall ? 'سرور ثبت شد و نصب / به‌روزرسانی پنل انجام شد.' : 'سرور ثبت شد؛ پنل نصب یا به‌روزرسانی نشد.'}${geo}`;
      await refreshAll();
    } catch (error) { message.textContent = messageFrom(error); await refreshAll(); }
  });

  element<HTMLElement>('#serverRows')?.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-panel-action="update"]')) { await runPanelUpdate(); return; }
    const report = target.closest<HTMLElement>('[data-resource-config]');
    if (report) { openResourceReportDialog(report.dataset.resourceConfig || ''); return; }
    const button = target.closest<HTMLButtonElement>('[data-server-action]');
    if (!button) return;
    const id = button.dataset.id || '';
    const action = button.dataset.serverAction || '';
    if (action === 'edit') { openServerEdit(id); return; }
    if (action === 'delete' && !window.confirm(`سرور ${id} از فهرست حذف شود؟`)) return;
    if (action === 'install') { await runServerUpdate(id, button); return; }
    button.disabled = true;
    try {
      if (action === 'host-rewrite-retry') {
        const result = await api(`/api/v1/servers/${encodeURIComponent(id)}/host-rewrite/retry`, { method: 'POST', body: '{}' }) as { rewrite_state?: string; error?: string };
        if (result.rewrite_state === 'pending') window.alert(`بازنویسی هنوز معوق است و IP ثبت‌شده حفظ شده است. خطا: ${result.error || 'نامشخص'}`);
      }
      if (action === 'ipsec-preflight') {
        const result = await api(`/api/v1/servers/${encodeURIComponent(id)}/ipsec-preflight`, { method: 'POST', body: '{}' }) as { ok?: boolean; output?: string; mode?: string; ike_runtime_ready?: boolean };
        const safe = result.ok === true;
        const panelOnly = safe && result.mode === 'isolated-mmd';
        showServerUpdateDialog({
          title: panelOnly ? 'آپدیت فقط پنل مجاز است' : safe ? 'تداخلی در بررسی IPsec دیده نشد' : 'تداخل IPsec پیدا شد',
          subtitle: id,
          body: panelOnly
            ? result.ike_runtime_ready
              ? 'آپدیت به MMD دست نمی‌زند. strongSwan جداگانهٔ آوا آماده است؛ سلامت تونل در این بررسی تأیید نمی‌شود.'
              : 'آپدیت به MMD دست نمی‌زند. ساخت تونل جدید IKEv2 تا آماده‌شدن strongSwan جداگانهٔ آوا غیرفعال می‌ماند.'
            : safe ? 'مسیر کتابخانه‌ها و پورت‌های IKE بررسی شدند. این بررسی فقط خواندنی است و سلامت تونل را تأیید نمی‌کند.'
            : 'آوامش برای جلوگیری از قطع VPN موجود، نصب و به‌روزرسانی اسلیو را متوقف می‌کند. هیچ سرویسی تغییر نکرد.',
          details: result.output,
        });
        return;
      }
      if (action === 'delete') {
        const result = await api('/api/v1/servers', { method: 'POST', body: JSON.stringify({ action: 'delete', id }) });
        if (Array.isArray(result?.detached_proxy_servers) && result.detached_proxy_servers.length) {
          window.alert(`سرور حذف شد. مسیر SSH این سرورها مستقیم شد:\n${result.detached_proxy_servers.join('\n')}`);
        }
        if (Array.isArray(result?.cleanup_warnings) && result.cleanup_warnings.length) {
          window.alert(`سرور حذف شد؛ پاک‌سازی چند سرویس کامل نشد:\n${result.cleanup_warnings.join('\n')}`);
        }
      } else if (action !== 'host-rewrite-retry') {
        await api(`/api/v1/servers/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: '{}' });
        showServerUpdateDialog({ title: 'اتصال SSH برقرار است', subtitle: id, body: 'دسترسی SSH سرور تأیید شد.' });
      }
      await refreshAll();
    } catch (error) {
      if (action === 'host-rewrite-retry' && error instanceof ApiNetworkError) {
        let refreshed = false;
        try { await refreshAll(); refreshed = true; } catch { /* The manual status refresh remains available. */ }
        window.alert(`پاسخ سرور به درخواست بازنویسی نرسید؛ ممکن است عملیات کامل شده باشد یا هنوز در حال اجرا باشد. ${refreshed ? 'وضعیت سرور تازه شد؛ اگر بازنویسی هنوز معوق باشد، دکمهٔ تلاش دوباره باقی می‌ماند.' : 'تازه‌سازی وضعیت هم انجام نشد؛ از «بررسی وضعیت‌ها» استفاده کن.'} ارسال دوباره امن است و در سمت سرور هم‌زمان اجرا نمی‌شود.`);
      } else {
        window.alert(messageFrom(error));
      }
    }
    finally { button.disabled = false; }
  });
  element<HTMLButtonElement>('#serverRefresh')?.addEventListener('click', () => { void refreshAll(); });

  return { openServerEdit, closeServerEdit, detectGeoIp };
}
