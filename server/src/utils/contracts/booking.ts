import { z } from 'zod';
import { PriceBreakdownSchema, CancellationPolicySchema } from './common';

export const BookingStatusSchema = z.enum([
  'PENDING_PAYMENT',
  'CONFIRMED',
  'ACTIVE',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED_BY_RENTER',
  'CANCELLED_BY_HOST',
]);

export type BookingStatus = z.infer<typeof BookingStatusSchema>;

export const CreateBookingSchema = z.object({
  listingId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  start: z.string().datetime(),
  end: z.string().datetime(),
});

export type CreateBooking = z.infer<typeof CreateBookingSchema>;

export const BookingResponseSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: BookingStatusSchema,
  holdExpiresAt: z.string().datetime().nullable(),
  price: PriceBreakdownSchema,
  payment: z.object({
    provider: z.string(),
    orderId: z.string(),
    keyId: z.string(),
    amount: z.number().int().nonnegative(),
    currency: z.string(),
  }).nullable(),
  cancellationPolicy: CancellationPolicySchema,
});

export type BookingResponse = z.infer<typeof BookingResponseSchema>;

export const BookingDetailSchema = BookingResponseSchema.extend({
  listingId: z.string().uuid(),
  spaceId: z.string().uuid(),
  renterId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  bufferMin: z.number().int().nonnegative(),
  // Exact location (only for confirmed+)
  exactLocation: z.object({
    lat: z.number(),
    lng: z.number(),
  }).nullable(),
  entranceLocation: z.object({
    lat: z.number(),
    lng: z.number(),
  }).nullable(),
  entryInstructions: z.string().nullable(),
  pass: z.object({
    code: z.string(),
    qrPayload: z.string(),
  }).nullable(),
  vehicle: z.object({
    registrationNo: z.string(),
    class: z.enum(['TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'LARGE']),
  }),
  host: z.object({
    id: z.string().uuid(),
    fullName: z.string().nullable(),
    phoneE164: z.string().nullable(),
  }).nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type BookingDetail = z.infer<typeof BookingDetailSchema>;

export const BookingStatusResponseSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  status: BookingStatusSchema,
  holdExpiresAt: z.string().datetime().nullable(),
});

export type BookingStatusResponse = z.infer<typeof BookingStatusResponseSchema>;

export const CancelBookingSchema = z.object({
  reason: z.string().max(500).optional(),
});

export type CancelBooking = z.infer<typeof CancelBookingSchema>;

export const CancelPreviewSchema = z.object({
  refundPaise: z.number().int().nonnegative(),
  policy: CancellationPolicySchema,
  cancelledAt: z.string().datetime(),
});

export type CancelPreview = z.infer<typeof CancelPreviewSchema>;

export const CheckInSchema = z.object({
  code: z.string().optional(),
  qrPayload: z.string().optional(),
}).refine(data => data.code || data.qrPayload, {
  message: 'Either code or qrPayload must be provided',
});

export type CheckIn = z.infer<typeof CheckInSchema>;

export const DisputeStatusSchema = z.enum([
  'OPEN',
  'UNDER_REVIEW',
  'RESOLVED_RENTER',
  'RESOLVED_HOST',
  'RESOLVED_SPLIT',
]);

export type DisputeStatus = z.infer<typeof DisputeStatusSchema>;

export const DisputeCategorySchema = z.enum([
  'OVERCHARGE',
  'SPOT_TAKEN',
  'LISTING_MISMATCH',
  'DAMAGE_CLAIM',
  'NO_SHOW',
  'EARLY_TERMINATION',
  'UNAUTHORIZED_ACCESS',
  'OVERSTAY',
  'DAMAGE',
  'ACCESS_DENIED',
  'OTHER',
]);

export type DisputeCategory = z.infer<typeof DisputeCategorySchema>;

export const DisputeCreateSchema = z.object({
  category: z.enum(['NO_SHOW', 'OVERSTAY', 'DAMAGE', 'ACCESS_DENIED', 'OTHER']),
  description: z.string().min(10).max(2000),
});

export type DisputeCreate = z.infer<typeof DisputeCreateSchema>;

export const DisputeSchema = z.object({
  id: z.string().uuid(),
  bookingId: z.string().uuid(),
  raisedBy: z.string().uuid(),
  category: z.string(),
  description: z.string(),
  status: DisputeStatusSchema,
  resolution: z.any().nullable(),
  createdAt: z.string().datetime(),
  resolvedAt: z.string().datetime().nullable(),
});

export type Dispute = z.infer<typeof DisputeSchema>;

export const BookingEventSchema = z.object({
  id: z.number().int().positive(),
  fromStatus: BookingStatusSchema.nullable(),
  toStatus: BookingStatusSchema,
  actorType: z.enum(['RENTER', 'HOST', 'SYSTEM', 'ADMIN']),
  actorId: z.string().uuid().nullable(),
  reason: z.string().nullable(),
  meta: z.any().nullable(),
  createdAt: z.string().datetime(),
});

export type BookingEvent = z.infer<typeof BookingEventSchema>;

export const BookingTimelineSchema = z.object({
  booking: BookingDetailSchema,
  events: z.array(BookingEventSchema),
  payments: z.array(z.object({
    id: z.string().uuid(),
    status: z.enum(['CREATED', 'CAPTURED', 'FAILED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED']),
    providerOrderId: z.string(),
    providerPaymentId: z.string().nullable(),
    amountPaise: z.number().int().nonnegative(),
    capturedAt: z.string().datetime().nullable(),
  })),
  refunds: z.array(z.object({
    id: z.string().uuid(),
    amountPaise: z.number().int().positive(),
    status: z.enum(['PENDING', 'PROCESSED', 'FAILED']),
    createdAt: z.string().datetime(),
  })),
});

export type BookingTimeline = z.infer<typeof BookingTimelineSchema>;

export const BookingListQuerySchema = z.object({
  status: BookingStatusSchema.optional(),
  listingId: z.string().uuid().optional(),
  fromDate: z.string().datetime().optional(),
  toDate: z.string().datetime().optional(),
  limit: z.coerce.number().int().positive().max(100).default(20),
  cursor: z.string().optional(),
});

export type BookingListQuery = z.infer<typeof BookingListQuerySchema>;

export const QuoteRequestSchema = z.object({
  listingId: z.string().uuid(),
  start: z.string().datetime(),
  end: z.string().datetime(),
  vehicleId: z.string().uuid(),
});

export type QuoteRequest = z.infer<typeof QuoteRequestSchema>;

export const QuoteResponseSchema = z.object({
  priceBreakdown: PriceBreakdownSchema,
  cancellationPolicy: CancellationPolicySchema,
  expiresAt: z.string().datetime(),
});

export type QuoteResponse = z.infer<typeof QuoteResponseSchema>;

export const ReceiptSchema = z.object({
  booking: BookingDetailSchema,
  priceBreakdown: PriceBreakdownSchema,
  payment: z.object({
    id: z.string().uuid(),
    providerOrderId: z.string(),
    providerPaymentId: z.string().nullable(),
    amountPaise: z.number().int().nonnegative(),
    currency: z.string(),
    method: z.string().nullable(),
    capturedAt: z.string().datetime().nullable(),
  }),
  refunds: z.array(z.object({
    id: z.string().uuid(),
    amountPaise: z.number().int().positive(),
    status: z.enum(['PENDING', 'PROCESSED', 'FAILED']),
    createdAt: z.string().datetime(),
  })),
  generatedAt: z.string().datetime(),
});

export type Receipt = z.infer<typeof ReceiptSchema>;