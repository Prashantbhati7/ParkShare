import { Response } from 'express';
import { Container } from '../config/container';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { DomainError, ERROR_CODES } from '../utils/errors';

export function createVerificationController(container: Container) {
  const verificationService = container.getVerificationFacade();

  return {
    getStatus: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const status = await verificationService.getStatus(req.user!.id);
      res.json(status);
    }),

    mockVerifyPhone: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await verificationService.mockVerifyPhone({
        userId: req.user!.id,
        phone: req.body.phone,
      });
      res.json(result);
    }),

    mockVerifyEmail: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await verificationService.mockVerifyEmail({
        userId: req.user!.id,
        email: req.body.email,
      });
      res.json(result);
    }),

    mockVerifyKyc: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const result = await verificationService.mockVerifyKyc({
        userId: req.user!.id,
        providerRef: req.body.providerRef,
      });
      res.json(result);
    }),

    mockVerifyVehicle: asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
      const vehicleId = req.params['id'];
      if (!vehicleId) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Vehicle ID required');
      const result = await verificationService.mockVerifyVehicle({
        userId: req.user!.id,
        vehicleId,
      });
      res.json(result);
    }),
  };
}
