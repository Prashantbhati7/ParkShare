/**
 * Google OAuth Config, OAuth Error Mapping, and Phone Mock Verification Tests
 */

import express from 'express';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Duplex } from 'node:stream';
import type { Container } from '../src/config/container';
import { FrozenClock } from '../src/utils/clock';
import { errorMiddleware } from '../src/middleware/error.middleware';
import { createAuthRoutes } from '../src/routes/auth.routes';
import { IdentityUseCases } from '../src/services/identity.service';
import { createIdentityFacade } from '../src/services/identity.service';
import { createCapabilityFacade } from '../src/services/capability.service';
import { createVerificationFacade } from '../src/services/verification.service';

class MockSocket extends Duplex {
  public remoteAddress = '127.0.0.1';
  override _read() {}
  override _write(_chunk: any, _encoding: BufferEncoding, cb: (err?: Error | null) => void) {
    cb();
  }
}

async function dispatch(
  app: express.Express,
  options: { method: string; url: string; body?: unknown }
): Promise<{ status: number; body: any }> {
  const socket = new MockSocket();
  const req = new IncomingMessage(socket as any);
  req.method = options.method;
  req.url = options.url;
  const headers: Record<string, string> = {};
  const rawBody = options.body !== undefined ? JSON.stringify(options.body) : null;
  if (rawBody !== null) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = String(Buffer.byteLength(rawBody));
  }
  req.headers = headers;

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
      resolve({ status: res.statusCode, body: text ? JSON.parse(text) : undefined });
      return result;
    }) as any;
    app(req as any, res as any, (err?: any) => {
      if (err) reject(err);
    });
    if (rawBody !== null) req.push(rawBody);
    req.push(null);
  });
}

describe('Google OAuth & Phone Mock Verification', () => {
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as any;

  function makeRedisMock() {
    const exec = jest.fn().mockResolvedValue([
      [null, 0],
      [null, 0],
      [null, 1],
      [null, 1],
    ]);
    return {
      multi: jest.fn().mockReturnValue({
        zremrangebyscore: jest.fn().mockReturnThis(),
        zcard: jest.fn().mockReturnThis(),
        zadd: jest.fn().mockReturnThis(),
        expire: jest.fn().mockReturnThis(),
        exec,
      }),
      zrem: jest.fn().mockResolvedValue(1),
      ttl: jest.fn().mockResolvedValue(60),
    };
  }

  it('exposes GET /v1/auth/oauth/config reflecting GOOGLE_CLIENT_ID', async () => {
    const container = {
      config: { GOOGLE_CLIENT_ID: 'client-id-123.apps.googleusercontent.com' },
      redis: makeRedisMock(),
      getIdentityFacade: () => ({}),
    } as unknown as Container;

    const app = express();
    app.use('/v1/auth', createAuthRoutes(container));
    app.use(errorMiddleware(logger));

    const res = await dispatch(app, { method: 'GET', url: '/v1/auth/oauth/config' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      googleEnabled: true,
      googleClientId: 'client-id-123.apps.googleusercontent.com',
    });
  });

  it('rejects startOAuth with VALIDATION_FAILED when GOOGLE_CLIENT_ID is empty', async () => {
    const container = {
      prisma: {},
      config: { GOOGLE_CLIENT_ID: '', APPLE_CLIENT_ID: '' },
      clock: new FrozenClock(new Date('2026-12-06T00:00:00.000Z')),
      logger,
    } as unknown as Container;

    const useCases = new IdentityUseCases(container);
    await expect(
      useCases.startOAuth({ provider: 'google', idToken: 'fake-token', deviceId: 'dev-1' })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('rejects startOAuth with UNAUTHENTICATED when Google token verification fails', async () => {
    const jose = await import('jose');
    (jose.jwtVerify as jest.Mock).mockRejectedValueOnce(new Error('Invalid Compact JWS'));

    const container = {
      prisma: {},
      config: { GOOGLE_CLIENT_ID: 'client-id-123.apps.googleusercontent.com', APPLE_CLIENT_ID: '' },
      clock: new FrozenClock(new Date('2026-12-06T00:00:00.000Z')),
      logger,
    } as unknown as Container;

    const useCases = new IdentityUseCases(container);
    await expect(
      useCases.startOAuth({ provider: 'google', idToken: 'not-a-jwt', deviceId: 'dev-1' })
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('allows Google-signed-in users to mock-verify a phone number in demo mode', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const now = new Date('2026-12-06T00:00:00.000Z');
    const dbUser = {
      id: userId,
      phoneE164: null as string | null,
      email: 'google.user@gmail.com',
      fullName: 'Google User',
      phoneVerifiedAt: null as Date | null,
      emailVerifiedAt: now,
      kycStatus: 'NONE',
      kycVerifiedAt: null,
      status: 'ACTIVE',
    };

    const prismaMock: any = {
      user: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id === userId) return dbUser;
          if (where.phoneE164 === '+919999999999') return { id: 'other-user' };
          return null;
        }),
        update: jest.fn(async ({ data }: any) => {
          Object.assign(dbUser, data);
          return dbUser;
        }),
      },
      hostProfile: { findUnique: jest.fn().mockResolvedValue(null) },
      vehicle: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'v1',
          verifiedAt: now,
        }),
      },
    };

    const container: any = {
      prisma: prismaMock,
      clock: new FrozenClock(now),
      config: { ALLOW_DEMO_VERIFICATION: true, ADMIN_PHONES: '' },
      logger,
    };
    container.getIdentityFacade = () => createIdentityFacade(container);
    container.getCapabilityFacade = () => createCapabilityFacade(container);

    const facade = createVerificationFacade(container);

    // Reject duplicate phone belonging to another user
    await expect(
      facade.mockVerifyPhone({ userId, phone: '+919999999999' })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    // Succeed with a free phone number and unlock canBook
    const result = await facade.mockVerifyPhone({ userId, phone: '+919876543210' });
    expect(result.verified).toBe(true);
    expect(result.user.phoneE164).toBe('+919876543210');
    expect(result.capabilities.verificationFlags.phoneVerified).toBe(true);
    expect(result.capabilities.canBook).toBe(true);
  });
});
