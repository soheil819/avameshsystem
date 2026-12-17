import { panelText } from '../shared/language/panel';
type ResourceSettings = {
  telegram_resource_metrics?: string[];
  telegram_resources_enabled?: boolean;
};
type Dependencies = {
  getSettings: (id: string) => ResourceSettings | undefined;
  api: (path: string, options?: RequestInit) => Promise<unknown>;
  refreshAll: () => Promise<void>;
};

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}
function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createResourceReport({ getSettings, api, refreshAll }: Dependencies) {
  function openResourceReportDialog(id: string): void {
    const settings = getSettings(id);
    const selected = new Set(settings?.telegram_resource_metrics || ['cpu', 'memory', 'swap', 'disk', 'network']);
    const dialog = element<HTMLDialogElement>('#resourceReportDialog');
    const form = element<HTMLFormElement>('#resourceReportForm');
    if (!dialog || !form) return;
    const serverId = form.elements.namedItem('server_id') as HTMLInputElement | null;
    const enabled = form.elements.namedItem('enabled') as HTMLInputElement | null;
    if (serverId) serverId.value = id;
    const subtitle = element<HTMLElement>('#resourceReportSubtitle');
    if (subtitle) subtitle.textContent = panelText('panel.selectReportMetrics', { value: id === 'local' ? panelText('panel.coreServer') : id });
    if (enabled) enabled.checked = settings?.telegram_resources_enabled !== false;
    form.querySelectorAll<HTMLInputElement>('input[name="metric"]').forEach((input) => {
      input.checked = selected.has(input.value);
    });
    const message = element<HTMLElement>('#resourceReportMessage');
    if (message) message.textContent = '';
    dialog.showModal();
  }

  element<HTMLButtonElement>('#resourceReportCancel')?.addEventListener('click', () => {
    element<HTMLDialogElement>('#resourceReportDialog')?.close();
  });
  element<HTMLDialogElement>('#resourceReportDialog')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) (event.currentTarget as HTMLDialogElement).close();
  });
  element<HTMLFormElement>('#resourceReportForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const serverId = (form.elements.namedItem('server_id') as HTMLInputElement | null)?.value || '';
    const enabled = (form.elements.namedItem('enabled') as HTMLInputElement | null)?.checked ?? true;
    const metrics = [...form.querySelectorAll<HTMLInputElement>('input[name="metric"]:checked')].map((input) => input.value);
    const button = element<HTMLButtonElement>('#resourceReportSubmit');
    const message = element<HTMLElement>('#resourceReportMessage');
    if (!button || !message) return;
    button.disabled = true;
    message.textContent = panelText('panel.savingSettings');
    try {
      await api('/api/v1/servers/resources', {
        method: 'POST',
        body: JSON.stringify({ server_id: serverId, telegram_resources_enabled: enabled, telegram_resource_metrics: metrics }),
      });
      element<HTMLDialogElement>('#resourceReportDialog')?.close();
      await refreshAll();
    } catch (error) {
      message.textContent = messageFrom(error);
    } finally {
      button.disabled = false;
    }
  });

  return { openResourceReportDialog };
}
