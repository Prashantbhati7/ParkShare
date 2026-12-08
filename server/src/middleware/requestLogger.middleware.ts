import { Request, Response, NextFunction } from 'express';
import pino, { Logger } from 'pino';

export function requestLogger(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    const traceId = (req.headers['x-trace-id'] as string) || crypto.randomUUID();

    res.setHeader('X-Trace-Id', traceId);

    res.on('finish', () => {
      const duration = Date.now() - start;
      logger.info({
        traceId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: duration,
        userId: (req as any).user?.id,
        userAgent: req.get('user-agent'),
      }, 'HTTP request');
    });

    next();
  };
}