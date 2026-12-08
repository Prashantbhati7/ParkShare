import { Request, Response } from 'express';
import { Container } from '../config/container';
import { asyncHandler } from '../utils/asyncHandler';

export function createPricingController(container: Container) {
  const pricingService = container.getPricingFacade();

  return {
    getQuote: asyncHandler(async (req: Request, res: Response) => {
      const result = await pricingService.getQuote({
        listingId: req.body.listingId,
        startAt: new Date(req.body.startAt),
        endAt: new Date(req.body.endAt),
        vehicleClass: req.body.vehicleClass,
      });
      res.json(result);
    }),

    previewRefund: asyncHandler(async (req: Request, res: Response) => {
      const cancellationTime = req.body.cancellationTime
        ? new Date(req.body.cancellationTime)
        : new Date();
      const result = await pricingService.previewRefund({
        bookingId: req.body.bookingId,
        cancellationTime,
      });
      res.json(result);
    }),
  };
}
