import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createAvailabilityController } from '../controllers/availability.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { rateLimiters } from '../middleware/rateLimit.middleware';
import { validateQuery } from '../middleware/validation.middleware';

export function createAvailabilityRoutes(container: Container): Router {
  const router = Router();
  const controller = createAvailabilityController(container);

  router.get(
    '/:listingId',
    rateLimiters.search(container.redis),
    validateQuery(z.object({ start: z.string().datetime(), end: z.string().datetime() })),
    controller.getAvailability
  );

  const protectedRouter = Router();
  protectedRouter.use(authMiddleware(container));
  protectedRouter.get(
    '/:listingId/calendar',
    validateQuery(z.object({ from: z.string().datetime(), to: z.string().datetime() })),
    controller.getCalendar
  );

  router.use(protectedRouter);
  return router;
}
