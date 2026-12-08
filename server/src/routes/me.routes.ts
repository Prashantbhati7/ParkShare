import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createIdentityController } from '../controllers/identity.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validation.middleware';

export function createMeRoutes(container: Container): Router {
  const router = Router();
  const controller = createIdentityController(container);

  router.use(authMiddleware(container));

  router.get('/', controller.getMe);
  router.patch(
    '/',
    validateBody(
      z.object({
        fullName: z.string().trim().min(1).max(100).optional(),
        email: z.string().email().optional(),
      })
    ),
    controller.updateMe
  );
  router.get('/verification', controller.getMyVerification);

  const vehicleRouter = Router();
  vehicleRouter.get('/', controller.getMyVehicles);
  vehicleRouter.post(
    '/',
    validateBody(
      z.object({
        registrationNo: z.string().trim().min(1).max(20).toUpperCase(),
        class: z.enum(['TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'LARGE']),
        heightCm: z.number().int().positive().max(300).optional(),
        widthCm: z.number().int().positive().max(300).optional(),
        lengthCm: z.number().int().positive().max(600).optional(),
      })
    ),
    controller.createVehicle
  );
  vehicleRouter.patch(
    '/:id',
    validateBody(
      z.object({
        class: z.enum(['TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'LARGE']).optional(),
        heightCm: z.number().int().positive().max(300).optional(),
        widthCm: z.number().int().positive().max(300).optional(),
        lengthCm: z.number().int().positive().max(600).optional(),
      })
    ),
    controller.updateVehicle
  );
  vehicleRouter.delete('/:id', controller.deleteVehicle);

  router.use('/vehicles', vehicleRouter);
  return router;
}
