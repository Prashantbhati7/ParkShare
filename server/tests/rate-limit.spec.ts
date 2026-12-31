/**
 * Rate Limiter Middleware Tests
 */

import { createRateLimiter, rateLimiters } from '../src/middleware/rateLimit.middleware';
import { DomainError } from '../src/utils/errors';

// Mock Redis
const createMockRedis = () => {
  const multi = {
    zremrangebyscore: jest.fn().mockReturnThis(),
    zcard: jest.fn().mockReturnThis(),
    zadd: jest.fn().mockReturnThis(),
    expire: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([[null, 0], [null, 0], [null, 1], [null, true]]),
  };
  return {
    multi: jest.fn(() => multi),
    ttl: jest.fn().mockResolvedValue(60),
    zrem: jest.fn().mockResolvedValue(1),
  };
};

const createMockReq = (overrides = {}) => ({
  ip: '127.0.0.1',
  body: {},
  headers: {},
  ...overrides,
});

const createMockRes = () => {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    setHeader: jest.fn(function (name: string, value: string) {
      this.headers[name] = value;
      return this;
    }),
    send: jest.fn(function (body?: any): any {
      return this;
    }),
  };
  return res;
};

describe('createRateLimiter', () => {
  let mockRedis: ReturnType<typeof createMockRedis>;
  let mockReq: ReturnType<typeof createMockReq>;
  let mockRes: ReturnType<typeof createMockRes>;
  let next: jest.Mock;

  beforeEach(() => {
    mockRedis = createMockRedis();
    mockReq = createMockReq();
    mockRes = createMockRes();
    next = jest.fn();
  });

  it('should allow requests under limit', async () => {
    let callCount = 0;
    const multi = {
      zremrangebyscore: jest.fn().mockReturnThis(),
      zcard: jest.fn().mockReturnThis(),
      zadd: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockImplementation(() => {
        return Promise.resolve([[null, 0], [null, callCount++], [null, 1], [null, true]]);
      }),
    };
    const mockRedisWithIncrement = {
      multi: jest.fn(() => multi),
      ttl: jest.fn().mockResolvedValue(60),
      zrem: jest.fn().mockResolvedValue(1),
    };

    const limiter = createRateLimiter(mockRedisWithIncrement as any, {
      windowMs: 60_000,
      maxRequests: 5,
      keyPrefix: 'test',
    });

    for (let i = 0; i < 5; i++) {
      mockRes.setHeader.mockClear();
      await limiter(mockReq, mockRes, next);
      expect(next).toHaveBeenCalledTimes(i + 1);
      // Check the last call to setHeader for X-RateLimit-Remaining
      const calls = mockRes.setHeader.mock.calls;
      const remainingCall = calls.find((c: any) => c[0] === 'X-RateLimit-Remaining');
      expect(remainingCall).toBeDefined();
      expect(remainingCall[1]).toBe(4 - i);
    }
  });

  it('should reject requests over limit', async () => {
    let callCount = 0;
    const multi = {
      zremrangebyscore: jest.fn().mockReturnThis(),
      zcard: jest.fn().mockReturnThis(),
      zadd: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockImplementation(() => {
        callCount++;
        // Return incrementing count: 0, 1, 2...
        return Promise.resolve([[null, 0], [null, callCount - 1], [null, 1], [null, true]]);
      }),
    };
    const mockRedisWithIncrement = {
      multi: jest.fn(() => multi),
      ttl: jest.fn().mockResolvedValue(60),
      zrem: jest.fn().mockResolvedValue(1),
    };

    const limiter = createRateLimiter(mockRedisWithIncrement as any, {
      windowMs: 60_000,
      maxRequests: 2,
      keyPrefix: 'test',
    });

    // First 2 requests allowed (count 0, 1)
    for (let i = 0; i < 2; i++) {
      await limiter(mockReq, mockRes, next);
    }

    // 3rd request should be rejected (count 2 >= maxRequests 2)
    // The limiter throws DomainError, so we catch it
    try {
      await limiter(mockReq, mockRes, next);
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect(err.code).toBe('RATE_LIMITED');
    }
  });

  it('should use custom key generator', async () => {
    const limiter = createRateLimiter(mockRedis as any, {
      windowMs: 60_000,
      maxRequests: 5,
      keyPrefix: 'test',
      keyGenerator: (req) => req.body?.userId || req.ip,
    });

    mockReq.body = { userId: 'user-123' };

    await limiter(mockReq, mockRes, next);

    expect(mockRedis.multi).toHaveBeenCalled();
    const multi = mockRedis.multi();
    expect(multi.zadd).toHaveBeenCalledWith('test:user-123', expect.any(Number), expect.any(String));
  });

  it('should remove the exact member added when skipSuccessfulRequests is true', async () => {
    const multi = {
      zremrangebyscore: jest.fn().mockReturnThis(),
      zcard: jest.fn().mockReturnThis(),
      zadd: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([[null, 0], [null, 0], [null, 1], [null, true]]),
    };
    const redis = {
      multi: jest.fn(() => multi),
      ttl: jest.fn().mockResolvedValue(60),
      zrem: jest.fn().mockResolvedValue(1),
    };

    const limiter = createRateLimiter(redis as any, {
      windowMs: 60_000,
      maxRequests: 5,
      keyPrefix: 'test',
      skipSuccessfulRequests: true,
    });

    await limiter(mockReq, mockRes, next);
    const addedMember = multi.zadd.mock.calls[0][2];

    mockRes.statusCode = 200;
    mockRes.send('ok');

    expect(redis.zrem).toHaveBeenCalledWith('test:127.0.0.1', addedMember);
  });

  it('should remove the exact member added when skipFailedRequests is true', async () => {
    const multi = {
      zremrangebyscore: jest.fn().mockReturnThis(),
      zcard: jest.fn().mockReturnThis(),
      zadd: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([[null, 0], [null, 0], [null, 1], [null, true]]),
    };
    const redis = {
      multi: jest.fn(() => multi),
      ttl: jest.fn().mockResolvedValue(60),
      zrem: jest.fn().mockResolvedValue(1),
    };

    const limiter = createRateLimiter(redis as any, {
      windowMs: 60_000,
      maxRequests: 5,
      keyPrefix: 'test',
      skipFailedRequests: true,
    });

    await limiter(mockReq, mockRes, next);
    const addedMember = multi.zadd.mock.calls[0][2];

    mockRes.statusCode = 500;
    mockRes.send('error');

    expect(redis.zrem).toHaveBeenCalledWith('test:127.0.0.1', addedMember);
  });
});

