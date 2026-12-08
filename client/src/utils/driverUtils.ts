import type {
  BookingStatus,
  Coordinates,
  GeoPoint,
  ParkingType,
  PriceBreakdown,
  PriceLine,
  VehicleClass,
} from '../services/api';
import { formatPaise } from './format';

export interface AreaPreset {
  label: string;
  lat: number;
  lng: number;
}

export const BENGALURU_AREAS: AreaPreset[] = [
  { label: 'Koramangala', lat: 12.9352, lng: 77.6245 },
  { label: 'Indiranagar', lat: 12.9784, lng: 77.6408 },
  { label: 'MG Road', lat: 12.9756, lng: 77.6066 },
  { label: 'HSR Layout', lat: 12.9121, lng: 77.6446 },
  { label: 'Whitefield', lat: 12.9698, lng: 77.75 },
];

export const VEHICLE_CLASS_LABELS: Record<VehicleClass, string> = {
  TWO_WHEELER: '2-Wheeler',
  HATCHBACK: 'Hatchback',
  SEDAN: 'Sedan',
  SUV: 'SUV',
  LARGE: 'Large / Van',
};

export const PARKING_TYPE_LABELS: Record<ParkingType, string> = {
  OPEN: 'Open Lot',
  COVERED: 'Covered',
  GARAGE: 'Private Garage',
  BASEMENT: 'Basement',
  DRIVEWAY: 'Driveway',
  MULTI_LEVEL: 'Multi-Level',
};

export function extractCoordinates(
  loc:
    | Coordinates
    | GeoPoint
    | { coordinates?: number[]; lat?: number; lng?: number }
    | null
    | undefined
): Coordinates | null {
  if (!loc) return null;

  if ('lat' in loc && 'lng' in loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
    if (Number.isFinite(loc.lat) && Number.isFinite(loc.lng) && !(loc.lat === 0 && loc.lng === 0)) {
      return { lat: loc.lat, lng: loc.lng };
    }
  }

  if ('coordinates' in loc && Array.isArray(loc.coordinates) && loc.coordinates.length >= 2) {
    const lng = Number(loc.coordinates[0]);
    const lat = Number(loc.coordinates[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
      return { lat, lng };
    }
  }

  return null;
}

export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/i.test(url)) {
    return url;
  }

  const configuredApi =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
      ? import.meta.env.VITE_API_URL.trim().replace(/\/+$/, '')
      : '';

  if (url.startsWith('/') && configuredApi && /^https?:\/\//i.test(configuredApi)) {
    const origin = configuredApi.replace(/\/v1$/i, '');
    return `${origin}${url}`;
  }

  return url;
}

export function formatRatePill(listing: {
  pricingPolicy: string;
  hourlyRatePaise: number | null;
  dailyRatePaise: number | null;
  weeklyRatePaise: number | null;
}): string {
  if (listing.pricingPolicy === 'DAILY' && listing.dailyRatePaise) {
    return `${formatPaise(listing.dailyRatePaise)}/day`;
  }
  if (listing.hourlyRatePaise) {
    return `${formatPaise(listing.hourlyRatePaise)}/hr`;
  }
  if (listing.dailyRatePaise) {
    return `${formatPaise(listing.dailyRatePaise)}/day`;
  }
  if (listing.weeklyRatePaise) {
    return `${formatPaise(listing.weeklyRatePaise)}/wk`;
  }
  return 'Quote';
}

export function getDriverPriceLines(breakdown: PriceBreakdown | null | undefined): PriceLine[] {
  if (!breakdown) return [];

  if (Array.isArray(breakdown.lines) && breakdown.lines.length > 0) {
    const visible = breakdown.lines.filter((line) => {
      if (line.name.toLowerCase().includes('host commission')) return false;
      if (line.type === 'DISCOUNT') return line.amountMinor !== 0;
      return line.amountMinor > 0;
    });
    if (visible.length > 0) {
      return visible;
    }
  }

  const synthesized: PriceLine[] = [];
  if (breakdown.baseMinor > 0) {
    synthesized.push({ name: 'Parking', amountMinor: breakdown.baseMinor, type: 'BASE' });
  }
  const feeWithoutGst = Math.max(0, breakdown.serviceFeeMinor - breakdown.gstMinor);
  if (feeWithoutGst > 0) {
    synthesized.push({ name: 'Platform Fee', amountMinor: feeWithoutGst, type: 'FEE' });
  }
  if (breakdown.gstMinor > 0) {
    synthesized.push({ name: 'GST', amountMinor: breakdown.gstMinor, type: 'GST' });
  }
  if (breakdown.discountMinor > 0) {
    synthesized.push({ name: 'Discount', amountMinor: -breakdown.discountMinor, type: 'DISCOUNT' });
  }
  return synthesized;
}

