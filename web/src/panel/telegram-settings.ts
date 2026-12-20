import { panelText, setPanelText } from '../shared/language/panel';
type TelegramSettings = {
  configured?: boolean;
  service_state?: string;
  bot_state?: string;
  bot_error?: string;
  bot_updated_at?: number;
  admin_ids?: number[];
};

type SaveResponse = TelegramSettings & { restart_requested_at?: number };
type ApiClient = (path: string, options?: RequestInit) => Promise<any>;

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}

export function createTelegramSettings(api: ApiClient) {
  function renderStatus(data: TelegramSettings): void {
    const pill = element<HTMLElement>('#telegramSettingsState');
    if (!pill) return;
    if (!data.configured) { pill.className = 'pill warn'; setPanelText(pill, () => panelText('panel.botNotConfigured')); return; }
    if (data.service_state !== 'active') { pill.className = 'pill down'; setPanelText(pill, () => panelText('panel.botServiceStopped')); return; }
    if (data.bot_state === 'ready') { pill.className = 'pill up'; setPanelText(pill, () => panelText('panel.botActiveReady')); }
    else if (data.bot_state === 'starting') { pill.className = 'pill warn'; pill.textContent = panelText('panel.botStarting'); }
    else if (data.bot_state === 'retrying') { pill.className = 'pill down'; setPanelText(pill, () => panelText('panel.telegramConnectionFailedRetrying')); }
    else if (data.bot_state === 'stale') { pill.className = 'pill down'; setPanelText(pill, () => panelText('panel.botStatusOutOfDate')); }
    else { pill.className = 'pill warn'; setPanelText(pill, () => panelText('panel.serviceActiveCheckingTelegramConnection')); }
  }

  async function loadTelegramSettings(): Promise<void> {
    try {
      const data = await api('/api/v1/settings/telegram') as TelegramSettings;
      renderStatus(data);
      const adminIds = element<HTMLInputElement>('#telegramSettingsForm [name="admin_ids"]');
      if (adminIds) adminIds.value = (data.admin_ids || []).join(', ');
    } catch (error) {
      const pill = element<HTMLElement>('#telegramSettingsState');
      if (pill) { pill.className = 'pill down'; pill.textContent = panelText('panel.statusUnavailable2'); }
      const message = element<HTMLElement>('#telegramSettingsMessage');
      if (message) message.textContent = messageFrom(error);
    }
  }

  async function waitUntilReady(requestedAt: number): Promise<void> {
    for (let index = 0; index < 25; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      try {
        const status = await api('/api/v1/settings/telegram') as TelegramSettings;
        renderStatus(status);
        if (status.bot_state === 'ready' && Number(status.bot_updated_at) >= requestedAt) {
          const message = element<HTMLElement>('#telegramSettingsMessage');
          if (message) message.textContent = panelText('panel.botConnectedToTelegramAndReady');
          return;
        }
        if (status.bot_state === 'ready') {
          const pill = element<HTMLElement>('#telegramSettingsState');
          if (pill) { pill.className = 'pill warn'; pill.textContent = panelText('panel.botRestarting'); }
        }
        if (status.bot_state === 'retrying') {
          const message = element<HTMLElement>('#telegramSettingsMessage');
          const reason = status.bot_error ? ` (${status.bot_error})` : '';
          if (message) message.textContent = panelText('panel.theBotCouldnTConnectTo', { value: reason });
          return;
        }
        const message = element<HTMLElement>('#telegramSettingsMessage');
        if (message) message.textContent = panelText('panel.settingsSavedWaitingForTheBot');
      } catch (error) {
        const message = element<HTMLElement>('#telegramSettingsMessage');
        if (message) message.textContent = panelText('panel.settingsSavedButBotStatusCouldn', { value: messageFrom(error) });
        return;
      }
    }
    const message = element<HTMLElement>('#telegramSettingsMessage');
    if (message) message.textContent = panelText('panel.startupTookLongerThan20Seconds');
  }

  element<HTMLFormElement>('#telegramSettingsForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const data = new FormData(form);
    const button = element<HTMLButtonElement>('#telegramSettingsSubmit');
    const message = element<HTMLElement>('#telegramSettingsMessage');
    const pill = element<HTMLElement>('#telegramSettingsState');
    if (!button || !message || !pill) return;
    const ids = String(data.get('admin_ids') || '').split(',').map((value) => Number(value.trim()));
    if (!ids.length || ids.some((value) => !Number.isSafeInteger(value) || value <= 0)) {
      message.textContent = panelText('panel.enterValidNumericIdsSeparatedBy');
      return;
    }

    button.disabled = true;
    button.textContent = panelText('panel.saving');
    message.textContent = panelText('panel.savingSettingsSecurely');
    try {
      const result = await api('/api/v1/settings/telegram', {
        method: 'POST',
        body: JSON.stringify({ bot_token: String(data.get('bot_token') || '').trim(), admin_ids: ids }),
      }) as SaveResponse;
      (form.elements.namedItem('bot_token') as HTMLInputElement).value = '';
      (form.elements.namedItem('admin_ids') as HTMLInputElement).value = (result.admin_ids || []).join(', ');
      pill.className = 'pill warn';
      pill.textContent = panelText('panel.botStarting');
      message.textContent = panelText('panel.settingsSavedWaitingForTheBot');
      await waitUntilReady(Number(result.restart_requested_at) || Date.now() / 1000);
    } catch (error) {
      pill.className = 'pill down';
      pill.textContent = panelText('panel.saveFailed');
      message.textContent = messageFrom(error);
    } finally {
      button.disabled = false;
      button.textContent = panelText('panel.saveAndRestartBot');
    }
  });

  return { loadTelegramSettings };
}
