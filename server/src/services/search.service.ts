import { Container } from '../config/container';
import { SearchInput, SearchResult, SearchCandidate, SearchResultItem, PriceBreakdown, MAX_CANDIDATES, RANKING_WEIGHTS } from '../utils/search.types';
import { evaluateRangeAvailability } from './availability.service';
import { calculatePrice, calculateFees, FeeConfig } from '../utils/pricing.strategy';

export interface SearchFacade {
  search(input: SearchInput): Promise<SearchResult>;
}

export function createSearchFacade(container: Container): SearchFacade {
  const useCases = new SearchUseCases(container);

  return {
    async search(input) { return useCases.search(input); },
  };
}

export class SearchUseCases {
  constructor(private container: Container) {}

  private get prisma() { return this.container.prisma; }
  private get config() { return this.container.config; }
  private get logger() { return this.container.logger; }

  private getFeeConfig(hostGstApplicable = false): FeeConfig {
    return {
      platformFeePaise: this.config.PLATFORM_FEE_PAISE ?? 1500,
      platformFeeGstRate: this.config.PLATFORM_FEE_GST_RATE ?? 18,
      hostCommissionRate: this.config.HOST_COMMISSION_RATE ?? 15,
      hostGstApplicable: hostGstApplicable || (this.config.HOST_GST_APPLICABLE ?? false),
      hostGstRate: this.config.HOST_GST_RATE ?? 18,
      currency: 'INR',
    };
  }

  async search(input: SearchInput): Promise<SearchResult> {
    const {
      lat,
      lng,
      radiusM,
      start,
      end,
      vehicleClass,
      maxPricePaise,
      ev,
      covered,
      cctv,
      sort = 'distance',
      limit = 20,
      cursor,
    } = input;

    const candidates = await this.getCandidates({
      lat,
      lng,
      radiusM,
      vehicleClass,
      ev,
      covered,
      cctv,
      limit: MAX_CANDIDATES,
      cursor,
    });

    if (candidates.length === 0) {
      return { items: [], nextCursor: null };
    }

    const availabilityFacade = this.container.getAvailabilityFacade();
    const results: SearchResultItem[] = [];

    for (const candidate of candidates) {
      try {
        const rangeAvailability = await evaluateRangeAvailability(availabilityFacade, {
          listingId: candidate.listingId,
          start,
          end,
        });

        if (!rangeAvailability.available) continue;

        const listing = await this.prisma.listing.findUnique({
          where: { id: candidate.listingId },
          select: {
            id: true,
            timezone: true,
            pricingPolicy: true,
            hourlyRatePaise: true,
            dailyRatePaise: true,
            weeklyRatePaise: true,
            minDurationMin: true,
            hostGstApplicable: true,
            bufferMin: true,
            photos: {
              where: { status: 'READY' },
              orderBy: { sortOrder: 'asc' },
              take: 5,
              select: { objectKey: true },
            },
          },
        });

        if (!listing) continue;

        const pricingInput = {
          listingTimezone: listing.timezone,
          pricingPolicy: listing.pricingPolicy as 'HOURLY' | 'DAILY' | 'HYBRID',
          hourlyRatePaise: listing.hourlyRatePaise != null ? Number(listing.hourlyRatePaise) : null,
          dailyRatePaise: listing.dailyRatePaise != null ? Number(listing.dailyRatePaise) : null,
          weeklyRatePaise: listing.weeklyRatePaise != null ? Number(listing.weeklyRatePaise) : null,
          startAt: start,
          endAt: end,
          minDurationMin: listing.minDurationMin,
        };

        const { basePaise, strategy, version } = calculatePrice(pricingInput);
        const fees = calculateFees(basePaise, this.getFeeConfig(Boolean(listing.hostGstApplicable)));

        const lines: PriceBreakdown['lines'] = [
          { name: 'Parking', amountMinor: basePaise, type: 'BASE' },
          { name: 'Platform Fee', amountMinor: fees.platformFee.feePaise, type: 'FEE' },
          { name: 'GST on Platform Fee', amountMinor: fees.platformFee.gstPaise, type: 'GST' },
        ];

        if (fees.hostCommissionPaise > 0) {
          lines.push({ name: 'Host Commission', amountMinor: -fees.hostCommissionPaise, type: 'FEE' });
        }

        if (fees.hostGstPaise > 0) {
          lines.push({ name: 'Host GST', amountMinor: fees.hostGstPaise, type: 'GST' });
        }

        const priceBreakdown: PriceBreakdown = {
          baseMinor: basePaise,
          serviceFeeMinor: fees.platformFee.totalPaise,
          gstMinor: fees.platformFee.gstPaise + fees.hostGstPaise,
          discountMinor: 0,
          totalMinor: fees.totalPaise,
          lines,
          strategy,
          version,
        };

        if (maxPricePaise && priceBreakdown.totalMinor > maxPricePaise) continue;

        const photoUrls = listing.photos.map((p: { objectKey: string }) =>
          this.container.storageService
            ? this.container.storageService.getPublicUrl(p.objectKey)
            : p.objectKey
        );

        results.push({
          listingId: candidate.listingId,
          distanceM: candidate.distanceM,
          freeSpaces: rangeAvailability.freeSpaces,
          available: true,
          price: priceBreakdown,
          listing: {
            ...candidate.listing,
            hourlyRatePaise: pricingInput.hourlyRatePaise,
            dailyRatePaise: pricingInput.dailyRatePaise,
            weeklyRatePaise: pricingInput.weeklyRatePaise,
            photos: photoUrls,
          },
        });
      } catch (err) {
        this.logger.warn({ err, listingId: candidate.listingId }, 'Failed to evaluate candidate');
        continue;
      }
    }

    const ranked = this.rankResults(results, sort);
    const limited = ranked.slice(0, limit);
    const nextCursor = ranked.length > limit ? (ranked[limit]?.listingId ?? null) : null;

    return { items: limited, nextCursor };
  }

