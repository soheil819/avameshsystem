import { createMmdProvider } from './ava-mmd-provider';

type Api = <T>(path: string, options?: RequestInit) => Promise<T>;
type Connection = 'not_configured' | 'checking' | 'connected' | 'denied' | 'tls_error' | 'limited' | 'unavailable' | 'unchecked' | 'storage_error';
type CredentialStatus = {configured: boolean; panel_url: string | null; connection: Connection; checked_at: string | null; save_error?: Connection};

const labels: Record<Connection, string> = {
  not_configured: 'تنظیم نشده',
  unchecked: 'کلید بازیابی شد · اتصال هنوز بررسی نشده',
  storage_error: 'کلید ذخیره‌شده قابل بازیابی نیست',
  checking: 'در حال بررسی…',
  connected: 'متصل · کلید API تأیید شد',
  denied: 'متصل نشد؛ کلید یا مجوز آن رد شد',
  tls_error: 'متصل نشد؛ خطای گواهی HTTPS',
  limited: 'متصل نشد؛ محدودیت تعداد درخواست‌ها',
  unavailable: 'متصل نشد؛ پاسخ معتبر از API نرسید',
};

export function createAvaService(api: Api, canViewMmdUsers:()=>boolean,openUsersPage:()=>void,onCredentialsChanged?:()=>void) {
  const mmdProvider = createMmdProvider(api,canViewMmdUsers,openUsersPage);
  const path = '/api/v1/settings/ava-service/pasarguard';
  const card = document.querySelector<HTMLElement>('#avaServiceCard')!;
  const form = document.querySelector<HTMLFormElement>('#avaServiceForm')!;
  const address = document.querySelector<HTMLInputElement>('#pasarGuardPanelUrl')!;
  const input = document.querySelector<HTMLInputElement>('#pasarGuardApiKey')!;
  const message = document.querySelector<HTMLElement>('#avaServiceStatus')!;
  const checkedAt = document.querySelector<HTMLElement>('#avaServiceCheckedAt');
  const clear = document.querySelector<HTMLButtonElement>('#avaServiceClear')!;
  const check = document.querySelector<HTMLButtonElement>('#avaServiceCheck')!;
  const submit = document.querySelector<HTMLButtonElement>('#avaServiceSet')!;
  let ready = false;
  let storageError = false;
  let busy = false;

  function controls() {
    check.disabled = busy || !ready;
    clear.disabled = busy || (!ready && !storageError);
    address.disabled = input.disabled = submit.disabled = busy;
  }

  function setBadge(tone: '' | 'up' | 'warn' | 'down', label: string, checked: string | null = null) {
    message.className = tone ? 'pill ' + tone : 'pill';
    message.textContent = label;
    if (checkedAt) checkedAt.textContent = checked ? 'آخرین بررسی: ' + new Date(checked).toLocaleString('fa-IR') : '';
  }

  function render(status: CredentialStatus) {
    ready = status.configured;
    storageError = status.connection === 'storage_error';
    address.value = status.panel_url || '';
    const state = status.connection;
    const tone = state === 'connected' ? 'up' : state === 'checking' || state === 'limited' || state === 'unchecked' ? 'warn' : state === 'not_configured' ? '' : 'down';
    if (status.save_error) {
      setBadge('down', 'کلید جدید ذخیره نشد. ' + labels[status.save_error] +
        (ready ? ' کلید قبلی بدون تغییر است.' : ''));
    } else setBadge(tone, labels[state] || labels.unavailable, status.checked_at);
    controls();
  }

  async function loadAvaService() {
    void mmdProvider.load();
    input.value = '';
    card.hidden = true;
    if (location.protocol !== 'https:') return;
    try {
      render(await api<CredentialStatus>(path));
      if (location.hash === '#settings') card.hidden = false;
    } catch { /* No card for non-central servers or non-web-admin sessions. */ }
  }

  async function change(action: 'set' | 'clear' | 'check') {
    if (busy || card.hidden || (action === 'check' && !ready) ||
        (action === 'clear' && !ready && !storageError)) return;
    const key = input.value.trim();
    const panel_url = address.value.trim();
    if (action === 'set' && (!key || !panel_url)) return;
    busy = true;
    input.value = '';
    controls();
    if (action !== 'clear') setBadge('warn', labels.checking);
    try {
      const status = await api<CredentialStatus>(path, {
        method: 'POST',
        body: JSON.stringify(action === 'set' ? {action, key, panel_url} : {action}),
      });
      render(status);
      if (action !== 'check' && !status.save_error) onCredentialsChanged?.();
    } catch {
      setBadge('down', action === 'set'
        ? 'کلید ثبت نشد. آدرس HTTPS، قالب کلید و امکان ذخیره روی سرور را بررسی کنید.'
        : 'درخواست انجام نشد');
    } finally {
      busy = false;
      controls();
    }
  }

  form.addEventListener('submit', event => {event.preventDefault(); void change('set');});
  clear.addEventListener('click', () => {void change('clear');});
  check.addEventListener('click', () => {void change('check');});
  window.addEventListener('hashchange', () => {if (location.hash !== '#settings') input.value = '';});
  return {loadAvaService,syncMmdView:mmdProvider.onPage,closeMmdView:mmdProvider.close};
}
