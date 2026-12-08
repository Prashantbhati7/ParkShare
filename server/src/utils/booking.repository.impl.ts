import { PrismaClient } from '@prisma/client';
import { BookingRepository, CreateBookingData, CreateEventData, TimeRange } from './booking.repository';
import { Booking, BookingEvent, BookingStatus } from './booking.entity';

export class PrismaBookingRepository implements BookingRepository {
  constructor(private prisma: PrismaClient) {}

  async createBooking(data: CreateBookingData): Promise<Booking> {
    const rows = await this.prisma.$queryRaw<Array<any>>`
      INSERT INTO bookings (
        id, code, listing_id, space_id, renter_id, vehicle_id,
        start_at, end_at, buffer_min, blocked_range,
        status, hold_expires_at, price_snapshot, total_paise, host_payout_paise,
        cancellation_policy_snapshot, cancelled_at, cancel_reason, qr_secret,
        version, created_at, updated_at
      ) VALUES (
        ${data.id}, ${data.code}, ${data.listingId}, ${data.spaceId}, ${data.renterId}, ${data.vehicleId},
        ${data.startAt}, ${data.endAt}, ${data.bufferMin},
        tstzrange(${data.blockedRange.start.toISOString()}::timestamptz, ${data.blockedRange.end.toISOString()}::timestamptz, '[)'),
        'PENDING_PAYMENT'::"BookingStatus", ${data.holdExpiresAt},
        ${JSON.stringify(data.priceSnapshot)}::jsonb, ${BigInt(data.totalPaise)}, ${BigInt(data.hostPayoutPaise)},
        ${JSON.stringify(data.cancellationPolicySnapshot)}::jsonb, NULL, NULL, ${data.qrSecret},
        1, NOW(), NOW()
      )
      RETURNING
        id, code, listing_id, space_id, renter_id, vehicle_id,
        start_at, end_at, buffer_min,
        lower(blocked_range) AS blocked_start, upper(blocked_range) AS blocked_end,
        status, hold_expires_at, price_snapshot, total_paise, host_payout_paise,
        cancellation_policy_snapshot, cancelled_at, cancel_reason, qr_secret,
        version, created_at, updated_at
    `;

    return this.mapBooking(rows[0]);
  }

