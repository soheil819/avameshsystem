type Client = (path: string, options: RequestInit) => Promise<any>;
type Row = { id: string; host: string; state: string; outcome: string };
type Review = { nodes: Row[]; ticket?: string; generation: string; result?: string };

const states: Record<string, string> = {
  enabled: 'مجوز فعال است',
  disabled: 'مجوز ندارد',
  unsafe: 'فایل مجوز یا پوشهٔ آن امن نیست',
  tools: 'ابزارهای wg، ip و ping را بررسی کنید',
  identity: 'هویت مدیریتی ثبت‌شده معتبر نیست',
  pin: 'کلید میزبان در فهرست مورد اعتماد Core تأیید نشد',
  destination: 'مقصد یا روش اتصال پشتیبانی نمی‌شود',
  incompatible: 'نسخه یا پاسخ مدیر نود سازگار نیست',
  unknown: 'وضعیت نامعلوم است. ارتباط، کلید میزبان و نسخه را بررسی کنید',
};

const outcomes: Record<string, string> = {
  complete: 'مجوز همهٔ نودها تأیید شد. پیش از Apply، آمادگی مسیرهای داخلی را جداگانه بررسی کنید.',
  interrupted: 'فعال‌سازی متوقف شد. وضعیت نهایی هر نود را در فهرست ببینید.',
  changed: 'شرایط تغییر کرده است. پیش از تلاش مجدد، فهرست را بازبینی کنید.',
  cancelled: 'ادامهٔ فعال‌سازی لغو شد. مجوزهایی که تا این لحظه ثبت شده‌اند باقی می‌مانند.',
};

export function attachMeshEnrollment(api: Client, getRole: () => string, apply: HTMLButtonElement,
  readiness: HTMLButtonElement, output: HTMLElement) {
  const button = document.createElement('button');
  button.id = 'meshWgEnroll';
  button.type = 'button';
  button.className = 'ghost';
  button.textContent = 'فعال‌سازی گروهی مجوز Mesh';
  readiness.before(button);

  const panel = document.createElement('section');
  panel.id = 'meshWgConsent';
  panel.hidden = true;
  panel.className = 'mesh-routed-result';
  panel.setAttribute('aria-live', 'polite');
  const summary = document.createElement('p');
  const list = document.createElement('ul');
  const actions = document.createElement('div');
  actions.className = 'mesh-routed-actions';
  const confirm = document.createElement('button');
  confirm.id = 'meshWgConfirm';
  confirm.type = 'button';
  confirm.textContent = 'تأیید و فعال‌سازی مجوزهای مشخص‌شده';
  const cancel = document.createElement('button');
  cancel.id = 'meshWgCancel';
  cancel.type = 'button';
  cancel.className = 'ghost';
  cancel.textContent = 'لغو';
  actions.append(confirm, cancel);
  panel.append(summary, list, actions);
  output.before(panel);

  let pending: Review | undefined;
  let running = false;
  let epoch = 0;
  function busy(value: boolean) {
    apply.disabled = readiness.disabled = button.disabled = value;
  }
  function sync() {
    button.hidden = getRole() !== 'admin';
    if (button.hidden) {
      ++epoch;
      pending = undefined;
      running = false;
      panel.hidden = true;
      list.replaceChildren();
      busy(false);
    }
  }
  function show(data: Review) {
    list.replaceChildren();
    for (const row of data.nodes) {
      const item = document.createElement('li');
      const name = document.createElement('bdi');
      name.dir = 'ltr';
      name.textContent = row.id + (row.host ? ' · ' + row.host : '');
      const detail = row.outcome === 'created' ? ' · در این درخواست فعال شد'
        : row.outcome === 'uncertain' ? ' · پاسخ فعال‌سازی قطعی نبود'
        : !data.result && data.ticket && row.state === 'disabled' ? ' · برای فعال‌سازی'
        : row.state === 'enabled' ? ' · از قبل فعال' : '';
      item.append(name, ' — ' + (states[row.state] || states.unknown) + detail);
      list.append(item);
    }
  }
  const post = (operation: string, body: object) => api('/api/v1/mesh/wg-consent-' + operation,
    { method: 'POST', body: JSON.stringify(body) });

  button.addEventListener('click', async () => {
    if (getRole() !== 'admin' || apply.disabled || pending) return;
    const request = ++epoch;
    panel.hidden = false;
    actions.hidden = true;
    busy(true);
    list.replaceChildren();
    summary.textContent = 'در حال بررسی هویت، ابزارها و مجوز هر نود…';
    try {
      const review: Review = await post('review', {});
      if (request !== epoch) return;
      show(review);
      if (review.ticket) {
        pending = review;
        summary.textContent = 'فقط روی نودهای مشخص‌شده مجوز آزمایشی WireGuard Mesh ثبت می‌شود. مجوزهای قبلی حفظ می‌شوند. هیچ مش یا مسیری ساخته نمی‌شود و هیچ سرویسی راه‌اندازی مجدد نمی‌شود. در صورت توقف، مجوزهای ثبت‌شده باقی می‌مانند. فهرست را پیش از تأیید بررسی کنید.';
        actions.hidden = confirm.hidden = cancel.disabled = false;
      } else {
        summary.textContent = review.nodes.every(row => row.state === 'enabled')
          ? 'مجوز همهٔ نودها از قبل فعال است.' : 'مجوزی تغییر نکرد. ابتدا موارد ناموفق را بررسی کنید.';
      }
    } catch (error) {
      if (request === epoch) summary.textContent = error instanceof Error ? error.message : 'بررسی فهرست ناموفق بود.';
    } finally {
      if (request === epoch && !pending) busy(false);
    }
  });

  confirm.addEventListener('click', async () => {
    if (!pending || running || getRole() !== 'admin') return;
    const request = epoch;
    running = true;
    confirm.hidden = true;
    summary.textContent = 'در حال بررسی مجدد فهرست و ثبت مجوزها…';
    try {
      const result: Review = await post('enable', {
        ticket: pending.ticket, generation: pending.generation, confirm: true,
      });
      if (request !== epoch) return;
      show(result);
      summary.textContent = outcomes[result.result || ''] || 'وضعیت مجوزها را دوباره بررسی کنید.';
    } catch (error) {
      if (request === epoch) {
        list.replaceChildren();
        summary.textContent = (error instanceof Error ? error.message : '') + ' وضعیت نهایی را دوباره بررسی کنید.';
      }
    } finally {
      if (request === epoch) {
        pending = undefined;
        running = false;
        actions.hidden = true;
        busy(false);
      }
    }
  });

  cancel.addEventListener('click', async () => {
    if (!pending || getRole() !== 'admin') return;
    const review = pending;
    cancel.disabled = confirm.hidden = true;
    summary.textContent = 'درخواست لغو در مرز امن بین دو نود…';
    try {
      await post('cancel', { ticket: review.ticket });
      if (pending === review && !running) summary.textContent = 'لغو شد. هیچ مجوزی تغییر نکرد.';
    } catch {
      if (pending === review) summary.textContent = 'لغو تأیید نشد. وضعیت مجوزها را بررسی کنید.';
    } finally {
      if (pending === review && !running) {
        pending = undefined;
        actions.hidden = true;
        list.replaceChildren();
        busy(false);
      }
    }
  });
  sync();
  return { sync, button, hide: () => { panel.hidden = true; } };
}
