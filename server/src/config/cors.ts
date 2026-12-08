import type { NextFunction, Request, Response } from 'express';

export function parseCorsOrigins(raw: string): string[] | '*' {
  const trimmed = raw.trim();
  if (trimmed === '*') {
    return '*';
  }

  return trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function createCorsMiddleware(corsOrigins: string) {
  const allowedOrigins = parseCorsOrigins(corsOrigins);

  return (req: Request, res: Response, next: NextFunction): void => {
    const requestOrigin = req.headers.origin;
    const isAllowed =
      Boolean(requestOrigin) &&
      (allowedOrigins === '*' || allowedOrigins.includes(requestOrigin!));

    if (isAllowed && requestOrigin) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Methods',
        'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS'
      );

      const requestedHeaders = req.headers['access-control-request-headers'];
      res.setHeader(
        'Access-Control-Allow-Headers',
        typeof requestedHeaders === 'string' && requestedHeaders.length > 0
          ? requestedHeaders
          : 'Content-Type,Authorization,X-Trace-Id,Idempotency-Key'
      );
      res.setHeader(
        'Access-Control-Expose-Headers',
        'X-Trace-Id,X-RateLimit-Limit,X-RateLimit-Remaining,X-RateLimit-Reset'
      );
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}
