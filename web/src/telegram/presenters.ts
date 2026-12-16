import { escapeHtml } from '../shared/html';
import { healthState } from './data';
import { t } from './i18n';
import type { TelegramLocale, Traffic } from './types';

export function percentage(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 0;
}

export function meterTone(value: number): '' | 'mid' | 'high' {
  if (value >= 85) return 'high';
  if (value >= 65) return 'mid';
  return '';
}

export function formatBytes(value: unknown): string {
  let amount = Number(value) || 0;
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  return `${amount.toLocaleString('en-US', { maximumFractionDigits: 1 })} ${units[unitIndex]}`;
}

export function formatBytesLocale(value: number | null | undefined, locale: TelegramLocale): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—';
  let amount = value;
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let unitIndex = 0;
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024;
    unitIndex += 1;
  }
  const formatted = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'fa-IR', { maximumFractionDigits: 1 }).format(amount);
  return `${formatted} ${units[unitIndex]}`;
}

export function transferHtml(
  traffic: Traffic | null | undefined,
  receivedLabel = '↓ دریافت',
  sentLabel = '↑ ارسال',
  totalLabel = 'جمع',
  pendingLabel = 'در حال جمع‌آوری حجم تبادل…',
): string {
  if (!traffic) return escapeHtml(pendingLabel);
  const rx = Number(traffic.received_bytes) || 0;
  const tx = Number(traffic.sent_bytes) || 0;
  const total = Number(traffic.total_bytes) || rx + tx;
  const rxPct = total > 0 ? Math.round((rx / total) * 100) : 50;
  const txPct = total > 0 ? 100 - rxPct : 50;
  return `<div class="traffic-summary"><div class="traffic-nums"><span>${escapeHtml(receivedLabel)} <bdi dir="ltr">${escapeHtml(formatBytes(rx))}</bdi></span><span>${escapeHtml(sentLabel)} <bdi dir="ltr">${escapeHtml(formatBytes(tx))}</bdi></span><span>${escapeHtml(totalLabel)} <bdi dir="ltr">${escapeHtml(formatBytes(total))}</bdi></span></div><div class="traffic-split-bar" aria-hidden="true"><i class="rx" style="width:${rxPct}%"></i><i class="tx" style="width:${txPct}%"></i></div></div>`;
}

export function healthPill(status: string, label?: string, locale: TelegramLocale = 'fa'): string {
  const defaultLabels: Record<string, string> = {
    up: t(locale, 'network.up'),
    down: t(locale, 'network.offline'),
    unknown: t(locale, 'network.unknown'),
  };
  return `<span class="pill ${healthState(status)}"><i class="dot" aria-hidden="true"></i>${escapeHtml(label || defaultLabels[status] || status)}</span>`;
}
