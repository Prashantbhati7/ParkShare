/**
 * Availability Resolver Unit Tests
 * Property-based tests for the pure resolver function
 */

import { resolveAvailability, AvailabilityRule, AvailabilityException, Booking, Space, TimeRange } from '../src/utils/availability.resolver';
import { addMinutes, setHours, setMinutes, startOfDay, addDays } from '../src/utils/timeRange';

describe('resolveAvailability', () => {
  const listingTimezone = 'Asia/Kolkata';
  const baseDate = new Date('2026-01-05T00:00:00Z'); // Monday

  const getHourInTz = (date: Date, timeZone = listingTimezone): number =>
    Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour: '2-digit',
        hour12: false,
      }).format(date)
    ) % 24;

  const getWeekdayInTz = (date: Date, timeZone = listingTimezone): number => {
    const short = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(date);
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(short);
  };

  // Helper to create a rule
  const rule = (weekday: number, startMin: number, endMin: number): AvailabilityRule => ({
    id: `rule-${weekday}-${startMin}-${endMin}`,
    listingId: 'listing-1',
    weekday,
    startMin,
    endMin,
  });

  // Helper to create an exception
  const exception = (kind: 'ADD' | 'BLOCK', start: Date, end: Date): AvailabilityException => ({
    id: `exc-${kind}-${start.getTime()}`,
    listingId: 'listing-1',
    kind,
    period: { start, end },
    reason: 'test',
  });

  // Helper to create a booking
  const booking = (spaceId: string, startAt: Date, endAt: Date): Booking => ({
    id: `booking-${spaceId}-${startAt.getTime()}`,
    spaceId,
    startAt,
    endAt,
    bufferMin: 15,
    status: 'CONFIRMED',
  });

  // Helper to create a space
  const space = (id: string): Space => ({
    id,
    listingId: 'listing-1',
    label: `P-${id.slice(-3)}`,
    isActive: true,
  });

  describe('basic rule expansion', () => {
    it('should expand a single daily rule across multiple days', () => {
      const rules = [rule(1, 600, 1200)]; // Monday 10:00-20:00
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z'); // Monday
      const queryEnd = new Date('2026-01-12T00:00:00Z'); // Next Monday

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      // Should have 1 window for Monday
      expect(result.length).toBe(1);
      expect(result[0].freeSpaces).toBe(1);
      expect(getHourInTz(result[0].start)).toBe(10); // 10:00 in IST
      expect(getHourInTz(result[0].end)).toBe(20);  // 20:00 in IST
    });

    it('should expand rules for each matching weekday', () => {
      const rules = [
        rule(1, 600, 1200), // Monday 10:00-20:00
        rule(3, 600, 1200), // Wednesday 10:00-20:00
        rule(5, 600, 1200), // Friday 10:00-20:00
      ];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z'); // Monday
      const queryEnd = new Date('2026-01-12T00:00:00Z'); // Next Monday

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      // Mon, Wed, Fri = 3 days
      expect(result.length).toBe(3);
      result.forEach(w => expect(w.freeSpaces).toBe(1));
    });

    it('should not create windows for days without rules', () => {
      const rules = [rule(1, 600, 1200)]; // Only Monday
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z'); // Monday
      const queryEnd = new Date('2026-01-07T00:00:00Z'); // Wednesday

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      // Only Monday should have availability
      expect(result.length).toBe(1);
    });
  });

  describe('multiple spaces', () => {
    it('should aggregate free spaces across multiple spaces', () => {
      const rules = [rule(1, 600, 1200)]; // Monday 10:00-20:00
      const spaces = [space('space-1'), space('space-2')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      expect(result.length).toBe(1);
      expect(result[0].freeSpaces).toBe(2);
    });

    it('should count free spaces correctly when one space is booked', () => {
      const rules = [rule(1, 600, 1200)];
      const spaces = [space('space-1'), space('space-2')];
      const bookings = [
        booking('space-1', new Date('2026-01-05T04:30:00Z'), new Date('2026-01-05T06:30:00Z')), // 10:00-12:00 IST
      ];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings,
        spaces,
        queryStart,
        queryEnd,
      });

      // Booking 10:00-12:00 IST + 15 min buffer = blocks space-1 until 12:15 IST
      // Rule is 10:00-20:00 IST
      // Windows:
      //   10:00-12:15: space-1 blocked, space-2 free = 1 free space
      //   12:15-20:00: both free = 2 free spaces
      expect(result.length).toBe(2);
      expect(result[0].freeSpaces).toBe(1); // 10:00-12:15
      expect(result[1].freeSpaces).toBe(2); // 12:15-20:00
    });
  });

  describe('exceptions', () => {
    it('should add availability with ADD exception', () => {
      const rules = [rule(1, 600, 1200)]; // Monday 10:00-20:00
      const exceptions = [
        exception('ADD', new Date('2026-01-06T04:30:00Z'), new Date('2026-01-06T08:30:00Z')), // Tuesday 10:00-14:00 IST
      ];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-07T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions,
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      expect(result.length).toBe(2);
      // Monday 10:00-20:00
      expect(getWeekdayInTz(result[0].start)).toBe(1);
      // Tuesday 10:00-14:00 (from ADD exception)
      expect(getWeekdayInTz(result[1].start)).toBe(2);
    });

    it('should block availability with BLOCK exception', () => {
      const rules = [rule(1, 600, 1200)]; // Monday 10:00-20:00
      const exceptions = [
        exception('BLOCK', new Date('2026-01-05T06:30:00Z'), new Date('2026-01-05T08:30:00Z')), // Monday 12:00-14:00 IST
      ];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions,
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      // Should have two windows: 10:00-12:00 and 14:00-20:00
      expect(result.length).toBe(2);
      expect(getHourInTz(result[0].end)).toBe(12);
      expect(getHourInTz(result[1].start)).toBe(14);
    });

    it('should handle overlapping ADD and BLOCK exceptions', () => {
      const rules = [rule(1, 600, 1200)];
      const exceptions = [
        exception('BLOCK', new Date('2026-01-05T06:30:00Z'), new Date('2026-01-05T08:30:00Z')), // Block 12:00-14:00
        exception('ADD', new Date('2026-01-05T07:30:00Z'), new Date('2026-01-05T08:30:00Z')),   // Add back 13:00-14:00
      ];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions,
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      // BLOCK 12:00-14:00 removes middle, leaving 10:00-12:00 and 14:00-20:00
      // ADD 13:00-14:00 adds back part of blocked period
      // Result: 10:00-12:00 (free), 13:00-20:00 (free, merged because adjacent)
      expect(result.length).toBe(2);
      expect(result[0].start.getUTCHours()).toBe(4); // 10:00 IST = 04:30 UTC
      expect(result[1].start.getUTCHours()).toBe(7); // 13:00 IST = 07:30 UTC
    });
  });

  describe('bookings with buffer', () => {
    it('should respect buffer minutes on bookings', () => {
      const rules = [rule(1, 600, 1200)]; // Monday 10:00-20:00
      const spaces = [space('space-1')];
      const bookings = [
        booking('space-1', new Date('2026-01-05T04:30:00Z'), new Date('2026-01-05T06:30:00Z')), // 10:00-12:00 IST
      ];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings,
        spaces,
        queryStart,
        queryEnd,
      });

      // Buffer adds 15 min to end, so blocked until 12:15 IST
      // Only available window is 12:15-20:00 (1 free space)
      // Blocked period 10:00-12:15 is not returned (freeSpaces = 0)
      expect(result.length).toBe(1);
      expect(result[0].freeSpaces).toBe(1);
      // 12:15 IST = 06:45 UTC, start of available window
      expect(result[0].start.getUTCHours()).toBe(6);
      expect(result[0].start.getUTCMinutes()).toBe(45);
    });

    it('should only block bookings with blocking statuses', () => {
      const rules = [rule(1, 600, 1200)];
      const spaces = [space('space-1')];
      const bookings = [
        { ...booking('space-1', new Date('2026-01-05T04:30:00Z'), new Date('2026-01-05T06:30:00Z')), status: 'CANCELLED_BY_RENTER' as const },
        { ...booking('space-1', new Date('2026-01-05T06:30:00Z'), new Date('2026-01-05T08:30:00Z')), status: 'CONFIRMED' as const },
      ];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings,
        spaces,
        queryStart,
        queryEnd,
      });

      // Only CONFIRMED booking should block
      expect(result.length).toBe(2);
    });
  });

  describe('inactive spaces', () => {
    it('should ignore inactive spaces', () => {
      const rules = [rule(1, 600, 1200)];
      const spaces = [
        space('space-1'),
        { ...space('space-2'), isActive: false },
      ];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      expect(result.length).toBe(1);
      expect(result[0].freeSpaces).toBe(1); // Only space-1 counts
    });
  });

  describe('overlapping rules merge', () => {
    it('should merge overlapping rules for same weekday', () => {
      const rules = [
        rule(1, 600, 900),   // 10:00-15:00
        rule(1, 840, 1200),  // 14:00-20:00 (overlaps)
      ];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      // Should merge to single window 10:00-20:00
      expect(result.length).toBe(1);
      expect(getHourInTz(result[0].start)).toBe(10);
      expect(getHourInTz(result[0].end)).toBe(20);
    });

    it('should merge adjacent rules', () => {
      const rules = [
        rule(1, 600, 900),  // 10:00-15:00
        rule(1, 900, 1200), // 15:00-20:00 (adjacent)
      ];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      expect(result.length).toBe(1);
      expect(getHourInTz(result[0].start)).toBe(10);
      expect(getHourInTz(result[0].end)).toBe(20);
    });
  });

  describe('edge cases', () => {
    it('should return empty for no active spaces', () => {
      const rules = [rule(1, 600, 1200)];
      const spaces: Space[] = [];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      expect(result.length).toBe(0);
    });

    it('should return empty for no rules', () => {
      const rules: AvailabilityRule[] = [];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      expect(result.length).toBe(0);
    });

    it('should handle query window smaller than rule', () => {
      const rules = [rule(1, 600, 1200)]; // 10:00-20:00
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T05:00:00Z'); // 10:30 IST
      const queryEnd = new Date('2026-01-05T05:30:00Z');   // 11:00 IST

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      expect(result.length).toBe(1);
      expect(result[0].start.getTime()).toBe(queryStart.getTime());
      expect(result[0].end.getTime()).toBe(queryEnd.getTime());
    });

    it('should handle midnight crossing in listing timezone', () => {
      const rules = [rule(0, 1380, 1440)]; // Sunday 23:00-24:00
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-04T17:30:00Z'); // Sunday 23:00 IST
      const queryEnd = new Date('2026-01-05T00:30:00Z');   // Monday 06:00 IST

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      expect(result.length).toBe(1);
      expect(result[0].freeSpaces).toBe(1);
    });
  });

  // ============================================
  // Property-based style invariants
  // ============================================

  describe('invariants', () => {
    it('freeSpaces should never exceed total active spaces', () => {
      const rules = [rule(1, 600, 1200)];
      const spaces = [space('space-1'), space('space-2'), space('space-3')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      const maxSpaces = spaces.filter(s => s.isActive).length;
      for (const window of result) {
        expect(window.freeSpaces).toBeLessThanOrEqual(maxSpaces);
        expect(window.freeSpaces).toBeGreaterThanOrEqual(0);
      }
    });

    it('windows should be non-overlapping and ordered', () => {
      const rules = [
        rule(1, 600, 900),
        rule(1, 1000, 1200), // Gap between
      ];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      for (let i = 1; i < result.length; i++) {
        expect(result[i].start.getTime()).toBeGreaterThanOrEqual(result[i - 1].end.getTime());
      }
    });

    it('windows should be within query bounds', () => {
      const rules = [rule(1, 600, 1200)];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      for (const window of result) {
        expect(window.start.getTime()).toBeGreaterThanOrEqual(queryStart.getTime());
        expect(window.end.getTime()).toBeLessThanOrEqual(queryEnd.getTime());
        expect(window.start.getTime()).toBeLessThan(window.end.getTime());
      }
    });

    it('total free minutes should equal sum of window durations', () => {
      const rules = [rule(1, 600, 1200)];
      const spaces = [space('space-1')];
      const bookings = [
        booking('space-1', new Date('2026-01-05T04:30:00Z'), new Date('2026-01-05T06:30:00Z')),
      ];
      const queryStart = new Date('2026-01-05T00:00:00Z');
      const queryEnd = new Date('2026-01-06T00:00:00Z');

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions: [],
        bookings,
        spaces,
        queryStart,
        queryEnd,
      });

      // Rule: 10 hours = 600 min
      // Booking: 2 hours + 15 min buffer = 135 min blocked
      // Expected free: 600 - 135 = 465 min
      const totalFreeMinutes = result.reduce((sum, w) => 
        sum + (w.end.getTime() - w.start.getTime()) / 60000, 0
      );
      expect(totalFreeMinutes).toBe(465);
    });
  });

  // ============================================
  // Worked example from spec
  // ============================================

  describe('worked example: Mon-Fri 10-20, Wed block 13-16', () => {
    it('should resolve to [10,13)+[16,20) on Wednesday', () => {
      const rules = [
        rule(1, 600, 1200), // Mon 10:00-20:00
        rule(2, 600, 1200), // Tue 10:00-20:00
        rule(3, 600, 1200), // Wed 10:00-20:00
        rule(4, 600, 1200), // Thu 10:00-20:00
        rule(5, 600, 1200), // Fri 10:00-20:00
      ];
      const exceptions = [
        exception('BLOCK', new Date('2026-01-07T07:30:00Z'), new Date('2026-01-07T10:30:00Z')), // Wed 13:00-16:00 IST
      ];
      const spaces = [space('space-1')];
      const queryStart = new Date('2026-01-05T00:00:00Z'); // Monday
      const queryEnd = new Date('2026-01-10T00:00:00Z');  // Saturday

      const result = resolveAvailability({
        listingTimezone: 'Asia/Kolkata',
        rules,
        exceptions,
        bookings: [],
        spaces,
        queryStart,
        queryEnd,
      });

      // Should have 5 days * 1 window = 5 windows for Mon, Tue, Thu, Fri
      // Wednesday should have 2 windows: [10,13) and [16,20)
      const wedWindows = result.filter(w => getWeekdayInTz(w.start) === 3);
      expect(wedWindows.length).toBe(2);
      expect(getHourInTz(wedWindows[0].start)).toBe(10);
      expect(getHourInTz(wedWindows[0].end)).toBe(13);
      expect(getHourInTz(wedWindows[1].start)).toBe(16);
      expect(getHourInTz(wedWindows[1].end)).toBe(20);
    });
  });
});