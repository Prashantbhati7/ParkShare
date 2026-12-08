import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createPricingController } from '../controllers/pricing.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { rateLimiters } from '../middleware/rateLimit.middleware';
import { validateBody } from '../middleware/validation.middleware';
import { VehicleClassSchema } from '../utils/contracts';

const uuidSchema = z.string().uuid();

export function createPricingRoutes(container: Container): Router {
  const router = Router();
  const controller = createPricingController(container);

  router.post(
    '/quote',
    rateLimiters.search(container.redis),
    validateBody(
      z.object({
        listingId: uuidSchema,
        startAt: z.string().datetime(),
        endAt: z.string().datetime(),
        vehicleClass: VehicleClassSchema,
      })
    ),
    controller.getQuote
  );

  const protectedRouter = Router();
  protectedRouter.use(authMiddleware(container));
  protectedRouter.post(
    '/refund-preview',
    validateBody(
      z.object({
        bookingId: uuidSchema,
        cancellationTime: z.string().datetime().optional(),
      })
    ),
    controller.previewRefund
  );

  router.use(protectedRouter);
  return router;
}
