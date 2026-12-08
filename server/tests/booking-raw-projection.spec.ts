/**
 * Regression test verifying raw SQL queries against `bookings` never use
 * `SELECT *` or `RETURNING *`, which causes Prisma P2010 deserialization
 * failures on the `Unsupported("tstzrange")` `blocked_range` column after commit.
 */

import { BookingUseCases } from '../src/services/booking.service';
import { PrismaBookingRepository } from '../src/utils/booking.repository.impl';
import { FrozenClock } from '../src/utils/clock';

const IDS = {
  renter: '11111111-1111-4111-8111-111111111111',
  host: '22222222-2222-4222-8222-222222222222',
  vehicle: '33333333-3333-4333-8333-333333333333',
  listing: '44444444-4444-4444-8444-444444444444',
  space: '55555555-5555-4555-8555-555555555555',
  booking: '66666666-6666-4666-8666-666666666666',
};

function renderTaggedSql(strings: TemplateStringsArray | { strings?: string[]; values?: any[] }, values: any[]): string {
  const parts: string[] = [];
  const rawStrings = Array.isArray(strings) ? strings : (strings.strings ?? []);
  const rawValues = Array.isArray(strings) ? values : (strings.values ?? []);

  for (let i = 0; i < rawStrings.length; i++) {
    parts.push(rawStrings[i] ?? '');
    if (i < rawValues.length) {
      const val = rawValues[i];
      if (val && typeof val === 'object' && Array.isArray(val.strings)) {
        parts.push(renderTaggedSql(val, []));
      } else {
        parts.push(String(val));
      }
    }
  }
  return parts.join('');
}

function createTstzrangeGuard(onValidQuery: (sql: string) => any) {
  const observedSql: string[] = [];

  const handler = jest.fn(async (strings: any, ...values: any[]) => {
    const sql = renderTaggedSql(strings, values);
    observedSql.push(sql);

    if (/\bRETURNING\s+\*/i.test(sql) || /\bSELECT\s+\*/i.test(sql)) {
      const err: any = new Error(
        "Failed to deserialize column of type 'tstzrange'. If you're using $queryRaw and this column is explicitly marked as Unsupported in your Prisma schema, try casting this column to any supported Prisma type such as String."
      );
      err.code = 'P2010';
      err.meta = { code: 'N/A' };
      throw err;
    }

    return onValidQuery(sql);
  });

  return { handler, observedSql };
}

