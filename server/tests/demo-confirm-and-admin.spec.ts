/**
 * Task 4 Tests:
 * - demoConfirmPayment (success + LedgerEntry + 23P01 auto-refund)
 * - Payments routes auth/ownership & public raw-Buffer webhook
 * - AdminFacade listing moderation & admin endpoints
 */

import express from 'express';
import { createHmac } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Duplex } from 'node:stream';
import type { Container } from '../src/config/container';
import { config as testConfig } from '../src/config/env';
import { FrozenClock } from '../src/utils/clock';
import { errorMiddleware } from '../src/middleware/error.middleware';
import { jsonBigIntReplacer } from '../src/utils/serialization';
import { registerRoutes } from '../src/routes/index';
import { createPaymentsFacade } from '../src/services/payments.service';
import { createBookingFacade } from '../src/services/booking.service';
import { createPayoutsFacade } from '../src/services/payouts.service';
import { createDisputesFacade } from '../src/services/disputes.service';
import { createNotificationsFacade } from '../src/services/notifications.service';
import { createMapsFacade } from '../src/services/maps.service';
import { MapsUseCases } from '../src/services/maps.service';
import { createAdminFacade } from '../src/services/admin.service';

const IDS = {
  renter: '11111111-1111-4111-8111-111111111111',
  otherUser: '22222222-2222-4222-8222-222222222222',
  host: '33333333-3333-4333-8333-333333333333',
  admin: '44444444-4444-4444-8444-444444444444',
  listing: '55555555-5555-4555-8555-555555555555',
  space: '66666666-6666-4666-8666-666666666666',
  vehicle: '77777777-7777-4777-8777-777777777777',
  booking: '88888888-8888-4888-8888-888888888888',
  payment: '99999999-9999-4999-8999-999999999999',
};

class MockSocket extends Duplex {
  public remoteAddress = '127.0.0.1';
  override _read() {}
  override _write(_chunk: any, _encoding: BufferEncoding, callback: (err?: Error | null) => void) {
    callback();
  }
}

async function dispatchRequest(
  app: express.Express,
  options: { method: string; url: string; headers?: Record<string, string>; body?: unknown; rawBody?: Buffer }
): Promise<{ status: number; body: any }> {
  const socket = new MockSocket();
  const req = new IncomingMessage(socket as any);
  req.method = options.method.toUpperCase();
  req.url = options.url;

  const normalizedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(options.headers || {})) {
    normalizedHeaders[k.toLowerCase()] = v;
  }

  const payloadBuffer = options.rawBody
    ? options.rawBody
    : options.body !== undefined
      ? Buffer.from(JSON.stringify(options.body), 'utf8')
      : null;

  if (payloadBuffer !== null) {
    normalizedHeaders['content-type'] = normalizedHeaders['content-type'] || 'application/json';
    normalizedHeaders['content-length'] = String(payloadBuffer.byteLength);
  }
  req.headers = normalizedHeaders;

  const res = new ServerResponse(req);
  res.assignSocket(socket as any);

  const chunks: Buffer[] = [];
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  res.write = ((chunk: any, ...args: any[]) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    return origWrite(chunk, ...args);
  }) as any;

  return new Promise((resolve, reject) => {
    res.end = ((chunk?: any, ...args: any[]) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      const result = origEnd(chunk, ...args);
      const text = Buffer.concat(chunks).toString('utf-8');
      let parsed: any = text;
      try {
        parsed = text ? JSON.parse(text) : undefined;
      } catch {
        // raw string
      }
      resolve({ status: res.statusCode, body: parsed });
      return result;
    }) as any;

    app(req as any, res as any, (err?: any) => {
      if (err) reject(err);
    });

    if (payloadBuffer !== null) {
      req.push(payloadBuffer);
    }
    req.push(null);
  });
}

function createHarness(configOverrides: Record<string, unknown> = {}) {
  const clock = new FrozenClock(new Date('2026-03-01T10:00:00.000Z'));

  const prisma: any = {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    listing: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    listingDocument: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    booking: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      groupBy: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    bookingEvent: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
    payment: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      aggregate: jest.fn(),
    },
    refund: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      aggregate: jest.fn(),
    },
    payout: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      aggregate: jest.fn(),
    },
    hostProfile: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    dispute: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
    },
    notification: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
    },
    deviceToken: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
    ledgerEntry: {
      create: jest.fn(),
      createMany: jest.fn(),
    },
    webhookEvent: {
      create: jest.fn(),
      update: jest.fn(),
    },
    outboxEvent: {
      create: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(async (arg: any) => {
      if (typeof arg === 'function') {
        return arg(prisma);
      }
      return Promise.all(arg);
    }),
  };

  const redis: any = {
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(true),
    zremrangebyscore: jest.fn().mockResolvedValue(0),
    zcard: jest.fn().mockResolvedValue(0),
    zadd: jest.fn().mockResolvedValue(1),
    zrem: jest.fn().mockResolvedValue(1),
    ttl: jest.fn().mockResolvedValue(60),
    multi: jest.fn(() => ({
      zremrangebyscore: jest.fn().mockReturnThis(),
      zcard: jest.fn().mockReturnThis(),
      zadd: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        [null, 0],
        [null, 0],
        [null, 1],
        [null, true],
      ]),
    })),
  };

  const logger: any = {
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    fatal: jest.fn(),
    trace: jest.fn(),
  };

  const queues: any = {
    booking: { add: jest.fn().mockResolvedValue({}) },
    payments: { add: jest.fn().mockResolvedValue({}) },
    payouts: { add: jest.fn().mockResolvedValue({}) },
    notifications: { add: jest.fn().mockResolvedValue({}) },
  };

  const storageService: any = {
    getPublicUrl: (key: string) => (key.startsWith('http') ? key : `/uploads/${key}`),
  };

  const container: Container = {
    prisma,
    redis,
    queues,
    logger,
    clock: clock as any,
    storageService,
    bookingRepo: null,
    config: {
      NODE_ENV: 'test',
      PORT: 3000,
      LOG_LEVEL: 'error',
      DATABASE_URL: 'postgresql://test',
      REDIS_URL: 'redis://test',
      JWT_PRIVATE_KEY_PATH: testConfig.JWT_PRIVATE_KEY_PATH,
      JWT_PUBLIC_KEY_PATH: testConfig.JWT_PUBLIC_KEY_PATH,
      JWT_ACCESS_TTL_SEC: 900,
      REFRESH_TTL_DAYS: 30,
      OTP_HMAC_SECRET: 'test-secret-key-for-testing-only-32chars!!',
      HOLD_MINUTES: 10,
      RAZORPAY_KEY_ID: 'rzp_test_demo',
      RAZORPAY_KEY_SECRET: 'secret',
      RAZORPAY_WEBHOOK_SECRET: 'whsec_test',
      ALLOW_DEMO_PAYMENTS: true,
      ALLOW_DEMO_VERIFICATION: true,
      ADMIN_PHONES: '+917777777777',
      ENABLE_IN_PROCESS_JOBS: false,
      SMS_PROVIDER: 'console',
      EMAIL_SMTP_URL: 'smtp://localhost:1025',
      EXPO_PUSH_ENABLED: false,
      KYC_PROVIDER: 'mock',
      MAPS_PROVIDER: 'mock',
      HOST_GST_APPLICABLE: false,
      ...configOverrides,
    } as any,
    getIdentityFacade: () => ({} as any),
    getVerificationFacade: () => ({} as any),
    getListingsFacade: () => ({} as any),
    getAvailabilityFacade: () => ({} as any),
    getPricingFacade: () => ({} as any),
    getBookingFacade: () => bookingFacade,
    getPaymentsFacade: () => paymentsFacade,
    getPayoutsFacade: () => payoutsFacade,
    getSearchFacade: () => ({} as any),
    getMapsFacade: () => mapsFacade,
    getNotificationsFacade: () => notificationsFacade,
    getMediaFacade: () => ({} as any),
    getDisputesFacade: () => disputesFacade,
    getAdminFacade: () => adminFacade,
    getCapabilityFacade: () => ({} as any),
    getObservabilityFacade: () => ({} as any),
  };

  const bookingFacade = createBookingFacade(container);
  const paymentsFacade = createPaymentsFacade(container);
  const payoutsFacade = createPayoutsFacade(container);
  const disputesFacade = createDisputesFacade(container);
  const notificationsFacade = createNotificationsFacade(container);
  const mapsFacade = createMapsFacade(container);
  const adminFacade = createAdminFacade(container);

  return {
    container,
    prisma,
    clock,
    bookingFacade,
    paymentsFacade,
    payoutsFacade,
    disputesFacade,
    notificationsFacade,
    mapsFacade,
    adminFacade,
  };
}

