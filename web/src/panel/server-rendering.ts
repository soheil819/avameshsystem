import { currentSshCheck, type SshCheck } from './server-ssh-status';
import { panelHtml, panelText } from '../shared/language/panel';
import { escapeHtml } from '../shared/html';
import type { TunnelRecord } from './forward-model';

type Server = { id: string; name?: string; host: string; user?: string; location?: string; proxy_server_id?: string; proxy_line_id?: string; host_rewrite?: { state: string; phase?: string; old_host: string; new_host: string; error?: string; attempts?: number } | null };
type ServerStatus = {
  id: string;
  app_version?: string;
  reachable?: boolean;
  services?: string[];
  tunnels?: TunnelRecord[];
  telegram_resource_metrics?: string[];
  telegram_resources_enabled?: boolean;
};
export type SharedServerView = {
  generated_at?: number;
  recipient_id?: string;
  nodes?: Array<Pick<Server, 'id' | 'name' | 'host' | 'location'> & {
    reachable?: boolean | null; panel_active?: boolean | null; app_version?: string | null;
    tunnel_count?: number | null;
  }>;
  tunnels?: Pick<TunnelRecord, 'server_id'>[];
};
type ProxyLine = { management_server_id?: string; management_host?: string; runtime_only?: boolean; private_ready?: boolean; id: string; protocol: string; address: string; port: number };
type UpdateStatus = { state?: string; update_available?: boolean; latest_version?: string };
type ServerUpdateProgress = { label: string; idleLabel: string; phase: 'running' | 'done'; succeeded?: boolean };
type ServerRenderState = {
  role: string;
  sharedMeshView?: SharedServerView | null;
  servers: Server[];
  serverStatus: ServerStatus[];
  serverSshChecks: Map<string, SshCheck>;
  tunnels: TunnelRecord[];
  proxyLines: ProxyLine[];
  panelUpdateStatus: UpdateStatus | null;
  serverUpdateProgress: Record<string, ServerUpdateProgress>;
};

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}
function updateOptions(select: HTMLSelectElement, html: string): void {
  const selected = select.value;
  select.innerHTML = html;
  select.value = selected;
}
function rewritePhaseLabel(phase?: string): string {
  const labels: Record<string, string> = {
    discovering: panelText('panel.identifyingAffectedTunnelsAndDestinations'),
    rewriting_forwards: panelText('panel.rewritingForwards'),
    mesh_reconcile: panelText('panel.syncingMeshIncludingPango'),
  };
  return phase ? labels[phase] || panelText('panel.reportedStep', { value: phase }) : panelText('panel.noStepReported');
}

