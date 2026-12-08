/**
 * Identity Module Integration Tests
 * Tests against real PostgreSQL and Redis
 */

import request from 'supertest';
import { generateId } from '../src/utils/ids';
import { hashOtp } from '../src/utils/crypto';

// Dynamic imports to allow test setup to configure env vars first
let createApp: typeof import('../src/index').createApp;
let createContainer: typeof import('../src/config/container').createContainer;

beforeAll(async () => {
  // Import after test setup has configured env vars
  const mainModule = await import('../src/index');
  const containerModule = await import('../src/config/container');
  createApp = mainModule.createApp;
  createContainer = containerModule.createContainer;
});

describe('Identity Module Integration', () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  let container: Awaited<ReturnType<typeof createContainer>>;
  const testPhone = '+919999999999';
  const testCode = '123456';

  beforeAll(async () => {
    // Create container with test environment (set by jest.int.setup.cjs)
    container = await createContainer();
    app = await createApp();
  });

  afterAll(async () => {
    // Cleanup
    await container.prisma.otpChallenge.deleteMany({ where: { target: testPhone } });
    await container.prisma.session.deleteMany({ where: { user: { phoneE164: testPhone } } });
    await container.prisma.user.deleteMany({ where: { phoneE164: testPhone } });
    await container.prisma.$disconnect();
    await container.redis.quit();
  });

  describe('OTP Flow', () => {
    it('should request OTP and return 202', async () => {
      const res = await request(app)
        .post('/v1/auth/otp/request')
        .send({ phone: testPhone, deviceId: 'test-device' })
        .expect(202);

      expect(res.body.message).toBe('OTP sent');
    });

    it('should rate limit OTP requests', async () => {
      // Make 3 requests (limit is 3 per hour)
      for (let i = 0; i < 3; i++) {
        await request(app)
          .post('/v1/auth/otp/request')
          .send({ phone: testPhone })
          .expect(202);
      }

      // 4th request should be rate limited
      await request(app)
        .post('/v1/auth/otp/request')
        .send({ phone: testPhone })
        .expect(429);
    });

    it('should verify OTP and return tokens', async () => {
      // First, create a valid OTP in database
      const codeHash = await hashOtp(testCode, container.config.OTP_HMAC_SECRET);
      await container.prisma.otpChallenge.create({
        data: {
          target: testPhone,
          channel: 'sms',
          codeHash: codeHash,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });

      const res = await request(app)
        .post('/v1/auth/otp/verify')
        .send({ phone: testPhone, code: testCode, deviceId: 'test-device' })
        .expect(200);

      expect(res.body).toHaveProperty('accessToken');
      expect(res.body).toHaveProperty('refreshToken');
      expect(res.body.user).toHaveProperty('id');
      expect(res.body.user.phoneE164).toBe(testPhone);
    });

    it('should reject invalid OTP', async () => {
      await request(app)
        .post('/v1/auth/otp/verify')
        .send({ phone: testPhone, code: 'wrong', deviceId: 'test-device' })
        .expect(400);
    });
  });

  describe('Token Refresh', () => {
    let refreshToken: string;

    beforeAll(async () => {
      // Create a valid session
      const codeHash = await hashOtp(testCode, container.config.OTP_HMAC_SECRET);
      await container.prisma.otpChallenge.create({
        data: {
          target: testPhone,
          channel: 'sms',
          codeHash: codeHash,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });

      const res = await request(app)
        .post('/v1/auth/otp/verify')
        .send({ phone: testPhone, code: testCode, deviceId: 'test-device' })
        .expect(200);

      refreshToken = res.body.refreshToken;
    });

    it('should rotate refresh token', async () => {
      const res = await request(app)
        .post('/v1/auth/token/refresh')
        .send({ refreshToken })
        .expect(200);

      expect(res.body).toHaveProperty('accessToken');
      expect(res.body).toHaveProperty('refreshToken');
      expect(res.body.refreshToken).not.toBe(refreshToken);
    });

    it('should reject reused refresh token', async () => {
      await request(app)
        .post('/v1/auth/token/refresh')
        .send({ refreshToken })
        .expect(401);
    });
  });

  describe('Protected Endpoints', () => {
    let accessToken: string;

    beforeAll(async () => {
      const codeHash = await hashOtp(testCode, container.config.OTP_HMAC_SECRET);
      await container.prisma.otpChallenge.create({
        data: {
          target: testPhone,
          channel: 'sms',
          codeHash: codeHash,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });

      const res = await request(app)
        .post('/v1/auth/otp/verify')
        .send({ phone: testPhone, code: testCode, deviceId: 'test-device' })
        .expect(200);

      accessToken = res.body.accessToken;
    });

    it('should get user profile', async () => {
      const res = await request(app)
        .get('/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(res.body.phoneE164).toBe(testPhone);
    });

    it('should get user sessions', async () => {
      const res = await request(app)
        .get('/v1/auth/sessions')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(Array.isArray(res.body.items)).toBe(true);
    });

    it('should get capabilities', async () => {
      const res = await request(app)
        .get('/v1/auth/me/verification')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(res.body).toHaveProperty('capabilities');
      expect(res.body.capabilities).toHaveProperty('canBook');
    });

    it('should reject unauthenticated requests', async () => {
      await request(app)
        .get('/v1/auth/me')
        .expect(401);
    });
  });

  describe('Vehicle CRUD', () => {
    let accessToken: string;

    beforeAll(async () => {
      const codeHash = await hashOtp(testCode, container.config.OTP_HMAC_SECRET);
      await container.prisma.otpChallenge.create({
        data: {
          target: testPhone,
          channel: 'sms',
          codeHash: codeHash,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });

      const res = await request(app)
        .post('/v1/auth/otp/verify')
        .send({ phone: testPhone, code: testCode, deviceId: 'test-device' })
        .expect(200);

      accessToken = res.body.accessToken;
    });

    it('should create vehicle', async () => {
      const res = await request(app)
        .post('/v1/auth/me/vehicles')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          registrationNo: 'KA01AB1234',
          class: 'HATCHBACK',
          heightCm: 150,
          widthCm: 170,
          lengthCm: 400,
        })
        .expect(201);

      expect(res.body.registrationNo).toBe('KA01AB1234');
      expect(res.body.class).toBe('HATCHBACK');
    });

    it('should list vehicles', async () => {
      const res = await request(app)
        .get('/v1/auth/me/vehicles')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(Array.isArray(res.body.items)).toBe(true);
      expect(res.body.items.length).toBeGreaterThan(0);
    });

    it('should update vehicle', async () => {
      // Get vehicle ID from list
      const listRes = await request(app)
        .get('/v1/auth/me/vehicles')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const vehicleId = listRes.body.items[0].id;

      const res = await request(app)
        .patch(`/v1/auth/me/vehicles/${vehicleId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ class: 'SEDAN' })
        .expect(200);

      expect(res.body.class).toBe('SEDAN');
    });

    it('should delete vehicle', async () => {
      const listRes = await request(app)
        .get('/v1/auth/me/vehicles')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const vehicleId = listRes.body.items[0].id;

      await request(app)
        .delete(`/v1/auth/me/vehicles/${vehicleId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      // Verify deleted
      const listRes2 = await request(app)
        .get('/v1/auth/me/vehicles')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(listRes2.body.items.find((v: any) => v.id === vehicleId)).toBeUndefined();
    });
  });
});