function buildApp(container: Container) {
  const app = express();
  app.set('json replacer', jsonBigIntReplacer);
  app.use('/v1/payments/webhook/razorpay', express.raw({ type: 'application/json' }));
  app.use(express.json({ limit: '5mb' }));
  const apiRouter = express.Router();
  registerRoutes(apiRouter, container);
  app.use('/v1', apiRouter);
  app.use(errorMiddleware(container.logger as any));
  return app;
}

describe('Task 4: Payments Demo Confirm, 23P01 Auto-Refund, and Admin Moderation', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('demoConfirmPayment transitions PENDING_PAYMENT booking + CREATED payment to CONFIRMED + CAPTURED and inserts balanced LedgerEntry records', async () => {
    const { prisma, clock, paymentsFacade } = createHarness({ ALLOW_DEMO_PAYMENTS: true });

    const bookingRow: any = {
      id: IDS.booking,
      code: 'PS-DEMO01',
      listingId: IDS.listing,
      spaceId: IDS.space,
      renterId: IDS.renter,
      vehicleId: IDS.vehicle,
      startAt: new Date('2026-03-02T04:30:00.000Z'),
      endAt: new Date('2026-03-02T06:30:00.000Z'),
      bufferMin: 15,
      status: 'PENDING_PAYMENT',
      holdExpiresAt: new Date('2026-03-01T10:10:00.000Z'),
      priceSnapshot: {
        baseMinor: 8000,
        serviceFeeMinor: 1770,
        gstMinor: 270,
        discountMinor: 0,
        totalMinor: 9770,
        lines: [
          { name: 'Parking', amountMinor: 8000, type: 'BASE' },
          { name: 'Platform Fee', amountMinor: 1500, type: 'FEE' },
          { name: 'GST on Platform Fee', amountMinor: 270, type: 'GST' },
        ],
        strategy: 'HOURLY',
        version: 1,
      },
      totalPaise: 9770n,
      hostPayoutPaise: 6230n,
      cancellationPolicySnapshot: {
        type: 'PLATFORM',
        refundBeforeStartHours: 24,
        refundPercent: 100,
        feeRefundable: true,
      },
      cancelledAt: null,
      cancelReason: null,
      qrSecret: Buffer.from('secret'),
      version: 0,
      createdAt: clock.now(),
      updatedAt: clock.now(),
      listing: { id: IDS.listing, hostId: IDS.host, entryInstructions: 'Gate #1', location: { type: 'Point', coordinates: [77.6, 12.9] } },
      space: { id: IDS.space, listingId: IDS.listing, label: 'P-1', isActive: true },
      renter: { id: IDS.renter, fullName: 'Renter', phoneE164: '+919999999999', email: 'r@example.com' },
      vehicle: { id: IDS.vehicle, registrationNo: 'KA01AB1234', class: 'HATCHBACK' },
      payments: [],
    };

    const paymentRow: any = {
      id: IDS.payment,
      bookingId: IDS.booking,
      provider: 'RAZORPAY',
      providerOrderId: 'order_demo_123',
      providerPaymentId: null,
      amountPaise: 9770n,
      currency: 'INR',
      status: 'CREATED',
      method: null,
      failureCode: null,
      capturedAt: null,
      createdAt: clock.now(),
      updatedAt: clock.now(),
    };
    bookingRow.payments = [paymentRow];

    const ledgerEntries: any[] = [];

    prisma.booking.findUnique.mockImplementation(async () => ({ ...bookingRow, payments: [{ ...paymentRow }] }));
    prisma.payment.findUnique.mockImplementation(async () => ({ ...paymentRow, booking: { ...bookingRow } }));
    prisma.payment.findFirst.mockImplementation(async () => ({ ...paymentRow }));
    prisma.payment.update.mockImplementation(async ({ data }: any) => {
      Object.assign(paymentRow, data);
      return { ...paymentRow };
    });
    prisma.ledgerEntry.create.mockImplementation(async ({ data }: any) => {
      const entry = { id: BigInt(ledgerEntries.length + 1), ...data, createdAt: clock.now() };
      ledgerEntries.push(entry);
      return entry;
    });
    prisma.outboxEvent.create.mockResolvedValue({ id: 1n });
    prisma.bookingEvent.create.mockResolvedValue({
      id: 1n,
      bookingId: IDS.booking,
      fromStatus: 'PENDING_PAYMENT',
      toStatus: 'CONFIRMED',
      actorType: 'PAYMENT_GATEWAY',
      actorId: 'pay_demo',
      reason: 'Payment captured',
      meta: null,
      createdAt: clock.now(),
    });
    prisma.$queryRaw.mockImplementation(async () => {
      bookingRow.status = 'CONFIRMED';
      bookingRow.holdExpiresAt = null;
      bookingRow.version += 1;
      return [{ ...bookingRow }];
    });

    const result = await paymentsFacade.demoConfirmPayment({
      bookingId: IDS.booking,
      userId: IDS.renter,
    });

    expect(result.outcome).toBe('captured');
    expect(result.refunded).toBe(false);
    expect(paymentRow.status).toBe('CAPTURED');
    expect(bookingRow.status).toBe('CONFIRMED');

    expect(ledgerEntries.length).toBeGreaterThanOrEqual(3);
    const ledgerSum = ledgerEntries.reduce((sum, e) => sum + Number(e.amountPaise), 0);
    expect(ledgerSum).toBe(0);
    expect(ledgerEntries.map((e) => e.account)).toEqual(
      expect.arrayContaining(['RENTER_PAYMENT', 'PLATFORM_FEE', 'GST_PAYABLE', 'HOST_PAYABLE'])
    );
  });

  it('creates an AUTO_LATE_PAYMENT Refund instead of throwing 500 when EXPIRED booking hits 23P01 exclusion conflict on revival', async () => {
    const { prisma, clock, paymentsFacade } = createHarness({ ALLOW_DEMO_PAYMENTS: true });

    const expiredBooking: any = {
      id: IDS.booking,
      code: 'PS-EXP01',
      listingId: IDS.listing,
      spaceId: IDS.space,
      renterId: IDS.renter,
      vehicleId: IDS.vehicle,
      startAt: new Date('2026-03-02T04:30:00.000Z'),
      endAt: new Date('2026-03-02T06:30:00.000Z'),
      bufferMin: 15,
      status: 'EXPIRED',
      holdExpiresAt: null,
      priceSnapshot: {
        baseMinor: 8000,
        serviceFeeMinor: 1770,
        gstMinor: 270,
        discountMinor: 0,
        totalMinor: 9770,
        lines: [],
        strategy: 'HOURLY',
        version: 1,
      },
      totalPaise: 9770n,
      hostPayoutPaise: 6230n,
      cancellationPolicySnapshot: {
        type: 'PLATFORM',
        refundBeforeStartHours: 24,
        refundPercent: 100,
        feeRefundable: true,
      },
      cancelledAt: null,
      cancelReason: null,
      qrSecret: Buffer.from('secret'),
      version: 1,
      createdAt: clock.now(),
      updatedAt: clock.now(),
      listing: { id: IDS.listing, hostId: IDS.host },
      space: { id: IDS.space, listingId: IDS.listing, label: 'P-1', isActive: true },
      renter: { id: IDS.renter, fullName: 'Renter', phoneE164: '+919999999999', email: 'r@example.com' },
      vehicle: { id: IDS.vehicle, registrationNo: 'KA01AB1234', class: 'HATCHBACK' },
      payments: [],
    };

    const paymentRow: any = {
      id: IDS.payment,
      bookingId: IDS.booking,
      provider: 'RAZORPAY',
      providerOrderId: 'order_demo_exp',
      providerPaymentId: null,
      amountPaise: 9770n,
      currency: 'INR',
      status: 'CREATED',
      method: null,
      failureCode: null,
      capturedAt: null,
      createdAt: clock.now(),
      updatedAt: clock.now(),
    };
    expiredBooking.payments = [paymentRow];

    const createdRefunds: any[] = [];
    const ledgerEntries: any[] = [];

    prisma.booking.findUnique.mockImplementation(async () => ({ ...expiredBooking, payments: [{ ...paymentRow }] }));
    prisma.payment.findUnique.mockImplementation(async () => ({ ...paymentRow, booking: { ...expiredBooking } }));
    prisma.payment.findFirst.mockImplementation(async () => ({ ...paymentRow }));
    prisma.payment.update.mockImplementation(async ({ data }: any) => {
      Object.assign(paymentRow, data);
      return { ...paymentRow };
    });
    prisma.refund.create.mockImplementation(async ({ data }: any) => {
      const rec = { ...data, createdAt: clock.now() };
      createdRefunds.push(rec);
      return rec;
    });
    prisma.refund.update.mockImplementation(async ({ where, data }: any) => {
      const found = createdRefunds.find((r) => r.id === where.id);
      if (found) Object.assign(found, data);
      return found;
    });
    prisma.refund.aggregate.mockImplementation(async ({ where }: any) => {
      const statuses = Array.isArray(where?.status?.in)
        ? where.status.in
        : where?.status
          ? [where.status]
          : null;
      const total = createdRefunds
        .filter((r) => (!where?.paymentId || r.paymentId === where.paymentId) && (!statuses || statuses.includes(r.status)))
        .reduce((sum, r) => sum + BigInt(r.amountPaise), 0n);
      return { _sum: { amountPaise: total } };
    });
    prisma.ledgerEntry.create.mockImplementation(async ({ data }: any) => {
      ledgerEntries.push(data);
      return { id: BigInt(ledgerEntries.length), ...data };
    });
    prisma.outboxEvent.create.mockResolvedValue({ id: 1n });

    // Simulate PostgreSQL 23P01 exclusion constraint violation when trying to revive expired booking
    const exclusionErr: any = new Error('conflicting key value violates exclusion constraint "bookings_no_overlap"');
    exclusionErr.code = '23P01';
    prisma.$queryRaw.mockRejectedValue(exclusionErr);

    const result = await paymentsFacade.demoConfirmPayment({
      bookingId: IDS.booking,
      userId: IDS.renter,
    });

    expect(result.outcome).toBe('refunded');
    expect(result.refunded).toBe(true);
    expect(createdRefunds).toHaveLength(1);
    expect(createdRefunds[0]).toMatchObject({
      bookingId: IDS.booking,
      paymentId: IDS.payment,
      status: 'PROCESSED',
    });
    expect(Number(createdRefunds[0].amountPaise)).toBe(9770);
    expect(result.refund).toBeDefined();
    expect(paymentRow.status).toBe('REFUNDED');
  });

  it('AdminFacade.reviewListing approves (ACTIVE) or rejects (REJECTED) a PENDING_REVIEW listing and records an AuditLog entry', async () => {
    const { prisma, clock, adminFacade } = createHarness();
    const auditLogs: any[] = [];

    const listings: Record<string, any> = {
      [IDS.listing]: {
        id: IDS.listing,
        hostId: IDS.host,
        title: 'Koramangala Bay',
        status: 'PENDING_REVIEW',
        hourlyRatePaise: 4000n,
        dailyRatePaise: null,
        weeklyRatePaise: null,
        createdAt: clock.now(),
        updatedAt: clock.now(),
      },
    };

    prisma.listing.findUnique.mockImplementation(async ({ where }: any) => listings[where.id] ?? null);
    prisma.listing.update.mockImplementation(async ({ where, data }: any) => {
      Object.assign(listings[where.id], data, { updatedAt: clock.now() });
      return { ...listings[where.id] };
    });
    prisma.auditLog.create.mockImplementation(async ({ data }: any) => {
      const entry = { id: BigInt(auditLogs.length + 1), ...data, createdAt: clock.now() };
      auditLogs.push(entry);
      return entry;
    });

    const approved = await adminFacade.reviewListing({
      listingId: IDS.listing,
      adminId: IDS.admin,
      decision: 'APPROVE',
      reason: 'Photos and documents verified',
    });

    expect(approved.status).toBe('ACTIVE');
    expect(typeof approved.hourlyRatePaise).toBe('number');
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0]).toMatchObject({
      actorId: IDS.admin,
      actorType: 'ADMIN',
      action: 'LISTING_APPROVED',
      entity: 'listing',
      entityId: IDS.listing,
    });

    // Reset back to PENDING_REVIEW and test rejection
    listings[IDS.listing].status = 'PENDING_REVIEW';
    const rejected = await adminFacade.reviewListing({
      listingId: IDS.listing,
      adminId: IDS.admin,
      decision: 'REJECT',
      reason: 'Blurry entrance photo',
    });

    expect(rejected.status).toBe('REJECTED');
    expect(auditLogs).toHaveLength(2);
    expect(auditLogs[1]).toMatchObject({
      actorId: IDS.admin,
      action: 'LISTING_REJECTED',
      entity: 'listing',
      entityId: IDS.listing,
      meta: expect.objectContaining({ reason: 'Blurry entrance photo', newStatus: 'REJECTED' }),
    });
  });

  it('enforces auth/ownership on /payments/order and /demo-confirm, leaves /webhook/razorpay public with raw Buffer HMAC, and protects /admin/*', async () => {
    const { container, prisma, clock } = createHarness({ ALLOW_DEMO_PAYMENTS: true });
    const app = buildApp(container);
    const jose = await import('jose');

    const bookingRow = {
      id: IDS.booking,
      code: 'PS-HTTP01',
      renterId: IDS.renter,
      status: 'PENDING_PAYMENT',
      totalPaise: 5000n,
      hostPayoutPaise: 4000n,
      holdExpiresAt: new Date('2026-03-01T10:10:00.000Z'),
      priceSnapshot: { baseMinor: 4000, serviceFeeMinor: 1000, gstMinor: 0, totalMinor: 5000, lines: [] },
      listing: { id: IDS.listing, hostId: IDS.host },
    };
    prisma.booking.findUnique.mockResolvedValue(bookingRow);
    prisma.payment.findFirst.mockResolvedValue(null);
    prisma.payment.create.mockImplementation(async ({ data }: any) => ({ ...data, createdAt: clock.now() }));
    prisma.webhookEvent.create.mockResolvedValue({ id: 'whe-1', signatureValid: true });
    prisma.webhookEvent.update.mockResolvedValue({ id: 'whe-1' });
    prisma.payment.findUnique.mockResolvedValue(null);

    // 1. Public webhook works without Authorization header using raw Buffer HMAC
    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      event_id: 'evt_raw_1',
      payload: { payment: { entity: { id: 'pay_1', order_id: 'order_missing', amount: 5000, method: 'upi' } } },
    });
    const sig = createHmac('sha256', 'whsec_test').update(webhookBody).digest('hex');

    const webhookRes = await dispatchRequest(app, {
      method: 'POST',
      url: '/v1/payments/webhook/razorpay',
      headers: { 'x-razorpay-signature': sig, 'content-type': 'application/json' },
      rawBody: Buffer.from(webhookBody, 'utf8'),
    });
    expect(webhookRes.status).toBe(200);
    expect(webhookRes.body).toEqual({ received: true });
    expect(prisma.webhookEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ signatureValid: true, eventId: 'evt_raw_1' }),
      })
    );

    // 2. Non-owner cannot call /payments/order or /payments/demo-confirm
    (jose.jwtVerify as jest.Mock).mockResolvedValue({
      payload: { sub: IDS.otherUser, sid: 's1', capabilities: ['booking'] },
    });

    const otherOrderRes = await dispatchRequest(app, {
      method: 'POST',
      url: '/v1/payments/order',
      headers: { Authorization: 'Bearer token' },
      body: { bookingId: IDS.booking },
    });
    expect(otherOrderRes.status).toBe(403);

    const otherDemoRes = await dispatchRequest(app, {
      method: 'POST',
      url: '/v1/payments/demo-confirm',
      headers: { Authorization: 'Bearer token' },
      body: { bookingId: IDS.booking },
    });
    expect(otherDemoRes.status).toBe(403);

    // 3. Non-admin cannot access /v1/admin/overview or /v1/payments/refund
    const nonAdminOverviewRes = await dispatchRequest(app, {
      method: 'GET',
      url: '/v1/admin/overview',
      headers: { Authorization: 'Bearer token' },
    });
    expect(nonAdminOverviewRes.status).toBe(403);

    const nonAdminRefundRes = await dispatchRequest(app, {
      method: 'POST',
      url: '/v1/payments/refund',
      headers: { Authorization: 'Bearer token' },
      body: {
        bookingId: IDS.booking,
        paymentId: IDS.payment,
        amountPaise: 5000,
        reason: 'Test refund',
        type: 'ADMIN',
      },
    });
    expect(nonAdminRefundRes.status).toBe(403);

    // 4. Admin can access /v1/admin/overview
    (jose.jwtVerify as jest.Mock).mockResolvedValue({
      payload: { sub: IDS.admin, sid: 's2', capabilities: ['booking', 'admin'] },
    });
    prisma.user.count.mockResolvedValue(10);
    prisma.listing.count.mockResolvedValueOnce(6).mockResolvedValueOnce(2).mockResolvedValueOnce(8);
    prisma.booking.groupBy.mockResolvedValue([{ status: 'CONFIRMED', _count: { status: 4 } }]);
    prisma.dispute.count.mockResolvedValue(1);
    prisma.payment.aggregate.mockResolvedValue({ _sum: { amountPaise: 45000n } });
    prisma.payout.aggregate.mockResolvedValue({ _sum: { amountPaise: 32000n } });

    const adminOverviewRes = await dispatchRequest(app, {
      method: 'GET',
      url: '/v1/admin/overview',
      headers: { Authorization: 'Bearer token' },
    });
    expect(adminOverviewRes.status).toBe(200);
    expect(adminOverviewRes.body).toMatchObject({
      users: { total: 10 },
      disputes: { open: 1 },
      revenue: {
        totalCapturedRevenuePaise: 45000,
        totalHostPayoutsPaise: 32000,
      },
    });
  });

  it('rejects demoConfirmPayment with 403 when ALLOW_DEMO_PAYMENTS=false and supports outcome=failed', async () => {
    const disabled = createHarness({ ALLOW_DEMO_PAYMENTS: false });
    await expect(
      disabled.paymentsFacade.demoConfirmPayment({ bookingId: IDS.booking, userId: IDS.renter })
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const enabled = createHarness({ ALLOW_DEMO_PAYMENTS: true });
    const paymentRow: any = {
      id: IDS.payment,
      bookingId: IDS.booking,
      provider: 'RAZORPAY',
      providerOrderId: 'order_demo_fail',
      providerPaymentId: null,
      amountPaise: 5000n,
      currency: 'INR',
      status: 'CREATED',
      method: null,
      failureCode: null,
      capturedAt: null,
      createdAt: enabled.clock.now(),
      updatedAt: enabled.clock.now(),
    };
    const bookingRow: any = {
      id: IDS.booking,
      code: 'PS-FAIL01',
      listingId: IDS.listing,
      spaceId: IDS.space,
      renterId: IDS.renter,
      vehicleId: IDS.vehicle,
      startAt: new Date('2026-03-02T04:30:00.000Z'),
      endAt: new Date('2026-03-02T06:30:00.000Z'),
      bufferMin: 0,
      status: 'PENDING_PAYMENT',
      holdExpiresAt: new Date('2026-03-01T10:10:00.000Z'),
      priceSnapshot: { baseMinor: 5000, serviceFeeMinor: 0, gstMinor: 0, totalMinor: 5000, lines: [] },
      totalPaise: 5000n,
      hostPayoutPaise: 4500n,
      cancellationPolicySnapshot: { type: 'PLATFORM', refundBeforeStartHours: 24, refundPercent: 100, feeRefundable: true },
      version: 0,
      createdAt: enabled.clock.now(),
      updatedAt: enabled.clock.now(),
      payments: [paymentRow],
    };
    enabled.prisma.booking.findUnique.mockResolvedValue(bookingRow);
    enabled.prisma.payment.findFirst.mockResolvedValue(paymentRow);
    enabled.prisma.payment.update.mockImplementation(async ({ data }: any) => {
      Object.assign(paymentRow, data);
      return { ...paymentRow };
    });
    enabled.prisma.outboxEvent.create.mockResolvedValue({ id: 1n });

    const res = await enabled.paymentsFacade.demoConfirmPayment({
      bookingId: IDS.booking,
      userId: IDS.renter,
      outcome: 'failed',
    });
    expect(res.outcome).toBe('failed');
    expect(res.refunded).toBe(false);
    expect(res.payment.status).toBe('FAILED');
  });

  it('registers host bank account on HostProfile and processes demo payouts with LedgerEntry', async () => {
    const { container, prisma, clock, payoutsFacade } = createHarness({
      ALLOW_DEMO_PAYMENTS: true,
      RAZORPAY_ROUTE_ACCOUNT_ID: undefined,
    });
    const app = buildApp(container);
    const jose = await import('jose');

    const hostProfile: any = {
      userId: IDS.host,
      payoutProviderAccountId: null,
      payoutStatus: 'NONE',
    };
    const payoutsStore: any[] = [];
    const ledgerEntries: any[] = [];

    prisma.user.findUnique.mockResolvedValue({
      id: IDS.host,
      fullName: 'Demo Host',
      phoneE164: '+918888888888',
      email: 'host@parkshare.test',
      hostProfile,
    });
    prisma.hostProfile.upsert.mockImplementation(async ({ update }: any) => {
      Object.assign(hostProfile, update);
      return { ...hostProfile };
    });
    prisma.hostProfile.findUnique.mockImplementation(async () => ({ ...hostProfile }));
    prisma.auditLog.create.mockResolvedValue({ id: 1n });
    prisma.outboxEvent.create.mockResolvedValue({ id: 1n });
    prisma.booking.findMany.mockResolvedValue([
      {
        id: IDS.booking,
        code: 'PS-DONE01',
        hostPayoutPaise: 6230n,
        updatedAt: clock.now(),
        listing: { hostId: IDS.host },
      },
    ]);
    prisma.payout.create.mockImplementation(async ({ data }: any) => {
      const rec = { ...data, createdAt: clock.now() };
      payoutsStore.push(rec);
      return rec;
    });
    prisma.payout.findMany.mockImplementation(async () =>
      payoutsStore.filter((p) => p.status === 'SCHEDULED' || p.status === 'ELIGIBLE')
    );
    prisma.payout.findUnique.mockImplementation(async ({ where }: any) => {
      const found = payoutsStore.find((p) => p.id === where.id || p.bookingId === where.bookingId);
      if (!found) return null;
      return {
        ...found,
        host: { id: IDS.host, hostProfile },
        booking: { id: IDS.booking, code: 'PS-DONE01', listing: { hostId: IDS.host } },
      };
    });
    prisma.payout.update.mockImplementation(async ({ where, data }: any) => {
      const found = payoutsStore.find((p) => p.id === where.id);
      if (found) Object.assign(found, data);
      return found;
    });
    prisma.payout.aggregate = jest.fn(async ({ where }: any) => {
      const matches = payoutsStore.filter((p) => {
        if (where?.hostId && p.hostId !== where.hostId) return false;
        if (typeof where?.status === 'string' && p.status !== where.status) return false;
        if (where?.status?.in && !where.status.in.includes(p.status)) return false;
        if (where?.status?.notIn && where.status.notIn.includes(p.status)) return false;
        return true;
      });
      const sum = matches.reduce((s, p) => s + BigInt(p.amountPaise ?? 0), 0n);
      return { _sum: { amountPaise: sum } };
    });
    prisma.payout.findFirst = jest.fn(async ({ where }: any) => {
      return payoutsStore.find((p) => {
        if (where?.hostId && p.hostId !== where.hostId) return false;
        if (where?.status?.in && !where.status.in.includes(p.status)) return false;
        return true;
      }) || null;
    });
    prisma.ledgerEntry.create.mockImplementation(async ({ data }: any) => {
      ledgerEntries.push(data);
      return { id: BigInt(ledgerEntries.length), ...data };
    });

    const bankRes = await payoutsFacade.addHostBankAccount(IDS.host, {
      name: 'Demo Host',
      ifsc: 'HDFC0001234',
      accountNumber: '123456789012',
    });
    expect(bankRes.fundAccountId).toMatch(/^fa_demo_/);
    expect(bankRes.payoutStatus).toBe('VERIFIED');
    expect(hostProfile.payoutStatus).toBe('VERIFIED');

    const scheduled = await payoutsFacade.schedulePayouts();
    expect(scheduled).toEqual({ scheduled: 1, failed: 0 });

    const batch = await payoutsFacade.processPayoutBatch();
    expect(batch).toEqual({ processed: 1, failed: 0 });
    expect(payoutsStore[0].status).toBe('PAID');
    expect(payoutsStore[0].providerRef).toMatch(/^pout_demo_/);
    expect(ledgerEntries).toHaveLength(2);
    expect(ledgerEntries.reduce((s, e) => s + Number(e.amountPaise), 0)).toBe(0);

    // Non-admin host can access GET /v1/payouts/earnings (200) while /v1/payouts/admin/process-batch requires admin (403)
    (jose.jwtVerify as jest.Mock).mockResolvedValue({
      payload: { sub: IDS.host, sid: 'sess-host', capabilities: ['booking', 'listing'] },
    });
    const hostEarningsRes = await dispatchRequest(app, {
      method: 'GET',
      url: '/v1/payouts/earnings',
      headers: { authorization: 'Bearer host-token' },
    });
    expect(hostEarningsRes.status).toBe(200);
    expect(hostEarningsRes.body.paidOutPaise).toBe(6230);

    const nonAdminBatchRes = await dispatchRequest(app, {
      method: 'POST',
      url: '/v1/payouts/admin/process-batch',
      headers: { authorization: 'Bearer host-token' },
    });
    expect(nonAdminBatchRes.status).toBe(403);
    expect(nonAdminBatchRes.body.code).toBe('FORBIDDEN');
  });

  it('aligns disputes to Dispute + AuditLog, supports evidence & /disputes/admin routes, and aligns notifications & maps', async () => {
    const { container, prisma, clock, disputesFacade, notificationsFacade, mapsFacade } = createHarness();
    const app = buildApp(container);
    const jose = await import('jose');

    // Disputes flow
    const disputeStore: any[] = [];
    prisma.booking.findUnique.mockResolvedValue({
      id: IDS.booking,
      code: 'PS-DSP01',
      renterId: IDS.renter,
      status: 'COMPLETED',
      listing: { hostId: IDS.host },
      renter: { id: IDS.renter },
    });
    prisma.dispute.findFirst.mockResolvedValue(null);
    prisma.dispute.create.mockImplementation(async ({ data }: any) => {
      const rec = { ...data, createdAt: clock.now(), resolvedAt: null };
      disputeStore.push(rec);
      return rec;
    });
    prisma.dispute.findUnique.mockImplementation(async ({ where }: any) => {
      return disputeStore.find((d) => d.id === where.id) ?? null;
    });
    prisma.dispute.findMany.mockImplementation(async () => disputeStore);
    prisma.dispute.update.mockImplementation(async ({ where, data }: any) => {
      const found = disputeStore.find((d) => d.id === where.id);
      if (found) Object.assign(found, data);
      return found;
    });
    prisma.user.findMany.mockResolvedValue([]);
    prisma.notification.create.mockImplementation(async ({ data }: any) => data);
    prisma.auditLog.create.mockResolvedValue({ id: 1n });

    const raised = await disputesFacade.raiseDispute({
      bookingId: IDS.booking,
      raisedBy: IDS.renter,
      category: 'SPOT_TAKEN',
      description: 'Someone else was parked in the assigned bay',
    });
    expect(raised.status).toBe('OPEN');

    const addedEv = await disputesFacade.addEvidence({
      disputeId: raised.id,
      userId: IDS.renter,
      type: 'photo',
      url: 'https://example.com/photo.jpg',
      description: 'Occupied bay photo',
    });
    expect(addedEv.url).toBe('https://example.com/photo.jpg');

    const resolved = await disputesFacade.resolveDispute({
      disputeId: raised.id,
      adminId: IDS.admin,
      decision: 'NO_REFUND',
      reasoning: 'Verified gate access logs and timing',
    });
    expect(resolved.status).toBe('RESOLVED_SPLIT');
    expect(resolved.evidence).toHaveLength(1);
    expect(resolved.resolution?.decision).toBe('NO_REFUND');

    // Verify /v1/disputes/admin is not shadowed by /:id
    (jose.jwtVerify as jest.Mock).mockResolvedValue({
      payload: { sub: IDS.admin, sid: 's-admin', capabilities: ['admin'] },
    });
    const adminDisputesRes = await dispatchRequest(app, {
      method: 'GET',
      url: '/v1/disputes/admin',
      headers: { Authorization: 'Bearer token' },
    });
    expect(adminDisputesRes.status).toBe(200);
    expect(adminDisputesRes.body.items).toHaveLength(1);

    // Host (againstUserId) and renter (raisedBy) both see their dispute via GET /v1/disputes,
    // while unrelated users do not.
    prisma.dispute.findMany.mockImplementation(async ({ where }: any) => {
      return disputeStore.filter((d) => {
        if (where?.OR) {
          const matchesOr = where.OR.some(
            (cond: any) =>
              (cond.raisedBy && d.raisedBy === cond.raisedBy) ||
              (cond.againstUserId && d.againstUserId === cond.againstUserId)
          );
          if (!matchesOr) return false;
        }
        if (where?.raisedBy && d.raisedBy !== where.raisedBy) return false;
        if (where?.againstUserId && d.againstUserId !== where.againstUserId) return false;
        return true;
      });
    });

    (jose.jwtVerify as jest.Mock).mockResolvedValue({
      payload: { sub: IDS.host, sid: 's-host', capabilities: ['listing'] },
    });
    const hostDisputesRes = await dispatchRequest(app, {
      method: 'GET',
      url: '/v1/disputes',
      headers: { Authorization: 'Bearer token' },
    });
    expect(hostDisputesRes.status).toBe(200);
    expect(hostDisputesRes.body.items).toHaveLength(1);
    expect(hostDisputesRes.body.items[0].againstUserId).toBe(IDS.host);

    (jose.jwtVerify as jest.Mock).mockResolvedValue({
      payload: { sub: IDS.otherUser, sid: 's-other', capabilities: ['booking'] },
    });
    const otherDisputesRes = await dispatchRequest(app, {
      method: 'GET',
      url: '/v1/disputes',
      headers: { Authorization: 'Bearer token' },
    });
    expect(otherDisputesRes.status).toBe(200);
    expect(otherDisputesRes.body.items).toHaveLength(0);

    // initiateDisputeRefund includes PARTIALLY_REFUNDED payments for follow-up refunds
    const partialDisputeId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    disputeStore.push({
      id: partialDisputeId,
      bookingId: IDS.booking,
      raisedBy: IDS.renter,
      againstUserId: IDS.host,
      category: 'OVERCHARGE',
      description: 'Partial follow-up refund dispute',
      status: 'OPEN',
      resolution: null,
      createdAt: clock.now(),
      resolvedAt: null,
    });
    prisma.dispute.findUnique.mockImplementation(async ({ where, include }: any) => {
      const found = disputeStore.find((d) => d.id === where.id);
      if (!found) return null;
      if (include?.booking?.include?.payments) {
        const allowedStatuses = include.booking.include.payments.where?.status?.in ?? [];
        const partialPayment = {
          id: IDS.payment,
          bookingId: IDS.booking,
          provider: 'RAZORPAY',
          providerOrderId: 'order_demo_partial',
          providerPaymentId: 'pay_demo_partial',
          amountPaise: 10000n,
          currency: 'INR',
          status: 'PARTIALLY_REFUNDED',
          booking: {
            id: IDS.booking,
            priceSnapshot: { baseMinor: 8000, serviceFeeMinor: 1770, gstMinor: 270 },
            listing: { id: IDS.listing, hostId: IDS.host },
          },
        };
        return {
          ...found,
          booking: {
            id: IDS.booking,
            payments: allowedStatuses.includes('PARTIALLY_REFUNDED') ? [partialPayment] : [],
          },
        };
      }
      return found;
    });
    prisma.payment.findUnique.mockResolvedValue({
      id: IDS.payment,
      bookingId: IDS.booking,
      provider: 'RAZORPAY',
      providerOrderId: 'order_demo_partial',
      providerPaymentId: 'pay_demo_partial',
      amountPaise: 10000n,
      currency: 'INR',
      status: 'PARTIALLY_REFUNDED',
      booking: {
        id: IDS.booking,
        priceSnapshot: { baseMinor: 8000, serviceFeeMinor: 1770, gstMinor: 270 },
        listing: { id: IDS.listing, hostId: IDS.host },
      },
    });
    prisma.payment.update.mockResolvedValue({ id: IDS.payment, status: 'REFUNDED' });
    prisma.refund.aggregate.mockResolvedValue({ _sum: { amountPaise: 4000n } });
    prisma.refund.create.mockImplementation(async ({ data }: any) => ({ ...data, createdAt: clock.now() }));
    prisma.refund.update.mockImplementation(async ({ data }: any) => ({
      id: 'rfnd-partial-followup',
      paymentId: IDS.payment,
      bookingId: IDS.booking,
      amountPaise: 6000n,
      reason: 'ADMIN: Dispute resolution',
      status: 'PROCESSED',
      createdAt: clock.now(),
      ...data,
    }));
    prisma.outboxEvent.create.mockResolvedValue({ id: 1n });
    prisma.ledgerEntry.create.mockResolvedValue({ id: 'le-1' });

    const partialResolved = await disputesFacade.resolveDispute({
      disputeId: partialDisputeId,
      adminId: IDS.admin,
      decision: 'REFUND_RENTER_PARTIAL',
      reasoning: 'Follow-up refund on partially refunded payment',
      refundAmountPaise: 6000,
    });
    expect(partialResolved.status).toBe('RESOLVED_RENTER');
    expect(prisma.refund.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paymentId: IDS.payment,
          amountPaise: 6000n,
        }),
      })
    );

    // Webhook verifies signature BEFORE JSON.parse (invalid signature + malformed JSON => 401, never 500)
    prisma.webhookEvent.create.mockResolvedValue({ id: 'whe-bad', signatureValid: false });
    const badSigMalformedRes = await dispatchRequest(app, {
      method: 'POST',
      url: '/v1/payments/webhook/razorpay',
      headers: { 'x-razorpay-signature': 'deadbeef', 'content-type': 'application/json' },
      rawBody: Buffer.from('{not-valid-json', 'utf8'),
    });
    expect(badSigMalformedRes.status).toBe(401);
    expect(badSigMalformedRes.body.code).toBe('UNAUTHENTICATED');

    // Valid signature + malformed JSON => 400 VALIDATION_FAILED (never 500 SyntaxError)
    const malformedPayload = '{not-valid-json';
    const validSigMalformed = createHmac('sha256', 'whsec_test').update(malformedPayload).digest('hex');
    const validSigMalformedRes = await dispatchRequest(app, {
      method: 'POST',
      url: '/v1/payments/webhook/razorpay',
      headers: { 'x-razorpay-signature': validSigMalformed, 'content-type': 'application/json' },
      rawBody: Buffer.from(malformedPayload, 'utf8'),
    });
    expect(validSigMalformedRes.status).toBe(400);
    expect(validSigMalformedRes.body.code).toBe('VALIDATION_FAILED');

    // Notifications: Notification + DeviceToken alignment & getStats
    prisma.deviceToken.upsert.mockImplementation(async ({ create }: any) => create);
    prisma.notification.count.mockResolvedValue(2);
    prisma.notification.groupBy.mockResolvedValue([]);
    const tokenRes = await notificationsFacade.registerDeviceToken(IDS.renter, 'ExponentPushToken[abc]', 'ios');
    expect(tokenRes.token).toBe('ExponentPushToken[abc]');

    const sent = await notificationsFacade.sendNotification({
      userId: IDS.renter,
      type: 'BOOKING_CONFIRMED',
      title: 'Confirmed',
      body: 'Spot ready',
      channel: 'in_app',
    });
    expect(sent.notificationIds).toHaveLength(1);

    const stats = await notificationsFacade.getStats(
      new Date('2026-03-01T00:00:00.000Z'),
      new Date('2026-03-02T00:00:00.000Z')
    );
    expect(stats.totalSent).toBe(2);

    // Maps: Bengaluru preset fallback + Nominatim
    const origFetch = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as any;
    try {
      const geoRes = await dispatchRequest(app, {
        method: 'GET',
        url: '/v1/maps/geocode?address=Koramangala',
      });
      expect(geoRes.status).toBe(200);
      expect(geoRes.body).toEqual({ lat: 12.9352, lng: 77.6245 });

      const revRes = await dispatchRequest(app, {
        method: 'GET',
        url: '/v1/maps/reverse?lat=12.9716&lng=77.5946',
      });
      expect(revRes.status).toBe(200);
      expect(revRes.body.coordinates).toEqual({ lat: 12.9716, lng: 77.5946 });

      const autoRes = await mapsFacade.autocomplete('Indiranagar');
      expect(autoRes.length).toBeGreaterThan(0);
      expect(autoRes[0]!.structuredFormatting.mainText).toContain('Indiranagar');
    } finally {
      global.fetch = origFetch;
    }
  });

  it('wires getAdminFacade directly in container and mounts all Task 4 routes without warnings', async () => {
    const { createContainer } = await import('../src/config/container');
    const container = createContainer();
    const adminFacade = container.getAdminFacade();
    expect(typeof adminFacade.getOverview).toBe('function');
    expect(typeof adminFacade.listListings).toBe('function');
    expect(typeof adminFacade.reviewListing).toBe('function');
    expect(typeof adminFacade.listUsers).toBe('function');

    // Initialize Task 4 facades and verify registerRoutes mounts cleanly with zero warnings
    container.getPaymentsFacade();
    container.getPayoutsFacade();
    container.getDisputesFacade();
    container.getNotificationsFacade();
    container.getMapsFacade();
    container.getObservabilityFacade();

    const warnSpy = jest.fn();
    const router = express.Router();
    registerRoutes(router, { ...container, logger: { ...container.logger, warn: warnSpy } });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('demoConfirmPayment rejects outcome="failed" on CAPTURED payment, rejects new capture on CANCELLED_BY_RENTER booking, and returns idempotently on CONFIRMED+CAPTURED', async () => {
    const { prisma, clock, paymentsFacade } = createHarness({ ALLOW_DEMO_PAYMENTS: true });

    const makeBooking = (status: string, payments: any[]) => ({
      id: IDS.booking,
      code: 'PS-GUARD01',
      listingId: IDS.listing,
      spaceId: IDS.space,
      renterId: IDS.renter,
      vehicleId: IDS.vehicle,
      startAt: new Date('2026-03-02T04:30:00.000Z'),
      endAt: new Date('2026-03-02T06:30:00.000Z'),
      bufferMin: 15,
      status,
      holdExpiresAt: status === 'PENDING_PAYMENT' ? new Date('2026-03-01T10:10:00.000Z') : null,
      priceSnapshot: {
        baseMinor: 8000,
        serviceFeeMinor: 1770,
        gstMinor: 270,
        discountMinor: 0,
        totalMinor: 9770,
        lines: [],
        strategy: 'HOURLY',
        version: 1,
      },
      totalPaise: 9770n,
      hostPayoutPaise: 6230n,
      cancellationPolicySnapshot: {
        type: 'PLATFORM',
        refundBeforeStartHours: 24,
        refundPercent: 100,
        feeRefundable: true,
      },
      cancelledAt: null,
      cancelReason: null,
      qrSecret: Buffer.from('secret'),
      version: 1,
      createdAt: clock.now(),
      updatedAt: clock.now(),
      listing: { id: IDS.listing, hostId: IDS.host },
      space: { id: IDS.space, listingId: IDS.listing, label: 'P-1', isActive: true },
      renter: { id: IDS.renter, fullName: 'Renter', phoneE164: '+919999999999', email: 'r@example.com' },
      vehicle: { id: IDS.vehicle, registrationNo: 'KA01AB1234', class: 'HATCHBACK' },
      payments,
    });

    const capturedPayment = {
      id: IDS.payment,
      bookingId: IDS.booking,
      provider: 'RAZORPAY',
      providerOrderId: 'order_demo_captured',
      providerPaymentId: 'pay_demo_captured',
      amountPaise: 9770n,
      currency: 'INR',
      status: 'CAPTURED',
      method: 'demo',
      failureCode: null,
      capturedAt: clock.now(),
      createdAt: clock.now(),
      updatedAt: clock.now(),
    };

    // 1a. Reject outcome='failed' when payment is CAPTURED (both CONFIRMED and PENDING_PAYMENT bookings)
    const confirmedBooking = makeBooking('CONFIRMED', [capturedPayment]);
    prisma.booking.findUnique.mockResolvedValue(confirmedBooking);
    prisma.payment.findFirst.mockResolvedValue(capturedPayment);
    prisma.payment.findUnique.mockResolvedValue(capturedPayment);

    await expect(
      paymentsFacade.demoConfirmPayment({
        bookingId: IDS.booking,
        userId: IDS.renter,
        outcome: 'failed',
      })
    ).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });

    const pendingBookingWithCaptured = makeBooking('PENDING_PAYMENT', [capturedPayment]);
    prisma.booking.findUnique.mockResolvedValue(pendingBookingWithCaptured);
    await expect(
      paymentsFacade.demoConfirmPayment({
        bookingId: IDS.booking,
        userId: IDS.renter,
        outcome: 'failed',
      })
    ).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });

    // 1b. Idempotent return when already CONFIRMED + CAPTURED
    prisma.booking.findUnique.mockResolvedValue(confirmedBooking);
    const idempotent = await paymentsFacade.demoConfirmPayment({
      bookingId: IDS.booking,
      userId: IDS.renter,
      outcome: 'captured',
    });
    expect(idempotent.outcome).toBe('captured');
    expect(idempotent.refunded).toBe(false);
    expect(idempotent.payment.status).toBe('CAPTURED');
    expect(prisma.payment.create).not.toHaveBeenCalled();

    // 1c. Reject creating/capturing a new payment on CANCELLED_BY_RENTER booking
    const cancelledBooking = makeBooking('CANCELLED_BY_RENTER', []);
    prisma.booking.findUnique.mockResolvedValue(cancelledBooking);
    prisma.payment.findFirst.mockResolvedValue(null);

    await expect(
      paymentsFacade.demoConfirmPayment({
        bookingId: IDS.booking,
        userId: IDS.renter,
        outcome: 'captured',
      })
    ).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' });
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('initiateRefund rejects a refund exceeding remainingRefundablePaise on a PARTIALLY_REFUNDED payment', async () => {
    const { prisma, clock, paymentsFacade } = createHarness({ ALLOW_DEMO_PAYMENTS: true });

    const paymentRow: any = {
      id: IDS.payment,
      bookingId: IDS.booking,
      provider: 'RAZORPAY',
      providerOrderId: 'order_demo_partial',
      providerPaymentId: 'pay_demo_partial',
      amountPaise: 10000n,
      currency: 'INR',
      status: 'PARTIALLY_REFUNDED',
      method: 'upi',
      failureCode: null,
      capturedAt: clock.now(),
      createdAt: clock.now(),
      updatedAt: clock.now(),
      booking: {
        id: IDS.booking,
        priceSnapshot: { baseMinor: 8000, serviceFeeMinor: 1770, gstMinor: 270 },
        listing: { id: IDS.listing, hostId: IDS.host },
      },
    };

    const existingRefunds: any[] = [
      { id: 'rfnd-1', paymentId: IDS.payment, bookingId: IDS.booking, amountPaise: 4000n, status: 'PROCESSED' },
      { id: 'rfnd-2', paymentId: IDS.payment, bookingId: IDS.booking, amountPaise: 2000n, status: 'PENDING' },
    ];

    prisma.payment.findUnique.mockImplementation(async () => ({ ...paymentRow }));
    prisma.payment.update.mockImplementation(async ({ data }: any) => {
      Object.assign(paymentRow, data);
      return { ...paymentRow };
    });
    prisma.refund.aggregate.mockImplementation(async ({ where }: any) => {
      const statuses = Array.isArray(where?.status?.in)
        ? where.status.in
        : where?.status
          ? [where.status]
          : null;
      const sum = existingRefunds
        .filter((r) => r.paymentId === where?.paymentId && (!statuses || statuses.includes(r.status)))
        .reduce((acc, r) => acc + BigInt(r.amountPaise), 0n);
      return { _sum: { amountPaise: sum } };
    });
    prisma.refund.create.mockImplementation(async ({ data }: any) => {
      const rec = { ...data, createdAt: clock.now() };
      existingRefunds.push(rec);
      return rec;
    });
    prisma.refund.update.mockImplementation(async ({ where, data }: any) => {
      const rec = existingRefunds.find((r) => r.id === where.id);
      if (rec) Object.assign(rec, data);
      return rec;
    });
    prisma.ledgerEntry.create.mockResolvedValue({ id: 1n });
    prisma.outboxEvent.create.mockResolvedValue({ id: 1n });

    // Remaining refundable = 10000 - (4000 + 2000) = 4000; 5000 must fail
    await expect(
      paymentsFacade.initiateRefund({
        bookingId: IDS.booking,
        paymentId: IDS.payment,
        amountPaise: 5000,
        reason: 'Over-refund attempt',
        type: 'ADMIN',
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(prisma.refund.create).not.toHaveBeenCalled();

    // Remaining 4000 succeeds
    const validRefund = await paymentsFacade.initiateRefund({
      bookingId: IDS.booking,
      paymentId: IDS.payment,
      amountPaise: 4000,
      reason: 'Remaining balance',
      type: 'ADMIN',
    });
    expect(validRefund.status).toBe('PROCESSED');
    expect(validRefund.amountPaise).toBe(4000);
  });

  it('post-gateway ledger/outbox failure after razorpay.createRefund or razorpay.createPayout does not flip refund/payout status back to FAILED', async () => {
    const origFetch = global.fetch;

    try {
      // Case 1: Refund gateway succeeds, then ledger write fails -> Refund stays PROCESSED (not FAILED)
      {
        const { prisma, clock, paymentsFacade } = createHarness({ ALLOW_DEMO_PAYMENTS: false });
        const refundRow: any = {
          id: 'rfnd-rec-1',
          paymentId: IDS.payment,
          bookingId: IDS.booking,
          amountPaise: 10000n,
          reason: 'ADMIN: Dispute resolution',
          idempotencyKey: 'key-1',
          providerRefundId: null,
          status: 'PENDING',
          createdAt: clock.now(),
        };
        const paymentRow: any = {
          id: IDS.payment,
          bookingId: IDS.booking,
          provider: 'RAZORPAY',
          providerOrderId: 'order_live_1',
          providerPaymentId: 'pay_live_1',
          amountPaise: 10000n,
          currency: 'INR',
          status: 'CAPTURED',
          booking: {
            id: IDS.booking,
            priceSnapshot: { baseMinor: 8000, serviceFeeMinor: 1770, gstMinor: 270 },
            listing: { id: IDS.listing, hostId: IDS.host },
          },
        };

        const refundUpdateStatuses: string[] = [];
        prisma.payment.findUnique.mockResolvedValue(paymentRow);
        prisma.payment.update.mockImplementation(async ({ data }: any) => ({ ...paymentRow, ...data }));
        prisma.refund.aggregate.mockResolvedValue({ _sum: { amountPaise: 0n } });
        prisma.refund.create.mockResolvedValue(refundRow);
        prisma.refund.update.mockImplementation(async ({ data }: any) => {
          if (data.status) refundUpdateStatuses.push(data.status);
          Object.assign(refundRow, data);
          return { ...refundRow };
        });
        prisma.outboxEvent.create.mockResolvedValue({ id: 1n });
        prisma.ledgerEntry.create.mockRejectedValue(new Error('Ledger DB unavailable'));

        global.fetch = jest.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            id: 'rfnd_gw_1',
            entity: 'refund',
            amount: 10000,
            currency: 'INR',
            payment_id: 'pay_live_1',
            status: 'processed',
            created_at: 1700000000,
          }),
        }) as any;

        await expect(
          paymentsFacade.initiateRefund({
            bookingId: IDS.booking,
            paymentId: IDS.payment,
            amountPaise: 10000,
            reason: 'Dispute resolution',
            type: 'ADMIN',
          })
        ).rejects.toThrow('Ledger DB unavailable');

        expect(global.fetch).toHaveBeenCalledWith(
          'https://api.razorpay.com/v1/payments/pay_live_1/refund',
          expect.objectContaining({ method: 'POST' })
        );
        expect(refundRow.status).toBe('PROCESSED');
        expect(refundRow.providerRefundId).toBe('rfnd_gw_1');
        expect(refundUpdateStatuses).toEqual(['PROCESSED']);
        expect(refundUpdateStatuses).not.toContain('FAILED');
      }

      // Case 2: Payout gateway succeeds, then ledger write fails -> Payout stays PAID (not FAILED)
      {
        const { prisma, clock, payoutsFacade } = createHarness({
          ALLOW_DEMO_PAYMENTS: false,
          RAZORPAY_ROUTE_ACCOUNT_ID: '232323000123456',
        });

        const payoutRow: any = {
          id: 'pout-rec-1',
          hostId: IDS.host,
          bookingId: IDS.booking,
          amountPaise: 8000n,
          status: 'ELIGIBLE',
          eligibleAt: new Date('2026-02-28T10:00:00.000Z'),
          providerRef: null,
          createdAt: clock.now(),
          host: {
            id: IDS.host,
            hostProfile: { payoutProviderAccountId: 'fa_live_host_1' },
          },
          booking: {
            id: IDS.booking,
            code: 'PS-PAY01',
            listing: { id: IDS.listing },
          },
        };

        const payoutUpdateStatuses: string[] = [];
        prisma.payout.findUnique.mockResolvedValue(payoutRow);
        prisma.payout.update.mockImplementation(async ({ data }: any) => {
          if (data.status) payoutUpdateStatuses.push(data.status);
          Object.assign(payoutRow, data);
          return { ...payoutRow };
        });
        prisma.outboxEvent.create.mockResolvedValue({ id: 1n });
        prisma.ledgerEntry.create.mockRejectedValue(new Error('Ledger DB write timeout'));

        global.fetch = jest.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            id: 'pout_gw_1',
            entity: 'payout',
            fund_account_id: 'fa_live_host_1',
            amount: 8000,
            currency: 'INR',
            mode: 'IMPS',
            purpose: 'payout',
            reference_id: 'payout_pout-rec-1',
            status: 'processed',
            failure_reason: null,
            fees: 0,
            tax: 0,
            utm: null,
            created_at: 1700000000,
            processed_at: 1700000001,
          }),
        }) as any;

        await expect(payoutsFacade.processPayout(IDS.booking)).rejects.toThrow('Ledger DB write timeout');

        expect(global.fetch).toHaveBeenCalledWith(
          'https://api.razorpay.com/v1/payouts',
          expect.objectContaining({ method: 'POST' })
        );
        expect(payoutRow.status).toBe('PAID');
        expect(payoutRow.providerRef).toBe('pout_gw_1');
        expect(payoutUpdateStatuses).toEqual(['PROCESSING', 'PAID']);
        expect(payoutUpdateStatuses).not.toContain('FAILED');
      }
    } finally {
      global.fetch = origFetch;
    }
  });

  it('MapsUseCases resolves "Koramangala, Bengaluru" to Koramangala coordinates instead of Bengaluru City Center', async () => {
    const { container } = createHarness();
    const mapsUseCases = new MapsUseCases(container);
    const origFetch = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as any;

    try {
      const koramangala = await mapsUseCases.geocode('Koramangala, Bengaluru');
      expect(koramangala).toEqual({ lat: 12.9352, lng: 77.6245 });

      const cityCenter = await mapsUseCases.geocode('Bengaluru');
      expect(cityCenter).toEqual({ lat: 12.9716, lng: 77.5946 });
    } finally {
      global.fetch = origFetch;
    }
  });
});
