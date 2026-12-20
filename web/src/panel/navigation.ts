export const labels: Record<string, string> = {
  overview: 'نمای کلی',
  traffic: 'مصرف ترافیک',
  tunnels: 'تونل‌ها',
  forwards: 'پورت‌فوروارد',
  'proxy-lines': 'خطوط پروکسی',
  mesh: 'نقشه Mesh',
  servers: 'سرورها',
  accounts: 'مدیران پنل',
  assistant: 'دستیار آوامش',
  mcp: 'اتصال MCP',
  settings: 'تنظیمات',
  security: 'امنیت حساب',
};

const subtitles: Record<string, string> = {
  overview: 'وضعیت زنده تونل‌ها و گره‌های شبکه',
  traffic: 'مصرف تجمعی سرورها، تونل‌ها و Port Forwardها',
  tunnels: 'مدیریت، سلامت و عملیات تونل‌ها',
  mesh: 'نمایش گرافیکی گره‌ها و پیوندهای شبکه',
  servers: 'ثبت، اتصال و نصب پنل روی سرورها',
  accounts: 'مدیریت حساب‌ها و دسترسی‌های پنل',
  forwards: 'فوروارد و توزیع TCP روی مسیرهای تونلی',
  'proxy-lines': 'مدیریت خطوط پروکسی و فورواردهای آن‌ها',
  assistant: 'گفتگو و بررسی تغییرات پیشنهادی',
  mcp: 'راهنمای اتصال Codex و تأیید درخواست‌ها',
  settings: 'دامنه، گواهی TLS، ربات، به‌روزرسانی و امنیت حساب',
};

type NavigationState = {
  role: string;
  page: string;
  routedMesh: unknown;
  routedMeshBusy: boolean;
};

type NavigationActions = {
  onPageChange?: () => void;
  refreshRoutedMeshStatus: () => void;
  renderOverviewGlobe: () => void;
  loadMfaSecurity: () => void;
  loadPanelTls: () => void;
  loadTelegramSettings: () => void;
  loadGithubUpdate: () => void;
  loadGithubSettings: () => void;
};

export function createPageNavigator(state: NavigationState, actions: NavigationActions): (name: string) => void {
  return (requestedName: string): void => {
    const meshApply = document.querySelector<HTMLElement>('#meshRoutedApply');
    if (meshApply) meshApply.hidden = state.role !== 'admin';

    let name = requestedName;
    if (name === 'security') name = 'settings';
    if (!labels[name]) name = 'overview';
    if (['mfa_setup', 'mfa_verify'].includes(state.role) && name !== 'settings') name = 'settings';

    const adminOnly = ['accounts', 'assistant', 'mcp'];
    if (adminOnly.includes(name) && state.role !== 'admin') name = 'overview';
    state.page = name;
    document.querySelectorAll<HTMLButtonElement>('[data-page]').forEach((button) => {
      button.hidden = ['mfa_setup', 'mfa_verify'].includes(state.role) && button.dataset.page !== 'settings'
        || adminOnly.includes(button.dataset.page ?? '') && state.role !== 'admin';
      button.classList.toggle('active', button.dataset.page === name);
      if (button.dataset.page === name) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    document.querySelectorAll<HTMLElement>('[data-page-view]').forEach((view) => {
      view.hidden = view.dataset.pageView !== name;
    });

    // Reveal deep links in the horizontal rail without moving the page vertically.
    const nav = document.querySelector<HTMLElement>('#nav');
    if (nav && nav.scrollWidth > nav.clientWidth) {
      const current = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (current) {
        const rail = nav.getBoundingClientRect(), item = current.getBoundingClientRect();
        if (item.left < rail.left || item.right > rail.right) {
          nav.scrollBy({ left: (item.left + item.right - rail.left - rail.right) / 2 });
        }
      }
    }

    const pageTitle = document.querySelector<HTMLElement>('#pageTitle');
    if (pageTitle) {
      pageTitle.dataset.i18n = 'nav.' + name;
      pageTitle.textContent = window.avatunLanguage?.t(pageTitle.dataset.i18n) || labels[name];
    }
    const subtitle = document.querySelector<HTMLElement>('#subtitle');
    if (subtitle) {
      subtitle.dataset.i18n = 'subtitle.' + name;
      subtitle.textContent = window.avatunLanguage?.t(subtitle.dataset.i18n) || subtitles[name];
    }
    location.hash = name;
    actions.onPageChange?.();

    if (name === 'overview') actions.renderOverviewGlobe();
    if (name !== 'settings') return;

    actions.loadMfaSecurity();
    const isAdmin = state.role === 'admin';
    const isMfaSetup = state.role === 'mfa_setup';
    document.querySelectorAll<HTMLElement>('.settings-admin-only').forEach((item) => {
      item.hidden = !isAdmin;
    });
    const panelTlsCard = document.querySelector<HTMLElement>('#panelTlsCard');
    if (panelTlsCard) panelTlsCard.hidden = !(isAdmin || isMfaSetup);

    if (isAdmin) {
      actions.loadPanelTls();
      actions.loadTelegramSettings();
      actions.loadGithubUpdate();
      actions.loadGithubSettings();
    } else if (isMfaSetup) {
      actions.loadPanelTls();
    }
  };
}
