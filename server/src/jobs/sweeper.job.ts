import type { Container } from '../config/container';
import { DomainError, ERROR_CODES } from '../utils/errors';

export interface SweeperHandle {
  stop(): void;
  runOnce(): Promise<void>;
}

const MAX_OUTBOX_ATTEMPTS = 5;

export async function processRefundOutbox(
  container: Container
): Promise<{ processed: number; failed: number }> {
  if (
    typeof container.prisma?.outboxEvent?.findMany !== 'function' ||
    typeof container.prisma?.outboxEvent?.update !== 'function'
  ) {
    return { processed: 0, failed: 0 };
  }

  const now = container.clock?.now ? container.clock.now() : new Date();
  const pendingEvents = await container.prisma.outboxEvent.findMany({
    where: {
      type: 'refund.requested',
      dispatchedAt: null,
      availableAt: { lte: now },
      attempts: { lt: MAX_OUTBOX_ATTEMPTS },
    },
    orderBy: { id: 'asc' },
    take: 25,
  });

  if (!Array.isArray(pendingEvents) || pendingEvents.length === 0) {
    return { processed: 0, failed: 0 };
  }

  const paymentsFacade = container.getPaymentsFacade?.();
  if (typeof paymentsFacade?.initiateRefund !== 'function') {
    return { processed: 0, failed: 0 };
  }

  let processed = 0;
  let failed = 0;

  for (const event of pendingEvents) {
    try {
      const payload = (event.payload ?? {}) as Record<string, any>;
      const bookingId =
        typeof payload['bookingId'] === 'string' && payload['bookingId'].trim()
          ? payload['bookingId'].trim()
          : event.aggregateId;

      if (!bookingId) {
        throw new DomainError(
          ERROR_CODES.VALIDATION_FAILED,
          'Missing bookingId in refund.requested outbox event'
        );
      }

      let paymentId =
        typeof payload['paymentId'] === 'string' && payload['paymentId'].trim()
          ? payload['paymentId'].trim()
          : undefined;

      if (!paymentId && typeof container.prisma?.payment?.findFirst === 'function') {
        const payment = await container.prisma.payment.findFirst({
          where: {
            bookingId,
            status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] },
          },
          orderBy: { createdAt: 'desc' },
        });
        paymentId = payment?.id;
      }

      let amountPaise: number | undefined =
        typeof payload['amountPaise'] === 'number'
          ? payload['amountPaise']
          : typeof payload['refundPaise'] === 'number'
            ? payload['refundPaise']
            : undefined;

      if (amountPaise === undefined) {
        const pricingFacade = container.getPricingFacade?.();
        if (typeof pricingFacade?.previewRefund === 'function') {
          const preview = await pricingFacade.previewRefund({
            bookingId,
            cancellationTime: now,
          });
          amountPaise = preview?.refundPaise;
        }
      }

      if (amountPaise === undefined || !Number.isFinite(amountPaise)) {
        throw new DomainError(
          ERROR_CODES.VALIDATION_FAILED,
          'Missing or invalid refund amount in refund.requested outbox event'
        );
      }

      if (amountPaise <= 0) {
        await container.prisma.outboxEvent.update({
          where: { id: event.id },
          data: { dispatchedAt: now },
        });
        processed += 1;
        continue;
      }

      if (!paymentId) {
        throw new DomainError(
          ERROR_CODES.NOT_FOUND,
          `No captured or partially refunded payment found for booking ${bookingId}`
        );
      }

      const reason =
        typeof payload['reason'] === 'string' && payload['reason'].trim()
          ? payload['reason'].trim()
          : 'Booking cancellation';

      await paymentsFacade.initiateRefund({
        bookingId,
        paymentId,
        amountPaise: Math.round(amountPaise),
        reason,
        type: 'CANCELLATION',
      });

      await container.prisma.outboxEvent.update({
        where: { id: event.id },
        data: { dispatchedAt: now },
      });
      processed += 1;
    } catch (err) {
      failed += 1;
      const isFatalValidation =
        err instanceof DomainError &&
        (err.code === ERROR_CODES.VALIDATION_FAILED ||
          err.code === ERROR_CODES.NOT_FOUND ||
          err.code === ERROR_CODES.ILLEGAL_TRANSITION);

      container.logger?.error?.(
        { err, outboxEventId: String(event.id), fatal: isFatalValidation },
        'Failed to process refund.requested outbox event'
      );

      try {
        await container.prisma.outboxEvent.update({
          where: { id: event.id },
          data: {
            attempts: isFatalValidation ? MAX_OUTBOX_ATTEMPTS : { increment: 1 },
          },
        });
      } catch (updateErr) {
        container.logger?.error?.(
          { err: updateErr, outboxEventId: String(event.id) },
          'Failed to update outbox event attempts'
        );
      }
    }
  }

  return { processed, failed };
}

export function startInProcessSweeper(
  container: Container,
  intervalMs = 60_000
): SweeperHandle {
  if (container.config.NODE_ENV === 'test') {
    return {
      stop: () => {},
      runOnce: async () => {},
    };
  }

  let isRunning = false;

  const runStep = async (name: string, fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn();
    } catch (err) {
      container.logger.error({ err, step: name }, 'In-process sweeper step failed');
    }
  };

  const runOnce = async (): Promise<void> => {
    if (isRunning) {
      return;
    }
    isRunning = true;

    try {
      const bookingFacade = container.getBookingFacade();
      if (typeof bookingFacade?.expireStaleHolds === 'function') {
        await runStep('booking.expireStaleHolds', () => bookingFacade.expireStaleHolds());
      }
      if (typeof bookingFacade?.advanceLifecycle === 'function') {
        await runStep('booking.advanceLifecycle', () => bookingFacade.advanceLifecycle());
      }

      await runStep('outbox.processRefunds', () => processRefundOutbox(container));

      const payoutsFacade = container.getPayoutsFacade();
      if (typeof payoutsFacade?.schedulePayouts === 'function') {
        await runStep('payouts.schedulePayouts', () => payoutsFacade.schedulePayouts());
      }
      if (typeof payoutsFacade?.processPayoutBatch === 'function') {
        await runStep('payouts.processPayoutBatch', () => payoutsFacade.processPayoutBatch());
      }
    } finally {
      isRunning = false;
    }
  };

  const timer = setInterval(() => {
    void runOnce();
  }, intervalMs);

  timer.unref?.();

  return {
    stop: () => {
      clearInterval(timer);
    },
    runOnce,
  };
}
