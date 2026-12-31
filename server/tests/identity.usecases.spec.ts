/**
 * Identity Use Cases Unit Tests
 * Tests OTP, JWT, Sessions, Email Verification, OAuth flows
 */

import { config as testConfig } from '../src/config/env';
import { IdentityUseCases } from '../src/services/identity.service';
import { Container } from '../src/config/container';
import { FrozenClock } from '../src/utils/clock';
import { DomainError, ERROR_CODES } from '../src/utils/errors';
import { generateId } from '../src/utils/ids';

// Mock container factory
function createMockContainer(overrides: Partial<Container> = {}): Container {
  const clock = new FrozenClock(new Date('2026-01-01T12:00:00Z'));

  const mockPrisma: any = {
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
    $transaction: jest.fn(async (ops) => {
      const results = [];
      for (const op of ops) {
        if (typeof op === 'function') {
          results.push(await op());
        } else {
          results.push(op);
        }
      }
      return results;
    }),
  };

  const mockRedis: any = {
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(true),
    zremrangebyscore: jest.fn().mockResolvedValue(0),
    zcard: jest.fn().mockResolvedValue(0),
    zadd: jest.fn().mockResolvedValue(1),
    zrem: jest.fn().mockResolvedValue(1),
    ttl: jest.fn().mockResolvedValue(60),
  };

  const mockLogger = {
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  return {
    prisma: mockPrisma,
    redis: mockRedis,
    clock,
    config: {
      NODE_ENV: 'test',
      PORT: 3000,
      LOG_LEVEL: 'debug',
      DATABASE_URL: 'postgresql://test',
      REDIS_URL: 'redis://test',
      JWT_PRIVATE_KEY_PATH: testConfig.JWT_PRIVATE_KEY_PATH,
      JWT_PUBLIC_KEY_PATH: testConfig.JWT_PUBLIC_KEY_PATH,
      JWT_ACCESS_TTL_SEC: 900,
      REFRESH_TTL_DAYS: 30,
      OTP_HMAC_SECRET: 'test-secret-key-for-testing-only-32chars!!',
      HOLD_MINUTES: 10,
      RAZORPAY_KEY_ID: 'rzp_test',
      RAZORPAY_KEY_SECRET: 'test',
      RAZORPAY_WEBHOOK_SECRET: 'whsec_test',
      GOOGLE_MAPS_API_KEY: 'test',
      S3_ENDPOINT: 'http://localhost:9000',
      S3_BUCKET_PUBLIC: 'test',
      S3_BUCKET_PRIVATE: 'test',
      S3_ACCESS_KEY: 'test',
      S3_SECRET_KEY: 'test',
      SMS_PROVIDER: 'console',
      EMAIL_SMTP_URL: 'smtp://localhost:1025',
      FCM_CREDENTIALS_PATH: '',
      KYC_PROVIDER: 'mock',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      APPLE_CLIENT_ID: 'test-apple-client-id',
    },
    logger: mockLogger,
    queues: {},
    getIdentityFacade: () => null as any,
    getVerificationFacade: () => null as any,
    getListingsFacade: () => null as any,
    getAvailabilityFacade: () => null as any,
    getPricingFacade: () => null as any,
    getBookingFacade: () => null as any,
    getPaymentsFacade: () => null as any,
    getPayoutsFacade: () => null as any,
    getSearchFacade: () => null as any,
    getNotificationsFacade: () => null as any,
    getMediaFacade: () => null as any,
    getDisputesFacade: () => null as any,
    getAdminFacade: () => null as any,
    getCapabilityFacade: () => null as any,
    ...overrides,
  } as unknown as Container;
}

const mockLogger = {
  info: jest.fn(),
  debug: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

describe('IdentityUseCases', () => {
  let useCases: IdentityUseCases;
  let container: Container;
  let mockPrisma: any;
  let mockRedis: any;

  beforeEach(() => {
    container = createMockContainer();
    mockPrisma = container.prisma;
    mockRedis = container.redis;
    useCases = new IdentityUseCases(container);
    jest.clearAllMocks();
  });

  describe('requestOtp', () => {
    it('should create OTP challenge and send SMS', async () => {
      const phone = '+919999999999';
      mockRedis.incr.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

      await useCases.requestOtp({ phone, deviceId: 'device-1' });

      expect(mockPrisma.otpChallenge.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            target: phone,
            channel: 'sms',
            expiresAt: new Date('2026-01-01T12:05:00.000Z'),
          }),
        })
      );
    });

    it('should rate limit by phone', async () => {
      // First call: phone incr returns 4 (over limit), IP incr returns 1
      mockRedis.incr
        .mockResolvedValueOnce(4) // phone count
        .mockResolvedValueOnce(1); // IP count

      await expect(useCases.requestOtp({ phone: '+919999999999' }))
        .rejects.toMatchObject({ code: 'RATE_LIMITED' });
    });

    it('should rate limit by device IP', async () => {
      // First call: phone incr returns 1, IP incr returns 11 (over limit)
      mockRedis.incr
        .mockResolvedValueOnce(1) // phone count
        .mockResolvedValueOnce(11); // IP count

      await expect(useCases.requestOtp({ phone: '+919999999999', deviceId: 'device-1' }))
        .rejects.toMatchObject({ code: 'RATE_LIMITED' });
    });
  });

  describe('verifyOtp', () => {
    const phone = '+919999999999';
    const code = '123456';
    const deviceId = 'device-1';

    it('should verify valid OTP and create session', async () => {
      const { hashOtp } = await import('../src/utils/crypto');
      const codeHash = await hashOtp(code, 'test-secret-key-for-testing-only-32chars!!');

      mockPrisma.otpChallenge.findFirst.mockResolvedValue({
        id: 'challenge-1',
        codeHash: codeHash,
        attempts: 0,
        consumedAt: null,
        expiresAt: new Date('2026-01-01T12:05:00.000Z'),
      });

      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.user.create.mockResolvedValue({
        id: 'user-1',
        phoneE164: phone,
        phoneVerifiedAt: new Date('2026-01-01T12:00:00.000Z'),
        email: null,
        fullName: null,
        kycStatus: 'NONE',
        status: 'ACTIVE',
        createdAt: new Date('2026-01-01T12:00:00.000Z'),
      });

      mockPrisma.session.create.mockResolvedValue({});

      const result = await useCases.verifyOtp({ phone, code, deviceId });

      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
      expect(result.user.phoneE164).toBe(phone);
      expect(mockPrisma.otpChallenge.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'challenge-1' }, data: { consumedAt: expect.any(Date) } })
      );
    });

    it('should reject invalid OTP', async () => {
      mockPrisma.otpChallenge.findFirst.mockResolvedValue({
        id: 'challenge-1',
        codeHash: Buffer.alloc(32), // 32 bytes of zeros (wrong hash)
        attempts: 0,
        consumedAt: null,
        expiresAt: new Date('2026-01-01T12:05:00.000Z'),
      });

      await expect(useCases.verifyOtp({ phone, code: 'wrong', deviceId }))
        .rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

      expect(mockPrisma.otpChallenge.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { attempts: { increment: 1 } } })
      );
    });

    it('should reject expired OTP', async () => {
      mockPrisma.otpChallenge.findFirst.mockResolvedValue(null);

      await expect(useCases.verifyOtp({ phone, code, deviceId }))
        .rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    });

    it('should consume OTP after max attempts', async () => {
      mockPrisma.otpChallenge.findFirst.mockResolvedValue({
        id: 'challenge-1',
        codeHash: Buffer.alloc(32), // 32 bytes of zeros (wrong hash)
        attempts: 4,
        consumedAt: null,
        expiresAt: new Date('2026-01-01T12:05:00.000Z'),
      });

      await expect(useCases.verifyOtp({ phone, code: 'wrong', deviceId }))
        .rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

      expect(mockPrisma.otpChallenge.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { consumedAt: expect.any(Date) } })
      );
    });
  });

  describe('refreshTokens', () => {
    it('should rotate refresh token and create new access token', async () => {
      const { generateId } = await import('../src/utils/ids');
      const { hashToken } = await import('../src/utils/crypto');
      const refreshToken = generateId();
      const refreshHash = await hashToken(refreshToken, 'test-secret-key-for-testing-only-32chars!!');

      mockPrisma.session.findUnique.mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
        familyId: 'family-1',
        refreshHash: refreshHash,
        deviceId: 'device-1',
        deviceName: 'iPhone',
        expiresAt: new Date('2026-01-31T12:00:00.000Z'),
        revokedAt: null,
        rotatedAt: null,
      });

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        phoneE164: '+919999999999',
        email: null,
        fullName: null,
        kycStatus: 'NONE',
        status: 'ACTIVE',
        createdAt: new Date('2026-01-01T12:00:00.000Z'),
      });

      const result = await useCases.refreshTokens({ refreshToken });

      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
      expect(result.refreshToken).not.toBe(refreshToken);
      expect(mockPrisma.session.create).toHaveBeenCalled();
      expect(mockPrisma.session.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'session-1' }, data: { revokedAt: expect.any(Date) } })
      );
    });

    it('should reject reused refresh token', async () => {
      const { generateId } = await import('../src/utils/ids');
      const { hashToken } = await import('../src/utils/crypto');
      const refreshToken = generateId();
      const refreshHash = await hashToken(refreshToken, 'test-secret-key-for-testing-only-32chars!!');

      mockPrisma.session.findUnique.mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
        familyId: 'family-1',
        refreshHash: refreshHash,
        expiresAt: new Date('2026-01-31T12:00:00.000Z'),
        revokedAt: new Date('2026-01-01T12:00:00.000Z'), // Already revoked
      });

      await expect(useCases.refreshTokens({ refreshToken }))
        .rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    });

    it('should reject expired refresh token', async () => {
      const { generateId } = await import('../src/utils/ids');
      const { hashToken } = await import('../src/utils/crypto');
      const refreshToken = generateId();
      const refreshHash = await hashToken(refreshToken, 'test-secret-key-for-testing-only-32chars!!');

      mockPrisma.session.findUnique.mockResolvedValue({
        id: 'session-1',
        refreshHash: refreshHash,
        expiresAt: new Date('2025-12-31T12:00:00.000Z'), // Expired
        revokedAt: null,
      });

      await expect(useCases.refreshTokens({ refreshToken }))
        .rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  describe('revokeSession', () => {
    it('should revoke specific session', async () => {
      mockPrisma.session.findUnique.mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
        revokedAt: null,
      });

      await useCases.revokeSession({ sessionId: 'session-1', userId: 'user-1' });

      expect(mockPrisma.session.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'session-1' }, data: { revokedAt: expect.any(Date) } })
      );
    });

    it('should reject revoking another user session', async () => {
      mockPrisma.session.findUnique.mockResolvedValue({
        id: 'session-1',
        userId: 'user-2',
        revokedAt: null,
      });

      await expect(useCases.revokeSession({ sessionId: 'session-1', userId: 'user-1' }))
        .rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('getCapabilities', () => {
    it('should return correct capabilities for basic user', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        phoneVerifiedAt: new Date(),
        emailVerifiedAt: new Date(),
        kycStatus: 'NONE',
      });

      mockPrisma.vehicle.findFirst.mockResolvedValue({
        id: 'vehicle-1',
        verifiedAt: new Date(),
      });

      mockPrisma.hostProfile.findUnique.mockResolvedValue(null);

      const caps = await useCases.getCapabilities({ userId: 'user-1' });

      expect(caps.canBook).toBe(true);
      expect(caps.canList).toBe(false);
      expect(caps.maxBookingValuePaise).toBe(50000);
      expect(caps.maxActiveBookings).toBe(2);
    });

    it('should return higher limits for KYC verified user', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        phoneVerifiedAt: new Date(),
        emailVerifiedAt: new Date(),
        kycStatus: 'VERIFIED',
      });

      mockPrisma.vehicle.findFirst.mockResolvedValue({
        id: 'vehicle-1',
        verifiedAt: new Date(),
      });

      mockPrisma.hostProfile.findUnique.mockResolvedValue({
        payoutStatus: 'VERIFIED',
      });

      const caps = await useCases.getCapabilities({ userId: 'user-1' });

      expect(caps.canBook).toBe(true);
      expect(caps.canList).toBe(true);
      expect(caps.maxBookingValuePaise).toBe(10_000_000);
      expect(caps.maxActiveBookings).toBe(10);
    });
  });

  describe('email verification', () => {
    it('should create email verification challenge', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        emailVerifiedAt: null,
      });

      await useCases.startEmailVerification({ userId: 'user-1' });

      expect(mockPrisma.otpChallenge.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            target: 'test@example.com',
            channel: 'email',
          }),
        })
      );
    });

    it('should verify email token and update user', async () => {
      const { generateId } = await import('../src/utils/ids');
      const { hashToken } = await import('../src/utils/crypto');
      const token = generateId();
      const tokenHash = await hashToken(token, 'test-secret-key-for-testing-only-32chars!!');

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
      });

      mockPrisma.otpChallenge.findFirst.mockResolvedValue({
        id: 'challenge-1',
        codeHash: tokenHash,
        consumedAt: null,
        expiresAt: new Date('2026-01-02T12:00:00.000Z'),
      });

      await useCases.confirmEmailVerification({ userId: 'user-1', token });

      expect(mockPrisma.otpChallenge.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'challenge-1' }, data: { consumedAt: expect.any(Date) } })
      );
      expect(mockPrisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'user-1' }, data: { emailVerifiedAt: expect.any(Date) } })
      );
    });
  });
});