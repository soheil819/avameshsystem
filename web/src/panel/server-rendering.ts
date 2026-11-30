import { escapeHtml } from '../shared/html';
import type { TunnelRecord } from './forward-model';

type Server = { id: string; name?: string; host: string; user?: string; location?: string; proxy_server_id?: string; proxy_line_id?: string };
type ServerStatus = {
  id: string;
  app_version?: string;
  reachable?: boolean;
  services?: string[];
  tunnels?: TunnelRecord[];
  telegram_resource_metrics?: string[];
  telegram_resources_enabled?: boolean;
};
type ProxyLine = { runtime_only?: boolean; private_ready?: boolean; id: string; protocol: string; address: string; port: number };
type UpdateStatus = { state?: string; update_available?: boolean; latest_version?: string };
type ServerUpdateProgress = { label: string; idleLabel: string; phase: 'running' | 'done'; succeeded?: boolean };
type ServerRenderState = {
  role: string;
  servers: Server[];
  serverStatus: ServerStatus[];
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
    if (proxyServerSelect) updateOptions(proxyServerSelect, '<option value="">بدون پروکسی</option>' + options);
    const editProxySelect = element<HTMLSelectElement>('#serverEditForm [name=proxy_server_id]');
    if (editProxySelect) updateOptions(editProxySelect, '<option value="">بدون پروکسی</option>' + options);

    const lineOptions = state.proxyLines.filter((line) => !line.runtime_only && line.private_ready !== false).map((line) => `<option value="${escapeHtml(line.id)}">${escapeHtml(line.id)} · ${escapeHtml(line.protocol)} · ${escapeHtml(line.address)}:${escapeHtml(line.port)}</option>`).join('');
    for (const selector of ['#proxyLineSelect', '#serverEditForm [name=proxy_line_id]']) {
      const select = element<HTMLSelectElement>(selector);
      if (select) updateOptions(select, '<option value="">بدون خط پروکسی</option>' + lineOptions);
    }
    const addForm = element<HTMLFormElement>('#serverForm');
    if (addForm) addForm.hidden = !isAdmin;

    const update = state.panelUpdateStatus;
    const updateLabel = update?.update_available ? `به‌روزرسانی پنل به ${escapeHtml(update.latest_version || '')}` : 'بررسی و به‌روزرسانی پنل';
    const localAction = isAdmin ? `<button class="ghost" data-panel-action="update" ${update?.state === 'installing' ? 'disabled' : ''}>${updateLabel}</button>` : 'سرور اصلی پنل';
    const reportButton = (id: string, item?: ServerStatus): string => {
      const metrics = item?.telegram_resource_metrics || ['cpu', 'memory', 'swap', 'disk', 'network'];
      return isAdmin ? `<button class="ghost resource-report-button" data-resource-config="${escapeHtml(id)}">گزارش تلگرام · ${item?.telegram_resources_enabled === false ? 'خاموش' : 'فعال'} · ${metrics.length} شاخص</button>` : '—';
    };
    const localReport = reportButton('local', local);
    const localRow = `<tr><td>local</td><td>سرور مرکزی · پنل</td><td>—</td><td>${localServicesActive ? '<span class="pill up">فعال</span>' : '<span class="pill warn">بررسی شود</span>'}</td><td>${localTunnelCount}</td><td><span class="pill">${escapeHtml(local?.app_version || currentVersion)}${update?.update_available ? ' · نسخهٔ جدید موجود است' : ''}</span></td><td>${localReport}</td><td>${localAction}</td></tr>`;
    const remoteRows = state.servers.map((server) => {
      const status = statusById.get(server.id);
      const servicesActive = status?.services?.every((service) => service === 'active');
      const location = server.location === 'iran' ? 'ایران' : 'خارج از ایران';
      const report = reportButton(server.id, status);
      const updateProgress = state.serverUpdateProgress[server.id];
      const proxyRoute = server.proxy_server_id ? `<br><small>از مسیر SSH ${escapeHtml(server.proxy_server_id)}</small>` : '';
      const proxyLine = server.proxy_line_id ? `<br><small>از خط Xray ${escapeHtml(server.proxy_line_id)}</small>` : '';
      const actions = isAdmin
        ? `<button class="ghost" data-server-action="test" data-id="${escapeHtml(server.id)}">تست SSH</button> <button class="ghost server-install-btn${updateProgress?.phase === 'running' ? ' is-running' : ''}" data-server-action="install" data-id="${escapeHtml(server.id)}" data-idle-label="${escapeHtml(updateProgress?.idleLabel || `به‌روزرسانی به ${currentVersion}`)}" ${updateProgress ? 'disabled' : ''}><span class="server-install-fill" aria-hidden="true"${updateProgress?.phase === 'done' ? ` style="width:100%;${updateProgress.succeeded ? 'background:linear-gradient(90deg,#087f78,#20b89f)' : 'background:linear-gradient(90deg,#a83d44,#e35c64)'}"` : ''}></span><span class="server-install-label">${escapeHtml(updateProgress?.label || `به‌روزرسانی به ${currentVersion}`)}</span></button> <button class="ghost" data-server-action="edit" data-id="${escapeHtml(server.id)}">ویرایش اتصال</button> <button class="danger" data-server-action="delete" data-id="${escapeHtml(server.id)}">حذف</button>`
        : 'فقط مشاهده';
      const appVersion = status?.app_version || 'نامشخص';
      const updateNotice = status?.app_version && status.app_version !== currentVersion ? ' · نیاز به به‌روزرسانی' : '';
      const serviceLabel = servicesActive ? '<span class="pill up">فعال</span>' : status?.reachable ? '<span class="pill warn">بررسی شود</span>' : '—';
      const sshLabel = status?.reachable ? '<span class="pill up">SSH متصل</span>' : '<span class="pill down">دردسترس نیست</span>';
      return `<tr><td>${escapeHtml(server.id)}</td><td class="code">${escapeHtml(server.user || 'root')}@${escapeHtml(server.host)}<br><small class="pill">${location}</small>${proxyRoute}${proxyLine}</td><td>${sshLabel}</td><td>${serviceLabel}</td><td>${status?.tunnels?.length ?? '—'}</td><td><span class="pill">${escapeHtml(appVersion)}${updateNotice}</span></td><td>${report}</td><td>${actions}</td></tr>`;
    }).join('');
    const rows = element<HTMLTableSectionElement>('#serverRows');
    if (rows) rows.innerHTML = localRow + (remoteRows || '<tr><td colspan="8" class="empty">هنوز سرور مدیریت‌شده‌ای ثبت نشده است.</td></tr>');
    const newTunnel = element<HTMLButtonElement>('#newTunnel');
    if (newTunnel) newTunnel.hidden = state.role === 'viewer';
    const accountsNav = element<HTMLElement>('[data-page="accounts"]');
    if (accountsNav) accountsNav.hidden = !isAdmin;
  }

  return { renderServers };
}
