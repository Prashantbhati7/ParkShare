import { Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

export function createCapabilityController(container: Container) {
  const capabilityService = container.getCapabilityFacade();

  return {
    checkCapability: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const capability = req.params['capability'];
      let allowed = false;

      switch (capability) {
        case 'booking':
          allowed = await capabilityService.canBook(userId);
          break;
        case 'listing':
          allowed = await capabilityService.canList(userId);
          break;
        case 'admin': {
          const caps = await capabilityService.getCapabilities(userId);
          allowed = caps.isAdmin;
          break;
        }
        default:
          res.status(400).json({ error: 'Unknown capability' });
          return;
      }

      res.json({ allowed, capability });
    }),

    getLimits: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const limits = await capabilityService.getBookingLimits(req.user!.id);
      res.json(limits);
    }),

    getMissing: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const missing = await capabilityService.getMissingVerifications(req.user!.id);
      res.json({ missingVerifications: missing });
    }),
  };
}
