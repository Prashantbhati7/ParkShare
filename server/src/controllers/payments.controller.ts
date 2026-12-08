import { Request, Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

export function createPaymentsController(container: Container) {
  const paymentsService = container.getPaymentsFacade();

  return {
    handleWebhook: asyncHandler(async (req: Request, res: Response) => {
      const rawPayload = Buffer.isBuffer(req.body)
        ? req.body
        : typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body ?? {});
      const signature = req.headers['x-razorpay-signature'] as string | undefined;

      if (!signature) {
        res.status(400).json({ error: 'Missing signature' });
        return;
      }

      await paymentsService.processWebhook({ rawPayload, signature });
      res.json({ received: true });
    }),

    createOrder: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await paymentsService.createOrder({
        ...req.body,
        userId: req.user!.id,
        isAdmin: req.user!.capabilities.includes('admin'),
      });
      res.json(result);
    }),

    verifyCheckoutPayment: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await paymentsService.verifyCheckoutPayment({
        ...req.body,
        userId: req.user!.id,
        isAdmin: req.user!.capabilities.includes('admin'),
      });
      res.json(result);
    }),

    demoConfirmPayment: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await paymentsService.demoConfirmPayment({
        ...req.body,
        userId: req.user!.id,
        isAdmin: req.user!.capabilities.includes('admin'),
      });
      res.json(result);
    }),

    initiateRefund: asyncHandler(async (req: Request, res: Response) => {
      const refund = await paymentsService.initiateRefund(req.body);
      res.status(201).json(refund);
    }),

    reconcileStaleOrders: asyncHandler(async (_req: Request, res: Response) => {
      const result = await paymentsService.reconcileStaleOrders();
      res.json(result);
    }),
  };
}
