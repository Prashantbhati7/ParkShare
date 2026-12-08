/**
 * Booking Domain Entity Tests
 * Tests for state machine, transitions, and core invariants
 */

import { 
  BookingStatus, 
  BookingActorType,
  BOOKING_TRANSITIONS,
  isValidTransition,
  getValidTriggers,
  isTerminalStatus,
  isBlockingStatus,
  isActiveBlockingStatus,
  generateBookingCode,
  generateQrSecret,
  createBlockedRange,
  rangesOverlap,
  rangeContainsPoint,
  TERMINAL_STATUSES,
  BLOCKING_STATUSES,
  ACTIVE_BLOCKING_STATUSES,
} from '../src/utils/booking.entity';

describe('Booking Domain Entity', () => {
  describe('State Machine Transitions', () => {
    it('should have correct transitions for PENDING_PAYMENT', () => {
      const triggers = getValidTriggers('PENDING_PAYMENT');
      expect(triggers).toContain('payment_captured');
      expect(triggers).toContain('hold_expired');
      expect(triggers).toContain('cancelled_by_renter');
      expect(triggers).toContain('cancelled_by_host');
    });

    it('should have correct transitions for CONFIRMED', () => {
      const triggers = getValidTriggers('CONFIRMED');
      expect(triggers).toContain('started');
      expect(triggers).toContain('cancelled_by_renter');
      expect(triggers).toContain('cancelled_by_host');
    });

    it('should have correct transitions for ACTIVE', () => {
      const triggers = getValidTriggers('ACTIVE');
      expect(triggers).toContain('completed');
    });

    it('should have no transitions for terminal states', () => {
      expect(getValidTriggers('COMPLETED')).toEqual([]);
      expect(getValidTriggers('EXPIRED')).toContain('payment_captured'); // Late payment revival
      expect(getValidTriggers('CANCELLED_BY_RENTER')).toEqual([]);
      expect(getValidTriggers('CANCELLED_BY_HOST')).toEqual([]);
    });
  });

  describe('Transition Validation', () => {
    it('should allow valid transition: PENDING_PAYMENT -> CONFIRMED', () => {
      const result = isValidTransition('PENDING_PAYMENT', 'payment_captured');
      expect(result.valid).toBe(true);
      expect(result.toStatus).toBe('CONFIRMED');
      expect(result.actor).toBe('PAYMENT_GATEWAY');
    });

    it('should allow valid transition: PENDING_PAYMENT -> EXPIRED', () => {
      const result = isValidTransition('PENDING_PAYMENT', 'hold_expired');
      expect(result.valid).toBe(true);
      expect(result.toStatus).toBe('EXPIRED');
      expect(result.actor).toBe('SYSTEM');
    });

    it('should allow valid transition: CONFIRMED -> ACTIVE', () => {
      const result = isValidTransition('CONFIRMED', 'started');
      expect(result.valid).toBe(true);
      expect(result.toStatus).toBe('ACTIVE');
      expect(result.actor).toBe('SYSTEM');
    });

    it('should allow renter cancellation from PENDING_PAYMENT', () => {
      const result = isValidTransition('PENDING_PAYMENT', 'cancelled_by_renter');
      expect(result.valid).toBe(true);
      expect(result.toStatus).toBe('CANCELLED_BY_RENTER');
      expect(result.actor).toBe('RENTER');
    });

    it('should allow host cancellation from CONFIRMED', () => {
      const result = isValidTransition('CONFIRMED', 'cancelled_by_host');
      expect(result.valid).toBe(true);
      expect(result.toStatus).toBe('CANCELLED_BY_HOST');
      expect(result.actor).toBe('HOST');
    });

    it('should reject invalid transition: COMPLETED -> CANCELLED', () => {
      const result = isValidTransition('COMPLETED', 'cancelled_by_renter');
      expect(result.valid).toBe(false);
    });

    it('should reject invalid trigger', () => {
      const result = isValidTransition('CONFIRMED', 'invalid_trigger');
      expect(result.valid).toBe(false);
    });

    it('should allow late payment revival: EXPIRED -> CONFIRMED', () => {
      const result = isValidTransition('EXPIRED', 'payment_captured');
      expect(result.valid).toBe(true);
      expect(result.toStatus).toBe('CONFIRMED');
      expect(result.actor).toBe('PAYMENT_GATEWAY');
    });
  });

  describe('Status Categories', () => {
    it('should identify terminal statuses', () => {
      expect(isTerminalStatus('COMPLETED')).toBe(true);
      expect(isTerminalStatus('EXPIRED')).toBe(true);
      expect(isTerminalStatus('CANCELLED_BY_RENTER')).toBe(true);
      expect(isTerminalStatus('CANCELLED_BY_HOST')).toBe(true);
      expect(isTerminalStatus('PENDING_PAYMENT')).toBe(false);
      expect(isTerminalStatus('CONFIRMED')).toBe(false);
      expect(isTerminalStatus('ACTIVE')).toBe(false);
    });

    it('should identify blocking statuses', () => {
      expect(isBlockingStatus('PENDING_PAYMENT')).toBe(true);
      expect(isBlockingStatus('CONFIRMED')).toBe(true);
      expect(isBlockingStatus('ACTIVE')).toBe(true);
      expect(isBlockingStatus('COMPLETED')).toBe(true);
      expect(isBlockingStatus('EXPIRED')).toBe(false);
      expect(isBlockingStatus('CANCELLED_BY_RENTER')).toBe(false);
    });

    it('should identify active blocking statuses', () => {
      expect(isActiveBlockingStatus('PENDING_PAYMENT')).toBe(true);
      expect(isActiveBlockingStatus('CONFIRMED')).toBe(true);
      expect(isActiveBlockingStatus('ACTIVE')).toBe(true);
      expect(isActiveBlockingStatus('COMPLETED')).toBe(false);
      expect(isActiveBlockingStatus('EXPIRED')).toBe(false);
    });
  });

  describe('Terminal Statuses', () => {
    it('should have correct terminal statuses', () => {
      expect(TERMINAL_STATUSES).toContain('COMPLETED');
      expect(TERMINAL_STATUSES).toContain('EXPIRED');
      expect(TERMINAL_STATUSES).toContain('CANCELLED_BY_RENTER');
      expect(TERMINAL_STATUSES).toContain('CANCELLED_BY_HOST');
      expect(TERMINAL_STATUSES.length).toBe(4);
    });
  });

  describe('Blocking Statuses', () => {
    it('should have correct blocking statuses', () => {
      expect(BLOCKING_STATUSES).toContain('PENDING_PAYMENT');
      expect(BLOCKING_STATUSES).toContain('CONFIRMED');
      expect(BLOCKING_STATUSES).toContain('ACTIVE');
      expect(BLOCKING_STATUSES).toContain('COMPLETED');
      expect(BLOCKING_STATUSES.length).toBe(4);
    });

    it('should have correct active blocking statuses', () => {
      expect(ACTIVE_BLOCKING_STATUSES).toContain('PENDING_PAYMENT');
      expect(ACTIVE_BLOCKING_STATUSES).toContain('CONFIRMED');
      expect(ACTIVE_BLOCKING_STATUSES).toContain('ACTIVE');
      expect(ACTIVE_BLOCKING_STATUSES.length).toBe(3);
    });
  });

  describe('Transition Map', () => {
    it('should have all expected transitions defined', () => {
      expect(BOOKING_TRANSITIONS.PENDING_PAYMENT.payment_captured).toEqual({ to: 'CONFIRMED', actor: 'PAYMENT_GATEWAY' });
      expect(BOOKING_TRANSITIONS.PENDING_PAYMENT.hold_expired).toEqual({ to: 'EXPIRED', actor: 'SYSTEM' });
      expect(BOOKING_TRANSITIONS.CONFIRMED.started).toEqual({ to: 'ACTIVE', actor: 'SYSTEM' });
      expect(BOOKING_TRANSITIONS.EXPIRED.payment_captured).toEqual({ to: 'CONFIRMED', actor: 'PAYMENT_GATEWAY' });
    });
  });
});

