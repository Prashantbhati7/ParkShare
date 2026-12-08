import { z } from 'zod';
import { CoordinatesSchema, PriceBreakdownSchema, CancellationPolicySchema } from './common';

export const ListingStatusSchema = z.enum(['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED', 'ARCHIVED']);
export type ListingStatus = z.infer<typeof ListingStatusSchema>;

export const ParkingTypeSchema = z.enum(['OPEN', 'COVERED', 'GARAGE', 'BASEMENT', 'DRIVEWAY', 'MULTI_LEVEL']);
export type ParkingType = z.infer<typeof ParkingTypeSchema>;

export const PricingPolicySchema = z.enum(['HOURLY', 'DAILY', 'HYBRID']);
export type PricingPolicy = z.infer<typeof PricingPolicySchema>;

export const VehicleClassSchema = z.enum(['TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'LARGE']);
export type VehicleClass = z.infer<typeof VehicleClassSchema>;

export const PhotoKindSchema = z.enum(['STREET', 'ENTRANCE', 'SPACE', 'LANDMARK', 'RESTRICTION']);
export type PhotoKind = z.infer<typeof PhotoKindSchema>;

export const ListingPhotoSchema = z.object({
  id: z.string().uuid(),
  kind: PhotoKindSchema,
  url: z.string().url(),
  sortOrder: z.number().int().nonnegative(),
});

export type ListingPhoto = z.infer<typeof ListingPhotoSchema>;

export const SpaceSchema = z.object({
  id: z.string().uuid(),
  label: z.string(),
  isActive: z.boolean(),
});

export type Space = z.infer<typeof SpaceSchema>;

export const AvailabilityRuleSchema = z.object({
  id: z.string().uuid(),
  weekday: z.number().int().min(0).max(6), // 0=Sunday
  startMin: z.number().int().min(0).max(1439),
  endMin: z.number().int().min(1).max(1440),
});

export type AvailabilityRule = z.infer<typeof AvailabilityRuleSchema>;

export const AvailabilityExceptionSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(['ADD', 'BLOCK']),
  period: z.object({
    start: z.string().datetime(),
    end: z.string().datetime(),
  }),
  reason: z.string().optional(),
});

export type AvailabilityException = z.infer<typeof AvailabilityExceptionSchema>;

export const CreateListingSchema = z.object({
  title: z.string().min(3).max(100),
  description: z.string().max(2000).optional(),
  parkingType: ParkingTypeSchema,
  addressLine: z.string().min(5).max(200),
  city: z.string().min(2).max(100),
  postalCode: z.string().max(20).optional(),
  entryInstructions: z.string().max(500).optional(),
  timezone: z.string().default('Asia/Kolkata'),
  allowedVehicleClasses: z.array(VehicleClassSchema).min(1),
  maxHeightCm: z.number().int().positive().max(300).optional(),
  maxWidthCm: z.number().int().positive().max(300).optional(),
  maxLengthCm: z.number().int().positive().max(600).optional(),
  hasEvCharging: z.boolean().default(false),
  hasCctv: z.boolean().default(false),
  hasGuard: z.boolean().default(false),
  hasLighting: z.boolean().default(false),
  hasGate: z.boolean().default(false),
  isAccessible: z.boolean().default(false),
  isIndoor: z.boolean().default(false),
  minDurationMin: z.number().int().positive().default(60),
  maxDurationMin: z.number().int().positive().default(10080),
  advanceLimitDays: z.number().int().positive().default(60),
  minNoticeMin: z.number().int().positive().default(15),
  bufferMin: z.number().int().nonnegative().default(0),
  pricingPolicy: PricingPolicySchema.default('HOURLY'),
  hourlyRatePaise: z.number().int().positive().optional(),
  dailyRatePaise: z.number().int().positive().optional(),
  weeklyRatePaise: z.number().int().positive().optional(),
  hostGstApplicable: z.boolean().default(false),
});

export type CreateListing = z.infer<typeof CreateListingSchema>;

export const UpdateListingSchema = CreateListingSchema.partial();
export type UpdateListing = z.infer<typeof UpdateListingSchema>;

export const ListingAvailabilitySchema = z.object({
  rules: z.array(AvailabilityRuleSchema),
  exceptions: z.array(AvailabilityExceptionSchema),
});

export type ListingAvailability = z.infer<typeof ListingAvailabilitySchema>;

export const UploadUrlResponseSchema = z.object({
  uploadUrl: z.string().url(),
  objectKey: z.string(),
  expiresAt: z.string().datetime(),
});

export type UploadUrlResponse = z.infer<typeof UploadUrlResponseSchema>;

