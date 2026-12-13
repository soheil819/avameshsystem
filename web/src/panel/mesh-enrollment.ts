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
  readiness: HTMLButtonElement, output: HTMLElement, build: (ticket: string) => Promise<void>) {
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

  const remove = document.createElement('button');
  remove.id = 'meshRemove';
  remove.type = 'button';
  remove.className = 'ghost';
  remove.textContent = 'حذف Mesh';
  apply.after(remove);
  apply.textContent = 'ساخت / اعمال Mesh';
  const plan = document.querySelector<HTMLButtonElement>('#meshRoutedPlan');
  let ticket = '';
  let next: (() => Promise<void>) | undefined;
  let running = false;
  let epoch = 0;
  function busy(value: boolean) {
    apply.disabled = readiness.disabled = button.disabled = remove.disabled = value;
    if (plan) plan.disabled = value;
  }
  function sync() {
    remove.hidden = button.hidden = getRole() !== 'admin';
    if (button.hidden) {
      ++epoch;
      next = undefined;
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

  let enabling = false;
  function ask(label: string, key: string, action: () => Promise<void>) {
    ticket = key;
    next = action;
    confirm.textContent = label;
    cancel.textContent = label.includes('بازگرداندن') ? 'بستن' : 'لغو';
    actions.hidden = cancel.disabled = confirm.hidden = false;
  }
  async function step(fn: () => Promise<void>) {
    if (running || getRole() !== 'admin') return;
    const request = ++epoch;
    running = true;
    next = undefined;
    panel.hidden = false;
    actions.hidden = true;
    busy(true);
    try {
      await fn();
    } catch (error) {
      if (request === epoch) {
        const warning = enabling ? ' وضعیت نهایی را دوباره بررسی کنید.' : '';
        summary.textContent = (error instanceof Error ? error.message : 'ارتباط قطع شد.') + warning;
        list.querySelectorAll('input').forEach(input => { input.value = ''; });
      }
    } finally {
      if (request === epoch) {
        enabling = running = false;
        if (!next) {
          actions.hidden = true;
          busy(false);
        }
      }
    }
  }
  async function identities(done: () => Promise<void>) {
    const request = epoch;
    list.replaceChildren();
    summary.textContent = 'در حال بررسی کلیدهای مورد اعتماد Core و واسطه‌های ثبت‌شده…';
    const data = await post('identities', {});
    if (request !== epoch) return;
    if (!data.ticket) return done();
    summary.textContent = 'برای هر نود جدید اثر انگشت SHA256 کلید میزبان Ed25519 را از منبع مستقل و مورد اعتماد مثل کنسول ارائه‌دهنده وارد کنید. پنل فقط پس از تطبیق همهٔ موارد، اعتماد را روی Core ثبت می‌کند.';
    const fields = new Map<string, HTMLInputElement>();
    for (const row of data.nodes) {
      const item = document.createElement('li');
      const label = document.createElement('label');
      label.textContent = row.id + ' · ' + row.host + (row.via ? ' از طریق ' + row.via : '');
      if (row.unknown) {
        const input = document.createElement('input');
        input.dir = 'ltr';
        input.autocomplete = 'off';
        input.placeholder = 'SHA256:…';
        input.maxLength = 50;
        input.spellcheck = false;
        fields.set(row.id, input);
        label.append(input);
      } else label.append(' · قبلاً تأیید شده');
      item.append(label);
      list.append(item);
    }
    ask('تطبیق و ثبت هویت‌ها', data.ticket, async () => {
      summary.textContent = 'در حال تطبیق اثر انگشت‌ها…';
      const fingerprints = Object.fromEntries([...fields].map(([id, field]) => [id, field.value.trim()]));
      const result = await post('trust', { ticket, confirm: true, fingerprints });
      if (result.ok !== true) throw new Error('اعتماد ثبت نشد.');
      if (getRole() === 'admin' && !panel.hidden) await done();
    });
  }
  async function ready() {
    const request = epoch;
    summary.textContent = 'مجوزها تأیید شد. در حال بررسی مسیرهای خصوصی و وضعیت مش…';
    const check = await post('ready', {});
    if (request !== epoch) return;
    summary.textContent = check.mode === 'existing'
      ? 'مش موجود شناسایی شد. بازبینی و اصلاح مسیرهای همین نسل را تأیید می‌کنید؟'
      : 'آمادگی ' + check.endpoints + ' سر تونل تأیید شد. ساخت مش روی نودهای فهرست‌شده، رابط و مسیرهای اختصاصی WireGuard ایجاد می‌کند. ادامه می‌دهید؟';
    ask('تأیید نهایی و اعمال Mesh', check.ticket, async () => {
      panel.hidden = true;
      await build(check.ticket);
    });
  }
  async function review(create: boolean) {
    const request = epoch;
    list.replaceChildren();
    summary.textContent = 'در حال بررسی آمادگی و مجوز نودها…';
    const data: Review = await post('review', {});
    if (request !== epoch) return;
    show(data);
    if (!data.ticket) {
      if (!data.nodes.every(row => row.state === 'enabled')) {
        summary.textContent = 'مجوزی تغییر نکرد. ابتدا موارد ناموفق را بررسی کنید.';
        return;
      }
      if (create) return ready();
      summary.textContent = 'مجوز همهٔ نودها از قبل فعال است.';
      return;
    }
    summary.textContent = 'فقط مجوزهای مشخص‌شده فعال می‌شوند. لغو حین کار پیش از نود بعدی اثر می‌کند. مجوزهای ثبت‌شده باقی می‌مانند. ساخت مش به تأیید نهایی جداگانه نیاز دارد.';
    ask('تأیید و فعال‌سازی مجوزهای مشخص‌شده', data.ticket, async () => {
      const active = epoch;
      enabling = true;
      actions.hidden = false;
      confirm.hidden = true;
      summary.textContent = 'در حال بررسی مجدد و ثبت مجوزها…';
      const result: Review = await post('enable', { ticket, generation: data.generation, confirm: true });
      if (active !== epoch) return;
      enabling = false;
      actions.hidden = true;
      show(result);
      summary.textContent = outcomes[result.result || ''] || 'وضعیت مجوزها را دوباره بررسی کنید.';
      if (create && result.result === 'complete') await ready();
    });
  }
  const labels: Record<string, string> = {
    empty: 'بدون مورد', ready: 'آماده', blocked: 'مالکیت یا امکان بازگشت تأیید نشد',
    removed: 'حذف شد', restored: 'بازگردانده شد', untouched: 'بدون تغییر', uncertain: 'نتیجه نامعلوم، نیازمند بررسی',
  };
  async function deletion(scope: string, op = 'preview') {
    const request = epoch;
    summary.textContent = op === 'preview' ? 'در حال بررسی مالکیت منابع و راه برگشت…' : 'در حال اجرای عملیات روی منابع تأییدشده…';
    const result = await post(op, op === 'preview' ? { scope } : { scope, ticket, confirm: true });
    if (request !== epoch) return;
    list.replaceChildren();
    for (const row of result.nodes) {
      const item = document.createElement('li');
      const name = document.createElement('bdi');
      name.dir = 'ltr';
      name.textContent = [row.id, row.host, ...row.items].join(' · ');
      item.append(name, ' — ' + labels[row.state] + (row.boot ? ' · همراه با تنظیم بازیابی هنگام بوت' : ''));
      list.append(item);
    }
    if (result.ticket) {
      const active = scope === 'active';
      summary.textContent = (active ? 'حذف مش فعال، ارتباط روی همهٔ مسیرهای اختصاصی این مش را قطع می‌کند.' : 'فقط سوابق غیرفعال و تأییدشدهٔ IPsec Mesh بایگانی می‌شوند.')
        + ' نسخهٔ خصوصی برگشت روی هر نود حفظ می‌شود. محدودهٔ فهرست را تأیید کنید.';
      ask(active ? 'تأیید حذف مش فعال' : 'تأیید پاک‌سازی سوابق قدیمی', result.ticket, () => deletion(scope, 'remove'));
    } else if (result.undo) {
      summary.textContent = 'عملیات انجام شد. تا سه دقیقه در همین نشست می‌توانید منابع همین درخواست را بازگردانید.';
      ask('بازگرداندن همین تغییرات', result.undo, () => deletion(scope, 'restore'));
    } else {
      summary.textContent = op === 'preview' ? 'حذف مجاز یا موردی برای حذف پیدا نشد.'
        : result.result === 'restored' ? 'بازگردانی تأیید شد.' : 'عملیات کامل نشد. نتیجهٔ هر نود و موارد نامعلوم را بررسی کنید.';
    }
  }
  remove.addEventListener('click', () => step(async () => {
    summary.textContent = 'محدودهٔ حذف را انتخاب کنید. پیش‌نمایش تغییری ایجاد نمی‌کند.';
    list.replaceChildren();
    const scope = document.createElement('select');
    scope.id = 'meshRemoveScope';
    scope.setAttribute('aria-label', 'محدودهٔ حذف Mesh');
    scope.add(new Option('سوابق غیرفعال مش قدیمی', 'legacy'));
    scope.add(new Option('کل مش فعال WireGuard', 'active'));
    const item = document.createElement('li');
    item.append(scope);
    list.append(item);
    ask('پیش‌نمایش حذف', '', async () => {
      const chosen = scope.value;
      await identities(() => deletion(chosen));
    });
  }));
  button.addEventListener('click', () => step(() => identities(() => review(false))));
  apply.addEventListener('click', () => step(() => identities(() => review(true))));
  confirm.addEventListener('click', () => { if (next) void step(next); });
  cancel.addEventListener('click', async () => {
    if (getRole() !== 'admin' || (running && !enabling)) return;
    const request = epoch;
    cancel.disabled = confirm.hidden = true;
    next = undefined;
    summary.textContent = 'درخواست لغو…';
    try {
      if (ticket) await post('cancel', { ticket });
      if (request === epoch && !running) summary.textContent = 'لغو شد. هیچ مجوزی تغییر نکرد. تغییرات قبلی حفظ شدند.';
    } catch {
      if (request === epoch) summary.textContent = 'لغو تأیید نشد. وضعیت را دوباره بررسی کنید.';
    } finally {
      if (request === epoch && !running) {
        actions.hidden = true;
        list.replaceChildren();
        busy(false);
      }
    }
  });
  sync();
  return { sync, button, remove, hide: () => { panel.hidden = true; } };
}
