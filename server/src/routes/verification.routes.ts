import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createVerificationController } from '../controllers/verification.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validation.middleware';

export function createVerificationRoutes(container: Container): Router {
  const router = Router();
  const controller = createVerificationController(container);

  router.use(authMiddleware(container));

  router.get('/status', controller.getStatus);
  router.post(
    '/phone/mock',
    validateBody(z.object({ phone: z.string().regex(/^\+[1-9]\d{1,14}$/) })),
    controller.mockVerifyPhone
  );
  router.post(
    '/email/mock',
    validateBody(z.object({ email: z.string().email().optional() })),
    controller.mockVerifyEmail
  );
  router.post(
    '/kyc/mock',
    validateBody(z.object({ providerRef: z.string().max(120).optional() })),
    controller.mockVerifyKyc
  );
  router.post('/vehicles/:id/mock', controller.mockVerifyVehicle);

  return router;
}
