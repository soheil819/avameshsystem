import { panelHtml, panelLocale, panelText } from '../shared/language/panel';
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
  return days ? panelText('panel.daysHours', { days: days, hours: hours }) : panelText('panel.hoursMinutes', { hours: hours, minutes: minutes });
}

export function transferTrafficCell(
  traffic: TrafficSnapshot | null | undefined,
  receivedLabel = panelText('panel.received2'),
  sentLabel = panelText('panel.sent'),
): string {
  if (!traffic) return `<span class="muted">${panelHtml('panel.collectingStatistics')}</span>`;
  const received = formatBytes(traffic.received_bytes);
  const sent = formatBytes(traffic.sent_bytes);
  const total = formatBytes(traffic.total_bytes);
  const server = traffic.server_id || panelText('panel.server');
  const sampledAt = traffic.checked_at
    ? new Date(traffic.checked_at * 1000).toLocaleTimeString(panelLocale())
    : '—';

  return `<span class="traffic-counter" title="${panelHtml('panel.counterLastSample', { server: server, time: sampledAt })}"><span>${escapeHtml(receivedLabel)} <bdi dir="ltr">${escapeHtml(received)}</bdi></span><span>${escapeHtml(sentLabel)} <bdi dir="ltr">${escapeHtml(sent)}</bdi></span><small>${panelHtml('panel.total')} <bdi dir="ltr">${escapeHtml(total)}</bdi></small></span>`;
}

export function resourceMeter(icon: string, label: string, percentage: unknown, detail: string): string {
  const value = Math.max(0, Math.min(100, Number(percentage) || 0));
  const tone = value >= 90 ? 'high' : value >= 75 ? 'mid' : '';
  return '<div class="resource-meter"><div class="resource-meter-top"><span class="resource-meter-label"><span class="resource-meter-icon">'
    + icon + '</span>' + label + '</span><b>' + value.toFixed(1) + `${panelHtml('panel.percent')}</b></div><div class="resource-track"><div class="resource-fill `
    + tone + '" style="width:' + value + '%"></div></div><div class="resource-meter-foot">' + detail + '</div></div>';
}
