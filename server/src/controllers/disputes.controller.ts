import { Request, Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

export function createDisputesController(container: Container) {
  const disputesService = container.getDisputesFacade();

  return {
    getAdminSummary: asyncHandler(async (req: Request, res: Response) => {
      const summary = await disputesService.getDisputeSummary({
        status: req.query['status'] as string | undefined,
        category: req.query['category'] as string | undefined,
      });
      res.json(summary);
    }),

    listAdminDisputes: asyncHandler(async (req: Request, res: Response) => {
      const result = await disputesService.listDisputes(
        {
          status: req.query['status'] as string | undefined,
          category: req.query['category'] as string | undefined,
          raisedBy: req.query['raisedBy'] as string | undefined,
          againstUserId: req.query['againstUserId'] as string | undefined,
          bookingId: req.query['bookingId'] as string | undefined,
          dateFrom: req.query['dateFrom'] ? new Date(req.query['dateFrom'] as string) : undefined,
          dateTo: req.query['dateTo'] ? new Date(req.query['dateTo'] as string) : undefined,
        },
        req.query['cursor'] as string | undefined,
        Number(req.query['limit'])
      );
      res.json(result);
    }),

    getAdminDispute: asyncHandler(async (req: Request, res: Response) => {
      const dispute = await disputesService.getDispute(req.params['id']!);
      if (!dispute) {
        res.status(404).json({ error: 'Dispute not found' });
        return;
      }
      res.json(dispute);
    }),

    assignDispute: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const dispute = await disputesService.assignDispute(req.params['id']!, req.user!.id);
      res.json(dispute);
    }),

    resolveDispute: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const dispute = await disputesService.resolveDispute({
        disputeId: req.params['id']!,
        adminId: req.user!.id,
        ...req.body,
      });
      res.json(dispute);
    }),

    raiseDispute: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const dispute = await disputesService.raiseDispute({
        ...req.body,
        raisedBy: req.user!.id,
      });
      res.status(201).json(dispute);
    }),

    listMyDisputes: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const isAdmin = Boolean(req.user?.capabilities?.includes('admin'));
      const result = await disputesService.listDisputes(
        {
          status: req.query['status'] as string | undefined,
          category: req.query['category'] as string | undefined,
          ...(isAdmin ? {} : { participantId: req.user!.id }),
        },
        req.query['cursor'] as string | undefined,
        Number(req.query['limit'])
      );
      res.json(result);
    }),

    getMyDispute: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const dispute = await disputesService.getDispute(req.params['id']!, req.user!.id);
      if (!dispute) {
        res.status(404).json({ error: 'Dispute not found' });
        return;
      }
      res.json(dispute);
    }),

    addEvidence: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const evidence = await disputesService.addEvidence({
        disputeId: req.params['id']!,
        userId: req.user!.id,
        ...req.body,
      });
      res.status(201).json(evidence);
    }),
  };
}
