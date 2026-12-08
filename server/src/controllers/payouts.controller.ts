import { Request, Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

export function createPayoutsController(container: Container) {
  const payoutsService = container.getPayoutsFacade();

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

      await payoutsService.handlePayoutWebhook({ rawPayload, signature });
      res.json({ received: true });
    }),

    schedulePayouts: asyncHandler(async (_req: Request, res: Response) => {
      const result = await payoutsService.schedulePayouts();
      res.json(result);
    }),

    processBatch: asyncHandler(async (_req: Request, res: Response) => {
      const result = await payoutsService.processPayoutBatch();
      res.json(result);
    }),

    getAdminHostEarnings: asyncHandler(async (req: Request, res: Response) => {
      const earnings = await payoutsService.getHostEarnings(req.params['hostId']!);
      res.json(earnings);
    }),

    getAdminHostPayouts: asyncHandler(async (req: Request, res: Response) => {
      const result = await payoutsService.getPayouts(
        req.params['hostId']!,
        req.query['status'] as string | undefined,
        req.query['cursor'] as string | undefined,
        Number(req.query['limit'])
      );
      res.json(result);
    }),

    addHostBankAccount: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await payoutsService.addHostBankAccount(req.user!.id, req.body);
      res.status(201).json(result);
    }),

    getMyEarnings: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const earnings = await payoutsService.getHostEarnings(req.user!.id);
      res.json(earnings);
    }),

    getMyPayouts: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await payoutsService.getPayouts(
        req.user!.id,
        req.query['status'] as string | undefined,
        req.query['cursor'] as string | undefined,
        Number(req.query['limit'])
      );
      res.json(result);
    }),

    getMyPayoutById: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const payout = await payoutsService.getPayout(req.params['id']!);
      if (!payout || payout.hostId !== req.user!.id) {
        res.status(404).json({ error: 'Payout not found' });
        return;
      }
      res.json(payout);
    }),
  };
}
