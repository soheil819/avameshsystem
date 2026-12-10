type ServerStatus = { id: string; app_version?: string };
type InstallResult = { ok?: boolean; app_version?: string; output?: string };
type UpdateDialog = { title: string; subtitle: string; body: string; details?: string; retryId?: string };
type ApiClient = (path: string, options?: RequestInit) => Promise<any>;
type ServerUpdateProgress = { label: string; idleLabel: string; phase: 'running' | 'done'; succeeded?: boolean };
type ServerUpdateState = { serverStatus: ServerStatus[]; serverUpdateProgress: Record<string, ServerUpdateProgress> };
type Dependencies = {
  state: ServerUpdateState;
  api: ApiClient;
  panelVersion: () => string;
  refreshAll: () => Promise<void>;
};

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}
function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createServerUpdates({ state, api, panelVersion, refreshAll }: Dependencies) {
  async function runServerUpdate(id: string, button: HTMLButtonElement): Promise<void> {
    const desired = panelVersion();
    const idleLabel = button.dataset.idleLabel || `به‌روزرسانی به ${desired}`;
    state.serverUpdateProgress[id] = { label: 'در حال نصب و همگام‌سازی اسلیو…', idleLabel, phase: 'running' };
    const selector = `#serverRows [data-server-action="install"][data-id="${CSS.escape(id)}"]`;
    const findButton = (): HTMLButtonElement | null => element<HTMLButtonElement>(selector);
    const paintProgress = (text: string, done = false): void => {
      state.serverUpdateProgress[id] = { label: text, idleLabel, phase: done ? 'done' : 'running', succeeded: done ? text === 'به‌روزرسانی کامل شد' : undefined };
      const current = findButton() || button;
      current.disabled = true;
      current.classList.toggle('is-running', !done);
      const fill = current.querySelector<HTMLElement>('.server-install-fill');
      const label = current.querySelector<HTMLElement>('.server-install-label');
      if (fill) fill.style.width = done ? '100%' : '34%';
      if (label) label.textContent = text;
    };

    paintProgress('در حال نصب و همگام‌سازی اسلیو…');
    let result: InstallResult | null = null;
    let error = '';
    try { result = await api(`/api/v1/servers/${encodeURIComponent(id)}/install`, { method: 'POST', body: '{}' }) as InstallResult; }
    catch (reason) { error = messageFrom(reason) || 'خطای نامشخص'; }

    const preflightConflict = (error || result?.output || '').includes('AVATUN_IPSEC_CONFLICT:');
    if (!preflightConflict) paintProgress('در حال تأیید نتیجهٔ نصب…');
    for (let attempt = 0; !preflightConflict && attempt < 8; attempt += 1) {
      try { await refreshAll(); } catch { /* Recheck server state on the next attempt. */ }
      const currentVersion = state.serverStatus.find((item) => item.id === id)?.app_version;
      if (currentVersion === desired || attempt === 7) break;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    const status = state.serverStatus.find((item) => item.id === id);
    const verifiedVersion = result?.ok === true ? result.app_version : undefined;
    if (status && verifiedVersion) status.app_version = verifiedVersion;
    const installed = status?.app_version || verifiedVersion || 'نامشخص';
    const upToDate = installed === desired;
    const succeeded = !error && result?.ok === true && verifiedVersion === desired && upToDate;
    const details = error || result?.output || '';
    paintProgress(succeeded ? 'به‌روزرسانی کامل شد' : 'به‌روزرسانی ناموفق بود', true);
    const finalButton = findButton() || button;
    const finalFill = finalButton.querySelector<HTMLElement>('.server-install-fill');
    if (finalFill) finalFill.style.background = succeeded ? 'linear-gradient(90deg,#087f78,#20b89f)' : 'linear-gradient(90deg,#a83d44,#e35c64)';
    await new Promise((resolve) => setTimeout(resolve, 450));

    if (preflightConflict) {
      showServerUpdateDialog({ title: 'آپدیت متوقف شد: تداخل IPsec', subtitle: id,
        body: 'آوامش تداخل strongSwan را تشخیص داد. قبل از تلاش دوباره، از دکمهٔ «بررسی IPsec» همان سرور استفاده کن و نصب‌های VPN را جدا کن.',
        details });
    } else if (succeeded) {
      showServerUpdateDialog({ title: 'به‌روزرسانی انجام شد', subtitle: `${id} · avameshsystem ${desired}`, body: `نصب‌کننده بدون خطا تمام شد و نسخهٔ ${desired} روی سرور تأیید شد.` });
    } else if (error || result?.ok === false) {
      const versionNote = upToDate ? `شمارهٔ نسخه از قبل ${desired} بود، اما این به‌تنهایی موفقیت نصب وابستگی‌ها را تأیید نمی‌کند.` : `نسخهٔ گزارش‌شده ${installed} است و نسخهٔ مورد انتظار ${desired} می‌باشد.`;
      showServerUpdateDialog({ title: 'به‌روزرسانی کامل نشد', subtitle: `${id} · نصب متوقف شد`, body: `نصب‌کننده با خطا متوقف شد. ${versionNote} جزئیات خطا را باز کن و پس از رفع آن دوباره تلاش کن.`, details, retryId: id });
    } else {
      showServerUpdateDialog({ title: 'به‌روزرسانی کامل نشد', subtitle: `${id} · نسخهٔ فعلی ${installed}`, body: 'نصب‌کننده پایان یافت، اما نسخهٔ مورد انتظار تأیید نشد. اتصال SSH و سرویس پنل را بررسی کن و سپس دوباره به‌روزرسانی را بزن.', details, retryId: id });
    }

    const resetButton = findButton() || button;
    delete state.serverUpdateProgress[id];
    const resetFill = resetButton.querySelector<HTMLElement>('.server-install-fill');
    const resetLabel = resetButton.querySelector<HTMLElement>('.server-install-label');
    resetButton.disabled = false;
    resetButton.classList.remove('is-running');
    resetButton.dataset.idleLabel = idleLabel;
    if (resetFill) { resetFill.style.width = '0'; resetFill.style.background = ''; }
    if (resetLabel) resetLabel.textContent = idleLabel;
  }

  function showServerUpdateDialog({ title, subtitle, body, details = '', retryId = '' }: UpdateDialog): void {
    const dialog = element<HTMLDialogElement>('#serverUpdateDialog');
    const titleElement = element<HTMLElement>('#serverUpdateTitle');
    const subtitleElement = element<HTMLElement>('#serverUpdateSubtitle');
    const bodyElement = element<HTMLElement>('#serverUpdateBody');
    const detailsElement = element<HTMLElement>('#serverUpdateDetails');
    const log = element<HTMLElement>('#serverUpdateLog');
    const retry = element<HTMLButtonElement>('#serverUpdateRetry');
    if (!dialog || !titleElement || !subtitleElement || !bodyElement || !detailsElement || !log || !retry) return;
    titleElement.textContent = title;
    subtitleElement.textContent = subtitle;
    bodyElement.textContent = body;
    detailsElement.hidden = !details;
    log.textContent = details;
    retry.hidden = !retryId;
    retry.onclick = () => {
      const id = retryId;
      dialog.close();
      const button = element<HTMLButtonElement>(`#serverRows [data-server-action="install"][data-id="${CSS.escape(id)}"]`);
      if (button) void runServerUpdate(id, button);
    };
    if (!dialog.open) dialog.showModal();
  }

  element<HTMLButtonElement>('#serverUpdateClose')?.addEventListener('click', () => element<HTMLDialogElement>('#serverUpdateDialog')?.close());
  element<HTMLDialogElement>('#serverUpdateDialog')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) (event.currentTarget as HTMLDialogElement).close();
  });

  return { runServerUpdate, showServerUpdateDialog };
}