export function toLocalDateTimeInputValue(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalDateTimeInputValue(localValue: string): string | null {
  if (!localValue) return null;
  const date = new Date(localValue);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function getDefaultBookingWindow(nowMs: number = Date.now()): {
  startIso: string;
  endIso: string;
} {
  const stepMs = 30 * 60 * 1000;
  const minNoticeBufferMs = 20 * 60 * 1000;
  const startMs = Math.ceil((nowMs + minNoticeBufferMs) / stepMs) * stepMs;
  const endMs = startMs + 2 * 60 * 60 * 1000;
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

export function isQuarterHourAligned(startIso: string, endIso: string): boolean {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return false;
  const diffMin = Math.round((endMs - startMs) / 60000);
  return diffMin > 0 && diffMin % 15 === 0;
}

export function snapEndToQuarterHour(startIso: string, endIso: string, minDurationMin = 60): string {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (Number.isNaN(startMs)) return endIso;
  const rawMin = Number.isNaN(endMs) ? minDurationMin : (endMs - startMs) / 60000;
  const clampedMin = Math.max(minDurationMin, Math.ceil(rawMin / 15) * 15);
  return new Date(startMs + clampedMin * 60000).toISOString();
}

export function canRevealPrivateBookingDetails(status: BookingStatus | undefined | null): boolean {
  return status === 'CONFIRMED' || status === 'ACTIVE';
}

export function canCancelBooking(status: BookingStatus | undefined | null): boolean {
  return status === 'PENDING_PAYMENT' || status === 'CONFIRMED';
}

export function canDisputeBooking(status: BookingStatus | undefined | null): boolean {
  return Boolean(status && status !== 'PENDING_PAYMENT');
}

export type BookingTab = 'ALL' | 'UPCOMING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED_EXPIRED';

export function matchesBookingTab(status: BookingStatus, tab: BookingTab): boolean {
  switch (tab) {
    case 'ALL':
      return true;
    case 'UPCOMING':
      return status === 'PENDING_PAYMENT' || status === 'CONFIRMED';
    case 'ACTIVE':
      return status === 'ACTIVE';
    case 'COMPLETED':
      return status === 'COMPLETED';
    case 'CANCELLED_EXPIRED':
      return (
        status === 'EXPIRED' ||
        status === 'CANCELLED_BY_RENTER' ||
        status === 'CANCELLED_BY_HOST'
      );
  }
}

export function getBookingStatusMeta(status: BookingStatus): {
  label: string;
  variant: 'neutral' | 'amber' | 'emerald' | 'crimson';
  description: string;
} {
  switch (status) {
    case 'PENDING_PAYMENT':
      return {
        label: 'Awaiting Payment',
        variant: 'amber',
        description: 'Bay is temporarily held until checkout completes.',
      };
    case 'CONFIRMED':
      return {
        label: 'Confirmed',
        variant: 'emerald',
        description: 'Bay reserved. Exact address, directions, and entry pass unlocked.',
      };
    case 'ACTIVE':
      return {
        label: 'Active Session',
        variant: 'emerald',
        description: 'Parking session is currently live.',
      };
    case 'COMPLETED':
      return {
        label: 'Completed',
        variant: 'neutral',
        description: 'Session ended cleanly.',
      };
    case 'EXPIRED':
      return {
        label: 'Hold Expired',
        variant: 'crimson',
        description: 'Payment hold window elapsed before confirmation.',
      };
    case 'CANCELLED_BY_RENTER':
      return {
        label: 'Cancelled',
        variant: 'crimson',
        description: 'Cancelled by driver.',
      };
    case 'CANCELLED_BY_HOST':
      return {
        label: 'Cancelled by Host',
        variant: 'crimson',
        description: 'Cancelled by host.',
      };
  }
}

function fnv1aHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function isFinderModule(row: number, col: number, size: number): boolean | null {
  const topLeft = row < 7 && col < 7;
  const topRight = row < 7 && col >= size - 7;
  const bottomLeft = row >= size - 7 && col < 7;

  if (!topLeft && !topRight && !bottomLeft) return null;

  const localR = topLeft ? row : topRight ? row : row - (size - 7);
  const localC = topLeft ? col : topRight ? col - (size - 7) : col;

  if (localR === 0 || localR === 6 || localC === 0 || localC === 6) return true;
  if (localR >= 2 && localR <= 4 && localC >= 2 && localC <= 4) return true;
  return false;
}

function isSeparatorModule(row: number, col: number, size: number): boolean {
  const nearTopLeft = row <= 7 && col <= 7 && (row === 7 || col === 7);
  const nearTopRight = row <= 7 && col >= size - 8 && (row === 7 || col === size - 8);
  const nearBottomLeft = row >= size - 8 && col <= 7 && (row === size - 8 || col === 7);
  return nearTopLeft || nearTopRight || nearBottomLeft;
}

/**
 * Generates a deterministic 21x21 QR-style matrix from a booking pass payload.
 * Finder squares and timing patterns are preserved for clear visual authenticity.
 */
export function buildDeterministicQrMatrix(payload: string, size = 21): boolean[][] {
  const matrix: boolean[][] = [];
  for (let r = 0; r < size; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c += 1) {
      const finder = isFinderModule(r, c, size);
      if (finder !== null) {
        row.push(finder);
        continue;
      }
      if (isSeparatorModule(r, c, size)) {
        row.push(false);
        continue;
      }
      if (r === 6 || c === 6) {
        row.push((r + c) % 2 === 0);
        continue;
      }
      const bitHash = fnv1aHash(`${payload}:${r}:${c}`);
      row.push((bitHash & 1) === 1);
    }
    matrix.push(row);
  }
  return matrix;
}
