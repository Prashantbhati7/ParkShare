import { Request, Response, NextFunction } from 'express';
import { Redis } from 'ioredis';
import { DomainError, ERROR_CODES } from '../utils/errors';

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyGenerator?: (req: Request) => string;
  skipSuccessfulRequests?: boolean;
  skipFailedRequests?: boolean;
}

export function createRateLimiter(redis: Redis, config: RateLimitConfig) {
  const {
    windowMs,
    maxRequests,
    keyPrefix,
    keyGenerator = (req) => req.ip || 'unknown',
    skipSuccessfulRequests = false,
    skipFailedRequests = false,
  } = config;

  return async (req: Request, _res: Response, next: NextFunction) => {
    const key = `${keyPrefix}:${keyGenerator(req)}`;
    const now = Date.now();
    const windowStart = now - windowMs;

    const multi = redis.multi();
    multi.zremrangebyscore(key, 0, windowStart);
    multi.zcard(key);
    multi.zadd(key, now, `${now}-${Math.random()}`);
    multi.expire(key, Math.ceil(windowMs / 1000) + 1);

    const results = await multi.exec();
    const currentCount = (results?.[1]?.[1] as number) || 0;

    if (currentCount >= maxRequests) {
      const ttl = await redis.ttl(key);
      throw new DomainError('RATE_LIMITED', 'Rate limit exceeded', {
        retryAfter: [String(ttl > 0 ? ttl : Math.ceil(windowMs / 1000))],
      });
    }

    _res.setHeader('X-RateLimit-Limit', maxRequests);
    _res.setHeader('X-RateLimit-Remaining', Math.max(0, maxRequests - currentCount - 1));
    _res.setHeader('X-RateLimit-Reset', Math.ceil((now + windowMs) / 1000));

    const originalSend = _res.send;
    _res.send = function (body?: any): Response {
      if (skipSuccessfulRequests && _res.statusCode < 400) {
        redis.zrem(key, `${now}-${Math.random()}`).catch(() => {});
      } else if (skipFailedRequests && _res.statusCode >= 400) {
        redis.zrem(key, `${now}-${Math.random()}`).catch(() => {});
      }
      return originalSend.call(this, body);
    };

    next();
  };
}

function asExpressMiddleware(
  limiter: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction): Promise<void> =>
    Promise.resolve(limiter(req, res, next)).catch((err) => {
      next(err);
    });
}

export const rateLimiters = {
  global: (redis: Redis) => asExpressMiddleware(createRateLimiter(redis, {
    windowMs: 60_000,
    maxRequests: 100,
    keyPrefix: 'rl:global',
  })),

  auth: (redis: Redis) => asExpressMiddleware(createRateLimiter(redis, {
    windowMs: 60_000,
    maxRequests: 10,
    keyPrefix: 'rl:auth',
    keyGenerator: (req) => req.ip || 'unknown',
  })),

  otpRequest: (redis: Redis) => asExpressMiddleware(createRateLimiter(redis, {
    windowMs: 3600_000,
    maxRequests: 3,
    keyPrefix: 'rl:otp:request',
    keyGenerator: (req) => req.body?.phone || req.ip || 'unknown',
  })),

  otpVerify: (redis: Redis) => asExpressMiddleware(createRateLimiter(redis, {
    windowMs: 300_000,
    maxRequests: 5,
    keyPrefix: 'rl:otp:verify',
    keyGenerator: (req) => req.body?.phone || req.ip || 'unknown',
  })),

  search: (redis: Redis) => asExpressMiddleware(createRateLimiter(redis, {
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'rl:search',
    keyGenerator: (req) => req.ip || 'unknown',
  })),

  booking: (redis: Redis) => asExpressMiddleware(createRateLimiter(redis, {
    windowMs: 60_000,
    maxRequests: 5,
    keyPrefix: 'rl:booking',
    keyGenerator: (req) => (req as any).user?.id || req.ip || 'unknown',
  })),
};