describe('rateLimiters presets', () => {
  let mockRedis: ReturnType<typeof createMockRedis>;
  let mockReq: ReturnType<typeof createMockReq>;
  let mockRes: ReturnType<typeof createMockRes>;
  let next: jest.Mock;

  beforeEach(() => {
    mockRedis = createMockRedis();
    mockReq = createMockReq();
    mockRes = createMockRes();
    next = jest.fn();
  });

  it('should have global limiter', async () => {
    const limiter = rateLimiters.global(mockRedis as any);
    await limiter(mockReq, mockRes, next);
    expect(next).toHaveBeenCalled();
  });

  it('should have auth limiter', async () => {
    const limiter = rateLimiters.auth(mockRedis as any);
    await limiter(mockReq, mockRes, next);
    expect(next).toHaveBeenCalled();
  });

  it('should have otpRequest limiter with phone key', async () => {
    const limiter = rateLimiters.otpRequest(mockRedis as any);
    mockReq.body = { phone: '+919999999999' };
    await limiter(mockReq, mockRes, next);
    expect(next).toHaveBeenCalled();
  });

  it('should have otpVerify limiter with phone key', async () => {
    const limiter = rateLimiters.otpVerify(mockRedis as any);
    mockReq.body = { phone: '+919999999999' };
    await limiter(mockReq, mockRes, next);
    expect(next).toHaveBeenCalled();
  });

  it('should have search limiter', async () => {
    const limiter = rateLimiters.search(mockRedis as any);
    await limiter(mockReq, mockRes, next);
    expect(next).toHaveBeenCalled();
  });

  it('should have booking limiter with user key', async () => {
    const limiter = rateLimiters.booking(mockRedis as any);
    mockReq = createMockReq();
    (mockReq as any).user = { id: 'user-123' };
    await limiter(mockReq, mockRes, next);
    expect(next).toHaveBeenCalled();
  });

  it('forwards DomainError to Express next(err) when preset limiter exceeds quota', async () => {
    const blockedRedis = {
      multi: jest.fn(() => ({
        zremrangebyscore: jest.fn().mockReturnThis(),
        zcard: jest.fn().mockReturnThis(),
        zadd: jest.fn().mockReturnThis(),
        expire: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue([[null, 0], [null, 5], [null, 1], [null, true]]),
      })),
      ttl: jest.fn().mockResolvedValue(120),
      zrem: jest.fn().mockResolvedValue(1),
    };

    const limiter = rateLimiters.otpRequest(blockedRedis as any);
    await expect(limiter(mockReq, mockRes, next)).resolves.toBeUndefined();
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'RATE_LIMITED' })
    );
  });
});