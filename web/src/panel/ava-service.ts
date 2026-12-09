type Api = <T>(path: string, options?: RequestInit) => Promise<T>;
type CredentialStatus = {configured: boolean};

export function createAvaService(api: Api) {
  const path = '/api/v1/settings/ava-service/pasarguard';
  const card = document.querySelector<HTMLElement>('#avaServiceCard')!;
  const form = document.querySelector<HTMLFormElement>('#avaServiceForm')!;
  const input = document.querySelector<HTMLInputElement>('#pasarGuardApiKey')!;
  const message = document.querySelector<HTMLElement>('#avaServiceStatus')!;
  const clear = document.querySelector<HTMLButtonElement>('#avaServiceClear')!;
  const submit = document.querySelector<HTMLButtonElement>('#avaServiceSet')!;
  let ready = false;
  let busy = false;

  function render(status: CredentialStatus) {
    ready = status.configured;
    message.textContent = ready ? 'کلید در حافظهٔ سرور فعال است.' : 'کلیدی وارد نشده است.';
    clear.disabled = !ready;
  }

  async function loadAvaService() {
    input.value = '';
    card.hidden = true;
    if (location.protocol !== 'https:') return;
    try {
      render(await api<CredentialStatus>(path));
      if (location.hash === '#settings') card.hidden = false;
    } catch { /* Non-central servers and non-web-admin sessions have no card. */ }
  }

  async function change(action: 'set' | 'clear') {
    if (busy || card.hidden || (action === 'clear' && !ready)) return;
    const key = input.value.trim();
    if (action === 'set' && !key) return;
    busy = true;
    input.value = '';
    input.disabled = submit.disabled = clear.disabled = true;
    try {
      render(await api<CredentialStatus>(path, {
        method: 'POST',
        body: JSON.stringify(action === 'set' ? {action, key} : {action}),
      }));
    } catch {
      message.textContent = 'تغییر کلید انجام نشد.';
    } finally {
      busy = false;
      input.disabled = submit.disabled = false;
      clear.disabled = !ready;
    }
  }

  form.addEventListener('submit', event => {event.preventDefault(); void change('set');});
  clear.addEventListener('click', () => {void change('clear');});
  window.addEventListener('hashchange', () => {if (location.hash !== '#settings') input.value = '';});
  return {loadAvaService};
}
