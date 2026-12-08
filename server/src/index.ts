import fs from 'node:fs';
import express, { Request, Response } from 'express';
import pino from 'pino';
import { config } from './config/env';
import { createContainer } from './config/container';
import { createCorsMiddleware } from './config/cors';
import { startInProcessSweeper } from './jobs/sweeper.job';
import { errorMiddleware } from './middleware/error.middleware';
import { openApiMiddleware } from './middleware/openapi.middleware';
import { rateLimiters } from './middleware/rateLimit.middleware';
import { requestLogger } from './middleware/requestLogger.middleware';
import { registerRoutes } from './routes';
import { DEFAULT_LOCAL_UPLOAD_DIR } from './services/storage';
import { jsonBigIntReplacer } from './utils/serialization';

const pinoLogger = (pino as any).default || pino;
const logger = pinoLogger({ level: config.LOG_LEVEL });

export async function createApp(): Promise<express.Express> {
  const container = await createContainer();
  const app = express();

  app.set('json replacer', jsonBigIntReplacer);
  app.set('etag', false);

  app.use(createCorsMiddleware(config.CORS_ORIGINS));

  // Raw body for webhook HMAC signature verification (must precede express.json)
  app.use('/v1/payments/webhook/razorpay', express.raw({ type: 'application/json' }));
  app.use('/v1/payouts/webhook/razorpay', express.raw({ type: 'application/json' }));
  app.use('/v1/webhooks/razorpay', express.raw({ type: 'application/json' }));

  app.use(express.json({ limit: '10mb' }));
  app.use(requestLogger(logger));

  fs.mkdirSync(DEFAULT_LOCAL_UPLOAD_DIR, { recursive: true });
  app.use('/uploads', express.static(DEFAULT_LOCAL_UPLOAD_DIR));

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/docs', openApiMiddleware);

  // Prevent browser/proxy 304 caching on dynamic API JSON responses
  app.use('/v1', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  app.use('/v1', rateLimiters.global(container.redis));

  const apiRouter = express.Router();
  registerRoutes(apiRouter, container);
  app.use('/v1', apiRouter);

  app.use(errorMiddleware(logger));

  if (config.ENABLE_IN_PROCESS_JOBS && config.NODE_ENV !== 'test') {
    startInProcessSweeper(container);
  }

  return app;
}

if (require.main === module) {
  createApp().then((app) => {
    const port = config.PORT;
    app.listen(port, () => {
      logger.info({ port }, 'ParkShare API server started');
    });
  });
}
