import { PrismaClient } from '@prisma/client';
import IORedis, { Redis } from 'ioredis';
import { Queue } from 'bullmq';
import { config } from './env';
import { PinoLogger } from '../utils/logging';
import { SystemClock } from '../utils/clock';
import { createStorageService, StorageService } from '../services/storage';

type FacadeMap = {
  identity: any;
  verification: any;
  listings: any;
  availability: any;
  pricing: any;
  booking: any;
  payments: any;
  payouts: any;
  search: any;
  maps: any;
  notifications: any;
  media: any;
  disputes: any;
  admin: any;
  capability: any;
  observability: any;
};

export interface Container {
  prisma: PrismaClient;
  redis: Redis;
  queues: Record<string, Queue>;
  logger: PinoLogger;
  clock: SystemClock;
  config: typeof config;
  storageService: StorageService;

  bookingRepo: any;

  getIdentityFacade: () => FacadeMap['identity'];
  getVerificationFacade: () => FacadeMap['verification'];
  getListingsFacade: () => FacadeMap['listings'];
  getAvailabilityFacade: () => FacadeMap['availability'];
  getPricingFacade: () => FacadeMap['pricing'];
  getBookingFacade: () => FacadeMap['booking'];
  getPaymentsFacade: () => FacadeMap['payments'];
  getPayoutsFacade: () => FacadeMap['payouts'];
  getSearchFacade: () => FacadeMap['search'];
  getMapsFacade: () => FacadeMap['maps'];
  getNotificationsFacade: () => FacadeMap['notifications'];
  getMediaFacade: () => FacadeMap['media'];
  getDisputesFacade: () => FacadeMap['disputes'];
  getAdminFacade: () => FacadeMap['admin'];
  getCapabilityFacade: () => FacadeMap['capability'];
  getObservabilityFacade: () => FacadeMap['observability'];
}

let containerInstance: Container | null = null;

