import { escapeHtml } from '../shared/html';
import { allServers, groupedTunnels, resourceOf, statusOf } from './data';
import { formatBytes, healthPill, percentage, transferHtml } from './presenters';
import type { TelegramState } from './types';

function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Mini App view element is missing: ${selector}`);
  return found;
}

export function createTelegramViews(state: TelegramState) {
  function renderStats(): void {
    const servers = allServers(state.snapshot);
    const statuses = servers.map((server) => statusOf(state.snapshot, server.id));
    const groups = groupedTunnels(state.snapshot);
    const online = statuses.filter((status) => status.reachable === true).length;
    const up = groups.filter(([, tunnels]) => tunnels.length > 1 && tunnels.every((tunnel) => tunnel.health?.state === 'up')).length;
    const down = groups.filter(([, tunnels]) => tunnels.some((tunnel) => ['down', 'error'].includes(tunnel.health?.state || ''))).length;
    const alerts = down + statuses.filter((status) => status.reachable === false).length;

    element('#stats').innerHTML = `<div class="stat"><span>سرور آنلاین</span><b class="${online === servers.length ? 'ok' : 'warn'}">${online}<small> / ${servers.length}</small></b></div><div class="stat"><span>تونل برقرار</span><b class="${down ? 'bad' : 'ok'}">${up}<small> / ${groups.length}</small></b></div><div class="stat"><span>اختلال فعال</span><b class="${alerts ? 'bad' : 'ok'}">${alerts}</b></div><div class="stat"><span>نقش شما</span><b style="font-size:15px;margin-top:10px">${state.role === 'admin' ? 'مدیر' : 'مشاهده‌گر'}</b></div>`;
    element('#alertCount').textContent = alerts ? `${alerts} مورد نیازمند توجه` : 'همه‌چیز پایدار';
    element('#lastUpdated').textContent = new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  }

  function renderHome(): void {
    const rows: string[] = [];
    for (const server of allServers(state.snapshot)) {
      const status = statusOf(state.snapshot, server.id);
      if (status.reachable === false) {
        rows.push(`<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(server.name || server.id)}</div><div class="item-sub">دسترسی به ${escapeHtml(server.host || server.id)} قطع است.</div></div>${healthPill('down', 'قطع')}</div></div>`);
      }
    }
    for (const [id, tunnels] of groupedTunnels(state.snapshot)) {
      if (tunnels.some((tunnel) => ['down', 'error'].includes(tunnel.health?.state || ''))) {
        rows.push(`<div class="item"><div class="item-main"><div><div class="item-title">تونل ${escapeHtml(id)}</div><div class="item-sub">حداقل یکی از سمت‌های تونل پاسخ نمی‌دهد.</div></div>${healthPill('down', 'اختلال')}</div><div class="item-actions"><button class="action" data-op="restart" data-tunnel="${escapeHtml(id)}">راه‌اندازی مجدد</button></div></div>`);
      }
    }
    element('#alerts').innerHTML = rows.join('') || '<div class="card empty">در حال حاضر هشدار فعالی ثبت نشده است. شبکه پایدار است ✦</div>';
  }

  function renderServers(): void {
    const rows = allServers(state.snapshot).map((server) => {
      const status = statusOf(state.snapshot, server.id);
      const resource = resourceOf(state.snapshot, server.id);
      const count = state.snapshot.tunnels.filter((tunnel) => String(tunnel.server_id || 'local') === String(server.id)).length;
      const health = status.reachable === true ? 'up' : status.reachable === false ? 'down' : 'unknown';
      return `<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(server.name || server.id)}</div><div class="item-sub">${escapeHtml(server.host || '—')} · ${count} تونل · نسخه ${escapeHtml(status.app_version || '—')}</div></div>${healthPill(health, health === 'up' ? 'آنلاین' : health === 'down' ? 'قطع' : 'نامشخص')}</div><div class="metric-grid" style="margin-top:10px"><div class="metric"><div class="metric-row"><span>CPU</span><b>${Number(resource.cpu_percent || 0).toFixed(1)}%</b></div><div class="progress"><i style="width:${percentage(resource.cpu_percent)}%"></i></div></div><div class="metric"><div class="metric-row"><span>RAM</span><b>${Number(resource.memory_percent || 0).toFixed(1)}%</b></div><div class="progress"><i style="width:${percentage(resource.memory_percent)}%"></i></div></div></div><div class="item-actions">${state.role === 'admin' && server.id !== 'local' ? `<button class="action" data-server-test="${escapeHtml(server.id)}">تست اتصال</button><button class="action danger" data-server-delete="${escapeHtml(server.id)}">حذف</button>` : ''}<button class="action ghost" data-tab="resources">منابع زنده</button></div></div>`;
    }).join('');
    element('#serversList').innerHTML = rows || '<div class="card empty">هنوز سروری ثبت نشده است.</div>';
  }

  function renderTunnels(): void {
    const groups = groupedTunnels(state.snapshot);
    element('#tunnelCount').textContent = `${groups.length} تونل`;
    element('#tunnelsList').innerHTML = groups.map(([id, tunnels]) => {
      const states = tunnels.map((tunnel) => tunnel.health?.state || 'unknown');
      const status = states.some((value) => ['down', 'error'].includes(value))
        ? 'down'
        : states.length > 1 && states.every((value) => value === 'up') ? 'up' : 'unknown';
      const ips = tunnels.map((tunnel) => tunnel.health?.interface_local_ip || tunnel.metadata?.tun_local || '—').join(' ⇄ ');
      const servers = tunnels.map((tunnel) => tunnel.server_id || 'local').join(' ⇄ ');
      const first = tunnels[0];
      const rtt = tunnels.map((tunnel) => tunnel.health?.rtt_ms).filter((value): value is number => value != null).map((value) => `${Number(value).toFixed(1)}ms`).join(' / ') || '—';
      return `<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(id)}</div><div class="item-sub">${escapeHtml(servers)} · ${escapeHtml(ips)}</div></div>${healthPill(status, status === 'up' ? 'برقرار' : status === 'down' ? 'قطع' : 'نامشخص')}</div><div class="item-sub">${escapeHtml(first?.metadata?.transport || first?.kind || 'تونل')} · MTU ${escapeHtml(first?.metadata?.mtu || first?.metadata?.tun_mtu || '—')} · پینگ ${escapeHtml(rtt)}</div><div class="item-sub">${transferHtml(tunnels.find((tunnel) => tunnel.traffic)?.traffic)}</div>${state.role === 'admin' ? `<div class="item-actions"><button class="action primary" data-op="start" data-tunnel="${escapeHtml(id)}">▶ شروع</button><button class="action" data-op="restart" data-tunnel="${escapeHtml(id)}">↻ بازسازی</button><button class="action danger" data-op="stop" data-tunnel="${escapeHtml(id)}">⏸ توقف</button></div>` : ''}</div>`;
    }).join('') || '<div class="card empty">تونلی برای نمایش وجود ندارد.</div>';
  }

  function renderResources(): void {
    const metricLabels: Array<[string, keyof ReturnType<typeof resourceOf>]> = [
      ['CPU', 'cpu_percent'], ['RAM', 'memory_percent'], ['دیسک', 'disk_percent'], ['Swap', 'swap_percent'],
    ];
    const rows = allServers(state.snapshot).map((server) => {
      const resource = resourceOf(state.snapshot, server.id);
      const status = statusOf(state.snapshot, server.id);
      const sampleTime = resource.checked_at ? new Date(resource.checked_at * 1000).toLocaleTimeString('fa-IR') : 'نامشخص';
      const metrics = metricLabels.map(([label, key]) => `<div class="metric"><div class="metric-row"><span>${label}</span><b>${Number(resource[key] || 0).toFixed(1)}%</b></div><div class="progress"><i style="width:${percentage(resource[key])}%"></i></div><small>${key === 'cpu_percent' ? `Load ${Number(resource.load_1m || 0).toFixed(2)}` : key === 'memory_percent' ? `${formatBytes(resource.memory_used_bytes)} / ${formatBytes(resource.memory_total_bytes)}` : key === 'disk_percent' ? `${formatBytes(resource.disk_used_bytes)} / ${formatBytes(resource.disk_total_bytes)}` : `ترافیک ↓ ${formatBytes(resource.download_bytes_per_sec)}/s`}</small></div>`).join('');
      return `<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(server.name || server.id)}</div><div class="item-sub">نمونه‌ی ${sampleTime}</div></div>${healthPill(status.reachable === true ? 'up' : 'unknown', status.reachable === true ? 'آنلاین' : 'نامشخص')}</div><div class="metric-grid" style="margin-top:10px">${metrics}</div></div>`;
    }).join('');
    element('#resourcesList').innerHTML = rows || '<div class="card empty">اطلاعات منابع هنوز آماده نیست.</div>';
  }

  function renderForwards(): void {
    const list = element('#forwardsList');
    if (state.role !== 'admin') {
      list.innerHTML = '<div class="card empty">مدیریت فورواردر فقط برای مدیر فعال است.</div>';
      return;
    }
    list.innerHTML = state.forwards.map((forward) => `<div class="item"><div class="item-main"><div><div class="item-title">${escapeHtml(forward.id)}</div><div class="item-sub">${escapeHtml(forward.listen_ip)}:${forward.listen_port} → ${forward.backend_port} · ${escapeHtml(forward.algorithm || 'leastconn')}</div></div>${healthPill(forward.enabled ? 'up' : 'unknown', forward.enabled ? 'فعال' : 'متوقف')}</div><div class="item-sub">${(forward.backends || []).map((backend) => `${escapeHtml(backend.target_type === 'mesh' ? `Mesh · ${backend.node_id || ''}` : backend.tunnel_id || '')} → ${escapeHtml(backend.address || '')}`).join(' · ')}</div><div class="item-sub">${transferHtml(forward.traffic, '↓ از کاربران', '↑ به کاربران')}</div><div class="item-actions"><button class="action" data-forward-toggle="${escapeHtml(forward.id)}" data-enabled="${forward.enabled ? '0' : '1'}">${forward.enabled ? 'توقف' : 'فعال‌سازی'}</button><button class="action danger" data-forward-delete="${escapeHtml(forward.id)}">حذف</button></div></div>`).join('') || '<div class="card empty">قانونی ثبت نشده است.</div>';
  }

  function renderActivity(): void {
    const status = state.updates;
    element('#activityList').innerHTML = `<div class="card"><div class="item-title">مرکز عملیات</div><div class="item-sub">از اینجا وضعیت نسخه، پایش و کنترل‌های حساس را مدیریت کن. عملیات مخرب همیشه تأیید دوباره می‌خواهند.</div><div class="item-actions"><button class="action primary" data-tab="tunnels">کنترل تونل‌ها</button><button class="action" data-tab="resources">پایش منابع</button></div></div>`;
    element('#versionText').textContent = status
      ? `نسخه فعلی ${status.current_version || '—'} · آخرین نسخه ${status.latest_version || '—'} · ${status.update_available ? 'نسخه‌ی جدید موجود است' : 'به‌روز است'}`
      : 'برای دریافت وضعیت نسخه، دکمه‌ی بررسی را بزن.';
    element<HTMLButtonElement>('#applyUpdateBtn').hidden = !(status?.update_available && state.role === 'admin');
  }

  function renderAll(): void {
    renderStats();
    renderHome();
    renderServers();
    renderTunnels();
    renderResources();
    renderForwards();
    renderActivity();
    element('#roleLabel').textContent = state.role === 'admin' ? 'مدیر' : 'مشاهده‌گر';
    element('#accessText').textContent = state.role === 'admin'
      ? 'دسترسی کامل مدیریت، تغییرات و عملیات اجرایی فعال است.'
      : 'دسترسی مشاهده‌ی وضعیت، منابع و گزارش‌ها فعال است.';
  }

  return { renderAll, renderStats, renderHome, renderServers, renderTunnels, renderResources, renderForwards, renderActivity };
}
