import { panelHtml, panelLocale, panelText, setPanelText } from '../shared/language/panel';
import { escapeHtml } from '../shared/html';

type GithubUpdate = {
  channel?: "stable" | "beta";
  state?: 'available' | 'installing' | 'error' | 'current' | 'checking' | 'updated' | string;
  current_version?: string;
  latest_version?: string;
  update_available?: boolean;
  checked_at?: number;
  error?: string;
  backhaul_upgrade_skipped?: boolean;
};

const backhaulUpgradeNotice = () => panelText('panel.theCurrentBackhaulVersionWasKept');
// Older updaters pass the release installer's marker-derived notice through error.
const legacyBackhaulErrorPrefix = 'RuntimeError: Backhaul upgrade skipped: existing runtime preserved.\n';

function hasLegacyBackhaulNotice(data: GithubUpdate): boolean {
  return data.error?.startsWith(legacyBackhaulErrorPrefix) === true;
}

type GithubGoal = {
  url?: string;
  title?: string;
  closed_issues?: number;
  open_issues?: number;
  due_on?: string;
};

type GithubOverview = {
  configured?: boolean;
  error?: string;
  stars?: number;
  goal_count?: number;
  goals?: GithubGoal[];
};

type GithubSettings = { configured?: boolean };
type PanelState = { role: string; page: string; panelUpdateStatus: GithubUpdate | null };
type ApiClient = (path: string, options?: RequestInit) => Promise<any>;

type GithubDependencies = {
  state: PanelState;
  api: ApiClient;
  page: (name: string) => void;
  panelVersion: () => string;
  refreshAll: () => Promise<void>;
  renderServers: () => void;
};

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}

export function safeGithubUrl(value: unknown, fallback: string): string {
  const url = String(value || '');
  return url.startsWith('https://github.com/') ? url : fallback;
}

