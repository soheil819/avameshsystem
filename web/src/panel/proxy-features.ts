type ApiClient = (path: string, options?: RequestInit) => Promise<any>;
type Refresh = () => Promise<void>;

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}
function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type ProxyService = { active?: boolean; state?: string; ok?: boolean; result?: string };
type ProxyServiceContext = { inventoryError?: boolean; configuredCount?: number; pending?: boolean };

export function proxyServicePresentation(service: ProxyService | null, context: ProxyServiceContext = {}): { tone: 'up' | 'warn' | ''; label: string } {
  if (context.pending) return { tone: '', label: 'در حال دریافت وضعیت…' };
  if (service?.state === 'unreachable') return { tone: 'warn', label: 'دسترسی به سرور ممکن نشد' };
  if (service?.state === 'failed' || (service?.state === 'inactive' && service.result && service.result !== 'success')) {
    return { tone: 'warn', label: 'سرویس با خطا متوقف شده' };
  }
  if (context.inventoryError || service?.ok === false) return { tone: 'warn', label: 'وضعیت کامل در دسترس نیست' };
  if (service?.active) return { tone: 'up', label: 'فعال' };
  if (service?.state === 'inactive') {
    return context.configuredCount === 0
      ? { tone: '', label: 'خط یا فورواردی تنظیم نشده' }
      : { tone: 'warn', label: 'متوقف' };
  }
  return { tone: '', label: 'نامشخص' };
}

export function createProxyFeatures(api: ApiClient, refreshAll: Refresh): void {
  element<HTMLButtonElement>('#proxyLineRefresh')?.addEventListener('click', () => { void refreshAll(); });
  element<HTMLButtonElement>('#proxyForwardRefresh')?.addEventListener('click', () => { void refreshAll(); });
  element<HTMLSelectElement>('#proxyForwardServer')?.addEventListener('change', () => { void refreshAll(); });

  element<HTMLFormElement>('#proxyLineForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const id = String((form.elements.namedItem('id') as HTMLInputElement).value).trim();
    const link = String((form.elements.namedItem('link') as HTMLInputElement).value).trim();
    const button = element<HTMLButtonElement>('#proxyLineSubmit');
    const message = element<HTMLElement>('#proxyLineMessage');
    if (!link || !button || !message || button.dataset.readOnly === 'true') return;
    button.dataset.busy = 'true';
    button.disabled = true;
    (form.elements.namedItem('link') as HTMLInputElement).value = '';
    message.textContent = 'در حال اعتبارسنجی لینک و راه‌اندازی Xray مرکزی…';
    try {
      await api('/api/v1/proxy-lines', { method: 'POST', body: JSON.stringify({ action: 'create', id, link }) });
      form.reset();
      message.textContent = 'خط ساخته شد و Xray مرکزی فعال است.';
      await refreshAll();
    } catch (error) {
      message.textContent = messageFrom(error);
      await refreshAll();
    } finally { delete button.dataset.busy; button.disabled = button.dataset.readOnly === 'true'; }
  });

  element<HTMLElement>('#proxyLineRows')?.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLElement>('[data-proxy-line-delete]');
    if (!button) return;
    const id = button.dataset.proxyLineDelete || '';
    if (!window.confirm(`خط ${id} حذف شود؟`)) return;
    try {
      await api('/api/v1/proxy-lines', { method: 'POST', body: JSON.stringify({ action: 'delete', id }) });
      await refreshAll();
    } catch (error) { window.alert(messageFrom(error)); }
  });

  element<HTMLFormElement>('#proxyForwardForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const data = Object.fromEntries(new FormData(form));
    const payload = { ...data, action: 'create', listen_port: Number(data.listen_port), target_port: Number(data.target_port) };
    const button = element<HTMLButtonElement>('#proxyForwardSubmit');
    const message = element<HTMLElement>('#proxyForwardMessage');
    if (!button || !message || button.dataset.readOnly === 'true') return;
    button.dataset.busy = 'true';
    button.disabled = true;
    message.textContent = 'در حال اعتبارسنجی و اعمال Xray روی سرور شنود…';
    try {
      await api('/api/v1/proxy-forwards', { method: 'POST', body: JSON.stringify(payload) });
      form.reset();
      (form.elements.namedItem('listen_ip') as HTMLInputElement).value = '0.0.0.0';
      message.textContent = 'فوروارد ساخته و Xray روی سرور انتخابی راه‌اندازی شد.';
      await refreshAll();
    } catch (error) {
      message.textContent = messageFrom(error);
      await refreshAll();
    } finally { delete button.dataset.busy; button.disabled = button.dataset.readOnly === 'true'; }
  });

  for (const form of [element<HTMLFormElement>('#serverForm'), element<HTMLFormElement>('#serverEditForm')]) {
    const proxyServer = form?.elements.namedItem('proxy_server_id') as HTMLSelectElement | null;
    const proxyLine = form?.elements.namedItem('proxy_line_id') as HTMLSelectElement | null;
    if (!proxyServer || !proxyLine) continue;
    proxyServer.addEventListener('change', () => { if (proxyServer.value) proxyLine.value = ''; });
    proxyLine.addEventListener('change', () => { if (proxyLine.value) proxyServer.value = ''; });
  }

  element<HTMLElement>('#proxyForwardRows')?.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLElement>('[data-proxy-forward-delete]');
    if (!button) return;
    const id = button.dataset.proxyForwardDelete || '';
    const serverId = button.dataset.server || '';
    if (!window.confirm(`فوروارد ${id} حذف شود؟`)) return;
    try {
      await api('/api/v1/proxy-forwards', { method: 'POST', body: JSON.stringify({ action: 'delete', id, server_id: serverId }) });
      await refreshAll();
    } catch (error) { window.alert(messageFrom(error)); }
  });
}
