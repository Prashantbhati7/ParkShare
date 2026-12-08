import { Container } from '../config/container';
import { FreeWindow, AvailabilityRule, AvailabilityException, getContiguousFreeSpaces, resolveAvailability, countContinuouslyFreeSpaces, AvailabilityInput } from '../utils/availability.resolver';
import { DomainError, ERROR_CODES } from '../utils/errors';

export interface AvailabilityFacade {
  getAvailability(input: { listingId: string; start: Date; end: Date }): Promise<FreeWindow[]>;
  checkRangeAvailability?(input: { listingId: string; start: Date; end: Date }): Promise<{
    available: boolean;
    freeSpaces: number;
  }>;
  getCalendar(input: { listingId: string; hostId: string; from: Date; to: Date }): Promise<{
    windows: FreeWindow[];
    bookings: CalendarBooking[];
    exceptions: AvailabilityException[];
  }>;
}

/**
 * Evaluate continuous single-bay availability across [start, end], falling back to
 * contiguous FreeWindow[] coverage if a test double only implements getAvailability().
 */
export async function evaluateRangeAvailability(
  facade: Pick<AvailabilityFacade, 'getAvailability' | 'checkRangeAvailability'>,
  input: { listingId: string; start: Date; end: Date }
): Promise<{ available: boolean; freeSpaces: number }> {
  if (typeof facade.checkRangeAvailability === 'function') {
    return facade.checkRangeAvailability(input);
  }
  const windows = await facade.getAvailability(input);
  const freeSpaces = getContiguousFreeSpaces(windows, input.start, input.end);
  return { available: freeSpaces > 0, freeSpaces };
}

export interface CalendarBooking {
  id: string;
  code: string;
  spaceLabel: string;
  startAt: Date;
  endAt: Date;
  status: string;
  renterName: string;
  vehicleRegNo: string;
}

export function createAvailabilityFacade(container: Container): AvailabilityFacade {
  const useCases = new AvailabilityUseCases(container);

  return {
    async getAvailability(input) { return useCases.getAvailability(input); },
    async checkRangeAvailability(input) { return useCases.checkRangeAvailability(input); },
    async getCalendar(input) { return useCases.getCalendar(input); },
  };
}

export class AvailabilityUseCases {
  constructor(private container: Container) {}

  private get prisma() { return this.container.prisma; }

  private async buildResolverInput(input: {
    listingId: string;
    start: Date;
    end: Date;
  }): Promise<AvailabilityInput> {
    const listing = await this.prisma.listing.findUnique({
      where: { id: input.listingId },
      select: { timezone: true, bufferMin: true },
    });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');

    const bufferLookbackMs = Math.max(60, listing.bufferMin ?? 60) * 60_000;
    const lookbackStart = new Date(input.start.getTime() - bufferLookbackMs);

    const [rules, exceptions, spaces, bookings] = await Promise.all([
      this.prisma.availabilityRule.findMany({ where: { listingId: input.listingId } }),
      this.fetchExceptions(input.listingId),
      this.prisma.space.findMany({ where: { listingId: input.listingId, isActive: true } }),
      this.prisma.booking.findMany({
        where: {
          listingId: input.listingId,
          status: { in: ['PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE', 'COMPLETED'] },
          startAt: { lt: input.end },
          endAt: { gt: lookbackStart },
        },
      }),
    ]);

    return {
      listingTimezone: listing.timezone,
      rules: rules.map((r: any) => ({
        id: r.id,
        listingId: r.listingId,
        weekday: r.weekday,
        startMin: r.startMin,
        endMin: r.endMin,
      })),
      exceptions,
      spaces: spaces.map((s: any) => ({
        id: s.id,
        listingId: s.listingId,
        label: s.label,
        isActive: s.isActive,
      })),
      bookings: bookings.map((b: any) => ({
        id: b.id,
        spaceId: b.spaceId,
        startAt: b.startAt,
        endAt: b.endAt,
        bufferMin: b.bufferMin,
        status: b.status,
      })),
      queryStart: input.start,
      queryEnd: input.end,
    };
  }

  async getAvailability(input: {
    listingId: string;
    start: Date;
    end: Date;
  }): Promise<FreeWindow[]> {
    const resolverInput = await this.buildResolverInput(input);
    return resolveAvailability(resolverInput);
  }

  async checkRangeAvailability(input: {
    listingId: string;
    start: Date;
    end: Date;
  }): Promise<{ available: boolean; freeSpaces: number }> {
    const resolverInput = await this.buildResolverInput(input);
    const freeSpaces = countContinuouslyFreeSpaces(resolverInput);
    return { available: freeSpaces > 0, freeSpaces };
  }

  async getCalendar(input: {
    listingId: string;
    hostId: string;
    from: Date;
    to: Date;
  }): Promise<{
    windows: FreeWindow[];
    bookings: CalendarBooking[];
    exceptions: AvailabilityException[];
  }> {
    const listing = await this.prisma.listing.findUnique({
      where: { id: input.listingId },
      select: { hostId: true, timezone: true },
    });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== input.hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    const [windows, bookings, exceptions, spaces] = await Promise.all([
      this.getAvailability({ listingId: input.listingId, start: input.from, end: input.to }),
      this.prisma.booking.findMany({
        where: {
          listingId: input.listingId,
          startAt: { lt: input.to },
          endAt: { gt: input.from },
        },
        include: {
          space: true,
          renter: { select: { fullName: true } },
          vehicle: { select: { registrationNo: true } },
        },
        orderBy: { startAt: 'asc' },
      }),
      this.fetchExceptions(input.listingId),
      this.prisma.space.findMany({ where: { listingId: input.listingId } }),
    ]);

    const spaceLabels = new Map<string, string>(spaces.map((s: any) => [s.id, s.label]));

    return {
      windows,
      bookings: bookings.map((b: any) => ({
        id: b.id,
        code: b.code,
        spaceLabel: spaceLabels.get(b.spaceId) || 'Unknown',
        startAt: b.startAt,
        endAt: b.endAt,
        status: b.status,
        renterName: b.renter?.fullName || 'Anonymous',
        vehicleRegNo: b.vehicle?.registrationNo || '',
      })),
      exceptions,
    };
  }

  private async fetchExceptions(listingId: string): Promise<AvailabilityException[]> {
    if (typeof this.prisma.$queryRaw !== 'function') return [];
    const rows = (await this.prisma.$queryRaw`
      SELECT id, listing_id AS "listingId", kind, lower(period) AS "startAt", upper(period) AS "endAt", reason
      FROM availability_exceptions
      WHERE listing_id = ${listingId}
      ORDER BY lower(period) ASC
    `) as any[];

    if (!Array.isArray(rows)) return [];
    return rows.map((e: any) => ({
      id: e.id,
      listingId: e.listingId,
      kind: e.kind,
      period: e.startAt && e.endAt
        ? { start: new Date(e.startAt), end: new Date(e.endAt) }
        : this.parseTstzRange(e.period as string),
      reason: e.reason ?? null,
    }));
  }

  private parseTstzRange(range: string): { start: Date; end: Date } {
    const match = String(range ?? '').match(/^[\[(]\s*"?([^",]+)"?\s*,\s*"?([^")]+)"?\s*[\])]$/);
    if (!match?.[1] || !match?.[2]) throw new Error(`Invalid tstzrange: ${range}`);
    return { start: new Date(match[1]), end: new Date(match[2]) };
  }
}

