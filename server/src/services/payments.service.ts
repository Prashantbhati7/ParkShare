import { Container } from '../config/container';
import { Refund, Payment, PaymentLedgerInput, RefundLedgerInput, PayoutLedgerInput, createPaymentLedgerEntries, createRefundLedgerEntries, createPayoutLedgerEntries } from '../utils/payment.entity';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { generateId } from '../utils/ids';
import { RazorpayAdapter, createRazorpayAdapter, RazorpayPaymentResponse } from './razorpay.adapter';

export interface DemoConfirmResult {
  payment: Payment;
  booking: any;
  outcome: 'captured' | 'failed' | 'refunded';
  refunded: boolean;
  refund?: Refund;
}

export interface PaymentsFacade {
  createOrder(input: {
    bookingId: string;
    amountPaise?: number;
    currency?: string;
    useGateway?: boolean;
    userId?: string;
    isAdmin?: boolean;
  }): Promise<{ orderId: string; paymentId?: string; keyId: string; amount: number; currency: string }>;

  verifyCheckoutPayment(input: {
    bookingId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    userId?: string;
    isAdmin?: boolean;
  }): Promise<DemoConfirmResult>;

  demoConfirmPayment(input: {
    bookingId: string;
    userId?: string;
    isAdmin?: boolean;
    paymentId?: string;
    outcome?: 'captured' | 'failed';
  }): Promise<DemoConfirmResult>;

  processWebhook(input: {
    rawPayload: string | Buffer;
    signature: string;
  }): Promise<void>;

  initiateRefund(input: {
    bookingId: string;
    paymentId: string;
    amountPaise: number;
    reason: string;
    type: 'CANCELLATION' | 'AUTO_LATE_PAYMENT' | 'ADMIN';
  }): Promise<Refund>;

  reconcileStaleOrders(): Promise<{ reconciled: number; errors: number }>;
}

export function createPaymentsFacade(container: Container): PaymentsFacade {
  const useCases = new PaymentsUseCases(container);

  return {
    async createOrder(input) { return useCases.createOrder(input); },
    async verifyCheckoutPayment(input) { return useCases.verifyCheckoutPayment(input); },
    async demoConfirmPayment(input) { return useCases.demoConfirmPayment(input); },
    async processWebhook(input) { return useCases.processWebhook(input); },
    async initiateRefund(input) { return useCases.initiateRefund(input); },
    async reconcileStaleOrders() { return useCases.reconcileStaleOrders(); },
  };
}

export class PaymentsUseCases {
  private razorpay: RazorpayAdapter;

  constructor(private container: Container) {
    this.razorpay = createRazorpayAdapter({
      keyId: container.config.RAZORPAY_KEY_ID,
      keySecret: container.config.RAZORPAY_KEY_SECRET,
      webhookSecret: container.config.RAZORPAY_WEBHOOK_SECRET,
    });
  }

  private get prisma() { return this.container.prisma; }
  private get clock() { return this.container.clock; }
  private get config() { return this.container.config; }
  private get logger() { return this.container.logger; }
  private get queues() { return this.container.queues; }

  private isDemoGatewayMode(): boolean {
    return (
      Boolean(this.config.ALLOW_DEMO_PAYMENTS) &&
      (!this.config.RAZORPAY_KEY_ID.startsWith('rzp_live_') || this.config.NODE_ENV !== 'production')
    );
  }

