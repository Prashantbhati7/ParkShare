import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createAdminController } from '../controllers/admin.controller';
import { authMiddleware, requireCapability } from '../middleware/auth.middleware';
import { validateBody, validateParams, validateQuery } from '../middleware/validation.middleware';

const uuidSchema = z.string().uuid();

export function createAdminRoutes(container: Container): Router {
  const router = Router();
  const controller = createAdminController(container);

  router.use(authMiddleware(container));
  router.use(requireCapability('admin'));

  router.get('/overview', controller.getOverview);

  router.get(
    '/listings',
    validateQuery(
      z.object({
        status: z.enum(['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'PAUSED', 'REJECTED', 'ARCHIVED']).optional(),
        city: z.string().max(100).optional(),
        cursor: z.string().optional(),
        limit: z.coerce.number().int().positive().max(100).default(20),
      })
    ),
    controller.listListings
  );

  router.post(
    '/listings/:id/review',
    validateParams(z.object({ id: uuidSchema })),
    validateBody(z.object({ decision: z.enum(['APPROVE', 'REJECT']), reason: z.string().max(500).optional() })),
    controller.reviewListing
  );

  router.get(
    '/users',
    validateQuery(
      z.object({
        status: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']).optional(),
        kycStatus: z.enum(['NONE', 'PENDING', 'VERIFIED', 'REJECTED']).optional(),
        search: z.string().max(100).optional(),
        cursor: z.string().optional(),
        limit: z.coerce.number().int().positive().max(100).default(20),
      })
    ),
    controller.listUsers
  );

  return router;
}
