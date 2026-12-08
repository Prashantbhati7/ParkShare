import { Container } from '../config/container';
import { Booking, BookingEvent, BookingStatus, generateBookingCode, generateQrSecret, createBlockedRange, isValidTransition } from '../utils/booking.entity';
import { evaluateRangeAvailability } from './availability.service';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { generateId } from '../utils/ids';
import { CreateEventData } from '../utils/booking.repository';

export interface BookingFacade {
  createBooking(input: {
    renterId: string;
    listingId: string;
    vehicleId: string;
    startAt: Date;
    endAt: Date;
    idempotencyKey: string;
  }): Promise<{ booking: Booking; quoteId: string }>;

  getBooking(bookingId: string, userId?: string): Promise<Booking | null>;
  getRenterBookings(renterId: string, cursor?: string, limit?: number): Promise<Booking[]>;
  getHostBookings(hostId: string, cursor?: string, limit?: number): Promise<Booking[]>;
  getBookingEvents(bookingId: string): Promise<BookingEvent[]>;

  cancelBooking(input: {
    bookingId: string;
    actorId: string;
    actorType: 'RENTER' | 'HOST' | 'SYSTEM';
    reason?: string;
  }): Promise<Booking>;

  confirmBooking(bookingId: string, paymentId: string): Promise<Booking>;
  expireStaleHolds(limit?: number): Promise<number>;
  advanceLifecycle(): Promise<{ activated: number; completed: number }>;
  integrityAudit(): Promise<{ booking1: string; booking2: string }[]>;
}

export function createBookingFacade(container: Container): BookingFacade {
  const useCases = new BookingUseCases(container);

  return {
    async createBooking(input) { return useCases.createBooking(input); },
    async getBooking(bookingId, userId) { return useCases.getBooking(bookingId, userId); },
    async getRenterBookings(renterId, cursor, limit) { return useCases.getRenterBookings(renterId, cursor, limit); },
    async getHostBookings(hostId, cursor, limit) { return useCases.getHostBookings(hostId, cursor, limit); },
    async getBookingEvents(bookingId) { return useCases.getBookingEvents(bookingId); },
    async cancelBooking(input) { return useCases.cancelBooking(input); },
    async confirmBooking(bookingId, paymentId) { return useCases.confirmBooking(bookingId, paymentId); },
    async expireStaleHolds(limit) { return useCases.expireStaleHolds(limit); },
    async advanceLifecycle() { return useCases.advanceLifecycle(); },
    async integrityAudit() { return useCases.integrityAudit(); },
  };
}

export class BookingUseCases {
  constructor(private container: Container) {}

  private get prisma() { return this.container.prisma; }
  private get clock() { return this.container.clock; }
  private get config() { return this.container.config; }
  private get logger() { return this.container.logger; }
  private get queues() { return this.container.queues; }

  async createBooking(input: {
    renterId: string;
    listingId: string;
    vehicleId: string;
    startAt: Date;
    endAt: Date;
    idempotencyKey: string;
  }): Promise<{ booking: Booking; quoteId: string }> {
    const existing = await this.checkIdempotency(input.renterId, input.idempotencyKey);
    if (existing) return existing;

    const capabilityFacade = this.container.getCapabilityFacade();
    const canBook = await capabilityFacade.canBook(input.renterId);
    if (!canBook) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Booking not allowed - verification required');
    }

    const vehicle = await this.prisma.vehicle.findFirst({
      where: { id: input.vehicleId, ownerId: input.renterId, deletedAt: null },
    });
    if (!vehicle) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Vehicle not found');
    if (!vehicle.verifiedAt) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Vehicle not verified');

