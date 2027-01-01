import { panelText } from '../shared/language/panel';
import { ApiHttpError, ApiNetworkError } from '../shared/api';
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
    const idleLabel = button.dataset.idleLabel || panelText('panel.updateTo', { version: desired });
    state.serverUpdateProgress[id] = { label: panelText('panel.installingAndSyncingTheManagedNode'), idleLabel, phase: 'running' };
    const selector = `#serverRows [data-server-action="install"][data-id="${CSS.escape(id)}"]`;
    const findButton = (): HTMLButtonElement | null => element<HTMLButtonElement>(selector);
    const paintProgress = (text: string, succeeded?: boolean): void => {
      const done = succeeded !== undefined;
      state.serverUpdateProgress[id] = { label: text, idleLabel, phase: done ? 'done' : 'running', succeeded };
      const current = findButton() || button;
      current.disabled = true;
      current.classList.toggle('is-running', !done);
      const fill = current.querySelector<HTMLElement>('.server-install-fill');
      const label = current.querySelector<HTMLElement>('.server-install-label');
      if (fill) fill.style.width = done ? '100%' : '34%';
      if (label) label.textContent = text;
    };

    paintProgress(panelText('panel.installingAndSyncingTheManagedNode'));
    let result: InstallResult | null = null;
    let error = '';
    let outcomeUnknown = false;
    try { result = await api(`/api/v1/servers/${encodeURIComponent(id)}/install`, { method: 'POST', body: '{}' }) as InstallResult; }
    catch (reason) {
      error = messageFrom(reason) || panelText('panel.unknownError');
      outcomeUnknown = reason instanceof ApiNetworkError || (reason instanceof ApiHttpError && (reason.outcomeUnknown || ([502, 503, 504].includes(reason.status) && !reason.hasDetail)));
    }

    const preflightConflict = (error || result?.output || '').includes('AVATUN_IPSEC_CONFLICT:');
    if (!preflightConflict) paintProgress(panelText('panel.verifyingInstallation'));
    for (let attempt = 0; !preflightConflict && attempt < 8; attempt += 1) {
      try { await refreshAll(); } catch { /* Recheck server state on the next attempt. */ }
      const currentVersion = state.serverStatus.find((item) => item.id === id)?.app_version;
      if (currentVersion === desired || attempt === 7) break;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    const status = state.serverStatus.find((item) => item.id === id);
    const verifiedVersion = result?.ok === true ? result.app_version : undefined;
    if (status && verifiedVersion) status.app_version = verifiedVersion;
    const installed = status?.app_version || verifiedVersion || panelText('panel.unknown');
    const upToDate = installed === desired;
    const succeeded = !error && result?.ok === true && verifiedVersion === desired && upToDate;
    const details = error || result?.output || '';
    paintProgress(succeeded ? panelText('panel.updateComplete') : outcomeUnknown ? panelText('panel.managedUpdateOutcomeUnknown') : panelText('panel.updateFailed'), succeeded);
    const finalButton = findButton() || button;
    const finalFill = finalButton.querySelector<HTMLElement>('.server-install-fill');
    if (finalFill) finalFill.style.background = succeeded ? 'linear-gradient(90deg,#087f78,#20b89f)' : 'linear-gradient(90deg,#a83d44,#e35c64)';
    await new Promise((resolve) => setTimeout(resolve, 450));

    if (preflightConflict) {
      showServerUpdateDialog({ title: panelText('panel.updateStoppedDueToAnIpsec'), subtitle: id,
        body: panelText('panel.avameshDetectedAStrongswanConflictReview'),
        details });
    } else if (succeeded) {
      showServerUpdateDialog({ title: panelText('panel.updateSuccessful'), subtitle: `${id} · avameshsystem ${desired}`, body: panelText('panel.theInstallerFinishedSuccessfullyVersionVerified', { value: desired }) });
    } else if (outcomeUnknown) {
      showServerUpdateDialog({ title: panelText('panel.managedUpdateOutcomeUnknown'), subtitle: panelText('panel.currentVersion2', { v0: id, v1: installed }), body: panelText('panel.managedUpdateCheckBeforeRetry'), details });
    } else if (error || result?.ok === false) {
      const versionNote = upToDate ? panelText('panel.theVersionWasAlreadyThatAlone', { value: desired }) : panelText('panel.theServerReportedVersionExpected', { v0: installed, v1: desired });
      showServerUpdateDialog({ title: panelText('panel.updateIncomplete'), subtitle: panelText('panel.installationStopped', { value: id }), body: panelText('panel.theInstallerStoppedWithAnError', { value: versionNote }), details, retryId: id });
    } else {
      showServerUpdateDialog({ title: panelText('panel.updateIncomplete'), subtitle: panelText('panel.currentVersion2', { v0: id, v1: installed }), body: panelText('panel.theInstallerFinishedButTheExpected'), details, retryId: id });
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
