import { Container } from '../config/container';
import { Payout, HostEarnings, PayoutStatus, calculatePayoutEligibility, isValidPayoutTransition } from '../utils/payout.entity';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { generateId } from '../utils/ids';
import { createPayoutLedgerEntries } from '../utils/payment.entity';
import { RazorpayRouteAdapter, createRazorpayRouteAdapter } from './razorpayRoute.adapter';

export interface PayoutsFacade {
  onboardHostForPayouts(hostId: string): Promise<{ contactId: string; fundAccountId: string }>;
  addHostBankAccount(
    hostId: string,
    bankDetails: { name: string; ifsc: string; accountNumber: string }
  ): Promise<{ fundAccountId: string; payoutStatus: string }>;

  schedulePayouts(): Promise<{ scheduled: number; failed: number }>;
  processPayout(bookingId: string): Promise<Payout>;
  processPayoutBatch(): Promise<{ processed: number; failed: number }>;
  handlePayoutWebhook(input: { rawPayload: string | Buffer; signature: string } | any): Promise<void>;

  getHostEarnings(hostId: string): Promise<HostEarnings>;
  getPayouts(
    hostId: string,
    status?: string,
    cursor?: string,
    limit?: number
  ): Promise<{ items: Payout[]; nextCursor: string | null }>;
  getPayout(payoutId: string): Promise<Payout | null>;
}

export function createPayoutsFacade(container: Container): PayoutsFacade {
  const useCases = new PayoutsUseCases(container);

  return {
    async onboardHostForPayouts(hostId) { return useCases.onboardHostForPayouts(hostId); },
    async addHostBankAccount(hostId, bankDetails) { return useCases.addHostBankAccount(hostId, bankDetails); },
    async schedulePayouts() { return useCases.schedulePayouts(); },
    async processPayout(bookingId) { return useCases.processPayout(bookingId); },
    async processPayoutBatch() { return useCases.processPayoutBatch(); },
    async handlePayoutWebhook(input) { return useCases.handlePayoutWebhook(input); },
    async getHostEarnings(hostId) { return useCases.getHostEarnings(hostId); },
    async getPayouts(hostId, status, cursor, limit) { return useCases.getPayouts(hostId, status as any, cursor, limit); },
    async getPayout(payoutId) { return useCases.getPayout(payoutId); },
  };
}

export class PayoutsUseCases {
  private razorpay: RazorpayRouteAdapter;

  constructor(private container: Container) {
    this.razorpay = createRazorpayRouteAdapter({
      keyId: container.config.RAZORPAY_KEY_ID,
      keySecret: container.config.RAZORPAY_KEY_SECRET,
      webhookSecret: container.config.RAZORPAY_WEBHOOK_SECRET,
      accountId: container.config.RAZORPAY_ROUTE_ACCOUNT_ID || '',
    });
  }

  private get prisma() { return this.container.prisma; }
  private get clock() { return this.container.clock; }
  private get config() { return this.container.config; }
  private get logger() { return this.container.logger; }
  private get queues() { return this.container.queues; }

  private isDemoPayoutMode(): boolean {
    return Boolean(this.config.ALLOW_DEMO_PAYMENTS) || !this.config.RAZORPAY_ROUTE_ACCOUNT_ID;
  }

  async onboardHostForPayouts(hostId: string): Promise<{
    contactId: string;
    fundAccountId: string;
  }> {
    const host = await this.prisma.user.findUnique({
      where: { id: hostId },
      include: { hostProfile: true },
    });

    if (!host) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Host not found');
    }

    if (!host.hostProfile?.payoutProviderAccountId) {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Bank account details required for payouts');
    }

