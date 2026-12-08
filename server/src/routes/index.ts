import { Router } from 'express';
import { Container } from '../config/container';
import { createAdminRoutes } from './admin.routes';
import { createAuthRoutes } from './auth.routes';
import { createAvailabilityRoutes } from './availability.routes';
import { createBookingRoutes } from './booking.routes';
import { createCapabilityRoutes } from './capability.routes';
import { createDisputesRoutes } from './disputes.routes';
import { createListingsRoutes } from './listings.routes';
import { createMapsRoutes } from './maps.routes';
import { createMeRoutes } from './me.routes';
import { createNotificationsRoutes } from './notifications.routes';
import { createObservabilityRoutes } from './observability.routes';
import { createPaymentsRoutes } from './payments.routes';
import { createPayoutsRoutes } from './payouts.routes';
import { createPricingRoutes } from './pricing.routes';
import { createSearchRoutes } from './search.routes';
import { createVerificationRoutes } from './verification.routes';

export function registerRoutes(apiRouter: Router, container: Container): void {
  const routes: Array<[string, () => Router]> = [
    ['/auth', () => createAuthRoutes(container)],
    ['/me', () => createMeRoutes(container)],
    ['/capability', () => createCapabilityRoutes(container)],
    ['/listings', () => createListingsRoutes(container)],
    ['/availability', () => createAvailabilityRoutes(container)],
    ['/pricing', () => createPricingRoutes(container)],
    ['/bookings', () => createBookingRoutes(container)],
    ['/payments', () => createPaymentsRoutes(container)],
    ['/payouts', () => createPayoutsRoutes(container)],
    ['/search', () => createSearchRoutes(container)],
    ['/maps', () => createMapsRoutes(container)],
    ['/notifications', () => createNotificationsRoutes(container)],
    ['/verification', () => createVerificationRoutes(container)],
    ['/disputes', () => createDisputesRoutes(container)],
    ['/admin', () => createAdminRoutes(container)],
    ['/observability', () => createObservabilityRoutes(container)],
  ];

  for (const [prefix, buildRouter] of routes) {
    try {
      apiRouter.use(prefix, buildRouter());
    } catch (err) {
      container.logger?.warn?.(
        { err, prefix },
        'Failed to mount route group; skipping'
      );
    }
  }
}
