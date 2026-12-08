import { describe, expect, it } from 'vitest';
import {
  buildDeterministicQrMatrix,
  canRevealPrivateBookingDetails,
  extractCoordinates,
  formatRatePill,
  getDefaultBookingWindow,
  getDriverPriceLines,
  isQuarterHourAligned,
  matchesBookingTab,
  snapEndToQuarterHour,
} from '../driverUtils';

describe('driverUtils', () => {
  it('extracts coordinates from both Coordinates and GeoJSON Point shapes', () => {
    expect(extractCoordinates({ lat: 12.9352, lng: 77.6245 })).toEqual({
      lat: 12.9352,
      lng: 77.6245,
    });
    expect(
      extractCoordinates({ type: 'Point', coordinates: [77.6408, 12.9784] })
    ).toEqual({
      lat: 12.9784,
      lng: 77.6408,
    });
    expect(extractCoordinates({ type: 'Point', coordinates: [0, 0] })).toBeNull();
    expect(extractCoordinates(null)).toBeNull();
  });

  it('filters internal negative Host Commission line from driver-facing breakdown', () => {
    const lines = getDriverPriceLines({
      baseMinor: 8000,
      serviceFeeMinor: 1770,
      gstMinor: 270,
      discountMinor: 0,
      totalMinor: 9770,
      strategy: 'HOURLY',
      version: 1,
      lines: [
        { name: 'Parking', amountMinor: 8000, type: 'BASE' },
        { name: 'Platform Fee', amountMinor: 1500, type: 'FEE' },
        { name: 'GST on Platform Fee', amountMinor: 270, type: 'GST' },
        { name: 'Host Commission', amountMinor: -1200, type: 'FEE' },
      ],
    });

    expect(lines.map((l) => l.name)).toEqual([
      'Parking',
      'Platform Fee',
      'GST on Platform Fee',
    ]);
    const sum = lines.reduce((acc, l) => acc + l.amountMinor, 0);
    expect(sum).toBe(9770);
  });

  it('formats listing rate pills by pricing policy', () => {
    expect(
      formatRatePill({
        pricingPolicy: 'HOURLY',
        hourlyRatePaise: 4000,
        dailyRatePaise: 30000,
        weeklyRatePaise: 150000,
      })
    ).toBe('₹40/hr');

    expect(
      formatRatePill({
        pricingPolicy: 'DAILY',
        hourlyRatePaise: 3000,
        dailyRatePaise: 22000,
        weeklyRatePaise: 110000,
      })
    ).toBe('₹220/day');
  });

  it('produces 15-minute aligned default windows and snaps unaligned durations', () => {
    const now = new Date('2026-12-05T10:07:00.000Z').getTime();
    const { startIso, endIso } = getDefaultBookingWindow(now);
    expect(isQuarterHourAligned(startIso, endIso)).toBe(true);
    expect(new Date(endIso).getTime() - new Date(startIso).getTime()).toBe(2 * 60 * 60 * 1000);

    const unalignedEnd = new Date(new Date(startIso).getTime() + 70 * 60 * 1000).toISOString();
    expect(isQuarterHourAligned(startIso, unalignedEnd)).toBe(false);

    const snapped = snapEndToQuarterHour(startIso, unalignedEnd, 60);
    expect(isQuarterHourAligned(startIso, snapped)).toBe(true);
    expect(new Date(snapped).getTime() - new Date(startIso).getTime()).toBe(75 * 60 * 1000);
  });

  it('enforces private booking detail redaction parity and tab filtering', () => {
    expect(canRevealPrivateBookingDetails('PENDING_PAYMENT')).toBe(false);
    expect(canRevealPrivateBookingDetails('EXPIRED')).toBe(false);
    expect(canRevealPrivateBookingDetails('COMPLETED')).toBe(false);
    expect(canRevealPrivateBookingDetails('CANCELLED_BY_RENTER')).toBe(false);
    expect(canRevealPrivateBookingDetails('CONFIRMED')).toBe(true);
    expect(canRevealPrivateBookingDetails('ACTIVE')).toBe(true);

    expect(matchesBookingTab('PENDING_PAYMENT', 'UPCOMING')).toBe(true);
    expect(matchesBookingTab('CONFIRMED', 'UPCOMING')).toBe(true);
    expect(matchesBookingTab('ACTIVE', 'ACTIVE')).toBe(true);
    expect(matchesBookingTab('COMPLETED', 'COMPLETED')).toBe(true);
    expect(matchesBookingTab('EXPIRED', 'CANCELLED_EXPIRED')).toBe(true);
    expect(matchesBookingTab('CANCELLED_BY_HOST', 'CANCELLED_EXPIRED')).toBe(true);
  });

  it('builds a deterministic QR matrix with 7x7 finder patterns', () => {
    const payload = 'parkshare://pass/booking-123/PK-9988';
    const first = buildDeterministicQrMatrix(payload, 21);
    const second = buildDeterministicQrMatrix(payload, 21);
    const different = buildDeterministicQrMatrix('parkshare://pass/booking-456/PK-1122', 21);

    expect(first).toEqual(second);
    expect(first).not.toEqual(different);
    expect(first).toHaveLength(21);
    expect(first[0]?.slice(0, 7)).toEqual([true, true, true, true, true, true, true]);
    expect(first[3]?.[3]).toBe(true);
  });
});
