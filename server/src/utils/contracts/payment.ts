import { z } from 'zod';

export const PaymentStatusSchema = z.enum([
  'CREATED',
  'CAPTURED',
  'FAILED',
  'REFUND_PENDING',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
]);

export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const RefundStatusSchema = z.enum(['PENDING', 'PROCESSED', 'FAILED']);
export type RefundStatus = z.infer<typeof RefundStatusSchema>;

export const PaymentOrderSchema = z.object({
  orderId: z.string(),
  keyId: z.string(),
  amount: z.number().int().nonnegative(),
  currency: z.string(),
});

export type PaymentOrder = z.infer<typeof PaymentOrderSchema>;

export const RetryPaymentSchema = z.object({
  // No body needed - uses existing booking hold
});

export type RetryPayment = z.infer<typeof RetryPaymentSchema>;

export const WebhookEventSchema = z.object({
  eventId: z.string(),
  eventType: z.string(),
  payload: z.any(),
});

export type WebhookEvent = z.infer<typeof WebhookEventSchema>;

export const RefundPreviewSchema = z.object({
  refundPaise: z.number().int().nonnegative(),
  refundBreakdown: z.object({
    baseRefundPaise: z.number().int().nonnegative(),
    feeRefundPaise: z.number().int().nonnegative(),
    gstRefundPaise: z.number().int().nonnegative(),
  }),
  policy: z.object({
    type: z.enum(['PLATFORM', 'HOST']),
    refundBeforeStartHours: z.number().int().positive(),
    refundPercent: z.number().int().min(0).max(100),
    feeRefundable: z.boolean(),
  }),
});

export type RefundPreview = z.infer<typeof RefundPreviewSchema>;

export const AdminRefundSchema = z.object({
  amountPaise: z.number().int().positive(),
  reason: z.string().min(1).max(500),
});

export type AdminRefund = z.infer<typeof AdminRefundSchema>;

export const PayoutStatusSchema = z.enum([
  'SCHEDULED',
  'ELIGIBLE',
  'PROCESSING',
  'PAID',
  'FAILED',
  'ON_HOLD',
  'REVERSED',
]);

export type PayoutStatus = z.infer<typeof PayoutStatusSchema>;

export const PayoutSchema = z.object({
  id: z.string().uuid(),
  hostId: z.string().uuid(),
  bookingId: z.string().uuid(),
  amountPaise: z.number().int().nonnegative(),
  status: PayoutStatusSchema,
  eligibleAt: z.string().datetime(),
  providerRef: z.string().nullable(),
  createdAt: z.string().datetime(),
  paidAt: z.string().datetime().nullable(),
});

export type Payout = z.infer<typeof PayoutSchema>;

export const HostEarningsSchema = z.object({
  totalPaise: z.number().int().nonnegative(),
  pendingPaise: z.number().int().nonnegative(),
  paidPaise: z.number().int().nonnegative(),
  nextPayout: PayoutSchema.nullable(),
});

export type HostEarnings = z.infer<typeof HostEarningsSchema>;

export const LedgerEntrySchema = z.object({
  id: z.number().int().positive(),
  bookingId: z.string().uuid().nullable(),
  txId: z.string().uuid(),
  account: z.enum(['RENTER_PAYMENT', 'PLATFORM_FEE', 'GST_PAYABLE', 'HOST_PAYABLE', 'REFUND', 'PAYOUT']),
  amountPaise: z.number().int(), // signed
  createdAt: z.string().datetime(),
});

export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

export const PaymentMismatchSchema = z.object({
  id: z.string().uuid(),
  bookingId: z.string().uuid(),
  type: z.enum(['CAPTURED_UNCONFIRMED', 'CONFIRMED_UNCAPTURED', 'REFUND_MISMATCH']),
  detectedAt: z.string().datetime(),
  details: z.any(),
});

export type PaymentMismatch = z.infer<typeof PaymentMismatchSchema>;