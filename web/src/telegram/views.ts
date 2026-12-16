import { escapeHtml } from '../shared/html';
import {
  allServers,
  groupedTunnels,
  networkSummary,
  resourceOf,
  roleLabel,
  statusOf,
  tunnelGroupStatus,
} from './data';
import { formatNumber, formatShortDate, formatShortTime, t } from './i18n';
import {
  formatBytes,
  formatBytesLocale,
  healthPill,
  meterTone,
  percentage,
  transferHtml,
} from './presenters';
import { renderTopologyMarkup } from './topology';
import type {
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

export function createTelegramViews(state: TelegramState) {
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

  }

  function renderStats(): void {
    const loc = state.locale;
    const summary = networkSummary(state.snapshot);
    const fourthStat = `<div class="stat"><span>${escapeHtml(t(loc, 'home.stat.role'))}</span><b class="role-val">${escapeHtml(roleLabel(state))}</b></div>`;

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
    renderMore,
  };
}
