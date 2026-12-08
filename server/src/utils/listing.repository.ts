import { Listing, Space, ListingPhoto, ListingDocument, GeoPoint, PublishChecklistResult, AvailabilityRule, AvailabilityException } from './listing.entity';

export interface ListingRepository {
  create(data: CreateListingData): Promise<Listing>;
  findById(id: string): Promise<Listing | null>;
  findByHostId(hostId: string, cursor?: string, limit?: number): Promise<Listing[]>;
  findActiveNearby(lat: number, lng: number, radiusM: number, limit: number): Promise<ListingSearchResult[]>;
  update(id: string, data: UpdateListingData): Promise<Listing>;
  updateStatus(id: string, status: Listing['status']): Promise<Listing>;
  delete(id: string): Promise<void>;

  createSpace(data: CreateSpaceData): Promise<Space>;
  findSpacesByListingId(listingId: string): Promise<Space[]>;
  updateSpace(id: string, data: Partial<Space>): Promise<Space>;
  deleteSpace(id: string): Promise<void>;

  createPhoto(data: CreatePhotoData): Promise<ListingPhoto>;
  findPhotosByListingId(listingId: string): Promise<ListingPhoto[]>;
  updatePhotoStatus(id: string, status: ListingPhoto['status']): Promise<void>;
  deletePhoto(id: string): Promise<void>;

  createDocument(data: CreateDocumentData): Promise<ListingDocument>;
  findDocumentsByListingId(listingId: string): Promise<ListingDocument[]>;
  updateDocumentReview(id: string, status: ListingDocument['reviewStatus'], reviewedBy: string): Promise<ListingDocument>;

  createAvailabilityRule(data: CreateAvailabilityRuleData): Promise<AvailabilityRule>;
  findAvailabilityRulesByListingId(listingId: string): Promise<AvailabilityRule[]>;
  deleteAvailabilityRule(id: string): Promise<void>;
  createAvailabilityException(data: CreateAvailabilityExceptionData): Promise<AvailabilityException>;
  findAvailabilityExceptionsByListingId(listingId: string): Promise<AvailabilityException[]>;
  deleteAvailabilityException(id: string): Promise<void>;

  checkPublishReadiness(listingId: string): Promise<PublishChecklistResult>;
}

export interface CreateListingData {
  hostId: string;
  title: string;
  description?: string | null;
  parkingType: Listing['parkingType'];
  location: GeoPoint;
  publicLocation?: GeoPoint;
  entranceLocation?: GeoPoint | null;
  addressLine: string;
  city: string;
  postalCode?: string | null;
  entryInstructions?: string | null;
  timezone: string;
  allowedVehicleClasses: Listing['allowedVehicleClasses'];
  maxHeightCm?: number | null;
  maxWidthCm?: number | null;
  maxLengthCm?: number | null;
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
  pricingPolicy: Listing['pricingPolicy'];
  hourlyRatePaise?: number | null;
  dailyRatePaise?: number | null;
  weeklyRatePaise?: number | null;
  hostGstApplicable: boolean;
}

export interface UpdateListingData {
  title?: string;
  description?: string | null;
  parkingType?: Listing['parkingType'];
  status?: Listing['status'];
  location?: GeoPoint;
  entranceLocation?: GeoPoint | null;
  addressLine?: string;
  city?: string;
  postalCode?: string | null;
  entryInstructions?: string | null;
  timezone?: string;
  allowedVehicleClasses?: Listing['allowedVehicleClasses'];
  maxHeightCm?: number | null;
  maxWidthCm?: number | null;
  maxLengthCm?: number | null;
  hasEvCharging?: boolean;
  hasCctv?: boolean;
  hasGuard?: boolean;
  hasLighting?: boolean;
  hasGate?: boolean;
  isAccessible?: boolean;
  isIndoor?: boolean;
  minDurationMin?: number;
  maxDurationMin?: number;
  advanceLimitDays?: number;
  minNoticeMin?: number;
  bufferMin?: number;
  pricingPolicy?: Listing['pricingPolicy'];
  hourlyRatePaise?: number | null;
  dailyRatePaise?: number | null;
  weeklyRatePaise?: number | null;
  hostGstApplicable?: boolean;
}

export interface CreateSpaceData {
  listingId: string;
  label: string;
  isActive?: boolean;
}

export interface CreatePhotoData {
  listingId: string;
  kind: ListingPhoto['kind'];
  objectKey: string;
  sortOrder?: number;
  status?: ListingPhoto['status'];
}

export interface CreateDocumentData {
  listingId: string;
  kind: string;
  objectKey: string;
}

export interface CreateAvailabilityRuleData {
  listingId: string;
  weekday: number;
  startMin: number;
  endMin: number;
}

export interface CreateAvailabilityExceptionData {
  listingId: string;
  kind: 'ADD' | 'BLOCK';
  periodStart: Date;
  periodEnd: Date;
  reason?: string | null;
}

export interface ListingSearchResult {
  id: string;
  title: string;
  publicLocation: GeoPoint;
  distanceM: number;
  available: boolean;
  freeSpaces: number;
  price: PriceBreakdown;
  photos: string[];
  features: ListingFeatures;
}

export interface PriceBreakdown {
  basePaise: number;
  platformFeePaise: number;
  gstPaise: number;
  totalPaise: number;
}

export interface ListingFeatures {
  covered: boolean;
  cctv: boolean;
  evCharging: boolean;
  guard: boolean;
  lighting: boolean;
  gate: boolean;
  accessible: boolean;
  indoor: boolean;
}
