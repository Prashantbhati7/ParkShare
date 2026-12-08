import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createSearchController } from '../controllers/search.controller';
import { rateLimiters } from '../middleware/rateLimit.middleware';
import { validateQuery } from '../middleware/validation.middleware';
import { VehicleClassSchema } from '../utils/contracts';

const queryBoolean = z.preprocess(
  (val) => (val === 'true' || val === true ? true : val === 'false' || val === false ? false : undefined),
  z.boolean().optional()
);

export function createSearchRoutes(container: Container): Router {
  const router = Router();
  const controller = createSearchController(container);

  router.get(
    '/',
    rateLimiters.search(container.redis),
    validateQuery(
      z.object({
        lat: z.coerce.number(),
        lng: z.coerce.number(),
        radiusM: z.coerce.number().int().positive().max(50000).default(5000),
        start: z.string().datetime(),
        end: z.string().datetime(),
        vehicleClass: VehicleClassSchema.optional(),
        maxPricePaise: z.coerce.number().int().positive().optional(),
        ev: queryBoolean,
        covered: queryBoolean,
        cctv: queryBoolean,
        sort: z.enum(['distance', 'price']).default('distance'),
        limit: z.coerce.number().int().positive().max(100).default(20),
        cursor: z.string().optional(),
      })
    ),
    controller.search
  );

  return router;
}