export function createGithubFeatures({ state, api, page, panelVersion, refreshAll, renderServers }: GithubDependencies) {
  let latestOverview: GithubOverview | undefined;

  async function readGithubUpdate(): Promise<GithubUpdate> {
    const data = await api('/api/v1/updates') as GithubUpdate;
    if (state.role !== 'admin' || data.backhaul_upgrade_skipped !== undefined || data.state === 'installing') return data;
    // The restored panel serves the rollback marker in its HTML independently of check().
    try {
      const response = await fetch('/', { cache: 'no-store' });
      if (response.ok && response.headers.get('Content-Type')?.startsWith('text/html')) {
        const html = await response.text();
        data.backhaul_upgrade_skipped = html.startsWith('<!-- tunnelmgr:backhaul-upgrade-skipped -->\n')
          || hasLegacyBackhaulNotice(data);
      }
    } catch {
      // Keep the last known warning while the panel reconnects.
    }
    return data;
  }

  function renderGithubUpdate(data: GithubUpdate): void {
    const legacyNotice = hasLegacyBackhaulNotice(data);
    const channelSelect = element<HTMLSelectElement>('#githubUpdateChannel');
    if (channelSelect) {
      if (data.channel) channelSelect.value = data.channel;
      channelSelect.disabled = state.role !== 'admin' || data.state === 'installing';
    }
    data = {
      ...data,
      error: legacyNotice ? data.error?.slice(legacyBackhaulErrorPrefix.length) : data.error,
      backhaul_upgrade_skipped: data.backhaul_upgrade_skipped ?? (legacyNotice || state.panelUpdateStatus?.backhaul_upgrade_skipped),
    };
    state.panelUpdateStatus = data;
    const pill = element<HTMLElement>('#githubUpdateState');
    const message = element<HTMLElement>('#githubUpdateMessage');
    const button = element<HTMLButtonElement>('#githubUpdateButton');
    const notice = element<HTMLElement>('#panelUpdateNotice');
    const noticeText = element<HTMLElement>('#panelUpdateNoticeText');
    if (!pill || !message || !button || !notice || !noticeText) return;

    button.hidden = false;
    button.disabled = data.state === 'installing';
    button.textContent = data.update_available ? panelText('panel.installTheNewVersionOnCore') : panelText('panel.checkForUpdatesAndUpdateCore');
    if (data.state === 'available') {
      pill.className = 'pill warn';
      pill.textContent = panelText('panel.updateAvailable');
      message.textContent = panelText('panel.currentVersion', { current: data.current_version || '', channel: data.channel === 'beta' ? panelText('panel.betaChannel') : panelText('panel.stableChannel'), latest: data.latest_version || '' });
    } else if (data.state === 'installing') {
      pill.className = 'pill warn';
      pill.textContent = panelText('panel.installing');
      message.textContent = panelText('panel.thePanelWillRestartAfterThe');
    } else if (data.state === 'error') {
      pill.className = 'pill down';
      pill.textContent = panelText('panel.checkFailed');
      message.textContent = data.error || panelText('panel.couldnTConnectToGithub');
    } else if (data.state === 'current' || data.state === 'updated') {
      pill.className = data.backhaul_upgrade_skipped ? 'pill warn' : 'pill up';
      pill.textContent = data.backhaul_upgrade_skipped ? panelText('panel.panelIsUpToDate') : panelText('panel.upToDate');
      message.textContent = panelText('panel.versionInstalled', { version: data.current_version || '' });
    } else {
      pill.className = 'pill';
      pill.textContent = panelText('panel.checking2');
      message.textContent = panelText('panel.checkingGithubForUpdatesInThe');
    }

    const available = state.role === 'admin' && data.update_available === true && data.state === 'available';
    const showBackhaulNotice = state.role === 'admin' && data.backhaul_upgrade_skipped && data.state !== 'installing';
    notice.hidden = !available && !showBackhaulNotice;
    const noticeButton = element<HTMLButtonElement>('#panelUpdateNoticeButton');
    if (noticeButton) noticeButton.hidden = !available;
    if (showBackhaulNotice) message.textContent += ` ${backhaulUpgradeNotice()}`;
    if (available) noticeText.textContent = panelText('panel.versionIsAvailableOnGithubThe', { latest: data.latest_version ?? '', current: data.current_version ?? '', notice: showBackhaulNotice ? ` ${backhaulUpgradeNotice()}` : '' });
    else if (showBackhaulNotice) noticeText.textContent = backhaulUpgradeNotice();
    if (state.page === 'servers' && data.state !== 'checking' && data.state !== 'installing') renderServers();
  }

  async function loadGithubUpdate(): Promise<void> {
    try {
      renderGithubUpdate(await readGithubUpdate());
    } catch (error) {
      renderGithubUpdate({ state: 'error', current_version: panelVersion(), update_available: false, error: messageFrom(error) });
    }
  }

  function renderGithubSidebar(data: GithubOverview): void {
    latestOverview = data;
    const stars = element<HTMLElement>('#githubStarCount');
    const count = element<HTMLElement>('#githubGoalCount');
    const status = element<HTMLElement>('#githubSidebarStatus');
    const list = element<HTMLElement>('#githubGoalsList');
    const connect = element<HTMLButtonElement>('#githubConnectButton');
    const toggle = element<HTMLButtonElement>('#githubGoalsToggle');
    if (!stars || !count || !status || !list || !connect || !toggle) return;

    if (!data.configured) {
      stars.textContent = '—';
      count.textContent = '—';
      status.textContent = state.role === 'admin' ? panelText('panel.connectGithubInSettingsToSee') : panelText('panel.askAPanelAdministratorToConnect');
      connect.hidden = state.role !== 'admin';
      list.innerHTML = '';
      toggle.setAttribute('aria-expanded', 'false');
      return;
    }

    connect.hidden = true;
    if (data.error) {
      stars.textContent = '—';
      count.textContent = '—';
      status.textContent = data.error;
      list.innerHTML = '';
      return;
    }

    const goalCount = Number(data.goal_count ?? data.goals?.length ?? 0);
    stars.textContent = Number(data.stars || 0).toLocaleString(panelLocale());
    count.textContent = goalCount.toLocaleString(panelLocale());
    status.textContent = panelText(goalCount === 1 ? 'panel.openMilestone' : 'panel.openMilestones', { count: goalCount.toLocaleString(panelLocale()) });
    const goals = Array.isArray(data.goals) ? data.goals : [];
    list.innerHTML = goals.length ? goals.slice(0, 5).map((goal) => {
      const url = safeGithubUrl(goal.url, 'https://github.com/soheil819/avameshsystem/milestones');
      const progress = Number(goal.closed_issues || 0) + Number(goal.open_issues || 0);
      const due = goal.due_on ? ` ${panelText('panel.due', { date: String(goal.due_on).slice(0, 10) })}` : '';
      return `<a class="gh-goal" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(goal.title || panelText('panel.untitledMilestone'))}<small>${panelHtml('panel.milestoneProgress', { closed: Number(goal.closed_issues || 0), total: progress, due: due })}</small></a>`;
    }).join('') : `<div class="gh-goals-empty">${panelHtml('panel.noOpenMilestonesForThisRepository')}</div>`;
    list.insertAdjacentHTML('beforeend', `<a class="gh-goal" href="https://github.com/soheil819/avameshsystem/milestones" target="_blank" rel="noopener noreferrer">${panelHtml('panel.viewAllMilestonesOnGithub')}</a>`);
  }

  async function loadGithubSidebar(): Promise<void> {
    try {
      renderGithubSidebar(await api('/api/v1/github/overview') as GithubOverview);
    } catch {
      const status = element<HTMLElement>('#githubSidebarStatus');
      const stars = element<HTMLElement>('#githubStarCount');
      const count = element<HTMLElement>('#githubGoalCount');
      if (status) status.textContent = panelText('panel.githubConnectionUnavailable');
      if (stars) stars.textContent = '—';
      if (count) count.textContent = '—';
    }
  }

  function localizeGithubStatus(): void {
    if (latestOverview) renderGithubSidebar(latestOverview);
    if (state.panelUpdateStatus) renderGithubUpdate(state.panelUpdateStatus);
  }

  async function loadGithubSettings(): Promise<void> {
    const pill = element<HTMLElement>('#githubSettingsState');
    const message = element<HTMLElement>('#githubSettingsMessage');
    const disconnect = element<HTMLButtonElement>('#githubSettingsDisconnect');
    if (!pill || !message || !disconnect) return;
    try {
      const data = await api('/api/v1/settings/github') as GithubSettings;
      pill.className = data.configured ? 'pill up' : 'pill warn';
      setPanelText(pill, () => data.configured ? panelText('panel.connectedTokenEncrypted') : panelText('panel.connectionRequired'));
      disconnect.hidden = !data.configured;
      setPanelText(message, () => data.configured ? panelText('panel.tokenSavedItWonTAppear') : panelText('panel.enterAFineGrainedTokenFor'));
    } catch (error) {
      pill.className = 'pill down';
      pill.textContent = panelText('panel.statusUnknown');
      message.textContent = messageFrom(error);
    }
  }

  async function checkPanelGithubUpdate(): Promise<GithubUpdate> {
    const beforeResponse = await readGithubUpdate();
    if (beforeResponse.backhaul_upgrade_skipped || hasLegacyBackhaulNotice(beforeResponse)) renderGithubUpdate(beforeResponse);
    const before = Number(beforeResponse.checked_at) || 0;
    await api('/api/v1/updates', { method: 'POST', body: JSON.stringify({ action: 'check' }) });
    let data: GithubUpdate | null = null;
    for (let index = 0; index < 45; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      data = await readGithubUpdate();
      if ((Number(data.checked_at) || 0) > before || data.state === 'error') break;
    }
    if (!data || !data.checked_at || (Number(data.checked_at) <= before && data.state !== 'error')) {
      throw new Error(panelText('panel.theGithubCheckIsStillRunning'));
    }
    renderGithubUpdate(data);
    return data;
  }

  async function runPanelUpdate(): Promise<void> {
    if (state.role !== 'admin') return;
    const buttons = (): HTMLButtonElement[] => [
      element<HTMLButtonElement>('#githubUpdateButton'),
      ...document.querySelectorAll<HTMLButtonElement>('[data-panel-action="update"]'),
    ].filter((button): button is HTMLButtonElement => button !== null);
    let installing = false;
    buttons().forEach((button) => { button.disabled = true; button.textContent = panelText('panel.checkingGithub'); });
    try {
      renderGithubUpdate({ state: 'checking', current_version: panelVersion(), update_available: false });
      const data = await checkPanelGithubUpdate();
      if (data.state === 'error') throw new Error(data.error || panelText('panel.githubCheckFailed'));
      if (!data.update_available) {
        const output = element<HTMLElement>('#globalError');
        if (output) { output.textContent = panelText('panel.thePanelIsUpToDate'); setTimeout(() => { output.textContent = ''; }, 6000); }
        return;
      }
      if (!window.confirm(panelText('panel.installVersionFromTheChannelThe', { version: data.latest_version ?? '', channel: data.channel === 'beta' ? panelText('panel.beta') : panelText('panel.stable') }))) return;
      await api('/api/v1/updates', { method: 'POST', body: JSON.stringify({ action: 'apply' }) });
      installing = true;
      renderGithubUpdate({ ...data, state: 'installing' });
      const output = element<HTMLElement>('#globalError');
      if (output) output.textContent = panelText('panel.installingTheUpdateThisPageWill');
      let sawTargetInstalling = false;
      for (let index = 0; index < 600; index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        try {
          const status = await readGithubUpdate();
          renderGithubUpdate(status);
          if (status.state === 'updated') {
            installing = false;
            if (output) output.textContent = panelText('panel.avameshsystemInstalled', { version: status.current_version ?? '', notice: state.panelUpdateStatus?.backhaul_upgrade_skipped ? ` ${backhaulUpgradeNotice()}` : '' });
            await refreshAll();
            break;
          }
          if (status.state === 'error') { installing = false; throw new Error(state.panelUpdateStatus?.error || panelText('panel.updateInstallationFailed')); }
          if (status.state === 'installing' && status.current_version === data.latest_version) sawTargetInstalling = true;
          if (sawTargetInstalling && status.state !== 'installing' && status.current_version
              && status.current_version !== data.latest_version) {
            installing = false;
            if (output) output.textContent = panelText('panel.installationIncompleteThePanelRevertedTo', { version: status.current_version ?? '', notice: state.panelUpdateStatus?.backhaul_upgrade_skipped ? ` ${backhaulUpgradeNotice()}` : '' });
            break;
          }
        } catch (error) {
          if (!(error instanceof TypeError)) throw error;
          if (output) output.textContent = panelText('panel.thePanelIsRestartingDuringInstallation');
        }
      }
      if (installing) throw new Error(panelText('panel.installationIsStillRunningCheckAgain'));
    } catch (error) {
      const message = messageFrom(error);
      renderGithubUpdate({ state: 'error', current_version: panelVersion(), update_available: false, error: message });
      const output = element<HTMLElement>('#globalError');
      if (output) output.textContent = state.panelUpdateStatus?.backhaul_upgrade_skipped
        ? `${message} ${backhaulUpgradeNotice()}`
        : message;
    } finally {
      buttons().forEach((button) => {
        button.disabled = installing;
        if (!installing) button.textContent = state.panelUpdateStatus?.update_available ? panelText('panel.updatePanelTo', { version: state.panelUpdateStatus.latest_version ?? '' }) : panelText('panel.checkForUpdatesAndUpdatePanel');
      });
    }
  }

  element<HTMLButtonElement>('#githubGoalsToggle')?.addEventListener('click', () => {
    const list = element<HTMLElement>('#githubGoalsList');
    const toggle = element<HTMLButtonElement>('#githubGoalsToggle');
    if (!list || !toggle) return;
    list.hidden = !list.hidden;
    toggle.setAttribute('aria-expanded', String(!list.hidden));
  });
  element<HTMLButtonElement>('#githubConnectButton')?.addEventListener('click', () => {
    page('settings');
    setTimeout(() => element<HTMLElement>('#githubSettingsCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  });
  element<HTMLFormElement>('#githubSettingsForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const token = String(new FormData(form).get('token') || '').trim();
    const button = element<HTMLButtonElement>('#githubSettingsSave');
    const message = element<HTMLElement>('#githubSettingsMessage');
    const pill = element<HTMLElement>('#githubSettingsState');
    const disconnect = element<HTMLButtonElement>('#githubSettingsDisconnect');
    if (!button || !message || !pill || !disconnect) return;
    if (!token) { message.textContent = panelText('panel.enterAToken'); return; }
    button.disabled = true;
    button.textContent = panelText('panel.validating');
    message.textContent = panelText('panel.checkingReadOnlyAccessToThe');
    try {
      const result = await api('/api/v1/settings/github', { method: 'POST', body: JSON.stringify({ action: 'connect', token }) }) as GithubOverview;
      (form.elements.namedItem('token') as HTMLInputElement).value = '';
      pill.className = 'pill up';
      pill.textContent = panelText('panel.connectedTokenEncrypted');
      disconnect.hidden = false;
      message.textContent = panelText('panel.githubConnectedStarsAndOpenMilestones');
      renderGithubSidebar(result);
    } catch (error) {
      pill.className = 'pill down';
      pill.textContent = panelText('panel.connectionFailed');
      message.textContent = messageFrom(error);
    } finally {
      button.disabled = false;
      button.textContent = panelText('panel.connectAndSaveSecurely');
    }
  });
  element<HTMLButtonElement>('#githubSettingsDisconnect')?.addEventListener('click', async () => {
    const button = element<HTMLButtonElement>('#githubSettingsDisconnect');
    const pill = element<HTMLElement>('#githubSettingsState');
    const message = element<HTMLElement>('#githubSettingsMessage');
    const form = element<HTMLFormElement>('#githubSettingsForm');
    if (!button || !pill || !message || !form) return;
    button.disabled = true;
    try {
      const result = await api('/api/v1/settings/github', { method: 'POST', body: JSON.stringify({ action: 'disconnect' }) }) as GithubOverview;
      pill.className = 'pill warn';
      pill.textContent = panelText('panel.connectionRequired');
      message.textContent = panelText('panel.tokenRemovedFromThePanel');
      button.hidden = true;
      renderGithubSidebar(result);
      (form.elements.namedItem('token') as HTMLInputElement).value = '';
    } catch (error) {
      message.textContent = messageFrom(error);
    } finally {
      button.disabled = false;
    }
  });
  element<HTMLSelectElement>('#githubUpdateChannel')?.addEventListener('change', async (event) => {
    const select = event.currentTarget as HTMLSelectElement;
    if (state.role !== 'admin' || select.disabled) return;
    const channel = select.value === 'beta' ? 'beta' : 'stable';
    const previous = state.panelUpdateStatus?.channel || 'stable';
    select.disabled = true;
    try {
      await api('/api/v1/updates', { method: 'POST', body: JSON.stringify({ action: 'channel', channel }) });
    } catch (error) {
      select.value = previous;
      const message = element<HTMLElement>('#githubUpdateMessage');
      if (message) message.textContent = messageFrom(error);
      select.disabled = false;
      return;
    }
    renderGithubUpdate({ channel, state: 'checking', current_version: panelVersion(), update_available: false });
    select.disabled = true;
    try { await checkPanelGithubUpdate(); }
    catch (error) { renderGithubUpdate({ channel, state: 'error', current_version: panelVersion(), error: messageFrom(error) }); }
    finally { select.disabled = state.panelUpdateStatus?.state === 'installing'; }
  });
  element<HTMLButtonElement>('#githubUpdateButton')?.addEventListener('click', () => void runPanelUpdate());
  element<HTMLButtonElement>('#panelUpdateNoticeButton')?.addEventListener('click', () => void runPanelUpdate());
  element<HTMLButtonElement>('#githubCheckButton')?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    button.disabled = true;
    button.textContent = panelText('panel.checking');
    try { await checkPanelGithubUpdate(); }
    catch (error) { renderGithubUpdate({ state: 'error', current_version: panelVersion(), update_available: false, error: messageFrom(error) }); }
    finally { button.disabled = false; button.textContent = panelText('panel.checkNow'); }
  });

  return { renderGithubUpdate, loadGithubUpdate, loadGithubSidebar, loadGithubSettings, checkPanelGithubUpdate, runPanelUpdate, localizeGithubStatus };
}
