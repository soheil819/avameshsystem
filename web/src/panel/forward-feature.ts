import { panelHtml, panelText } from '../shared/language/panel';
import { transferTrafficCell, type TrafficSnapshot } from '../shared/format';
import { escapeHtml } from '../shared/html';
import { createForwardModel, type ForwardBackend, type ForwardRule, type ForwardService, type MeshNode, type PanelForwardState, type TunnelRecord } from './forward-model';

type ApiClient = (path: string, options?: RequestInit) => Promise<any>;
type Dependencies = {
  state: PanelForwardState;
  api: ApiClient;
  isOpen: () => boolean;
  refreshAll: () => Promise<void>;
  renderProxyLines: () => void;
  tunnelType: (tunnel: TunnelRecord) => string;
};
type EditingForward = { id: string; server_id: string } | null;

function element<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}
function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function endpoint(address: string | undefined, port: number | undefined): string {
  return address?.includes(':') ? `[${address}]:${port ?? ''}` : `${address ?? ''}:${port ?? ''}`;
}
function checkedValues(name: string): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]:checked`)];
}

export function createForwardFeature({ state, api, isOpen, refreshAll, renderProxyLines, tunnelType }: Dependencies) {
  const model = createForwardModel(state);
  let editingForward: EditingForward = null;

  type HostSnapshot = {items: ForwardRule[]; service?: ForwardService | null; server_id: string; read_only?: boolean};
  let activeLoad: {serverId:string; controller:AbortController} | undefined;
  const selectedHost=()=>element<HTMLSelectElement>('#forwardServer')?.value || 'local';

  function stopForwardLoad(clear=false): void {
    activeLoad?.controller.abort();
    activeLoad=undefined;
    if(clear){
      state.forwards=[];state.haproxy=null;state.forwardStatusServer=undefined;
      state.forwardReadOnly=false;state.forwardStatusError=false;
    }
  }

  async function loadForwards(force=false): Promise<void> {
    if(!isOpen())return;
    const serverId=selectedHost();
    if(!force&&activeLoad?.serverId===serverId)return;
    const switching=Boolean(activeLoad&&activeLoad.serverId!==serverId);
    stopForwardLoad();
    const load={serverId,controller:new AbortController()};
    activeLoad=load;
    if(force||switching)state.forwardStatusServer=undefined;
    const current=()=>activeLoad===load&&isOpen()&&selectedHost()===serverId;
    const deadline=window.setTimeout(()=>load.controller.abort(),12000);
    try {
      renderForwards();
      const snapshot=await api('/api/v1/forwards?view=host-status&server_id='+encodeURIComponent(serverId),
        {signal:load.controller.signal}) as HostSnapshot;
      if(!current())return;
      if(snapshot.server_id!==serverId||!Array.isArray(snapshot.items))throw new Error('Invalid forward snapshot');
      state.forwards=snapshot.items;
      state.haproxy=snapshot.service??null;
      state.forwardReadOnly=Boolean(snapshot.read_only);
      state.forwardStatusError=false;
    } catch {
      if(!current())return;
      state.forwards=[];
      state.haproxy=null;
      state.forwardReadOnly=false;
      state.forwardStatusError=true;
    } finally {
      clearTimeout(deadline);
      if(current()){
        state.forwardStatusServer=serverId;
        activeLoad=undefined;
        renderForwards();
      }else if(activeLoad===load)activeLoad=undefined;
    }
  }

  function renderForwards(): void {
    const serverId = selectedHost();
    const selected = state.forwardStatusServer === serverId;
    const status = selected ? state.haproxy : null;
    const readOnly = selected && Boolean(state.forwardReadOnly);
    const unavailable = selected && (state.forwardStatusError || status?.inventory_available === false);
    const serverLabel = serverId === 'local' ? panelText('panel.thisServer') : serverId;
    const service = element<HTMLElement>('#haproxyServiceState');
    if (service) {
      service.textContent = !selected ? panelText('panel.loadingStatus2')
        : status?.active ? panelText('panel.haproxyActiveOn', { server: serverLabel, detail: status.stats_available === false ? ` ${panelText('panel.liveStatisticsUnavailable')}` : '' })
          : ['inactive', 'failed', 'deactivating'].includes(status?.status || '') ? panelText('panel.haproxyStoppedOn', { server: serverLabel })
            : panelText('panel.haproxyStatusUnavailableOn', { server: serverLabel });
      service.className = `pill ${status?.active ? 'up' : 'warn'}`;
    }
    const notice = element<HTMLElement>('#forwardReadOnlyNotice');
    if (notice) {
      notice.hidden = !readOnly && !unavailable;
      notice.textContent = unavailable ? panelText('panel.couldnTLoadTheFullPort')
        : panelText('panel.anotherPanelManagesForwardsOnThis');
    }
    const submit = element<HTMLButtonElement>('#forwardSubmit');
    if (submit) submit.disabled = !selected || readOnly || Boolean(unavailable);
    const jump = element<HTMLButtonElement>('#forwardCreateJump');
    if (jump) jump.disabled = !selected || readOnly || Boolean(unavailable) || Boolean(editingForward);

    const choices = element<HTMLElement>('#forwardTunnelChoices');
    if (choices) {
      const selectedTunnels = new Set(checkedValues('forward_tunnels').map((input) => input.value));
      const selectedMesh = new Set(checkedValues('forward_mesh_nodes').map((input) => input.value));
      const weights = new Map([...document.querySelectorAll<HTMLInputElement>('input[data-forward-weight]')].map((input) => [input.dataset.forwardWeight, input.value]));
      const addresses = new Map([...document.querySelectorAll<HTMLInputElement>('input[data-forward-address]')].map((input) => [input.dataset.forwardAddress, input.value]));
      const roles = new Map([...document.querySelectorAll<HTMLSelectElement>('select[data-forward-role]')].map((select) => [select.dataset.forwardRole, select.value]));
      const algorithm = element<HTMLSelectElement>('#forwardForm [name=algorithm]')?.value || 'leastconn';
      const failover = algorithm === 'first';
      const hint = element<HTMLElement>('#forwardAlgorithmHint');
      if (hint) hint.textContent = algorithm === 'first'
        ? panelText('panel.chooseExactlyOnePrimaryRouteAnd')
        : algorithm === 'consistent'
          ? panelText('panel.consistentHashingKeepsEachSourceIp')
          : algorithm === 'source'
            ? panelText('panel.sourceIpAffinitySelectsAFixed')
            : algorithm === 'random'
              ? panelText('panel.haproxyPicksTwoDestinationsAtRandom')
              : algorithm === 'roundrobin'
                ? panelText('panel.newConnectionsRotateThroughHealthyDestinations')
                : panelText('panel.eachNewConnectionGoesToThe');
      const tunnelHtml = model.tunnelOptions(serverId).map((tunnel) => {
        const id = escapeHtml(tunnel.id);
        const role = roles.get(tunnel.id);
        const peer = model.peerAddress(tunnel, serverId);
        return `<label class="path-option"><input type="checkbox" name="forward_tunnels" value="${id}" ${selectedTunnels.has(tunnel.id) ? 'checked' : ''}><b>${id}</b><span class="pill path-type">${escapeHtml(tunnelType(tunnel))}</span><span class="path-distribution"><span class="path-priority" ${failover ? '' : 'hidden'}>${panelHtml('panel.role2')} <select data-forward-role="${id}"><option value="primary" ${role !== 'backup' ? 'selected' : ''}>${panelHtml('panel.primary')}</option><option value="backup" ${role === 'backup' ? 'selected' : ''}>${panelHtml('panel.backup')}</option></select></span><span class="path-weight-control" ${failover ? 'hidden' : ''}>${panelHtml('panel.weight')} <input type="number" min="1" max="256" value="${escapeHtml(weights.get(tunnel.id) || '1')}" data-forward-weight="${id}"></span></span><span class="pill path-health ${tunnel.health?.state === 'up' ? 'up' : tunnel.health?.state === 'down' ? 'down' : ''}">${escapeHtml(tunnel.health?.state || panelText('panel.unknown'))}</span><code>${escapeHtml(peer || panelText('panel.enterTheDestinationIp'))}</code><input class="path-target" type="text" dir="ltr" placeholder="${model.isIpx(tunnel) ? panelText('panel.destinationIpFromTheTunIpx') : panelText('panel.routeDestinationIpOptional')}" value="${escapeHtml(addresses.get(tunnel.id) || peer)}" data-forward-address="${id}"></label>`;
      }).join('');
      const meshHtml = (state.routedMesh?.nodes || []).filter((node) => node.id !== serverId).map((node) => {
        const key = `mesh_${node.id}`;
        const role = roles.get(key);
        return `<label class="path-option"><input type="checkbox" name="forward_mesh_nodes" value="${escapeHtml(node.id)}" ${selectedMesh.has(node.id) ? 'checked' : ''}><b>${escapeHtml(node.id)}</b><span class="pill path-type">Mesh</span><span class="path-distribution"><span class="path-priority" ${failover ? '' : 'hidden'}>${panelHtml('panel.role2')} <select data-forward-role="${escapeHtml(key)}"><option value="primary" ${role !== 'backup' ? 'selected' : ''}>${panelHtml('panel.primary')}</option><option value="backup" ${role === 'backup' ? 'selected' : ''}>${panelHtml('panel.backup')}</option></select></span><span class="path-weight-control" ${failover ? 'hidden' : ''}>${panelHtml('panel.weight')} <input type="number" min="1" max="256" value="${escapeHtml(weights.get(key) || '1')}" data-forward-weight="${escapeHtml(key)}"></span></span><span class="pill path-health ${node.active ? 'up' : 'down'}">${node.active ? panelText('panel.routeActive') : panelText('panel.routeInactive')}</span><code>${escapeHtml(node.mesh_ip || '')}</code></label>`;
      }).join('');
      choices.innerHTML = tunnelHtml || meshHtml ? tunnelHtml + meshHtml : `<div class="empty">${panelHtml('panel.noOtherTunnelsOrMeshNodes')}</div>`;
    }

    const body = element<HTMLTableSectionElement>('#forwardRows');
    if (!body) return;
    const items = selected ? state.forwards.filter((rule) => (rule.server_id || 'local') === serverId) : [];
    const rows = items.map((rule) => {
      const ruleServerId = rule.server_id || 'local';
      const tunnelById = new Map(model.tunnelList(ruleServerId).map((tunnel) => [tunnel.id, tunnel]));
      const paths = (rule.backends || []).map((backend) => {
        const tunnel = tunnelById.get(backend.tunnel_id || '') || { id: backend.tunnel_id || '' };
        const mesh = backend.target_type === 'mesh';
        const role = rule.algorithm === 'first' ? backend.role === 'backup' ? panelText('panel.backup') : panelText('panel.primary') : '';
        const label = backend.runtime_id || (mesh ? backend.node_id || '' : backend.tunnel_id || '');
        const backendType = backend.runtime_id ? 'HAProxy' : mesh ? 'Mesh' : tunnelType(tunnel as TunnelRecord);
        return `<div class="forward-path-item"><div class="forward-path-head"><strong>${escapeHtml(label)}</strong><span class="pill">${escapeHtml(backendType)}</span>${role ? `<span class="pill path-role">${escapeHtml(role)}</span>` : ''}${model.pathBadge(rule, backend)}</div><code class="forward-path-address">${escapeHtml(endpoint(backend.address, backend.port ?? rule.backend_port))}</code></div>`;
      }).join('');
      const algorithm = rule.algorithm === 'first' ? panelText('panel.failoverPrimaryAndBackup') : rule.algorithm === 'leastconn' ? panelText('panel.leastConnections2') : rule.algorithm === 'roundrobin' ? panelText('panel.roundRobin2') : rule.algorithm === 'source' ? panelText('panel.sourceIpAffinity2') : rule.algorithm === 'consistent' ? panelText('panel.consistentSourceIpHashing2') : rule.algorithm === 'random' ? panelText('panel.randomTwoChoices') : rule.algorithm || '';
      const listener = rule.enabled === false ? panelText('panel.disabled')
        : status?.active === false && ['inactive', 'failed', 'deactivating'].includes(status.status || '') ? panelText('panel.serviceStopped')
          : status?.active && rule.listener_status === 'OPEN' ? panelText('panel.listening')
            : status?.active && rule.listener_status ? rule.listener_status
              : status?.active && status.stats_available ? panelText('panel.listenerUnverified') : panelText('panel.listenerStatusUnknown');
      const listenerClass = rule.enabled !== false && status?.active && rule.listener_status === 'OPEN' ? 'up' : 'warn';
      const actions = rule.runtime_only || readOnly || unavailable
        ? `<small>${panelHtml('panel.readOnly')}</small>`
        : `<button class="ghost" data-forward-edit="${escapeHtml(rule.id)}">${panelHtml('panel.edit')}</button><button class="danger" data-forward-delete="${escapeHtml(rule.id)}" data-forward-server="${escapeHtml(ruleServerId)}">${panelHtml('panel.delete')}</button>`;
      return `<tr class="forward-rule-row"><td class="code"><strong>${escapeHtml(rule.id)}</strong><br><small>${escapeHtml(serverLabel)}</small><br><span class="pill ${listenerClass}">${escapeHtml(listener)}</span></td><td class="code">${escapeHtml(endpoint(rule.listen_ip, rule.listen_port))}</td><td class="forward-paths-cell"><div class="forward-backend-grid">${paths}</div></td><td><span class="pill algorithm-pill">${escapeHtml(algorithm)}</span></td><td><div class="forward-actions">${actions}</div></td></tr>`;
    }).join('');
    const empty = !selected ? panelText('panel.loadingRules') : unavailable ? panelText('panel.ruleListUnavailable') : panelText('panel.noPortForwardsConfiguredOnThis');
    body.innerHTML = rows || `<tr><td colspan="6" class="empty">${escapeHtml(empty)}</td></tr>`;
    for (const row of body.rows) {
      if (row.cells.length < 3) continue;
      const id = row.cells[0].querySelector('strong')?.textContent;
      const rule = items.find((item) => item.id === id);
      const cell = row.insertCell(4);
      cell.className = 'traffic-cell';
      cell.innerHTML = transferTrafficCell(rule?.traffic as TrafficSnapshot | undefined, panelText('panel.fromClients'), panelText('panel.toClients'));
    }
  }

  function resetForwardForm(): void {
    const form = element<HTMLFormElement>('#forwardForm');
    const server = element<HTMLSelectElement>('#forwardServer');
    if (!form || !server) return;
    const serverId = server.value;
    editingForward = null;
    form.reset();
    server.disabled = false;
    server.value = serverId;
    (form.elements.namedItem('listen_ip') as HTMLInputElement).value = '';
    (form.elements.namedItem('id') as HTMLInputElement).readOnly = false;
    const submit = element<HTMLButtonElement>('#forwardSubmit');
    const cancel = element<HTMLButtonElement>('#forwardCancel');
    const message = element<HTMLElement>('#forwardMessage');
    if (submit) submit.textContent = panelText('panel.createAndEnable');
    if (cancel) cancel.hidden = true;
    if (message) message.textContent = '';
    renderForwards();
    renderProxyLines();
  }

  function editForward(id: string): void {
    const rule = state.forwards.find((item) => item.id === id);
    const form = element<HTMLFormElement>('#forwardForm');
    const server = element<HTMLSelectElement>('#forwardServer');
    if (!rule || rule.runtime_only || state.forwardReadOnly || !form || !server) return;
    editingForward = { id: rule.id, server_id: rule.server_id || 'local' };
    server.value = editingForward.server_id;
    server.disabled = true;
    renderForwards();
    const setValue = (name: string, value: string): void => { const field = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null; if (field) field.value = value; };
    setValue('id', rule.id);
    (form.elements.namedItem('id') as HTMLInputElement).readOnly = true;
    setValue('listen_ip', rule.listen_ip || '');
    setValue('listen_port', String(rule.listen_port || ''));
    setValue('backend_port', String(rule.backend_port || ''));
    setValue('algorithm', rule.algorithm || '');
    setValue('proxy_protocol', rule.proxy_protocol || 'none');
    setValue('check_send_proxy', String(Boolean(rule.check_send_proxy)));
    setValue('shutdown_sessions', String(Boolean(rule.shutdown_sessions)));
    renderForwards();
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="forward_tunnels"]')) {
      const backend = rule.backends.find((item) => item.target_type !== 'mesh' && item.tunnel_id === input.value);
      input.checked = Boolean(backend);
      const key = input.value;
      const weight = element<HTMLInputElement>(`[data-forward-weight="${CSS.escape(key)}"]`);
      const role = element<HTMLSelectElement>(`[data-forward-role="${CSS.escape(key)}"]`);
      const address = element<HTMLInputElement>(`[data-forward-address="${CSS.escape(key)}"]`);
      if (weight) weight.value = String(backend?.weight || 1);
      if (role) role.value = backend?.role || 'primary';
      if (address) address.value = backend?.address || '';
    }
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="forward_mesh_nodes"]')) {
      const backend = rule.backends.find((item) => item.target_type === 'mesh' && item.node_id === input.value);
      input.checked = Boolean(backend);
      const key = `mesh_${input.value}`;
      const weight = element<HTMLInputElement>(`[data-forward-weight="${CSS.escape(key)}"]`);
      const role = element<HTMLSelectElement>(`[data-forward-role="${CSS.escape(key)}"]`);
      if (weight) weight.value = String(backend?.weight || 1);
      if (role) role.value = backend?.role || 'primary';
    }
    const submit = element<HTMLButtonElement>('#forwardSubmit');
    const cancel = element<HTMLButtonElement>('#forwardCancel');
    const message = element<HTMLElement>('#forwardMessage');
    if (submit) submit.textContent = panelText('panel.saveAndApply');
    if (cancel) cancel.hidden = false;
    if (message) message.textContent = '';
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  element<HTMLFormElement>('#forwardForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const formData = new FormData(form);
    const tunnelBackends: ForwardBackend[] = checkedValues('forward_tunnels').map((input) => {
      const key = input.value;
      return {
        tunnel_id: key,
        weight: Number(element<HTMLInputElement>(`[data-forward-weight="${CSS.escape(key)}"]`)?.value) || 1,
        address: element<HTMLInputElement>(`[data-forward-address="${CSS.escape(key)}"]`)?.value.trim() || undefined,
        role: element<HTMLSelectElement>(`[data-forward-role="${CSS.escape(key)}"]`)?.value || 'primary',
      };
    });
    const meshBackends: ForwardBackend[] = checkedValues('forward_mesh_nodes').map((input) => {
      const key = `mesh_${input.value}`;
      const node = state.routedMesh?.nodes?.find((item) => item.id === input.value);
      return {
        target_type: 'mesh', node_id: input.value, address: node?.mesh_ip,
        weight: Number(element<HTMLInputElement>(`[data-forward-weight="${CSS.escape(key)}"]`)?.value) || 1,
        role: element<HTMLSelectElement>(`[data-forward-role="${CSS.escape(key)}"]`)?.value || 'primary',
      };
    });
    const backends = [...tunnelBackends, ...meshBackends];
    const message = element<HTMLElement>('#forwardMessage');
    const button = element<HTMLButtonElement>('#forwardSubmit');
    if (!message || !button) return;
    if ((element<HTMLSelectElement>('#forwardServer')?.value || 'local') === state.forwardStatusServer && (state.forwardReadOnly || state.forwardStatusError)) return;
    if (!backends.length) { message.textContent = panelText('panel.selectAtLeastOneTunnelOr'); return; }
    const server = element<HTMLSelectElement>('#forwardServer');
    const data = {
      action: editingForward ? 'update' : 'create',
      server_id: editingForward?.server_id || server?.value || 'local',
      id: String(formData.get('id') || '').trim(),
      listen_ip: String(formData.get('listen_ip') || '').trim(),
      listen_port: Number(formData.get('listen_port')),
      backend_port: Number(formData.get('backend_port')),
      algorithm: formData.get('algorithm'),
      proxy_protocol: formData.get('proxy_protocol'),
      check_send_proxy: formData.get('check_send_proxy') === 'true',
      shutdown_sessions: formData.get('shutdown_sessions') === 'true',
      backends,
    };
    button.disabled = true;
    message.textContent = panelText('panel.validatingAndApplyingHaproxySettingsOn');
    try {
      const saved = await api('/api/v1/forwards', { method: 'POST', body: JSON.stringify(data) }) as { ha_apply?: { skipped_ipx_backends?: Array<{ rule_id: string; tunnel_id: string }> } };
      resetForwardForm();
      await Promise.all([loadForwards(true),refreshAll()]);
      const skipped = saved.ha_apply?.skipped_ipx_backends || [];
      if (skipped.length) {
        const routes = skipped.map((item) => `${item.rule_id}/${item.tunnel_id}`).join(`${panelText('panel.listSeparator')} `);
        message.textContent = panelText('panel.savedHaproxyLeftIpxRoutesDisabled', { v0: skipped.length, v1: routes });
      }
    } catch (error) {
      message.textContent = messageFrom(error);
    } finally { renderForwards(); }
  });
  element<HTMLSelectElement>('#forwardForm [name=algorithm]')?.addEventListener('change', renderForwards);
  element<HTMLButtonElement>('#forwardCancel')?.addEventListener('click', resetForwardForm);
  element<HTMLButtonElement>('#forwardCreateJump')?.addEventListener('click', () => {
    const field = element<HTMLInputElement>('#forwardForm [name=id]');
    if (field && !field.readOnly) field.focus();
  });
  element<HTMLButtonElement>('#forwardRefresh')?.addEventListener('click', () => { void loadForwards(true); });
  element<HTMLSelectElement>('#forwardServer')?.addEventListener('change', () => { void loadForwards(true); });
  element<HTMLElement>('#forwardRows')?.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const edit = target?.closest<HTMLElement>('[data-forward-edit]');
    const del = target?.closest<HTMLElement>('[data-forward-delete]');
    if (edit) { editForward(edit.dataset.forwardEdit || ''); return; }
    if (!del || !window.confirm(panelText('panel.deleteRule', { id: del.dataset.forwardDelete ?? '' }))) return;
    try {
      await api('/api/v1/forwards', { method: 'POST', body: JSON.stringify({ action: 'delete', id: del.dataset.forwardDelete ?? '', server_id: del.dataset.forwardServer || 'local' }) });
      await Promise.all([loadForwards(true),refreshAll()]);
    } catch (error) { window.alert(messageFrom(error)); }
  });

  return { renderForwards, resetForwardForm, loadForwards, stopForwardLoad };
}