describe('Bookings raw SQL tstzrange safety', () => {
  it('createBooking, confirmBooking, and cancelBooking project explicit scalar columns instead of RETURNING *', async () => {
    const now = new Date('2026-12-06T10:00:00.000Z');
    const startAt = new Date('2026-12-06T12:00:00.000Z');
    const endAt = new Date('2026-12-06T14:00:00.000Z');
    const clock = new FrozenClock(now);

    const listingRow = {
      id: IDS.listing,
      hostId: IDS.host,
      title: 'Covered Bay',
      status: 'ACTIVE',
      pricingPolicy: 'HOURLY',
      hourlyRatePaise: BigInt(10000),
      dailyRatePaise: BigInt(60000),
      weeklyRatePaise: null,
      hostGstApplicable: false,
      allowedVehicleClasses: ['HATCHBACK', 'SEDAN'],
      maxHeightCm: 200,
      maxWidthCm: 210,
      maxLengthCm: 480,
      minDurationMin: 60,
      maxDurationMin: 1440,
      advanceLimitDays: 30,
      minNoticeMin: 15,
      bufferMin: 15,
      timezone: 'Asia/Kolkata',
      spaces: [{ id: IDS.space, listingId: IDS.listing, label: 'Bay 1', isActive: true }],
      availabilityRules: [{ id: 'rule-1', listingId: IDS.listing, dayOfWeek: 0, startMin: 0, endMin: 1440 }],
      availabilityExceptions: [],
    };

    let storedRow: any = null;
    const guard = createTstzrangeGuard((sql) => {
      if (/\bINSERT\s+INTO\s+bookings\b/i.test(sql)) {
        storedRow = {
          id: IDS.booking,
          code: 'PS-SAFE01',
          listing_id: IDS.listing,
          space_id: IDS.space,
          renter_id: IDS.renter,
          vehicle_id: IDS.vehicle,
          start_at: startAt,
          end_at: endAt,
          buffer_min: 15,
          blocked_start: startAt,
          blocked_end: new Date(endAt.getTime() + 15 * 60000),
          status: 'PENDING_PAYMENT',
          hold_expires_at: new Date(now.getTime() + 10 * 60000),
          price_snapshot: { totalPaise: 23600 },
          total_paise: BigInt(23600),
          host_payout_paise: BigInt(16000),
          cancellation_policy_snapshot: { type: 'PLATFORM' },
          cancelled_at: null,
          cancel_reason: null,
          qr_secret: Buffer.from('secret'),
          version: 0,
          created_at: now,
          updated_at: now,
        };
        return [{ ...storedRow }];
      }

      if (/\bUPDATE\s+bookings\b/i.test(sql)) {
        if (/CONFIRMED/.test(sql)) {
          storedRow.status = 'CONFIRMED';
          storedRow.hold_expires_at = null;
        } else if (/CANCELLED_BY_RENTER/.test(sql)) {
          storedRow.status = 'CANCELLED_BY_RENTER';
          storedRow.cancelled_at = now;
        }
        storedRow.version += 1;
        return [{ ...storedRow }];
      }

      return [];
    });

    const prisma: any = {
      $queryRaw: guard.handler,
      idempotencyKey: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
        upsert: jest.fn().mockResolvedValue({}),
      },
      listing: {
        findUnique: jest.fn().mockResolvedValue(listingRow),
      },
      vehicle: {
        findFirst: jest.fn().mockResolvedValue({
          id: IDS.vehicle,
          ownerId: IDS.renter,
          class: 'SEDAN',
          heightCm: 150,
          widthCm: 180,
          lengthCm: 440,
          verifiedAt: now,
          deletedAt: null,
        }),
      },
      booking: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn().mockImplementation(async () => ({
          id: storedRow.id,
          code: storedRow.code,
          listingId: storedRow.listing_id,
          spaceId: storedRow.space_id,
          renterId: storedRow.renter_id,
          vehicleId: storedRow.vehicle_id,
          startAt: storedRow.start_at,
          endAt: storedRow.end_at,
          bufferMin: storedRow.buffer_min,
          status: storedRow.status,
          holdExpiresAt: storedRow.hold_expires_at,
          priceSnapshot: storedRow.price_snapshot,
          totalPaise: storedRow.total_paise,
          hostPayoutPaise: storedRow.host_payout_paise,
          cancellationPolicySnapshot: storedRow.cancellation_policy_snapshot,
          cancelledAt: storedRow.cancelled_at,
          cancelReason: storedRow.cancel_reason,
          version: storedRow.version,
          createdAt: storedRow.created_at,
          updatedAt: storedRow.updated_at,
          listing: listingRow,
          payments: [],
        })),
      },
      bookingEvent: {
        create: jest.fn().mockImplementation(async ({ data }) => ({ id: 1, ...data, createdAt: now })),
      },
      outboxEvent: {
        create: jest.fn().mockResolvedValue({}),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: IDS.renter, phoneE164: '+919999999999' }),
      },
    };

    const container: any = {
      prisma,
      clock,
      config: { HOLD_MINUTES: 10, ADMIN_PHONES: '' },
      logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
      getCapabilityFacade: () => ({
        canBook: jest.fn().mockResolvedValue({
          allowed: true,
          maxBookingValuePaise: 500000,
          maxActiveBookings: 5,
        }),
      }),
      getAvailabilityFacade: () => ({
        getAvailability: jest.fn().mockResolvedValue([
          {
            start: new Date('2026-12-06T00:00:00.000Z'),
            end: new Date('2026-12-07T00:00:00.000Z'),
            freeSpaces: 1,
          },
        ]),
      }),
      getPricingFacade: () => ({
        getQuote: jest.fn().mockResolvedValue({
          quoteId: 'q_test',
          priceBreakdown: { totalPaise: 23600 },
          totalPaise: 23600,
          hostPayoutPaise: 16000,
        }),
        previewRefund: jest.fn().mockResolvedValue({
          refundPaise: 23600,
          feeRefunded: true,
          refundPercent: 100,
        }),
      }),
    };

    const useCases = new BookingUseCases(container);

    const created = await useCases.createBooking({
      renterId: IDS.renter,
      listingId: IDS.listing,
      vehicleId: IDS.vehicle,
      startAt,
      endAt,
      idempotencyKey: 'idem-tstzrange-1',
    });
    expect(created.booking.status).toBe('PENDING_PAYMENT');
    expect(created.booking.blockedRange.end).toEqual(new Date(endAt.getTime() + 15 * 60000));

    const confirmed = await useCases.confirmBooking(IDS.booking, 'pay_1');
    expect(confirmed.status).toBe('CONFIRMED');

    const cancelled = await useCases.cancelBooking({
      bookingId: IDS.booking,
      actorId: IDS.renter,
      actorType: 'RENTER',
      reason: 'Changed plans',
    });
    expect(cancelled.status).toBe('CANCELLED_BY_RENTER');

    expect(guard.observedSql.some((sql) => /\bRETURNING\s+\*/i.test(sql))).toBe(false);
  });

  it('PrismaBookingRepository never issues RETURNING * or SELECT * against bookings', async () => {
    const now = new Date('2026-12-06T10:00:00.000Z');
    const startAt = new Date('2026-12-06T12:00:00.000Z');
    const endAt = new Date('2026-12-06T13:00:00.000Z');

    const baseRow = {
      id: IDS.booking,
      code: 'PS-REPO1',
      listing_id: IDS.listing,
      space_id: IDS.space,
      renter_id: IDS.renter,
      vehicle_id: IDS.vehicle,
      start_at: startAt,
      end_at: endAt,
      buffer_min: 0,
      blocked_start: startAt,
      blocked_end: endAt,
      status: 'PENDING_PAYMENT',
      hold_expires_at: new Date(now.getTime() + 600000),
      price_snapshot: {},
      total_paise: BigInt(10000),
      host_payout_paise: BigInt(8000),
      cancellation_policy_snapshot: {},
      cancelled_at: null,
      cancel_reason: null,
      qr_secret: Buffer.from('qr'),
      version: 1,
      created_at: now,
      updated_at: now,
    };

    const guard = createTstzrangeGuard((sql) => {
      if (/\bSELECT\s+id\s+FROM\s+bookings\b/i.test(sql)) {
        return [];
      }
      return [{ ...baseRow }];
    });

    const prisma: any = {
      $queryRaw: guard.handler,
      $transaction: jest.fn(async (cb: any) => cb({ $queryRaw: guard.handler })),
    };

    const repo = new PrismaBookingRepository(prisma);
    const input = {
      id: IDS.booking,
      code: 'PS-REPO1',
      listingId: IDS.listing,
      spaceId: IDS.space,
      renterId: IDS.renter,
      vehicleId: IDS.vehicle,
      startAt,
      endAt,
      bufferMin: 0,
      blockedRange: { start: startAt, end: endAt },
      holdExpiresAt: new Date(now.getTime() + 600000),
      priceSnapshot: {},
      totalPaise: 10000,
      hostPayoutPaise: 8000,
      cancellationPolicySnapshot: {},
      qrSecret: Buffer.from('qr'),
    };

    await repo.createBooking(input);
    await repo.createBookingWithRetry(input);
    await repo.findOverlapping(IDS.space, { start: startAt, end: endAt }, IDS.booking);
    await repo.findConflictingBookings(IDS.space, { start: startAt, end: endAt }, ['CONFIRMED']);

    expect(guard.observedSql.some((sql) => /\bRETURNING\s+\*/i.test(sql) || /\bSELECT\s+\*/i.test(sql))).toBe(false);
  });
});
