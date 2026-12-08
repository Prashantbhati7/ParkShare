import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createBookingController } from '../controllers/booking.controller';
import { authMiddleware, requireCapability } from '../middleware/auth.middleware';
import { rateLimiters } from '../middleware/rateLimit.middleware';
import { validateBody, validateParams, validateQuery } from '../middleware/validation.middleware';

const uuidSchema = z.string().uuid();

export function createBookingRoutes(container: Container): Router {
  const router = Router();
  const controller = createBookingController(container);

  router.use(authMiddleware(container));

  router.post(
    '/',
    rateLimiters.booking(container.redis),
    validateBody(
      z
        .object({
          listingId: uuidSchema,
          vehicleId: uuidSchema,
          startAt: z.string().datetime().optional(),
          endAt: z.string().datetime().optional(),
          start: z.string().datetime().optional(),
          end: z.string().datetime().optional(),
          idempotencyKey: z.string().min(1).max(100).optional(),
        })
        .refine((d) => Boolean(d.startAt || d.start), { message: 'startAt or start is required', path: ['startAt'] })
        .refine((d) => Boolean(d.endAt || d.end), { message: 'endAt or end is required', path: ['endAt'] })
    ),
    controller.createBooking
  );

  const listQuerySchema = z.object({
    cursor: z.string().optional(),
    limit: z.coerce.number().int().positive().max(100).default(20),
  });

  router.get('/', validateQuery(listQuerySchema), controller.getRenterBookings);
  router.get('/host', validateQuery(listQuerySchema), controller.getHostBookings);
  router.get('/integrity-audit', requireCapability('admin'), controller.integrityAudit);
  router.get('/:id', validateParams(z.object({ id: uuidSchema })), validateQuery(z.object({})), controller.getBooking);
  router.get('/:id/events', validateParams(z.object({ id: uuidSchema })), controller.getBookingEvents);
  router.post('/:id/cancel', validateParams(z.object({ id: uuidSchema })), validateBody(z.object({ reason: z.string().max(500).optional() })), controller.cancelBooking);
  router.post('/:id/confirm', requireCapability('admin'), validateParams(z.object({ id: uuidSchema })), validateBody(z.object({ paymentId: z.string().min(1) })), controller.confirmBooking);

  return router;
}