describe('Booking Utilities', () => {
  describe('generateBookingCode', () => {
    it('should generate valid format PS-XXXXXX', () => {
      const code = generateBookingCode();
      expect(code).toMatch(/^PS-[A-Z0-9]{6}$/);
    });

    it('should not contain confusing characters', () => {
      const code = generateBookingCode();
      // Should not contain I, O, 0, 1
      expect(code).not.toMatch(/[IO01]/);
    });

    it('should generate unique codes', () => {
      const codes = new Set();
      for (let i = 0; i < 1000; i++) {
        codes.add(generateBookingCode());
      }
      // Very low collision probability for 6 chars from 32 alphabet
      expect(codes.size).toBe(1000);
    });
  });

  describe('generateQrSecret', () => {
    it('should generate 32-byte buffer', () => {
      const secret = generateQrSecret();
      expect(secret).toBeInstanceOf(Buffer);
      expect(secret.length).toBe(32);
    });
  });

  describe('createBlockedRange', () => {
    it('should create range with buffer', () => {
      const start = new Date('2026-01-05T04:30:00Z');
      const end = new Date('2026-01-05T07:30:00Z');
      const range = createBlockedRange(start, end, 15);
      
      expect(range.start.getTime()).toBe(start.getTime());
      expect(range.end.getTime()).toBe(end.getTime() + 15 * 60000);
    });

    it('should handle zero buffer', () => {
      const start = new Date('2026-01-05T04:30:00Z');
      const end = new Date('2026-01-05T07:30:00Z');
      const range = createBlockedRange(start, end, 0);
      
      expect(range.end.getTime()).toBe(end.getTime());
    });
  });

  describe('rangesOverlap', () => {
    it('should detect overlapping ranges', () => {
      const a = { start: new Date('2026-01-05T04:00:00Z'), end: new Date('2026-01-05T06:00:00Z') };
      const b = { start: new Date('2026-01-05T05:00:00Z'), end: new Date('2026-01-05T07:00:00Z') };
      expect(rangesOverlap(a, b)).toBe(true);
    });

    it('should detect adjacent ranges as non-overlapping (half-open)', () => {
      const a = { start: new Date('2026-01-05T04:00:00Z'), end: new Date('2026-01-05T06:00:00Z') };
      const b = { start: new Date('2026-01-05T06:00:00Z'), end: new Date('2026-01-05T08:00:00Z') };
      expect(rangesOverlap(a, b)).toBe(false);
    });

    it('should detect non-overlapping ranges', () => {
      const a = { start: new Date('2026-01-05T04:00:00Z'), end: new Date('2026-01-05T05:00:00Z') };
      const b = { start: new Date('2026-01-05T06:00:00Z'), end: new Date('2026-01-05T07:00:00Z') };
      expect(rangesOverlap(a, b)).toBe(false);
    });

    it('should detect containing range', () => {
      const a = { start: new Date('2026-01-05T04:00:00Z'), end: new Date('2026-01-05T08:00:00Z') };
      const b = { start: new Date('2026-01-05T05:00:00Z'), end: new Date('2026-01-05T07:00:00Z') };
      expect(rangesOverlap(a, b)).toBe(true);
    });
  });

  describe('rangeContainsPoint', () => {
    it('should return true for point inside range', () => {
      const range = { start: new Date('2026-01-05T04:00:00Z'), end: new Date('2026-01-05T08:00:00Z') };
      const point = new Date('2026-01-05T06:00:00Z');
      expect(rangeContainsPoint(range, point)).toBe(true);
    });

    it('should return true for point at start (inclusive)', () => {
      const range = { start: new Date('2026-01-05T04:00:00Z'), end: new Date('2026-01-05T08:00:00Z') };
      const point = new Date('2026-01-05T04:00:00Z');
      expect(rangeContainsPoint(range, point)).toBe(true);
    });

    it('should return false for point at end (exclusive)', () => {
      const range = { start: new Date('2026-01-05T04:00:00Z'), end: new Date('2026-01-05T08:00:00Z') };
      const point = new Date('2026-01-05T08:00:00Z');
      expect(rangeContainsPoint(range, point)).toBe(false);
    });

    it('should return false for point before range', () => {
      const range = { start: new Date('2026-01-05T04:00:00Z'), end: new Date('2026-01-05T08:00:00Z') };
      const point = new Date('2026-01-05T03:00:00Z');
      expect(rangeContainsPoint(range, point)).toBe(false);
    });
  });
});