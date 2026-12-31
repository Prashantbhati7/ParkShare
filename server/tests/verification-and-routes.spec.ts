/**
 * Verification, Prisma Delegate Alignment, Redaction, Storage, and Route Ordering Tests
 */

import express from 'express';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Duplex } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { SignJWT } from 'jose';
import type { Container } from '../src/config/container';
import { config as testConfig } from '../src/config/env';
import { FrozenClock } from '../src/utils/clock';
import { errorMiddleware } from '../src/middleware/error.middleware';
import { jsonBigIntReplacer } from '../src/utils/serialization';
import { LocalStorageService } from '../src/services/storage/index';
import { registerRoutes } from '../src/routes/index';
import { IdentityUseCases } from '../src/services/identity.service';
import { createIdentityFacade } from '../src/services/identity.service';
import { createCapabilityFacade } from '../src/services/capability.service';
import { createVerificationFacade } from '../src/services/verification.service';
import { ListingsUseCases } from '../src/services/listings.service';
import { createListingsFacade } from '../src/services/listings.service';
import { createSearchFacade } from '../src/services/search.service';
import { createAvailabilityFacade } from '../src/services/availability.service';
import { PricingUseCases } from '../src/services/pricing.service';
import { createPricingFacade } from '../src/services/pricing.service';
import { BookingUseCases } from '../src/services/booking.service';
import { createBookingFacade } from '../src/services/booking.service';
import { PrismaBookingRepository } from '../src/utils/booking.repository.impl';

const TEST_IDS = {
  user: '11111111-1111-4111-8111-111111111111',
  host: '22222222-2222-4222-8222-222222222222',
  admin: '33333333-3333-4333-8333-333333333333',
  vehicle: '44444444-4444-4444-8444-444444444444',
  listing: '55555555-5555-4555-8555-555555555555',
  space: '66666666-6666-4666-8666-666666666666',
  booking: '77777777-7777-4777-8777-777777777777',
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
  options: { method: string; url: string; headers?: Record<string, string>; body?: unknown }
): Promise<{ status: number; body: any; headers: Record<string, any> }> {
  const socket = new MockSocket();
  const req = new IncomingMessage(socket as any);
  req.method = options.method.toUpperCase();
  req.url = options.url;

  const normalizedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(options.headers || {})) {
    normalizedHeaders[k.toLowerCase()] = v;
  }

  const rawBody = options.body !== undefined ? JSON.stringify(options.body) : null;
  if (rawBody !== null) {
    normalizedHeaders['content-type'] = 'application/json';
    normalizedHeaders['content-length'] = String(Buffer.byteLength(rawBody));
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
        // leave as string
      }
      resolve({ status: res.statusCode, body: parsed, headers: res.getHeaders() });
      return result;
    }) as any;

    app(req as any, res as any, (err?: any) => {
      if (err) reject(err);
    });

    if (rawBody !== null) {
      req.push(rawBody);
    }
    req.push(null);
  });
}

