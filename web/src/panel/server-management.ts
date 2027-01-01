import { currentSshCheck, sshConnectionKey, SSH_CHECK_TTL_MS, type SshCheck } from './server-ssh-status';
import { panelHtml, panelText, setPanelText } from '../shared/language/panel';
import { escapeHtml } from '../shared/html';
import { ApiNetworkError } from '../shared/api';
import type { TunnelRecord } from './forward-model';

type Server = {
  id: string;
  name?: string;
  host: string;
  user: string;
  location?: string;
  auto_geoip?: boolean;
  proxy_server_id?: string;
  proxy_line_id?: string;
  host_rewrite?: { state: string; phase?: string; old_host: string; new_host: string; error?: string; attempts?: number } | null;
};
type ServerStatus = {
  id: string;
  app_version?: string;
  reachable?: boolean;
  tunnels?: TunnelRecord[];
  telegram_resources_enabled?: boolean;
  telegram_resource_metrics?: string[];
};
type ProxyLine = { management_server_id?: string; management_host?: string; runtime_only?: boolean; private_ready?: boolean; id: string; protocol: string; address: string; port: number };
type ServerState = { role: string; servers: Server[]; serverStatus: ServerStatus[]; serverSshChecks: Map<string, SshCheck>; tunnels: TunnelRecord[]; proxyLines: ProxyLine[] };
type ApiClient = (path: string, options?: RequestInit) => Promise<any>;
type Dependencies = {
  state: ServerState;
  api: ApiClient;
  refreshAll: () => Promise<void>;
  renderServers: () => void;
  runPanelUpdate: () => Promise<void>;
  runServerUpdate: (id: string, button: HTMLButtonElement) => Promise<void>;
  showServerUpdateDialog: (data: { title: string; subtitle: string; body: string; details?: string }) => void;
  openResourceReportDialog: (id: string) => void;
};

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}
function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createServerManagement({ state, api, refreshAll, renderServers, runPanelUpdate, runServerUpdate, showServerUpdateDialog, openResourceReportDialog }: Dependencies) {
  async function detectGeoIp(host: string, select: HTMLSelectElement, hint: HTMLElement): Promise<void> {
    const form = select.form;
    const automatic = form?.elements.namedItem('auto_geoip') as HTMLInputElement | null;
    const normalizedHost = host.trim();
    if (!normalizedHost || !automatic?.checked) return;
    hint.textContent = panelText('panel.checkingGeoip');
    try {
      const result = await api('/api/v1/servers', { method: 'POST', body: JSON.stringify({ action: 'geoip', host: normalizedHost }) }) as { location: string; country_name?: string; country_code?: string };
      select.value = result.location;
      hint.textContent = panelText('panel.detectedLocation', { v0: result.country_name || '', v1: result.country_code || '', v2: result.location === 'iran' ? panelText('panel.iran') : panelText('panel.outsideIran') });
    } catch (error) { hint.textContent = panelText('panel.geoipLookupFailedSelectALocation', { value: messageFrom(error) }); }
  }

  const serverHost = element<HTMLInputElement>('#serverHost');
  const serverForm = element<HTMLFormElement>('#serverForm');
  const serverGeoHint = element<HTMLElement>('#serverGeoipHint');
  serverHost?.addEventListener('change', () => {
    const location = serverForm?.elements.namedItem('location') as HTMLSelectElement | null;
    if (location && serverGeoHint) void detectGeoIp(serverHost.value, location, serverGeoHint);
  });
  const editHost = element<HTMLInputElement>('#serverEditHost');
  const editForm = element<HTMLFormElement>('#serverEditForm');
  const editGeoHint = element<HTMLElement>('#serverEditGeoipHint');
  editHost?.addEventListener('change', () => {
    const location = editForm?.elements.namedItem('location') as HTMLSelectElement | null;
    if (location && editGeoHint) void detectGeoIp(editHost.value, location, editGeoHint);
  });
  const serverAutoGeo = element<HTMLInputElement>('#serverForm [name=auto_geoip]');
  serverAutoGeo?.addEventListener('change', () => {
    const location = serverForm?.elements.namedItem('location') as HTMLSelectElement | null;
    if (serverAutoGeo.checked && serverHost && location && serverGeoHint) void detectGeoIp(serverHost.value, location, serverGeoHint);
  });
  const editAutoGeo = element<HTMLInputElement>('#serverEditForm [name=auto_geoip]');
  editAutoGeo?.addEventListener('change', () => {
    const location = editForm?.elements.namedItem('location') as HTMLSelectElement | null;
    if (editAutoGeo.checked && editHost && location && editGeoHint) void detectGeoIp(editHost.value, location, editGeoHint);
  });

  function openServerEdit(id: string): void {
    const server = state.servers.find((item) => item.id === id);
    const form = element<HTMLFormElement>('#serverEditForm');
    const dialog = element<HTMLDialogElement>('#serverEditDialog');
    if (!server || !form || !dialog) return;
    const setValue = (name: string, value: string): void => {
      const field = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
      if (field) field.value = value;
    };
    setValue('id', id);
    setValue('id_view', id);
    setValue('host', server.host);
    setValue('user', server.user);
    setValue('location', server.location || 'abroad');
    (form.elements.namedItem('auto_geoip') as HTMLInputElement).checked = Boolean(server.auto_geoip ?? true);
    (form.elements.namedItem('ssh_password') as HTMLInputElement).value = '';
    if (editGeoHint) editGeoHint.textContent = panelText('panel.whenTheIpChangesGeoipChecks');
    const proxies = form.elements.namedItem('proxy_server_id') as HTMLSelectElement;
    proxies.innerHTML = `<option value="">${panelHtml('panel.noProxy')}</option>` + state.servers.filter((item) => item.id !== id).map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.id)} · ${escapeHtml(item.host)}</option>`).join('');
    proxies.value = server.proxy_server_id || '';
    const lines = form.elements.namedItem('proxy_line_id') as HTMLSelectElement;
    lines.innerHTML = `<option value="">${panelHtml('panel.noProxyLine')}</option>` + state.proxyLines.filter((line) => !line.runtime_only && line.private_ready !== false && (!line.management_server_id ? !['socks5','https'].includes(line.protocol) : line.management_server_id === server.id && line.management_host === server.host)).map((line) => `<option value="${escapeHtml(line.id)}">${escapeHtml(line.id)} · ${escapeHtml(line.protocol)} · ${escapeHtml(line.address)}:${escapeHtml(line.port)}</option>`).join('');
    lines.value = server.proxy_line_id || '';
    const message = element<HTMLElement>('#serverEditMessage');
    if (message) message.textContent = '';
    dialog.showModal();
  }

  function closeServerEdit(): void {
    const form = element<HTMLFormElement>('#serverEditForm');
    const dialog = element<HTMLDialogElement>('#serverEditDialog');
    if (form) (form.elements.namedItem('ssh_password') as HTMLInputElement).value = '';
    dialog?.close();
  }
  element<HTMLButtonElement>('#serverEditClose')?.addEventListener('click', closeServerEdit);
  element<HTMLButtonElement>('#serverEditCancel')?.addEventListener('click', closeServerEdit);

  editForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fields = new FormData(form);
    const id = String(fields.get('id') || '');
    const old = state.servers.find((item) => item.id === id);
    const host = String(fields.get('host') || '').trim();
    const user = String(fields.get('user') || '').trim();
    const location = String(fields.get('location') || 'abroad');
    const autoGeoIp = (form.elements.namedItem('auto_geoip') as HTMLInputElement).checked;
    const proxyServerId = String(fields.get('proxy_server_id') || '');
    const proxyLineId = String(fields.get('proxy_line_id') || '');
    const password = String(fields.get('ssh_password') || '');
    const button = element<HTMLButtonElement>('#serverEditSubmit');
    const message = element<HTMLElement>('#serverEditMessage');
    if (!button || !message) return;
    const status = state.serverStatus.find((item) => item.id === id);
    const tunnelCount = new Set([
      ...state.tunnels.filter((tunnel) => String(tunnel.server_id || 'local') === id).map((tunnel) => tunnel.id),
      ...(status?.tunnels || []).map((tunnel) => tunnel.id),
    ]).size;
    if (old && host !== old.host && tunnelCount && !window.confirm(panelText('panel.theServerIpWillChangeBoth', { value: tunnelCount }))) return;
    const connectionChanged = Boolean(old && (host !== old.host || user !== old.user || proxyServerId !== (old.proxy_server_id || '') || proxyLineId !== (old.proxy_line_id || '') || password));
    if (connectionChanged) state.serverSshChecks.delete(id);
    button.disabled = true;
    message.textContent = connectionChanged ? panelText('panel.checkingSshAndApplyingConnectionChanges') : panelText('panel.savingServerLocationForTheMap');
    const request = api('/api/v1/servers', { method: 'POST', body: JSON.stringify({ action: 'update-connection', id, host, user, location, auto_geoip: autoGeoIp, proxy_server_id: proxyServerId, proxy_line_id: proxyLineId, ssh_password: password }) });
    (form.elements.namedItem('ssh_password') as HTMLInputElement).value = '';
    try {
      const result = await request as { geoip?: { country_name?: string; country_code?: string }; geoip_error?: string; updated_tunnels?: number; restarted_endpoints?: number; rewrite_state?: string; error?: string };
      const geo = result.geoip ? ` GeoIP: ${result.geoip.country_name || ''} · ${result.geoip.country_code || ''}.` : result.geoip_error ? ` ${panelText('panel.geoipLookupFailed', { value: result.geoip_error })}` : '';
      if (result.rewrite_state === 'pending') {
        message.textContent = panelText('panel.newIpSavedButTunnelForwarding', { v0: result.error || panelText('panel.unknown'), v1: geo });
        await refreshAll();
        return;
      }
      message.textContent = panelText('panel.connectionSavedTunnelsUpdatedEndpointsRestarted', { v0: result.updated_tunnels || 0, v1: result.restarted_endpoints || 0, v2: geo });
      await refreshAll();
      setTimeout(() => { if (element<HTMLDialogElement>('#serverEditDialog')?.open) closeServerEdit(); }, 1200);
    } catch (error) { message.textContent = messageFrom(error); await refreshAll(); }
    finally { button.disabled = false; }
  });

  const trustForm = element<HTMLFormElement>('#serverMeshTrustForm');
  const trustFile = element<HTMLInputElement>('#serverMeshTrustFile');
  const trustReview = element<HTMLButtonElement>('#serverMeshTrustReview');
  const trustCommit = element<HTMLButtonElement>('#serverMeshTrustCommit');
  const trustStatus = element<HTMLElement>('#serverMeshTrustStatus');
  const trustRows = element<HTMLElement>('#serverMeshTrustRows');
  let trustTicket = '';
  let trustBusy = false;
  const trustPost = (body: object) => api('/api/v1/mesh/wg-consent-trustfile', {
    method: 'POST', body: JSON.stringify(body),
  });
  const trustLabels: Record<string, string> = {
    known: panelText('panel.alreadyVerified'), matched: panelText('panel.readyToMatch'), missing: panelText('panel.nodeOrIntermediaryKeyMissingFrom'),
  };

  function clearTrustReview() {
    trustTicket = '';
    if (trustCommit) trustCommit.hidden = true;
    trustRows?.replaceChildren();
  }
  trustFile?.addEventListener('change', clearTrustReview);
  trustForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.role !== 'admin' || trustBusy || !trustFile || !trustCommit || !trustStatus || !trustReview || !trustRows) return;
    clearTrustReview();
    const file = trustFile.files?.[0];
    if (!file || file.size < 1 || file.size > 32768) {
      trustStatus.textContent = panelText('panel.selectAKnownHostsFileUp');
      return;
    }
    trustBusy = trustReview.disabled = trustFile.disabled = true;
    try {
      const knownHosts = await file.text();
      if (/-----BEGIN [^\r\n]*PRIVATE KEY-----/.test(knownHosts)) {
        throw new Error(panelText('panel.thisFileContainsAPrivateKey'));
      }
      const result = await trustPost({ known_hosts: knownHosts }) as {
        nodes: {id:string; host:string; state:string}[]; ticket?: string;
      };
      for (const node of result.nodes) {
        const item = document.createElement('li');
        item.textContent = node.id + ' · ' + (trustLabels[node.state] || panelText('panel.statusUnknown'));
        trustRows.append(item);
      }
      trustTicket = result.ticket || '';
      trustCommit.hidden = !trustTicket;
      trustStatus.textContent = trustTicket ? panelText('panel.reviewTheListKeysWillBe')
        : result.nodes.every(n => n.state === 'known') ? panelText('panel.allNodeIdentitiesAreAlreadyRegistered') : panelText('panel.noNewKeysToMatch');
    } catch (error) {
      trustStatus.textContent = messageFrom(error);
    } finally {
      trustBusy = trustReview.disabled = trustFile.disabled = false;
      trustFile.value = '';
    }
  });
  trustCommit?.addEventListener('click', async () => {
    if (state.role !== 'admin' || trustBusy || !trustTicket || !trustStatus || !trustReview || !trustFile) return;
    const ticket = trustTicket;
    trustTicket = '';
    trustCommit.hidden = true;
    trustBusy = trustReview.disabled = trustFile.disabled = true;
    trustStatus.textContent = panelText('panel.verifyingKeysForNodesAndRegistered');
    try {
      const result = await trustPost({ ticket, confirm: true }) as { registered: number; remaining: number };
      trustRows?.replaceChildren();
      trustStatus.textContent = panelText('panel.registeredCount', { count: result.registered }) + ' ' + (result.remaining
        ? panelText('panel.remainingCount', { count: result.remaining }) : panelText('panel.allNodeIdentitiesAreReadyMesh'));
    } catch (error) {
      trustStatus.textContent = messageFrom(error);
    } finally {
      trustBusy = trustReview.disabled = trustFile.disabled = false;
    }
  });

  const installPanel = element<HTMLInputElement>('#serverForm [name=install]');
  const registerSubmit = element<HTMLButtonElement>('#serverRegisterSubmit');
  function renderRegisterAction(): void {
    setPanelText(registerSubmit, () => installPanel?.checked ? panelText('panel.registerServerAndInstallOrUpdate') : panelText('panel.registerServerOnly'));
  }
  installPanel?.addEventListener('change', renderRegisterAction);
  renderRegisterAction();

  serverForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fields = new FormData(form);
    const data: Record<string, FormDataEntryValue | string | boolean> = Object.fromEntries(fields);
    const identityFile = fields.get('identity_file');
    delete data.identity_file;
    if (identityFile instanceof File && identityFile.size) {
      data.identity_key = await identityFile.text();
      (form.elements.namedItem('identity_file') as HTMLInputElement).value = '';
    }
    data.action = 'add';
    const shouldInstall = (form.elements.namedItem('install') as HTMLInputElement).checked;
    data.install = shouldInstall;
    data.auto_geoip = (form.elements.namedItem('auto_geoip') as HTMLInputElement).checked;
    const password = form.elements.namedItem('ssh_password') as HTMLInputElement;
    const message = element<HTMLElement>('#serverMessage');
    if (!message) return;
    message.textContent = shouldInstall ? panelText('panel.registeringServerAndInstallingPanelOver') : panelText('panel.registeringServer');
    const payload = JSON.stringify(data);
    password.value = '';
    try {
      const result = await api('/api/v1/servers', { method: 'POST', body: payload }) as { geoip?: { country_name?: string; country_code?: string }; geoip_error?: string };
      const geo = result.geoip ? ` ${panelText('panel.geoipLocation2', { v0: result.geoip.country_name || '', v1: result.geoip.country_code || '' })}` : result.geoip_error ? ` ${panelText('panel.geoipUnavailableKeptTheSelectedLocation', { value: result.geoip_error })}` : '';
      form.reset();
      (form.elements.namedItem('user') as HTMLInputElement).value = 'root';
      renderRegisterAction();
      message.textContent = `${shouldInstall ? panelText('panel.serverRegisteredAndPanelInstalledOr') : panelText('panel.serverRegisteredWithoutInstallingOrUpdating')}${geo}`;
      await refreshAll();
    } catch (error) { message.textContent = messageFrom(error); await refreshAll(); }
  });

  element<HTMLElement>('#serverRows')?.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-panel-action="update"]')) { await runPanelUpdate(); return; }
    const report = target.closest<HTMLElement>('[data-resource-config]');
    if (report) { openResourceReportDialog(report.dataset.resourceConfig || ''); return; }
    const button = target.closest<HTMLButtonElement>('[data-server-action]');
    if (!button) return;
    const id = button.dataset.id || '';
    const action = button.dataset.serverAction || '';
    if (action === 'edit') { openServerEdit(id); return; }
    if (action === 'delete' && !window.confirm(panelText('panel.removeServerFromTheList', { name: id }))) return;
    if (action === 'install') { await runServerUpdate(id, button); return; }
    if (action === 'test') {
      const server = state.servers.find(item => item.id === id);
      if (!server || state.role !== 'admin' || currentSshCheck(state.serverSshChecks.get(id),server)?.phase === 'checking') return;
      const checking: SshCheck = { connection: sshConnectionKey(server), phase: 'checking', checkedAt: Date.now() };
      state.serverSshChecks.set(id, checking);
      renderServers();
      try {
        const result = await api(`/api/v1/servers/${encodeURIComponent(id)}/test`, { method: 'POST', body: '{}' });
        const current = state.servers.find(item => item.id === id);
        if (state.role !== 'admin' || !current || state.serverSshChecks.get(id) !== checking || sshConnectionKey(current) !== checking.connection) return;
        if (result?.ok !== true || result?.reachable !== true) throw new Error(panelText('panel.pendingCheck'));
        const verified: SshCheck = { ...checking, phase: 'verified', checkedAt: Date.now() };
        state.serverSshChecks.set(id, verified);
        renderServers();
        showServerUpdateDialog({ title: panelText('panel.sshConnected2'), subtitle: id, body: panelText('panel.sshAccessVerified') });
        // Never let a manual success claim permanent or managed-service reachability.
        setTimeout(() => { if (state.serverSshChecks.get(id) === verified) { state.serverSshChecks.delete(id); renderServers(); } }, SSH_CHECK_TTL_MS);
        await refreshAll();
      } catch (error) {
        if (state.serverSshChecks.get(id) === checking) { state.serverSshChecks.delete(id); renderServers(); window.alert(messageFrom(error)); }
      } finally {
        if (state.serverSshChecks.get(id) === checking) { state.serverSshChecks.delete(id); renderServers(); }
      }
      return;
    }
    if (action === 'delete') state.serverSshChecks.delete(id);
    button.disabled = true;
    try {
      if (action === 'host-rewrite-retry') {
        const result = await api(`/api/v1/servers/${encodeURIComponent(id)}/host-rewrite/retry`, { method: 'POST', body: '{}' }) as { rewrite_state?: string; error?: string };
        if (result.rewrite_state === 'pending') window.alert(panelText('panel.rewritePendingTheRegisteredIpWas', { value: result.error || panelText('panel.unknown') }));
      }
      if (action === 'delete') {
        const result = await api('/api/v1/servers', { method: 'POST', body: JSON.stringify({ action: 'delete', id }) });
        if (Array.isArray(result?.detached_proxy_servers) && result.detached_proxy_servers.length) {
          window.alert(panelText('panel.serverRemovedTheseServersNowUse', { value: result.detached_proxy_servers.join('\n') }));
        }
        if (Array.isArray(result?.cleanup_warnings) && result.cleanup_warnings.length) {
          window.alert(panelText('panel.serverRemovedCleanupIncompleteForSome', { value: result.cleanup_warnings.join('\n') }));
        }
      } else if (action !== 'host-rewrite-retry') {
        await api(`/api/v1/servers/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: '{}' });
        showServerUpdateDialog({ title: panelText('panel.sshConnected2'), subtitle: id, body: panelText('panel.sshAccessVerified') });
      }
      await refreshAll();
    } catch (error) {
      if (action === 'host-rewrite-retry' && error instanceof ApiNetworkError) {
        let refreshed = false;
        try { await refreshAll(); refreshed = true; } catch { /* The manual status refresh remains available. */ }
        window.alert(panelText('panel.noResponseToTheRewriteRequest', { value: refreshed ? panelText('panel.serverStatusRefreshedRetryRemainsAvailable') : panelText('panel.statusRefreshAlsoFailedSelectCheck') }));
      } else {
        window.alert(messageFrom(error));
      }
    }
    finally { button.disabled = false; }
  });
  element<HTMLButtonElement>('#serverRefresh')?.addEventListener('click', () => { void refreshAll(); });

  return { openServerEdit, closeServerEdit, detectGeoIp };
}
