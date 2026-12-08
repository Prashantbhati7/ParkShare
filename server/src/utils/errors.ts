export class DomainError extends Error {
  public readonly code: string;
  public readonly fields?: Record<string, string[]>;

  constructor(code: string, message: string, fields?: Record<string, string[]>) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.fields = fields;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, DomainError);
    }
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, fields?: Record<string, string[]>) {
    super('VALIDATION_FAILED', message, fields);
    this.name = 'ValidationError';
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = 'Unauthenticated') {
    super('UNAUTHENTICATED', message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = 'Forbidden') {
    super('FORBIDDEN', message);
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends DomainError {
  constructor(resource: string) {
    super('NOT_FOUND', `${resource} not found`);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super('CONFLICT', message);
    this.name = 'ConflictError';
  }
}

export class IllegalTransitionError extends DomainError {
  constructor(message: string) {
    super('ILLEGAL_TRANSITION', message);
    this.name = 'IllegalTransitionError';
  }
}

export class RateLimitedError extends DomainError {
  constructor(message = 'Rate limited') {
    super('RATE_LIMITED', message);
    this.name = 'RateLimitedError';
  }
}

export class IdempotencyMismatchError extends DomainError {
  constructor(message = 'Idempotency key mismatch') {
    super('IDEMPOTENCY_MISMATCH', message);
    this.name = 'IdempotencyMismatchError';
  }
}

export class SlotUnavailableError extends DomainError {
  constructor(message = 'Slot unavailable') {
    super('SLOT_UNAVAILABLE', message);
    this.name = 'SlotUnavailableError';
  }
}

export class OutsideAvailabilityError extends DomainError {
  constructor(message = 'Outside availability window') {
    super('OUTSIDE_AVAILABILITY', message);
    this.name = 'OutsideAvailabilityError';
  }
}

export class VehicleIncompatibleError extends DomainError {
  constructor(message = 'Vehicle incompatible with space') {
    super('VEHICLE_INCOMPATIBLE', message);
    this.name = 'VehicleIncompatibleError';
  }
}

export class DurationInvalidError extends DomainError {
  constructor(message = 'Invalid duration') {
    super('DURATION_INVALID', message);
    this.name = 'DurationInvalidError';
  }
}

export class AdvanceLimitError extends DomainError {
  constructor(message = 'Advance limit exceeded') {
    super('ADVANCE_LIMIT', message);
    this.name = 'AdvanceLimitError';
  }
}

export class HoldExpiredError extends DomainError {
  constructor(message = 'Hold expired') {
    super('HOLD_EXPIRED', message);
    this.name = 'HoldExpiredError';
  }
}

export class PaymentProviderError extends DomainError {
  constructor(message: string) {
    super('PAYMENT_PROVIDER_ERROR', message);
    this.name = 'PaymentProviderError';
  }
}

export const ERROR_CODES = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  VERIFICATION_REQUIRED: 'VERIFICATION_REQUIRED',
  NOT_FOUND: 'NOT_FOUND',
  SLOT_UNAVAILABLE: 'SLOT_UNAVAILABLE',
  OUTSIDE_AVAILABILITY: 'OUTSIDE_AVAILABILITY',
  VEHICLE_INCOMPATIBLE: 'VEHICLE_INCOMPATIBLE',
  DURATION_INVALID: 'DURATION_INVALID',
  ADVANCE_LIMIT: 'ADVANCE_LIMIT',
  HOLD_EXPIRED: 'HOLD_EXPIRED',
  ILLEGAL_TRANSITION: 'ILLEGAL_TRANSITION',
  IDEMPOTENCY_MISMATCH: 'IDEMPOTENCY_MISMATCH',
  RATE_LIMITED: 'RATE_LIMITED',
  PAYMENT_PROVIDER_ERROR: 'PAYMENT_PROVIDER_ERROR',
} as const;

export type ErrorCode = typeof ERROR_CODES[keyof typeof ERROR_CODES];