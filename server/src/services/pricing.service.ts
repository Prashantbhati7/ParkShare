import { Container } from '../config/container';
import { PriceBreakdown } from '../utils/contracts/index';
import { evaluateRangeAvailability } from './availability.service';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { generateId } from '../utils/ids';
import { calculatePrice, calculateFees, buildPriceBreakdown, FeeConfig, PricingInput } from '../utils/pricing.strategy';

export interface PricingFacade {
  getQuote(input: {
    listingId: string;
    startAt: Date;
    endAt: Date;
    vehicleClass: string;
  }): Promise<{
    quoteId: string;
    priceBreakdown: PriceBreakdown;
    totalPaise: number;
    hostPayoutPaise: number;
    validUntil: Date;
  }>;

  previewRefund(input: {
    bookingId: string;
    cancellationTime: Date;
  }): Promise<{
    refundPaise: number;
    refundBreakdown: { baseRefundPaise: number; feeRefundPaise: number; gstRefundPaise: number };
    policy: CancellationPolicySnapshot;
  }>;
}

export interface CancellationPolicySnapshot {
  type: 'PLATFORM' | 'HOST';
  refundBeforeStartHours: number;
  refundPercent: number;
  feeRefundable: boolean;
  hostPenaltyPaise?: number;
}

export function createPricingFacade(container: Container): PricingFacade {
  const useCases = new PricingUseCases(container);

  return {
    async getQuote(input) { return useCases.getQuote(input); },
    async previewRefund(input) { return useCases.previewRefund(input); },
  };
}

export class PricingUseCases {
  constructor(private container: Container) {}

  private get prisma() { return this.container.prisma; }
  private get clock() { return this.container.clock; }
  private get config() { return this.container.config; }

  private getFeeConfig(hostGstApplicable = false): FeeConfig {
    return {
      platformFeePaise: this.config.PLATFORM_FEE_PAISE ?? 1500, // ₹15
      platformFeeGstRate: this.config.PLATFORM_FEE_GST_RATE ?? 18,
      hostCommissionRate: this.config.HOST_COMMISSION_RATE ?? 15, // 15%
      hostGstApplicable: hostGstApplicable || (this.config.HOST_GST_APPLICABLE ?? false),
      hostGstRate: this.config.HOST_GST_RATE ?? 18,
      currency: 'INR',
    };
  }

  async getQuote(input: {
    listingId: string;
    startAt: Date;
    endAt: Date;
    vehicleClass: string;
  }): Promise<{
    quoteId: string;
    priceBreakdown: PriceBreakdown;
    totalPaise: number;
    hostPayoutPaise: number;
    validUntil: Date;
  }> {
    const listing = await this.prisma.listing.findUnique({
      where: { id: input.listingId },
      select: {
        id: true,
        status: true,
        timezone: true,
        allowedVehicleClasses: true,
        pricingPolicy: true,
        hourlyRatePaise: true,
        dailyRatePaise: true,
        weeklyRatePaise: true,
        minDurationMin: true,
        maxDurationMin: true,
        hostGstApplicable: true,
        bufferMin: true,
      },
    });

    if (!listing) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    }

    if (listing.status !== 'ACTIVE') {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Listing not available for booking');
    }

    if (
      Array.isArray(listing.allowedVehicleClasses) &&
      listing.allowedVehicleClasses.length > 0 &&
      !listing.allowedVehicleClasses.includes(input.vehicleClass as any)
    ) {
      throw new DomainError(ERROR_CODES.VEHICLE_INCOMPATIBLE, 'Vehicle class not allowed for this listing');
    }

    const durationMin = (input.endAt.getTime() - input.startAt.getTime()) / 60000;
    if (durationMin <= 0 || durationMin < listing.minDurationMin) {
      throw new DomainError(ERROR_CODES.DURATION_INVALID, `Minimum duration is ${listing.minDurationMin} minutes`);
    }
    if (listing.maxDurationMin && durationMin > listing.maxDurationMin) {
      throw new DomainError(ERROR_CODES.DURATION_INVALID, 'Maximum duration exceeded');
    }

    const availabilityFacade = this.container.getAvailabilityFacade();
    const rangeAvailability = await evaluateRangeAvailability(availabilityFacade, {
      listingId: input.listingId,
      start: input.startAt,
      end: input.endAt,
    });

