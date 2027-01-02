import { panelText, setPanelText } from '../shared/language/panel';
import { escapeHtml } from '../shared/html';

type MfaStatus = { required?: boolean; enabled?: boolean };
type MfaResponse = {
  role?: string;
  username?: string;
  qr_svg_base64?: string;
  secret?: string;
  recovery_codes?: string[];
};
type MfaState = { role: string; username: string | null; mfaStatus: MfaStatus | null };
type ApiClient = (path: string, options?: RequestInit) => Promise<any>;
type MfaDependencies = {
  state: MfaState;
  api: ApiClient;
  page: (name: string) => void;
  refreshAll: () => Promise<void>;
};

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}
function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createMfaSecurity({ state, api, page, refreshAll }: MfaDependencies) {
  function showRecoveryCodes(codes: string[] = []): void {
    const output = element<HTMLElement>('#mfaRecoveryCodes');
    const panel = element<HTMLElement>('#mfaRecoveryPanel');
    if (!output || !panel) return;
    output.innerHTML = codes.map((code) => `<code>${escapeHtml(code)}</code>`).join('');
    panel.hidden = false;
  }

  async function loadMfaSecurity(): Promise<void> {
    try {
      const data = await api('/api/v1/auth/mfa') as MfaStatus;
      state.mfaStatus = data;
      const info = element<HTMLElement>('#mfaSecurityInfo');
      setPanelText(info, () => data.required ? panelText('panel.administratorsMustUseTwoFactorAuthentication') : panelText('panel.youCanEnableTwoFactorAuthentication'));
      const secure = location.protocol === 'https:';
      const setHidden = (selector: string, hidden: boolean): void => { const node = element<HTMLElement>(selector); if (node) node.hidden = hidden; };
      setHidden('#mfaHttpsNotice', secure);
      setHidden('#mfaTlsAction', secure || state.role === 'mfa_verify');
      setHidden('#mfaBeginForm', Boolean(data.enabled) || state.role === 'mfa_verify' || !secure);
      setHidden('#mfaCurrentPasswordField', state.role === 'mfa_setup');
      setHidden('#mfaEnrollment', true);
      setHidden('#mfaVerifySessionForm', state.role !== 'mfa_verify');
      setHidden('#mfaEnabledActions', !data.enabled || state.role === 'mfa_verify');
      setHidden('#mfaDisableForm', Boolean(data.required) || !data.enabled);
    } catch (error) {
      const info = element<HTMLElement>('#mfaSecurityInfo');
      if (info) info.textContent = messageFrom(error);
    }
  }

  element<HTMLButtonElement>('#mfaTlsSettingsButton')?.addEventListener('click', () => page('settings'));
  element<HTMLFormElement>('#mfaBeginForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = element<HTMLElement>('#mfaActionMessage');
    if (message) message.textContent = '';
    try {
      const password = element<HTMLInputElement>('#mfaCurrentPassword')?.value || '';
      const result = await api('/api/v1/auth/mfa', { method: 'POST', body: JSON.stringify({ action: 'begin', current_password: password }) }) as MfaResponse;
      const qr = element<HTMLImageElement>('#mfaQr');
      const key = element<HTMLElement>('#mfaManualKey');
      const form = element<HTMLElement>('#mfaBeginForm');
      const enrollment = element<HTMLElement>('#mfaEnrollment');
      if (qr) qr.src = `data:image/svg+xml;base64,${result.qr_svg_base64 || ''}`;
      if (key) key.textContent = result.secret || '';
      if (form) form.hidden = true;
      if (enrollment) enrollment.hidden = false;
    } catch (error) {
      if (message) message.textContent = messageFrom(error);
    }
  });

  element<HTMLFormElement>('#mfaConfirmForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const form = event.currentTarget as HTMLFormElement;
      const result = await api('/api/v1/auth/mfa', { method: 'POST', body: JSON.stringify({ action: 'confirm', code: new FormData(form).get('code') }) }) as MfaResponse;
      state.role = result.role || state.role;
      showRecoveryCodes(result.recovery_codes);
      const enrollment = element<HTMLElement>('#mfaEnrollment');
      const enabled = element<HTMLElement>('#mfaEnabledActions');
      const message = element<HTMLElement>('#mfaActionMessage');
      if (enrollment) enrollment.hidden = true;
      if (enabled) enabled.hidden = true;
      if (message) message.textContent = panelText('panel.twoFactorAuthenticationEnabled');
    } catch (error) {
      const message = element<HTMLElement>('#mfaEnrollMessage');
      if (message) message.textContent = messageFrom(error);
    }
  });

  element<HTMLFormElement>('#mfaVerifySessionForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const form = event.currentTarget as HTMLFormElement;
      const result = await api('/api/v1/auth/mfa', { method: 'POST', body: JSON.stringify({ action: 'verify-session', code: new FormData(form).get('code') }) }) as MfaResponse;
      state.role = result.role || state.role;
      state.username = result.username || state.username;
      page('overview');
      await refreshAll();
    } catch (error) {
      const message = element<HTMLElement>('#mfaVerifyMessage');
      if (message) message.textContent = messageFrom(error);
    }
  });

  element<HTMLFormElement>('#mfaRotateForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    try {
      const result = await api('/api/v1/auth/mfa', { method: 'POST', body: JSON.stringify({ action: 'rotate-recovery', code: new FormData(form).get('code') }) }) as MfaResponse;
      showRecoveryCodes(result.recovery_codes);
      form.reset();
    } catch (error) {
      const message = element<HTMLElement>('#mfaActionMessage');
      if (message) message.textContent = messageFrom(error);
    }
  });

  element<HTMLFormElement>('#mfaDisableForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!window.confirm(panelText('panel.disableTwoFactorAuthenticationForThis'))) return;
    const form = event.currentTarget as HTMLFormElement;
    try {
      const values = Object.fromEntries(new FormData(form));
      await api('/api/v1/auth/mfa', { method: 'POST', body: JSON.stringify({ action: 'disable', ...values }) });
      const message = element<HTMLElement>('#mfaActionMessage');
      if (message) message.textContent = panelText('panel.twoFactorAuthenticationDisabled');
      await loadMfaSecurity();
    } catch (error) {
      const message = element<HTMLElement>('#mfaActionMessage');
      if (message) message.textContent = messageFrom(error);
    }
  });

  element<HTMLButtonElement>('#mfaRecoveryDone')?.addEventListener('click', () => {
    const panel = element<HTMLElement>('#mfaRecoveryPanel');
    if (panel) panel.hidden = true;
    if (state.role === 'mfa_setup') state.role = 'admin';
    page('overview');
    void refreshAll();
  });

  return { loadMfaSecurity };
}
