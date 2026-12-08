import { Container } from '../config/container';
import { Listing, Space, ListingPhoto, ListingDocument, AvailabilityRule, AvailabilityException, GeoPoint, fuzzLocation, checkPublishReadiness } from '../utils/listing.entity';
import { CreateListingData, UpdateListingData, CreateSpaceData, CreateAvailabilityRuleData, CreateAvailabilityExceptionData } from '../utils/listing.repository';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { generateId } from '../utils/ids';

export interface UploadPhotoInput {
  kind: ListingPhoto['kind'];
  url?: string;
  dataUrl?: string;
  filename?: string;
  objectKey?: string;
  sortOrder?: number;
}

export interface ListingsFacade {
  createListing(input: CreateListingData & { location: GeoPoint }): Promise<Listing>;
  getListing(listingId: string, viewerId?: string): Promise<Listing | null>;
  getHostListings(hostId: string, cursor?: string, limit?: number): Promise<Listing[]>;
  updateListing(listingId: string, hostId: string, data: UpdateListingData): Promise<Listing>;
  submitForReview(listingId: string, hostId: string): Promise<Listing>;
  deleteListing(listingId: string, hostId: string): Promise<void>;

  createSpace(listingId: string, hostId: string, data: Omit<CreateSpaceData, 'listingId'>): Promise<Space>;
  getSpaces(listingId: string): Promise<Space[]>;
  updateSpace(listingId: string, hostId: string, spaceId: string, data: Partial<Space>): Promise<Space>;
  deleteSpace(listingId: string, hostId: string, spaceId: string): Promise<void>;

  requestUploadUrl(listingId: string, hostId: string, kind: ListingPhoto['kind'], contentType?: string): Promise<{
    uploadUrl: string;
    objectKey: string;
    publicUrl: string;
    mode: 'direct' | 'presigned';
    expiresAt: Date;
  }>;
  confirmPhoto(listingId: string, hostId: string, objectKey: string, kind: ListingPhoto['kind'], sortOrder?: number): Promise<ListingPhoto>;
  uploadPhoto(listingId: string, hostId: string, input: UploadPhotoInput): Promise<ListingPhoto>;
  getPhotos(listingId: string): Promise<ListingPhoto[]>;
  deletePhoto(listingId: string, hostId: string, photoId: string): Promise<void>;

  uploadDocument(listingId: string, hostId: string, kind: string, objectKey: string): Promise<ListingDocument>;

  createAvailabilityRule(listingId: string, hostId: string, data: Omit<CreateAvailabilityRuleData, 'listingId'>): Promise<AvailabilityRule>;
  getAvailabilityRules(listingId: string): Promise<AvailabilityRule[]>;
  deleteAvailabilityRule(listingId: string, hostId: string, ruleId: string): Promise<void>;
  createAvailabilityException(listingId: string, hostId: string, data: Omit<CreateAvailabilityExceptionData, 'listingId'>): Promise<AvailabilityException>;
  getAvailabilityExceptions(listingId: string): Promise<AvailabilityException[]>;
  deleteAvailabilityException(listingId: string, hostId: string, exceptionId: string): Promise<void>;
}

export function createListingsFacade(container: Container): ListingsFacade {
  const useCases = new ListingsUseCases(container);

  return {
    async createListing(input) { return useCases.createListing(input); },
    async getListing(listingId, viewerId) { return useCases.getListing(listingId, viewerId); },
    async getHostListings(hostId, cursor, limit) { return useCases.getHostListings(hostId, cursor, limit); },
    async updateListing(listingId, hostId, data) { return useCases.updateListing(listingId, hostId, data); },
    async submitForReview(listingId, hostId) { return useCases.submitForReview(listingId, hostId); },
    async deleteListing(listingId, hostId) { return useCases.deleteListing(listingId, hostId); },

    async createSpace(listingId, hostId, data) { return useCases.createSpace(listingId, hostId, data); },
    async getSpaces(listingId) { return useCases.getSpaces(listingId); },
    async updateSpace(listingId, hostId, spaceId, data) { return useCases.updateSpace(listingId, hostId, spaceId, data); },
    async deleteSpace(listingId, hostId, spaceId) { return useCases.deleteSpace(listingId, hostId, spaceId); },

    async requestUploadUrl(listingId, hostId, kind, contentType) { return useCases.requestUploadUrl(listingId, hostId, kind, contentType); },
    async confirmPhoto(listingId, hostId, objectKey, kind, sortOrder) { return useCases.confirmPhoto(listingId, hostId, objectKey, kind, sortOrder); },
    async uploadPhoto(listingId, hostId, input) { return useCases.uploadPhoto(listingId, hostId, input); },
    async getPhotos(listingId) { return useCases.getPhotos(listingId); },
    async deletePhoto(listingId, hostId, photoId) { return useCases.deletePhoto(listingId, hostId, photoId); },

    async uploadDocument(listingId, hostId, kind, objectKey) { return useCases.uploadDocument(listingId, hostId, kind, objectKey); },

    async createAvailabilityRule(listingId, hostId, data) { return useCases.createAvailabilityRule(listingId, hostId, data); },
    async getAvailabilityRules(listingId) { return useCases.getAvailabilityRules(listingId); },
    async deleteAvailabilityRule(listingId, hostId, ruleId) { return useCases.deleteAvailabilityRule(listingId, hostId, ruleId); },
    async createAvailabilityException(listingId, hostId, data) { return useCases.createAvailabilityException(listingId, hostId, data); },
    async getAvailabilityExceptions(listingId) { return useCases.getAvailabilityExceptions(listingId); },
    async deleteAvailabilityException(listingId, hostId, exceptionId) { return useCases.deleteAvailabilityException(listingId, hostId, exceptionId); },
  };
}

