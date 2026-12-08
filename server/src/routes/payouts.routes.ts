import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createPayoutsController } from '../controllers/payouts.controller';
import { authMiddleware, requireCapability } from '../middleware/auth.middleware';
import { validateBody, validateParams, validateQuery } from '../middleware/validation.middleware';

const uuidSchema = z.string().uuid();
const payoutStatusEnum = z.enum(['SCHEDULED', 'ELIGIBLE', 'PROCESSING', 'PAID', 'FAILED', 'ON_HOLD', 'REVERSED']);

export function createPayoutsRoutes(container: Container): Router {
  const router = Router();
  const controller = createPayoutsController(container);

  router.post('/webhook/razorpay', controller.handleWebhook);

  const adminRouter = Router();
  adminRouter.use(authMiddleware(container));
  adminRouter.use(requireCapability('admin'));

  adminRouter.post('/schedule', controller.schedulePayouts);
  adminRouter.post('/process-batch', controller.processBatch);
  adminRouter.get('/host/:hostId/earnings', validateParams(z.object({ hostId: uuidSchema })), controller.getAdminHostEarnings);
  adminRouter.get(
    '/host/:hostId/payouts',
    validateParams(z.object({ hostId: uuidSchema })),
    validateQuery(z.object({ status: payoutStatusEnum.optional(), cursor: z.string().optional(), limit: z.coerce.number().int().positive().max(100).default(20) })),
    controller.getAdminHostPayouts
  );
  router.use('/admin', adminRouter);

  const hostRouter = Router();
  hostRouter.use(authMiddleware(container));
  hostRouter.post(
    '/bank-account',
    validateBody(z.object({ name: z.string().min(1).max(100), ifsc: z.string().length(11).toUpperCase(), accountNumber: z.string().min(9).max(18) })),
    controller.addHostBankAccount
  );
  hostRouter.get('/earnings', controller.getMyEarnings);
  hostRouter.get(
    '/',
    validateQuery(z.object({ status: payoutStatusEnum.optional(), cursor: z.string().optional(), limit: z.coerce.number().int().positive().max(100).default(20) })),
    controller.getMyPayouts
  );
  hostRouter.get('/:id', validateParams(z.object({ id: uuidSchema })), controller.getMyPayoutById);
  router.use(hostRouter);

  return router;
}
