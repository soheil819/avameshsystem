import { escapeHtml } from '../shared/html';
import {
  allServers,
  groupedTunnels,
  networkSummary,
  pendingBillingCount,
  resourceOf,
  roleLabel,
  statusOf,
  totalPendingBilling,
  tunnelGroupStatus,
} from './data';
import { formatNumber, formatShortDate, formatShortTime, formatToman, t } from './i18n';
import {
  formatBytes,
  formatBytesLocale,
  healthPill,
  meterTone,
  percentage,
  quotaPercent,
  safeSubscriptionUrl,
  transferHtml,
} from './presenters';
import { renderTopologyMarkup } from './topology';
import type {
  BillingProvider,
  BillingRequestRow,
  MmdUser,
  PasarGuardAdmin,
  PasarGuardSortKey,
  PasarGuardUser,
  TelegramState,
} from './types';

function el<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Mini App view element is missing: ${selector}`);
  return found;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export type ViewCallbacks = {
  onOpenSubscription: (provider: BillingProvider, username: string, url: string) => void;
  onCopySubscription: (url: string) => void;
  onOpenBillingReview: (provider: BillingProvider, row: BillingRequestRow) => void;
  onSortPasarGuard: (key: PasarGuardSortKey) => void;
  onDirectoryPage: (kind: 'pg-users' | 'pg-admins' | 'mmd-users', dir: 'prev' | 'next' | 'retry') => void;
  onRetryCapabilities: () => void;
  onRefreshBilling: () => void;
};

export function createTelegramViews(state: TelegramState, callbacks: ViewCallbacks) {
  function syncStaticI18n(): void {
    const loc = state.locale;
    document.documentElement.lang = loc;
    document.documentElement.dir = loc === 'en' ? 'ltr' : 'rtl';
    document.documentElement.dataset.layoutTheme = state.theme;

    for (const node of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
      const key = node.dataset.i18n as Parameters<typeof t>[1];
      if (key) node.textContent = t(loc, key);
    }
    for (const node of document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) {
      const key = node.dataset.i18nPlaceholder as Parameters<typeof t>[1];
      if (key) node.placeholder = t(loc, key);
    }
    for (const node of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
      const key = node.dataset.i18nAria as Parameters<typeof t>[1];
      if (key) node.setAttribute('aria-label', t(loc, key));
    }

    el('#roleLabel').textContent = roleLabel(state);
    el('#liveBadgeText').textContent = state.preview ? t(loc, 'status.preview') : t(loc, 'status.live');
    el('#langToggleBtn').textContent = loc === 'fa' ? 'EN' : 'FA';
    el('#themeToggleBtn').textContent = state.theme === 'atlas' ? 'Neon' : 'Atlas';
    el('#greeting').textContent = state.user
      ? t(loc, 'home.greetingUser', { name: state.user })
      : t(loc, 'home.greetingDefault');

    const pendingTotal = totalPendingBilling(state);
    const badge = el('#billingNavBadge');
    badge.hidden = pendingTotal <= 0;
    badge.textContent = pendingTotal > 99 ? '99+' : formatNumber(loc, pendingTotal);
  }

  function renderStats(): void {
    const loc = state.locale;
    const summary = networkSummary(state.snapshot);
    const pendingTotal = totalPendingBilling(state);
    const fourthStat =
      state.role === 'admin' && state.capabilities.billing
        ? `<div class="stat"><span>${escapeHtml(t(loc, 'home.stat.pending'))}</span><b class="${pendingTotal ? 'warn' : 'ok'}">${escapeHtml(formatNumber(loc, pendingTotal))}</b></div>`
        : `<div class="stat"><span>${escapeHtml(t(loc, 'home.stat.role'))}</span><b class="role-val">${escapeHtml(roleLabel(state))}</b></div>`;

    el('#stats').innerHTML = `
      <div class="stat"><span>${escapeHtml(t(loc, 'home.stat.servers'))}</span><b class="${summary.serverOnline === summary.serverTotal ? 'ok' : 'warn'}">${escapeHtml(formatNumber(loc, summary.serverOnline))}<small> / ${escapeHtml(formatNumber(loc, summary.serverTotal))}</small></b></div>
      <div class="stat"><span>${escapeHtml(t(loc, 'home.stat.tunnels'))}</span><b class="${summary.tunnelDegraded ? 'bad' : 'ok'}">${escapeHtml(formatNumber(loc, summary.tunnelHealthy))}<small> / ${escapeHtml(formatNumber(loc, summary.tunnelTotal))}</small></b></div>
      <div class="stat"><span>${escapeHtml(t(loc, 'home.stat.alerts'))}</span><b class="${summary.alertCount ? 'bad' : 'ok'}">${escapeHtml(formatNumber(loc, summary.alertCount))}</b></div>
      ${fourthStat}
    `;

    el('#alertCount').textContent = summary.alertCount
      ? t(loc, 'home.alerts.count', { count: formatNumber(loc, summary.alertCount) })
      : t(loc, 'home.alerts.stable');

    el('#lastUpdated').textContent = state.lastUpdatedAt
      ? formatShortTime(loc, state.lastUpdatedAt)
      : '—';
  }

  function renderHome(): void {
    const loc = state.locale;
    const rows: string[] = [];
    for (const server of allServers(state.snapshot)) {
      const status = statusOf(state.snapshot, server.id);
      if (status.reachable === false) {
        const displayName = loc === 'en' && server.id === 'local' ? 'Central Core' : (server.name || server.id);
        rows.push(`<article class="item is-alert">
          <div class="item-main">
            <div>
              <div class="item-title">${escapeHtml(displayName)}</div>
              <div class="item-sub">${escapeHtml(t(loc, 'home.alerts.serverDown', { host: server.host || server.id }))}</div>
            </div>
            ${healthPill('down', t(loc, 'network.offline'), loc)}
          </div>
        </article>`);
      }
    }
    for (const [id, tunnels] of groupedTunnels(state.snapshot)) {
      if (tunnelGroupStatus(tunnels) === 'down') {
        rows.push(`<article class="item is-alert">
          <div class="item-main">
            <div>
              <div class="item-title"><bdi dir="ltr">${escapeHtml(id)}</bdi></div>
              <div class="item-sub">${escapeHtml(t(loc, 'home.alerts.tunnelDown'))}</div>
            </div>
            ${healthPill('down', t(loc, 'network.down'), loc)}
          </div>
          ${state.role === 'admin' ? `<div class="action-bar"><div class="action-bar-main"><button type="button" class="action" data-op="restart" data-tunnel="${escapeHtml(id)}">↻ ${escapeHtml(t(loc, 'network.tunnelRestart'))}</button></div></div>` : ''}
        </article>`);
      }
    }
    el('#alerts').innerHTML = rows.join('') || `<div class="empty-card">${escapeHtml(t(loc, 'home.alerts.empty'))}</div>`;
    el('#homeTopology').innerHTML = renderTopologyMarkup(state.snapshot, loc, { compact: true });
  }

  function renderServers(): void {
    const loc = state.locale;
    const addBtn = el<HTMLButtonElement>('#addServerBtn');
    addBtn.hidden = state.role !== 'admin';

    const rows = allServers(state.snapshot).map((server) => {
      const isCore = server.id === 'local';
      const status = statusOf(state.snapshot, server.id);
      const resource = resourceOf(state.snapshot, server.id);
      const count = state.snapshot.tunnels.filter((tunnel) => String(tunnel.server_id || 'local') === String(server.id)).length;
      const health = status.reachable === true ? 'up' : status.reachable === false ? 'down' : 'unknown';
      const displayName = loc === 'en' && isCore ? 'Central Core' : (server.name || server.id);
      const displayHost = loc === 'en' && isCore ? 'Central Panel' : (server.host || '—');
      const cpu = Number(resource.cpu_percent || 0);
      const ram = Number(resource.memory_percent || 0);
      const canManage = state.role === 'admin' && !isCore;

      return `<article class="item server-card ${isCore ? 'is-core' : 'is-slave'}">
        <div class="item-main">
          <div class="item-head-stack">
            <div class="item-title-row">
              <span class="item-title">${escapeHtml(displayName)}</span>
              <span class="role-badge ${isCore ? 'is-core' : 'is-slave'}">${escapeHtml(isCore ? t(loc, 'network.core') : t(loc, 'network.slave'))}</span>
            </div>
            <div class="item-sub">
              <bdi dir="ltr">${escapeHtml(displayHost)}</bdi> · ${escapeHtml(t(loc, 'network.tunnelsCount', { count: formatNumber(loc, count) }))} · <bdi dir="ltr">${escapeHtml(status.app_version || '—')}</bdi>
            </div>
          </div>
          ${healthPill(health, health === 'up' ? t(loc, 'network.online') : health === 'down' ? t(loc, 'network.offline') : t(loc, 'network.unknown'), loc)}
        </div>
        <div class="metric-grid">
          <div class="metric">
            <div class="metric-row"><span>CPU</span><b>${cpu.toFixed(1)}%</b></div>
            <div class="progress"><i class="${meterTone(cpu)}" style="width:${percentage(cpu)}%"></i></div>
          </div>
          <div class="metric">
            <div class="metric-row"><span>RAM</span><b>${ram.toFixed(1)}%</b></div>
            <div class="progress"><i class="${meterTone(ram)}" style="width:${percentage(ram)}%"></i></div>
          </div>
        </div>
        <div class="action-bar">
          <div class="action-bar-main">
            ${canManage ? `<button type="button" class="action" data-server-test="${escapeHtml(server.id)}">${escapeHtml(t(loc, 'network.serverTest'))}</button>` : ''}
            <button type="button" class="action ghost" data-nav-target="network:resources">${escapeHtml(t(loc, 'network.serverResources'))}</button>
          </div>
          ${canManage ? `<div class="action-bar-danger"><button type="button" class="action danger" data-server-delete="${escapeHtml(server.id)}">${escapeHtml(t(loc, 'action.delete'))}</button></div>` : ''}
        </div>
      </article>`;
    }).join('');

    el('#serversList').innerHTML = rows || `<div class="empty-card">${escapeHtml(t(loc, 'network.noServers'))}</div>`;
  }

  function renderTunnels(): void {
    const loc = state.locale;
    const groups = groupedTunnels(state.snapshot);
    el('#tunnelCount').textContent = t(loc, 'network.tunnelsCount', { count: formatNumber(loc, groups.length) });
    el('#tunnelsList').innerHTML = groups.map(([id, tunnels]) => {
      const status = tunnelGroupStatus(tunnels);
      const ips = tunnels.map((tunnel) => tunnel.health?.interface_local_ip || tunnel.metadata?.tun_local || '—').join(' ⇄ ');
      const servers = tunnels.map((tunnel) => tunnel.server_id || 'local').join(' ⇄ ');
      const first = tunnels[0];
      const rtt = tunnels
        .map((tunnel) => tunnel.health?.rtt_ms)
        .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
        .map((value) => `${value.toFixed(1)}ms`)
        .join(' / ') || '—';
      const traffic = tunnels.find((tunnel) => tunnel.traffic)?.traffic;

      return `<article class="item">
        <div class="item-main">
          <div class="item-head-stack">
            <div class="item-title"><bdi dir="ltr">${escapeHtml(id)}</bdi></div>
            <div class="item-sub"><bdi dir="ltr">${escapeHtml(servers)}</bdi> · <bdi dir="ltr">${escapeHtml(ips)}</bdi></div>
          </div>
          ${healthPill(status, status === 'up' ? t(loc, 'network.up') : status === 'down' ? t(loc, 'network.down') : t(loc, 'network.unknown'), loc)}
        </div>
        <div class="item-meta-chips">
          <span class="badge-chip"><bdi dir="ltr">${escapeHtml(first?.metadata?.transport || first?.kind || 'tunnel')}</bdi></span>
          <span class="badge-chip">MTU <bdi dir="ltr">${escapeHtml(first?.metadata?.mtu || first?.metadata?.tun_mtu || '—')}</bdi></span>
          <span class="badge-chip">RTT <bdi dir="ltr">${escapeHtml(rtt)}</bdi></span>
        </div>
        <div class="item-traffic">${transferHtml(traffic, t(loc, 'network.trafficReceived'), t(loc, 'network.trafficSent'), t(loc, 'network.trafficTotal'), t(loc, 'network.trafficPending'))}</div>
        ${state.role === 'admin' ? `<div class="action-bar">
          <div class="action-bar-main">
            <button type="button" class="action primary" data-op="start" data-tunnel="${escapeHtml(id)}">▶ ${escapeHtml(t(loc, 'network.tunnelStart'))}</button>
            <button type="button" class="action" data-op="restart" data-tunnel="${escapeHtml(id)}">↻ ${escapeHtml(t(loc, 'network.tunnelRestart'))}</button>
          </div>
          <div class="action-bar-danger">
            <button type="button" class="action danger" data-op="stop" data-tunnel="${escapeHtml(id)}">⏸ ${escapeHtml(t(loc, 'network.tunnelStop'))}</button>
          </div>
        </div>` : ''}
      </article>`;
    }).join('') || `<div class="empty-card">${escapeHtml(t(loc, 'network.noTunnels'))}</div>`;
  }

  function renderTopologyView(): void {
    el('#networkTopology').innerHTML = renderTopologyMarkup(state.snapshot, state.locale, {
      compact: false,
      selectedId: state.selectedTopologyId,
    });
  }

  function renderResourcesAndForwards(): void {
    const loc = state.locale;
    const metricLabels: Array<[string, keyof ReturnType<typeof resourceOf>]> = [
      ['CPU', 'cpu_percent'],
      ['RAM', 'memory_percent'],
      [loc === 'en' ? 'Disk' : 'دیسک', 'disk_percent'],
      ['Swap', 'swap_percent'],
    ];

    const resRows = allServers(state.snapshot).map((server) => {
      const resource = resourceOf(state.snapshot, server.id);
      const status = statusOf(state.snapshot, server.id);
      const displayName = loc === 'en' && server.id === 'local' ? 'Central Core' : (server.name || server.id);
      const sampleTime = resource.checked_at
        ? formatShortTime(loc, resource.checked_at * 1000)
        : t(loc, 'network.unknown');
      const health = status.reachable === true ? 'up' : status.reachable === false ? 'down' : 'unknown';

      const metrics = metricLabels.map(([label, key]) => {
        const val = Number(resource[key] || 0);
        const foot =
          key === 'cpu_percent'
            ? `Load ${Number(resource.load_1m || 0).toFixed(2)}`
            : key === 'memory_percent'
              ? `${formatBytes(resource.memory_used_bytes)} / ${formatBytes(resource.memory_total_bytes)}`
              : key === 'disk_percent'
                ? `${formatBytes(resource.disk_used_bytes)} / ${formatBytes(resource.disk_total_bytes)}`
                : `↓ ${formatBytes(resource.download_bytes_per_sec)}/s`;
        return `<div class="metric">
          <div class="metric-row"><span>${escapeHtml(label)}</span><b>${val.toFixed(1)}%</b></div>
          <div class="progress"><i class="${meterTone(val)}" style="width:${percentage(val)}%"></i></div>
          <small><bdi dir="ltr">${escapeHtml(foot)}</bdi></small>
        </div>`;
      }).join('');

      return `<article class="item">
        <div class="item-main">
          <div>
            <div class="item-title">${escapeHtml(displayName)}</div>
            <div class="item-sub">${escapeHtml(t(loc, 'network.sampleTime', { time: sampleTime }))}</div>
          </div>
          ${healthPill(health, health === 'up' ? t(loc, 'network.online') : health === 'down' ? t(loc, 'network.offline') : t(loc, 'network.unknown'), loc)}
        </div>
        <div class="metric-grid">${metrics}</div>
      </article>`;
    }).join('');

    el('#resourcesList').innerHTML = resRows || `<div class="empty-card">${escapeHtml(t(loc, 'network.noResources'))}</div>`;

    const addFwdBtn = el<HTMLButtonElement>('#addForwardBtn');
    addFwdBtn.hidden = state.role !== 'admin';
    const fwdList = el('#forwardsList');
    if (state.role !== 'admin') {
      fwdList.innerHTML = `<div class="empty-card">${escapeHtml(t(loc, 'network.forwardsAdminOnly'))}</div>`;
      return;
    }

    fwdList.innerHTML = state.forwards.map((forward) => {
      const backends = (forward.backends || [])
        .map((b) => `${b.target_type === 'mesh' ? `Mesh · ${b.node_id || ''}` : (b.tunnel_id || '')} → ${b.address || ''}`)
        .join(' · ');
      return `<article class="item">
        <div class="item-main">
          <div class="item-head-stack">
            <div class="item-title"><bdi dir="ltr">${escapeHtml(forward.id)}</bdi></div>
            <div class="item-sub"><bdi dir="ltr">${escapeHtml(forward.listen_ip || '0.0.0.0')}:${escapeHtml(forward.listen_port)} → ${escapeHtml(forward.backend_port)}</bdi> · <bdi dir="ltr">${escapeHtml(forward.algorithm || 'leastconn')}</bdi></div>
          </div>
          ${healthPill(forward.enabled ? 'up' : 'unknown', forward.enabled ? t(loc, 'network.active') : t(loc, 'network.stopped'), loc)}
        </div>
        ${backends ? `<div class="item-sub"><bdi dir="ltr">${escapeHtml(backends)}</bdi></div>` : ''}
        <div class="item-traffic">${transferHtml(forward.traffic, t(loc, 'network.trafficFromUsers'), t(loc, 'network.trafficToUsers'), t(loc, 'network.trafficTotal'), t(loc, 'network.trafficPending'))}</div>
        <div class="action-bar">
          <div class="action-bar-main">
            <button type="button" class="action" data-forward-toggle="${escapeHtml(forward.id)}" data-enabled="${forward.enabled ? '0' : '1'}">${escapeHtml(forward.enabled ? t(loc, 'network.tunnelStop') : t(loc, 'network.active'))}</button>
          </div>
          <div class="action-bar-danger">
            <button type="button" class="action danger" data-forward-delete="${escapeHtml(forward.id)}">${escapeHtml(t(loc, 'action.delete'))}</button>
          </div>
        </div>
      </article>`;
    }).join('') || `<div class="empty-card">${escapeHtml(t(loc, 'network.noForwards'))}</div>`;
  }

  function renderServices(): void {
    const loc = state.locale;
    const gate = el('#servicesGate');
    const content = el('#servicesContent');

    if (!state.capabilities.directory) {
      gate.hidden = false;
      content.hidden = true;
      gate.replaceChildren();
      const card = make('div', 'gate-card');
      card.append(
        make('h3', '', t(loc, 'services.unavailableTitle')),
        make('p', 'item-sub', t(loc, 'services.unavailableBody')),
      );
      if (state.capabilities.error) {
        card.append(make('p', 'notice error', state.capabilities.error));
      }
      const retry = make('button', 'action', t(loc, 'action.retry'));
      retry.type = 'button';
      retry.onclick = callbacks.onRetryCapabilities;
      const foot = make('div', 'action-bar');
      foot.append(retry);
      card.append(foot);
      gate.append(card);
      return;
    }

    gate.hidden = true;
    content.hidden = false;

    for (const pane of content.querySelectorAll<HTMLElement>('[data-service-pane]')) {
      pane.hidden = pane.dataset.servicePane !== state.servicesSubTab;
    }

    renderPasarGuardUsers();
    renderMmdUsers();
    renderPasarGuardAdmins();
  }

  function renderPasarGuardUsers(): void {
    const loc = state.locale;
    const dir = state.pgUsers;
    const statusEl = el('#pgUsersStatus');
    const listEl = el('#pgUsersList');
    const pagerEl = el('#pgUsersPager');
    const sortBar = el('#pgUsersSort');

    sortBar.replaceChildren();
    const sortKeys: PasarGuardSortKey[] = ['username', 'status', 'expire', 'usage'];
    for (const key of sortKeys) {
      const btn = make('button', 'sort-chip' + (dir.sort === key ? ' active' : ''));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(dir.sort === key));
      const arrow = dir.sort === key ? (dir.direction === 'asc' ? ' ↑' : ' ↓') : '';
      btn.textContent = t(loc, `services.sort.${key}` as Parameters<typeof t>[1]) + arrow;
      btn.onclick = () => callbacks.onSortPasarGuard(key);
      sortBar.append(btn);
    }

    listEl.replaceChildren();
    pagerEl.replaceChildren();

    if (dir.status === 'loading' && dir.items.length === 0) {
      statusEl.textContent = t(loc, 'services.loading');
      listEl.append(make('div', 'skeleton-card'), make('div', 'skeleton-card'));
      return;
    }

    if (dir.status === 'syncing' || dir.status === 'unconfigured' || dir.status === 'forbidden' || dir.status === 'unavailable' || dir.status === 'error') {
      const msgKey =
        dir.status === 'syncing' ? 'services.syncing'
        : dir.status === 'unconfigured' ? 'services.unconfigured'
        : dir.status === 'forbidden' ? 'services.forbidden'
        : dir.status === 'unavailable' ? 'services.unavailable'
        : 'services.unavailable';
      statusEl.textContent = dir.error || t(loc, msgKey);
      const box = make('div', 'empty-card');
      box.append(make('p', '', dir.error || t(loc, msgKey)));
      const retry = make('button', 'action', t(loc, 'action.retry'));
      retry.type = 'button';
      retry.onclick = () => callbacks.onDirectoryPage('pg-users', 'retry');
      box.append(retry);
      listEl.append(box);
      return;
    }

    const q = dir.search.trim().toLocaleLowerCase();
    const filtered = dir.items.filter((item) => {
      const st = item.status || 'unknown';
      const matchStatus = dir.statusFilter === 'all' || st === dir.statusFilter;
      const hay = `${item.username} ${item.id ?? ''} ${item.operator || ''}`.toLocaleLowerCase();
      return matchStatus && (!q || hay.includes(q));
    });

    if (dir.items.length > 0 && dir.total != null) {
      statusEl.textContent = t(loc, 'services.range', {
        from: formatNumber(loc, dir.offset + 1),
        to: formatNumber(loc, dir.offset + dir.items.length),
        total: formatNumber(loc, dir.total),
      }) + (dir.stale ? ` · ${t(loc, 'services.stale')}` : '');
    } else {
      statusEl.textContent = dir.items.length ? '' : t(loc, 'services.empty');
    }

    if (filtered.length === 0) {
      listEl.append(make('div', 'empty-card', dir.items.length ? t(loc, 'services.filterEmpty') : t(loc, 'services.empty')));
    } else {
      for (const item of filtered) {
        listEl.append(buildPasarGuardUserCard(item));
      }
    }

    renderPager(pagerEl, dir.trail.length > 0, dir.nextOffset !== null, 'pg-users');
  }

  function buildPasarGuardUserCard(item: PasarGuardUser): HTMLElement {
    const loc = state.locale;
    const card = make('article', 'item user-card');
    const main = make('div', 'item-main');
    const head = make('div', 'item-head-stack');

    const titleRow = make('div', 'item-title-row');
    const nameBdi = make('bdi', 'item-title', item.username);
    nameBdi.dir = 'auto';
    titleRow.append(nameBdi);
    if (typeof item.id === 'number' && item.id > 0) {
      const idBdi = make('bdi', 'badge-chip', `#${item.id}`);
      idBdi.dir = 'ltr';
      titleRow.append(idBdi);
    }
    head.append(titleRow);

    if (item.operator) {
      const opRow = make('div', 'item-sub');
      const opBdi = make('bdi', '', item.operator);
      opBdi.dir = 'auto';
      opRow.append(`${t(loc, 'services.user.by')} `, opBdi);
      head.append(opRow);
    }

    const validStates = ['active', 'disabled', 'limited', 'expired', 'on_hold'] as const;
    const st = validStates.find((v) => v === item.status) ?? 'unknown';
    const pillTone = st === 'active' ? 'ok' : st === 'disabled' || st === 'expired' ? 'bad' : 'warn';
    const badge = make('span', `pill ${pillTone}`);
    badge.append(make('i', 'dot'), t(loc, `services.user.${st}` as Parameters<typeof t>[1]));
    main.append(head, badge);
    card.append(main);

    // Quota & expiry
    const pct = quotaPercent(item.used_bytes, item.limit_bytes);
    const meta = make('div', 'quota-block');
    const quotaRow = make('div', 'metric-row');
    const usageBdi = make('bdi', '', `${formatBytesLocale(item.used_bytes, loc)} / ${item.limit_bytes === 0 ? t(loc, 'services.user.unlimited') : formatBytesLocale(item.limit_bytes, loc)}`);
    usageBdi.dir = 'ltr';
    quotaRow.append(usageBdi);

    const expMs = item.expires_at ? Date.parse(item.expires_at) : NaN;
    const expText = Number.isFinite(expMs)
      ? (expMs > Date.now()
          ? t(loc, 'services.user.daysLeft', { days: formatNumber(loc, Math.ceil((expMs - Date.now()) / 86_400_000)) })
          : t(loc, 'services.user.expired'))
      : t(loc, 'services.user.noExpiry');
    quotaRow.append(make('span', 'expiry-tag', expText));
    meta.append(quotaRow);

    if (pct !== null) {
      const prog = make('div', 'progress');
      const fill = make('i', meterTone(pct));
      fill.style.width = `${pct.toFixed(1)}%`;
      prog.append(fill);
      meta.append(prog);
    }
    card.append(meta);

    // Subscription Link / QR affordance (fail-closed when redacted by backend)
    const rawLink = item.subscription_url || item.ava_path || null;
    const safeUrl = safeSubscriptionUrl(rawLink, window.location.origin, 'pasarguard', state.preview);
    const actions = make('div', 'action-bar');
    const mainActions = make('div', 'action-bar-main');
    if (safeUrl) {
      const copyBtn = make('button', 'action', t(loc, 'action.copy'));
      copyBtn.type = 'button';
      copyBtn.onclick = () => callbacks.onCopySubscription(safeUrl);
      const qrBtn = make('button', 'action primary', t(loc, 'action.qr'));
      qrBtn.type = 'button';
      qrBtn.onclick = () => callbacks.onOpenSubscription('pasarguard', item.username, safeUrl);
      mainActions.append(qrBtn, copyBtn);
    } else {
      const redactedNote = make('span', 'redacted-note', t(loc, 'services.user.subRedacted'));
      mainActions.append(redactedNote);
    }
    actions.append(mainActions);
    card.append(actions);

    return card;
  }

  function renderMmdUsers(): void {
    const loc = state.locale;
    const dir = state.mmdUsers;
    const statusEl = el('#mmdUsersStatus');
    const listEl = el('#mmdUsersList');
    const pagerEl = el('#mmdUsersPager');

    listEl.replaceChildren();
    pagerEl.replaceChildren();

    if (dir.status === 'loading' && dir.items.length === 0) {
      statusEl.textContent = t(loc, 'services.loading');
      listEl.append(make('div', 'skeleton-card'), make('div', 'skeleton-card'));
      return;
    }

    if (dir.status === 'error' || dir.status === 'forbidden' || dir.status === 'unconfigured') {
      const msg = dir.error || t(loc, dir.status === 'unconfigured' ? 'services.unconfigured' : 'services.forbidden');
      statusEl.textContent = msg;
      const box = make('div', 'empty-card');
      box.append(make('p', '', msg));
      const retry = make('button', 'action', t(loc, 'action.retry'));
      retry.type = 'button';
      retry.onclick = () => callbacks.onDirectoryPage('mmd-users', 'retry');
      box.append(retry);
      listEl.append(box);
      return;
    }

    const problemText =
      dir.syncProblem === 'reauth' ? `${t(loc, 'services.reauth')} · `
      : dir.syncProblem === 'unavailable' ? `${t(loc, 'services.stale')} · `
      : '';
    const syncTime = dir.syncedAt ? formatShortTime(loc, Date.parse(dir.syncedAt)) : '—';
    statusEl.textContent = !dir.configured
      ? t(loc, 'services.unconfigured')
      : `${problemText}${t(loc, 'network.sampleTime', { time: syncTime })}`;

    const q = dir.search.trim().toLocaleLowerCase();
    const filtered = dir.items.filter((u) => {
      const st = u.revoked ? 'revoked' : u.enabled ? 'active' : 'disabled';
      const matchStatus = dir.statusFilter === 'all' || st === dir.statusFilter;
      return matchStatus && (!q || u.name.toLocaleLowerCase().includes(q));
    });

    if (filtered.length === 0) {
      listEl.append(make('div', 'empty-card', dir.items.length ? t(loc, 'services.filterEmpty') : t(loc, 'services.empty')));
    } else {
      for (const user of filtered) {
        listEl.append(buildMmdUserCard(user));
      }
    }

    renderPager(pagerEl, dir.trail.length > 0, dir.nextOffset !== null, 'mmd-users');
  }

  function buildMmdUserCard(entry: MmdUser): HTMLElement {
    const loc = state.locale;
    const card = make('article', 'item user-card');
    const main = make('div', 'item-main');
    const nameBdi = make('bdi', 'item-title', entry.name);
    nameBdi.dir = 'auto';

    const stateKey = entry.revoked ? 'revoked' : entry.enabled ? 'active' : 'disabled';
    const tone = entry.revoked ? 'bad' : entry.enabled ? 'ok' : 'warn';
    const badge = make('span', `pill ${tone}`);
    badge.append(make('i', 'dot'), t(loc, `services.user.${stateKey}` as Parameters<typeof t>[1]));
    main.append(nameBdi, badge);
    card.append(main);

    const pct = quotaPercent(entry.used_bytes, entry.quota_bytes);
    const meta = make('div', 'quota-block');
    const quotaRow = make('div', 'metric-row');
    const quotaStr = entry.quota_bytes === 0 ? t(loc, 'services.user.unlimited') : formatBytesLocale(entry.quota_bytes, loc);
    const usageBdi = make('bdi', '', `${formatBytesLocale(entry.used_bytes, loc)} / ${quotaStr}`);
    usageBdi.dir = 'ltr';
    quotaRow.append(usageBdi);

    const expText =
      entry.expiry_ms === 0 ? t(loc, 'services.user.noExpiry')
      : entry.expiry_ms == null ? '—'
      : entry.expiry_ms < 0 ? t(loc, 'services.user.fromFirstUse')
      : formatShortDate(loc, entry.expiry_ms);
    quotaRow.append(make('span', 'expiry-tag', expText));
    meta.append(quotaRow);

    if (pct !== null) {
      const prog = make('div', 'progress');
      const fill = make('i', meterTone(pct));
      fill.style.width = `${pct.toFixed(1)}%`;
      prog.append(fill);
      meta.append(prog);
    }
    card.append(meta);

    const rawLink = entry.subscription_url || entry.ava_path || null;
    const safeUrl = !entry.revoked ? safeSubscriptionUrl(rawLink, window.location.origin, 'mmd', state.preview) : null;
    const actions = make('div', 'action-bar');
    const mainActions = make('div', 'action-bar-main');
    if (safeUrl) {
      const copyBtn = make('button', 'action', t(loc, 'action.copy'));
      copyBtn.type = 'button';
      copyBtn.onclick = () => callbacks.onCopySubscription(safeUrl);
      const qrBtn = make('button', 'action primary', t(loc, 'action.qr'));
      qrBtn.type = 'button';
      qrBtn.onclick = () => callbacks.onOpenSubscription('mmd', entry.name, safeUrl);
      mainActions.append(qrBtn, copyBtn);
    } else if (!entry.revoked) {
      mainActions.append(make('span', 'redacted-note', t(loc, 'services.user.subRedacted')));
    }
    if (mainActions.childElementCount > 0) {
      actions.append(mainActions);
      card.append(actions);
    }

    return card;
  }

  function renderPasarGuardAdmins(): void {
    const loc = state.locale;
    const dir = state.pgAdmins;
    const statusEl = el('#pgAdminsStatus');
    const listEl = el('#pgAdminsList');
    const pagerEl = el('#pgAdminsPager');

    listEl.replaceChildren();
    pagerEl.replaceChildren();

    if (dir.status === 'loading' && dir.items.length === 0) {
      statusEl.textContent = t(loc, 'services.loading');
      listEl.append(make('div', 'skeleton-card'));
      return;
    }

    if (dir.status === 'error' || dir.status === 'forbidden' || dir.status === 'unconfigured' || dir.status === 'unavailable' || dir.status === 'syncing') {
      const msg = dir.error || t(loc, dir.status === 'syncing' ? 'services.syncing' : dir.status === 'unconfigured' ? 'services.unconfigured' : 'services.forbidden');
      statusEl.textContent = msg;
      const box = make('div', 'empty-card');
      box.append(make('p', '', msg));
      const retry = make('button', 'action', t(loc, 'action.retry'));
      retry.type = 'button';
      retry.onclick = () => callbacks.onDirectoryPage('pg-admins', 'retry');
      box.append(retry);
      listEl.append(box);
      return;
    }

    statusEl.textContent = t(loc, 'services.pgAdminsNote');

    if (dir.items.length === 0) {
      listEl.append(make('div', 'empty-card', t(loc, 'services.empty')));
    } else {
      for (const admin of dir.items) {
        listEl.append(buildPasarGuardAdminCard(admin));
      }
    }

    renderPager(pagerEl, dir.trail.length > 0, dir.nextOffset !== null, 'pg-admins');
  }

  function buildPasarGuardAdminCard(admin: PasarGuardAdmin): HTMLElement {
    const loc = state.locale;
    const card = make('article', 'item');
    const main = make('div', 'item-main');
    const nameBdi = make('bdi', 'item-title', admin.username);
    nameBdi.dir = 'auto';
    const active = admin.status === 'active';
    const badge = make('span', `pill ${active ? 'ok' : 'warn'}`);
    badge.append(make('i', 'dot'), t(loc, active ? 'services.user.active' : 'services.user.unknown'));
    main.append(nameBdi, badge);
    card.append(main);

    if (admin.wallet) {
      const w = admin.wallet;
      const info = make('div', 'item-sub');
      if (w.mode === 'external') {
        info.textContent = t(loc, 'services.wallet.external');
      } else {
        const rateText = w.rates
          ? `${w.custom ? t(loc, 'services.wallet.customRate') : t(loc, 'services.wallet.defaultRate')}: GB ${formatToman(loc, w.rates.gb)} / Day ${formatToman(loc, w.rates.day)}`
          : t(loc, 'services.wallet.noRate');
        info.textContent = `${t(loc, 'services.wallet.mode')} · ${t(loc, 'services.wallet.balance')} ${formatToman(loc, w.balance)} · ${rateText}`;
      }
      card.append(info);
    }
    card.append(make('div', 'redacted-note', t(loc, 'services.wallet.readOnly')));
    return card;
  }

  function renderPager(
    host: HTMLElement,
    hasPrev: boolean,
    hasNext: boolean,
    kind: 'pg-users' | 'pg-admins' | 'mmd-users',
  ): void {
    const loc = state.locale;
    host.hidden = !hasPrev && !hasNext;
    if (host.hidden) return;
    const prev = make('button', 'action', t(loc, 'action.prev'));
    prev.type = 'button';
    prev.disabled = !hasPrev;
    prev.onclick = () => callbacks.onDirectoryPage(kind, 'prev');

    const next = make('button', 'action', t(loc, 'action.next'));
    next.type = 'button';
    next.disabled = !hasNext;
    next.onclick = () => callbacks.onDirectoryPage(kind, 'next');

    host.append(prev, next);
  }

  function renderBilling(): void {
    const loc = state.locale;
    const gate = el('#billingGate');
    const content = el('#billingContent');

    if (state.role !== 'admin' || !state.capabilities.billing) {
      gate.hidden = false;
      content.hidden = true;
      gate.replaceChildren();
      const card = make('div', 'gate-card');
      card.append(
        make('h3', '', t(loc, 'billing.unavailableTitle')),
        make('p', 'item-sub', t(loc, 'billing.unavailableBody')),
      );
      const retry = make('button', 'action', t(loc, 'action.retry'));
      retry.type = 'button';
      retry.onclick = callbacks.onRetryCapabilities;
      const foot = make('div', 'action-bar');
      foot.append(retry);
      card.append(foot);
      gate.append(card);
      return;
    }

    gate.hidden = true;
    content.hidden = false;

    const provider = state.billingProvider;
    const bucket = state.billing[provider];
    const pgPending = pendingBillingCount(state.billing.pasarguard.requests);
    const mmdPending = pendingBillingCount(state.billing.mmd.requests);

    el('#billingTabPg').textContent = pgPending > 0
      ? `${t(loc, 'billing.pasarguard')} (${formatNumber(loc, pgPending)})`
      : t(loc, 'billing.pasarguard');
    el('#billingTabMmd').textContent = mmdPending > 0
      ? `${t(loc, 'billing.mmd')} (${formatNumber(loc, mmdPending)})`
      : t(loc, 'billing.mmd');

    for (const btn of content.querySelectorAll<HTMLButtonElement>('[data-billing-provider]')) {
      const active = btn.dataset.billingProvider === provider;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    const listEl = el('#billingList');
    const statusEl = el('#billingStatus');
    listEl.replaceChildren();

    if (bucket.status === 'loading' && bucket.requests.length === 0) {
      statusEl.textContent = t(loc, 'billing.loading');
      listEl.append(make('div', 'skeleton-card'), make('div', 'skeleton-card'));
      return;
    }

    if (bucket.status === 'forbidden' || bucket.status === 'error') {
      const msg = bucket.error || t(loc, 'billing.unavailableBody');
      statusEl.textContent = msg;
      const box = make('div', 'empty-card');
      box.append(make('p', '', msg));
      const retry = make('button', 'action', t(loc, 'action.retry'));
      retry.type = 'button';
      retry.onclick = callbacks.onRefreshBilling;
      box.append(retry);
      listEl.append(box);
      return;
    }

    statusEl.textContent = '';
    const q = bucket.search.trim().toLocaleLowerCase();
    const filtered = bucket.requests.filter((row) => {
      const matchFilter =
        bucket.statusFilter === 'all' ||
        row.status === bucket.statusFilter ||
        (bucket.statusFilter === 'pending' && (row.status === 'review' || row.status === 'applying'));
      const hay = `${row.username} ${row.rejection_reason || ''} ${row.review_reason || ''}`.toLocaleLowerCase();
      return matchFilter && (!q || hay.includes(q));
    });

    if (filtered.length === 0) {
      listEl.append(make('div', 'empty-card', bucket.requests.length ? t(loc, 'billing.filterEmpty') : t(loc, 'billing.empty')));
      return;
    }

    for (const row of filtered) {
      listEl.append(buildBillingCard(provider, row));
    }
  }

  function buildBillingCard(provider: BillingProvider, row: BillingRequestRow): HTMLElement {
    const loc = state.locale;
    const card = make('article', 'item billing-card');
    const main = make('div', 'item-main');
    const nameBdi = make('bdi', 'item-title', row.username);
    nameBdi.dir = 'auto';

    const stateTone = row.status === 'approved' ? 'ok' : row.status === 'rejected' ? 'bad' : 'warn';
    const stateKey = (`billing.state.${row.status}`) as Parameters<typeof t>[1];
    const badge = make('span', `pill ${stateTone}`);
    badge.append(make('i', 'dot'), t(loc, stateKey));
    main.append(nameBdi, badge);
    card.append(main);

    const summary = make(
      'div',
      'item-sub',
      `${formatNumber(loc, row.days)} ${loc === 'en' ? 'days' : 'روز'} · ${formatNumber(loc, row.gb)} GB · ${formatToman(loc, row.total_toman)}` +
        (typeof row.charge_toman === 'number' ? ` · ${t(loc, 'billing.walletCharge')} ${formatToman(loc, row.charge_toman)}` : ''),
    );
    card.append(summary);

    if (row.status === 'review') {
      card.append(make('div', 'notice', t(loc, 'billing.reviewWarning')));
    }
    if (row.review_reason) {
      card.append(make('div', 'item-sub', row.review_reason));
    }
    if (row.rejection_reason) {
      card.append(make('div', 'notice error', `${t(loc, 'billing.rejectionReason')} ${row.rejection_reason}`));
    }

    const canManual = provider === 'mmd' && (row.status === 'review' || row.status === 'applying') && Boolean(row.manual_plan);
    if (row.receipt || row.status === 'pending' || canManual) {
      const actions = make('div', 'action-bar');
      const mainActions = make('div', 'action-bar-main');
      const btnLabel =
        row.status === 'pending' ? t(loc, 'billing.reviewBtn')
        : canManual ? t(loc, 'billing.manualCheckBtn')
        : t(loc, 'billing.viewReceiptBtn');
      const btn = make('button', row.status === 'pending' || canManual ? 'action primary' : 'action', btnLabel);
      btn.type = 'button';
      btn.onclick = () => callbacks.onOpenBillingReview(provider, row);
      mainActions.append(btn);
      actions.append(mainActions);
      card.append(actions);
    }

    return card;
  }

  function renderMore(): void {
    const loc = state.locale;

    // 1. User Manager (Panel Admins — distinct from service users)
    const accountsHost = el('#panelAdminsList');
    accountsHost.replaceChildren();
    if (state.role !== 'admin') {
      accountsHost.append(make('div', 'empty-card', t(loc, 'more.userManagerViewer')));
    } else if (state.panelAccounts.status === 'loading') {
      accountsHost.append(make('div', 'skeleton-card'));
    } else if (state.panelAccounts.status === 'ready' && state.panelAccounts.items.length > 0) {
      for (const account of state.panelAccounts.items) {
        const row = make('div', 'account-row');
        const ident = make('div', 'account-ident');
        const nameBdi = make('bdi', 'item-title', account.name);
        nameBdi.dir = 'auto';
        const roleBadge = make('span', 'badge-chip', account.role);
        ident.append(nameBdi, roleBadge);
        const mfaPill = make('span', `pill ${account.totp_enabled ? 'ok' : 'warn'}`);
        mfaPill.append(make('i', 'dot'), t(loc, account.totp_enabled ? 'more.mfaOn' : 'more.mfaOff'));
        row.append(ident, mfaPill);
        accountsHost.append(row);
      }
      accountsHost.append(make('p', 'redacted-note', t(loc, 'more.userManagerPanelOnly')));
    } else {
      accountsHost.append(make('div', 'notice', t(loc, 'more.userManagerUnavailable')));
    }

    // 2. Role & Entitlement Matrix
    const matrix = el('#permissionsMatrix');
    matrix.replaceChildren();
    const rows: Array<[string, 'allowed' | 'denied' | 'redacted']> = [
      [t(loc, 'more.cap.network'), 'allowed'],
      [t(loc, 'more.cap.networkOps'), state.role === 'admin' ? 'allowed' : 'denied'],
      [t(loc, 'more.cap.directory'), state.capabilities.directory ? 'allowed' : 'denied'],
      [t(loc, 'more.cap.billing'), state.role === 'admin' && state.capabilities.billing ? 'allowed' : 'denied'],
      [t(loc, 'more.cap.secrets'), 'redacted'],
    ];
    for (const [label, status] of rows) {
      const line = make('div', 'cap-row');
      line.append(make('span', '', label));
      const pill = make('span', `pill ${status === 'allowed' ? 'ok' : status === 'redacted' ? 'neutral' : 'warn'}`);
      pill.textContent = t(loc, `more.cap.${status}` as Parameters<typeof t>[1]);
      line.append(pill);
      matrix.append(line);
    }

    // 3. Appearance & Language active states
    for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-set-theme]')) {
      const active = btn.dataset.setTheme === state.theme;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-set-locale]')) {
      const active = btn.dataset.setLocale === state.locale;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    // 4. Version & Updates
    const status = state.updates;
    el('#versionText').textContent = status
      ? `${status.current_version || '—'} · ${status.latest_version || '—'} · ${status.update_available ? t(loc, 'more.updatesAvailable') : t(loc, 'more.updatesCurrent')}`
      : t(loc, 'more.updatesIdle');
    el<HTMLButtonElement>('#checkUpdateBtn').hidden = state.role !== 'admin';
    el<HTMLButtonElement>('#applyUpdateBtn').hidden = !(status?.update_available && state.role === 'admin');
  }

  function syncNavigation(): void {
    for (const view of document.querySelectorAll<HTMLElement>('.view')) {
      view.classList.toggle('active', view.dataset.view === state.tab);
    }
    for (const tabBtn of document.querySelectorAll<HTMLButtonElement>('.bottom-nav .tab')) {
      const active = tabBtn.dataset.tab === state.tab;
      tabBtn.classList.toggle('active', active);
      tabBtn.setAttribute('aria-current', active ? 'page' : 'false');
    }
    for (const subBtn of document.querySelectorAll<HTMLButtonElement>('[data-network-sub]')) {
      const active = subBtn.dataset.networkSub === state.networkSubTab;
      subBtn.classList.toggle('active', active);
      subBtn.setAttribute('aria-pressed', String(active));
    }
    for (const pane of document.querySelectorAll<HTMLElement>('[data-network-pane]')) {
      pane.hidden = pane.dataset.networkPane !== state.networkSubTab;
    }
    for (const subBtn of document.querySelectorAll<HTMLButtonElement>('[data-services-sub]')) {
      const active = subBtn.dataset.servicesSub === state.servicesSubTab;
      subBtn.classList.toggle('active', active);
      subBtn.setAttribute('aria-pressed', String(active));
    }
  }

  function renderAll(): void {
    syncStaticI18n();
    syncNavigation();
    renderStats();
    renderHome();
    renderServers();
    renderTunnels();
    renderTopologyView();
    renderResourcesAndForwards();
    renderServices();
    renderBilling();
    renderMore();
  }

  return {
    renderAll,
    syncNavigation,
    renderStats,
    renderHome,
    renderServers,
    renderTunnels,
    renderTopologyView,
    renderResourcesAndForwards,
    renderServices,
    renderBilling,
    renderMore,
  };
}