  async createBookingWithRetry(data: CreateBookingData, maxRetries = 3): Promise<Booking> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const conflicts = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM bookings
            WHERE space_id = ${data.spaceId}
              AND status IN ('PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE')
              AND blocked_range && tstzrange(${data.blockedRange.start.toISOString()}::timestamptz, ${data.blockedRange.end.toISOString()}::timestamptz, '[)')
            LIMIT 1
          `;

          if (conflicts.length > 0) {
            throw new Error('CONFLICT');
          }

          const rows = await tx.$queryRaw<Array<any>>`
            INSERT INTO bookings (
              id, code, listing_id, space_id, renter_id, vehicle_id,
              start_at, end_at, buffer_min, blocked_range,
              status, hold_expires_at, price_snapshot, total_paise, host_payout_paise,
              cancellation_policy_snapshot, cancelled_at, cancel_reason, qr_secret,
              version, created_at, updated_at
            ) VALUES (
              ${data.id}, ${data.code}, ${data.listingId}, ${data.spaceId}, ${data.renterId}, ${data.vehicleId},
              ${data.startAt}, ${data.endAt}, ${data.bufferMin},
              tstzrange(${data.blockedRange.start.toISOString()}::timestamptz, ${data.blockedRange.end.toISOString()}::timestamptz, '[)'),
              'PENDING_PAYMENT'::"BookingStatus", ${data.holdExpiresAt},
              ${JSON.stringify(data.priceSnapshot)}::jsonb, ${BigInt(data.totalPaise)}, ${BigInt(data.hostPayoutPaise)},
              ${JSON.stringify(data.cancellationPolicySnapshot)}::jsonb, NULL, NULL, ${data.qrSecret},
              1, NOW(), NOW()
            )
            RETURNING
              id, code, listing_id, space_id, renter_id, vehicle_id,
              start_at, end_at, buffer_min,
              lower(blocked_range) AS blocked_start, upper(blocked_range) AS blocked_end,
              status, hold_expires_at, price_snapshot, total_paise, host_payout_paise,
              cancellation_policy_snapshot, cancelled_at, cancel_reason, qr_secret,
              version, created_at, updated_at
          `;

          return this.mapBooking(rows[0]);
        }, { isolationLevel: 'Serializable' });
      } catch (error: any) {
        lastError = error;
        if (
          error?.code === '40001' ||
          error?.code === '23P01' ||
          error?.meta?.code === '23P01' ||
          error?.message?.includes('CONFLICT') ||
          error?.message?.includes('could not serialize') ||
          error?.message?.includes('bookings_no_overlap')
        ) {
          await new Promise((resolve) => setTimeout(resolve, Math.pow(2, attempt) * 10));
          continue;
        }
        throw error;
      }
    }

    throw lastError || new Error('Max retries exceeded');
  }

  async findById(id: string): Promise<Booking | null> {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        space: true,
        listing: { select: { id: true, title: true, hostId: true, timezone: true } },
        renter: { select: { id: true, fullName: true, email: true, phoneE164: true } },
        vehicle: { select: { id: true, registrationNo: true, class: true } },
      },
    });
    return booking ? this.mapBooking(booking) : null;
  }

  async findByCode(code: string): Promise<Booking | null> {
    const booking = await this.prisma.booking.findUnique({
      where: { code },
      include: {
        space: true,
        listing: { select: { id: true, title: true, hostId: true, timezone: true } },
        renter: { select: { id: true, fullName: true, email: true, phoneE164: true } },
        vehicle: { select: { id: true, registrationNo: true, class: true } },
      },
    });
    return booking ? this.mapBooking(booking) : null;
  }

  async findByRenterId(renterId: string, cursor?: string, limit = 20): Promise<Booking[]> {
    const bookings = await this.prisma.booking.findMany({
      where: { renterId },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      cursor: cursor ? { id: cursor } : undefined,
      include: {
        space: true,
        listing: { select: { id: true, title: true, hostId: true } },
        vehicle: { select: { registrationNo: true } },
      },
    });
    return bookings.slice(0, limit).map((b) => this.mapBooking(b));
  }

  async findByListingId(listingId: string, cursor?: string, limit = 20): Promise<Booking[]> {
    const bookings = await this.prisma.booking.findMany({
      where: { listingId },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      cursor: cursor ? { id: cursor } : undefined,
      include: {
        space: true,
        renter: { select: { fullName: true } },
        vehicle: { select: { registrationNo: true } },
      },
    });
    return bookings.slice(0, limit).map((b) => this.mapBooking(b));
  }

  async findBySpaceId(spaceId: string): Promise<Booking[]> {
    const bookings = await this.prisma.booking.findMany({
      where: { spaceId },
      orderBy: { startAt: 'asc' },
      include: {
        renter: { select: { fullName: true } },
        vehicle: { select: { registrationNo: true } },
      },
    });
    return bookings.map((b) => this.mapBooking(b));
  }

  async findActiveBySpaceId(spaceId: string): Promise<Booking[]> {
    const bookings = await this.prisma.booking.findMany({
      where: {
        spaceId,
        status: { in: ['PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE'] },
      },
      orderBy: { startAt: 'asc' },
    });
    return bookings.map((b) => this.mapBooking(b));
  }

  async updateStatus(
    id: string,
    status: BookingStatus,
    version: number,
    actorId?: string,
    reason?: string,
    meta?: Record<string, any>
  ): Promise<Booking> {
    const result = await this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id } });
      if (!booking) throw new Error('Booking not found');
      if (booking.version !== version) throw new Error('VERSION_CONFLICT');

      const updated = await tx.booking.update({
        where: { id },
        data: {
          status,
          version: version + 1,
          updatedAt: new Date(),
        },
        include: {
          space: true,
          listing: { select: { id: true, title: true, hostId: true, timezone: true } },
          renter: { select: { id: true, fullName: true, email: true, phoneE164: true } },
          vehicle: { select: { id: true, registrationNo: true, class: true } },
        },
      });

      await tx.bookingEvent.create({
        data: {
          bookingId: id,
          fromStatus: booking.status,
          toStatus: status,
          actorType: 'SYSTEM',
          actorId: actorId ?? null,
          reason: reason ?? null,
          meta: meta ?? undefined,
        },
      });

      return this.mapBooking(updated);
    });

    return result;
  }

  async updateStatusAndTime(
    id: string,
    status: BookingStatus,
    version: number,
    updates: Partial<Booking>,
    actorId?: string,
    reason?: string
  ): Promise<Booking> {
    const result = await this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id } });
      if (!booking) throw new Error('Booking not found');
      if (booking.version !== version) throw new Error('VERSION_CONFLICT');

      const updateData: any = {
        status,
        version: version + 1,
        updatedAt: new Date(),
      };

      if (updates.startAt) updateData.startAt = updates.startAt;
      if (updates.endAt) updateData.endAt = updates.endAt;

      const updated = await tx.booking.update({
        where: { id },
        data: updateData,
        include: {
          space: true,
          listing: { select: { id: true, title: true, hostId: true, timezone: true } },
          renter: { select: { id: true, fullName: true, email: true, phoneE164: true } },
          vehicle: { select: { id: true, registrationNo: true, class: true } },
        },
      });

      await tx.bookingEvent.create({
        data: {
          bookingId: id,
          fromStatus: booking.status,
          toStatus: status,
          actorType: 'SYSTEM',
          actorId: actorId ?? null,
          reason: reason ?? null,
        },
      });

      return this.mapBooking(updated);
    });

    return result;
  }

  async expireStaleHolds(_limit = 100): Promise<number> {
    const now = new Date();

    const result = await this.prisma.booking.updateMany({
      where: {
        status: 'PENDING_PAYMENT',
        holdExpiresAt: { lt: now },
      },
      data: {
        status: 'EXPIRED',
        updatedAt: now,
      },
    });

    const expiredBookings = await this.prisma.booking.findMany({
      where: {
        status: 'EXPIRED',
        holdExpiresAt: { lt: now },
        updatedAt: { gte: new Date(now.getTime() - 5000) },
      },
      select: { id: true },
    });

    if (expiredBookings.length > 0) {
      await this.prisma.bookingEvent.createMany({
        data: expiredBookings.map((b) => ({
          bookingId: b.id,
          fromStatus: 'PENDING_PAYMENT',
          toStatus: 'EXPIRED',
          actorType: 'SYSTEM',
          actorId: null,
          reason: 'Hold expired',
        })),
      });
    }

    return result.count;
  }

  async expireSpecificHolds(bookingIds: string[]): Promise<number> {
    if (bookingIds.length === 0) return 0;

    const now = new Date();
    const result = await this.prisma.booking.updateMany({
      where: {
        id: { in: bookingIds },
        status: 'PENDING_PAYMENT',
      },
      data: {
        status: 'EXPIRED',
        updatedAt: now,
      },
    });

    if (result.count > 0) {
      await this.prisma.bookingEvent.createMany({
        data: bookingIds.map((id) => ({
          bookingId: id,
          fromStatus: 'PENDING_PAYMENT',
          toStatus: 'EXPIRED',
          actorType: 'SYSTEM',
          actorId: null,
          reason: 'Hold expired',
        })),
      });
    }

    return result.count;
  }

  async advanceToActive(): Promise<number> {
    const now = new Date();

    const bookings = await this.prisma.booking.findMany({
      where: {
        status: 'CONFIRMED',
        startAt: { lte: now },
      },
      select: { id: true },
    });

    if (bookings.length === 0) return 0;

    await this.prisma.booking.updateMany({
      where: { id: { in: bookings.map((b) => b.id) } },
      data: { status: 'ACTIVE', updatedAt: now },
    });

    await this.prisma.bookingEvent.createMany({
      data: bookings.map((b) => ({
        bookingId: b.id,
        fromStatus: 'CONFIRMED',
        toStatus: 'ACTIVE',
        actorType: 'SYSTEM',
        actorId: null,
        reason: 'Booking started',
      })),
    });

    return bookings.length;
  }

  async advanceToCompleted(): Promise<number> {
    const now = new Date();

    const bookings = await this.prisma.booking.findMany({
      where: {
        status: 'ACTIVE',
        endAt: { lte: now },
      },
      select: { id: true },
    });

    if (bookings.length === 0) return 0;

    await this.prisma.booking.updateMany({
      where: { id: { in: bookings.map((b) => b.id) } },
      data: { status: 'COMPLETED', updatedAt: now },
    });

    await this.prisma.bookingEvent.createMany({
      data: bookings.map((b) => ({
        bookingId: b.id,
        fromStatus: 'ACTIVE',
        toStatus: 'COMPLETED',
        actorType: 'SYSTEM',
        actorId: null,
        reason: 'Booking completed',
      })),
    });

    return bookings.length;
  }

  async createEvent(data: CreateEventData): Promise<BookingEvent> {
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

  async getEvents(bookingId: string): Promise<BookingEvent[]> {
    const events = await this.prisma.bookingEvent.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'asc' },
    });
    return events.map((e) => this.mapEvent(e));
  }

  async findOverlapping(spaceId: string, range: TimeRange, excludeId?: string): Promise<Booking[]> {
    const results = await this.prisma.$queryRaw<Array<any>>`
      SELECT
        id, code, listing_id, space_id, renter_id, vehicle_id,
        start_at, end_at, buffer_min,
        lower(blocked_range) AS blocked_start, upper(blocked_range) AS blocked_end,
        status, hold_expires_at, price_snapshot, total_paise, host_payout_paise,
        cancellation_policy_snapshot, cancelled_at, cancel_reason, qr_secret,
        version, created_at, updated_at
      FROM bookings
      WHERE space_id = ${spaceId}
        AND status IN ('PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE')
        AND blocked_range && tstzrange(${range.start.toISOString()}::timestamptz, ${range.end.toISOString()}::timestamptz, '[)')
        AND (${excludeId ?? null}::text IS NULL OR id != ${excludeId ?? null})
    `;

    return results.map((r) => this.mapBooking(r));
  }

  async findConflictingBookings(spaceId: string, range: TimeRange, statuses: string[]): Promise<Booking[]> {
    if (statuses.length === 0) return [];
    const results = await this.prisma.$queryRaw<Array<any>>`
      SELECT
        id, code, listing_id, space_id, renter_id, vehicle_id,
        start_at, end_at, buffer_min,
        lower(blocked_range) AS blocked_start, upper(blocked_range) AS blocked_end,
        status, hold_expires_at, price_snapshot, total_paise, host_payout_paise,
        cancellation_policy_snapshot, cancelled_at, cancel_reason, qr_secret,
        version, created_at, updated_at
      FROM bookings
      WHERE space_id = ${spaceId}
        AND status::text = ANY(${statuses}::text[])
        AND blocked_range && tstzrange(${range.start.toISOString()}::timestamptz, ${range.end.toISOString()}::timestamptz, '[)')
    `;

    return results.map((r) => this.mapBooking(r));
  }

  async integrityAudit(): Promise<{ booking1: string; booking2: string }[]> {
    const conflicts = await this.prisma.$queryRaw<Array<{ booking1: string; booking2: string }>>`
      SELECT b1.id AS booking1, b2.id AS booking2
      FROM bookings b1
      JOIN bookings b2 ON b1.space_id = b2.space_id AND b1.id < b2.id
      WHERE b1.status IN ('PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE')
        AND b2.status IN ('PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE')
        AND b1.blocked_range && b2.blocked_range
    `;

    return conflicts;
  }

  private mapBooking(row: any): Booking {
    const startAt = row.startAt ?? row.start_at;
    const endAt = row.endAt ?? row.end_at;
    const bufferMin = row.bufferMin ?? row.buffer_min ?? 0;

    return {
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
        : row.blockedRange
          ? this.parseTstzRange(row.blockedRange)
          : { start: new Date(startAt), end: new Date(new Date(endAt).getTime() + bufferMin * 60000) },
      holdExpiresAt: row.holdExpiresAt ?? row.hold_expires_at ?? null,
      priceSnapshot: row.priceSnapshot ?? row.price_snapshot,
      totalPaise: Number(row.totalPaise ?? row.total_paise ?? 0),
      hostPayoutPaise: Number(row.hostPayoutPaise ?? row.host_payout_paise ?? 0),
      cancellationPolicySnapshot: row.cancellationPolicySnapshot ?? row.cancellation_policy_snapshot,
      cancelledAt: row.cancelledAt ?? row.cancelled_at ?? null,
      cancelReason: row.cancelReason ?? row.cancel_reason ?? null,
      qrSecret: row.qrSecret ?? row.qr_secret,
      status: row.status,
      version: row.version,
      createdAt: row.createdAt ?? row.created_at,
      updatedAt: row.updatedAt ?? row.updated_at,
      space: row.space
        ? {
            id: row.space.id,
            listingId: row.space.listingId,
            label: row.space.label,
            isActive: row.space.isActive,
          }
        : undefined,
      listing: row.listing
        ? {
            id: row.listing.id,
            title: row.listing.title,
            hostId: row.listing.hostId,
            timezone: row.listing.timezone,
          }
        : undefined,
      renter: row.renter
        ? {
            id: row.renter.id,
            fullName: row.renter.fullName,
            email: row.renter.email,
            phoneE164: row.renter.phoneE164,
          }
        : undefined,
      vehicle: row.vehicle
        ? {
            id: row.vehicle.id,
            registrationNo: row.vehicle.registrationNo,
            class: row.vehicle.class,
          }
        : undefined,
    };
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

  private parseTstzRange(range: string | null): TimeRange {
    if (!range) return { start: new Date(), end: new Date() };
    const match = range.match(/^[\[(]\s*"?([^",]+)"?\s*,\s*"?([^")]+)"?\s*[\])]$/);
    return {
      start: match?.[1] ? new Date(match[1]) : new Date(),
      end: match?.[2] ? new Date(match[2]) : new Date(),
    };
  }
}
