import { escapeHtml } from '../shared/html';
import { healthState } from './data';
import type { Traffic } from './types';

export function percentage(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 0;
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

export function transferHtml(
  traffic: Traffic | null | undefined,
  receivedLabel = '↓ دریافت',
  sentLabel = '↑ ارسال',
): string {
  if (!traffic) return 'در حال جمع‌آوری حجم تبادل…';
  return `${receivedLabel} ${escapeHtml(formatBytes(traffic.received_bytes))} · ${sentLabel} ${escapeHtml(formatBytes(traffic.sent_bytes))} · جمع ${escapeHtml(formatBytes(traffic.total_bytes))}`;
}

export function healthPill(status: string, label?: string): string {
  const defaultLabels: Record<string, string> = { up: 'برقرار', down: 'قطع', unknown: 'نامشخص' };
  return `<span class="pill ${healthState(status)}"><i class="dot"></i>${escapeHtml(label || defaultLabels[status] || status)}</span>`;
}
