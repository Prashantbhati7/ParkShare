/**
 * Search & Availability Mid-Window / Timezone Regression Tests
 */

import type { Container } from '../src/config/container';
import {
  resolveAvailability,
  countContinuouslyFreeSpaces,
  getContiguousFreeSpaces,
} from '../src/utils/availability.resolver';
import { createAvailabilityFacade } from '../src/services/availability.service';
import { SearchUseCases } from '../src/services/search.service';

describe('Search & Availability Mid-Window / Timezone Fixes', () => {
  it('returns multi-space listing in search even when one bay booking ends mid-query window', async () => {
    // Reproduces seeded Koramangala scenario:
    // - Listing has 3 active bays (P-101, P-102, P-103), 24x7 availability
    // - P-101 has a CONFIRMED booking 04:30Z–06:30Z (+15m buffer => blocked until 06:45Z)
    // - Driver searches 06:00Z–08:00Z -> P-102 & P-103 are both continuously free!
    const listingId = '11111111-1111-4111-8111-111111111111';
    const queryStart = new Date('2026-12-06T06:00:00.000Z');
    const queryEnd = new Date('2026-12-06T08:00:00.000Z');

    const prismaMock: any = {
      listing: {
        findUnique: jest.fn().mockResolvedValue({
          id: listingId,
          timezone: 'Asia/Kolkata',
          bufferMin: 15,
          pricingPolicy: 'HOURLY',
          hourlyRatePaise: 4000n,
          dailyRatePaise: 30000n,
          weeklyRatePaise: 150000n,
          minDurationMin: 60,
          hostGstApplicable: false,
          photos: [{ objectKey: 'https://placehold.co/800x500/test.png' }],
        }),
      },
      availabilityRule: {
        findMany: jest.fn().mockResolvedValue(
          [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
            id: `rule-${weekday}`,
            listingId,
            weekday,
            startMin: 0,
            endMin: 1440,
          }))
        ),
      },
      space: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'space-1', listingId, label: 'P-101', isActive: true },
          { id: 'space-2', listingId, label: 'P-102', isActive: true },
          { id: 'space-3', listingId, label: 'P-103', isActive: true },
        ]),
      },
      booking: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'booking-1',
            listingId,
            spaceId: 'space-1',
            startAt: new Date('2026-12-06T04:30:00.000Z'),
            endAt: new Date('2026-12-06T06:30:00.000Z'),
            bufferMin: 15,
            status: 'CONFIRMED',
          },
        ]),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      $queryRawUnsafe: jest.fn().mockResolvedValue([
        {
          id: listingId,
          title: 'Covered Parking near Koramangala 5th Block',
          parking_type: 'COVERED',
          pricing_policy: 'HOURLY',
          hourly_rate_paise: 4000n,
          daily_rate_paise: 30000n,
          weekly_rate_paise: 150000n,
          public_lat: 12.936,
          public_lng: 77.6256,
          has_ev_charging: false,
          has_cctv: true,
          has_guard: true,
          has_lighting: true,
          has_gate: true,
          is_accessible: false,
          is_indoor: true,
          dist_m: 148.6,
        },
      ]),
    };

    const container = {
      prisma: prismaMock,
      config: {
        PLATFORM_FEE_PAISE: 1500,
        PLATFORM_FEE_GST_RATE: 18,
        HOST_COMMISSION_RATE: 15,
        HOST_GST_APPLICABLE: false,
        HOST_GST_RATE: 18,
      },
      logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
      storageService: { getPublicUrl: (k: string) => k },
      getAvailabilityFacade: () => createAvailabilityFacade(container),
    } as unknown as Container;

    const searchUseCases = new SearchUseCases(container);
    const result = await searchUseCases.search({
      lat: 12.9352,
      lng: 77.6245,
      radiusM: 10000,
      start: queryStart,
      end: queryEnd,
      sort: 'distance',
      limit: 20,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.listingId).toBe(listingId);
    expect(result.items[0]!.freeSpaces).toBe(2);
  });

  it('rejects relay-style split availability where no single bay stays free for the entire window', () => {
    const listingId = '22222222-2222-4222-8222-222222222222';
    const queryStart = new Date('2026-12-06T06:00:00.000Z');
    const queryEnd = new Date('2026-12-06T08:00:00.000Z');

    const freeCount = countContinuouslyFreeSpaces({
      listingTimezone: 'UTC',
      rules: [{ id: 'r0', listingId, weekday: 0, startMin: 0, endMin: 1440 }],
      exceptions: [],
      spaces: [
        { id: 'space-1', listingId, label: 'P-101', isActive: true },
        { id: 'space-2', listingId, label: 'P-102', isActive: true },
      ],
      bookings: [
        {
          id: 'b1',
          spaceId: 'space-1',
          startAt: new Date('2026-12-06T06:00:00.000Z'),
          endAt: new Date('2026-12-06T06:45:00.000Z'),
          bufferMin: 15,
          status: 'CONFIRMED',
        },
        {
          id: 'b2',
          spaceId: 'space-2',
          startAt: new Date('2026-12-06T07:00:00.000Z'),
          endAt: new Date('2026-12-06T08:00:00.000Z'),
          bufferMin: 0,
          status: 'CONFIRMED',
        },
      ],
      queryStart,
      queryEnd,
    });

    expect(freeCount).toBe(0);
  });

  it('resolves weekday rules using the listing timezone regardless of server TZ', () => {
    // 2026-12-06T04:30:00Z is Sunday 10:00 IST, but Saturday 23:30 America/New_York!
    // A Sunday-only rule in Asia/Kolkata MUST still match 2026-12-06T04:30Z–06:30Z.
    const listingId = '33333333-3333-4333-8333-333333333333';
    const windows = resolveAvailability({
      listingTimezone: 'Asia/Kolkata',
      rules: [{ id: 'sun', listingId, weekday: 0, startMin: 360, endMin: 1320 }],
      exceptions: [],
      spaces: [{ id: 's1', listingId, label: 'P-101', isActive: true }],
      bookings: [],
      queryStart: new Date('2026-12-06T04:30:00.000Z'),
      queryEnd: new Date('2026-12-06T06:30:00.000Z'),
    });

    expect(windows).toHaveLength(1);
    expect(windows[0]!.freeSpaces).toBe(1);
  });

  it('computes contiguous free spaces across split FreeWindow segments for mocked facades', () => {
    const start = new Date('2026-12-06T06:00:00.000Z');
    const mid = new Date('2026-12-06T06:45:00.000Z');
    const end = new Date('2026-12-06T08:00:00.000Z');

    expect(
      getContiguousFreeSpaces(
        [
          { start, end: mid, freeSpaces: 2 },
          { start: mid, end, freeSpaces: 3 },
        ],
        start,
        end
      )
    ).toBe(2);

    // Gap between 06:45 and 07:00 => not contiguous
    expect(
      getContiguousFreeSpaces(
        [
          { start, end: mid, freeSpaces: 2 },
          { start: new Date('2026-12-06T07:00:00.000Z'), end, freeSpaces: 3 },
        ],
        start,
        end
      )
    ).toBe(0);
  });
});