function createTestHarness(configOverrides: Record<string, unknown> = {}, tempUploadDir?: string) {
  const clock = new FrozenClock(new Date('2026-03-01T10:00:00.000Z'));

  const prisma: any = {
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    session: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    otpChallenge: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    authIdentity: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    vehicle: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    hostProfile: {
      findUnique: jest.fn(),
    },
    listing: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    space: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    listingPhoto: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
    listingDocument: {
      create: jest.fn(),
    },
    availabilityRule: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
    availabilityException: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
    booking: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    bookingEvent: {
      findMany: jest.fn(),
      create: jest.fn(),
      createMany: jest.fn(),
    },
    idempotencyKey: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    outboxEvent: {
      create: jest.fn(),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $queryRawUnsafe: jest.fn().mockResolvedValue([]),
    $executeRaw: jest.fn().mockResolvedValue(1),
    $transaction: jest.fn(async (arg: any) => {
      if (typeof arg === 'function') {
        return arg(prisma);
      }
      const results = [];
      for (const op of arg) {
        results.push(await op);
      }
      return results;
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
    quit: jest.fn().mockResolvedValue(true),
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
    media: { add: jest.fn().mockResolvedValue({}) },
  };

  const storageService = new LocalStorageService(tempUploadDir || path.join(os.tmpdir(), 'parkshare-test-uploads'));

  const container: Container = {
    prisma,
    redis,
    queues,
    logger,
    clock: clock as any,
    storageService,
    bookingRepo: new PrismaBookingRepository(prisma),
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
      RAZORPAY_KEY_ID: 'rzp_test',
      RAZORPAY_KEY_SECRET: 'secret',
      RAZORPAY_WEBHOOK_SECRET: 'whsec_test',
      GOOGLE_CLIENT_ID: '',
      APPLE_CLIENT_ID: '',
      S3_REGION: 'us-east-1',
      STORAGE_PROVIDER: 'local',
      CORS_ORIGINS: 'http://localhost:5173',
      EXPOSE_DEV_OTP: true,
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
    getIdentityFacade: () => identityFacade,
    getVerificationFacade: () => verificationFacade,
    getListingsFacade: () => listingsFacade,
    getAvailabilityFacade: () => availabilityFacade,
    getPricingFacade: () => pricingFacade,
    getBookingFacade: () => bookingFacade,
    getPaymentsFacade: () => ({} as any),
    getPayoutsFacade: () => ({} as any),
    getSearchFacade: () => searchFacade,
    getMapsFacade: () => ({} as any),
    getNotificationsFacade: () => ({} as any),
    getMediaFacade: () => ({} as any),
    getDisputesFacade: () => ({} as any),
    getAdminFacade: () => ({} as any),
    getCapabilityFacade: () => capabilityFacade,
    getObservabilityFacade: () => ({} as any),
  };

  const identityFacade = createIdentityFacade(container);
  const capabilityFacade = createCapabilityFacade(container);
  const verificationFacade = createVerificationFacade(container);
  const listingsFacade = createListingsFacade(container);
  const availabilityFacade = createAvailabilityFacade(container);
  const pricingFacade = createPricingFacade(container);
  const bookingFacade = createBookingFacade(container);
  const searchFacade = createSearchFacade(container);

  return {
    container,
    prisma,
    redis,
    clock,
    storageService,
    identityFacade,
    capabilityFacade,
    verificationFacade,
    listingsFacade,
    availabilityFacade,
    pricingFacade,
    bookingFacade,
    searchFacade,
  };
}

function createExpressApp(container: Container) {
  const app = express();
  app.set('json replacer', jsonBigIntReplacer);
  app.use(express.json({ limit: '5mb' }));
  const apiRouter = express.Router();
  registerRoutes(apiRouter, container);
  app.use('/v1', apiRouter);
  app.use(errorMiddleware(container.logger as any));
  return app;
}

describe('Core Modules Alignment, Verification, Redaction, Storage, and Routes', () => {
  let tempUploadDir: string;

  beforeEach(async () => {
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'parkshare-t3-'));
  });

  afterEach(async () => {
    await fs.rm(tempUploadDir, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  describe('1. Prisma delegate alignment & ADMIN_PHONES capability', () => {
    it('uses valid singular Prisma delegates and grants admin capability when phoneE164 is in ADMIN_PHONES', async () => {
      const { container, prisma, capabilityFacade } = createTestHarness(
        { ADMIN_PHONES: '+917777777777, +916666666666', EXPOSE_DEV_OTP: true },
        tempUploadDir
      );
      const identityUseCases = new IdentityUseCases(container);

      const { hashOtp } = await import('../src/utils/crypto');
      const codeHash = await hashOtp('123456', container.config.OTP_HMAC_SECRET);

      prisma.otpChallenge.findFirst.mockResolvedValue({
        id: 'chal-1',
        target: '+917777777777',
        channel: 'sms',
        codeHash,
        attempts: 0,
        consumedAt: null,
        expiresAt: new Date('2026-03-01T10:05:00.000Z'),
      });
      const adminUser = {
        id: TEST_IDS.admin,
        phoneE164: '+917777777777',
        email: 'admin@parkshare.test',
        fullName: 'Demo Admin',
        phoneVerifiedAt: new Date('2026-03-01T10:00:00.000Z'),
        emailVerifiedAt: new Date('2026-03-01T10:00:00.000Z'),
        kycStatus: 'VERIFIED',
        status: 'ACTIVE',
        createdAt: new Date('2026-03-01T10:00:00.000Z'),
      };
      prisma.user.findUnique.mockResolvedValue(adminUser);
      prisma.vehicle.findFirst.mockResolvedValue({
        id: TEST_IDS.vehicle,
        ownerId: TEST_IDS.admin,
        verifiedAt: new Date('2026-03-01T10:00:00.000Z'),
      });
      prisma.hostProfile.findUnique.mockResolvedValue({
        userId: TEST_IDS.admin,
        payoutStatus: 'VERIFIED',
      });
      prisma.session.create.mockResolvedValue({});

      const otpResp = await identityUseCases.requestOtp({ phone: '+917777777777', deviceId: 'web-1' });
      expect(otpResp).toEqual(expect.objectContaining({ devOtp: expect.stringMatching(/^\d{6}$/) }));

      const authResp = await identityUseCases.verifyOtp({
        phone: '+917777777777',
        code: '123456',
        deviceId: 'web-1',
      });
      expect(authResp.accessToken).toBe('mock-access-token');
      expect(SignJWT).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: TEST_IDS.admin,
          capabilities: expect.arrayContaining(['booking', 'listing', 'kyc', 'admin']),
        })
      );

      const caps = await capabilityFacade.getCapabilities(TEST_IDS.admin);
      expect(caps.canBook).toBe(true);
      expect(caps.canList).toBe(true);
      expect(caps.isAdmin).toBe(true);
      expect(caps.capabilities).toContain('admin');
      expect(prisma.user.findUnique).toHaveBeenCalled();
      expect(prisma.vehicle.findFirst).toHaveBeenCalled();
      expect(prisma.hostProfile.findUnique).toHaveBeenCalled();
    });
  });

  describe('2. Self-serve verification, vehicle auto-verify, and /v1/auth + /v1/me route splitting', () => {
    it('auto-verifies vehicle, persists PATCH /v1/me, flips email/KYC via /v1/verification/*, and yields canBook=true', async () => {
      const userRecord: any = {
        id: TEST_IDS.user,
        phoneE164: '+919999999999',
        email: null,
        fullName: null,
        phoneVerifiedAt: new Date('2026-03-01T10:00:00.000Z'),
        emailVerifiedAt: null,
        kycStatus: 'NONE',
        kycVerifiedAt: null,
        kycProviderRef: null,
        status: 'ACTIVE',
        createdAt: new Date('2026-03-01T10:00:00.000Z'),
      };
      const vehiclesStore: any[] = [];

      const { container, prisma } = createTestHarness(
        { ALLOW_DEMO_VERIFICATION: true, EXPOSE_DEV_OTP: true },
        tempUploadDir
      );

      prisma.user.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.id === userRecord.id) return { ...userRecord };
        if (where.email && where.email === userRecord.email) return { ...userRecord };
        return null;
      });
      prisma.user.update.mockImplementation(async ({ where, data }: any) => {
        if (where.id !== userRecord.id) throw new Error('Not found');
        Object.assign(userRecord, data);
        return { ...userRecord };
      });
      prisma.vehicle.findFirst.mockImplementation(async ({ where }: any) => {
        return vehiclesStore.find((v) => {
          if (v.ownerId !== where.ownerId) return false;
          if (where.deletedAt === null && v.deletedAt !== null) return false;
          if (where.registrationNo && v.registrationNo !== where.registrationNo) return false;
          if (where.verifiedAt?.not === null && !v.verifiedAt) return false;
          return true;
        }) ?? null;
      });
      prisma.vehicle.findMany.mockImplementation(async () => vehiclesStore.filter((v) => !v.deletedAt));
      prisma.vehicle.create.mockImplementation(async ({ data }: any) => {
        const created = { id: TEST_IDS.vehicle, deletedAt: null, ...data };
        vehiclesStore.push(created);
        return created;
      });
      prisma.hostProfile.findUnique.mockResolvedValue(null);

      const jose = await import('jose');
      (jose.jwtVerify as jest.Mock).mockResolvedValue({
        payload: { sub: TEST_IDS.user, sid: 'family-1', capabilities: [] },
      });

      const app = createExpressApp(container);

      // Request OTP exposes devOtp when EXPOSE_DEV_OTP=true
      const otpRes = await dispatchRequest(app, {
        method: 'POST',
        url: '/v1/auth/otp/request',
        body: { phone: '+919999999999' },
      });
      expect(otpRes.status).toBe(202);
      expect(otpRes.body.message).toBe('OTP sent');
      expect(otpRes.body.devOtp).toMatch(/^\d{6}$/);

      // Mock email verification rejects when user.email is null and no email is provided
      const emptyEmailMockRes = await dispatchRequest(app, {
        method: 'POST',
        url: '/v1/verification/email/mock',
        headers: { Authorization: 'Bearer token' },
        body: {},
      });
      expect(emptyEmailMockRes.status).toBe(400);
      expect(emptyEmailMockRes.body.code).toBe('VALIDATION_FAILED');
      expect(userRecord.emailVerifiedAt).toBeNull();

      // PATCH /v1/me persists fullName + email
      const patchMeRes = await dispatchRequest(app, {
        method: 'PATCH',
        url: '/v1/me',
        headers: { Authorization: 'Bearer token' },
        body: { fullName: 'Asha Rao', email: 'Asha@Example.com' },
      });
      expect(patchMeRes.status).toBe(200);
      expect(patchMeRes.body.fullName).toBe('Asha Rao');
      expect(patchMeRes.body.email).toBe('asha@example.com');

      // Initially canBook is false (email not verified, no vehicle)
      const capsBefore = await dispatchRequest(app, {
        method: 'GET',
        url: '/v1/me/verification',
        headers: { Authorization: 'Bearer token' },
      });
      expect(capsBefore.status).toBe(200);
      expect(capsBefore.body.capabilities.canBook).toBe(false);

      // POST /v1/me/vehicles auto-sets verifiedAt when ALLOW_DEMO_VERIFICATION=true
      const vehicleRes = await dispatchRequest(app, {
        method: 'POST',
        url: '/v1/me/vehicles',
        headers: { Authorization: 'Bearer token' },
        body: { registrationNo: 'ka01ab1234', class: 'HATCHBACK' },
      });
      expect(vehicleRes.status).toBe(201);
      expect(vehicleRes.body.registrationNo).toBe('KA01AB1234');
      expect(vehicleRes.body.verifiedAt).toBeTruthy();

      // Mock email verification flips emailVerifiedAt and enables canBook
      const emailMockRes = await dispatchRequest(app, {
        method: 'POST',
        url: '/v1/verification/email/mock',
        headers: { Authorization: 'Bearer token' },
        body: {},
      });
      expect(emailMockRes.status).toBe(200);
      expect(emailMockRes.body.verified).toBe(true);
      expect(emailMockRes.body.capabilities.canBook).toBe(true);

      // Mock KYC verification flips kycStatus = 'VERIFIED'
      const kycMockRes = await dispatchRequest(app, {
        method: 'POST',
        url: '/v1/verification/kyc/mock',
        headers: { Authorization: 'Bearer token' },
        body: {},
      });
      expect(kycMockRes.status).toBe(200);
      expect(kycMockRes.body.kycStatus).toBe('VERIFIED');

      // GET /v1/verification/status reflects updated state
      const statusRes = await dispatchRequest(app, {
        method: 'GET',
        url: '/v1/verification/status',
        headers: { Authorization: 'Bearer token' },
      });
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.emailVerified).toBe(true);
      expect(statusRes.body.vehicleAdded).toBe(true);
      expect(statusRes.body.kycStatus).toBe('VERIFIED');
      expect(statusRes.body.capabilities.canBook).toBe(true);
    });

    it('rejects mock verification endpoints with 403 when ALLOW_DEMO_VERIFICATION=false', async () => {
      const { container } = createTestHarness({ ALLOW_DEMO_VERIFICATION: false }, tempUploadDir);
      const jose = await import('jose');
      (jose.jwtVerify as jest.Mock).mockResolvedValue({
        payload: { sub: TEST_IDS.user, sid: 'family-1', capabilities: [] },
      });
      const app = createExpressApp(container);

      const emailRes = await dispatchRequest(app, {
        method: 'POST',
        url: '/v1/verification/email/mock',
        headers: { Authorization: 'Bearer token' },
        body: {},
      });
      expect(emailRes.status).toBe(403);

      const kycRes = await dispatchRequest(app, {
        method: 'POST',
        url: '/v1/verification/kyc/mock',
        headers: { Authorization: 'Bearer token' },
        body: {},
      });
      expect(kycRes.status).toBe(403);
    });
  });

  describe('3. Private entryInstructions & location redaction, StorageService, pricing, and route ordering', () => {
    it('omits entryInstructions and exact location when PENDING_PAYMENT and reveals them when CONFIRMED', async () => {
      const { container, prisma } = createTestHarness({}, tempUploadDir);
      const listingsUseCases = new ListingsUseCases(container);
      const bookingUseCases = new BookingUseCases(container);

      const baseListing = {
        id: TEST_IDS.listing,
        hostId: TEST_IDS.host,
        title: 'Koramangala Covered Spot',
        description: 'Shaded bay',
        parkingType: 'COVERED',
        status: 'ACTIVE',
        location: { type: 'Point', coordinates: [77.6245, 12.9352] },
        publicLocation: { type: 'Point', coordinates: [77.6256, 12.936] },
        entranceLocation: { type: 'Point', coordinates: [77.6244, 12.9351] },
        addressLine: '123 5th Block',
        city: 'Bengaluru',
        postalCode: '560095',
        entryInstructions: 'Secret Gate Code #9942',
        timezone: 'Asia/Kolkata',
        allowedVehicleClasses: ['HATCHBACK'],
        maxHeightCm: 210,
        maxWidthCm: 190,
        maxLengthCm: 500,
        hasEvCharging: false,
        hasCctv: true,
        hasGuard: true,
        hasLighting: true,
        hasGate: true,
        isAccessible: false,
        isIndoor: true,
        minDurationMin: 60,
        maxDurationMin: 10080,
        advanceLimitDays: 60,
        minNoticeMin: 15,
        bufferMin: 15,
        pricingPolicy: 'HOURLY',
        hourlyRatePaise: 4000n,
        dailyRatePaise: null,
        weeklyRatePaise: null,
        hostGstApplicable: false,
        createdAt: new Date('2026-03-01T00:00:00.000Z'),
        updatedAt: new Date('2026-03-01T00:00:00.000Z'),
        spaces: [{ id: TEST_IDS.space, listingId: TEST_IDS.listing, label: 'P-101', isActive: true }],
        photos: [],
        availabilityRules: [],
        availabilityExceptions: [],
        host: {
          id: TEST_IDS.host,
          fullName: 'Demo Host',
          kycStatus: 'VERIFIED',
          hostProfile: { payoutStatus: 'VERIFIED', reliabilityScore: 1 },
        },
      };

      prisma.listing.findUnique.mockResolvedValue(baseListing);

      // Listing: renter has NO confirmed booking
      prisma.booking.findFirst.mockResolvedValue(null);
      const pendingListingView = await listingsUseCases.getListing(TEST_IDS.listing, TEST_IDS.user);
      expect(pendingListingView).not.toBeNull();
      expect(pendingListingView!.entryInstructions).toBeUndefined();
      expect(pendingListingView!.location).toBeUndefined();
      expect(pendingListingView!.publicLocation).toEqual(baseListing.publicLocation);
      expect(pendingListingView!.hourlyRatePaise).toBe(4000);

      // Listing: renter HAS a confirmed booking
      prisma.booking.findFirst.mockResolvedValue({ id: TEST_IDS.booking });
      const confirmedListingView = await listingsUseCases.getListing(TEST_IDS.listing, TEST_IDS.user);
      expect(confirmedListingView!.entryInstructions).toBe('Secret Gate Code #9942');
      expect(confirmedListingView!.location).toEqual(baseListing.location);

      // Booking: PENDING_PAYMENT omits entryInstructions & exact location
      const baseBooking = {
        id: TEST_IDS.booking,
        code: 'PS-ABC123',
        listingId: TEST_IDS.listing,
        spaceId: TEST_IDS.space,
        renterId: TEST_IDS.user,
        vehicleId: TEST_IDS.vehicle,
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
        version: 1,
        createdAt: new Date('2026-03-01T10:00:00.000Z'),
        updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        listing: baseListing,
        space: { id: TEST_IDS.space, listingId: TEST_IDS.listing, label: 'P-101', isActive: true },
        renter: { id: TEST_IDS.user, fullName: 'Demo Renter', phoneE164: '+919999999999', email: 'r@example.com' },
        vehicle: { id: TEST_IDS.vehicle, registrationNo: 'KA01AB1234', class: 'HATCHBACK' },
        payments: [],
      };

      prisma.booking.findUnique.mockResolvedValueOnce(baseBooking);
      const pendingBookingView = await bookingUseCases.getBooking(TEST_IDS.booking, TEST_IDS.user);
      expect(pendingBookingView).not.toBeNull();
      expect(pendingBookingView!.entryInstructions).toBeUndefined();
      expect(pendingBookingView!.location).toBeUndefined();
      expect(pendingBookingView!.exactLocation).toBeUndefined();
      expect(pendingBookingView!.listing?.['entryInstructions']).toBeUndefined();
      expect(pendingBookingView!.listing?.['location']).toBeUndefined();

      // Booking: CONFIRMED reveals entryInstructions & exact location
      prisma.booking.findUnique.mockResolvedValueOnce({ ...baseBooking, status: 'CONFIRMED', holdExpiresAt: null });
      const confirmedBookingView = await bookingUseCases.getBooking(TEST_IDS.booking, TEST_IDS.user);
      expect(confirmedBookingView!.entryInstructions).toBe('Secret Gate Code #9942');
      expect(confirmedBookingView!.exactLocation).toEqual({ lat: 12.9352, lng: 77.6245 });
      expect(confirmedBookingView!.location).toEqual({ type: 'Point', coordinates: [77.6245, 12.9352] });

      // PricingUseCases.previewRefund calculates refund cleanly from PriceBreakdown
      prisma.booking.findUnique.mockResolvedValueOnce({ ...baseBooking, status: 'CONFIRMED' });
      const pricingUseCases = new PricingUseCases(container);
      const refundPreview = await pricingUseCases.previewRefund({
        bookingId: TEST_IDS.booking,
        cancellationTime: new Date('2026-03-01T00:00:00.000Z'),
      });
      expect(refundPreview.refundPaise).toBe(9770);
      expect(refundPreview.refundBreakdown).toEqual({
        baseRefundPaise: 8000,
        feeRefundPaise: 1500,
        gstRefundPaise: 270,
      });
    });

    it('uploads photos via StorageService with READY status, auto-creates approved PROPERTY_PROOF on submit, and resolves URLs in search', async () => {
      const { container, prisma, searchFacade } = createTestHarness({ ALLOW_DEMO_VERIFICATION: true }, tempUploadDir);
      const jose = await import('jose');
      (jose.jwtVerify as jest.Mock).mockResolvedValue({
        payload: { sub: TEST_IDS.host, sid: 'family-1', capabilities: ['listing'] },
      });

      prisma.listing.findUnique.mockResolvedValue({
        id: TEST_IDS.listing,
        hostId: TEST_IDS.host,
        status: 'DRAFT',
        pricingPolicy: 'HOURLY',
        hourlyRatePaise: 4000n,
        dailyRatePaise: null,
        weeklyRatePaise: null,
        location: { type: 'Point', coordinates: [77.6245, 12.9352] },
        publicLocation: { type: 'Point', coordinates: [77.6256, 12.936] },
        spaces: [{ id: TEST_IDS.space, listingId: TEST_IDS.listing, label: 'P-101', isActive: true }],
        photos: [
          { id: 'p1', listingId: TEST_IDS.listing, kind: 'ENTRANCE', objectKey: 'listings/e.png', sortOrder: 0, status: 'READY' },
          { id: 'p2', listingId: TEST_IDS.listing, kind: 'SPACE', objectKey: 'listings/s.png', sortOrder: 1, status: 'READY' },
          { id: 'p3', listingId: TEST_IDS.listing, kind: 'STREET', objectKey: 'listings/st.png', sortOrder: 2, status: 'READY' },
        ],
        availabilityRules: [{ id: 'r1', listingId: TEST_IDS.listing, weekday: 1, startMin: 0, endMin: 1440 }],
        host: { kycStatus: 'VERIFIED', hostProfile: { payoutStatus: 'VERIFIED' } },
        documents: [],
      });
      prisma.listingPhoto.create.mockImplementation(async ({ data }: any) => data);
      prisma.listingDocument.create.mockImplementation(async ({ data }: any) => data);
      prisma.listing.update.mockImplementation(async ({ data }: any) => ({
        id: TEST_IDS.listing,
        hostId: TEST_IDS.host,
        title: 'Test',
        parkingType: 'COVERED',
        status: data.status,
        location: { type: 'Point', coordinates: [77.6245, 12.9352] },
        publicLocation: { type: 'Point', coordinates: [77.6256, 12.936] },
        addressLine: '123',
        city: 'Bengaluru',
        timezone: 'Asia/Kolkata',
        allowedVehicleClasses: ['HATCHBACK'],
        pricingPolicy: 'HOURLY',
        hourlyRatePaise: 4000n,
        spaces: [],
        photos: [],
        availabilityRules: [],
        availabilityExceptions: [],
      }));
      prisma.listing.findMany.mockResolvedValue([]);

      const app = createExpressApp(container);

      const tinyPngBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
      const uploadRes = await dispatchRequest(app, {
        method: 'POST',
        url: `/v1/listings/${TEST_IDS.listing}/photos/upload`,
        headers: { Authorization: 'Bearer token' },
        body: { kind: 'ENTRANCE', dataUrl: tinyPngBase64, filename: 'gate.png' },
      });
      expect(uploadRes.status).toBe(201);
      expect(uploadRes.body.status).toBe('READY');
      expect(uploadRes.body.url).toMatch(/^\/uploads\/listings\//);

      // Non-http(s) photo URLs are rejected with 400
      for (const badUrl of ['javascript:alert(1)', '/relative/path.png', 'ftp://example.com/a.png']) {
        const badPhotoRes = await dispatchRequest(app, {
          method: 'POST',
          url: `/v1/listings/${TEST_IDS.listing}/photos`,
          headers: { Authorization: 'Bearer token' },
          body: { kind: 'SPACE', url: badUrl },
        });
        expect(badPhotoRes.status).toBe(400);
        expect(badPhotoRes.body.code).toBe('VALIDATION_FAILED');
      }

      // Valid https:// photo URL is stored and returned cleanly
      const validUrlRes = await dispatchRequest(app, {
        method: 'POST',
        url: `/v1/listings/${TEST_IDS.listing}/photos`,
        headers: { Authorization: 'Bearer token' },
        body: { kind: 'SPACE', url: 'https://cdn.example.com/bay.jpg' },
      });
      expect(validUrlRes.status).toBe(201);
      expect(validUrlRes.body.status).toBe('READY');
      expect(validUrlRes.body.url).toBe('https://cdn.example.com/bay.jpg');

      // GET /v1/listings/my matches before /:id
      const myListingsRes = await dispatchRequest(app, {
        method: 'GET',
        url: '/v1/listings/my',
        headers: { Authorization: 'Bearer token' },
      });
      expect(myListingsRes.status).toBe(200);
      expect(myListingsRes.body.items).toEqual([]);

      // Submit for review auto-creates APPROVED PROPERTY_PROOF doc
      const submitRes = await dispatchRequest(app, {
        method: 'POST',
        url: `/v1/listings/${TEST_IDS.listing}/submit`,
        headers: { Authorization: 'Bearer token' },
        body: {},
      });
      expect(submitRes.status).toBe(200);
      expect(submitRes.body.status).toBe('PENDING_REVIEW');
      expect(prisma.listingDocument.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            kind: 'PROPERTY_PROOF',
            reviewStatus: 'APPROVED',
          }),
        })
      );

      // Search uses quoted "parkingType" & "allowedVehicleClasses" and resolves photo URLs via StorageService
      prisma.$queryRawUnsafe.mockResolvedValueOnce([
        {
          id: TEST_IDS.listing,
          title: 'Koramangala Spot',
          parking_type: 'COVERED',
          pricing_policy: 'HOURLY',
          hourly_rate_paise: 4000n,
          daily_rate_paise: null,
          weekly_rate_paise: null,
          public_lat: 12.936,
          public_lng: 77.6256,
          has_ev_charging: false,
          has_cctv: true,
          has_guard: true,
          has_lighting: true,
          has_gate: true,
          is_accessible: false,
          is_indoor: true,
          dist_m: 120,
        },
      ]);
      prisma.listing.findUnique.mockResolvedValueOnce({ timezone: 'Asia/Kolkata', bufferMin: 0 });
      prisma.availabilityRule.findMany.mockResolvedValueOnce([
        { id: 'r1', listingId: TEST_IDS.listing, weekday: 1, startMin: 0, endMin: 1440 },
      ]);
      prisma.$queryRaw.mockResolvedValueOnce([]);
      prisma.space.findMany.mockResolvedValueOnce([{ id: TEST_IDS.space, listingId: TEST_IDS.listing, label: 'P-101', isActive: true }]);
      prisma.booking.findMany.mockResolvedValueOnce([]);
      prisma.listing.findUnique.mockResolvedValueOnce({
        id: TEST_IDS.listing,
        timezone: 'Asia/Kolkata',
        pricingPolicy: 'HOURLY',
        hourlyRatePaise: 4000n,
        dailyRatePaise: null,
        weeklyRatePaise: null,
        minDurationMin: 60,
        hostGstApplicable: false,
        bufferMin: 0,
        photos: [
          { objectKey: 'listings/e.png' },
          { objectKey: 'https://cdn.example.com/ext.jpg' },
        ],
      });

      const searchResult = await searchFacade.search({
        lat: 12.9352,
        lng: 77.6245,
        radiusM: 3000,
        start: new Date('2026-03-02T04:30:00.000Z'),
        end: new Date('2026-03-02T06:30:00.000Z'),
        vehicleClass: 'HATCHBACK',
        covered: true,
      });

      expect(prisma.$queryRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining('"parkingType"'),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything()
      );
      expect(prisma.$queryRawUnsafe).toHaveBeenCalledWith(
        expect.stringContaining('"allowedVehicleClasses"'),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything()
      );
      expect(searchResult.items).toHaveLength(1);
      expect(searchResult.items[0]!.listing.photos).toEqual([
        '/uploads/listings/e.png',
        'https://cdn.example.com/ext.jpg',
      ]);
    });

    it('gates /v1/bookings/integrity-audit and /:id/confirm with admin capability, omits pass/entryInstructions on create & cancel, and maps 23P01 to 409 SLOT_UNAVAILABLE', async () => {
      const { container, prisma } = createTestHarness({}, tempUploadDir);
      const jose = await import('jose');
      (jose.jwtVerify as jest.Mock).mockResolvedValue({
        payload: { sub: TEST_IDS.user, sid: 'family-1', capabilities: ['booking'] },
      });

      prisma.booking.findMany.mockResolvedValue([]);
      prisma.$queryRaw.mockResolvedValue([]);

      const app = createExpressApp(container);

      const hostRes = await dispatchRequest(app, {
        method: 'GET',
        url: '/v1/bookings/host',
        headers: { Authorization: 'Bearer token' },
      });
      expect(hostRes.status).toBe(200);
      expect(hostRes.body).toEqual({ items: [] });

      // Non-admin receives 403 on integrity-audit and confirm
      const nonAdminAuditRes = await dispatchRequest(app, {
        method: 'GET',
        url: '/v1/bookings/integrity-audit',
        headers: { Authorization: 'Bearer token' },
      });
      expect(nonAdminAuditRes.status).toBe(403);
      expect(nonAdminAuditRes.body.code).toBe('FORBIDDEN');

      const nonAdminConfirmRes = await dispatchRequest(app, {
        method: 'POST',
        url: `/v1/bookings/${TEST_IDS.booking}/confirm`,
        headers: { Authorization: 'Bearer token' },
        body: { paymentId: 'pay_123' },
      });
      expect(nonAdminConfirmRes.status).toBe(403);
      expect(nonAdminConfirmRes.body.code).toBe('FORBIDDEN');

      // Admin receives 200 on integrity-audit (proving route order before /:id)
      (jose.jwtVerify as jest.Mock).mockResolvedValueOnce({
        payload: { sub: TEST_IDS.admin, sid: 'family-admin', capabilities: ['booking', 'admin'] },
      });
      const adminAuditRes = await dispatchRequest(app, {
        method: 'GET',
        url: '/v1/bookings/integrity-audit',
        headers: { Authorization: 'Bearer token' },
      });
      expect(adminAuditRes.status).toBe(200);
      expect(adminAuditRes.body).toEqual({ conflicts: [], clean: true });

      prisma.idempotencyKey.findUnique.mockResolvedValue(null);
      prisma.idempotencyKey.upsert.mockResolvedValue({});
      prisma.outboxEvent.create.mockResolvedValue({});
      prisma.bookingEvent.create.mockImplementation(async ({ data }: any) => ({
        id: 1n,
        ...data,
        createdAt: new Date('2026-03-01T10:00:00.000Z'),
      }));
      prisma.user.findUnique.mockResolvedValue({
        id: TEST_IDS.user,
        phoneVerifiedAt: new Date('2026-03-01T00:00:00.000Z'),
        emailVerifiedAt: new Date('2026-03-01T00:00:00.000Z'),
        kycStatus: 'NONE',
      });
      prisma.vehicle.findFirst.mockResolvedValue({
        id: TEST_IDS.vehicle,
        ownerId: TEST_IDS.user,
        class: 'HATCHBACK',
        heightCm: 150,
        widthCm: 170,
        lengthCm: 390,
        verifiedAt: new Date('2026-03-01T00:00:00.000Z'),
      });
      prisma.hostProfile.findUnique.mockResolvedValue(null);
      prisma.listing.findUnique.mockResolvedValue({
        id: TEST_IDS.listing,
        hostId: TEST_IDS.host,
        status: 'ACTIVE',
        timezone: 'Asia/Kolkata',
        entryInstructions: 'Secret Gate Code #9942',
        location: { type: 'Point', coordinates: [77.6245, 12.9352] },
        publicLocation: { type: 'Point', coordinates: [77.6256, 12.936] },
        allowedVehicleClasses: ['HATCHBACK'],
        maxHeightCm: 210,
        maxWidthCm: 190,
        maxLengthCm: 500,
        minDurationMin: 60,
        maxDurationMin: 10080,
        advanceLimitDays: 60,
        minNoticeMin: 15,
        bufferMin: 15,
        pricingPolicy: 'HOURLY',
        hourlyRatePaise: 4000n,
        dailyRatePaise: null,
        weeklyRatePaise: null,
        hostGstApplicable: false,
        spaces: [{ id: TEST_IDS.space, listingId: TEST_IDS.listing, label: 'P-101', isActive: true }],
      });
      prisma.availabilityRule.findMany.mockResolvedValue([
        { id: 'r1', listingId: TEST_IDS.listing, weekday: 1, startMin: 0, endMin: 1440 },
      ]);
      prisma.space.findMany.mockResolvedValue([
        { id: TEST_IDS.space, listingId: TEST_IDS.listing, label: 'P-101', isActive: true },
      ]);

      // POST /v1/bookings (PENDING_PAYMENT) must omit pass, entryInstructions, and exact location
      prisma.$queryRaw
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            id: TEST_IDS.booking,
            code: 'PS-HOLD01',
            listing_id: TEST_IDS.listing,
            space_id: TEST_IDS.space,
            renter_id: TEST_IDS.user,
            vehicle_id: TEST_IDS.vehicle,
            start_at: new Date('2026-03-02T04:30:00.000Z'),
            end_at: new Date('2026-03-02T06:30:00.000Z'),
            buffer_min: 15,
            status: 'PENDING_PAYMENT',
            hold_expires_at: new Date('2026-03-01T10:10:00.000Z'),
            price_snapshot: {
              baseMinor: 8000,
              serviceFeeMinor: 1770,
              gstMinor: 270,
              discountMinor: 0,
              totalMinor: 9770,
              lines: [],
              strategy: 'HOURLY',
              version: 1,
            },
            total_paise: 9770n,
            host_payout_paise: 6230n,
            cancellation_policy_snapshot: {
              type: 'PLATFORM',
              refundBeforeStartHours: 24,
              refundPercent: 100,
              feeRefundable: true,
            },
            cancelled_at: null,
            cancel_reason: null,
            qr_secret: Buffer.from('secret'),
            version: 0,
            created_at: new Date('2026-03-01T10:00:00.000Z'),
            updated_at: new Date('2026-03-01T10:00:00.000Z'),
          },
        ]);

      const createdRes = await dispatchRequest(app, {
        method: 'POST',
        url: '/v1/bookings',
        headers: { Authorization: 'Bearer token' },
        body: {
          listingId: TEST_IDS.listing,
          vehicleId: TEST_IDS.vehicle,
          startAt: '2026-03-02T04:30:00.000Z',
          endAt: '2026-03-02T06:30:00.000Z',
          idempotencyKey: 'idem-create-1',
        },
      });
      expect(createdRes.status).toBe(201);
      expect(createdRes.body.booking.status).toBe('PENDING_PAYMENT');
      expect(createdRes.body.booking.pass).toBeUndefined();
      expect(createdRes.body.booking.entryInstructions).toBeUndefined();
      expect(createdRes.body.booking.location).toBeUndefined();
      expect(createdRes.body.booking.exactLocation).toBeUndefined();

      // POST /v1/bookings/:id/cancel must omit pass, entryInstructions, and exact location
      prisma.booking.findUnique.mockResolvedValue({
        id: TEST_IDS.booking,
        code: 'PS-HOLD01',
        listingId: TEST_IDS.listing,
        spaceId: TEST_IDS.space,
        renterId: TEST_IDS.user,
        vehicleId: TEST_IDS.vehicle,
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
        createdAt: new Date('2026-03-01T10:00:00.000Z'),
        updatedAt: new Date('2026-03-01T10:00:00.000Z'),
        listing: {
          id: TEST_IDS.listing,
          hostId: TEST_IDS.host,
          entryInstructions: 'Secret Gate Code #9942',
          location: { type: 'Point', coordinates: [77.6245, 12.9352] },
          publicLocation: { type: 'Point', coordinates: [77.6256, 12.936] },
        },
      });
      prisma.$queryRaw.mockResolvedValueOnce([
        {
          id: TEST_IDS.booking,
          code: 'PS-HOLD01',
          listing_id: TEST_IDS.listing,
          space_id: TEST_IDS.space,
          renter_id: TEST_IDS.user,
          vehicle_id: TEST_IDS.vehicle,
          start_at: new Date('2026-03-02T04:30:00.000Z'),
          end_at: new Date('2026-03-02T06:30:00.000Z'),
          buffer_min: 15,
          status: 'CANCELLED_BY_RENTER',
          hold_expires_at: new Date('2026-03-01T10:10:00.000Z'),
          price_snapshot: {
            baseMinor: 8000,
            serviceFeeMinor: 1770,
            gstMinor: 270,
            discountMinor: 0,
            totalMinor: 9770,
            lines: [],
            strategy: 'HOURLY',
            version: 1,
          },
          total_paise: 9770n,
          host_payout_paise: 6230n,
          cancellation_policy_snapshot: {
            type: 'PLATFORM',
            refundBeforeStartHours: 24,
            refundPercent: 100,
            feeRefundable: true,
          },
          cancelled_at: new Date('2026-03-01T10:01:00.000Z'),
          cancel_reason: 'Changed plans',
          qr_secret: Buffer.from('secret'),
          version: 1,
          created_at: new Date('2026-03-01T10:00:00.000Z'),
          updated_at: new Date('2026-03-01T10:01:00.000Z'),
        },
      ]);

      const cancelRes = await dispatchRequest(app, {
        method: 'POST',
        url: `/v1/bookings/${TEST_IDS.booking}/cancel`,
        headers: { Authorization: 'Bearer token' },
        body: { reason: 'Changed plans' },
      });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.status).toBe('CANCELLED_BY_RENTER');
      expect(cancelRes.body.pass).toBeUndefined();
      expect(cancelRes.body.entryInstructions).toBeUndefined();
      expect(cancelRes.body.location).toBeUndefined();
      expect(cancelRes.body.exactLocation).toBeUndefined();

      // Admin succeeds on POST /v1/bookings/:id/confirm
      (jose.jwtVerify as jest.Mock).mockResolvedValueOnce({
        payload: { sub: TEST_IDS.admin, sid: 'family-admin', capabilities: ['booking', 'admin'] },
      });
      prisma.$queryRaw.mockResolvedValueOnce([
        {
          id: TEST_IDS.booking,
          code: 'PS-HOLD01',
          listing_id: TEST_IDS.listing,
          space_id: TEST_IDS.space,
          renter_id: TEST_IDS.user,
          vehicle_id: TEST_IDS.vehicle,
          start_at: new Date('2026-03-02T04:30:00.000Z'),
          end_at: new Date('2026-03-02T06:30:00.000Z'),
          buffer_min: 15,
          status: 'CONFIRMED',
          hold_expires_at: null,
          price_snapshot: {
            baseMinor: 8000,
            serviceFeeMinor: 1770,
            gstMinor: 270,
            discountMinor: 0,
            totalMinor: 9770,
            lines: [],
            strategy: 'HOURLY',
            version: 1,
          },
          total_paise: 9770n,
          host_payout_paise: 6230n,
          cancellation_policy_snapshot: {
            type: 'PLATFORM',
            refundBeforeStartHours: 24,
            refundPercent: 100,
            feeRefundable: true,
          },
          cancelled_at: null,
          cancel_reason: null,
          qr_secret: Buffer.from('secret'),
          version: 1,
          created_at: new Date('2026-03-01T10:00:00.000Z'),
          updated_at: new Date('2026-03-01T10:02:00.000Z'),
        },
      ]);
      const adminConfirmRes = await dispatchRequest(app, {
        method: 'POST',
        url: `/v1/bookings/${TEST_IDS.booking}/confirm`,
        headers: { Authorization: 'Bearer token' },
        body: { paymentId: 'pay_admin_123' },
      });
      expect(adminConfirmRes.status).toBe(200);
      expect(adminConfirmRes.body.status).toBe('CONFIRMED');

      prisma.$queryRaw
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(
          Object.assign(new Error('conflicting key value violates exclusion constraint "bookings_no_overlap"'), { code: '23P01' })
        );

      const conflictRes = await dispatchRequest(app, {
        method: 'POST',
        url: '/v1/bookings',
        headers: { Authorization: 'Bearer token' },
        body: {
          listingId: TEST_IDS.listing,
          vehicleId: TEST_IDS.vehicle,
          startAt: '2026-03-02T04:30:00.000Z',
          endAt: '2026-03-02T06:30:00.000Z',
          idempotencyKey: 'idem-1',
        },
      });
      expect(conflictRes.status).toBe(409);
      expect(conflictRes.body.code).toBe('SLOT_UNAVAILABLE');
    });
  });
});
