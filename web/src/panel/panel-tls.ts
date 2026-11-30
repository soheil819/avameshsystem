import { escapeHtml } from '../shared/html';

type PanelTlsStatus = {
  domain?: string;
  email?: string;
  port?: number;
  state?: string;
  require_https?: boolean;
  certificate_expires?: string;
  message?: string;
};
type ApiClient = (path: string, options?: RequestInit) => Promise<any>;

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}

export function createPanelTlsSettings(api: ApiClient) {
  function renderLinks(data: PanelTlsStatus): void {
    const domain = String(data.domain || '');
    const port = Number(data.port) || 8765;
    const links = element<HTMLElement>('#panelTlsLinks');
    if (!links) return;
    links.hidden = !domain;
    if (!domain) return;
    const safeDomain = escapeHtml(domain);
    links.hidden = false;
    links.innerHTML = `HTTP: <a href="http://${safeDomain}:${port}/">http://${safeDomain}:${port}</a> &nbsp; HTTPS: <a href="https://${safeDomain}:${port}/">https://${safeDomain}:${port}</a><br><small>هر دو نشانی روی یک پورت هستند؛ HTTP بدون اجبار به HTTPS فعال می‌ماند.</small>`;
  }

  function render(data: PanelTlsStatus): void {
    const pill = element<HTMLElement>('#panelTlsState');
    const form = element<HTMLFormElement>('#panelTlsForm');
    const message = element<HTMLElement>('#panelTlsMessage');
    const progress = element<HTMLElement>('#panelTlsProgress');
    const progressText = element<HTMLElement>('#panelTlsProgressText');
    const policy = element<HTMLElement>('#panelTlsPolicy');
    if (policy && typeof data.require_https === 'boolean') {
      policy.textContent = data.require_https
        ? 'برای اتصال مستقیم از شبکه، HTTPS اجباری است.'
        : 'HTTPS اختیاری است. اتصال HTTP رمزنگاری نمی‌شود؛ فقط در شبکهٔ مورد اعتماد استفاده کن.';
    }
    if (!pill || !form || !message || !progress || !progressText) return;
    const domain = form.elements.namedItem('domain') as HTMLInputElement;
    const email = form.elements.namedItem('email') as HTMLInputElement;
    const port = form.elements.namedItem('port') as HTMLInputElement;
    if (data.domain) domain.value = data.domain;
    if (data.email) email.value = data.email;
    if (data.port) port.value = String(data.port);

    if (data.state === 'ready') {
      pill.className = 'pill up';
      pill.textContent = `HTTPS فعال · ${data.certificate_expires || ''}`;
      message.textContent = data.message || 'گواهی نصب و تمدید خودکار فعال است.';
      progress.hidden = true;
      renderLinks(data);
    } else if (data.state === 'working') {
      pill.className = 'pill warn';
      pill.textContent = 'در حال راه‌اندازی HTTPS';
      progress.hidden = false;
      progressText.textContent = data.message || 'در حال صدور گواهی…';
    } else if (data.state === 'error') {
      pill.className = 'pill down';
      pill.textContent = 'راه‌اندازی ناموفق';
      progress.hidden = true;
      message.textContent = data.message || 'صدور گواهی ناموفق بود.';
    } else {
      pill.className = 'pill up';
      pill.textContent = 'HTTPS فعال · گواهی دامنه تنظیم نشده';
      message.textContent = 'HTTPS با گواهی خودامضا فعال است؛ برای حذف هشدار مرورگر، گواهی معتبر دامنه نصب کن.';
      progress.hidden = true;
      port.value = String(data.port || 8765);
    }
  }

  async function loadPanelTls(): Promise<void> {
    try { render(await api('/api/v1/settings/panel-tls') as PanelTlsStatus); }
    catch {
      const pill = element<HTMLElement>('#panelTlsState');
      const message = element<HTMLElement>('#panelTlsMessage');
      if (pill) { pill.className = 'pill down'; pill.textContent = 'وضعیت در دسترس نیست'; }
      if (message) message.textContent = 'وضعیت TLS در دسترس نیست.';
    }
  }

  async function waitUntilComplete(): Promise<void> {
    for (let index = 0; index < 240; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      try {
        const data = await api('/api/v1/settings/panel-tls') as PanelTlsStatus;
        render(data);
        const button = element<HTMLButtonElement>('#panelTlsSubmit');
        const message = element<HTMLElement>('#panelTlsMessage');
        if (data.state === 'ready') {
          if (button) { button.disabled = false; button.textContent = 'ذخیره و تمدید گواهی'; }
          return;
        }
        if (data.state === 'error' || data.state === 'unconfigured') {
          if (button) { button.disabled = false; button.textContent = 'تلاش دوباره'; }
          if (data.state === 'unconfigured' && message) message.textContent = 'درخواست ثبت شد، اما سرویس صدور گواهی شروع نشد. وضعیت سرور را بازخوانی کن.';
          return;
        }
      } catch {
        const progressText = element<HTMLElement>('#panelTlsProgressText');
        if (progressText) progressText.textContent = 'سرویس پنل در حال انتقال به پورت انتخابی است؛ برای اتصال دوباره از پیوندهای بالا استفاده کن.';
      }
    }
    const button = element<HTMLButtonElement>('#panelTlsSubmit');
    const message = element<HTMLElement>('#panelTlsMessage');
    if (button) button.disabled = false;
    if (message) message.textContent = 'عملیات هنوز در حال اجراست؛ چند لحظهٔ دیگر وضعیت را بازخوانی کن.';
  }

  element<HTMLFormElement>('#panelTlsForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fields = new FormData(form);
    const button = element<HTMLButtonElement>('#panelTlsSubmit');
    const message = element<HTMLElement>('#panelTlsMessage');
    const progress = element<HTMLElement>('#panelTlsProgress');
    const progressText = element<HTMLElement>('#panelTlsProgressText');
    const links = element<HTMLElement>('#panelTlsLinks');
    if (!button || !message || !progress || !progressText || !links) return;
    const body = {
      domain: String(fields.get('domain') || '').trim(),
      email: String(fields.get('email') || '').trim(),
      port: Number(fields.get('port')),
    };
    button.disabled = true;
    button.textContent = 'در حال شروع…';
    message.textContent = 'درخواست به سرویس پس‌زمینه فرستاده می‌شود…';
    progress.hidden = false;
    progressText.textContent = 'در حال آماده‌سازی صدور گواهی…';
    links.hidden = true;
    try {
      const queued = await api('/api/v1/settings/panel-tls', { method: 'POST', body: JSON.stringify(body) }) as PanelTlsStatus;
      render(queued);
      button.textContent = 'در حال صدور گواهی…';
      await waitUntilComplete();
    } catch (error) {
      button.disabled = false;
      button.textContent = 'تلاش دوباره';
      progress.hidden = true;
      message.textContent = messageFrom(error);
    }
  });

  return { loadPanelTls };
}
