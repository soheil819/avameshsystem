import { escapeHtml } from './html';

export type TrafficSnapshot = {
  received_bytes?: number | null;
  sent_bytes?: number | null;
  total_bytes?: number | null;
  server_id?: string | null;
  checked_at?: number | null;
};

export function formatBytes(value: unknown): string {
  let amount = Math.max(0, Number(value) || 0);
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  return `${amount.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

export function formatRate(value: unknown): string {
  let amount = Math.max(0, Number(value) || 0);
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  return `${amount.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

export function formatUptime(value: unknown): string {
  let seconds = Math.max(0, Number(value) || 0);
  const days = Math.floor(seconds / 86400);
  seconds %= 86400;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days} روز و ${hours} ساعت` : `${hours} ساعت و ${minutes} دقیقه`;
}

export function transferTrafficCell(
  traffic: TrafficSnapshot | null | undefined,
  receivedLabel = '↓ دریافت',
  sentLabel = '↑ ارسال',
): string {
  if (!traffic) return '<span class="muted">در حال جمع‌آوری آمار…</span>';
  const received = formatBytes(traffic.received_bytes);
  const sent = formatBytes(traffic.sent_bytes);
  const total = formatBytes(traffic.total_bytes);
  const server = escapeHtml(traffic.server_id || 'سرور');
  const sampledAt = traffic.checked_at
    ? new Date(traffic.checked_at * 1000).toLocaleTimeString('fa-IR')
    : '—';

  return `<span class="traffic-counter" title="شمارندهٔ ${server} · آخرین نمونه ${sampledAt}"><span>${receivedLabel} <bdi dir="ltr">${escapeHtml(received)}</bdi></span><span>${sentLabel} <bdi dir="ltr">${escapeHtml(sent)}</bdi></span><small>جمع <bdi dir="ltr">${escapeHtml(total)}</bdi></small></span>`;
}

export function resourceMeter(icon: string, label: string, percentage: unknown, detail: string): string {
  const value = Math.max(0, Math.min(100, Number(percentage) || 0));
  const tone = value >= 90 ? 'high' : value >= 75 ? 'mid' : '';
  return '<div class="resource-meter"><div class="resource-meter-top"><span class="resource-meter-label"><span class="resource-meter-icon">'
    + icon + '</span>' + label + '</span><b>' + value.toFixed(1) + '٪</b></div><div class="resource-track"><div class="resource-fill '
    + tone + '" style="width:' + value + '%"></div></div><div class="resource-meter-foot">' + detail + '</div></div>';
}
