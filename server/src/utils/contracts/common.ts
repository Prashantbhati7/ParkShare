import { z } from 'zod';

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(100).default(20),
  cursor: z.string().optional(),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const PaginatedResponseSchema = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.object({
    items: z.array(itemSchema),
    nextCursor: z.string().nullable(),
  });

export type PaginatedResponse<T> = {
  items: T[];
  nextCursor: string | null;
};

export const ErrorResponseSchema = z.object({
  type: z.string().url(),
  title: z.string(),
  status: z.number().int(),
  code: z.string(),
  detail: z.string(),
  traceId: z.string().uuid(),
  fields: z.record(z.array(z.string())).optional(),
});

export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const IdParamSchema = z.object({
  id: z.string().uuid(),
});

export type IdParam = z.infer<typeof IdParamSchema>;

export const CoordinatesSchema = z.object({
  lat: z.number(),
  lng: z.number(),
});

export type Coordinates = z.infer<typeof CoordinatesSchema>;

export const PriceBreakdownSchema = z.object({
  baseMinor: z.number().int().nonnegative(),
  serviceFeeMinor: z.number().int().nonnegative(),
  gstMinor: z.number().int().nonnegative(),
  discountMinor: z.number().int().nonnegative().default(0),
  totalMinor: z.number().int().nonnegative(),
  lines: z.array(z.object({
    name: z.string(),
    amountMinor: z.number().int(),
    type: z.enum(['BASE', 'FEE', 'GST', 'DISCOUNT']),
  })),
  strategy: z.string(),
  version: z.number().int().positive(),
});

export type PriceBreakdown = z.infer<typeof PriceBreakdownSchema>;

export const CancellationPolicySchema = z.object({
  type: z.enum(['PLATFORM', 'HOST']),
  refundBeforeStartHours: z.number().int().positive(),
  refundPercent: z.number().int().min(0).max(100),
  feeRefundable: z.boolean(),
  hostPenaltyPaise: z.number().int().nonnegative().optional(),
});

export type CancellationPolicy = z.infer<typeof CancellationPolicySchema>;