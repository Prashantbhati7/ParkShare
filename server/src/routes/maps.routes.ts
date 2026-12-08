import { Router } from 'express';
import { z } from 'zod';
import { Container } from '../config/container';
import { createMapsController } from '../controllers/maps.controller';
import { rateLimiters } from '../middleware/rateLimit.middleware';
import { validateQuery } from '../middleware/validation.middleware';

export function createMapsRoutes(container: Container): Router {
  const router = Router();
  const controller = createMapsController(container);

  const reverseQuerySchema = z.object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
  });

  router.get(
    '/geocode',
    rateLimiters.search(container.redis),
    validateQuery(z.object({ address: z.string().min(1).max(200) })),
    controller.geocode
  );

  router.get('/reverse', rateLimiters.search(container.redis), validateQuery(reverseQuerySchema), controller.reverseGeocode);
  router.get('/reverse-geocode', rateLimiters.search(container.redis), validateQuery(reverseQuerySchema), controller.reverseGeocode);

  router.get(
    '/autocomplete',
    rateLimiters.search(container.redis),
    validateQuery(z.object({ input: z.string().min(1).max(100), sessionToken: z.string().optional() })),
    controller.autocomplete
  );

  router.get(
    '/place-details',
    rateLimiters.search(container.redis),
    validateQuery(z.object({ placeId: z.string().min(1) })),
    controller.getPlaceDetails
  );

  router.get(
    '/route',
    rateLimiters.search(container.redis),
    validateQuery(
      z.object({
        fromLat: z.coerce.number().min(-90).max(90),
        fromLng: z.coerce.number().min(-180).max(180),
        toLat: z.coerce.number().min(-90).max(90),
        toLng: z.coerce.number().min(-180).max(180),
      })
    ),
    controller.getRoute
  );

  return router;
}
