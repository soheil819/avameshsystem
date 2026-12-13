import type { RoutedMeshStatus } from './mesh-status';

type Client = (path: string, options: RequestInit) => Promise<any>;
type Row = { id: string; host: string; state: string; outcome: string };
type Review = { nodes: Row[]; ticket?: string; generation: string; result?: string; continue_ticket?: string };
type ReadyResult = { mode: string; endpoints?: number; generation: string; nodes?: Row[]; ticket: string };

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
  complete: 'مجوز همهٔ نودها تأیید شد.',
  interrupted: 'فعال‌سازی مجوز متوقف شد و Apply اجرا نشد. وضعیت نهایی هر نود را در فهرست ببینید.',
  changed: 'شرایط یا فهرست تغییر کرده است و Apply اجرا نشد. پیش از تلاش مجدد، فهرست را بازبینی کنید.',
  cancelled: 'ادامهٔ عملیات پیش از Apply لغو شد. مجوزهایی که تا این لحظه ثبت شده‌اند باقی می‌مانند.',
};

export function attachMeshEnrollment(
  api: Client,
  getRole: () => string,
  apply: HTMLButtonElement,
  output: HTMLElement,
  build: (ticket: string, generation?: string) => Promise<void>,
  refreshStatus: (status?: RoutedMeshStatus) => Promise<void>,
) {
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
  confirm.textContent = 'تأیید آگاهانه و ساخت/اعمال Mesh';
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
  apply.textContent = 'ساخت/اعمال Mesh';
  const plan = document.querySelector<HTMLButtonElement>('#meshRoutedPlan');
  let ticket = '';
  let next: (() => Promise<void>) | undefined;
  let running = false;
  let epoch = 0;
  let cancellable = false;
  let cancelled = false;
  let staleActiveDelete = false;

  function busy(value: boolean) {
    apply.disabled = remove.disabled = value;
    if (plan) plan.disabled = value;
  }

  function sync() {
    remove.hidden = getRole() !== 'admin';
    if (remove.hidden) {
      ++epoch;
      next = undefined;
      running = false;
      cancellable = false;
      cancelled = false;
      staleActiveDelete = false;
      panel.hidden = true;
      list.replaceChildren();
      busy(false);
    }
  }

  function show(data: Pick<Review, 'nodes' | 'ticket' | 'result'>) {
    list.replaceChildren();
    for (const row of data.nodes) {
      const item = document.createElement('li');
      item.dataset.nodeId = row.id;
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

  function markFailedNode(message: string) {
    const prefix = message.includes(' — ') ? message.split(' — ')[0] : '';
    const targetId = prefix === 'Core (local)' ? 'local' : prefix;
    if (!targetId) return;
    for (const item of Array.from(list.querySelectorAll<HTMLLIElement>('li'))) {
      if (item.dataset.nodeId === targetId && !item.textContent?.includes('ناموفق در بررسی آمادگی')) {
        item.append(' · ناموفق در بررسی آمادگی');
      }
    }
  }

  const post = (operation: string, body: object) => api('/api/v1/mesh/wg-consent-' + operation,
    { method: 'POST', body: JSON.stringify(body) });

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
    cancelled = false;
    staleActiveDelete = false;
    next = undefined;
    panel.hidden = false;
    actions.hidden = true;
    busy(true);
    try {
      await fn();
    } catch (error) {
      if (request === epoch) {
        const warning = cancellable ? ' وضعیت نهایی را دوباره بررسی کنید.' : '';
        const message = (error instanceof Error ? error.message : 'ارتباط قطع شد.') + warning;
        markFailedNode(message);
        summary.textContent = message;
        list.querySelectorAll('input').forEach(input => { input.value = ''; });
      }
    } finally {
      if (request === epoch) {
        cancellable = running = false;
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
    void post('cancel', { ticket: data.ticket }).catch(() => {});
    summary.textContent = 'هویت SSH بعضی نودها ثبت نشده است. در «سرورها» یک‌بار فایل اعتماد را وارد کنید؛ اینجا نیازی به وارد کردن اثرانگشت نیست.';
    for (const row of data.nodes) {
      if (!row.unknown) continue;
      const item = document.createElement('li');
      item.textContent = row.id + (row.via ? ' از طریق ' + row.via : '');
      list.append(item);
    }
    const go = document.createElement('button');
    go.type = 'button';
    go.textContent = 'ثبت گروهی هویت در سرورها';
    go.addEventListener('click', () => {
      document.querySelector<HTMLElement>('[data-page="servers"]')?.click();
      const trust = document.querySelector<HTMLDetailsElement>('#serverMeshTrust');
      if (trust) {
        trust.open = true;
        trust.scrollIntoView({ block: 'center' });
      }
    });
    const row = document.createElement('li');
    row.append(go);
    list.append(row);
  }

  async function checkReadyAndAsk(expectedGeneration: string, reviewedNodes: Row[]) {
    const request = epoch;
    summary.textContent = 'مجوز همهٔ نودها فعال است. در حال بررسی خودکار آمادگی مسیرهای خصوصی و وضعیت مش…';
    let check: ReadyResult;
    try {
      check = await post('ready', { generation: expectedGeneration });
    } catch (error) {
      if (request !== epoch) return;
      const message = error instanceof Error ? error.message : 'بررسی آمادگی ناموفق بود.';
      markFailedNode(message);
      summary.textContent = 'بررسی آمادگی پیش از Apply متوقف شد: ' + message;
      return;
    }
    if (request !== epoch) return;
    if (check.nodes?.length) show({ nodes: check.nodes });
    else show({ nodes: reviewedNodes });
    if (check.generation !== expectedGeneration) {
      if (check.ticket) void post('cancel', { ticket: check.ticket }).catch(() => {});
      summary.textContent = 'فهرست یا نسل تغییر کرده است. پیش از Apply متوقف شد.';
      return;
    }
    summary.textContent = check.mode === 'existing'
      ? 'هویت، مجوز و وضعیت مش موجود روی همهٔ نودها بررسی شد. بازبینی و اعمال مسیرهای همین فهرست و نسل را تأیید می‌کنید؟'
      : 'هویت، مجوز و آمادگی ' + (check.endpoints || 0) + ' سر تونل روی همهٔ نودها تأیید شد. با این تأیید، ساخت/اعمال مش روی همین فهرست، نسل و نشست مدیر انجام می‌شود. ادامه می‌دهید؟';
    ask('تأیید آگاهانه و ساخت/اعمال Mesh', check.ticket, async () => {
      panel.hidden = true;
      await build(check.ticket, check.generation);
    });
  }

  async function unifiedBuild() {
    const request = epoch;
    list.replaceChildren();
    summary.textContent = 'در حال بررسی خودکار هویت، آمادگی و مجوز نودها…';
    const data: Review = await post('review', {});
    if (request !== epoch) return;
    show(data);
    if (!data.ticket) {
      if (!data.nodes.every(row => row.state === 'enabled')) {
        summary.textContent = 'بررسی آمادگی متوقف شد و Apply اجرا نشد. وضعیت هر نود را در فهرست ببینید و موارد ناموفق را برطرف کنید.';
        return;
      }
      return checkReadyAndAsk(data.generation, data.nodes);
    }
    summary.textContent = 'وضعیت همهٔ نودها بررسی شد. با این تأیید آگاهانه برای همین فهرست، نسل و نشست مدیر، ابتدا مجوزهای مشخص‌شده ثبت می‌شوند، سپس آمادگی مسیرهای داخلی خودکار بررسی می‌شود و تنها پس از موفقیت همهٔ مراحل، ساخت/اعمال Mesh ادامه می‌یابد. لغو حین کار پیش از نود بعدی اثر می‌کند.';
    ask('تأیید آگاهانه و ساخت/اعمال Mesh', data.ticket, async () => {
      const active = epoch;
      cancellable = true;
      cancelled = false;
      actions.hidden = false;
      confirm.hidden = true;
      cancel.disabled = false;
      summary.textContent = 'مرحلهٔ ۱ از ۲: در حال ثبت مجوز Mesh روی نودهای مشخص‌شده…';
      const result: Review = await post('enable', { ticket, generation: data.generation, confirm: true });
      if (active !== epoch) return;
      show(result);
      if (cancelled || result.result !== 'complete' || !result.continue_ticket || result.generation !== data.generation) {
        if (result.continue_ticket) void post('cancel', { ticket: result.continue_ticket }).catch(() => {});
        cancellable = false;
        actions.hidden = true;
        summary.textContent = (cancelled ? outcomes.cancelled : outcomes[result.result || ''])
          || 'ثبت مجوز کامل نشد و Apply اجرا نشد. وضعیت نهایی هر نود را در فهرست ببینید.';
        return;
      }
      ticket = result.continue_ticket;
      summary.textContent = 'مرحلهٔ ۲ از ۲: مجوز همهٔ نودها ثبت شد. در حال بررسی خودکار آمادگی مسیرهای داخلی و وضعیت مش…';
      let check: ReadyResult;
      try {
        check = await post('ready', { ticket: result.continue_ticket, generation: data.generation, confirm: true });
      } catch (error) {
        if (active !== epoch) return;
        cancellable = false;
        actions.hidden = true;
        const message = error instanceof Error ? error.message : 'بررسی آمادگی ناموفق بود.';
        markFailedNode(message);
        summary.textContent = 'بررسی آمادگی پیش از Apply متوقف شد: ' + message;
        return;
      }
      if (active !== epoch) return;
      if (cancelled) {
        if (check.ticket) void post('cancel', { ticket: check.ticket }).catch(() => {});
        cancellable = false;
        actions.hidden = true;
        summary.textContent = 'عملیات پیش از Apply لغو شد. مجوزهای ثبت‌شده باقی می‌مانند و Apply اجرا نشد.';
        return;
      }
      if (check.generation !== data.generation) {
        if (check.ticket) void post('cancel', { ticket: check.ticket }).catch(() => {});
        cancellable = false;
        actions.hidden = true;
        summary.textContent = 'فهرست یا نسل تغییر کرده است. پیش از Apply متوقف شد.';
        return;
      }
      cancellable = false;
      actions.hidden = true;
      panel.hidden = true;
      await build(check.ticket, check.generation);
    });
  }

  const labels: Record<string, string> = {
    empty: 'بدون مورد', ready: 'آماده', blocked: 'مالکیت یا امکان بازگشت تأیید نشد',
    removed: 'حذف شد', restored: 'بازگردانده شد', untouched: 'بدون تغییر', uncertain: 'نتیجه نامعلوم، نیازمند بررسی',
  };

  async function deletion(scope: string, op = 'preview') {
    const request = epoch;
    summary.textContent = op === 'preview' ? 'در حال بررسی مالکیت منابع و راه برگشت…'
      : op === 'remove' && scope === 'active'
        ? 'در حال بررسی درخواست حذف. اگر همگام‌سازی در جریان است، پنل منتظر پایان آن می‌ماند.'
        : 'در حال اجرای عملیات روی منابع تأییدشده…';
    let result;
    try {
      result = await post(op, op === 'preview' ? { scope } : { scope, ticket, confirm: true });
    } catch (error) {
      if (request === epoch && scope === 'active') staleActiveDelete = true;
      if (op === 'remove' && error instanceof Error && error.message === 'عملیات Mesh در حال اجرا است. پس از پایان دوباره بررسی کنید.') {
        throw new Error('عملیات Mesh در حال اجرا است. این درخواست حذف ثبت نشد.');
      }
      throw error;
    }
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
      staleActiveDelete = active;
      summary.textContent = (active ? 'حذف مش فعال، ارتباط روی همهٔ مسیرهای اختصاصی این مش را قطع می‌کند.' : 'فقط سوابق غیرفعال و تأییدشدهٔ IPsec Mesh بایگانی می‌شوند.')
        + ' نسخهٔ خصوصی برگشت روی هر نود حفظ می‌شود. محدودهٔ فهرست را تأیید کنید.';
      ask(active ? 'تأیید حذف مش فعال' : 'تأیید پاک‌سازی سوابق قدیمی', result.ticket, () => deletion(scope, 'remove'));
    } else if (result.undo) {
      summary.textContent = (scope === 'active' ? 'مش فعال WireGuard حذف شد.' : 'سوابق غیرفعال مش قدیمی پاک‌سازی شد.')
        + ' تا سه دقیقه در همین نشست می‌توانید منابع همین درخواست را بازگردانید.';
      ask('بازگرداندن همین تغییرات', result.undo, () => deletion(scope, 'restore'));
    } else {
      if (op === 'preview') {
        summary.textContent = result.nodes.some((row: { state: string }) => row.state === 'blocked')
          ? 'حذف متوقف شد چون بررسی یکی از نودها کامل نشد. هیچ نودی تغییر نکرد.'
          : 'در این محدوده موردی برای حذف پیدا نشد.';
      } else {
        summary.textContent = result.result === 'restored' ? 'بازگردانی تأیید شد.'
          : 'عملیات کامل نشد. نتیجهٔ هر نود و موارد نامعلوم را بررسی کنید.';
      }
    }
    if (op !== 'preview') void refreshStatus(result.status).catch(() => {});
  }

  function onStatus(status: RoutedMeshStatus) {
    const noActiveMesh = status.wireguard_removed === true
      || (!status.stale && (status.installed === false || status.state === 'legacy'));
    if (!running && staleActiveDelete && noActiveMesh) {
      staleActiveDelete = false;
      next = undefined;
      ticket = '';
      list.replaceChildren();
      actions.hidden = panel.hidden = true;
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
      if (chosen === 'active') await deletion(chosen);
      else await identities(() => deletion(chosen));
    });
  }));

  apply.addEventListener('click', () => step(() => identities(() => unifiedBuild())));
  confirm.addEventListener('click', () => { if (next) void step(next); });
  cancel.addEventListener('click', async () => {
    if (getRole() !== 'admin' || (running && !cancellable)) return;
    const request = epoch;
    cancelled = true;
    cancel.disabled = confirm.hidden = true;
    next = undefined;
    summary.textContent = 'درخواست لغو…';
    try {
      if (ticket) await post('cancel', { ticket });
      if (request === epoch && !running) summary.textContent = 'لغو شد. هیچ مجوزی تغییر نکرد و Apply اجرا نشد.';
    } catch {
      if (request === epoch && !running) summary.textContent = 'لغو تأیید نشد. وضعیت را دوباره بررسی کنید.';
    } finally {
      if (request === epoch && !running) {
        actions.hidden = true;
        if (list.querySelector('input, select')) list.replaceChildren();
        busy(false);
      }
    }
  });
  sync();
  return { sync, onStatus, remove, hide: () => { panel.hidden = true; } };
}