  private async getCandidates(input: {
    lat: number;
    lng: number;
    radiusM: number;
    vehicleClass?: string;
    ev?: boolean;
    covered?: boolean;
    cctv?: boolean;
    limit: number;
    cursor?: string;
  }): Promise<SearchCandidate[]> {
    const { lat, lng, radiusM, vehicleClass, ev, covered, cctv, limit, cursor } = input;

    let query = `
      SELECT
        l.id,
        l.title,
        l."parkingType" AS parking_type,
        l.pricing_policy,
        l.hourly_rate_paise,
        l.daily_rate_paise,
        l.weekly_rate_paise,
        ST_Y(l.public_location::geometry) AS public_lat,
        ST_X(l.public_location::geometry) AS public_lng,
        l.has_ev_charging,
        l.has_cctv,
        l.has_guard,
        l.has_lighting,
        l.has_gate,
        l.is_accessible,
        l.is_indoor,
        ST_Distance(l.public_location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS dist_m
      FROM listings l
      WHERE l.status = 'ACTIVE'
        AND ST_DWithin(
          l.public_location,
          ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
          $3
        )
    `;

    const params: any[] = [lng, lat, radiusM];

    if (vehicleClass) {
      query += ` AND l."allowedVehicleClasses" @> ARRAY[$${params.length + 1}]::"VehicleClass"[]`;
      params.push(vehicleClass);
    }

    if (ev) {
      query += ` AND l.has_ev_charging = true`;
    }

    if (covered) {
      query += ` AND l."parkingType" IN ('COVERED', 'GARAGE', 'BASEMENT', 'MULTI_LEVEL')`;
    }

    if (cctv) {
      query += ` AND l.has_cctv = true`;
    }

    if (cursor) {
      query += ` AND l.id > $${params.length + 1}`;
      params.push(cursor);
    }

    query += ` ORDER BY dist_m LIMIT $${params.length + 1}`;
    params.push(limit);

    const rows = (await this.prisma.$queryRawUnsafe(query, ...params)) as any[];

    return rows.map((row) => ({
      listingId: row.id,
      distanceM: Number(row.dist_m),
      listing: {
        id: row.id,
        title: row.title,
        publicLocation: {
          lat: row.public_lat != null ? Number(row.public_lat) : Number(row.public_location?.coordinates?.[1] ?? 0),
          lng: row.public_lng != null ? Number(row.public_lng) : Number(row.public_location?.coordinates?.[0] ?? 0),
        },
        parkingType: row.parking_type,
        pricingPolicy: row.pricing_policy,
        hourlyRatePaise: row.hourly_rate_paise != null ? Number(row.hourly_rate_paise) : null,
        dailyRatePaise: row.daily_rate_paise != null ? Number(row.daily_rate_paise) : null,
        weeklyRatePaise: row.weekly_rate_paise != null ? Number(row.weekly_rate_paise) : null,
        photos: [],
        features: {
          covered: ['COVERED', 'GARAGE', 'BASEMENT', 'MULTI_LEVEL'].includes(row.parking_type),
          cctv: Boolean(row.has_cctv),
          evCharging: Boolean(row.has_ev_charging),
          guard: Boolean(row.has_guard),
          lighting: Boolean(row.has_lighting),
          gate: Boolean(row.has_gate),
          accessible: Boolean(row.is_accessible),
          indoor: Boolean(row.is_indoor),
        },
      },
    }));
  }

  private rankResults(results: SearchResultItem[], sort: 'distance' | 'price'): SearchResultItem[] {
    const weights = RANKING_WEIGHTS;

    return results.sort((a, b) => {
      if (sort === 'distance') {
        return a.distanceM - b.distanceM;
      }

      if (sort === 'price') {
        return a.price.totalMinor - b.price.totalMinor;
      }

      const maxDistance = Math.max(...results.map((r) => r.distanceM)) || 1;
      const maxPrice = Math.max(...results.map((r) => r.price.totalMinor)) || 1;

      const scoreA =
        weights.distance * (a.distanceM / maxDistance) +
        weights.price * (a.price.totalMinor / maxPrice) +
        weights.availability * (1 - a.freeSpaces / 10);

      const scoreB =
        weights.distance * (b.distanceM / maxDistance) +
        weights.price * (b.price.totalMinor / maxPrice) +
        weights.availability * (1 - b.freeSpaces / 10);

      return scoreA - scoreB;
    });
  }
}
