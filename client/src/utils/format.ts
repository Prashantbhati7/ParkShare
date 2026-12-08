import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatPaise(
  paise: number | null | undefined,
  options?: { alwaysShowDecimals?: boolean }
): string {
  const safePaise = typeof paise === 'number' && Number.isFinite(paise) ? paise : 0;
  const rupees = safePaise / 100;
  const hasDecimals = safePaise % 100 !== 0;
  const showDecimals = options?.alwaysShowDecimals ?? hasDecimals;

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function formatDateTime(
  value: string | Date | null | undefined,
  options?: { includeYear?: boolean; timeZone?: string }
): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(options?.includeYear ? { year: 'numeric' } : {}),
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
  }).format(date);
}

export function getRemainingSeconds(
  target: string | Date | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!target) return 0;
  const targetMs = (target instanceof Date ? target : new Date(target)).getTime();
  if (Number.isNaN(targetMs)) return 0;
  return Math.max(0, Math.floor((targetMs - nowMs) / 1000));
}

export function formatCountdown(
  target: string | Date | null | undefined,
  nowMs: number = Date.now()
): string {
  const totalSeconds = getRemainingSeconds(target, nowMs);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(start: string | Date, end: string | Date): string {
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return '0m';

  const totalMin = Math.round((endMs - startMs) / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins}m`);
  return parts.join(' ');
}
