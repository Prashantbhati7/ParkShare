import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createPaymentsController } from '../controllers/payments.controller';
import { authMiddleware, requireCapability } from '../middleware/auth.middleware';
import { rateLimiters } from '../middleware/rateLimit.middleware';
import { validateBody } from '../middleware/validation.middleware';

const uuidSchema = z.string().uuid();

export function createPaymentsRoutes(container: Container): Router {
  const router = Router();
  const controller = createPaymentsController(container);

  router.post('/webhook/razorpay', controller.handleWebhook);

  router.post(
    '/order',
    authMiddleware(container),
    rateLimiters.booking(container.redis),
    validateBody(
      z.object({
        bookingId: uuidSchema,
        amountPaise: z.number().int().positive().optional(),
        currency: z.string().default('INR'),
        useGateway: z.boolean().optional(),
      })
    ),
    controller.createOrder
  );

  router.post(
    '/verify',
    authMiddleware(container),
    validateBody(
      z.object({
        bookingId: uuidSchema,
        razorpayOrderId: z.string().min(1),
        razorpayPaymentId: z.string().min(1),
        razorpaySignature: z.string().min(1),
      })
    ),
    controller.verifyCheckoutPayment
  );

  router.post(
    '/demo-confirm',
    authMiddleware(container),
    validateBody(
      z.object({
        bookingId: uuidSchema,
        paymentId: uuidSchema.optional(),
        outcome: z.enum(['captured', 'failed']).optional(),
      })
    ),
    controller.demoConfirmPayment
  );

  router.post(
    '/refund',
    authMiddleware(container),
    requireCapability('admin'),
    validateBody(
      z.object({
        bookingId: uuidSchema,
        paymentId: uuidSchema,
        amountPaise: z.number().int().positive(),
        reason: z.string().min(1).max(500),
        type: z.enum(['CANCELLATION', 'AUTO_LATE_PAYMENT', 'ADMIN']),
      })
    ),
    controller.initiateRefund
  );

  router.post(
    '/reconcile',
    authMiddleware(container),
    requireCapability('admin'),
    controller.reconcileStaleOrders
  );

  return router;
}
