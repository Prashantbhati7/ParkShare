import { PriceBreakdown, CancellationPolicy } from './contracts/index';

export type BookingStatus = 
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'CANCELLED_BY_RENTER'
  | 'CANCELLED_BY_HOST';

export type BookingActorType = 'RENTER' | 'HOST' | 'SYSTEM' | 'PAYMENT_GATEWAY';

export interface Booking {
  id: string;
  code: string;
  listingId: string;
  spaceId: string;
  renterId: string;
  vehicleId: string;
  startAt: Date;
  endAt: Date;
  bufferMin: number;
  blockedRange: TimeRange;
  status: BookingStatus;
  holdExpiresAt: Date | null;
  priceSnapshot: PriceSnapshot;
  totalPaise: number;
  hostPayoutPaise: number;
  cancellationPolicySnapshot: CancellationPolicySnapshot;
  cancelledAt: Date | null;
  cancelReason: string | null;
  qrSecret?: Buffer;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  exactLocation?: { lat: number; lng: number } | null;
  location?: { type: 'Point'; coordinates: [number, number] } | null;
  entranceLocation?: { lat: number; lng: number } | null;
  entryInstructions?: string | null;
  pass?: { code: string; qrPayload: string } | null;
  space?: { id: string; listingId: string; label: string; isActive: boolean };
  listing?: Record<string, any>;
  renter?: { id?: string; fullName: string | null; email?: string | null; phoneE164?: string | null };
  vehicle?: { id?: string; registrationNo: string; class?: string };
  payments?: any[];
}

export interface TimeRange {
  start: Date;
  end: Date;
}

export interface PriceSnapshot {
  baseMinor: number;
  serviceFeeMinor: number;
  gstMinor: number;
  discountMinor: number;
  totalMinor: number;
  lines: PriceLine[];
  strategy: string;
  version: number;
}

export interface PriceLine {
  name: string;
  amountMinor: number;
  type: 'BASE' | 'FEE' | 'GST' | 'DISCOUNT';
}

export interface CancellationPolicySnapshot {
  type: 'PLATFORM' | 'HOST';
  refundBeforeStartHours: number;
  refundPercent: number;
  feeRefundable: boolean;
  hostPenaltyPaise?: number;
}

export interface BookingEvent {
  id: number;
  bookingId: string;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  actorType: BookingActorType;
  actorId: string | null;
  reason: string | null;
  meta: Record<string, any> | null;
  createdAt: Date;
}

export const BOOKING_TRANSITIONS: Record<BookingStatus, Record<string, { to: BookingStatus; actor: BookingActorType }>> = {
  PENDING_PAYMENT: {
    payment_captured: { to: 'CONFIRMED', actor: 'PAYMENT_GATEWAY' },
    hold_expired: { to: 'EXPIRED', actor: 'SYSTEM' },
    cancelled_by_renter: { to: 'CANCELLED_BY_RENTER', actor: 'RENTER' },
    cancelled_by_host: { to: 'CANCELLED_BY_HOST', actor: 'HOST' },
  },
  CONFIRMED: {
    started: { to: 'ACTIVE', actor: 'SYSTEM' },
    cancelled_by_renter: { to: 'CANCELLED_BY_RENTER', actor: 'RENTER' },
    cancelled_by_host: { to: 'CANCELLED_BY_HOST', actor: 'HOST' },
    // Late payment revival: EXPIRED -> CONFIRMED handled separately
  },
  ACTIVE: {
    completed: { to: 'COMPLETED', actor: 'SYSTEM' },
    // Overstay handling would extend endAt
  },
  COMPLETED: {},
  EXPIRED: {
    // Can be revived by late payment webhook
    payment_captured: { to: 'CONFIRMED', actor: 'PAYMENT_GATEWAY' },
  },
  CANCELLED_BY_RENTER: {},
  CANCELLED_BY_HOST: {},
};

export function isValidTransition(
  fromStatus: BookingStatus,
  trigger: string
): { valid: boolean; toStatus?: BookingStatus; actor?: BookingActorType } {
  const transitions = BOOKING_TRANSITIONS[fromStatus];
  if (!transitions || !transitions[trigger]) {
    return { valid: false };
  }
  return { valid: true, toStatus: transitions[trigger].to, actor: transitions[trigger].actor };
}

export function getValidTriggers(status: BookingStatus): string[] {
  return Object.keys(BOOKING_TRANSITIONS[status] || {});
}

export const TERMINAL_STATUSES: BookingStatus[] = [
  'COMPLETED',
  'EXPIRED',
  'CANCELLED_BY_RENTER',
  'CANCELLED_BY_HOST',
];

export const BLOCKING_STATUSES: BookingStatus[] = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'ACTIVE',
  'COMPLETED',
];

export const ACTIVE_BLOCKING_STATUSES: BookingStatus[] = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'ACTIVE',
];

export function isTerminalStatus(status: BookingStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export function isBlockingStatus(status: BookingStatus): boolean {
  return BLOCKING_STATUSES.includes(status);
}

export function isActiveBlockingStatus(status: BookingStatus): boolean {
  return ACTIVE_BLOCKING_STATUSES.includes(status);
}

export const DEFAULT_HOLD_MINUTES = 10;

export function generateBookingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // No I, O, 0, 1
  let code = 'PS-';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function generateQrSecret(): Buffer {
  const { randomBytes } = require('crypto');
  return randomBytes(32);
}

// Half-open interval [start, end + buffer)
export function createBlockedRange(startAt: Date, endAt: Date, bufferMin: number): TimeRange {
  const endWithBuffer = new Date(endAt.getTime() + bufferMin * 60000);
  return { start: startAt, end: endWithBuffer };
}

export function rangesOverlap(a: TimeRange, b: TimeRange): boolean {
  return a.start < b.end && b.start < a.end;
}

export function rangeContainsPoint(range: TimeRange, point: Date): boolean {
  return range.start <= point && point < range.end;
}