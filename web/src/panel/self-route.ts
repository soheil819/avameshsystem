type SelfRouteState = {
  available: boolean;
  managed?: boolean;
  offer?: { current: string; options: string[] } | null;
  pending?: { id: string; route: string } | null;
  result?: { id: string; ok: boolean; message: string } | null;
};
type Api = <T = Record<string, unknown>>(path: string, options?: RequestInit) => Promise<T>;
const path = '/api/v1/servers/self-route';
const label = (value: string): string => value.startsWith('jump:') ? 'پروکسی SSH · ' + value.slice(5)
  : value.startsWith('outbound:') ? 'اوتباند Xray · ' + value.slice(9) : 'مستقیم';

export function createSelfRouteControls(api: Api, enabled: () => boolean, knownSlave: () => boolean) {
  const card = document.querySelector<HTMLElement>('#selfRouteCard')!;
  const form = document.querySelector<HTMLFormElement>('#selfRouteForm')!;
  const choice = document.querySelector<HTMLSelectElement>('#selfRouteChoice')!;
  const submit = document.querySelector<HTMLButtonElement>('#selfRouteSubmit')!;
  const message = document.querySelector<HTMLOutputElement>('#selfRouteMessage')!;
  let saving = false, activeRead: AbortController | null = null;
  let optionsKey = '', lastState = '';
  async function refreshSelfRoute() {
    if (!enabled()) {
      activeRead?.abort();
      activeRead = null;
      card.hidden = true;
      choice.disabled = submit.disabled = true;
      choice.replaceChildren();
      message.textContent = '';
      optionsKey = lastState = '';
      return;
    }
    if (card.hidden && knownSlave()) {
      card.hidden = false;
      choice.disabled = submit.disabled = true;
      message.textContent = 'در حال خواندن مسیرهای اتصال…';
    }
    if (activeRead || saving) return;
    const read = new AbortController();
    activeRead = read;
    const deadline = setTimeout(() => read.abort(), 5000);
    try {
      const data = await api<SelfRouteState>(path, { signal: read.signal });
      if (activeRead !== read || !enabled() || saving) return;
      card.hidden = !(data.managed ?? (knownSlave() || data.available));
      if (card.hidden) return;
      const offer = data.available ? data.offer : null;
      const routes = offer ? [...new Set([offer.current, ...offer.options])] : [];
      const nextKey = JSON.stringify([offer?.current, routes, offer?.options]);
      if (optionsKey !== nextKey) {
        choice.replaceChildren(...routes.map(value => {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = label(value) + (value === offer?.current ? ' (مسیر فعلی)' : '');
          option.disabled = !offer?.options.includes(value);
          return option;
        }));
        if (offer) choice.value = offer.current;
        optionsKey = nextKey;
      }
      choice.disabled = submit.disabled = !offer || Boolean(data.pending);
      const stateKey = JSON.stringify([Boolean(offer), data.pending?.id, data.result?.id]);
      if (stateKey !== lastState) {
        message.textContent = data.pending ? 'در انتظار تست مسیر جدید توسط پنل مرکزی…'
          : data.result?.message || (!offer ? 'هنوز گزینه‌های مسیر از پنل مرکزی دریافت نشده‌اند.' : '');
        lastState = stateKey;
      }
    } catch {
      if (activeRead !== read || !enabled() || saving || (card.hidden && !knownSlave())) return;
      choice.disabled = submit.disabled = true;
      card.hidden = false;
      lastState = '';
      message.textContent = 'خواندن وضعیت ارتباط ممکن نشد؛ دوباره بررسی می‌شود.';
    } finally {
      clearTimeout(deadline);
      if (activeRead === read) activeRead = null;
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!enabled() || saving || submit.disabled || !choice.value) return;
    saving = true;
    choice.disabled = submit.disabled = true;
    try {
      const result = await api<{ pending?: { id: string } }>(path, { method:'POST',body:JSON.stringify({ route: choice.value }) });
      lastState = '';
      message.textContent = result.pending ? 'درخواست ثبت شد؛ پنل مرکزی مسیر را تست می‌کند.' : 'وضعیت درخواست نامشخص است.';
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : 'ثبت درخواست ناموفق بود.';
    } finally { saving = false; void refreshSelfRoute(); }
  });
  return { refreshSelfRoute };
}