  async createOrder(input: {
    bookingId: string;
    amountPaise?: number;
    currency?: string;
    useGateway?: boolean;
    userId?: string;
    isAdmin?: boolean;
  }): Promise<{ orderId: string; paymentId: string; keyId: string; amount: number; currency: string }> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: input.bookingId },
      select: { id: true, code: true, renterId: true, totalPaise: true, status: true },
    });

    if (!booking) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');
    }

    if (input.userId && !input.isAdmin && booking.renterId !== input.userId) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your booking');
    }

    if (booking.status !== 'PENDING_PAYMENT') {
      throw new DomainError(
        ERROR_CODES.ILLEGAL_TRANSITION,
        `Cannot create payment order for booking in status ${booking.status}`
      );
    }

    const expectedAmountPaise = Number(booking.totalPaise);
    if (input.amountPaise !== undefined && expectedAmountPaise !== input.amountPaise) {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Amount mismatch');
    }

    const forceGateway =
      Boolean(input.useGateway) &&
      Boolean(this.config.RAZORPAY_KEY_ID) &&
      Boolean(this.config.RAZORPAY_KEY_SECRET);
    const useDemoOrder = !forceGateway && this.isDemoGatewayMode();

    const existingPayment = await this.prisma.payment.findFirst({
      where: { bookingId: input.bookingId, status: 'CREATED' },
      orderBy: { createdAt: 'desc' },
    });

    if (existingPayment && !(forceGateway && existingPayment.providerOrderId.startsWith('order_demo_'))) {
      if (useDemoOrder || existingPayment.providerOrderId.startsWith('order_demo_')) {
        return {
          orderId: existingPayment.providerOrderId,
          paymentId: existingPayment.id,
          keyId: this.config.RAZORPAY_KEY_ID,
          amount: Number(existingPayment.amountPaise),
          currency: existingPayment.currency,
        };
      }

      const order = await this.razorpay.fetchOrder(existingPayment.providerOrderId);
      return {
        orderId: order.id,
        paymentId: existingPayment.id,
        keyId: this.config.RAZORPAY_KEY_ID,
        amount: order.amount,
        currency: order.currency,
      };
    }

    const currency = input.currency || 'INR';
    let providerOrderId: string;
    let orderAmount = expectedAmountPaise;
    let orderCurrency = currency;

    if (useDemoOrder) {
      providerOrderId = `order_demo_${generateId().slice(0, 12)}`;
    } else {
      const receipt = `booking_${booking.code}`;
      const order = await this.razorpay.createOrder({
        amount: expectedAmountPaise,
        currency,
        receipt,
        notes: {
          bookingId: input.bookingId,
          bookingCode: booking.code,
        },
      });
      providerOrderId = order.id;
      orderAmount = order.amount;
      orderCurrency = order.currency;
    }

    const payment = await this.prisma.payment.create({
      data: {
        id: generateId(),
        bookingId: input.bookingId,
        provider: 'RAZORPAY',
        providerOrderId,
        amountPaise: BigInt(orderAmount),
        currency: orderCurrency,
        status: 'CREATED',
      },
    });

    if (this.queues?.['payments']?.add) {
      await this.queues['payments']
        .add(
          'reconcile-orders',
          {},
          {
            delay: 2 * 60 * 1000,
            jobId: `reconcile:${payment.id}`,
          }
        )
        .catch((err) => this.logger.warn({ err, paymentId: payment.id }, 'Failed to enqueue payment reconciliation'));
    }

    return {
      orderId: providerOrderId,
      paymentId: payment.id,
      keyId: this.config.RAZORPAY_KEY_ID,
      amount: orderAmount,
      currency: orderCurrency,
    };
  }

  // Essential for local/test-mode flows where webhooks cannot reach localhost.
  async verifyCheckoutPayment(input: {
    bookingId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    userId?: string;
    isAdmin?: boolean;
  }): Promise<DemoConfirmResult> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: input.bookingId },
    });

    if (!booking) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');
    }

    if (input.userId && !input.isAdmin && booking.renterId !== input.userId) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your booking');
    }

    const valid = this.razorpay.verifyCheckoutSignature({
      orderId: input.razorpayOrderId,
      paymentId: input.razorpayPaymentId,
      signature: input.razorpaySignature,
    });

    if (!valid) {
      throw new DomainError(ERROR_CODES.UNAUTHENTICATED, 'Invalid Razorpay payment signature');
    }

    const payment = await this.prisma.payment.findUnique({
      where: { providerOrderId: input.razorpayOrderId },
    });

    if (!payment || payment.bookingId !== input.bookingId) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Payment order not found for booking');
    }

    if (
      payment.status === 'CAPTURED' &&
      (booking.status === 'CONFIRMED' || booking.status === 'ACTIVE' || booking.status === 'COMPLETED')
    ) {
      const currentBooking = await this.container.getBookingFacade().getBooking(booking.id);
      return {
        payment: this.mapPayment(payment),
        booking: currentBooking,
        outcome: 'captured',
        refunded: false,
      };
    }

    if (booking.status !== 'PENDING_PAYMENT' && booking.status !== 'EXPIRED') {
      throw new DomainError(
        ERROR_CODES.ILLEGAL_TRANSITION,
        `Cannot verify payment for booking in status ${booking.status}`
      );
    }

    let paymentMethod = 'razorpay';
    try {
      const rzpPayment = await this.razorpay.fetchPayment(input.razorpayPaymentId);
      if (rzpPayment?.method) {
        paymentMethod = rzpPayment.method;
      }
      if (rzpPayment?.status === 'authorized') {
        await this.razorpay.capturePayment(input.razorpayPaymentId, Number(payment.amountPaise));
      }
    } catch (err) {
      this.logger.warn(
        { err, paymentId: input.razorpayPaymentId },
        'Could not fetch/auto-capture Razorpay payment details after valid signature; continuing confirmation'
      );
    }

    return this.capturePaymentAndConfirmBooking(payment, booking, {
      providerPaymentId: input.razorpayPaymentId,
      method: paymentMethod,
    });
  }

  // Reuses the webhook capture + ledger + 23P01 late-payment auto-refund protocol.
  async demoConfirmPayment(input: {
    bookingId: string;
    userId?: string;
    isAdmin?: boolean;
    paymentId?: string;
    outcome?: 'captured' | 'failed';
  }): Promise<DemoConfirmResult> {
    if (!this.config.ALLOW_DEMO_PAYMENTS) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Demo payments are disabled');
    }

    const booking = await this.prisma.booking.findUnique({
      where: { id: input.bookingId },
      include: { payments: true },
    });

    if (!booking) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');
    }

    if (input.userId && !input.isAdmin && booking.renterId !== input.userId) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your booking');
    }

    let payment = input.paymentId
      ? await this.prisma.payment.findUnique({ where: { id: input.paymentId } })
      : await this.prisma.payment.findFirst({
          where: { bookingId: input.bookingId },
          orderBy: { createdAt: 'desc' },
        });

    if (input.paymentId && (!payment || payment.bookingId !== input.bookingId)) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Payment not found');
    }

    const outcome = input.outcome ?? 'captured';

    if (outcome === 'failed') {
      if (booking.status !== 'PENDING_PAYMENT' && booking.status !== 'EXPIRED') {
        throw new DomainError(
          ERROR_CODES.ILLEGAL_TRANSITION,
          `Cannot mark payment failed for booking in status ${booking.status}`
        );
      }

      if (payment && payment.status !== 'CREATED') {
        throw new DomainError(
          ERROR_CODES.ILLEGAL_TRANSITION,
          `Cannot mark payment failed when payment status is ${payment.status}`
        );
      }

      if (!payment) {
        payment = await this.prisma.payment.create({
          data: {
            id: generateId(),
            bookingId: input.bookingId,
            provider: 'RAZORPAY',
            providerOrderId: `order_demo_${generateId().slice(0, 12)}`,
            amountPaise: BigInt(Number(booking.totalPaise)),
            currency: 'INR',
            status: 'CREATED',
          },
        });
      }

      const providerPaymentId = payment.providerPaymentId ?? `pay_demo_${generateId().slice(0, 12)}`;
      const failedPayment = await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: 'FAILED',
          failureCode: 'DEMO_FAILED',
          providerPaymentId,
        },
      });

      await this.emitOutboxEvent('payment.failed', payment.id, {
        paymentId: payment.id,
        bookingId: payment.bookingId,
        providerPaymentId,
        failureCode: 'DEMO_FAILED',
        failureReason: 'Simulated demo payment failure',
        failedAt: this.clock.now().toISOString(),
      });

      const currentBooking = await this.container.getBookingFacade().getBooking(booking.id);
      return {
        payment: this.mapPayment(failedPayment),
        booking: currentBooking,
        outcome: 'failed',
        refunded: false,
      };
    }

    if (
      payment &&
      payment.status === 'CAPTURED' &&
      (booking.status === 'CONFIRMED' || booking.status === 'ACTIVE' || booking.status === 'COMPLETED')
    ) {
      const currentBooking = await this.container.getBookingFacade().getBooking(booking.id);
      return {
        payment: this.mapPayment(payment),
        booking: currentBooking,
        outcome: 'captured',
        refunded: false,
      };
    }

    if (booking.status !== 'PENDING_PAYMENT' && booking.status !== 'EXPIRED') {
      throw new DomainError(
        ERROR_CODES.ILLEGAL_TRANSITION,
        `Cannot capture payment for booking in status ${booking.status}`
      );
    }

    if (payment && payment.status !== 'CREATED' && payment.status !== 'CAPTURED') {
      throw new DomainError(
        ERROR_CODES.ILLEGAL_TRANSITION,
        `Cannot capture payment with status ${payment.status}`
      );
    }

    if (!payment) {
      payment = await this.prisma.payment.create({
        data: {
          id: generateId(),
          bookingId: input.bookingId,
          provider: 'RAZORPAY',
          providerOrderId: `order_demo_${generateId().slice(0, 12)}`,
          amountPaise: BigInt(Number(booking.totalPaise)),
          currency: 'INR',
          status: 'CREATED',
        },
      });
    }

    const providerPaymentId = payment.providerPaymentId ?? `pay_demo_${generateId().slice(0, 12)}`;
    return this.capturePaymentAndConfirmBooking(payment, booking, {
      providerPaymentId,
      method: 'demo',
    });
  }

  // Idempotent via webhook_events unique constraint.
  async processWebhook(input: {
    rawPayload: string | Buffer;
    signature: string;
  }): Promise<void> {
    const { event, valid } = this.razorpay.parseWebhook(input.rawPayload, input.signature);

    if (!valid || !event) {
      await this.storeWebhookEvent(event, false, 'Invalid signature');
      throw new DomainError(ERROR_CODES.UNAUTHENTICATED, 'Invalid webhook signature');
    }

    const stored = await this.storeWebhookEvent(event, true, null);
    if (!stored) {
      return;
    }

    switch (event.event) {
      case 'payment.captured':
        await this.handlePaymentCaptured(event.payload.payment.entity);
        break;
      case 'payment.failed':
        await this.handlePaymentFailed(event.payload.payment.entity);
        break;
      case 'refund.processed':
        await this.handleRefundProcessed((event.payload as any).refund?.entity ?? event.payload.payment.entity);
        break;
      case 'refund.failed':
        await this.handleRefundFailed((event.payload as any).refund?.entity ?? event.payload.payment.entity);
        break;
      default:
        this.logger.debug({ eventType: event.event }, 'Unhandled webhook event type');
    }

    await this.prisma.webhookEvent.update({
      where: { id: stored.id },
      data: { processedAt: this.clock.now() },
    });
  }

  private async storeWebhookEvent(
    event: any,
    signatureValid: boolean,
    error: string | null
  ): Promise<{ id: string } | null> {
    const eventId =
      event?.event_id ||
      event?.id ||
      (signatureValid ? `evt_${generateId()}` : `invalid_${generateId()}`);

    try {
      const webhookEvent = await this.prisma.webhookEvent.create({
        data: {
          id: generateId(),
          provider: 'RAZORPAY',
          eventId,
          eventType: event?.event || 'unknown',
          payload: event ?? {},
          signatureValid,
          error,
          receivedAt: this.clock.now(),
        },
      });
      return webhookEvent;
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return null;
      }
      throw err;
    }
  }

  private async handlePaymentCaptured(razorpayPayment: RazorpayPaymentResponse): Promise<void> {
    const providerOrderId = razorpayPayment.order_id;
    const providerPaymentId = razorpayPayment.id;
    const amountPaise = Number(razorpayPayment.amount);

    const payment = await this.prisma.payment.findUnique({
      where: { providerOrderId },
      include: { booking: true },
    });

    if (!payment) {
      this.logger.error({ providerOrderId }, 'Payment record not found for captured payment');
      return;
    }

    if (Number(payment.amountPaise) !== amountPaise) {
      this.logger.error(
        { paymentId: payment.id, expected: Number(payment.amountPaise), received: amountPaise },
        'Amount mismatch'
      );
      await this.createMismatch({
        bookingId: payment.bookingId,
        type: 'CAPTURED_UNCONFIRMED',
        details: { expected: Number(payment.amountPaise), received: amountPaise },
      });
      return;
    }

    await this.capturePaymentAndConfirmBooking(payment, payment.booking, {
      providerPaymentId,
      method: razorpayPayment.method || 'card',
    });
  }

  private async capturePaymentAndConfirmBooking(
    payment: any,
    booking: any,
    opts: { providerPaymentId: string; method: string }
  ): Promise<DemoConfirmResult> {
    let latestPayment = payment;

    if (payment.status !== 'CAPTURED') {
      latestPayment = await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: 'CAPTURED',
          providerPaymentId: opts.providerPaymentId,
          method: opts.method,
          capturedAt: this.clock.now(),
        },
      });

      await this.emitOutboxEvent('payment.captured', payment.id, {
        paymentId: payment.id,
        bookingId: payment.bookingId,
        providerPaymentId: opts.providerPaymentId,
        amountPaise: Number(payment.amountPaise),
        method: opts.method,
        capturedAt: this.clock.now().toISOString(),
      });

      const snapshotInput = this.normalizePriceSnapshot(
        booking?.priceSnapshot,
        Number(payment.amountPaise)
      );
      await this.createPaymentLedgerEntries({
        bookingId: payment.bookingId,
        txId: generateId(),
        priceSnapshot: snapshotInput,
      });
    }

    const confirmation = await this.confirmBookingWithRevival(
      payment.bookingId,
      payment.id,
      opts.providerPaymentId
    );

    const refreshedPayment =
      (await this.prisma.payment.findUnique({ where: { id: payment.id } })) ?? latestPayment;
    const refreshedBooking = await this.container.getBookingFacade().getBooking(payment.bookingId);

    return {
      payment: this.mapPayment(refreshedPayment),
      booking: refreshedBooking,
      outcome: confirmation.refunded ? 'refunded' : 'captured',
      refunded: confirmation.refunded,
      ...(confirmation.refund ? { refund: confirmation.refund } : {}),
    };
  }

  /**
   * Confirm booking with late payment revival logic
   * ADR 0008: If hold expired, attempt safe reactivation; on 23P01 conflict, auto-refund.
   */
  private async confirmBookingWithRevival(
    bookingId: string,
    paymentId: string,
    providerPaymentId: string
  ): Promise<{ refunded: boolean; refund?: Refund }> {
    const bookingFacade = this.container.getBookingFacade();
    const booking = await bookingFacade.getBooking(bookingId);

    if (!booking) {
      this.logger.error({ bookingId }, 'Booking not found for payment confirmation');
      return { refunded: false };
    }

    if (booking.status === 'CONFIRMED' || booking.status === 'ACTIVE' || booking.status === 'COMPLETED') {
      return { refunded: false };
    }

    if (booking.status === 'PENDING_PAYMENT' || booking.status === 'EXPIRED') {
      if (booking.status === 'EXPIRED') {
        this.logger.info({ bookingId }, 'Attempting late payment revival');
      }

      try {
        await bookingFacade.confirmBooking(bookingId, providerPaymentId);
        this.logger.info({ bookingId, status: booking.status }, 'Booking confirmed');
        return { refunded: false };
      } catch (err: any) {
        if (this.isExclusionConflictError(err)) {
          this.logger.warn({ bookingId }, 'Space no longer available (23P01), initiating auto-refund');

          const refund = await this.initiateRefund({
            bookingId,
            paymentId,
            amountPaise: Number(booking.totalPaise),
            reason: 'Space rebooked after late payment',
            type: 'AUTO_LATE_PAYMENT',
          });
          return { refunded: true, refund };
        }
        throw err;
      }
    }

    // Cancelled before capture: automatically refund captured funds
    if (booking.status === 'CANCELLED_BY_RENTER' || booking.status === 'CANCELLED_BY_HOST') {
      this.logger.warn({ bookingId, status: booking.status }, 'Payment captured on cancelled booking; auto-refunding');
      const refund = await this.initiateRefund({
        bookingId,
        paymentId,
        amountPaise: Number(booking.totalPaise),
        reason: `Booking already ${booking.status}`,
        type: 'AUTO_LATE_PAYMENT',
      });
      return { refunded: true, refund };
    }

    this.logger.warn({ bookingId, status: booking.status }, 'Payment captured for unexpected booking status');
    return { refunded: false };
  }

  private isExclusionConflictError(err: any): boolean {
    if (!err) return false;
    return (
      err.code === '23P01' ||
      err.meta?.code === '23P01' ||
      err.code === ERROR_CODES.SLOT_UNAVAILABLE ||
      String(err.message || '').includes('23P01') ||
      String(err.message || '').includes('bookings_no_overlap')
    );
  }

  private normalizePriceSnapshot(
    rawSnapshot: any,
    fallbackTotalPaise: number
  ): PaymentLedgerInput['priceSnapshot'] {
    const totalMinor = Number(rawSnapshot?.totalMinor ?? fallbackTotalPaise);
    const serviceFeeMinor = Number(rawSnapshot?.serviceFeeMinor ?? 0);
    const gstMinor = Number(rawSnapshot?.gstMinor ?? 0);

    if (totalMinor >= 0 && serviceFeeMinor >= 0 && gstMinor >= 0 && totalMinor >= serviceFeeMinor + gstMinor) {
      return {
        baseMinor: Number(rawSnapshot?.baseMinor ?? totalMinor - serviceFeeMinor - gstMinor),
        serviceFeeMinor,
        gstMinor,
        totalMinor,
        lines: Array.isArray(rawSnapshot?.lines) ? rawSnapshot.lines : [],
      };
    }

    return {
      baseMinor: fallbackTotalPaise,
      serviceFeeMinor: 0,
      gstMinor: 0,
      totalMinor: fallbackTotalPaise,
      lines: [{ name: 'Parking', amountMinor: fallbackTotalPaise, type: 'BASE' }],
    };
  }

  private async handlePaymentFailed(razorpayPayment: RazorpayPaymentResponse): Promise<void> {
    const payment = await this.prisma.payment.findUnique({
      where: { providerOrderId: razorpayPayment.order_id },
    });

    if (!payment) return;

    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: 'FAILED',
        failureCode: razorpayPayment.error_code,
        providerPaymentId: razorpayPayment.id,
      },
    });

    await this.emitOutboxEvent('payment.failed', payment.id, {
      paymentId: payment.id,
      bookingId: payment.bookingId,
      providerPaymentId: razorpayPayment.id,
      failureCode: razorpayPayment.error_code,
      failureReason: razorpayPayment.error_description,
      failedAt: this.clock.now().toISOString(),
    });

    this.logger.info({ paymentId: payment.id }, 'Payment failed');
  }

  private async handleRefundProcessed(razorpayRefund: any): Promise<void> {
    const refund = await this.prisma.refund.findFirst({
      where: { providerRefundId: razorpayRefund.id },
    });

    if (!refund) return;

    await this.prisma.refund.update({
      where: { id: refund.id },
      data: {
        status: 'PROCESSED',
        providerRefundId: razorpayRefund.id,
      },
    });

    await this.updatePaymentRefundStatus(refund.paymentId);

    this.logger.info({ refundId: refund.id }, 'Refund processed');

    await this.emitOutboxEvent('refund.processed', refund.id, {
      refundId: refund.id,
      paymentId: refund.paymentId,
      bookingId: refund.bookingId,
      amountPaise: Number(refund.amountPaise),
      providerRefundId: razorpayRefund.id,
      processedAt: this.clock.now().toISOString(),
    });
  }

  private async handleRefundFailed(razorpayRefund: any): Promise<void> {
    const refund = await this.prisma.refund.findFirst({
      where: { providerRefundId: razorpayRefund.id },
    });

    if (!refund) return;

    await this.prisma.refund.update({
      where: { id: refund.id },
      data: { status: 'FAILED' },
    });

    await this.emitOutboxEvent('refund.failed', refund.id, {
      refundId: refund.id,
      paymentId: refund.paymentId,
      bookingId: refund.bookingId,
      amountPaise: Number(refund.amountPaise),
      providerRefundId: razorpayRefund.id,
      failureCode: razorpayRefund.error_code,
      failureReason: razorpayRefund.error_description,
      failedAt: this.clock.now().toISOString(),
    });

    this.logger.warn({ refundId: refund.id }, 'Refund failed');
  }

  async initiateRefund(input: {
    bookingId: string;
    paymentId: string;
    amountPaise: number;
    reason: string;
    type: 'CANCELLATION' | 'AUTO_LATE_PAYMENT' | 'ADMIN';
  }): Promise<Refund> {
    const payment = await this.prisma.payment.findUnique({
      where: { id: input.paymentId },
      include: { booking: { include: { listing: true } } },
    });

    if (!payment) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Payment not found');
    }

    if (payment.status !== 'CAPTURED' && payment.status !== 'PARTIALLY_REFUNDED') {
      throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, 'Payment not captured');
    }

    const priorRefundsAgg = await this.prisma.refund.aggregate({
      where: {
        paymentId: payment.id,
        status: { in: ['PROCESSED', 'PENDING'] },
      },
      _sum: { amountPaise: true },
    });

    const priorRefundedPaise = Number(priorRefundsAgg?._sum?.amountPaise ?? 0);
    const remainingRefundablePaise = Number(payment.amountPaise) - priorRefundedPaise;

    if (remainingRefundablePaise <= 0) {
      throw new DomainError(
        ERROR_CODES.ILLEGAL_TRANSITION,
        'Payment has no remaining refundable amount'
      );
    }

    if (input.amountPaise <= 0 || input.amountPaise > remainingRefundablePaise) {
      throw new DomainError(
        ERROR_CODES.VALIDATION_FAILED,
        `Refund amount ${input.amountPaise} exceeds remaining refundable amount ${remainingRefundablePaise}`
      );
    }

    const refundAmountPaise = input.amountPaise;
    const idempotencyKey = `refund:${input.bookingId}:${input.type}:${generateId()}`;

    const refund = await this.prisma.refund.create({
      data: {
        id: generateId(),
        paymentId: input.paymentId,
        bookingId: input.bookingId,
        amountPaise: BigInt(refundAmountPaise),
        reason: `${input.type}: ${input.reason}`,
        idempotencyKey,
        status: 'PENDING',
      },
    });

    await this.emitOutboxEvent('refund.initiated', refund.id, {
      refundId: refund.id,
      paymentId: refund.paymentId,
      bookingId: refund.bookingId,
      amountPaise: refundAmountPaise,
      reason: input.reason,
      type: input.type,
      initiatedAt: this.clock.now().toISOString(),
    });

    const isDemoRefund =
      Boolean(this.config.ALLOW_DEMO_PAYMENTS) &&
      (!payment.providerPaymentId ||
        payment.providerPaymentId.startsWith('pay_demo_') ||
        payment.providerOrderId.startsWith('order_demo_') ||
        this.isDemoGatewayMode());

    let providerRefundId: string;
    try {
      if (isDemoRefund) {
        providerRefundId = `rfnd_demo_${generateId().slice(0, 12)}`;
      } else {
        if (!payment.providerPaymentId) {
          throw new DomainError(ERROR_CODES.PAYMENT_PROVIDER_ERROR, 'Missing provider payment ID for refund');
        }
        const razorpayRefund = await this.razorpay.createRefund({
          paymentId: payment.providerPaymentId,
          amount: refundAmountPaise,
          notes: { bookingId: input.bookingId, reason: input.reason, type: input.type },
          receipt: `refund_${refund.id}`,
        });
        providerRefundId = razorpayRefund.id;
      }
    } catch (err: any) {
      await this.prisma.refund.update({
        where: { id: refund.id },
        data: { status: 'FAILED' },
      });
      this.logger.error({ refundId: refund.id, err }, 'Gateway refund failed');
      throw err;
    }

    const updatedRefund = await this.prisma.refund.update({
      where: { id: refund.id },
      data: {
        providerRefundId,
        status: 'PROCESSED',
      },
    });

    await this.updatePaymentRefundStatus(payment.id);

    const snapshot = (payment.booking?.priceSnapshot ?? {}) as any;
    const isFullRefund = refundAmountPaise === Number(payment.amountPaise);
    const feeRefundPaise = isFullRefund ? Number(snapshot.serviceFeeMinor ?? 0) : 0;
    const gstRefundPaise = isFullRefund ? Number(snapshot.gstMinor ?? 0) : 0;
    const validBreakdown = feeRefundPaise + gstRefundPaise <= refundAmountPaise;

    await this.createRefundLedgerEntries({
      bookingId: input.bookingId,
      txId: generateId(),
      refundAmountPaise,
      refundBreakdown: {
        baseRefundPaise: validBreakdown
          ? refundAmountPaise - feeRefundPaise - gstRefundPaise
          : refundAmountPaise,
        feeRefundPaise: validBreakdown ? feeRefundPaise : 0,
        gstRefundPaise: validBreakdown ? gstRefundPaise : 0,
      },
    });

    await this.emitOutboxEvent('refund.processed', refund.id, {
      refundId: refund.id,
      paymentId: refund.paymentId,
      bookingId: refund.bookingId,
      amountPaise: refundAmountPaise,
      providerRefundId,
      processedAt: this.clock.now().toISOString(),
    });

    this.logger.info({ refundId: refund.id, isDemoRefund }, 'Refund processed');
    return this.mapRefund(updatedRefund);
  }

  private async updatePaymentRefundStatus(paymentId: string): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) return;

    const totalRefunded = await this.prisma.refund.aggregate({
      where: { paymentId: payment.id, status: 'PROCESSED' },
      _sum: { amountPaise: true },
    });

    const refundedSum = Number(totalRefunded?._sum?.amountPaise ?? 0);
    const paymentAmount = Number(payment.amountPaise);

    if (refundedSum >= paymentAmount && paymentAmount > 0) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'REFUNDED' },
      });
    } else if (refundedSum > 0) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'PARTIALLY_REFUNDED' },
      });
    }
  }

  async reconcileStaleOrders(): Promise<{ reconciled: number; errors: number }> {
    const stalePayments = await this.prisma.payment.findMany({
      where: {
        status: 'CREATED',
        createdAt: { lt: new Date(this.clock.now().getTime() - 2 * 60 * 1000) },
      },
      take: 50,
    });

    let reconciled = 0;
    let errors = 0;

    for (const payment of stalePayments) {
      try {
        if (this.isDemoGatewayMode() && payment.providerOrderId.startsWith('order_demo_')) {
          continue;
        }

        const order = await this.razorpay.fetchOrder(payment.providerOrderId);
        const capturedPayment = await this.findCapturedPaymentForOrder(order.id);

        if (capturedPayment) {
          await this.handlePaymentCaptured(capturedPayment);
          reconciled++;
        } else if (order.status === 'paid') {
          this.logger.warn({ orderId: order.id }, 'Order paid but no captured payment item found');
        }
      } catch (err) {
        this.logger.error({ paymentId: payment.id, err }, 'Reconciliation error');
        errors++;
      }
    }

    return { reconciled, errors };
  }

  private async findCapturedPaymentForOrder(orderId: string): Promise<RazorpayPaymentResponse | null> {
    const response = await this.razorpay.fetchPaymentsForOrder(orderId);
    return response.items.find((p) => p.status === 'captured') ?? null;
  }

  private async createPaymentLedgerEntries(input: PaymentLedgerInput): Promise<void> {
    const entries = createPaymentLedgerEntries(input);

    await this.prisma.$transaction(
      entries.map((e) =>
        this.prisma.ledgerEntry.create({
          data: {
            bookingId: e.bookingId,
            txId: e.txId,
            account: e.account,
            amountPaise: BigInt(e.amountPaise),
          },
        })
      )
    );
  }

  private async createRefundLedgerEntries(input: RefundLedgerInput): Promise<void> {
    const entries = createRefundLedgerEntries(input);

    await this.prisma.$transaction(
      entries.map((e) =>
        this.prisma.ledgerEntry.create({
          data: {
            bookingId: e.bookingId,
            txId: e.txId,
            account: e.account,
            amountPaise: BigInt(e.amountPaise),
          },
        })
      )
    );
  }

  async createPayoutLedgerEntries(input: PayoutLedgerInput): Promise<void> {
    const entries = createPayoutLedgerEntries(input);

    await this.prisma.$transaction(
      entries.map((e) =>
        this.prisma.ledgerEntry.create({
          data: {
            bookingId: e.bookingId,
            txId: e.txId,
            account: e.account,
            amountPaise: BigInt(e.amountPaise),
          },
        })
      )
    );
  }

  private async createMismatch(input: {
    bookingId: string;
    type: 'CAPTURED_UNCONFIRMED' | 'CONFIRMED_UNCAPTURED' | 'REFUND_MISMATCH';
    details: any;
  }): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorType: 'SYSTEM',
        action: 'PAYMENT_MISMATCH',
        entity: 'booking',
        entityId: input.bookingId,
        meta: {
          type: input.type,
          details: input.details,
          detectedAt: this.clock.now().toISOString(),
        },
      },
    });
  }

  private async emitOutboxEvent(type: string, aggregateId: string, payload: any): Promise<void> {
    await this.prisma.outboxEvent.create({
      data: {
        aggregateType: 'payment',
        aggregateId,
        type,
        payload,
        availableAt: this.clock.now(),
      },
    });
  }

  private mapPayment(row: any): Payment {
    return {
      id: row.id,
      bookingId: row.bookingId,
      provider: row.provider,
      providerOrderId: row.providerOrderId,
      providerPaymentId: row.providerPaymentId ?? null,
      amountPaise: Number(row.amountPaise ?? 0),
      currency: row.currency,
      status: row.status,
      method: row.method ?? null,
      failureCode: row.failureCode ?? null,
      capturedAt: row.capturedAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private mapRefund(row: any): Refund {
    return {
      id: row.id,
      paymentId: row.paymentId,
      bookingId: row.bookingId,
      amountPaise: Number(row.amountPaise ?? 0),
      reason: row.reason,
      providerRefundId: row.providerRefundId ?? null,
      status: row.status,
      idempotencyKey: row.idempotencyKey,
      createdAt: row.createdAt,
    };
  }
}
