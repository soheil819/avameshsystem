import { escapeHtml as esc } from '../shared/html';
import { formatBytes, formatRate } from '../shared/format';

type Traffic = { received_bytes?: number; sent_bytes?: number; total_bytes?: number; server_id?: string; checked_at?: number };
type TrafficItem = { id: string; label: string; kind: string; server: string; traffic?: Traffic };
type DashboardState = {
  tunnels: Array<{ id: string; server_id?: string; traffic?: Traffic }>;
  forwards: Array<{ id: string; server_id?: string; traffic?: unknown }>;
  servers: Array<{ id: string; name?: string }>;
  serverStatus?: Array<{ resources?: { download_bytes_per_sec?: number; upload_bytes_per_sec?: number } }>;
  forwardStatusServer?: string;
};

function amount(value: unknown): number { return Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0; }
function ratio(value: number, total: number): number { return total > 0 ? Math.max(0, Math.min(100, value / total * 100)) : 0; }

export function renderTrafficDashboard(state: DashboardState): void {
  const root = document.querySelector<HTMLElement>('#trafficDashboard');
  if (!root) return;
  const tunnels: TrafficItem[] = state.tunnels.filter(item => item.traffic).map(item => ({
    id: item.id, label: item.id, kind: 'تونل', server: item.server_id || item.traffic?.server_id || 'local', traffic: item.traffic,
  }));
  const forwards: TrafficItem[] = state.forwards.filter(item => item.traffic).map(item => ({
    id: item.id, label: item.id, kind: 'Port Forward', server: item.server_id || state.forwardStatusServer || 'local', traffic: item.traffic as Traffic,
  }));
  const items = [...tunnels, ...forwards];
  const totalReceived = items.reduce((sum, item) => sum + amount(item.traffic?.received_bytes), 0);
  const totalSent = items.reduce((sum, item) => sum + amount(item.traffic?.sent_bytes), 0);
  const total = totalReceived + totalSent;
  const serverDownload = (state.serverStatus || []).reduce((sum, server) => sum + amount(server.resources?.download_bytes_per_sec), 0);
  const serverUpload = (state.serverStatus || []).reduce((sum, server) => sum + amount(server.resources?.upload_bytes_per_sec), 0);
  const latest = items.map(item => amount(item.traffic?.checked_at)).filter(Boolean).sort((a, b) => b - a)[0];
  const sampled = latest ? new Date(latest * 1000).toLocaleString('fa-IR') : 'زمان نمونه در API ثبت نشده';
  const summary = (label: string, value: number, received: number, sent: number) => `<article class="traffic-summary-card"><span>${label}</span><b>${formatBytes(value)}</b><div class="traffic-summary-split"><span>↓ دریافت ${formatBytes(received)}</span><span>↑ ارسال ${formatBytes(sent)}</span></div></article>`;
  const rows = items.map(item => {
    const received = amount(item.traffic?.received_bytes), sent = amount(item.traffic?.sent_bytes), sum = received + sent;
    const server = item.server === 'local' ? 'سرور پنل' : state.servers.find(value => value.id === item.server)?.name || item.server;
    return `<article class="traffic-item"><div class="traffic-item-head"><div><strong>${esc(item.label)}</strong><small>${esc(item.kind)} · ${esc(server)}</small></div><b>${formatBytes(sum)}</b></div><div class="traffic-bar" role="img" aria-label="دریافت ${formatBytes(received)}، ارسال ${formatBytes(sent)}"><i class="traffic-bar-received" style="width:${ratio(received,sum)}%"></i><i class="traffic-bar-sent" style="width:${ratio(sent,sum)}%"></i></div><div class="traffic-item-foot"><span>↓ دریافت ${formatBytes(received)}</span><span>↑ ارسال ${formatBytes(sent)}</span></div></article>`;
  }).join('');
  root.innerHTML = `<div class="traffic-dashboard-head"><div><span class="section-kicker">مصرف تجمعی</span><h2>ترافیک شبکه</h2><p>شمارنده‌های فعلی API؛ تاریخچهٔ زمانی در دسترس نیست.</p></div><label class="traffic-range">بازه <select aria-label="بازه زمانی" disabled><option>آخرین snapshot</option></select></label></div><div class="traffic-summary">${summary('مجموع شمارنده‌های قابل‌مشاهده', total, totalReceived, totalSent)}<article class="traffic-summary-card"><span>سرورها · سرعت فعلی شبکه</span><b>${formatRate(serverDownload + serverUpload)}</b><div class="traffic-summary-split"><span>↓ دانلود ${formatRate(serverDownload)}</span><span>↑ آپلود ${formatRate(serverUpload)}</span></div></article>${summary('تونل‌ها', tunnels.reduce((sum,item)=>sum+amount(item.traffic?.received_bytes)+amount(item.traffic?.sent_bytes),0), tunnels.reduce((sum,item)=>sum+amount(item.traffic?.received_bytes),0), tunnels.reduce((sum,item)=>sum+amount(item.traffic?.sent_bytes),0))}${summary('Port Forwardها', forwards.reduce((sum,item)=>sum+amount(item.traffic?.received_bytes)+amount(item.traffic?.sent_bytes),0), forwards.reduce((sum,item)=>sum+amount(item.traffic?.received_bytes),0), forwards.reduce((sum,item)=>sum+amount(item.traffic?.sent_bytes),0))}</div><div class="traffic-detail-head"><strong>تفکیک موارد دارای شمارنده</strong><small>آخرین نمونه: ${esc(sampled)}</small></div><div class="traffic-items">${rows || '<div class="traffic-empty">هنوز شمارندهٔ ترافیکی از API دریافت نشده است.</div>'}</div><p class="traffic-note">شمارنده‌های تونل و فوروارد، مجموع سمت‌های قابل‌مشاهده‌اند و ممکن است عبور یک جریان را در چند بخش شبکه بشمارند؛ با هم جمع‌شدن آن‌ها به معنی ترافیک یکتای کاربران نیست. نرخ سرورها از نمونهٔ زندهٔ کارت شبکه است.</p>`;
}
