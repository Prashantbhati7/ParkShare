import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createDisputesController } from '../controllers/disputes.controller';
import { authMiddleware, requireCapability } from '../middleware/auth.middleware';
import { validateBody, validateParams, validateQuery } from '../middleware/validation.middleware';

const uuidSchema = z.string().uuid();
const disputeStatusEnum = z.enum(['OPEN', 'UNDER_REVIEW', 'RESOLVED_RENTER', 'RESOLVED_HOST', 'RESOLVED_SPLIT']);

export function createDisputesRoutes(container: Container): Router {
  const router = Router();
  const controller = createDisputesController(container);

  router.use(authMiddleware(container));

  const adminRouter = Router();
  adminRouter.use(requireCapability('admin'));
  adminRouter.get('/summary', validateQuery(z.object({ status: z.string().optional(), category: z.string().optional() })), controller.getAdminSummary);
  adminRouter.get(
    '/',
    validateQuery(
      z.object({
        status: disputeStatusEnum.optional(),
        category: z.string().optional(),
        raisedBy: z.string().optional(),
        againstUserId: z.string().optional(),
        bookingId: z.string().optional(),
        dateFrom: z.string().datetime().optional(),
        dateTo: z.string().datetime().optional(),
        cursor: z.string().optional(),
        limit: z.coerce.number().int().positive().max(100).default(20),
      })
    ),
    controller.listAdminDisputes
  );
  adminRouter.get('/:id', validateParams(z.object({ id: uuidSchema })), controller.getAdminDispute);
  adminRouter.post('/:id/assign', validateParams(z.object({ id: uuidSchema })), validateBody(z.object({}).optional()), controller.assignDispute);
  adminRouter.post(
    '/:id/resolve',
    validateParams(z.object({ id: uuidSchema })),
    validateBody(
      z.object({
        decision: z.enum([
          'REFUND_RENTER_FULL',
          'REFUND_RENTER_PARTIAL',
          'REFUND_HOST_FULL',
          'REFUND_HOST_PARTIAL',
          'NO_REFUND',
          'SPLIT_REFUND',
          'HOST_PENALTY',
        ]),
        reasoning: z.string().min(10).max(2000),
        refundAmountPaise: z.number().int().positive().optional(),
        hostPenaltyPaise: z.number().int().positive().optional(),
      })
    ),
    controller.resolveDispute
  );
  router.use('/admin', adminRouter);

  router.post(
    '/',
    validateBody(
      z.object({
        bookingId: uuidSchema,
        category: z.enum([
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
        ]),
        description: z.string().min(10).max(2000),
        evidence: z
          .array(z.object({ type: z.enum(['photo', 'document', 'screenshot', 'chat_log', 'other']), url: z.string().url(), description: z.string().max(500) }))
          .max(10)
          .optional(),
      })
    ),
    controller.raiseDispute
  );

  router.get(
    '/',
    validateQuery(z.object({ status: disputeStatusEnum.optional(), category: z.string().optional(), cursor: z.string().optional(), limit: z.coerce.number().int().positive().max(100).default(20) })),
    controller.listMyDisputes
  );
  router.get('/:id', validateParams(z.object({ id: uuidSchema })), controller.getMyDispute);
  router.post(
    '/:id/evidence',
    validateParams(z.object({ id: uuidSchema })),
    validateBody(z.object({ type: z.enum(['photo', 'document', 'screenshot', 'chat_log', 'other']), url: z.string().url(), description: z.string().max(500) })),
    controller.addEvidence
  );

  return router;
}
