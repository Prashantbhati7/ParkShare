import express from 'express';
import fs from 'node:fs/promises';
import { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Duplex } from 'node:stream';
import { createCorsMiddleware, parseCorsOrigins } from '../src/config/cors';
import { errorMiddleware } from '../src/middleware/error.middleware';
import { jsonBigIntReplacer } from '../src/utils/serialization';
import { processRefundOutbox, startInProcessSweeper } from '../src/jobs/sweeper.job';
import { registerRoutes } from '../src/routes/index';
import { createApp } from '../src/index';
import type { Container } from '../src/config/container';

describe('Core Config, CORS, Sweeper, and Express Wiring', () => {
  describe('config (actual module)', () => {
    const actualConfigModule = jest.requireActual<typeof import('../src/config/env')>(
      '../src/config/env'
    );
    const originalEnv = { ...process.env };

    afterEach(() => {
      process.env = { ...originalEnv };
      actualConfigModule.resetConfigCache();
    });

    it('parses .env content with quotes and inline comments and loads with override=false', async () => {
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'parkshare-env-'));
      const envPath = path.join(tempDir, '.env');
      await fs.writeFile(
        envPath,
        [
          '# Comment line',
          'PARKSHARE_TEST_A=hello   # trailing comment',
          'PARKSHARE_TEST_B="quoted # value"',
          'PARKSHARE_TEST_EXISTING=from_file',
        ].join('\n'),
        'utf-8'
      );

      try {
        delete process.env['PARKSHARE_TEST_A'];
        delete process.env['PARKSHARE_TEST_B'];
        process.env['PARKSHARE_TEST_EXISTING'] = 'from_env';

        const loaded = actualConfigModule.loadEnvFile(envPath, { override: false });
        expect(loaded).toBe(true);
        expect(process.env['PARKSHARE_TEST_A']).toBe('hello');
        expect(process.env['PARKSHARE_TEST_B']).toBe('quoted # value');
        expect(process.env['PARKSHARE_TEST_EXISTING']).toBe('from_env');
      } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
      }
    });

    it('validates minimal env with optional GOOGLE_*/APPLE_*/S3_* omitted and boolean flags parsed accurately', () => {
      process.env = {
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/parkshare',
        REDIS_URL: 'redis://localhost:6379',
        JWT_PRIVATE_KEY_PATH: './.keys/jwt.pem',
        JWT_PUBLIC_KEY_PATH: './.keys/jwt.pub',
        OTP_HMAC_SECRET: '12345678901234567890123456789012',
        RAZORPAY_KEY_ID: 'rzp_test_123',
        RAZORPAY_KEY_SECRET: 'secret',
        RAZORPAY_WEBHOOK_SECRET: 'whsec_123',
        EMAIL_SMTP_URL: 'smtp://localhost:1025',
        EXPOSE_DEV_OTP: 'false',
        ALLOW_DEMO_PAYMENTS: 'true',
        ENABLE_IN_PROCESS_JOBS: 'false',
      };

      actualConfigModule.resetConfigCache();
      const parsed = actualConfigModule.getConfig();

      expect(parsed.STORAGE_PROVIDER).toBe('local');
      expect(parsed.GOOGLE_MAPS_API_KEY).toBeUndefined();
      expect(parsed.GOOGLE_CLIENT_ID).toBe('');
      expect(parsed.APPLE_CLIENT_ID).toBe('');
      expect(parsed.S3_ENDPOINT).toBeUndefined();
      expect(parsed.EXPOSE_DEV_OTP).toBe(false);
      expect(parsed.ALLOW_DEMO_PAYMENTS).toBe(true);
      expect(parsed.ENABLE_IN_PROCESS_JOBS).toBe(false);
      expect(parsed.ADMIN_PHONES).toBe('');
    });
  });

  describe('CORS middleware', () => {
    const createMockRes = () => {
      const headers: Record<string, string> = {};
      return {
        statusCode: 200,
        headers,
        ended: false,
        setHeader(name: string, value: string) {
          headers[name] = value;
        },
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        end() {
          this.ended = true;
          return this;
        },
      };
    };

    it('parses CORS_ORIGINS, sets headers for allowed origins, handles OPTIONS, and omits headers for disallowed origins', () => {
      expect(parseCorsOrigins('http://localhost:3001, http://localhost:8081')).toEqual([
        'http://localhost:3001',
        'http://localhost:8081',
      ]);
      expect(parseCorsOrigins('*')).toBe('*');

      const middleware = createCorsMiddleware('http://localhost:3001,http://localhost:8081');

      const allowedRes = createMockRes();
      const nextAllowed = jest.fn();
      middleware(
        { method: 'GET', headers: { origin: 'http://localhost:3001' } } as any,
        allowedRes as any,
        nextAllowed
      );
      expect(allowedRes.headers['Access-Control-Allow-Origin']).toBe('http://localhost:3001');
      expect(allowedRes.headers['Access-Control-Allow-Credentials']).toBe('true');
      expect(nextAllowed).toHaveBeenCalledTimes(1);

      const disallowedRes = createMockRes();
      const nextDisallowed = jest.fn();
      middleware(
        { method: 'GET', headers: { origin: 'https://evil.example.com' } } as any,
        disallowedRes as any,
        nextDisallowed
      );
      expect(disallowedRes.headers['Access-Control-Allow-Origin']).toBeUndefined();
      expect(nextDisallowed).toHaveBeenCalledTimes(1);

      const preflightRes = createMockRes();
      const nextPreflight = jest.fn();
      middleware(
        { method: 'OPTIONS', headers: { origin: 'http://localhost:8081' } } as any,
        preflightRes as any,
        nextPreflight
      );
      expect(preflightRes.statusCode).toBe(204);
      expect(preflightRes.ended).toBe(true);
      expect(nextPreflight).not.toHaveBeenCalled();
    });
  });

  describe('startInProcessSweeper', () => {
    it('skips running jobs when NODE_ENV is test', async () => {
      const expireStaleHolds = jest.fn();
      const mockContainer = {
        config: { NODE_ENV: 'test' },
        logger: { error: jest.fn() },
        getBookingFacade: () => ({ expireStaleHolds }),
        getPayoutsFacade: () => ({}),
      } as unknown as Container;

      const handle = startInProcessSweeper(mockContainer, 1000);
      await handle.runOnce();
      handle.stop();

      expect(expireStaleHolds).not.toHaveBeenCalled();
    });

    it('runs booking and payout sweeps and isolates step failures', async () => {
      const expireStaleHolds = jest.fn().mockRejectedValue(new Error('db busy'));
      const advanceLifecycle = jest.fn().mockResolvedValue({ activated: 1, completed: 0 });
      const schedulePayouts = jest.fn().mockResolvedValue({ scheduled: 2, failed: 0 });
      const processPayoutBatch = jest.fn().mockResolvedValue({ processed: 2, failed: 0 });
      const errorLogger = jest.fn();

      const mockContainer = {
        config: { NODE_ENV: 'development' },
        logger: { error: errorLogger },
        getBookingFacade: () => ({ expireStaleHolds, advanceLifecycle }),
        getPayoutsFacade: () => ({ schedulePayouts, processPayoutBatch }),
      } as unknown as Container;

      const handle = startInProcessSweeper(mockContainer, 60_000);
      await handle.runOnce();
      handle.stop();

      expect(expireStaleHolds).toHaveBeenCalledTimes(1);
      expect(errorLogger).toHaveBeenCalledTimes(1);
      expect(advanceLifecycle).toHaveBeenCalledTimes(1);
      expect(schedulePayouts).toHaveBeenCalledTimes(1);
      expect(processPayoutBatch).toHaveBeenCalledTimes(1);
    });

    it('processes pending refund.requested outbox events, skips zero refunds, and caps fatal validation errors', async () => {
      const now = new Date('2026-03-01T12:00:00.000Z');
      const initiateRefund = jest.fn().mockResolvedValue({ id: 'rfnd-1', status: 'PROCESSED' });
      const outboxUpdate = jest.fn().mockResolvedValue({});
      const outboxFindMany = jest.fn().mockResolvedValue([
        {
          id: 1n,
          aggregateType: 'booking',
          aggregateId: 'bkg-1',
          type: 'refund.requested',
          payload: { bookingId: 'bkg-1', refundPaise: 5000, reason: 'Cancelled by renter' },
          attempts: 0,
        },
        {
          id: 2n,
          aggregateType: 'booking',
          aggregateId: 'bkg-2',
          type: 'refund.requested',
          payload: { bookingId: 'bkg-2', refundPaise: 0, reason: 'Late cancel' },
          attempts: 0,
        },
        {
          id: 3n,
          aggregateType: 'booking',
          aggregateId: 'bkg-missing-pay',
          type: 'refund.requested',
          payload: { bookingId: 'bkg-missing-pay', refundPaise: 3000 },
          attempts: 0,
        },
      ]);
      const paymentFindFirst = jest.fn().mockImplementation(async ({ where }: any) => {
        if (where.bookingId === 'bkg-1') {
          return { id: 'pay-1', bookingId: 'bkg-1', status: 'PARTIALLY_REFUNDED' };
        }
        return null;
      });
      const errorLogger = jest.fn();

      const mockContainer = {
        config: { NODE_ENV: 'development' },
        clock: { now: () => now },
        logger: { error: errorLogger },
        prisma: {
          outboxEvent: {
            findMany: outboxFindMany,
            update: outboxUpdate,
          },
          payment: {
            findFirst: paymentFindFirst,
          },
        },
        getBookingFacade: () => ({}),
        getPayoutsFacade: () => ({}),
        getPaymentsFacade: () => ({ initiateRefund }),
        getPricingFacade: () => ({}),
      } as unknown as Container;

      const handle = startInProcessSweeper(mockContainer, 60_000);
      await handle.runOnce();
      handle.stop();

      expect(initiateRefund).toHaveBeenCalledTimes(1);
      expect(initiateRefund).toHaveBeenCalledWith({
        bookingId: 'bkg-1',
        paymentId: 'pay-1',
        amountPaise: 5000,
        reason: 'Cancelled by renter',
        type: 'CANCELLATION',
      });
      expect(outboxUpdate).toHaveBeenCalledWith({
        where: { id: 1n },
        data: { dispatchedAt: now },
      });
      expect(outboxUpdate).toHaveBeenCalledWith({
        where: { id: 2n },
        data: { dispatchedAt: now },
      });
      expect(outboxUpdate).toHaveBeenCalledWith({
        where: { id: 3n },
        data: { attempts: 5 },
      });

      // Transient error increments attempts by 1 instead of fatal-capping
      const transientUpdate = jest.fn().mockResolvedValue({});
      const transientRes = await processRefundOutbox({
        config: { NODE_ENV: 'development' },
        clock: { now: () => now },
        logger: { error: jest.fn() },
        prisma: {
          outboxEvent: {
            findMany: jest.fn().mockResolvedValue([
              {
                id: 4n,
                aggregateType: 'booking',
                aggregateId: 'bkg-4',
                type: 'refund.requested',
                payload: { bookingId: 'bkg-4', paymentId: 'pay-4', amountPaise: 1200 },
                attempts: 1,
              },
            ]),
            update: transientUpdate,
          },
        },
        getPaymentsFacade: () => ({
          initiateRefund: jest.fn().mockRejectedValue(new Error('gateway timeout')),
        }),
      } as unknown as Container);
      expect(transientRes).toEqual({ processed: 0, failed: 1 });
      expect(transientUpdate).toHaveBeenCalledWith({
        where: { id: 4n },
        data: { attempts: { increment: 1 } },
      });
    });
  });

  describe('createApp and registerRoutes', () => {
    it('skips failing route mounts safely without crashing', () => {
      const apiRouter = express.Router();
      const warn = jest.fn();

      expect(() =>
        registerRoutes(apiRouter, { logger: { warn } } as unknown as Container)
      ).not.toThrow();
      expect(warn).toHaveBeenCalled();
    });

    it('boots Express app with BigInt replacer, 10mb JSON limit, and safely initializes implemented facades', async () => {
      const app = await createApp();
      expect(app.get('json replacer')).toBe(jsonBigIntReplacer);

      // Verify express.json({ limit: '10mb' }) accepts >100KB JSON payloads (e.g. base64 photo dataUrl)
      // Mounted outside /v1 so the global Redis rate limiter is not invoked in unit tests
      app.post('/test-large-json', (req, res) => {
        res.status(200).json({ length: req.body?.dataUrl?.length ?? 0 });
      });

      const largePayload = JSON.stringify({ dataUrl: `data:image/png;base64,${'A'.repeat(200_000)}` });
      const socket = new (class extends Duplex {
        remoteAddress = '127.0.0.1';
        override _read() {}
        override _write(_c: any, _e: BufferEncoding, cb: (err?: Error | null) => void) {
          cb();
        }
      })();
      const req = new IncomingMessage(socket as any);
      req.method = 'POST';
      req.url = '/test-large-json';
      req.headers = {
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(largePayload)),
      };
      const res = new ServerResponse(req);
      res.assignSocket(socket as any);

      const result = await new Promise<{ status: number; body: any }>((resolve, reject) => {
        const chunks: Buffer[] = [];
        const origWrite = res.write.bind(res);
        const origEnd = res.end.bind(res);
        res.write = ((chunk: any, ...args: any[]) => {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          return origWrite(chunk, ...args);
        }) as any;
        res.end = ((chunk?: any, ...args: any[]) => {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          const out = origEnd(chunk, ...args);
          const raw = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null });
          return out;
        }) as any;
        app(req as any, res as any, (err?: any) => {
          if (err) reject(err);
        });
        req.push(largePayload);
        req.push(null);
      });

      expect(result.status).toBe(200);
      expect(result.body.length).toBeGreaterThan(200_000);
    });
  });

  describe('errorMiddleware', () => {
    it('maps entity.too.large / PayloadTooLargeError to 413 PAYLOAD_TOO_LARGE and Prisma P2010(23P01) to 409 SLOT_UNAVAILABLE', () => {
      const logger = { error: jest.fn() } as any;
      const mw = errorMiddleware(logger);

      const makeRes = () => {
        const state: { statusCode: number; body: any; headers: Record<string, string> } = {
          statusCode: 0,
          body: null,
          headers: {},
        };
        return {
          state,
          setHeader(k: string, v: string) {
            state.headers[k] = v;
          },
          status(code: number) {
            state.statusCode = code;
            return this;
          },
          json(payload: any) {
            state.body = payload;
            return this;
          },
        };
      };

      const req = { headers: {}, path: '/v1/listings/1/photos', method: 'POST' } as any;

      const res413 = makeRes();
      const tooLargeErr = Object.assign(new Error('request entity too large'), {
        type: 'entity.too.large',
        name: 'PayloadTooLargeError',
      });
      mw(tooLargeErr, req, res413 as any, jest.fn());
      expect(res413.state.statusCode).toBe(413);
      expect(res413.state.body.code).toBe('PAYLOAD_TOO_LARGE');

      const res409 = makeRes();
      const p2010Err = Object.assign(new Error('Raw query failed. Code: `23P01`'), {
        code: 'P2010',
        meta: { code: '23P01' },
      });
      mw(p2010Err, req, res409 as any, jest.fn());
      expect(res409.state.statusCode).toBe(409);
      expect(res409.state.body.code).toBe('SLOT_UNAVAILABLE');
    });
  });
});
