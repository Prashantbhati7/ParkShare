import { z } from 'zod';
import { ParkingTypeSchema, PricingPolicySchema, VehicleClassSchema, PhotoKindSchema } from './contracts/index';

export type ParkingType = z.infer<typeof ParkingTypeSchema>;
export type PricingPolicy = z.infer<typeof PricingPolicySchema>;
export type VehicleClass = z.infer<typeof VehicleClassSchema>;
export type PhotoKind = z.infer<typeof PhotoKindSchema>;

export type ListingStatus = 'DRAFT' | 'PENDING_REVIEW' | 'ACTIVE' | 'PAUSED' | 'REJECTED' | 'ARCHIVED';

export interface Listing {
  id: string;
  hostId: string;
  title: string;
  description: string | null;
  parkingType: ParkingType;
  status: ListingStatus;
  location?: GeoPoint | null;          // exact, private (omitted when redacted)
  publicLocation: GeoPoint;            // fuzzed
  entranceLocation?: GeoPoint | null;  // exact entrance, private (omitted when redacted)
  addressLine: string;
  city: string;
  postalCode: string | null;
  entryInstructions?: string | null;   // omitted when redacted
  timezone: string;
  allowedVehicleClasses: VehicleClass[];
  maxHeightCm: number | null;
  maxWidthCm: number | null;
  maxLengthCm: number | null;
  hasEvCharging: boolean;
  hasCctv: boolean;
  hasGuard: boolean;
  hasLighting: boolean;
  hasGate: boolean;
  isAccessible: boolean;
  isIndoor: boolean;
  minDurationMin: number;
  maxDurationMin: number;
  advanceLimitDays: number;
  minNoticeMin: number;
  bufferMin: number;
  pricingPolicy: PricingPolicy;
  hourlyRatePaise: number | null;
  dailyRatePaise: number | null;
  weeklyRatePaise: number | null;
  hostGstApplicable: boolean;
  createdAt: Date;
  updatedAt: Date;
  spaces?: Space[];
  photos?: ListingPhoto[];
  availabilityRules?: AvailabilityRule[];
  availabilityExceptions?: AvailabilityException[];
  host?: {
    id: string;
    fullName: string | null;
    reliabilityScore: number;
    propertyBadge: boolean;
  };
}

export interface Space {
  id: string;
  listingId: string;
  label: string;
  isActive: boolean;
}

export interface ListingPhoto {
  id: string;
  listingId: string;
  kind: PhotoKind;
  objectKey: string;
  url?: string;
  sortOrder: number;
  status: 'UPLOADED' | 'PROCESSING' | 'READY' | 'FAILED';
}

export interface ListingDocument {
  id: string;
  listingId: string;
  kind: string;
  objectKey: string;
  reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy: string | null;
  reviewedAt: Date | null;
}

export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number]; // [lng, lat]
}

export interface Coordinates {
  lat: number;
  lng: number;
}

/**
 * Fuzz a location by 100-250m for public display
 * Uses a deterministic hash of the listing ID for consistency
 */
export function fuzzLocation(location: GeoPoint, listingId: string): GeoPoint {
  const hash = hashString(listingId);
  const angle = (hash % 360) * (Math.PI / 180);
  const distanceM = 100 + (hash % 150); // 100-250m

  const R = 6371000;
  const lat = location.coordinates[1];
  const lng = location.coordinates[0];

  const latRad = lat * (Math.PI / 180);
  const lngRad = lng * (Math.PI / 180);

  const newLatRad = Math.asin(
    Math.sin(latRad) * Math.cos(distanceM / R) +
    Math.cos(latRad) * Math.sin(distanceM / R) * Math.cos(angle)
  );

  const newLngRad = lngRad + Math.atan2(
    Math.sin(angle) * Math.sin(distanceM / R) * Math.cos(latRad),
    Math.cos(distanceM / R) - Math.sin(latRad) * Math.sin(newLatRad)
  );

  return {
    type: 'Point',
    coordinates: [newLngRad * (180 / Math.PI), newLatRad * (180 / Math.PI)],
  };
}

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash);
}

export interface PublishChecklistResult {
  canPublish: boolean;
  missing: string[];
}

export function checkPublishReadiness(
  listing: Listing,
  photos: ListingPhoto[],
  spaces: Space[],
  availabilityRules: AvailabilityRule[],
  hostKycVerified: boolean,
  hostPayoutVerified: boolean,
  propertyDocApproved: boolean
): PublishChecklistResult {
  const missing: string[] = [];

  const requiredKinds: PhotoKind[] = ['ENTRANCE', 'SPACE'];
  const hasRequiredKinds = requiredKinds.every(kind =>
    photos.some(p => p.kind === kind && p.status === 'READY')
  );
  if (!hasRequiredKinds) {
    missing.push('photos: ENTRANCE and SPACE photos required');
  }
  if (photos.filter(p => p.status === 'READY').length < 3) {
    missing.push('photos: minimum 3 photos required');
  }

  if (!spaces.some(s => s.isActive)) {
    missing.push('spaces: at least 1 active space required');
  }

  if (availabilityRules.length === 0) {
    missing.push('availability: at least 1 rule required');
  }

  if (listing.pricingPolicy === 'HOURLY' && !listing.hourlyRatePaise) {
    missing.push('pricing: hourly rate required');
  }
  if (listing.pricingPolicy === 'DAILY' && !listing.dailyRatePaise) {
    missing.push('pricing: daily rate required');
  }
  if (listing.pricingPolicy === 'HYBRID' && (!listing.hourlyRatePaise || !listing.dailyRatePaise)) {
    missing.push('pricing: both hourly and daily rates required for hybrid');
  }

  if (!hostKycVerified) {
    missing.push('kyc: host KYC must be verified');
  }
  if (!hostPayoutVerified) {
    missing.push('payout: host payout must be verified');
  }

  if (!propertyDocApproved) {
    missing.push('documents: property document must be approved');
  }

  return {
    canPublish: missing.length === 0,
    missing,
  };
}

export interface AvailabilityRule {
  id: string;
  listingId: string;
  weekday: number; // 0=Sunday
  startMin: number;
  endMin: number;
}

export interface AvailabilityException {
  id: string;
  listingId: string;
  kind: 'ADD' | 'BLOCK';
  period: TimeRange;
  reason: string | null;
}

export interface TimeRange {
  start: Date;
  end: Date;
}
