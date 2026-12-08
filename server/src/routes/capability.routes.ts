import { Router } from 'express';
import { Container } from '../config/container';
import { createCapabilityController } from '../controllers/capability.controller';
import { authMiddleware } from '../middleware/auth.middleware';

export function createCapabilityRoutes(container: Container): Router {
  const router = Router();
  const controller = createCapabilityController(container);

  router.use(authMiddleware(container));
  router.get('/check/:capability', controller.checkCapability);
  router.get('/limits', controller.getLimits);
  router.get('/missing', controller.getMissing);

  return router;
}