    return {
      contactId: `cont_${hostId.slice(0, 8)}`,
      fundAccountId: host.hostProfile.payoutProviderAccountId,
    };
  }

  async addHostBankAccount(
    hostId: string,
    bankDetails: {
      name: string;
      ifsc: string;
      accountNumber: string;
    }
  ): Promise<{ fundAccountId: string; payoutStatus: string }> {
    const host = await this.prisma.user.findUnique({
      where: { id: hostId },
      include: { hostProfile: true },
    });

    if (!host) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Host not found');
    }

    let fundAccountId: string;

    if (this.isDemoPayoutMode()) {
      fundAccountId = `fa_demo_${generateId().slice(0, 12)}`;
    } else {
      const razorpayContact = await this.razorpay.createContact({
        name: host.fullName || bankDetails.name,
        email: host.email || `${host.id}@parkshare.local`,
        contact: host.phoneE164 || '+910000000000',
        type: 'vendor',
        reference_id: hostId,
      });

      const razorpayFundAccount = await this.razorpay.createFundAccount({
        contact_id: razorpayContact.id,
        account_type: 'bank_account',
        bank_account: {
          name: bankDetails.name,
          ifsc: bankDetails.ifsc,
          account_number: bankDetails.accountNumber,
        },
      });
      fundAccountId = razorpayFundAccount.id;
    }

    await this.prisma.hostProfile.upsert({
      where: { userId: hostId },
      create: {
        userId: hostId,
        payoutProviderAccountId: fundAccountId,
        payoutStatus: 'VERIFIED',
      },
      update: {
        payoutProviderAccountId: fundAccountId,
        payoutStatus: 'VERIFIED',
      },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: hostId,
        actorType: 'HOST',
        action: 'PAYOUT_BANK_ACCOUNT_ADDED',
        entity: 'host_profile',
        entityId: hostId,
        meta: {
          fundAccountId,
          ifsc: bankDetails.ifsc,
          accountLast4: bankDetails.accountNumber.slice(-4),
          demo: this.isDemoPayoutMode(),
        },
      },
    });

    return { fundAccountId, payoutStatus: 'VERIFIED' };
  }

  async schedulePayouts(): Promise<{ scheduled: number; failed: number }> {
    const completedBookings = await this.prisma.booking.findMany({
      where: {
        status: 'COMPLETED',
        payout: null,
      },
      include: {
        listing: { select: { hostId: true } },
      },
    });

    let scheduled = 0;
    let failed = 0;

    for (const booking of completedBookings) {
      try {
        const hostProfile = await this.prisma.hostProfile.findUnique({
          where: { userId: booking.listing.hostId },
        });

        if (!hostProfile || hostProfile.payoutStatus !== 'VERIFIED') {
          this.logger.warn({ bookingId: booking.id }, 'Host not verified for payouts');
          failed++;
          continue;
        }

        const eligibleAt = this.isDemoPayoutMode()
          ? this.clock.now()
          : calculatePayoutEligibility(booking.updatedAt);

        await this.prisma.payout.create({
          data: {
            id: generateId(),
            hostId: booking.listing.hostId,
            bookingId: booking.id,
            amountPaise: BigInt(Number(booking.hostPayoutPaise)),
            status: 'SCHEDULED',
            eligibleAt,
          },
        });

        const delayMs = Math.max(0, eligibleAt.getTime() - this.clock.now().getTime());
        if (this.queues?.['payouts']?.add) {
          await this.queues['payouts']
            .add('process-payout', { bookingId: booking.id }, { delay: delayMs, jobId: `payout:${booking.id}` })
            .catch((err) => this.logger.warn({ err, bookingId: booking.id }, 'Failed to queue payout job'));
        }

        scheduled++;
      } catch (err) {
        this.logger.error({ bookingId: booking.id, err }, 'Failed to schedule payout');
        failed++;
      }
    }

    return { scheduled, failed };
  }

  async processPayout(bookingId: string): Promise<Payout> {
    const payout = await this.prisma.payout.findUnique({
      where: { bookingId },
      include: {
        host: { include: { hostProfile: true } },
        booking: { include: { listing: true } },
      },
    });

    if (!payout) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Payout not found');
    }

    if (payout.status !== 'SCHEDULED' && payout.status !== 'ELIGIBLE') {
      throw new DomainError(
        ERROR_CODES.ILLEGAL_TRANSITION,
        `Cannot process payout with status ${payout.status}`
      );
    }

    if (payout.eligibleAt > this.clock.now()) {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Payout not yet eligible');
    }

    if (payout.providerRef) {
      throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, 'Payout already processed');
    }

    await this.updatePayoutStatus(payout.id, 'PROCESSING');

    const fundAccountId = payout.host?.hostProfile?.payoutProviderAccountId;
    if (!fundAccountId) {
      await this.updatePayoutStatus(payout.id, 'FAILED', { failureReason: 'Host payout account not found' });
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Host payout account not found');
    }

    const amountPaise = Number(payout.amountPaise);
    let providerRef: string;
    let finalStatus: PayoutStatus;

    try {
      if (this.isDemoPayoutMode()) {
        providerRef = `pout_demo_${generateId().slice(0, 12)}`;
        finalStatus = 'PAID';
      } else {
        const razorpayPayout = await this.razorpay.createPayout({
          account_number: this.config.RAZORPAY_ROUTE_ACCOUNT_ID!,
          fund_account_id: fundAccountId,
          amount: amountPaise,
          currency: 'INR',
          mode: 'IMPS',
          purpose: 'payout',
          reference_id: `payout_${payout.id}`,
          narration: `Payout for booking ${payout.booking.code}`,
        });
        providerRef = razorpayPayout.id;
        finalStatus = this.mapRazorpayStatus(razorpayPayout.status);
      }
    } catch (err: any) {
      const failureReason =
        err.code === '23P01' || err.message?.includes('insufficient_balance')
          ? 'Insufficient balance in Route account'
          : err.message || 'Unknown error';
      await this.updatePayoutStatus(payout.id, 'FAILED', { failureReason });
      throw err;
    }

    await this.prisma.payout.update({
      where: { id: payout.id },
      data: {
        providerRef,
        status: finalStatus,
      },
    });

    if (finalStatus === 'PAID') {
      await this.createPayoutLedgerEntries({
        bookingId: payout.bookingId,
        txId: generateId(),
        payoutAmountPaise: amountPaise,
      });
    }

    await this.emitOutboxEvent('payout.processed', payout.id, {
      payoutId: payout.id,
      bookingId: payout.bookingId,
      hostId: payout.hostId,
      amountPaise,
      status: finalStatus,
      providerRef,
    });

    const updated = await this.getPayout(payout.id);
    if (!updated) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Payout not found');
    }
    return updated;
  }

  async processPayoutBatch(): Promise<{ processed: number; failed: number }> {
    const now = this.clock.now();

    const eligiblePayouts = await this.prisma.payout.findMany({
      where: {
        status: { in: ['SCHEDULED', 'ELIGIBLE'] },
        eligibleAt: { lte: now },
      },
      take: 100,
    });

    let processed = 0;
    let failed = 0;

    for (const payout of eligiblePayouts) {
      try {
        await this.processPayout(payout.bookingId);
        processed++;
      } catch (err) {
        this.logger.error({ payoutId: payout.id, err }, 'Payout processing failed');
        failed++;
      }
    }

    return { processed, failed };
  }

  async handlePayoutWebhook(
    input: { rawPayload: string | Buffer; signature: string } | any
  ): Promise<void> {
    let razorpayPayout: any;

    if (input && typeof input === 'object' && 'rawPayload' in input && 'signature' in input) {
      const { event, valid } = this.razorpay.parseWebhook(input.rawPayload, input.signature);
      if (!valid || !event) {
        this.logger.warn('Invalid Razorpay Route payout webhook signature');
        throw new DomainError(ERROR_CODES.UNAUTHENTICATED, 'Invalid webhook signature');
      }
      razorpayPayout = event?.payload?.payout?.entity;
    } else {
      razorpayPayout = input?.payload?.payout?.entity ?? input;
    }

    if (!razorpayPayout?.id) {
      return;
    }

    const payout = await this.prisma.payout.findFirst({
      where: { providerRef: razorpayPayout.id },
    });

    if (!payout) {
      this.logger.warn({ providerRef: razorpayPayout.id }, 'Payout not found for webhook');
      return;
    }

    const newStatus = this.mapRazorpayStatus(razorpayPayout.status);

    if (!isValidPayoutTransition(payout.status as PayoutStatus, newStatus)) {
      this.logger.warn({ payoutId: payout.id, from: payout.status, to: newStatus }, 'Invalid payout status transition');
      return;
    }

    await this.prisma.payout.update({
      where: { id: payout.id },
      data: { status: newStatus },
    });

    if (newStatus === 'PAID') {
      await this.createPayoutLedgerEntries({
        bookingId: payout.bookingId,
        txId: generateId(),
        payoutAmountPaise: Number(payout.amountPaise),
      });
    }

    await this.emitOutboxEvent('payout.updated', payout.id, {
      payoutId: payout.id,
      status: newStatus,
      providerRef: razorpayPayout.id,
      failureReason: razorpayPayout.failure_reason ?? null,
    });
  }

  async getHostEarnings(hostId: string): Promise<HostEarnings> {
    const [totalEarned, pendingPayouts, availablePayouts, paidPayouts, nextPayout] = await Promise.all([
      this.prisma.payout.aggregate({
        where: { hostId, status: { notIn: ['FAILED', 'REVERSED'] } },
        _sum: { amountPaise: true },
      }),
      this.prisma.payout.aggregate({
        where: { hostId, status: { in: ['SCHEDULED', 'ELIGIBLE', 'PROCESSING'] } },
        _sum: { amountPaise: true },
      }),
      this.prisma.payout.aggregate({
        where: { hostId, status: 'ELIGIBLE' },
        _sum: { amountPaise: true },
      }),
      this.prisma.payout.aggregate({
        where: { hostId, status: 'PAID' },
        _sum: { amountPaise: true },
      }),
      this.prisma.payout.findFirst({
        where: { hostId, status: { in: ['SCHEDULED', 'ELIGIBLE'] } },
        orderBy: { eligibleAt: 'asc' },
        select: { eligibleAt: true, amountPaise: true },
      }),
    ]);

    return {
      hostId,
      totalEarnedPaise: Number(totalEarned._sum.amountPaise ?? 0),
      pendingPaise: Number(pendingPayouts._sum.amountPaise ?? 0),
      availablePaise: Number(availablePayouts._sum.amountPaise ?? 0),
      paidOutPaise: Number(paidPayouts._sum.amountPaise ?? 0),
      nextPayoutEligibleAt: nextPayout?.eligibleAt || null,
      nextPayoutAmountPaise: Number(nextPayout?.amountPaise ?? 0),
    };
  }

  async getPayouts(
    hostId: string,
    status?: PayoutStatus,
    cursor?: string,
    limit = 20
  ): Promise<{ items: Payout[]; nextCursor: string | null }> {
    const payouts = await this.prisma.payout.findMany({
      where: {
        hostId,
        ...(status ? { status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const items = payouts.slice(0, limit).map((p) => this.mapPayout(p));
    const nextCursor = payouts.length > limit ? payouts[limit]!.id : null;

    return { items, nextCursor };
  }

  async getPayout(payoutId: string): Promise<Payout | null> {
    const payout = await this.prisma.payout.findUnique({
      where: { id: payoutId },
    });
    return payout ? this.mapPayout(payout) : null;
  }

  private async updatePayoutStatus(
    payoutId: string,
    status: PayoutStatus,
    extra?: { failureReason?: string }
  ): Promise<void> {
    await this.prisma.payout.update({
      where: { id: payoutId },
      data: { status },
    });

    await this.emitOutboxEvent('payout.status_changed', payoutId, {
      payoutId,
      status,
      ...(extra?.failureReason ? { failureReason: extra.failureReason } : {}),
    });
  }

  private async createPayoutLedgerEntries(input: {
    bookingId: string;
    txId: string;
    payoutAmountPaise: number;
  }): Promise<void> {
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

  private async emitOutboxEvent(type: string, aggregateId: string, payload: any): Promise<void> {
    await this.prisma.outboxEvent.create({
      data: {
        aggregateType: 'payout',
        aggregateId,
        type,
        payload,
        availableAt: this.clock.now(),
      },
    });
  }

  private mapPayout(row: any): Payout {
    return {
      id: row.id,
      hostId: row.hostId,
      bookingId: row.bookingId,
      amountPaise: Number(row.amountPaise ?? 0),
      status: row.status,
      eligibleAt: row.eligibleAt,
      providerRef: row.providerRef ?? null,
      failureReason: null,
      createdAt: row.createdAt,
      updatedAt: row.createdAt,
    };
  }

  private mapRazorpayStatus(razorpayStatus: string): PayoutStatus {
    switch (razorpayStatus) {
      case 'pending':
        return 'SCHEDULED';
      case 'processing':
        return 'PROCESSING';
      case 'processed':
        return 'PAID';
      case 'failed':
        return 'FAILED';
      case 'reversed':
        return 'REVERSED';
      default:
        return 'SCHEDULED';
    }
  }
}