export function createContainer(): Container {
  if (containerInstance) return containerInstance;

  const prisma = new PrismaClient({
    log: config.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });

  const RedisClient = (IORedis as any).Redis || (IORedis as any).default || IORedis;
  const redis: Redis = new RedisClient(config.REDIS_URL, {
    maxRetriesPerRequest: 3,
    retryStrategy: (times: number) => Math.min(times * 100, 3000),
  });

  const queues = {
    booking: new Queue('booking', { connection: redis }),
    payments: new Queue('payments', { connection: redis }),
    payouts: new Queue('payouts', { connection: redis }),
    outbox: new Queue('outbox', { connection: redis }),
    media: new Queue('media', { connection: redis }),
    notifications: new Queue('notifications', { connection: redis }),
  };

  const logger = new PinoLogger();
  const clock = new SystemClock();
  const storageService = createStorageService(config);

  // Lazy facade getters (break circular dependencies)
  let identityFacade: FacadeMap['identity'] | null = null;
  let verificationFacade: FacadeMap['verification'] | null = null;
  let listingsFacade: FacadeMap['listings'] | null = null;
  let availabilityFacade: FacadeMap['availability'] | null = null;
  let pricingFacade: FacadeMap['pricing'] | null = null;
  let bookingFacade: FacadeMap['booking'] | null = null;
  let paymentsFacade: FacadeMap['payments'] | null = null;
  let payoutsFacade: FacadeMap['payouts'] | null = null;
  let searchFacade: FacadeMap['search'] | null = null;
  let mapsFacade: FacadeMap['maps'] | null = null;
  let notificationsFacade: FacadeMap['notifications'] | null = null;
  let mediaFacade: FacadeMap['media'] | null = null;
  let disputesFacade: FacadeMap['disputes'] | null = null;
  let adminFacade: FacadeMap['admin'] | null = null;
  let capabilityFacade: FacadeMap['capability'] | null = null;
  let observabilityFacade: FacadeMap['observability'] | null = null;

  const container: Container = {
    prisma,
    redis,
    queues,
    logger,
    clock,
    config,
    storageService,
    bookingRepo: null,

    getIdentityFacade: () => {
      if (!identityFacade) {
        const { createIdentityFacade } = require('../services/identity.service');
        identityFacade = createIdentityFacade(container);
      }
      return identityFacade;
    },

    getVerificationFacade: () => {
      if (!verificationFacade) {
        const { createVerificationFacade } = require('../services/verification.service');
        verificationFacade = createVerificationFacade(container);
      }
      return verificationFacade;
    },

    getListingsFacade: () => {
      if (!listingsFacade) {
        const { createListingsFacade } = require('../services/listings.service');
        listingsFacade = createListingsFacade(container);
      }
      return listingsFacade;
    },

    getAvailabilityFacade: () => {
      if (!availabilityFacade) {
        const { createAvailabilityFacade } = require('../services/availability.service');
        availabilityFacade = createAvailabilityFacade(container);
      }
      return availabilityFacade;
    },

    getPricingFacade: () => {
      if (!pricingFacade) {
        const { createPricingFacade } = require('../services/pricing.service');
        pricingFacade = createPricingFacade(container);
      }
      return pricingFacade;
    },

    getBookingFacade: () => {
      if (!bookingFacade) {
        const { createBookingFacade } = require('../services/booking.service');
        bookingFacade = createBookingFacade(container);
      }
      return bookingFacade;
    },

    getPaymentsFacade: () => {
      if (!paymentsFacade) {
        const { createPaymentsFacade } = require('../services/payments.service');
        paymentsFacade = createPaymentsFacade(container);
      }
      return paymentsFacade;
    },

    getPayoutsFacade: () => {
      if (!payoutsFacade) {
        const { createPayoutsFacade } = require('../services/payouts.service');
        payoutsFacade = createPayoutsFacade(container);
      }
      return payoutsFacade;
    },

    getSearchFacade: () => {
      if (!searchFacade) {
        const { createSearchFacade } = require('../services/search.service');
        searchFacade = createSearchFacade(container);
      }
      return searchFacade;
    },

    getMapsFacade: () => {
      if (!mapsFacade) {
        const { createMapsFacade } = require('../services/maps.service');
        mapsFacade = createMapsFacade(container);
      }
      return mapsFacade;
    },

    getNotificationsFacade: () => {
      if (!notificationsFacade) {
        const { createNotificationsFacade } = require('../services/notifications.service');
        notificationsFacade = createNotificationsFacade(container);
      }
      return notificationsFacade;
    },

    getMediaFacade: () => {
      if (!mediaFacade) {
        // TODO: implement media module
        mediaFacade = { /* stub */ };
      }
      return mediaFacade;
    },

    getDisputesFacade: () => {
      if (!disputesFacade) {
        const { createDisputesFacade } = require('../services/disputes.service');
        disputesFacade = createDisputesFacade(container);
      }
      return disputesFacade;
    },

    getAdminFacade: () => {
      if (!adminFacade) {
        const { createAdminFacade } = require('../services/admin.service');
        adminFacade = createAdminFacade(container);
      }
      return adminFacade;
    },

    getCapabilityFacade: () => {
      if (!capabilityFacade) {
        const { createCapabilityFacade } = require('../services/capability.service');
        capabilityFacade = createCapabilityFacade(container);
      }
      return capabilityFacade;
    },

    getObservabilityFacade: () => {
      if (!observabilityFacade) {
        const { createObservabilityFacade } = require('../services/observability.service');
        observabilityFacade = createObservabilityFacade(container);
      }
      return observabilityFacade;
    },
  };

  const { PrismaBookingRepository } = require('../utils/booking.repository.impl');
  container.bookingRepo = new PrismaBookingRepository(prisma);

  containerInstance = container;
  return container;
}

export function getContainer(): Container {
  if (!containerInstance) {
    return createContainer();
  }
  return containerInstance;
}

export async function shutdownContainer(): Promise<void> {
  if (containerInstance) {
    await Promise.all([
      containerInstance.prisma.$disconnect(),
      containerInstance.redis.quit(),
      ...Object.values(containerInstance.queues).map((q) => q.close()),
    ]);
    containerInstance = null;
  }
}