    if (!rangeAvailability.available) {
      throw new DomainError(ERROR_CODES.OUTSIDE_AVAILABILITY, 'No availability for requested time');
    }

    const pricingInput: PricingInput = {
      listingTimezone: listing.timezone,
      pricingPolicy: listing.pricingPolicy as 'HOURLY' | 'DAILY' | 'HYBRID',
      hourlyRatePaise: listing.hourlyRatePaise != null ? Number(listing.hourlyRatePaise) : null,
      dailyRatePaise: listing.dailyRatePaise != null ? Number(listing.dailyRatePaise) : null,
      weeklyRatePaise: listing.weeklyRatePaise != null ? Number(listing.weeklyRatePaise) : null,
      startAt: input.startAt,
      endAt: input.endAt,
      minDurationMin: listing.minDurationMin,
    };

    const feeConfig = this.getFeeConfig(Boolean(listing.hostGstApplicable));
    const priceBreakdown = buildPriceBreakdown(pricingInput, feeConfig);

    const { basePaise } = calculatePrice(pricingInput);
    const fees = calculateFees(basePaise, feeConfig);

    const quoteId = generateId();
    const validUntil = new Date(this.clock.now().getTime() + 10 * 60 * 1000);

    return {
      quoteId,
      priceBreakdown,
      totalPaise: priceBreakdown.totalMinor,
      hostPayoutPaise: fees.hostPayoutPaise,
      validUntil,
    };
  }

  async previewRefund(input: {
    bookingId: string;
    cancellationTime: Date;
  }): Promise<{
    refundPaise: number;
    refundBreakdown: { baseRefundPaise: number; feeRefundPaise: number; gstRefundPaise: number };
    policy: CancellationPolicySnapshot;
  }> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: input.bookingId },
      include: { listing: true },
    });

    if (!booking) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Booking not found');
    }

    const priceSnapshot = (booking.priceSnapshot ?? {}) as any;
    const cancellationPolicy = ((booking.cancellationPolicySnapshot ?? {
      type: 'PLATFORM',
      refundBeforeStartHours: 24,
      refundPercent: 100,
      feeRefundable: true,
    }) as unknown) as CancellationPolicySnapshot;

    const hoursBeforeStart = (booking.startAt.getTime() - input.cancellationTime.getTime()) / (1000 * 60 * 60);

    let refundPercent = 0;
    let feeRefundable = false;

    if (hoursBeforeStart >= cancellationPolicy.refundBeforeStartHours) {
      refundPercent = cancellationPolicy.refundPercent;
      feeRefundable = cancellationPolicy.feeRefundable;
    }

    const positiveFeeLine = Array.isArray(priceSnapshot.lines)
      ? priceSnapshot.lines
          .filter((l: any) => l.type === 'FEE' && Number(l.amountMinor) > 0)
          .reduce((sum: number, l: any) => sum + Number(l.amountMinor), 0)
      : null;

    const baseMinor = Number(priceSnapshot.baseMinor ?? priceSnapshot.parking_subtotal_paise ?? 0);
    const gstMinor = Number(
      priceSnapshot.gstMinor ??
      (Array.isArray(priceSnapshot.tax_breakdown)
        ? priceSnapshot.tax_breakdown.reduce((sum: number, t: any) => sum + Number(t.amount_paise ?? 0), 0)
        : 0)
    );
    const feeMinor =
      priceSnapshot.platform_fee_paise != null
        ? Number(priceSnapshot.platform_fee_paise)
        : positiveFeeLine != null
          ? positiveFeeLine
          : Math.max(0, Number(priceSnapshot.serviceFeeMinor ?? 0) - gstMinor);

    const baseRefundPaise = Math.round((baseMinor * refundPercent) / 100);
    const feeRefundPaise = feeRefundable ? Math.round((feeMinor * refundPercent) / 100) : 0;
    const gstRefundPaise = feeRefundable ? Math.round((gstMinor * refundPercent) / 100) : 0;

    return {
      refundPaise: baseRefundPaise + feeRefundPaise + gstRefundPaise,
      refundBreakdown: { baseRefundPaise, feeRefundPaise, gstRefundPaise },
      policy: cancellationPolicy,
    };
  }
}

