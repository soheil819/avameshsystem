import { transferTrafficCell, type TrafficSnapshot } from '../shared/format';
import { escapeHtml } from '../shared/html';
import { createForwardModel, type ForwardBackend, type ForwardRule, type MeshNode, type PanelForwardState, type TunnelRecord } from './forward-model';

type ApiClient = (path: string, options?: RequestInit) => Promise<any>;
type Dependencies = {
  state: PanelForwardState;
  api: ApiClient;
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
function checkedValues(name: string): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]:checked`)];
}

export function createForwardFeature({ state, api, refreshAll, renderProxyLines, tunnelType }: Dependencies) {
  const model = createForwardModel(state);
  let editingForward: EditingForward = null;

  function renderForwards(): void {
    const serverId = element<HTMLSelectElement>('#forwardServer')?.value || 'local';
    const service = element<HTMLElement>('#haproxyServiceState');
    if (service) {
      service.textContent = state.haproxy?.active ? `HAProxy فعال روی ${serverId === 'local' ? 'سرور مرکزی' : serverId}`
        : state.haproxy?.status === 'inactive' ? 'HAProxy نصب است · هنوز قانون فعالی نیست'
          : `HAProxy نصب/فعال نیست روی ${serverId === 'local' ? 'سرور مرکزی' : serverId}`;
      service.className = `pill ${state.haproxy?.active ? 'up' : 'warn'}`;
    }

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
        ? 'در Failover دقیقاً یک مسیر را «اصلی» و بقیه را «پشتیبان» کن. پشتیبان فقط وقتی مسیر اصلی ناسالم باشد استفاده می‌شود. اتصال‌های TCP قطع‌شده با تغییر مسیر خودکار از ابتدا وصل می‌شوند.'
        : algorithm === 'consistent'
          ? 'هش پایدار، اتصال‌های هر IP مبدأ را به مقصد ثابتی می‌فرستد و هنگام اضافه یا حذف مسیرها جابه‌جایی مقصدها را محدود می‌کند.'
          : algorithm === 'source'
            ? 'Source بر اساس IP مبدأ مقصد ثابتی انتخاب می‌کند؛ با تغییر تعداد مقصدها ممکن است تعداد زیادی از IPها به مقصد دیگری بروند.'
            : algorithm === 'random'
              ? 'HAProxy دو مقصد را تصادفی انتخاب می‌کند و اتصال را به کم‌بارترشان می‌فرستد؛ وزن مسیرها هم در انتخاب اثر دارد.'
              : algorithm === 'roundrobin'
                ? 'اتصال‌های جدید به‌ترتیب بین مقصدهای سالم پخش می‌شوند؛ وزن هر مسیر سهم آن را مشخص می‌کند.'
                : 'هر اتصال جدید به مسیری با کمترین تعداد اتصال فعال هدایت می‌شود؛ برای اتصال‌های طولانی‌مدت مناسب است.';
      const tunnelHtml = model.tunnelOptions(serverId).map((tunnel) => {
        const id = escapeHtml(tunnel.id);
        const role = roles.get(tunnel.id);
        const peer = model.peerAddress(tunnel, serverId);
        return `<label class="path-option"><input type="checkbox" name="forward_tunnels" value="${id}" ${selectedTunnels.has(tunnel.id) ? 'checked' : ''}><b>${id}</b><span class="pill path-type">${escapeHtml(tunnelType(tunnel))}</span><span class="path-distribution"><span class="path-priority" ${failover ? '' : 'hidden'}>نقش <select data-forward-role="${id}"><option value="primary" ${role !== 'backup' ? 'selected' : ''}>اصلی</option><option value="backup" ${role === 'backup' ? 'selected' : ''}>پشتیبان</option></select></span><span class="path-weight-control" ${failover ? 'hidden' : ''}>وزن <input type="number" min="1" max="256" value="${escapeHtml(weights.get(tunnel.id) || '1')}" data-forward-weight="${id}"></span></span><span class="pill path-health ${tunnel.health?.state === 'up' ? 'up' : tunnel.health?.state === 'down' ? 'down' : ''}">${escapeHtml(tunnel.health?.state || 'نامشخص')}</span><code>${escapeHtml(peer || 'IP مقصد مسیر را وارد کن')}</code><input class="path-target" type="text" dir="ltr" placeholder="${model.isIpx(tunnel) ? 'IP مقصد از مسیر رابط TUN/IPX' : 'IP مقصد مسیر (اختیاری)'}" value="${escapeHtml(addresses.get(tunnel.id) || peer)}" data-forward-address="${id}"></label>`;
      }).join('');
      const meshHtml = (state.routedMesh?.nodes || []).filter((node) => node.id !== serverId).map((node) => {
        const key = `mesh_${node.id}`;
        const role = roles.get(key);
        return `<label class="path-option"><input type="checkbox" name="forward_mesh_nodes" value="${escapeHtml(node.id)}" ${selectedMesh.has(node.id) ? 'checked' : ''}><b>${escapeHtml(node.id)}</b><span class="pill path-type">Mesh</span><span class="path-distribution"><span class="path-priority" ${failover ? '' : 'hidden'}>نقش <select data-forward-role="${escapeHtml(key)}"><option value="primary" ${role !== 'backup' ? 'selected' : ''}>اصلی</option><option value="backup" ${role === 'backup' ? 'selected' : ''}>پشتیبان</option></select></span><span class="path-weight-control" ${failover ? 'hidden' : ''}>وزن <input type="number" min="1" max="256" value="${escapeHtml(weights.get(key) || '1')}" data-forward-weight="${escapeHtml(key)}"></span></span><span class="pill path-health ${node.active ? 'up' : 'down'}">${node.active ? 'route فعال' : 'route غیرفعال'}</span><code>${escapeHtml(node.mesh_ip || '')}</code></label>`;
      }).join('');
      choices.innerHTML = tunnelHtml || meshHtml ? tunnelHtml + meshHtml : '<div class="empty">تونل یا گره Mesh دیگری برای این سرور پیدا نشد.</div>';
    }

    const body = element<HTMLTableSectionElement>('#forwardRows');
    if (!body) return;
    const rows = state.forwards.map((rule) => {
      const ruleServerId = rule.server_id || 'local';
      const tunnelById = new Map(model.tunnelList(ruleServerId).map((tunnel) => [tunnel.id, tunnel]));
      const paths = (rule.backends || []).map((backend) => {
        const tunnel = tunnelById.get(backend.tunnel_id || '') || { id: backend.tunnel_id || '' };
        const mesh = backend.target_type === 'mesh';
        const role = rule.algorithm === 'first' ? backend.role === 'backup' ? 'پشتیبان' : 'اصلی' : '';
        const label = mesh ? backend.node_id || '' : backend.tunnel_id || '';
        const backendType = mesh ? 'Mesh' : tunnelType(tunnel as TunnelRecord);
        return `<div class="forward-path-item"><div class="forward-path-head"><strong>${escapeHtml(label)}</strong><span class="pill">${escapeHtml(backendType)}</span>${role ? `<span class="pill path-role">${role}</span>` : ''}${model.pathBadge(rule, backend)}</div><code class="forward-path-address">${escapeHtml(backend.address || '')}:${escapeHtml(rule.backend_port)}</code></div>`;
      }).join('');
      const algorithm = rule.algorithm === 'first' ? 'Failover · اصلی و پشتیبان' : rule.algorithm === 'leastconn' ? 'کمترین اتصال' : rule.algorithm === 'roundrobin' ? 'چرخشی' : rule.algorithm === 'source' ? 'ثبات بر اساس IP مبدأ' : rule.algorithm === 'consistent' ? 'هش پایدار IP مبدأ' : rule.algorithm === 'random' ? 'تصادفی · دو انتخاب' : rule.algorithm || '';
      const serverLabel = ruleServerId === 'local' ? 'سرور مرکزی' : ruleServerId;
      return `<tr class="forward-rule-row"><td class="code"><strong>${escapeHtml(rule.id)}</strong><br><small>${escapeHtml(serverLabel)}</small>${rule.enabled === false ? '<br><span class="pill warn">غیرفعال</span>' : ''}</td><td class="code">${escapeHtml(rule.listen_ip)}:${escapeHtml(rule.listen_port)}</td><td class="forward-paths-cell"><div class="forward-backend-grid">${paths}</div></td><td><span class="pill algorithm-pill">${escapeHtml(algorithm)}</span></td><td><div class="forward-actions"><button class="ghost" data-forward-edit="${escapeHtml(rule.id)}">ویرایش</button><button class="danger" data-forward-delete="${escapeHtml(rule.id)}" data-forward-server="${escapeHtml(ruleServerId)}">حذف</button></div></td></tr>`;
    }).join('');
    body.innerHTML = rows || '<tr><td colspan="6" class="empty">هنوز قانون پورت‌فورواردی نساخته‌ای.</td></tr>';
    for (const row of body.rows) {
      if (row.cells.length < 3) continue;
      const id = row.cells[0].querySelector('strong')?.textContent;
      const rule = state.forwards.find((item) => item.id === id);
      const cell = row.insertCell(4);
      cell.className = 'traffic-cell';
      cell.innerHTML = transferTrafficCell(rule?.traffic as TrafficSnapshot | undefined, '↓ از کاربران', '↑ به کاربران');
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
    if (submit) submit.textContent = 'ساخت و فعال‌سازی';
    if (cancel) cancel.hidden = true;
    if (message) message.textContent = '';
    renderForwards();
    renderProxyLines();
  }

  function editForward(id: string): void {
    const rule = state.forwards.find((item) => item.id === id);
    const form = element<HTMLFormElement>('#forwardForm');
    const server = element<HTMLSelectElement>('#forwardServer');
    if (!rule || !form || !server) return;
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
    if (submit) submit.textContent = 'ذخیره و اعمال';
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
    if (!backends.length) { message.textContent = 'حداقل یک مسیر تونلی یا Mesh انتخاب کن.'; return; }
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
    message.textContent = 'در حال اعتبارسنجی و اعمال HAProxy روی سرور انتخاب‌شده…';
    try {
      await api('/api/v1/forwards', { method: 'POST', body: JSON.stringify(data) });
      resetForwardForm();
      await refreshAll();
    } catch (error) {
      message.textContent = messageFrom(error);
    } finally { button.disabled = false; }
  });
  element<HTMLSelectElement>('#forwardForm [name=algorithm]')?.addEventListener('change', renderForwards);
  element<HTMLButtonElement>('#forwardCancel')?.addEventListener('click', resetForwardForm);
  element<HTMLButtonElement>('#forwardRefresh')?.addEventListener('click', () => { void refreshAll(); });
  element<HTMLSelectElement>('#forwardServer')?.addEventListener('change', () => { renderForwards(); void refreshAll(); });
  element<HTMLElement>('#forwardRows')?.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const edit = target?.closest<HTMLElement>('[data-forward-edit]');
    const del = target?.closest<HTMLElement>('[data-forward-delete]');
    if (edit) { editForward(edit.dataset.forwardEdit || ''); return; }
    if (!del || !window.confirm(`قانون ${del.dataset.forwardDelete} حذف شود؟`)) return;
    try {
      await api('/api/v1/forwards', { method: 'POST', body: JSON.stringify({ action: 'delete', id: del.dataset.forwardDelete, server_id: del.dataset.forwardServer || 'local' }) });
      await refreshAll();
    } catch (error) { window.alert(messageFrom(error)); }
  });

  return { renderForwards, resetForwardForm };
}
