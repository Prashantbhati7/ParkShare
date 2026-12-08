import { Request, Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

export function createAvailabilityController(container: Container) {
  const availabilityService = container.getAvailabilityFacade();

  return {
    getAvailability: asyncHandler(async (req: Request, res: Response) => {
      const windows = await availabilityService.getAvailability({
        listingId: req.params['listingId']!,
        start: new Date(req.query['start'] as string),
        end: new Date(req.query['end'] as string),
      });
      res.json({ windows });
    }),

    getCalendar: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const calendar = await availabilityService.getCalendar({
        listingId: req.params['listingId']!,
        hostId: req.user!.id,
        from: new Date(req.query['from'] as string),
        to: new Date(req.query['to'] as string),
      });
      res.json(calendar);
    }),
  };
}
