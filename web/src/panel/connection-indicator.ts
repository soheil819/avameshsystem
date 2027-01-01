// Display only. The monitor owns transport state and refresh timing.
const connectionLabels = {
  syncing: 'در حال همگام‌سازی…',
  live: 'پایش زندهٔ تونل‌ها فعال است',
  retrying: 'اتصال زندهٔ تونل قطع شد؛ تلاش دوباره…',
  polling: 'پایش فعال · منابع زنده، وضعیت تونل هر ۱۰ ثانیه',
  failed: 'اتصال ناموفق',
};

export function showConnection(state: keyof typeof connectionLabels): void {
  const indicator = document.querySelector<HTMLElement>('#connection');
  if (!indicator) return;
  indicator.dataset.state = state;
  indicator.dataset.i18n = 'connection.' + state;
  indicator.textContent = window.avatunLanguage?.t(indicator.dataset.i18n) || connectionLabels[state];
}