    const listing = await this.prisma.listing.findUnique({
      where: { id: input.listingId },
      include: { spaces: { where: { isActive: true } } },
    });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.status !== 'ACTIVE') throw new DomainError(ERROR_CODES.FORBIDDEN, 'Listing not available');

    if (!listing.allowedVehicleClasses.includes(vehicle.class as any)) {
      throw new DomainError(ERROR_CODES.VEHICLE_INCOMPATIBLE, 'Vehicle class not allowed for this listing');
    }

    if (listing.maxHeightCm && vehicle.heightCm && vehicle.heightCm > listing.maxHeightCm) {
      throw new DomainError(ERROR_CODES.VEHICLE_INCOMPATIBLE, 'Vehicle too tall for this space');
    }
    if (listing.maxWidthCm && vehicle.widthCm && vehicle.widthCm > listing.maxWidthCm) {
      throw new DomainError(ERROR_CODES.VEHICLE_INCOMPATIBLE, 'Vehicle too wide for this space');
    }
    if (listing.maxLengthCm && vehicle.lengthCm && vehicle.lengthCm > listing.maxLengthCm) {
      throw new DomainError(ERROR_CODES.VEHICLE_INCOMPATIBLE, 'Vehicle too long for this space');
    }

    const durationMin = (input.endAt.getTime() - input.startAt.getTime()) / 60000;
    if (durationMin < listing.minDurationMin || durationMin > listing.maxDurationMin) {
      throw new DomainError(
        ERROR_CODES.DURATION_INVALID,
        `Duration must be between ${listing.minDurationMin} and ${listing.maxDurationMin} minutes`
      );
    }
    if (durationMin % 15 !== 0) {
      throw new DomainError(ERROR_CODES.DURATION_INVALID, 'Duration must be 15-minute aligned');
    }

    const advanceDays = (input.startAt.getTime() - this.clock.now().getTime()) / (1000 * 60 * 60 * 24);
    if (advanceDays > listing.advanceLimitDays) {
      throw new DomainError(
        ERROR_CODES.ADVANCE_LIMIT,
        `Cannot book more than ${listing.advanceLimitDays} days in advance`
      );
    }

    const noticeMin = (input.startAt.getTime() - this.clock.now().getTime()) / 60000;
    if (noticeMin < listing.minNoticeMin) {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, `Minimum notice is ${listing.minNoticeMin} minutes`);
    }

    const pricingFacade = this.container.getPricingFacade();
    const quote = await pricingFacade.getQuote({
      listingId: input.listingId,
      startAt: input.startAt,
      endAt: input.endAt,
      vehicleClass: vehicle.class,
    });

    const availabilityFacade = this.container.getAvailabilityFacade();
    const rangeAvailability = await evaluateRangeAvailability(availabilityFacade, {
      listingId: input.listingId,
      start: input.startAt,
      end: input.endAt,
    });

    if (!rangeAvailability.available) {
      throw new DomainError(ERROR_CODES.SLOT_UNAVAILABLE, 'No availability for requested time');
    }

    const booking = await this.createBookingWithRetry({
      renterId: input.renterId,
      listingId: input.listingId,
      vehicleId: input.vehicleId,
      startAt: input.startAt,
      endAt: input.endAt,
      bufferMin: listing.bufferMin,
      quote,
      listing,
    });

    await this.storeIdempotencyKey(input.renterId, input.idempotencyKey, booking.id, quote.quoteId);

    await this.scheduleReminders(booking.id, booking.startAt, booking.endAt).catch((err) =>
      this.logger.warn({ err, bookingId: booking.id }, 'Failed to schedule booking reminders')
    );

    await this.emitOutboxEvent('booking.created', booking.id, {
      bookingId: booking.id,
      listingId: booking.listingId,
      renterId: booking.renterId,
    });

    return { booking, quoteId: quote.quoteId };
  }

  private async createBookingWithRetry(params: {
    renterId: string;
    listingId: string;
    vehicleId: string;
    startAt: Date;
    endAt: Date;
    bufferMin: number;
    quote: any;
    listing: any;
  }): Promise<Booking> {
    const { renterId, listingId, vehicleId, startAt, endAt, bufferMin, quote, listing } = params;
    const spaces = listing.spaces || [];
    const maxRetries = spaces.length;
    const blockedRange = createBlockedRange(startAt, endAt, bufferMin);
    const holdExpiresAt = new Date(this.clock.now().getTime() + this.config.HOLD_MINUTES * 60000);
    const qrSecret = generateQrSecret();

    const priceSnapshot = quote.priceBreakdown;
    const cancellationPolicySnapshot = {
      type: 'PLATFORM',
      refundBeforeStartHours: 24,
      refundPercent: 100,
      feeRefundable: true,
    };

    for (let i = 0; i < maxRetries; i++) {
      const space = spaces[i];
      if (!space) continue;
      const bookingId = generateId();
      const code = generateBookingCode();

      try {
        const created = (await this.prisma.$queryRaw`
          INSERT INTO bookings (
            id, code, listing_id, space_id, renter_id, vehicle_id,
            start_at, end_at, buffer_min, blocked_range,
            status, hold_expires_at, price_snapshot, total_paise, host_payout_paise,
            cancellation_policy_snapshot, cancelled_at, cancel_reason, qr_secret,
            version, created_at, updated_at
          ) VALUES (
            ${bookingId}, ${code}, ${listingId}, ${space.id}, ${renterId}, ${vehicleId},
            ${startAt}, ${endAt}, ${bufferMin},
            tstzrange(${blockedRange.start.toISOString()}::timestamptz, ${blockedRange.end.toISOString()}::timestamptz, '[)'),
            'PENDING_PAYMENT'::"BookingStatus", ${holdExpiresAt},
            ${JSON.stringify(priceSnapshot)}::jsonb, ${BigInt(quote.totalPaise)}, ${BigInt(quote.hostPayoutPaise)},
            ${JSON.stringify(cancellationPolicySnapshot)}::jsonb, NULL, NULL, ${qrSecret},
            0, NOW(), NOW()
          )
          RETURNING
            id, code, listing_id, space_id, renter_id, vehicle_id,
            start_at, end_at, buffer_min,
            lower(blocked_range) AS blocked_start, upper(blocked_range) AS blocked_end,
            status, hold_expires_at, price_snapshot, total_paise, host_payout_paise,
            cancellation_policy_snapshot, cancelled_at, cancel_reason, qr_secret,
            version, created_at, updated_at
        `) as any[];

        const bookingRow = created[0];
        if (!bookingRow) {
          throw new DomainError(ERROR_CODES.SLOT_UNAVAILABLE, 'Failed to create booking hold');
        }

        await this.createBookingEvent({
          bookingId: bookingRow.id,
          fromStatus: null,
          toStatus: 'PENDING_PAYMENT',
          actorType: 'RENTER',
          actorId: renterId,
          reason: 'Booking created, awaiting payment',
          meta: { holdExpiresAt: holdExpiresAt.toISOString() },
        });

        return this.mapBooking(bookingRow, { canViewPrivate: false });
      } catch (err: any) {
        if (
          err?.code === '23P01' ||
          err?.meta?.code === '23P01' ||
          err?.message?.includes('bookings_no_overlap') ||
          err?.message?.includes('23P01')
        ) {
          this.logger.debug({ spaceId: space.id, attempt: i + 1 }, 'Space unavailable, trying next');
          continue;
        }
        throw err;
      }
    }

    throw new DomainError(ERROR_CODES.SLOT_UNAVAILABLE, 'No available spaces for the requested time');
  }

  async getBooking(bookingId: string, userId?: string): Promise<Booking | null> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        listing: true,
        space: true,
        renter: { select: { id: true, fullName: true, phoneE164: true, email: true } },
        vehicle: true,
        payments: true,
      },
    });

    if (!booking) return null;

    const isHost = Boolean(userId && booking.listing?.hostId === userId);
    const isRenter = Boolean(userId && booking.renterId === userId);
    const isAdmin = userId ? await this.isAdminUser(userId) : false;

    if (userId && !isRenter && !isHost && !isAdmin) {
      return null;
    }

    const canViewPrivate =
      !userId || // internal server usage
      isHost ||
      isAdmin ||
      booking.status === 'CONFIRMED' ||
      booking.status === 'ACTIVE';

    const geo = booking.listing ? await this.fetchListingGeo(booking.listing.id, booking.listing) : undefined;

    return this.mapBooking(booking, {
      canViewPrivate,
      includeInternalSecret: !userId,
      geo,
    });
  }

  async getRenterBookings(renterId: string, cursor?: string, limit = 20): Promise<Booking[]> {
    const bookings = await this.prisma.booking.findMany({
      where: { renterId },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      cursor: cursor ? { id: cursor } : undefined,
      include: { listing: true, space: true, vehicle: true },
    });

    return bookings.slice(0, limit).map((b: any) =>
      this.mapBooking(b, {
        canViewPrivate: b.status === 'CONFIRMED' || b.status === 'ACTIVE',
      })
    );
  }

  async getHostBookings(hostId: string, cursor?: string, limit = 20): Promise<Booking[]> {
    const bookings = await this.prisma.booking.findMany({
      where: { listing: { hostId } },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      cursor: cursor ? { id: cursor } : undefined,
      include: {
        listing: true,
        space: true,
        renter: { select: { id: true, fullName: true, phoneE164: true } },
        vehicle: true,
      },
    });

    return bookings.slice(0, limit).map((b: any) =>
      this.mapBooking(b, { canViewPrivate: true })
    );
  }

  async getBookingEvents(bookingId: string): Promise<BookingEvent[]> {
    const events = await this.prisma.bookingEvent.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'asc' },
    });
    return events.map((e: any) => this.mapEvent(e));
  }

  async cancelBooking(input: {
    bookingId: string;
    actorId: string;
    actorType: 'RENTER' | 'HOST' | 'SYSTEM';
    reason?: string;
  }): Promise<Booking> {
    const booking = await this.getBooking(input.bookingId);
    if (!booking) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');

    if (input.actorType === 'RENTER' && booking.renterId !== input.actorId) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your booking');
    }
    if (input.actorType === 'HOST') {
      const listing = await this.prisma.listing.findUnique({ where: { id: booking.listingId } });
      if (!listing || listing.hostId !== input.actorId) {
        throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');
      }
    }

    const trigger = input.actorType === 'RENTER' ? 'cancelled_by_renter' : 'cancelled_by_host';
    const transition = isValidTransition(booking.status, trigger);
    if (!transition.valid || !transition.toStatus) {
      throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, `Cannot cancel from status ${booking.status}`);
    }

    const pricingFacade = this.container.getPricingFacade();
    const refundPreview = await pricingFacade.previewRefund({
      bookingId: booking.id,
      cancellationTime: this.clock.now(),
    });

    const updated = await this.updateBookingStatus({
      bookingId: booking.id,
      fromStatus: booking.status,
      status: transition.toStatus,
      version: booking.version,
      actorType: input.actorType,
      actorId: input.actorId,
      reason: input.reason,
      meta: { refundPreview },
    });

    await this.emitOutboxEvent('booking.cancelled', updated.id, {
      bookingId: updated.id,
      cancelledBy: input.actorType,
      refundPaise: refundPreview.refundPaise,
    });

    if (booking.status === 'CONFIRMED' || booking.status === 'ACTIVE' || booking.status === 'COMPLETED') {
      await this.emitOutboxEvent('refund.requested', updated.id, {
        bookingId: updated.id,
        refundPaise: refundPreview.refundPaise,
        reason: `Cancelled by ${input.actorType.toLowerCase()}`,
      });
    }

    return updated;
  }

  async confirmBooking(bookingId: string, paymentId: string): Promise<Booking> {
    const booking = await this.getBooking(bookingId);
    if (!booking) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');

    const transition = isValidTransition(booking.status, 'payment_captured');
    if (!transition.valid) {
      throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, `Cannot confirm from status ${booking.status}`);
    }

    const updated = await this.updateBookingStatus({
      bookingId,
      fromStatus: booking.status,
      status: 'CONFIRMED',
      version: booking.version,
      actorType: 'PAYMENT_GATEWAY',
      actorId: paymentId,
      reason: 'Payment captured',
      meta: { paymentId },
    });

    await this.emitOutboxEvent('booking.confirmed', updated.id, {
      bookingId: updated.id,
      paymentId,
      listingId: updated.listingId,
      spaceId: updated.spaceId,
    });

    return updated;
  }

  async expireStaleHolds(limit = 100): Promise<number> {
    const now = this.clock.now();
    const expired = (await this.prisma.$queryRaw`
      UPDATE bookings
      SET status = 'EXPIRED'::"BookingStatus", hold_expires_at = NULL, updated_at = NOW(), version = version + 1
      WHERE status = 'PENDING_PAYMENT'::"BookingStatus"
        AND hold_expires_at < ${now}
        AND id IN (
          SELECT id FROM bookings
          WHERE status = 'PENDING_PAYMENT'::"BookingStatus" AND hold_expires_at < ${now}
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
      RETURNING id
    `) as any[];

    const count = expired.length;

    for (const booking of expired) {
      await this.createBookingEvent({
        bookingId: booking.id,
        fromStatus: 'PENDING_PAYMENT',
        toStatus: 'EXPIRED',
        actorType: 'SYSTEM',
        actorId: null,
        reason: 'Payment hold expired',
        meta: { expiredAt: now.toISOString() },
      });

      await this.emitOutboxEvent('booking.expired', booking.id, {
        bookingId: booking.id,
        expiredAt: now.toISOString(),
      });
    }

    return count;
  }

  async advanceLifecycle(): Promise<{ activated: number; completed: number }> {
    const now = this.clock.now();
    let activated = 0;
    let completed = 0;

    const toActivate = (await this.prisma.$queryRaw`
      UPDATE bookings
      SET status = 'ACTIVE'::"BookingStatus", updated_at = NOW(), version = version + 1
      WHERE status = 'CONFIRMED'::"BookingStatus" AND start_at <= ${now}
      RETURNING id, renter_id, listing_id, space_id, start_at, end_at
    `) as any[];

    for (const booking of toActivate) {
      await this.createBookingEvent({
        bookingId: booking.id,
        fromStatus: 'CONFIRMED',
        toStatus: 'ACTIVE',
        actorType: 'SYSTEM',
        actorId: null,
        reason: 'Booking started',
        meta: { startedAt: now.toISOString() },
      });
      await this.emitOutboxEvent('booking.started', booking.id, {
        bookingId: booking.id,
        renterId: booking.renter_id,
        spaceId: booking.space_id,
      });
      activated++;
    }

    const toComplete = (await this.prisma.$queryRaw`
      UPDATE bookings
      SET status = 'COMPLETED'::"BookingStatus", updated_at = NOW(), version = version + 1
      WHERE status = 'ACTIVE'::"BookingStatus" AND end_at <= ${now}
      RETURNING id, renter_id, listing_id, space_id
    `) as any[];

    for (const booking of toComplete) {
      await this.createBookingEvent({
        bookingId: booking.id,
        fromStatus: 'ACTIVE',
        toStatus: 'COMPLETED',
        actorType: 'SYSTEM',
        actorId: null,
        reason: 'Booking completed',
        meta: { completedAt: now.toISOString() },
      });
      await this.emitOutboxEvent('booking.completed', booking.id, {
        bookingId: booking.id,
        renterId: booking.renter_id,
        listingId: booking.listing_id,
      });
      completed++;
    }

    return { activated, completed };
  }

  async integrityAudit(): Promise<{ booking1: string; booking2: string }[]> {
    if (this.container.bookingRepo && typeof this.container.bookingRepo.integrityAudit === 'function') {
      return this.container.bookingRepo.integrityAudit();
    }
    return this.prisma.$queryRaw<Array<{ booking1: string; booking2: string }>>`
      SELECT b1.id AS booking1, b2.id AS booking2
      FROM bookings b1
      JOIN bookings b2 ON b1.space_id = b2.space_id AND b1.id < b2.id
      WHERE b1.status IN ('PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE')
        AND b2.status IN ('PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE')
        AND b1.blocked_range && b2.blocked_range
    `;
  }

  private async updateBookingStatus(params: {
    bookingId: string;
    fromStatus: BookingStatus | null;
    status: BookingStatus;
    version: number;
    actorType?: string;
    actorId?: string;
    reason?: string;
    meta?: Record<string, any>;
  }): Promise<Booking> {
    const { bookingId, fromStatus, status, version, actorType = 'SYSTEM', actorId, reason, meta } = params;

    const isConfirming = status === 'CONFIRMED';
    const isCancelling = status === 'CANCELLED_BY_RENTER' || status === 'CANCELLED_BY_HOST';

    const updated = (await this.prisma.$queryRaw`
      UPDATE bookings
      SET
        status = ${status}::"BookingStatus",
        hold_expires_at = CASE WHEN ${isConfirming} THEN NULL ELSE hold_expires_at END,
        cancelled_at = CASE WHEN ${isCancelling} THEN NOW() ELSE cancelled_at END,
        cancel_reason = CASE WHEN ${isCancelling} THEN ${reason ?? null} ELSE cancel_reason END,
        updated_at = NOW(),
        version = version + 1
      WHERE id = ${bookingId} AND version = ${version}
      RETURNING
        id, code, listing_id, space_id, renter_id, vehicle_id,
        start_at, end_at, buffer_min,
        lower(blocked_range) AS blocked_start, upper(blocked_range) AS blocked_end,
        status, hold_expires_at, price_snapshot, total_paise, host_payout_paise,
        cancellation_policy_snapshot, cancelled_at, cancel_reason, qr_secret,
        version, created_at, updated_at
    `) as any[];

    if (!updated.length) {
      throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, 'Booking was modified concurrently');
    }

    const booking = updated[0];

    await this.createBookingEvent({
      bookingId,
      fromStatus,
      toStatus: status,
      actorType,
      actorId: actorId || null,
      reason: reason || `Status changed to ${status}`,
      meta: meta ?? null,
    });

    return this.mapBooking(booking, {
      canViewPrivate: actorType === 'HOST' || status === 'CONFIRMED' || status === 'ACTIVE',
    });
  }

  private async createBookingEvent(data: CreateEventData): Promise<BookingEvent> {
    const event = await this.prisma.bookingEvent.create({
      data: {
        bookingId: data.bookingId,
        fromStatus: data.fromStatus,
        toStatus: data.toStatus,
        actorType: data.actorType,
        actorId: data.actorId,
        reason: data.reason,
        meta: data.meta ?? undefined,
      },
    });
    return this.mapEvent(event);
  }

  private async checkIdempotency(userId: string, key: string): Promise<{ booking: Booking; quoteId: string } | null> {
    const existing = await this.prisma.idempotencyKey.findUnique({
      where: { userId_key: { userId, key } },
    });
    const body = existing?.responseBody as any;
    if (!body) return null;
    if (body.booking) return body;
    if (body.bookingId) {
      const booking = await this.getBooking(body.bookingId, userId);
      if (booking) {
        return { booking, quoteId: body.quoteId || '' };
      }
    }
    return null;
  }

  private async storeIdempotencyKey(userId: string, key: string, bookingId: string, quoteId: string): Promise<void> {
    await this.prisma.idempotencyKey.upsert({
      where: { userId_key: { userId, key } },
      create: {
        userId,
        key,
        requestHash: Buffer.from(''),
        responseStatus: 201,
        responseBody: { bookingId, quoteId } as any,
      },
      update: {
        responseStatus: 201,
        responseBody: { bookingId, quoteId } as any,
      },
    });
  }

  private async scheduleReminders(bookingId: string, startAt: Date, endAt: Date): Promise<void> {
    const bookingQueue = this.queues?.['booking'];
    if (!bookingQueue) return;
    const reminderBeforeStart = new Date(startAt.getTime() - 60 * 60 * 1000);
    const reminderBeforeEnd = new Date(endAt.getTime() - 30 * 60 * 1000);

    if (reminderBeforeStart > this.clock.now()) {
      await bookingQueue.add(
        'send-reminder',
        { bookingId, type: 'start' },
        { delay: reminderBeforeStart.getTime() - this.clock.now().getTime(), jobId: `reminder:${bookingId}:start` }
      );
    }

    if (reminderBeforeEnd > this.clock.now()) {
      await bookingQueue.add(
        'send-reminder',
        { bookingId, type: 'end' },
        { delay: reminderBeforeEnd.getTime() - this.clock.now().getTime(), jobId: `reminder:${bookingId}:end` }
      );
    }
  }

  private async emitOutboxEvent(type: string, aggregateId: string, payload: any): Promise<void> {
    await this.prisma.outboxEvent.create({
      data: {
        aggregateType: 'booking',
        aggregateId,
        type,
        payload,
        availableAt: this.clock.now(),
      },
    });
  }

  private async isAdminUser(userId?: string): Promise<boolean> {
    if (!userId) return false;
    const raw = this.config.ADMIN_PHONES || '';
    const adminPhones = raw.split(',').map((p) => p.trim()).filter(Boolean);
    if (adminPhones.length === 0) return false;
    const user = await this.prisma.user?.findUnique?.({
      where: { id: userId },
      select: { phoneE164: true },
    });
    return Boolean(user?.phoneE164 && adminPhones.includes(user.phoneE164.trim()));
  }

  private async fetchListingGeo(
    listingId: string,
    listingRow?: any
  ): Promise<{ location?: any; publicLocation?: any; entranceLocation?: any } | undefined> {
    if (listingRow?.location) {
      return {
        location: listingRow.location,
        publicLocation: listingRow.publicLocation,
        entranceLocation: listingRow.entranceLocation ?? null,
      };
    }
    if (typeof this.prisma.$queryRaw !== 'function') return undefined;
    try {
      const rows = (await this.prisma.$queryRaw`
        SELECT
          ST_AsGeoJSON(location::geometry) AS location_json,
          ST_AsGeoJSON(public_location::geometry) AS public_location_json,
          ST_AsGeoJSON(entrance_location::geometry) AS entrance_location_json
        FROM listings
        WHERE id = ${listingId}
      `) as Array<{ location_json: string | null; public_location_json: string | null; entrance_location_json: string | null }>;

      const row = rows?.[0];
      if (!row) return undefined;
      return {
        location: row.location_json ? JSON.parse(row.location_json) : undefined,
        publicLocation: row.public_location_json ? JSON.parse(row.public_location_json) : undefined,
        entranceLocation: row.entrance_location_json ? JSON.parse(row.entrance_location_json) : null,
      };
    } catch {
      return undefined;
    }
  }

  private toLatLng(point: any): { lat: number; lng: number } | null {
    if (!point) return null;
    if (typeof point.lat === 'number' && typeof point.lng === 'number') {
      return { lat: point.lat, lng: point.lng };
    }
    if (Array.isArray(point.coordinates) && point.coordinates.length >= 2) {
      return { lat: Number(point.coordinates[1]), lng: Number(point.coordinates[0]) };
    }
    return null;
  }

  private mapBooking(
    row: any,
    options?: {
      canViewPrivate?: boolean;
      includeInternalSecret?: boolean;
      geo?: { location?: any; publicLocation?: any; entranceLocation?: any };
    }
  ): Booking {
    const startAt = new Date(row.startAt ?? row.start_at);
    const endAt = new Date(row.endAt ?? row.end_at);
    const bufferMin = Number(row.bufferMin ?? row.buffer_min ?? 0);
    const canViewPrivate = options?.canViewPrivate ?? (row.status === 'CONFIRMED' || row.status === 'ACTIVE');

    const rawListing = row.listing;
    const rawLocation = options?.geo?.location ?? rawListing?.location;
    const rawPublicLocation = options?.geo?.publicLocation ?? rawListing?.publicLocation;
    const rawEntranceLocation = options?.geo?.entranceLocation ?? rawListing?.entranceLocation;

    const mapped: Booking = {
      id: row.id,
      code: row.code,
      listingId: row.listingId ?? row.listing_id,
      spaceId: row.spaceId ?? row.space_id,
      renterId: row.renterId ?? row.renter_id,
      vehicleId: row.vehicleId ?? row.vehicle_id,
      startAt,
      endAt,
      bufferMin,
      blockedRange: row.blocked_start && row.blocked_end
        ? { start: new Date(row.blocked_start), end: new Date(row.blocked_end) }
        : { start: startAt, end: new Date(endAt.getTime() + bufferMin * 60000) },
      status: row.status,
      holdExpiresAt: row.holdExpiresAt ?? row.hold_expires_at ?? null,
      priceSnapshot: row.priceSnapshot ?? row.price_snapshot,
      totalPaise: Number(row.totalPaise ?? row.total_paise ?? 0),
      hostPayoutPaise: Number(row.hostPayoutPaise ?? row.host_payout_paise ?? 0),
      cancellationPolicySnapshot: row.cancellationPolicySnapshot ?? row.cancellation_policy_snapshot,
      cancelledAt: row.cancelledAt ?? row.cancelled_at ?? null,
      cancelReason: row.cancelReason ?? row.cancel_reason ?? null,
      version: row.version,
      createdAt: row.createdAt ?? row.created_at,
      updatedAt: row.updatedAt ?? row.updated_at,
    };

    if (options?.includeInternalSecret) {
      mapped.qrSecret = row.qrSecret ?? row.qr_secret;
    }

    if (canViewPrivate) {
      if (rawListing?.entryInstructions !== undefined) {
        mapped.entryInstructions = rawListing.entryInstructions ?? null;
      }
      if (rawLocation) {
        mapped.location = rawLocation;
        mapped.exactLocation = this.toLatLng(rawLocation);
      }
      if (rawEntranceLocation) {
        mapped.entranceLocation = this.toLatLng(rawEntranceLocation);
      }
      mapped.pass = {
        code: mapped.code,
        qrPayload: `parkshare://pass/${mapped.id}/${mapped.code}`,
      };
    }

    if (row.space) {
      mapped.space = {
        id: row.space.id,
        listingId: row.space.listingId,
        label: row.space.label,
        isActive: row.space.isActive,
      };
    }

    if (rawListing) {
      const sanitizedListing: Record<string, any> = {
        id: rawListing.id,
        hostId: rawListing.hostId,
        title: rawListing.title,
        parkingType: rawListing.parkingType,
        addressLine: rawListing.addressLine,
        city: rawListing.city,
        timezone: rawListing.timezone,
        publicLocation: rawPublicLocation ?? rawListing.publicLocation,
      };
      if (canViewPrivate) {
        if (rawLocation) sanitizedListing['location'] = rawLocation;
        if (rawEntranceLocation) sanitizedListing['entranceLocation'] = rawEntranceLocation;
        if (rawListing.entryInstructions !== undefined) {
          sanitizedListing['entryInstructions'] = rawListing.entryInstructions;
        }
      }
      mapped.listing = sanitizedListing;
    }

    if (row.renter) {
      mapped.renter = {
        id: row.renter.id,
        fullName: row.renter.fullName ?? null,
        email: row.renter.email ?? null,
        phoneE164: row.renter.phoneE164 ?? null,
      };
    }

    if (row.vehicle) {
      mapped.vehicle = {
        id: row.vehicle.id,
        registrationNo: row.vehicle.registrationNo,
        class: row.vehicle.class,
      };
    }

    if (Array.isArray(row.payments)) {
      mapped.payments = row.payments.map((p: any) => ({
        ...p,
        amountPaise: p.amountPaise != null ? Number(p.amountPaise) : 0,
      }));
    }

    return mapped;
  }

  private mapEvent(row: any): BookingEvent {
    return {
      id: Number(row.id),
      bookingId: row.bookingId ?? row.booking_id,
      fromStatus: row.fromStatus ?? row.from_status,
      toStatus: row.toStatus ?? row.to_status,
      actorType: row.actorType ?? row.actor_type,
      actorId: row.actorId ?? row.actor_id,
      reason: row.reason,
      meta: row.meta,
      createdAt: row.createdAt ?? row.created_at,
    };
  }
}
