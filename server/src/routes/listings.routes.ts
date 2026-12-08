import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createListingsController } from '../controllers/listings.controller';
import { authMiddleware, optionalAuthMiddleware } from '../middleware/auth.middleware';
import { rateLimiters } from '../middleware/rateLimit.middleware';
import { validateBody, validateParams, validateQuery } from '../middleware/validation.middleware';
import { ParkingTypeSchema, PhotoKindSchema, PricingPolicySchema, VehicleClassSchema } from '../utils/contracts';

const uuidSchema = z.string().uuid();
const queryBoolean = z.preprocess(
  (val) => (val === 'true' || val === true ? true : val === 'false' || val === false ? false : undefined),
  z.boolean().optional()
);

export function createListingsRoutes(container: Container): Router {
  const router = Router();
  const controller = createListingsController(container);

  router.get(
    '/search',
    rateLimiters.search(container.redis),
    validateQuery(
      z.object({
        lat: z.coerce.number(),
        lng: z.coerce.number(),
        radiusM: z.coerce.number().int().positive().max(50000).default(3000),
        start: z.string().datetime(),
        end: z.string().datetime(),
        vehicleClass: VehicleClassSchema.optional(),
        maxPricePaise: z.coerce.number().int().positive().optional(),
        ev: queryBoolean,
        covered: queryBoolean,
        cctv: queryBoolean,
        sort: z.enum(['distance', 'price']).default('distance'),
        limit: z.coerce.number().int().positive().max(100).default(20),
        cursor: z.string().optional(),
      })
    ),
    controller.searchListings
  );

  const hostListingsQuery = validateQuery(
    z.object({ cursor: z.string().optional(), limit: z.coerce.number().int().positive().max(100).default(20) })
  );
  router.get('/my', authMiddleware(container), hostListingsQuery, controller.getHostListings);
  router.get('/host/me', authMiddleware(container), hostListingsQuery, controller.getHostListings);

  router.get(
    '/:id',
    optionalAuthMiddleware(container),
    validateParams(z.object({ id: uuidSchema })),
    validateQuery(z.object({})),
    controller.getListing
  );

  const protectedRouter = Router();
  protectedRouter.use(authMiddleware(container));

  protectedRouter.post(
    '/',
    validateBody(
      z.object({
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
        location: z.object({ type: z.literal('Point'), coordinates: z.tuple([z.number(), z.number()]) }),
      })
    ),
    controller.createListing
  );

  protectedRouter.patch(
    '/:id',
    validateBody(
      z.object({
        title: z.string().min(3).max(100).optional(),
        description: z.string().max(2000).optional(),
        parkingType: ParkingTypeSchema.optional(),
        status: z.enum(['ACTIVE', 'PAUSED']).optional(),
        addressLine: z.string().min(5).max(200).optional(),
        city: z.string().min(2).max(100).optional(),
        postalCode: z.string().max(20).optional(),
        entryInstructions: z.string().max(500).optional(),
        timezone: z.string().optional(),
        allowedVehicleClasses: z.array(VehicleClassSchema).min(1).optional(),
        maxHeightCm: z.number().int().positive().max(300).optional(),
        maxWidthCm: z.number().int().positive().max(300).optional(),
        maxLengthCm: z.number().int().positive().max(600).optional(),
        hasEvCharging: z.boolean().optional(),
        hasCctv: z.boolean().optional(),
        hasGuard: z.boolean().optional(),
        hasLighting: z.boolean().optional(),
        hasGate: z.boolean().optional(),
        isAccessible: z.boolean().optional(),
        isIndoor: z.boolean().optional(),
        minDurationMin: z.number().int().positive().optional(),
        maxDurationMin: z.number().int().positive().optional(),
        advanceLimitDays: z.number().int().positive().optional(),
        minNoticeMin: z.number().int().positive().optional(),
        bufferMin: z.number().int().nonnegative().optional(),
        pricingPolicy: PricingPolicySchema.optional(),
        hourlyRatePaise: z.number().int().positive().optional(),
        dailyRatePaise: z.number().int().positive().optional(),
        weeklyRatePaise: z.number().int().positive().optional(),
        hostGstApplicable: z.boolean().optional(),
        location: z.object({ type: z.literal('Point'), coordinates: z.tuple([z.number(), z.number()]) }).optional(),
      })
    ),
    controller.updateListing
  );

  protectedRouter.post('/:id/submit', validateBody(z.object({})), controller.submitForReview);
  protectedRouter.delete('/:id', controller.deleteListing);

  protectedRouter.post('/:id/spaces', validateBody(z.object({ label: z.string().min(1).max(20), isActive: z.boolean().optional() })), controller.createSpace);
  protectedRouter.get('/:id/spaces', controller.getSpaces);
  protectedRouter.patch('/:id/spaces/:spaceId', validateBody(z.object({ label: z.string().min(1).max(20).optional(), isActive: z.boolean().optional() })), controller.updateSpace);
  protectedRouter.delete('/:id/spaces/:spaceId', controller.deleteSpace);

  const httpUrlSchema = z.string().url().refine((val) => /^https?:\/\//i.test(val), { message: 'Photo URL must use http:// or https://' });
  const photoUploadSchema = z
    .object({
      kind: PhotoKindSchema,
      url: httpUrlSchema.optional(),
      dataUrl: z.string().min(1).optional(),
      filename: z.string().max(255).optional(),
      objectKey: z.string().min(1).optional(),
      sortOrder: z.number().int().nonnegative().default(0),
    })
    .refine((d) => Boolean(d.url || d.dataUrl || d.objectKey), { message: 'Either url, dataUrl, or objectKey must be provided' });

  protectedRouter.post('/:id/photos/upload-url', validateBody(z.object({ kind: PhotoKindSchema, contentType: z.string().optional() })), controller.requestUploadUrl);
  protectedRouter.post('/:id/photos/upload', validateBody(photoUploadSchema), controller.uploadPhoto);
  protectedRouter.post('/:id/photos', validateBody(photoUploadSchema), controller.uploadPhoto);
  protectedRouter.get('/:id/photos', controller.getPhotos);
  protectedRouter.delete('/:id/photos/:photoId', controller.deletePhoto);

  protectedRouter.post('/:id/documents', validateBody(z.object({ kind: z.string().min(1), objectKey: z.string().min(1) })), controller.uploadDocument);

  protectedRouter.post(
    '/:id/availability/rules',
    validateBody(
      z
        .object({
          weekday: z.number().int().min(0).max(6),
          startMin: z.number().int().min(0).max(1439),
          endMin: z.number().int().min(1).max(1440),
        })
        .refine((data) => data.startMin < data.endMin, { message: 'startMin must be < endMin', path: ['endMin'] })
        .refine((data) => data.startMin % 15 === 0 && data.endMin % 15 === 0, { message: 'Times must be 15-minute aligned', path: ['startMin'] })
    ),
    controller.createAvailabilityRule
  );
  protectedRouter.get('/:id/availability/rules', controller.getAvailabilityRules);
  protectedRouter.delete('/:id/availability/rules/:ruleId', controller.deleteAvailabilityRule);

  protectedRouter.post(
    '/:id/availability/exceptions',
    validateBody(
      z
        .object({
          kind: z.enum(['ADD', 'BLOCK']),
          periodStart: z.string().datetime(),
          periodEnd: z.string().datetime(),
          reason: z.string().optional(),
        })
        .refine((data) => new Date(data.periodStart) < new Date(data.periodEnd), { message: 'periodStart must be < periodEnd', path: ['periodEnd'] })
    ),
    controller.createAvailabilityException
  );
  protectedRouter.get('/:id/availability/exceptions', controller.getAvailabilityExceptions);
  protectedRouter.delete('/:id/availability/exceptions/:exceptionId', controller.deleteAvailabilityException);

  router.use(protectedRouter);
  return router;
}
