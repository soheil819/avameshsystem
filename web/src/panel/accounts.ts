import { escapeHtml } from '../shared/html';

type Account = { name: string; role: string; totp_enabled?: boolean };
type AccountState = { username: string | null };
type ApiClient = (path: string, options?: RequestInit) => Promise<any>;

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}
function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createAccountsFeature(api: ApiClient, state: AccountState) {
  async function loadAccounts(): Promise<void> {
    const rows = element<HTMLElement>('#accountRows');
    if (!rows) return;
    try {
      const result = await api('/api/v1/admin/accounts', { method: 'POST', body: JSON.stringify({ action: 'list' }) }) as { items?: Account[] };
      rows.innerHTML = (result.items || []).map((account) => {
        const name = escapeHtml(account.name);
        const role = escapeHtml(account.role);
        const resetMfa = account.name !== state.username ? `<button class="ghost" data-reset-mfa="${name}">بازنشانی MFA</button> ` : '';
        const mfa = account.totp_enabled ? '<span class="pill up">MFA فعال</span>' : '<span class="pill warn">MFA خاموش</span>';
        return `<div class="account-list-row"><div class="account-list-identity"><bdi>${name}</bdi><span class="pill"><bdi>${role}</bdi></span>${mfa}</div><div class="account-list-actions">${resetMfa}<button class="ghost" data-password="${name}">تغییر گذرواژه</button></div><div class="account-list-revoke"><button class="danger" data-revoke="${name}">لغو دسترسی</button></div></div>`;
      }).join('') || '<p class="empty">کاربری ثبت نشده</p>';
    } catch (error) {
      rows.textContent = messageFrom(error);
    }
  }

  element<HTMLFormElement>('#accountForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const data = Object.fromEntries(new FormData(form));
    const message = element<HTMLElement>('#accountMessage');
    try {
      await api('/api/v1/admin/accounts', { method: 'POST', body: JSON.stringify({ ...data, action: 'create' }) });
      if (message) message.textContent = 'کاربر ساخته شد.';
      form.reset();
      await loadAccounts();
    } catch (error) {
      if (message) message.textContent = messageFrom(error);
    }
  });

  element<HTMLElement>('#accountRows')?.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const revoke = target.closest<HTMLElement>('[data-revoke]');
    const passwordButton = target.closest<HTMLElement>('[data-password]');
    const reset = target.closest<HTMLElement>('[data-reset-mfa]');
    try {
      if (reset && window.confirm(`ورود دومرحله‌ای ${reset.dataset.resetMfa} بازنشانی شود؟ نشست‌های او لغو می‌شوند.`)) {
        await api('/api/v1/admin/accounts', { method: 'POST', body: JSON.stringify({ action: 'mfa-reset', name: reset.dataset.resetMfa }) });
        await loadAccounts();
        return;
      }
      if (passwordButton) {
        const password = window.prompt('گذرواژه جدید (حداقل ۱۲ نویسه):');
        if (!password) return;
        await api('/api/v1/admin/accounts', { method: 'POST', body: JSON.stringify({ action: 'password', name: passwordButton.dataset.password, password }) });
        await loadAccounts();
        return;
      }
      if (revoke && window.confirm(`دسترسی ${revoke.dataset.revoke} لغو شود؟`)) {
        await api('/api/v1/admin/accounts', { method: 'POST', body: JSON.stringify({ action: 'revoke', name: revoke.dataset.revoke }) });
        await loadAccounts();
      }
    } catch (error) {
      window.alert(messageFrom(error));
    }
  });

  return { loadAccounts };
}