export function renderSharedServerRows(view: SharedServerView): string {
  const listed = new Map((view.nodes || []).map(node => [node.id, node]));
  const counts = new Map<string, number>();
  for (const tunnel of view.tunnels || []) {
    const id = String(tunnel.server_id || 'local');
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const pill = (value: boolean | null | undefined, positive: string, negative: string) =>
    value === true ? `<span class="pill up">${positive}</span>` :
    value === false ? `<span class="pill warn">${negative}</span>` : `<span class="pill">${panelHtml('panel.unknown')}</span>`;
  return [...listed.values()].map(node => {
    const central = node.id === 'local';
    const local = !central && node.id === view.recipient_id;
    const roleBadge = central
      ? `<span class="pill server-role-badge is-core">${panelHtml('panel.core2')}</span>`
      : `<span class="pill server-role-badge is-slave">${panelHtml('panel.managedNode')}</span>`;
    const marker = local ? `<span class="pill up server-self-badge">${panelHtml('panel.thisServer')}</span>` : '';
    const count = node.tunnel_count === undefined && (central || node.reachable === true)
      ? counts.get(node.id) ?? 0 : Number.isInteger(node.tunnel_count) ? node.tunnel_count : '—';
    const rowClass = central ? 'server-row server-row-core' : 'server-row server-row-slave';
    return `<tr class="${rowClass}"><td data-label="${panelHtml('panel.id')}"><div class="server-id-cell"><bdi class="server-id-name">${escapeHtml(central ? panelText('panel.coreServer2') : node.name || node.id)}</bdi><div class="server-meta-tags">${roleBadge}${marker}</div></div></td><td data-label="${panelHtml('panel.host')}" class="code"><bdi dir="ltr">${escapeHtml(node.host || '—')}</bdi></td><td data-label="SSH">${central ? `<span class="server-muted-dash">${panelHtml('panel.local')}</span>` : pill(node.reachable, panelText('panel.sshConnected'), panelText('panel.unavailable'))}</td><td data-label="${panelHtml('panel.panelService')}">${pill(node.panel_active, panelText('panel.active'), panelText('panel.reviewRequired'))}</td><td>${count}</td><td data-label="${panelHtml('panel.version')}"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(node.app_version || panelText('panel.unknown'))}</bdi></span></td><td data-label="${panelHtml('panel.telegramReports')}"><span class="server-muted-dash">—</span></td><td data-label="${panelHtml('panel.actions')}"><span class="server-readonly-tag">${panelHtml('panel.readOnly2')}</span></td></tr>`;
  }).join('') || `<tr><td colspan="8" class="empty">${panelHtml('panel.noInventoryReceivedFromCoreYet')}</td></tr>`;
}

export function createServerRenderer(state: ServerRenderState, panelVersion: () => string) {
  function renderServers(): void {
    const statusById = new Map(state.serverStatus.map((item) => [item.id, item]));
    const isAdmin = state.role === 'admin';
    const local = statusById.get('local');
    const currentVersion = local?.app_version || panelVersion();
    const localServicesActive = local?.services?.every((service) => service === 'active');
    const localTunnelCount = state.tunnels.filter((tunnel) => String(tunnel.server_id || 'local') === 'local').length;
    const options = state.servers.map((server) => `<option value="${escapeHtml(server.id)}">${escapeHtml(server.name || server.id)} · ${escapeHtml(server.host)}</option>`).join('');

    const proxyServerSelect = element<HTMLSelectElement>('#proxyServerSelect');
    if (proxyServerSelect) updateOptions(proxyServerSelect, `<option value="">${panelHtml('panel.noProxy')}</option>` + options);
    const editProxySelect = element<HTMLSelectElement>('#serverEditForm [name=proxy_server_id]');
    if (editProxySelect) updateOptions(editProxySelect, `<option value="">${panelHtml('panel.noProxy')}</option>` + options);

    for (const selector of ['#proxyLineSelect', '#serverEditForm [name=proxy_line_id]']) {
      const select = element<HTMLSelectElement>(selector);
      if (!select) continue;
      const targetId = selector === '#proxyLineSelect' ? '' : (element<HTMLInputElement>('#serverEditForm [name=id]')?.value || '');
      const target = state.servers.find(item => item.id === targetId);
      const lineOptions = state.proxyLines.filter(line => !line.runtime_only && line.private_ready !== false && (!line.management_server_id ? !['socks5','https'].includes(line.protocol) : line.management_server_id === targetId && line.management_host === target?.host)).map(line => `<option value="${escapeHtml(line.id)}">${escapeHtml(line.id)} · ${escapeHtml(line.protocol)} · ${escapeHtml(line.address)}:${escapeHtml(line.port)}</option>`).join('');
      updateOptions(select, `<option value="">${panelHtml('panel.noProxyLine')}</option>` + lineOptions);
    }
    const addForm = element<HTMLFormElement>('#serverForm');
    if (addForm) addForm.hidden = !isAdmin;

    const newTunnel = element<HTMLButtonElement>('#newTunnel');
    if (newTunnel) newTunnel.hidden = state.role === 'viewer';
    const accountsNav = element<HTMLElement>('[data-page="accounts"]');
    if (accountsNav) accountsNav.hidden = !isAdmin;
    const shared = state.sharedMeshView;
    const registration = element<HTMLElement>('#serverRegistrationCard');
    if (registration) registration.hidden = Boolean(shared) || !isAdmin;
    const notice = element<HTMLElement>('#sharedServerNotice');
    if (notice) {
      notice.hidden = !shared;
      if (shared) {
        const stamp = shared.generated_at;
        const stale = typeof stamp !== 'number' || !Number.isFinite(stamp) || stamp <= 0 || Date.now()/1000-stamp>600;
        notice.textContent = stale
          ? panelText('panel.readOnlyInventorySyncInformationMay')
          : panelText('panel.readOnlyNetworkInventorySshStatus');
      }
    }
    if (shared) {
      const rows = element<HTMLTableSectionElement>('#serverRows');
      if (rows) rows.innerHTML = renderSharedServerRows(shared);
      return;
    }

    const update = state.panelUpdateStatus;
    const updateLabel = update?.update_available ? panelText('panel.updatePanelTo', { version: escapeHtml(update.latest_version || '') }) : panelText('panel.checkForUpdatesAndUpdatePanel');
    const localAction = isAdmin
      ? `<div class="server-actions"><div class="server-actions-main"><button class="ghost" data-panel-action="update" ${update?.state === 'installing' ? 'disabled' : ''}>${updateLabel}</button></div></div>`
      : `<span class="server-readonly-tag">${panelHtml('panel.primaryPanelServer')}</span>`;
    const reportButton = (id: string, item?: ServerStatus): string => {
      const metrics = item?.telegram_resource_metrics || ['cpu', 'memory', 'swap', 'disk', 'network'];
      const enabled = item?.telegram_resources_enabled !== false;
      return isAdmin
        ? `<button class="ghost resource-report-button" data-resource-config="${escapeHtml(id)}"><span class="resource-report-title">${panelHtml('panel.telegramReports')}</span><small class="resource-report-meta">${enabled ? panelText('panel.enabledMetrics', { count: metrics.length }) : panelText('panel.off')}</small></button>`
        : '<span class="server-muted-dash">—</span>';
    };
    const localReport = reportButton('local', local);
    const localVersion = local?.app_version || currentVersion;
    const localVersionCell = `<div class="server-version-stack"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(localVersion)}</bdi></span>${update?.update_available ? `<span class="pill warn">${panelHtml('panel.newVersion')} <bdi dir="ltr">${escapeHtml(update.latest_version || '')}</bdi></span>` : ''}</div>`;
    const localRow = `<tr class="server-row server-row-core"><td data-label="${panelHtml('panel.id')}"><div class="server-id-cell"><bdi dir="ltr" class="server-id-name">local</bdi><span class="pill server-role-badge is-core">${panelHtml('panel.core2')}</span></div></td><td data-label="${panelHtml('panel.host')}"><div class="server-host-cell"><strong>${panelHtml('panel.coreServer')}</strong><small class="server-meta-line">${panelHtml('panel.primaryNetworkManagementHost')}</small></div></td><td data-label="SSH"><span class="server-muted-dash">${panelHtml('panel.local')}</span></td><td data-label="${panelHtml('panel.panelService')}">${localServicesActive ? `<span class="pill up">${panelHtml('panel.active')}</span>` : `<span class="pill warn">${panelHtml('panel.reviewRequired')}</span>`}</td><td data-label="${panelHtml('panel.tunnels')}" class="server-count-cell">${localTunnelCount}</td><td data-label="${panelHtml('panel.version')}">${localVersionCell}</td><td data-label="${panelHtml('panel.telegramReports')}">${localReport}</td><td data-label="${panelHtml('panel.actions')}">${localAction}</td></tr>`;
    const remoteRows = state.servers.map((server) => {
      const status = statusById.get(server.id);
      const sshCheck = isAdmin ? currentSshCheck(state.serverSshChecks?.get(server.id),server) : undefined;
      const sshReachable = sshCheck?.phase === 'verified' ? true : status?.reachable;
      const servicesActive = status?.services?.every((service) => service === 'active');
      const location = server.location === 'iran' ? panelText('panel.iran') : panelText('panel.outsideIran');
      const report = reportButton(server.id, status);
      const updateProgress = state.serverUpdateProgress[server.id];
      const proxyRoute = server.proxy_server_id ? `<span class="server-route-chip">${panelHtml('panel.viaSsh')} <bdi dir="ltr">${escapeHtml(server.proxy_server_id)}</bdi></span>` : '';
      const proxyLine = server.proxy_line_id ? `<span class="server-route-chip">${panelHtml('panel.viaXrayLine')} <bdi dir="ltr">${escapeHtml(server.proxy_line_id)}</bdi></span>` : '';
      const rewriteInfo = server.host_rewrite;
      const rewrite = rewriteInfo?.state === 'pending'
        ? `<div class="server-rewrite-box"><div class="server-rewrite-head"><span class="pill warn">${panelHtml('panel.rewritePendingServiceUnverified')}</span><small>${panelHtml('panel.attempts', { value: Number.isFinite(rewriteInfo.attempts) ? Number(rewriteInfo.attempts) : 0 })}</small></div><small class="server-rewrite-ips">${panelHtml('panel.previousIp')} <bdi dir="ltr">${escapeHtml(rewriteInfo.old_host || '—')}</bdi> ${panelHtml('panel.newIp')} <bdi dir="ltr">${escapeHtml(rewriteInfo.new_host || server.host)}</bdi></small><small class="server-rewrite-phase">${panelHtml('panel.step', { value: rewritePhaseLabel(rewriteInfo.phase) })}</small>${rewriteInfo.error ? `<small class="server-rewrite-error">${panelHtml('panel.error')} <bdi dir="auto">${escapeHtml(rewriteInfo.error)}</bdi></small>` : ''}</div>` : '';
      const actions = isAdmin
        ? `<div class="server-actions"><div class="server-actions-main">${rewriteInfo?.state === 'pending' ? `<button class="ghost" data-server-action="host-rewrite-retry" data-id="${escapeHtml(server.id)}">${panelHtml('panel.retryRewrite', { value: Number.isFinite(rewriteInfo.attempts) ? Number(rewriteInfo.attempts) : 0 })}</button>` : ''}<button class="ghost" data-server-action="test" data-id="${escapeHtml(server.id)}" ${sshCheck?.phase === 'checking' ? 'disabled' : ''}>${panelHtml('panel.testSsh')}</button><button class="ghost server-install-btn${updateProgress?.phase === 'running' ? ' is-running' : ''}" data-server-action="install" data-id="${escapeHtml(server.id)}" data-idle-label="${escapeHtml(updateProgress?.idleLabel || panelText('panel.updateTo', { version: currentVersion }))}" ${updateProgress ? 'disabled' : ''}><span class="server-install-fill" aria-hidden="true"${updateProgress?.phase === 'done' ? ` style="width:100%;${updateProgress.succeeded ? 'background:linear-gradient(90deg,#087f78,#20b89f)' : 'background:linear-gradient(90deg,#a83d44,#e35c64)'}"` : ''}></span><span class="server-install-label">${escapeHtml(updateProgress?.label || panelText('panel.updateTo', { version: currentVersion }))}</span></button><button class="ghost" data-server-action="edit" data-id="${escapeHtml(server.id)}">${panelHtml('panel.editConnection')}</button></div><div class="server-actions-danger"><button class="danger" data-server-action="delete" data-id="${escapeHtml(server.id)}">${panelHtml('panel.delete')}</button></div></div>`
        : `<span class="server-readonly-tag">${panelHtml('panel.readOnly2')}</span>`;
      const appVersion = status?.app_version || panelText('panel.unknown');
      const needsUpdate = Boolean(status?.app_version && status.app_version !== currentVersion);
      const versionCell = `<div class="server-version-stack"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(appVersion)}</bdi></span>${needsUpdate ? `<span class="pill warn">${panelHtml('panel.updateRequired')}</span>` : ''}</div>`;
      const serviceLabel = server.host_rewrite?.state === 'pending' ? `<span class="pill warn">${panelHtml('panel.runtimeUnverified')}</span>` : servicesActive ? `<span class="pill up">${panelHtml('panel.active')}</span>` : status?.reachable ? `<span class="pill warn">${panelHtml('panel.reviewRequired')}</span>` : '<span class="server-muted-dash">—</span>';
      const sshLabel = sshCheck?.phase === 'checking' ? `<span class="pill">${panelHtml('panel.pendingCheck')}</span>` : sshCheck?.phase === 'verified' ? `<span class="pill up" title="${escapeHtml(panelText('panel.sshAccessVerified'))}">${panelHtml('panel.sshConnected')}</span>` : sshReachable === true ? `<span class="pill up">${panelHtml('panel.sshConnected')}</span>` : status?.reachable === false ? `<span class="pill down">${panelHtml('panel.unavailable')}</span>` : `<span class="pill">${panelHtml('panel.pendingCheck')}</span>`;
      const rowClasses = ['server-row', 'server-row-slave', sshReachable === false && sshCheck?.phase !== 'checking' ? 'is-offline' : '', rewriteInfo?.state === 'pending' ? 'is-pending-rewrite' : ''].filter(Boolean).join(' ');
      return `<tr class="${rowClasses}"><td data-label="${panelHtml('panel.id')}"><div class="server-id-cell"><bdi dir="ltr" class="server-id-name">${escapeHtml(server.id)}</bdi><span class="pill server-role-badge is-slave">${panelHtml('panel.managedNode')}</span></div></td><td data-label="${panelHtml('panel.host')}"><div class="server-host-cell"><bdi dir="ltr" class="server-host-addr">${escapeHtml(server.user || 'root')}@${escapeHtml(server.host)}</bdi><div class="server-meta-tags"><span class="pill server-loc-pill">${location}</span>${proxyRoute}${proxyLine}</div>${rewrite}</div></td><td data-label="SSH">${sshLabel}</td><td data-label="${panelHtml('panel.panelService')}">${serviceLabel}</td><td data-label="${panelHtml('panel.tunnels')}" class="server-count-cell">${status?.tunnels?.length ?? '—'}</td><td data-label="${panelHtml('panel.version')}">${versionCell}</td><td data-label="${panelHtml('panel.telegramReports')}">${report}</td><td data-label="${panelHtml('panel.actions')}">${actions}</td></tr>`;
    }).join('');
    const rows = element<HTMLTableSectionElement>('#serverRows');
    if (rows) rows.innerHTML = localRow + (remoteRows || `<tr><td colspan="8" class="empty">${panelHtml('panel.noManagedServersYet')}</td></tr>`);
  }

  return { renderServers };
}
