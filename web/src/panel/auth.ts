import { labels } from './navigation';

type AuthState = {
  role: string;
  username: string | null;
  mfaChallenge: string | null;
};

type ApiClient = (path: string, options?: RequestInit) => Promise<any>;

type AuthDependencies = {
  state: AuthState;
  api: ApiClient;
  page: (name: string) => void;
  loadMfaSecurity: () => Promise<void>;
  refreshAll: () => Promise<void>;
  loadGithubSidebar: () => Promise<void>;
  checkPanelGithubUpdate: () => Promise<any>;
  renderGithubUpdate: (data: any) => void;
  panelVersion: () => string;
  onSigned?: () => void;
  onLogout?: () => void;
};

function setHidden(selector: string, hidden: boolean): void {
  const element = document.querySelector<HTMLElement>(selector);
  if (element) element.hidden = hidden;
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createAuthentication({
  state,
  api,
  page,
  loadMfaSecurity,
  refreshAll,
  loadGithubSidebar,
  checkPanelGithubUpdate,
  renderGithubUpdate,
  panelVersion,
  onSigned,
  onLogout,
}: AuthDependencies) {
  function showLogin(): void {
    onLogout?.();
    setHidden('#app', true);
    setHidden('#loginView', false);
    state.mfaChallenge = null;
    setHidden('#loginCredentials', false);
    setHidden('#loginMfaField', true);
    const code = document.querySelector<HTMLInputElement>('#loginMfaCode');
    if (code) code.required = false;
    const submit = document.querySelector<HTMLButtonElement>('#loginSubmit');
    if (submit) submit.textContent = 'ورود امن';
  }

  function signed(): void {
    setHidden('#loginView', true);
    setHidden('#app', false);
    onSigned?.();
  }

  async function finishAuthentication(data: Record<string, any>): Promise<void> {
    state.username = data.username || state.username;
    state.role = data.role;

    if (['mfa_setup', 'mfa_verify'].includes(state.role)) {
      signed();
      page('security');
      await loadMfaSecurity();
      return;
    }

    try {
      await window.avatunTheme?.load?.();
    } catch (error) {
      console.warn('theme load failed', error);
    }

    // Keep the login screen visible until the account palette is applied. Revealing
    // the app first flashes the default green theme while the settings request runs.
    signed();
    const hash = location.hash.slice(1);
    page(labels[hash] ? hash : 'overview');
    await refreshAll();
    void loadGithubSidebar();
    if (state.role === 'admin') {
      void checkPanelGithubUpdate().catch((error: unknown) => renderGithubUpdate({
        state: 'error',
        current_version: panelVersion(),
        update_available: false,
        error: messageFrom(error),
      }));
    }
  }

  const loginForm = document.querySelector<HTMLFormElement>('#loginForm');
  loginForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorOutput = document.querySelector<HTMLElement>('#loginError');
    if (errorOutput) errorOutput.textContent = '';
    const form = new FormData(loginForm);
    const code = document.querySelector<HTMLInputElement>('#loginMfaCode');

    try {
      if (state.mfaChallenge) {
        const data = await api('/api/v1/auth/mfa/verify', {
          method: 'POST',
          body: JSON.stringify({ challenge: state.mfaChallenge, code: code?.value }),
        });
        state.mfaChallenge = null;
        await finishAuthentication(data);
        return;
      }

      const data = await api('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: form.get('username'), password: form.get('password') }),
      });
      if (data.mfa_required) {
        state.mfaChallenge = data.challenge;
        setHidden('#loginCredentials', true);
        setHidden('#loginMfaField', false);
        if (code) {
          code.required = true;
          code.focus();
        }
        const submit = document.querySelector<HTMLButtonElement>('#loginSubmit');
        if (submit) submit.textContent = 'تأیید کد';
        return;
      }
      await finishAuthentication(data);
    } catch (error) {
      if (errorOutput) errorOutput.textContent = messageFrom(error);
      if (state.mfaChallenge && code) {
        code.value = '';
        code.focus();
      }
    }
  });

  document.querySelector<HTMLButtonElement>('#logout')?.addEventListener('click', async () => {
    try {
      await api('/api/v1/auth/logout', { method: 'POST', body: '{}' });
    } catch {
      // Always return to the login screen, even when the session already expired.
    }
    showLogin();
  });

  return { showLogin, signed, finishAuthentication };
}
