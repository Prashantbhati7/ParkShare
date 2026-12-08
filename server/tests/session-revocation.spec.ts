import path from 'node:path';
import { createAccessToken } from '../src/utils/jwt';
import { IdentityUseCases } from '../src/services/identity.service';
import { authMiddleware } from '../src/middleware/auth.middleware';
import { FrozenClock } from '../src/utils/clock';

const KEYS_DIR = path.resolve(__dirname, '../../.keys');
const PRIV_KEY = path.join(KEYS_DIR, 'jwt.pem');
const PUB_KEY = path.join(KEYS_DIR, 'jwt.pub');

describe('Current session identification & immediate revocation enforcement', () => {
  it('marks only the matching familyId session as isCurrent in getUserSessions', async () => {
    const clock = new FrozenClock(new Date('2026-12-06T12:00:00.000Z'));
    const prisma: any = {
      session: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sess-current',
            familyId: 'fam-current',
            deviceId: 'dev-1',
            deviceName: 'MacBook Chrome',
            ip: null,
            userAgent: null,
            expiresAt: new Date('2027-01-01T00:00:00.000Z'),
            createdAt: clock.now(),
            revokedAt: null,
          },
          {
            id: 'sess-other',
            familyId: 'fam-other',
            deviceId: 'dev-2',
            deviceName: 'Phone Safari',
            ip: null,
            userAgent: null,
            expiresAt: new Date('2027-01-01T00:00:00.000Z'),
            createdAt: clock.now(),
            revokedAt: null,
          },
        ]),
      },
    };

    const useCases = new IdentityUseCases({
      prisma,
      redis: {},
      clock,
      config: { ADMIN_PHONES: '' },
      logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    } as any);

    const list = await useCases.getUserSessions({
      userId: 'user-1',
      currentSessionId: 'fam-current',
    } as any);

    expect(list).toHaveLength(2);
    expect((list[0] as any).isCurrent).toBe(true);
    expect((list[0] as any).familyId).toBe('fam-current');
    expect((list[1] as any).isCurrent).toBe(false);
  });

  it('revoking a session records Redis family blocklist and rejects active JWT immediately in authMiddleware', async () => {
    const clock = new FrozenClock(new Date('2026-12-06T12:00:00.000Z'));
    const redisStore = new Map<string, string>();
    const sessionRow: any = {
      id: 'sess-1',
      userId: 'user-1',
      familyId: 'family-1',
      revokedAt: null,
    };

    const prisma: any = {
      session: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) =>
          where.id === sessionRow.id ? { ...sessionRow } : null
        ),
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          if (where?.familyId === sessionRow.familyId && where?.revokedAt === null) {
            return sessionRow.revokedAt ? null : { ...sessionRow };
          }
          if (where?.familyId === sessionRow.familyId) {
            return { ...sessionRow };
          }
          return null;
        }),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          sessionRow.revokedAt = data.revokedAt;
          return { ...sessionRow };
        }),
      },
    };

    const redis: any = {
      get: jest.fn(async (key: string) => redisStore.get(key) ?? null),
      set: jest.fn(async (key: string, val: string) => {
        redisStore.set(key, val);
        return 'OK';
      }),
    };

    const container: any = {
      prisma,
      redis,
      clock,
      config: {
        JWT_PRIVATE_KEY_PATH: PRIV_KEY,
        JWT_PUBLIC_KEY_PATH: PUB_KEY,
        JWT_ACCESS_TTL_SEC: 900,
        ADMIN_PHONES: '',
      },
      logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    };

    const token = await createAccessToken(
      {
        sub: 'user-1',
        sid: 'family-1',
        aud: 'app',
        capabilities: ['booking'],
      },
      PRIV_KEY,
      900
    );

    const middleware = authMiddleware(container);
    const nextBefore = jest.fn();
    await middleware(
      { headers: { authorization: `Bearer ${token}` } } as any,
      {} as any,
      nextBefore
    );
    expect(nextBefore).toHaveBeenCalledWith();

    // Now revoke the session
    const useCases = new IdentityUseCases(container);
    await useCases.revokeSession({ sessionId: 'sess-1', userId: 'user-1' });

    const nextAfter = jest.fn();
    await middleware(
      { headers: { authorization: `Bearer ${token}` } } as any,
      {} as any,
      nextAfter
    );

    expect(nextAfter).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'UNAUTHENTICATED' })
    );
  });
});
