import {createAvaSubscriptions} from './ava-subscriptions';
type Api = <T>(path: string, options?: RequestInit) => Promise<T>;
type Connection = 'not_configured' | 'checking' | 'connected' | 'denied' | 'tls_error' | 'limited' | 'unavailable';
type CredentialStatus = {configured: boolean; panel_url: string | null; connection: Connection; checked_at: string | null};

const labels: Record<Connection, string> = {
  not_configured: 'تنظیم نشده',
  checking: 'در حال بررسی…',
  connected: 'متصل · کلید API تأیید شد',
  denied: 'متصل نشد؛ کلید یا مجوز آن رد شد',
  tls_error: 'متصل نشد؛ خطای گواهی HTTPS',
  limited: 'متصل نشد؛ محدودیت تعداد درخواست‌ها',
  unavailable: 'متصل نشد؛ پاسخ معتبر از API نرسید',
};

export function createAvaService(api: Api) {
  const path = '/api/v1/settings/ava-service/pasarguard';
  const card = document.querySelector<HTMLElement>('#avaServiceCard')!;
  const form = document.querySelector<HTMLFormElement>('#avaServiceForm')!;
  const subscriptions = card.querySelector('#avaSubscriptionManager') ? createAvaSubscriptions(card, api) : null;
  const address = document.querySelector<HTMLInputElement>('#pasarGuardPanelUrl')!;
  const input = document.querySelector<HTMLInputElement>('#pasarGuardApiKey')!;
  const message = document.querySelector<HTMLElement>('#avaServiceStatus')!;
  const checkedAt = document.querySelector<HTMLElement>('#avaServiceCheckedAt');
  const clear = document.querySelector<HTMLButtonElement>('#avaServiceClear')!;
  const check = document.querySelector<HTMLButtonElement>('#avaServiceCheck')!;
  const submit = document.querySelector<HTMLButtonElement>('#avaServiceSet')!;
  let ready = false;
  let busy = false;

  function controls() {
    check.disabled = clear.disabled = busy || !ready;
    address.disabled = input.disabled = submit.disabled = busy;
  }

  function setBadge(tone: '' | 'up' | 'warn' | 'down', label: string, checked: string | null = null) {
    message.className = tone ? 'pill ' + tone : 'pill';
    message.textContent = label;
    if (checkedAt) checkedAt.textContent = checked ? 'آخرین بررسی: ' + new Date(checked).toLocaleString('fa-IR') : '';
  }

  function render(status: CredentialStatus) {
    ready = status.configured;
    address.value = status.panel_url || '';
    const state = status.connection;
    const tone = state === 'connected' ? 'up' : state === 'checking' || state === 'limited' ? 'warn' : state === 'not_configured' ? '' : 'down';
    setBadge(tone, labels[state] || labels.unavailable, status.checked_at);
    controls();
  }

  async function loadAvaService() {
    input.value = '';
    card.hidden = true;
    if (location.protocol !== 'https:') return;
    try {
      render(await api<CredentialStatus>(path));
      if (location.hash === '#settings') {card.hidden = false;subscriptions?.refresh(ready);}
    } catch { /* No card for non-central servers or non-web-admin sessions. */ }
  }

  async function change(action: 'set' | 'clear' | 'check') {
    if (busy || card.hidden || (action !== 'set' && !ready)) return;
    const key = input.value.trim();
    const panel_url = address.value.trim();
    if (action === 'set' && (!key || !panel_url)) return;
    busy = true;
    input.value = '';
    controls();
    if (action !== 'clear') setBadge('warn', labels.checking);
    try {
      render(await api<CredentialStatus>(path, {
        method: 'POST',
        body: JSON.stringify(action === 'set' ? {action, key, panel_url} : {action}),
      }));
      subscriptions?.refresh(ready);
    } catch {
      setBadge('down', action === 'set'
        ? 'کلید ثبت نشد؛ آدرس HTTPS و قالب کلید را بررسی کنید.'
        : 'درخواست انجام نشد');
    } finally {
      busy = false;
      controls();
    }
  }

  form.addEventListener('submit', event => {event.preventDefault(); void change('set');});
  clear.addEventListener('click', () => {void change('clear');});
  check.addEventListener('click', () => {void change('check');});
  window.addEventListener('hashchange', () => {if (location.hash !== '#settings') {input.value = '';subscriptions?.hide();}});
  return {loadAvaService};
}
