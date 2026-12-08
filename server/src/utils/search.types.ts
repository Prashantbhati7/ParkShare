import { Coordinates, VehicleClass } from './contracts/index';

export interface SearchInput {
  lat: number;
  lng: number;
  radiusM: number;
  start: Date;
  end: Date;
  vehicleClass?: VehicleClass;
  maxPricePaise?: number;
  ev?: boolean;
  covered?: boolean;
  cctv?: boolean;
  sort?: 'distance' | 'price';
  limit?: number;
  cursor?: string;
}

export interface SearchCandidate {
  listingId: string;
  distanceM: number;
  listing: {
    id: string;
    title: string;
    publicLocation: Coordinates;
    parkingType: string;
    pricingPolicy: string;
    hourlyRatePaise: number | null;
    dailyRatePaise: number | null;
    weeklyRatePaise: number | null;
    photos: string[];
    features: {
      covered: boolean;
      cctv: boolean;
      evCharging: boolean;
      guard: boolean;
      lighting: boolean;
      gate: boolean;
      accessible: boolean;
      indoor: boolean;
    };
  };
}

export interface SearchResultItem {
  listingId: string;
  distanceM: number;
  freeSpaces: number;
  available: boolean;
  price: PriceBreakdown;
  listing: SearchCandidate['listing'];
}

export interface PriceBreakdown {
  baseMinor: number;
  serviceFeeMinor: number;
  gstMinor: number;
  discountMinor: number;
  totalMinor: number;
  lines: Array<{
    name: string;
    amountMinor: number;
    type: 'BASE' | 'FEE' | 'GST' | 'DISCOUNT';
  }>;
  strategy: string;
  version: number;
}

export interface SearchResult {
  items: SearchResultItem[];
  nextCursor: string | null;
}

export const RANKING_WEIGHTS = {
  distance: 0.5,
  price: 0.3,
  availability: 0.2,
} as const;

/**
 * Maximum candidates to evaluate in Phase 2
 */
export const MAX_CANDIDATES = 200;