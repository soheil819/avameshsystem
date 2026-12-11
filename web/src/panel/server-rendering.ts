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
type ProxyLine = { runtime_only?: boolean; private_ready?: boolean; id: string; protocol: string; address: string; port: number };
type UpdateStatus = { state?: string; update_available?: boolean; latest_version?: string };
type ServerUpdateProgress = { label: string; idleLabel: string; phase: 'running' | 'done'; succeeded?: boolean };
type ServerRenderState = {
  role: string;
  sharedMeshView?: SharedServerView | null;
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
function rewritePhaseLabel(phase?: string): string {
  const labels: Record<string, string> = {
    discovering: 'شناسایی تونل‌ها و مقصدهای مرتبط',
    rewriting_forwards: 'بازنویسی فورواردها',
    mesh_reconcile: 'هماهنگ‌سازی Mesh (شامل Pango)',
  };
  return phase ? labels[phase] || `مرحلهٔ گزارش‌شده: ${phase}` : 'مرحله از سرور گزارش نشده';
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
    value === false ? `<span class="pill warn">${negative}</span>` : '<span class="pill">نامشخص</span>';
  return [...listed.values()].map(node => {
    const central = node.id === 'local';
    const local = !central && node.id === view.recipient_id;
    const roleBadge = central
      ? '<span class="pill server-role-badge is-core">Core · مرکزی</span>'
      : '<span class="pill server-role-badge is-slave">اسلیو</span>';
    const marker = local ? '<span class="pill up server-self-badge">این سرور</span>' : '';
    const count = node.tunnel_count === undefined && (central || node.reachable === true)
      ? counts.get(node.id) ?? 0 : Number.isInteger(node.tunnel_count) ? node.tunnel_count : '—';
    const rowClass = central ? 'server-row server-row-core' : 'server-row server-row-slave';
    return `<tr class="${rowClass}"><td data-label="شناسه"><div class="server-id-cell"><bdi class="server-id-name">${escapeHtml(central ? 'سرور مرکزی' : node.name || node.id)}</bdi><div class="server-meta-tags">${roleBadge}${marker}</div></div></td><td data-label="میزبان" class="code"><bdi dir="ltr">${escapeHtml(node.host || '—')}</bdi></td><td data-label="SSH">${central ? '<span class="server-muted-dash">محلی</span>' : pill(node.reachable, 'SSH متصل', 'دردسترس نیست')}</td><td data-label="سرویس پنل">${pill(node.panel_active, 'فعال', 'بررسی شود')}</td><td>${count}</td><td data-label="نسخه"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(node.app_version || 'نامشخص')}</bdi></span></td><td data-label="گزارش تلگرام"><span class="server-muted-dash">—</span></td><td data-label="عملیات"><span class="server-readonly-tag">فقط مشاهده</span></td></tr>`;
  }).join('') || '<tr><td colspan="8" class="empty">هنوز فهرستی از سرور مرکزی دریافت نشده است.</td></tr>';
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
          ? 'فهرست فقط برای مشاهده است؛ اطلاعات همگام‌سازی ممکن است قدیمی باشد.'
          : 'فهرست شبکه فقط برای مشاهده است. وضعیت SSH از دید پنل مرکزی است.';
      }
    }
    if (shared) {
      const rows = element<HTMLTableSectionElement>('#serverRows');
      if (rows) rows.innerHTML = renderSharedServerRows(shared);
      return;
    }

    const update = state.panelUpdateStatus;
    const updateLabel = update?.update_available ? `به‌روزرسانی پنل به ${escapeHtml(update.latest_version || '')}` : 'بررسی و به‌روزرسانی پنل';
    const localAction = isAdmin
      ? `<div class="server-actions"><div class="server-actions-main"><button class="ghost" data-panel-action="update" ${update?.state === 'installing' ? 'disabled' : ''}>${updateLabel}</button></div></div>`
      : '<span class="server-readonly-tag">سرور اصلی پنل</span>';
    const reportButton = (id: string, item?: ServerStatus): string => {
      const metrics = item?.telegram_resource_metrics || ['cpu', 'memory', 'swap', 'disk', 'network'];
      const enabled = item?.telegram_resources_enabled !== false;
      return isAdmin
        ? `<button class="ghost resource-report-button" data-resource-config="${escapeHtml(id)}"><span class="resource-report-title">گزارش تلگرام</span><small class="resource-report-meta">${enabled ? `فعال · ${metrics.length} شاخص` : 'خاموش'}</small></button>`
        : '<span class="server-muted-dash">—</span>';
    };
    const localReport = reportButton('local', local);
    const localVersion = local?.app_version || currentVersion;
    const localVersionCell = `<div class="server-version-stack"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(localVersion)}</bdi></span>${update?.update_available ? `<span class="pill warn">نسخهٔ جدید: <bdi dir="ltr">${escapeHtml(update.latest_version || '')}</bdi></span>` : ''}</div>`;
    const localRow = `<tr class="server-row server-row-core"><td data-label="شناسه"><div class="server-id-cell"><bdi dir="ltr" class="server-id-name">local</bdi><span class="pill server-role-badge is-core">Core · مرکزی</span></div></td><td data-label="میزبان"><div class="server-host-cell"><strong>سرور مرکزی پنل</strong><small class="server-meta-line">میزبان اصلی مدیریت شبکه</small></div></td><td data-label="SSH"><span class="server-muted-dash">محلی</span></td><td data-label="سرویس پنل">${localServicesActive ? '<span class="pill up">فعال</span>' : '<span class="pill warn">بررسی شود</span>'}</td><td data-label="تونل‌ها" class="server-count-cell">${localTunnelCount}</td><td data-label="نسخه">${localVersionCell}</td><td data-label="گزارش تلگرام">${localReport}</td><td data-label="عملیات">${localAction}</td></tr>`;
    const remoteRows = state.servers.map((server) => {
      const status = statusById.get(server.id);
      const servicesActive = status?.services?.every((service) => service === 'active');
      const location = server.location === 'iran' ? 'ایران' : 'خارج از ایران';
      const report = reportButton(server.id, status);
      const updateProgress = state.serverUpdateProgress[server.id];
      const proxyRoute = server.proxy_server_id ? `<span class="server-route-chip">از مسیر SSH <bdi dir="ltr">${escapeHtml(server.proxy_server_id)}</bdi></span>` : '';
      const proxyLine = server.proxy_line_id ? `<span class="server-route-chip">از خط Xray <bdi dir="ltr">${escapeHtml(server.proxy_line_id)}</bdi></span>` : '';
      const rewriteInfo = server.host_rewrite;
      const rewrite = rewriteInfo?.state === 'pending'
        ? `<div class="server-rewrite-box"><div class="server-rewrite-head"><span class="pill warn">بازنویسی معوق · سرویس تأییدنشده</span><small>تلاش‌ها: ${Number.isFinite(rewriteInfo.attempts) ? rewriteInfo.attempts : 0}</small></div><small class="server-rewrite-ips">IP قبلی: <bdi dir="ltr">${escapeHtml(rewriteInfo.old_host || '—')}</bdi> ← IP جدید: <bdi dir="ltr">${escapeHtml(rewriteInfo.new_host || server.host)}</bdi></small><small class="server-rewrite-phase">مرحله: ${escapeHtml(rewritePhaseLabel(rewriteInfo.phase))}</small>${rewriteInfo.error ? `<small class="server-rewrite-error">خطا: <bdi dir="auto">${escapeHtml(rewriteInfo.error)}</bdi></small>` : ''}</div>` : '';
      const actions = isAdmin
        ? `<div class="server-actions"><div class="server-actions-main">${rewriteInfo?.state === 'pending' ? `<button class="ghost" data-server-action="host-rewrite-retry" data-id="${escapeHtml(server.id)}">تلاش دوبارهٔ بازنویسی (${Number.isFinite(rewriteInfo.attempts) ? rewriteInfo.attempts : 0})</button>` : ''}<button class="ghost" data-server-action="test" data-id="${escapeHtml(server.id)}">تست SSH</button><button class="ghost" data-server-action="ipsec-preflight" data-id="${escapeHtml(server.id)}">بررسی IPsec</button><button class="ghost server-install-btn${updateProgress?.phase === 'running' ? ' is-running' : ''}" data-server-action="install" data-id="${escapeHtml(server.id)}" data-idle-label="${escapeHtml(updateProgress?.idleLabel || `به‌روزرسانی به ${currentVersion}`)}" ${updateProgress ? 'disabled' : ''}><span class="server-install-fill" aria-hidden="true"${updateProgress?.phase === 'done' ? ` style="width:100%;${updateProgress.succeeded ? 'background:linear-gradient(90deg,#087f78,#20b89f)' : 'background:linear-gradient(90deg,#a83d44,#e35c64)'}"` : ''}></span><span class="server-install-label">${escapeHtml(updateProgress?.label || `به‌روزرسانی به ${currentVersion}`)}</span></button><button class="ghost" data-server-action="edit" data-id="${escapeHtml(server.id)}">ویرایش اتصال</button></div><div class="server-actions-danger"><button class="danger" data-server-action="delete" data-id="${escapeHtml(server.id)}">حذف</button></div></div>`
        : '<span class="server-readonly-tag">فقط مشاهده</span>';
      const appVersion = status?.app_version || 'نامشخص';
      const needsUpdate = Boolean(status?.app_version && status.app_version !== currentVersion);
      const versionCell = `<div class="server-version-stack"><span class="pill server-version-pill"><bdi dir="ltr">${escapeHtml(appVersion)}</bdi></span>${needsUpdate ? '<span class="pill warn">نیاز به به‌روزرسانی</span>' : ''}</div>`;
      const serviceLabel = server.host_rewrite?.state === 'pending' ? '<span class="pill warn">وضعیت runtime تأییدنشده</span>' : servicesActive ? '<span class="pill up">فعال</span>' : status?.reachable ? '<span class="pill warn">بررسی شود</span>' : '<span class="server-muted-dash">—</span>';
      const sshLabel = status?.reachable === true ? '<span class="pill up">SSH متصل</span>' : status?.reachable === false ? '<span class="pill down">دردسترس نیست</span>' : '<span class="pill">در انتظار بررسی</span>';
      const rowClasses = ['server-row', 'server-row-slave', status?.reachable === false ? 'is-offline' : '', rewriteInfo?.state === 'pending' ? 'is-pending-rewrite' : ''].filter(Boolean).join(' ');
      return `<tr class="${rowClasses}"><td data-label="شناسه"><div class="server-id-cell"><bdi dir="ltr" class="server-id-name">${escapeHtml(server.id)}</bdi><span class="pill server-role-badge is-slave">اسلیو</span></div></td><td data-label="میزبان"><div class="server-host-cell"><bdi dir="ltr" class="server-host-addr">${escapeHtml(server.user || 'root')}@${escapeHtml(server.host)}</bdi><div class="server-meta-tags"><span class="pill server-loc-pill">${location}</span>${proxyRoute}${proxyLine}</div>${rewrite}</div></td><td data-label="SSH">${sshLabel}</td><td data-label="سرویس پنل">${serviceLabel}</td><td data-label="تونل‌ها" class="server-count-cell">${status?.tunnels?.length ?? '—'}</td><td data-label="نسخه">${versionCell}</td><td data-label="گزارش تلگرام">${report}</td><td data-label="عملیات">${actions}</td></tr>`;
    }).join('');
    const rows = element<HTMLTableSectionElement>('#serverRows');
    if (rows) rows.innerHTML = localRow + (remoteRows || '<tr><td colspan="8" class="empty">هنوز سرور مدیریت‌شده‌ای ثبت نشده است.</td></tr>');
  }

  return { renderServers };
}
