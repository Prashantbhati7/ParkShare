import { Request, Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

export function createAdminController(container: Container) {
  const adminService = container.getAdminFacade();

  return {
    getOverview: asyncHandler(async (_req: Request, res: Response) => {
      const overview = await adminService.getOverview();
      res.json(overview);
    }),

    listListings: asyncHandler(async (req: Request, res: Response) => {
      const result = await adminService.listListings({
        status: req.query['status'] as string | undefined,
        city: req.query['city'] as string | undefined,
        cursor: req.query['cursor'] as string | undefined,
        limit: Number(req.query['limit']),
      });
      res.json(result);
    }),

    reviewListing: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const listing = await adminService.reviewListing({
        listingId: req.params['id']!,
        adminId: req.user!.id,
        decision: req.body.decision,
        reason: req.body.reason,
      });
      res.json(listing);
    }),

    listUsers: asyncHandler(async (req: Request, res: Response) => {
      const result = await adminService.listUsers({
        status: req.query['status'] as string | undefined,
        kycStatus: req.query['kycStatus'] as string | undefined,
        search: req.query['search'] as string | undefined,
        cursor: req.query['cursor'] as string | undefined,
        limit: Number(req.query['limit']),
      });
      res.json(result);
    }),
  };
}