export const ConfirmPhotoSchema = z.object({
  objectKey: z.string(),
  kind: PhotoKindSchema,
  sortOrder: z.number().int().nonnegative().default(0),
});

export type ConfirmPhoto = z.infer<typeof ConfirmPhotoSchema>;

export const ListingSearchQuerySchema = z.object({
  lat: z.number(),
  lng: z.number(),
  radiusM: z.coerce.number().int().positive().max(5000).default(3000),
  start: z.string().datetime(),
  end: z.string().datetime(),
  vehicleClass: VehicleClassSchema.optional(),
  maxPricePaise: z.coerce.number().int().positive().optional(),
  ev: z.coerce.boolean().optional(),
  covered: z.coerce.boolean().optional(),
  cctv: z.coerce.boolean().optional(),
  sort: z.enum(['distance', 'price']).default('distance'),
  limit: z.coerce.number().int().positive().max(100).default(20),
  cursor: z.string().optional(),
});

export type ListingSearchQuery = z.infer<typeof ListingSearchQuerySchema>;

export const ListingSearchResultSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  publicLocation: CoordinatesSchema,
  distanceM: z.number().int().nonnegative(),
  available: z.boolean(),
  freeSpaces: z.number().int().nonnegative(),
  price: PriceBreakdownSchema,
  photos: z.array(z.string().url()),
  features: z.object({
    covered: z.boolean(),
    cctv: z.boolean(),
    evCharging: z.boolean(),
    guard: z.boolean(),
    lighting: z.boolean(),
    gate: z.boolean(),
    accessible: z.boolean(),
    indoor: z.boolean(),
  }),
});

export type ListingSearchResult = z.infer<typeof ListingSearchResultSchema>;

export const ListingDetailSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  parkingType: ParkingTypeSchema,
  publicLocation: CoordinatesSchema,
  addressLine: z.string(),
  city: z.string(),
  entryInstructions: z.string().nullable(), // null for unconfirmed
  timezone: z.string(),
  allowedVehicleClasses: z.array(VehicleClassSchema),
  maxHeightCm: z.number().int().positive().nullable(),
  maxWidthCm: z.number().int().positive().nullable(),
  maxLengthCm: z.number().int().positive().nullable(),
  hasEvCharging: z.boolean(),
  hasCctv: z.boolean(),
  hasGuard: z.boolean(),
  hasLighting: z.boolean(),
  hasGate: z.boolean(),
  isAccessible: z.boolean(),
  isIndoor: z.boolean(),
  minDurationMin: z.number().int().positive(),
  maxDurationMin: z.number().int().positive(),
  advanceLimitDays: z.number().int().positive(),
  minNoticeMin: z.number().int().positive(),
  bufferMin: z.number().int().nonnegative(),
  pricingPolicy: PricingPolicySchema,
  hourlyRatePaise: z.number().int().positive().nullable(),
  dailyRatePaise: z.number().int().positive().nullable(),
  weeklyRatePaise: z.number().int().positive().nullable(),
  photos: z.array(ListingPhotoSchema),
  spaces: z.array(SpaceSchema),
  availability: ListingAvailabilitySchema,
  host: z.object({
    id: z.string().uuid(),
    fullName: z.string().nullable(),
    reliabilityScore: z.number(),
    propertyBadge: z.boolean(),
  }),
});

export type ListingDetail = z.infer<typeof ListingDetailSchema>;

export const HostListingSchema = ListingDetailSchema.extend({
  status: ListingStatusSchema,
  location: CoordinatesSchema, // exact for host
  entranceLocation: CoordinatesSchema.nullable(),
  entryInstructions: z.string(), // always for host
  hostGstApplicable: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type HostListing = z.infer<typeof HostListingSchema>;

export const CalendarQuerySchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
});

export type CalendarQuery = z.infer<typeof CalendarQuerySchema>;

export const CalendarResponseSchema = z.object({
  windows: z.array(z.object({
    start: z.string().datetime(),
    end: z.string().datetime(),
    freeSpaces: z.number().int().nonnegative(),
  })),
  bookings: z.array(z.object({
    id: z.string().uuid(),
    code: z.string(),
    spaceLabel: z.string(),
    startAt: z.string().datetime(),
    endAt: z.string().datetime(),
    status: z.enum(['PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE', 'COMPLETED', 'EXPIRED', 'CANCELLED_BY_RENTER', 'CANCELLED_BY_HOST']),
    renterName: z.string(),
    vehicleRegNo: z.string(),
  })),
  exceptions: z.array(AvailabilityExceptionSchema),
});

export type CalendarResponse = z.infer<typeof CalendarResponseSchema>;