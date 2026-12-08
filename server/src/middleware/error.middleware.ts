import { Request, Response, NextFunction } from 'express';
import { DomainError, ERROR_CODES } from '../utils/errors';
import pino, { Logger } from 'pino';

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  traceId: string;
  fields?: Record<string, string[]>;
}

const ERROR_MAP: Record<string, { status: number; code: string; title: string }> = {
  VALIDATION_FAILED: { status: 400, code: 'VALIDATION_FAILED', title: 'Validation failed' },
  UNAUTHENTICATED: { status: 401, code: 'UNAUTHENTICATED', title: 'Unauthenticated' },
  FORBIDDEN: { status: 403, code: 'FORBIDDEN', title: 'Forbidden' },
  VERIFICATION_REQUIRED: { status: 403, code: 'VERIFICATION_REQUIRED', title: 'Verification required' },
  NOT_FOUND: { status: 404, code: 'NOT_FOUND', title: 'Not found' },
  CONFLICT: { status: 409, code: 'CONFLICT', title: 'Conflict' },
  SLOT_UNAVAILABLE: { status: 409, code: 'SLOT_UNAVAILABLE', title: 'Slot unavailable' },
  OUTSIDE_AVAILABILITY: { status: 409, code: 'OUTSIDE_AVAILABILITY', title: 'Outside availability' },
  VEHICLE_INCOMPATIBLE: { status: 422, code: 'VEHICLE_INCOMPATIBLE', title: 'Vehicle incompatible' },
  DURATION_INVALID: { status: 422, code: 'DURATION_INVALID', title: 'Invalid duration' },
  ADVANCE_LIMIT: { status: 422, code: 'ADVANCE_LIMIT', title: 'Advance limit exceeded' },
  HOLD_EXPIRED: { status: 409, code: 'HOLD_EXPIRED', title: 'Hold expired' },
  ILLEGAL_TRANSITION: { status: 409, code: 'ILLEGAL_TRANSITION', title: 'Illegal state transition' },
  IDEMPOTENCY_MISMATCH: { status: 422, code: 'IDEMPOTENCY_MISMATCH', title: 'Idempotency mismatch' },
  RATE_LIMITED: { status: 429, code: 'RATE_LIMITED', title: 'Rate limited' },
  PAYLOAD_TOO_LARGE: { status: 413, code: 'PAYLOAD_TOO_LARGE', title: 'Payload too large' },
  PAYMENT_PROVIDER_ERROR: { status: 502, code: 'PAYMENT_PROVIDER_ERROR', title: 'Payment provider error' },
};

export function errorMiddleware(logger: Logger) {
  return (err: Error, req: Request, res: Response, _next: NextFunction) => {
    const traceId = (req.headers['x-trace-id'] as string) || crypto.randomUUID();

    logger.error({ err, traceId, path: req.path, method: req.method }, 'Request error');

    let problem: ProblemDetails = {
      type: 'https://parkshare.example/errors/internal',
      title: 'Internal server error',
      status: 500,
      code: 'INTERNAL_ERROR',
      detail: 'An unexpected error occurred',
      traceId,
    };

    if (err instanceof DomainError) {
      const mapping = ERROR_MAP[err.code] || { status: 500, code: 'INTERNAL_ERROR', title: 'Internal error' };
      problem = {
        type: `https://parkshare.example/errors/${err.code.toLowerCase().replace(/_/g, '-')}`,
        title: mapping.title,
        status: mapping.status,
        code: mapping.code,
        detail: err.message,
        traceId,
        fields: err.fields,
      };
    }

    else if (err.name === 'ZodError') {
      const zodErr = err as any;
      problem = {
        type: 'https://parkshare.example/errors/validation-failed',
        title: 'Validation failed',
        status: 400,
        code: 'VALIDATION_FAILED',
        detail: 'Request validation failed',
        traceId,
        fields: zodErr.flatten().fieldErrors,
      };
    }

    else if ((err as any).type === 'entity.too.large' || err.name === 'PayloadTooLargeError') {
      problem = {
        type: 'https://parkshare.example/errors/payload-too-large',
        title: 'Payload too large',
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        detail: 'Request payload exceeds the maximum allowed size',
        traceId,
      };
    }

    // Handle PostgreSQL exclusion constraint violation (23P01) or Prisma P2010 wrapping 23P01
    else if (
      (err.name === 'PostgresError' && (err as any).code === '23P01') ||
      ((err as any).code === 'P2010' && (err as any).meta?.code === '23P01')
    ) {
      problem = {
        type: 'https://parkshare.example/errors/slot-unavailable',
        title: 'Slot unavailable',
        status: 409,
        code: 'SLOT_UNAVAILABLE',
        detail: 'The requested time slot is no longer available',
        traceId,
      };
    }

    res.setHeader('X-Trace-Id', traceId);
    res.status(problem.status).json(problem);
  };
}