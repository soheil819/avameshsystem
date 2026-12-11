import qrcode from 'qrcode-generator';
import { escapeHtml } from '../shared/html';
import { healthState } from './data';
import { t } from './i18n';
import type { BillingProvider, TelegramLocale, Traffic } from './types';

const SUB_PATHS: Record<BillingProvider, RegExp> = {
  pasarguard: /^\/ava\/sub\/[A-Za-z0-9_-]{43}$/,
  mmd: /^\/ava\/mmd\/sub\/[A-Za-z0-9_-]{43}$/,
};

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

export function quotaPercent(used: number | null | undefined, limit: number | null | undefined): number | null {
  if (typeof used !== 'number' || typeof limit !== 'number' || !Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) {
    return null;
  }
  return Math.max(0, Math.min(100, (used / limit) * 100));
}

export function safeSubscriptionUrl(
  raw: string | null | undefined,
  origin: string,
  provider: BillingProvider,
  allowPreviewLocal = false,
): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const candidate = trimmed.startsWith('/') ? `${origin}${trimmed}` : trimmed;
    const parsed = new URL(candidate);
    const allowedProtocol = parsed.protocol === 'https:' || (allowPreviewLocal && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'));
    if (
      !allowedProtocol ||
      parsed.origin !== origin ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      !SUB_PATHS[provider].test(parsed.pathname)
    ) {
      return null;
    }
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}

export function paintLocalQr(value: string, canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d');
  if (!value || !ctx) return false;
  const code = qrcode(0, 'M');
  code.addData(value, 'Byte');
  code.make();
  const modules = code.getModuleCount();
  const quiet = 4;
  const pixel = 8;
  const size = (modules + quiet * 2) * pixel;
  canvas.width = size;
  canvas.height = size;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  for (let y = 0; y < modules; y += 1) {
    for (let x = 0; x < modules; x += 1) {
      if (code.isDark(y, x)) {
        ctx.fillRect((x + quiet) * pixel, (y + quiet) * pixel, pixel, pixel);
      }
    }
  }
  return true;
}

export function formatMmdExpiryTarget(milliseconds: number, locale: TelegramLocale): string {
  if (milliseconds >= 0) {
    const date = new Date(milliseconds);
    const localStr = date.toLocaleString(locale === 'en' ? 'en-US' : 'fa-IR');
    return locale === 'en'
      ? `Expiry date: ${localStr} (${date.toISOString()})`
      : `تاریخ انقضا: ${localStr} · ${date.toISOString()}`;
  }
  let left = -milliseconds;
  const units: ReadonlyArray<readonly [number, string, string]> = [
    [86_400_000, 'روز', 'd'],
    [3_600_000, 'ساعت', 'h'],
    [60_000, 'دقیقه', 'm'],
    [1_000, 'ثانیه', 's'],
  ];
  const fmt = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'fa-IR');
  const parts: string[] = [];
  for (const [factor, faUnit, enUnit] of units) {
    const count = Math.floor(left / factor);
    if (count > 0) {
      parts.push(locale === 'en' ? `${fmt.format(count)}${enUnit}` : `${fmt.format(count)} ${faUnit}`);
      left %= factor;
    }
  }
  return locale === 'en'
    ? `Duration after first use: ${parts.join(' ') || '0s'}`
    : `مهلت پس از اولین استفاده: ${parts.join(' و ') || '۰ ثانیه'}`;
}