export class ListingsUseCases {
  constructor(private container: Container) {}

  private get prisma() { return this.container.prisma; }
  private get clock() { return this.container.clock; }
  private get config() { return this.container.config; }
  private get logger() { return this.container.logger; }

  async createListing(input: CreateListingData & { location: GeoPoint }): Promise<Listing> {
    const capabilityFacade = this.container.getCapabilityFacade();
    const canList = await capabilityFacade.canList(input.hostId);
    if (!canList) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'Host verification required to create listings');
    }

    const id = generateId();
    const publicLocation = fuzzLocation(input.location, id);

    this.validatePricing(
      input.pricingPolicy,
      input.hourlyRatePaise ?? null,
      input.dailyRatePaise ?? null,
      input.weeklyRatePaise ?? null
    );

    const [lng, lat] = input.location.coordinates;
    const [pubLng, pubLat] = publicLocation.coordinates;
    const entLng = input.entranceLocation ? input.entranceLocation.coordinates[0] : null;
    const entLat = input.entranceLocation ? input.entranceLocation.coordinates[1] : null;
    const now = this.clock.now();

    await this.prisma.$executeRaw`
      INSERT INTO "listings" (
        "id",
        "host_id",
        "title",
        "description",
        "parkingType",
        "status",
        "location",
        "public_location",
        "entrance_location",
        "address_line",
        "city",
        "postal_code",
        "entry_instructions",
        "timezone",
        "allowedVehicleClasses",
        "max_height_cm",
        "max_width_cm",
        "max_length_cm",
        "has_ev_charging",
        "has_cctv",
        "has_guard",
        "has_lighting",
        "has_gate",
        "is_accessible",
        "is_indoor",
        "min_duration_min",
        "max_duration_min",
        "advance_limit_days",
        "min_notice_min",
        "buffer_min",
        "pricing_policy",
        "hourly_rate_paise",
        "daily_rate_paise",
        "weekly_rate_paise",
        "host_gst_applicable",
        "created_at",
        "updated_at"
      ) VALUES (
        ${id},
        ${input.hostId},
        ${input.title},
        ${input.description ?? null},
        ${input.parkingType}::"ParkingType",
        'DRAFT'::"ListingStatus",
        ST_SetSRID(ST_MakePoint(${lng}::double precision, ${lat}::double precision), 4326)::geography,
        ST_SetSRID(ST_MakePoint(${pubLng}::double precision, ${pubLat}::double precision), 4326)::geography,
        CASE
          WHEN ${entLng}::double precision IS NOT NULL AND ${entLat}::double precision IS NOT NULL
          THEN ST_SetSRID(ST_MakePoint(${entLng}::double precision, ${entLat}::double precision), 4326)::geography
          ELSE NULL
        END,
        ${input.addressLine},
        ${input.city},
        ${input.postalCode ?? null},
        ${input.entryInstructions ?? null},
        ${input.timezone || 'Asia/Kolkata'},
        ${input.allowedVehicleClasses}::text[]::"VehicleClass"[],
        ${input.maxHeightCm ?? null},
        ${input.maxWidthCm ?? null},
        ${input.maxLengthCm ?? null},
        ${Boolean(input.hasEvCharging)},
        ${Boolean(input.hasCctv)},
        ${Boolean(input.hasGuard)},
        ${Boolean(input.hasLighting)},
        ${Boolean(input.hasGate)},
        ${Boolean(input.isAccessible)},
        ${Boolean(input.isIndoor)},
        ${input.minDurationMin ?? 60},
        ${input.maxDurationMin ?? 10080},
        ${input.advanceLimitDays ?? 60},
        ${input.minNoticeMin ?? 15},
        ${input.bufferMin ?? 0},
        ${input.pricingPolicy ?? 'HOURLY'}::"PricingPolicy",
        ${input.hourlyRatePaise != null ? BigInt(input.hourlyRatePaise) : null},
        ${input.dailyRatePaise != null ? BigInt(input.dailyRatePaise) : null},
        ${input.weeklyRatePaise != null ? BigInt(input.weeklyRatePaise) : null},
        ${Boolean(input.hostGstApplicable)},
        ${now},
        ${now}
      )
    `;

    const fetched = await this.getListing(id, input.hostId);
    if (fetched) return fetched;

    return this.mapListing({
      id,
      ...input,
      status: 'DRAFT',
      publicLocation,
      createdAt: now,
      updatedAt: now,
    });
  }

  async getListing(listingId: string, viewerId?: string): Promise<Listing | null> {
    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: {
        spaces: true,
        photos: { where: { status: 'READY' }, orderBy: { sortOrder: 'asc' } },
        availabilityRules: true,
        host: {
          select: {
            id: true,
            fullName: true,
            kycStatus: true,
            hostProfile: { select: { payoutStatus: true, reliabilityScore: true } },
          },
        },
      },
    });

    if (!listing) return null;

    const isHost = Boolean(viewerId && viewerId === listing.hostId);
    const isAdmin = await this.isAdminUser(viewerId);
    let isConfirmed = false;

    if (viewerId && !isHost && !isAdmin) {
      const confirmedBooking = await this.prisma.booking.findFirst({
        where: {
          listingId,
          renterId: viewerId,
          status: { in: ['CONFIRMED', 'ACTIVE'] },
        },
        select: { id: true },
      });
      isConfirmed = Boolean(confirmedBooking);
    }

    const canViewPrivate = isHost || isAdmin || isConfirmed;

    const [geoMap, exceptions] = await Promise.all([
      this.fetchListingLocations([listing.id], listing),
      this.fetchAvailabilityExceptions(listing.id, (listing as any).availabilityExceptions),
    ]);

    const geo = geoMap.get(listing.id);
    const enriched = {
      ...listing,
      location: geo?.location ?? (listing as any).location,
      publicLocation: geo?.publicLocation ?? (listing as any).publicLocation ?? { type: 'Point', coordinates: [0, 0] },
      entranceLocation: geo?.entranceLocation ?? (listing as any).entranceLocation ?? null,
      availabilityExceptions: exceptions,
    };

    return this.mapListing(enriched, {
      hideExactLocation: !canViewPrivate,
      hideEntryInstructions: !canViewPrivate,
    });
  }

  async getHostListings(hostId: string, cursor?: string, limit = 20): Promise<Listing[]> {
    const listings = await this.prisma.listing.findMany({
      where: { hostId },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      cursor: cursor ? { id: cursor } : undefined,
      include: {
        spaces: true,
        photos: { where: { status: 'READY' }, orderBy: { sortOrder: 'asc' } },
        availabilityRules: true,
      },
    });

    const sliced = listings.slice(0, limit);
    const geoMap = await this.fetchListingLocations(sliced.map((l: any) => l.id));

    return sliced.map((l: any) => {
      const geo = geoMap.get(l.id);
      return this.mapListing({
        ...l,
        location: geo?.location ?? l.location,
        publicLocation: geo?.publicLocation ?? l.publicLocation ?? { type: 'Point', coordinates: [0, 0] },
        entranceLocation: geo?.entranceLocation ?? l.entranceLocation ?? null,
      });
    });
  }

  async updateListing(listingId: string, hostId: string, data: UpdateListingData): Promise<Listing> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    if (data.pricingPolicy || data.hourlyRatePaise !== undefined || data.dailyRatePaise !== undefined || data.weeklyRatePaise !== undefined) {
      const pricingPolicy = data.pricingPolicy ?? listing.pricingPolicy;
      const hourlyRatePaise = data.hourlyRatePaise !== undefined ? data.hourlyRatePaise : (listing.hourlyRatePaise != null ? Number(listing.hourlyRatePaise) : null);
      const dailyRatePaise = data.dailyRatePaise !== undefined ? data.dailyRatePaise : (listing.dailyRatePaise != null ? Number(listing.dailyRatePaise) : null);
      const weeklyRatePaise = data.weeklyRatePaise !== undefined ? data.weeklyRatePaise : (listing.weeklyRatePaise != null ? Number(listing.weeklyRatePaise) : null);
      this.validatePricing(pricingPolicy as any, hourlyRatePaise, dailyRatePaise, weeklyRatePaise);
    }

    if (data.status && data.status !== listing.status) {
      const allowedHostToggle =
        (listing.status === 'ACTIVE' && data.status === 'PAUSED') ||
        (listing.status === 'PAUSED' && data.status === 'ACTIVE');
      if (!allowedHostToggle) {
        throw new DomainError(ERROR_CODES.ILLEGAL_TRANSITION, 'Invalid listing status change; use submit endpoint for review');
      }
    }

    const { location, entranceLocation, ...prismaData } = data;
    const prismaUpdateData: Record<string, any> = {
      ...prismaData,
      updatedAt: this.clock.now(),
    };
    if (prismaData.hourlyRatePaise !== undefined) {
      prismaUpdateData['hourlyRatePaise'] = prismaData.hourlyRatePaise != null ? BigInt(prismaData.hourlyRatePaise) : null;
    }
    if (prismaData.dailyRatePaise !== undefined) {
      prismaUpdateData['dailyRatePaise'] = prismaData.dailyRatePaise != null ? BigInt(prismaData.dailyRatePaise) : null;
    }
    if (prismaData.weeklyRatePaise !== undefined) {
      prismaUpdateData['weeklyRatePaise'] = prismaData.weeklyRatePaise != null ? BigInt(prismaData.weeklyRatePaise) : null;
    }

    const updated = await this.prisma.listing.update({
      where: { id: listingId },
      data: prismaUpdateData,
      include: {
        spaces: true,
        photos: { where: { status: 'READY' }, orderBy: { sortOrder: 'asc' } },
        availabilityRules: true,
      },
    });

    if (location) {
      const publicLocation = fuzzLocation(location, listingId);
      const [lng, lat] = location.coordinates;
      const [pubLng, pubLat] = publicLocation.coordinates;
      await this.prisma.$executeRaw`
        UPDATE listings
        SET
          location = ST_SetSRID(ST_MakePoint(${lng}::double precision, ${lat}::double precision), 4326)::geography,
          public_location = ST_SetSRID(ST_MakePoint(${pubLng}::double precision, ${pubLat}::double precision), 4326)::geography,
          updated_at = ${this.clock.now()}
        WHERE id = ${listingId}
      `;
    }

    if (entranceLocation !== undefined) {
      if (entranceLocation === null) {
        await this.prisma.$executeRaw`UPDATE listings SET entrance_location = NULL WHERE id = ${listingId}`;
      } else {
        const [entLng, entLat] = entranceLocation.coordinates;
        await this.prisma.$executeRaw`
          UPDATE listings
          SET entrance_location = ST_SetSRID(ST_MakePoint(${entLng}::double precision, ${entLat}::double precision), 4326)::geography
          WHERE id = ${listingId}
        `;
      }
    }

    const geoMap = await this.fetchListingLocations([listingId], updated);
    const geo = geoMap.get(listingId);

    return this.mapListing({
      ...updated,
      location: location ?? geo?.location ?? (updated as any).location,
      publicLocation: (location ? fuzzLocation(location, listingId) : geo?.publicLocation) ?? (updated as any).publicLocation ?? { type: 'Point', coordinates: [0, 0] },
      entranceLocation: entranceLocation !== undefined ? entranceLocation : (geo?.entranceLocation ?? (updated as any).entranceLocation ?? null),
    });
  }

  async submitForReview(listingId: string, hostId: string): Promise<Listing> {
    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: {
        spaces: true,
        photos: true,
        availabilityRules: true,
        host: {
          select: {
            kycStatus: true,
            hostProfile: { select: { payoutStatus: true } },
          },
        },
        documents: { where: { kind: 'PROPERTY_PROOF', reviewStatus: 'APPROVED' } },
      },
    });

    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');
    if (listing.status !== 'DRAFT' && listing.status !== 'REJECTED') {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Only draft or rejected listings can be submitted');
    }

    let hasApprovedPropertyDoc = listing.documents.length > 0;
    if (!hasApprovedPropertyDoc && this.config.ALLOW_DEMO_VERIFICATION) {
      await this.prisma.listingDocument.create({
        data: {
          id: generateId(),
          listingId,
          kind: 'PROPERTY_PROOF',
          objectKey: 'demo/property-proof-auto-approved.json',
          reviewStatus: 'APPROVED',
          reviewedBy: hostId,
          reviewedAt: this.clock.now(),
        },
      });
      hasApprovedPropertyDoc = true;
    }

    const mappedForCheck = this.mapListing(listing);
    const photos = listing.photos.map((p: any) => this.mapPhoto(p));
    const readiness = checkPublishReadiness(
      mappedForCheck,
      photos,
      listing.spaces,
      listing.availabilityRules,
      listing.host.kycStatus === 'VERIFIED',
      listing.host.hostProfile?.payoutStatus === 'VERIFIED',
      hasApprovedPropertyDoc
    );

    if (!readiness.canPublish) {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, `Publish checklist not met: ${readiness.missing.join(', ')}`);
    }

    const updated = await this.prisma.listing.update({
      where: { id: listingId },
      data: { status: 'PENDING_REVIEW', updatedAt: this.clock.now() },
      include: {
        spaces: true,
        photos: { where: { status: 'READY' }, orderBy: { sortOrder: 'asc' } },
        availabilityRules: true,
      },
    });

    const geoMap = await this.fetchListingLocations([listingId], updated);
    const geo = geoMap.get(listingId);

    return this.mapListing({
      ...updated,
      location: geo?.location ?? (updated as any).location,
      publicLocation: geo?.publicLocation ?? (updated as any).publicLocation ?? { type: 'Point', coordinates: [0, 0] },
      entranceLocation: geo?.entranceLocation ?? (updated as any).entranceLocation ?? null,
    });
  }

  async deleteListing(listingId: string, hostId: string): Promise<void> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');
    if (listing.status === 'ACTIVE') throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Cannot delete active listing');

    await this.prisma.listing.delete({ where: { id: listingId } });
  }

  async createSpace(listingId: string, hostId: string, data: Omit<CreateSpaceData, 'listingId'>): Promise<Space> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    const space = await this.prisma.space.create({
      data: {
        ...data,
        listingId,
        id: generateId(),
      },
    });

    return this.mapSpace(space);
  }

  async getSpaces(listingId: string): Promise<Space[]> {
    const spaces = await this.prisma.space.findMany({
      where: { listingId },
      orderBy: { label: 'asc' },
    });
    return spaces.map((s: any) => this.mapSpace(s));
  }

  async updateSpace(listingId: string, hostId: string, spaceId: string, data: Partial<Space>): Promise<Space> {
    const space = await this.prisma.space.findUnique({ where: { id: spaceId } });
    if (!space || space.listingId !== listingId) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Space not found');
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing || listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    const updated = await this.prisma.space.update({
      where: { id: spaceId },
      data,
    });

    return this.mapSpace(updated);
  }

  async deleteSpace(listingId: string, hostId: string, spaceId: string): Promise<void> {
    const space = await this.prisma.space.findUnique({ where: { id: spaceId } });
    if (!space || space.listingId !== listingId) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Space not found');
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing || listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    const activeBookings = await this.prisma.booking.count({
      where: {
        spaceId,
        status: { in: ['PENDING_PAYMENT', 'CONFIRMED', 'ACTIVE'] },
      },
    });
    if (activeBookings > 0) {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Cannot delete space with active bookings');
    }

    await this.prisma.space.delete({ where: { id: spaceId } });
  }

  async requestUploadUrl(
    listingId: string,
    hostId: string,
    _kind: ListingPhoto['kind'],
    contentType = 'image/jpeg'
  ): Promise<{ uploadUrl: string; objectKey: string; publicUrl: string; mode: 'direct' | 'presigned'; expiresAt: Date }> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    const objectKey = `listings/${listingId}/photos/${generateId()}.jpg`;
    const expiresAt = new Date(this.clock.now().getTime() + 15 * 60 * 1000);
    const target = await this.container.storageService.getUploadTarget({ key: objectKey, contentType });

    return {
      uploadUrl: target.uploadUrl,
      objectKey: target.key,
      publicUrl: target.publicUrl,
      mode: target.mode,
      expiresAt,
    };
  }

  async confirmPhoto(
    listingId: string,
    hostId: string,
    objectKey: string,
    kind: ListingPhoto['kind'],
    sortOrder = 0
  ): Promise<ListingPhoto> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    const photo = await this.prisma.listingPhoto.create({
      data: {
        listingId,
        objectKey,
        kind,
        sortOrder,
        status: 'READY',
        id: generateId(),
      },
    });

    return this.mapPhoto(photo);
  }

  async uploadPhoto(listingId: string, hostId: string, input: UploadPhotoInput): Promise<ListingPhoto> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    let storedKey: string;
    if (input.dataUrl) {
      const match = input.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) {
        throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Invalid base64 dataUrl');
      }
      const contentType = match[1]!;
      const buffer = Buffer.from(match[2]!, 'base64');
      const ext = this.resolveExtension(input.filename, contentType);
      const key = `listings/${listingId}/photos/${generateId()}.${ext}`;
      const uploaded = await this.container.storageService.upload({ key, buffer, contentType });
      storedKey = uploaded.key;
    } else if (input.url) {
      if (!/^https?:\/\//i.test(input.url)) {
        throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Photo URL must use http:// or https://');
      }
      const key = `listings/${listingId}/photos/${generateId()}.${this.resolveExtension(input.filename)}`;
      const uploaded = await this.container.storageService.upload({ key, url: input.url });
      storedKey = uploaded.url;
    } else if (input.objectKey) {
      storedKey = input.objectKey;
    } else {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Either dataUrl, url, or objectKey is required');
    }

    const photo = await this.prisma.listingPhoto.create({
      data: {
        id: generateId(),
        listingId,
        kind: input.kind,
        objectKey: storedKey,
        sortOrder: input.sortOrder ?? 0,
        status: 'READY',
      },
    });

    return this.mapPhoto(photo);
  }

  async getPhotos(listingId: string): Promise<ListingPhoto[]> {
    const photos = await this.prisma.listingPhoto.findMany({
      where: { listingId, status: 'READY' },
      orderBy: { sortOrder: 'asc' },
    });
    return photos.map((p: any) => this.mapPhoto(p));
  }

  async deletePhoto(listingId: string, hostId: string, photoId: string): Promise<void> {
    const photo = await this.prisma.listingPhoto.findUnique({ where: { id: photoId } });
    if (!photo || photo.listingId !== listingId) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Photo not found');
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing || listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    await this.prisma.listingPhoto.delete({ where: { id: photoId } });
    await this.container.storageService?.delete?.(photo.objectKey).catch(() => {});
  }

  async uploadDocument(listingId: string, hostId: string, kind: string, objectKey: string): Promise<ListingDocument> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    const doc = await this.prisma.listingDocument.create({
      data: {
        listingId,
        kind,
        objectKey,
        id: generateId(),
        ...(this.config.ALLOW_DEMO_VERIFICATION
          ? { reviewStatus: 'APPROVED' as const, reviewedBy: hostId, reviewedAt: this.clock.now() }
          : {}),
      },
    });

    return this.mapDocument(doc);
  }

  async createAvailabilityRule(listingId: string, hostId: string, data: Omit<CreateAvailabilityRuleData, 'listingId'>): Promise<AvailabilityRule> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    if (data.startMin >= data.endMin) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'startMin must be < endMin');
    if (data.startMin % 15 !== 0 || data.endMin % 15 !== 0) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Times must be 15-minute aligned');

    const rule = await this.prisma.availabilityRule.create({
      data: {
        ...data,
        listingId,
        id: generateId(),
      },
    });

    return this.mapAvailabilityRule(rule);
  }

  async getAvailabilityRules(listingId: string): Promise<AvailabilityRule[]> {
    const rules = await this.prisma.availabilityRule.findMany({
      where: { listingId },
      orderBy: [{ weekday: 'asc' }, { startMin: 'asc' }],
    });
    return rules.map((r: any) => this.mapAvailabilityRule(r));
  }

  async deleteAvailabilityRule(listingId: string, hostId: string, ruleId: string): Promise<void> {
    const rule = await this.prisma.availabilityRule.findUnique({ where: { id: ruleId } });
    if (!rule || rule.listingId !== listingId) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Rule not found');
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing || listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    await this.prisma.availabilityRule.delete({ where: { id: ruleId } });
  }

  async createAvailabilityException(
    listingId: string,
    hostId: string,
    data: Omit<CreateAvailabilityExceptionData, 'listingId'>
  ): Promise<AvailabilityException> {
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Listing not found');
    if (listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    if (data.periodStart >= data.periodEnd) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'periodStart must be < periodEnd');

    const id = generateId();
    await this.prisma.$executeRaw`
      INSERT INTO "availability_exceptions" ("id", "listing_id", "kind", "period", "reason")
      VALUES (
        ${id},
        ${listingId},
        ${data.kind}::"ExceptionKind",
        tstzrange(${data.periodStart.toISOString()}::timestamptz, ${data.periodEnd.toISOString()}::timestamptz, '[)'),
        ${data.reason ?? null}
      )
    `;

    return {
      id,
      listingId,
      kind: data.kind,
      period: { start: data.periodStart, end: data.periodEnd },
      reason: data.reason ?? null,
    };
  }

  async getAvailabilityExceptions(listingId: string): Promise<AvailabilityException[]> {
    return this.fetchAvailabilityExceptions(listingId);
  }

  async deleteAvailabilityException(listingId: string, hostId: string, exceptionId: string): Promise<void> {
    const exception = await this.prisma.availabilityException.findUnique({ where: { id: exceptionId } });
    if (!exception || exception.listingId !== listingId) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Exception not found');
    const listing = await this.prisma.listing.findUnique({ where: { id: listingId } });
    if (!listing || listing.hostId !== hostId) throw new DomainError(ERROR_CODES.FORBIDDEN, 'Not your listing');

    await this.prisma.availabilityException.delete({ where: { id: exceptionId } });
  }

  private resolveExtension(filename?: string, contentType?: string): string {
    if (filename && filename.includes('.')) {
      const ext = filename.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (ext) return ext;
    }
    if (contentType) {
      if (contentType.includes('png')) return 'png';
      if (contentType.includes('webp')) return 'webp';
      if (contentType.includes('gif')) return 'gif';
    }
    return 'jpg';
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

  private async fetchListingLocations(
    listingIds: string[],
    alreadyLoadedRow?: any
  ): Promise<Map<string, { location?: GeoPoint; publicLocation?: GeoPoint; entranceLocation?: GeoPoint | null }>> {
    const result = new Map<string, { location?: GeoPoint; publicLocation?: GeoPoint; entranceLocation?: GeoPoint | null }>();
    if (listingIds.length === 0) return result;
    if (alreadyLoadedRow?.location && alreadyLoadedRow?.publicLocation) {
      result.set(alreadyLoadedRow.id, {
        location: alreadyLoadedRow.location,
        publicLocation: alreadyLoadedRow.publicLocation,
        entranceLocation: alreadyLoadedRow.entranceLocation ?? null,
      });
      return result;
    }

    if (typeof this.prisma.$queryRaw !== 'function') return result;

    try {
      const rows = (await this.prisma.$queryRaw`
        SELECT
          id,
          ST_AsGeoJSON(location::geometry) AS location_json,
          ST_AsGeoJSON(public_location::geometry) AS public_location_json,
          ST_AsGeoJSON(entrance_location::geometry) AS entrance_location_json
        FROM listings
        WHERE id = ANY(${listingIds}::text[])
      `) as Array<{
        id: string;
        location_json: string | null;
        public_location_json: string | null;
        entrance_location_json: string | null;
      }>;

      if (!Array.isArray(rows)) return result;

      for (const r of rows) {
        result.set(r.id, {
          location: r.location_json ? (JSON.parse(r.location_json) as GeoPoint) : undefined,
          publicLocation: r.public_location_json ? (JSON.parse(r.public_location_json) as GeoPoint) : undefined,
          entranceLocation: r.entrance_location_json ? (JSON.parse(r.entrance_location_json) as GeoPoint) : null,
        });
      }
    } catch {
      // Mock environments without raw SQL spatial support fall back to row fields
    }

    return result;
  }

  private async fetchAvailabilityExceptions(listingId: string, existingRows?: any[]): Promise<AvailabilityException[]> {
    if (Array.isArray(existingRows) && existingRows.length > 0) {
      return existingRows.map((e: any) => this.mapAvailabilityException(e));
    }
    if (typeof this.prisma.$queryRaw !== 'function') return [];
    const rows = (await this.prisma.$queryRaw`
      SELECT id, listing_id AS "listingId", kind, lower(period) AS "startAt", upper(period) AS "endAt", reason
      FROM availability_exceptions
      WHERE listing_id = ${listingId}
      ORDER BY lower(period) ASC
    `) as any[];
    if (!Array.isArray(rows)) return [];
    return rows.map((e) => this.mapAvailabilityException(e));
  }

  private validatePricing(
    policy: 'HOURLY' | 'DAILY' | 'HYBRID',
    hourlyRatePaise: number | null,
    dailyRatePaise: number | null,
    _weeklyRatePaise: number | null
  ): void {
    if (policy === 'HOURLY' && (!hourlyRatePaise || hourlyRatePaise <= 0)) {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Hourly rate required for HOURLY pricing');
    }
    if (policy === 'DAILY' && (!dailyRatePaise || dailyRatePaise <= 0)) {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Daily rate required for DAILY pricing');
    }
    if (policy === 'HYBRID' && (!hourlyRatePaise || !dailyRatePaise)) {
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Both hourly and daily rates required for HYBRID pricing');
    }
  }

  private mapListing(row: any, options?: { hideExactLocation?: boolean; hideEntryInstructions?: boolean }): Listing {
    const mapped: Listing = {
      id: row.id,
      hostId: row.hostId,
      title: row.title,
      description: row.description ?? null,
      parkingType: row.parkingType,
      status: row.status,
      publicLocation: row.publicLocation,
      addressLine: row.addressLine,
      city: row.city,
      postalCode: row.postalCode ?? null,
      timezone: row.timezone,
      allowedVehicleClasses: row.allowedVehicleClasses,
      maxHeightCm: row.maxHeightCm ?? null,
      maxWidthCm: row.maxWidthCm ?? null,
      maxLengthCm: row.maxLengthCm ?? null,
      hasEvCharging: Boolean(row.hasEvCharging),
      hasCctv: Boolean(row.hasCctv),
      hasGuard: Boolean(row.hasGuard),
      hasLighting: Boolean(row.hasLighting),
      hasGate: Boolean(row.hasGate),
      isAccessible: Boolean(row.isAccessible),
      isIndoor: Boolean(row.isIndoor),
      minDurationMin: row.minDurationMin,
      maxDurationMin: row.maxDurationMin,
      advanceLimitDays: row.advanceLimitDays,
      minNoticeMin: row.minNoticeMin,
      bufferMin: row.bufferMin,
      pricingPolicy: row.pricingPolicy,
      hourlyRatePaise: row.hourlyRatePaise != null ? Number(row.hourlyRatePaise) : null,
      dailyRatePaise: row.dailyRatePaise != null ? Number(row.dailyRatePaise) : null,
      weeklyRatePaise: row.weeklyRatePaise != null ? Number(row.weeklyRatePaise) : null,
      hostGstApplicable: Boolean(row.hostGstApplicable),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };

    if (!options?.hideExactLocation) {
      mapped.location = row.location ?? null;
      mapped.entranceLocation = row.entranceLocation ?? null;
    }

    if (!options?.hideEntryInstructions) {
      mapped.entryInstructions = row.entryInstructions ?? null;
    }

    if (Array.isArray(row.spaces)) {
      mapped.spaces = row.spaces.map((s: any) => this.mapSpace(s));
    }
    if (Array.isArray(row.photos)) {
      mapped.photos = row.photos.map((p: any) => this.mapPhoto(p));
    }
    if (Array.isArray(row.availabilityRules)) {
      mapped.availabilityRules = row.availabilityRules.map((r: any) => this.mapAvailabilityRule(r));
    }
    if (Array.isArray(row.availabilityExceptions)) {
      mapped.availabilityExceptions = row.availabilityExceptions.map((e: any) =>
        e.period && typeof e.period === 'object' && 'start' in e.period ? e : this.mapAvailabilityException(e)
      );
    }
    if (row.host) {
      mapped.host = {
        id: row.host.id,
        fullName: row.host.fullName ?? null,
        reliabilityScore: row.host.hostProfile?.reliabilityScore != null ? Number(row.host.hostProfile.reliabilityScore) : 1.0,
        propertyBadge: row.host.hostProfile?.payoutStatus === 'VERIFIED' && row.host.kycStatus === 'VERIFIED',
      };
    }

    return mapped;
  }

  private mapSpace(row: any): Space {
    return {
      id: row.id,
      listingId: row.listingId,
      label: row.label,
      isActive: row.isActive,
    };
  }

  private mapPhoto(row: any): ListingPhoto {
    const publicUrl = this.container.storageService
      ? this.container.storageService.getPublicUrl(row.objectKey)
      : row.objectKey;
    return {
      id: row.id,
      listingId: row.listingId,
      kind: row.kind,
      objectKey: row.objectKey,
      url: publicUrl,
      sortOrder: row.sortOrder,
      status: row.status,
    };
  }

  private mapDocument(row: any): ListingDocument {
    return {
      id: row.id,
      listingId: row.listingId,
      kind: row.kind,
      objectKey: row.objectKey,
      reviewStatus: row.reviewStatus,
      reviewedBy: row.reviewedBy,
      reviewedAt: row.reviewedAt,
    };
  }

  private mapAvailabilityRule(row: any): AvailabilityRule {
    return {
      id: row.id,
      listingId: row.listingId,
      weekday: row.weekday,
      startMin: row.startMin,
      endMin: row.endMin,
    };
  }

  private mapAvailabilityException(row: any): AvailabilityException {
    if (row.startAt && row.endAt) {
      return {
        id: row.id,
        listingId: row.listingId,
        kind: row.kind,
        period: {
          start: new Date(row.startAt),
          end: new Date(row.endAt),
        },
        reason: row.reason ?? null,
      };
    }
    const range = String(row.period ?? '');
    const match = range.match(/^[\[(]\s*"?([^",]+)"?\s*,\s*"?([^")]+)"?\s*[\])]$/);
    return {
      id: row.id,
      listingId: row.listingId,
      kind: row.kind,
      period: {
        start: match?.[1] ? new Date(match[1]) : new Date(),
        end: match?.[2] ? new Date(match[2]) : new Date(),
      },
      reason: row.reason ?? null,
    };
  }
}
