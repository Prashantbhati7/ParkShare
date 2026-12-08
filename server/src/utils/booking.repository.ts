import { Booking, BookingEvent, BookingStatus } from './booking.entity';

export interface BookingRepository {
  // Core booking operations (use raw SQL for exclusion constraint)
  createBooking(data: CreateBookingData): Promise<Booking>;
  createBookingWithRetry(data: CreateBookingData, maxRetries?: number): Promise<Booking>;
  findById(id: string): Promise<Booking | null>;
  findByCode(code: string): Promise<Booking | null>;
  findByRenterId(renterId: string, cursor?: string, limit?: number): Promise<Booking[]>;
  findByListingId(listingId: string, cursor?: string, limit?: number): Promise<Booking[]>;
  findBySpaceId(spaceId: string): Promise<Booking[]>;
  findActiveBySpaceId(spaceId: string): Promise<Booking[]>;
  updateStatus(id: string, status: BookingStatus, version: number, actorId?: string, reason?: string, meta?: Record<string, any>): Promise<Booking>;
  updateStatusAndTime(id: string, status: BookingStatus, version: number, updates: Partial<Booking>, actorId?: string, reason?: string): Promise<Booking>;
  expireStaleHolds(limit?: number): Promise<number>;
  expireSpecificHolds(bookingIds: string[]): Promise<number>;
  advanceToActive(): Promise<number>;
  advanceToCompleted(): Promise<number>;
  createEvent(data: CreateEventData): Promise<BookingEvent>;
  getEvents(bookingId: string): Promise<BookingEvent[]>;
  findOverlapping(spaceId: string, range: TimeRange, excludeId?: string): Promise<Booking[]>;
  findConflictingBookings(spaceId: string, range: TimeRange, statuses: string[]): Promise<Booking[]>;
  integrityAudit(): Promise<{ booking1: string; booking2: string }[]>;
}

export interface CreateBookingData {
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
  holdExpiresAt: Date;
  priceSnapshot: PriceSnapshot;
  totalPaise: number;
  hostPayoutPaise: number;
  cancellationPolicySnapshot: CancellationPolicySnapshot;
  qrSecret: Buffer;
}

export interface CreateEventData {
  bookingId: string;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  actorType: string;
  actorId: string | null;
  reason: string | null;
  meta: Record<string, any> | null;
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

export interface TimeRange {
  start: Date;
  end: Date;
}