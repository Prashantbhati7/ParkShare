import axios, {
  type AxiosError,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import {
  useAuthStore,
  type AuthUser,
  type VerificationFlags,
  type VerificationSummary,
} from '../stores/authStore';

export type VehicleClass = 'TWO_WHEELER' | 'HATCHBACK' | 'SEDAN' | 'SUV' | 'LARGE';
export type ParkingType = 'OPEN' | 'COVERED' | 'GARAGE' | 'BASEMENT' | 'DRIVEWAY' | 'MULTI_LEVEL';
export type PricingPolicy = 'HOURLY' | 'DAILY' | 'HYBRID';
export type ListingStatus = 'DRAFT' | 'PENDING_REVIEW' | 'ACTIVE' | 'PAUSED' | 'REJECTED' | 'ARCHIVED';
export type PhotoKind = 'STREET' | 'ENTRANCE' | 'SPACE' | 'LANDMARK' | 'RESTRICTION';
export type BookingStatus =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'CANCELLED_BY_RENTER'
  | 'CANCELLED_BY_HOST';
export type PayoutStatus =
  | 'SCHEDULED'
  | 'ELIGIBLE'
  | 'PROCESSING'
  | 'PAID'
  | 'FAILED'
  | 'ON_HOLD'
  | 'REVERSED';
export type DisputeStatus =
  | 'OPEN'
  | 'UNDER_REVIEW'
  | 'RESOLVED_RENTER'
  | 'RESOLVED_HOST'
  | 'RESOLVED_SPLIT';
export type DisputeCategory =
  | 'OVERCHARGE'
  | 'SPOT_TAKEN'
  | 'LISTING_MISMATCH'
  | 'DAMAGE_CLAIM'
  | 'NO_SHOW'
  | 'EARLY_TERMINATION'
  | 'UNAUTHORIZED_ACCESS'
  | 'OVERSTAY'
  | 'DAMAGE'
  | 'ACCESS_DENIED'
  | 'OTHER';
export type DisputeDecision =
  | 'REFUND_RENTER_FULL'
  | 'REFUND_RENTER_PARTIAL'
  | 'REFUND_HOST_FULL'
  | 'REFUND_HOST_PARTIAL'
  | 'NO_REFUND'
  | 'SPLIT_REFUND'
  | 'HOST_PENALTY';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number]; // [lng, lat]
}

export interface PriceLine {
  name: string;
  amountMinor: number;
  type: 'BASE' | 'FEE' | 'GST' | 'DISCOUNT';
}

export interface PriceBreakdown {
  baseMinor: number;
  serviceFeeMinor: number;
  gstMinor: number;
  discountMinor: number;
  totalMinor: number;
  lines: PriceLine[];
  strategy: string;
  version: number;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export interface UserSession {
  id: string;
  familyId?: string;
  isCurrent?: boolean;
  deviceId: string | null;
  deviceName: string | null;
  ip: string | null;
  userAgent: string | null;
  expiresAt: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface Vehicle {
  id: string;
  ownerId?: string;
  registrationNo: string;
  class: VehicleClass;
  heightCm: number | null;
  widthCm: number | null;
  lengthCm: number | null;
  verifiedAt: string | null;
  deletedAt: string | null;
}

export interface SearchResultItem {
  listingId: string;
  distanceM: number;
  freeSpaces: number;
  available: boolean;
  price: PriceBreakdown;
  listing: {
    id: string;
    title: string;
    publicLocation: Coordinates;
    parkingType: ParkingType;
    pricingPolicy: PricingPolicy;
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

export interface AvailabilityRule {
  id: string;
  listingId: string;
  weekday: number; // 0=Sunday .. 6=Saturday
  startMin: number;
  endMin: number;
}

export interface AvailabilityException {
  id: string;
  listingId: string;
  kind: 'ADD' | 'BLOCK';
  period: {
    start: string;
    end: string;
  };
  reason: string | null;
}

export interface Listing {
  id: string;
  hostId: string;
  title: string;
  description: string | null;
  parkingType: ParkingType;
  status: ListingStatus;
  location?: GeoPoint | null;
  publicLocation: GeoPoint;
  entranceLocation?: GeoPoint | null;
  addressLine: string;
  city: string;
  postalCode: string | null;
  entryInstructions?: string | null;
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
  createdAt: string;
  updatedAt: string;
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

export interface FreeWindow {
  start: string;
  end: string;
  freeSpaces: number;
}

export interface PricingQuote {
  quoteId: string;
  priceBreakdown: PriceBreakdown;
  totalPaise: number;
  hostPayoutPaise: number;
  validUntil: string;
}

export interface RefundPreview {
  refundPaise: number;
  refundBreakdown: {
    baseRefundPaise: number;
    feeRefundPaise: number;
    gstRefundPaise: number;
  };
  policy: {
    type: 'PLATFORM' | 'HOST';
    refundBeforeStartHours: number;
    refundPercent: number;
    feeRefundable: boolean;
    hostPenaltyPaise?: number;
  };
}

export interface Booking {
  id: string;
  code: string;
  listingId: string;
  spaceId: string;
  renterId: string;
  vehicleId: string;
  startAt: string;
  endAt: string;
  bufferMin: number;
  blockedRange: { start: string; end: string };
  status: BookingStatus;
  holdExpiresAt: string | null;
  priceSnapshot: PriceBreakdown;
  totalPaise: number;
  hostPayoutPaise: number;
  cancellationPolicySnapshot: RefundPreview['policy'];
  cancelledAt: string | null;
  cancelReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  exactLocation?: Coordinates | null;
  location?: GeoPoint | null;
  entranceLocation?: Coordinates | null;
  entryInstructions?: string | null;
  pass?: { code: string; qrPayload: string } | null;
  space?: Space;
  listing?: Record<string, unknown>;
  renter?: {
    id?: string;
    fullName: string | null;
    email?: string | null;
    phoneE164?: string | null;
  };
  vehicle?: { id?: string; registrationNo: string; class?: VehicleClass };
  payments?: Payment[];
}

export interface BookingEvent {
  id: number;
  bookingId: string;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  actorType: string;
  actorId: string | null;
  reason: string | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
}

export interface Payment {
  id: string;
  bookingId: string;
  provider: string;
  providerOrderId: string;
  providerPaymentId: string | null;
  amountPaise: number;
  currency: string;
  status: string;
  method: string | null;
  failureCode: string | null;
  capturedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Payout {
  id: string;
  hostId: string;
  bookingId: string;
  amountPaise: number;
  status: PayoutStatus;
  eligibleAt: string;
  providerRef: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HostEarnings {
  hostId: string;
  totalEarnedPaise: number;
  pendingPaise: number;
  availablePaise: number;
  paidOutPaise: number;
  nextPayoutEligibleAt: string | null;
  nextPayoutAmountPaise: number;
}

export interface Dispute {
  id: string;
  bookingId: string;
  raisedBy: string;
  againstUserId: string;
  category: DisputeCategory;
  description: string;
  evidence: Array<{
    type: 'photo' | 'document' | 'screenshot' | 'chat_log' | 'other';
    url: string;
    description: string;
    uploadedBy: string;
    uploadedAt: string;
  }>;
  status: DisputeStatus;
  resolution: {
    decidedBy: string;
    decision: DisputeDecision;
    reasoning: string;
    refundAmountPaise?: number;
    hostPenaltyPaise?: number;
    decidedAt: string;
  } | null;
  mediatorId: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface AdminOverview {
  users: { total: number };
  listings: { total: number; active: number; pendingReview: number };
  bookings: { total: number; byStatus: Record<string, number> };
  disputes: { open: number };
  revenue: {
    totalCapturedRevenuePaise: number;
    totalHostPayoutsPaise: number;
  };
}

export interface AutocompleteResult {
  placeId: string;
  description: string;
  structuredFormatting: {
    mainText: string;
    secondaryText: string;
  };
  types: string[];
}

export interface PlaceDetails {
  placeId: string;
  name: string;
  formattedAddress: string;
  coordinates: Coordinates;
  types: string[];
}

export interface NormalizedApiError {
  status: number;
  code: string;
  title: string;
  detail: string;
  message: string;
  traceId?: string;
  fields?: Record<string, string[]>;
}

export function extractApiError(error: unknown): NormalizedApiError {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0;
    const data = error.response?.data as
      | {
          title?: string;
          code?: string;
          detail?: string;
          error?: string;
          message?: string;
          traceId?: string;
          fields?: Record<string, string[]>;
        }
      | undefined;

    const detail = data?.detail || data?.error || data?.message || error.message || 'Request failed';
    const title = data?.title || (status >= 500 ? 'Server error' : 'Request failed');
    const code = data?.code || (status === 0 ? 'NETWORK_ERROR' : 'HTTP_ERROR');

    return {
      status,
      code,
      title,
      detail,
      message: detail,
      traceId: data?.traceId,
      fields: data?.fields,
    };
  }

  if (error instanceof Error) {
    return {
      status: 0,
      code: 'CLIENT_ERROR',
      title: 'Error',
      detail: error.message,
      message: error.message,
    };
  }

  return {
    status: 0,
    code: 'UNKNOWN_ERROR',
    title: 'Unknown error',
    detail: 'An unexpected error occurred',
    message: 'An unexpected error occurred',
  };
}

function resolveApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
      ? import.meta.env.VITE_API_URL.trim().replace(/\/+$/, '')
      : '';
  if (!configured) return '/v1';
  return configured.endsWith('/v1') ? configured : `${configured}/v1`;
}

type RetriableRequestConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
  _skipAuthRefresh?: boolean;
};

export const apiClient = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

let refreshPromise: Promise<string> | null = null;

apiClient.interceptors.request.use((config) => {
  const reqConfig = config as RetriableRequestConfig;
  if (!reqConfig._skipAuthRefresh) {
    const token = useAuthStore.getState().accessToken;
    if (token) {
      reqConfig.headers = reqConfig.headers ?? {};
      reqConfig.headers.Authorization = `Bearer ${token}`;
    }
  }
  return reqConfig;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetriableRequestConfig | undefined;
    const status = error.response?.status;
    const url = originalRequest?.url || '';
    const isRefreshCall =
      Boolean(originalRequest?._skipAuthRefresh) || url.includes('/auth/token/refresh');

    if (status !== 401 || !originalRequest || originalRequest._retry || isRefreshCall) {
      return Promise.reject(error);
    }

    const { refreshToken } = useAuthStore.getState();
    if (!refreshToken) {
      useAuthStore.getState().clearAuth();
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      if (!refreshPromise) {
        refreshPromise = apiClient
          .post<AuthResult>(
            '/auth/token/refresh',
            { refreshToken },
            { _skipAuthRefresh: true } as AxiosRequestConfig
          )
          .then((res) => {
            const payload = res.data;
            const currentCaps = useAuthStore.getState().capabilities;
            useAuthStore.getState().setAuth({
              accessToken: payload.accessToken,
              refreshToken: payload.refreshToken,
              user: payload.user,
              capabilities: currentCaps.length > 0 ? currentCaps : undefined,
            });
            return payload.accessToken;
          })
          .catch((refreshError) => {
            useAuthStore.getState().clearAuth();
            throw refreshError;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }

      const freshAccessToken = await refreshPromise;
      originalRequest.headers = originalRequest.headers ?? {};
      originalRequest.headers.Authorization = `Bearer ${freshAccessToken}`;
      return apiClient(originalRequest);
    } catch (refreshErr) {
      return Promise.reject(refreshErr);
    }
  }
);

export const authApi = {
  async requestOtp(input: { phone: string; deviceId?: string }): Promise<{ message: string; devOtp?: string }> {
    const { data } = await apiClient.post('/auth/otp/request', input);
    return data;
  },

  async verifyOtp(input: {
    phone: string;
    code: string;
    deviceId: string;
    deviceName?: string;
  }): Promise<AuthResult> {
    const { data } = await apiClient.post('/auth/otp/verify', input);
    return data;
  },

  async getOAuthConfig(): Promise<{ googleEnabled: boolean; googleClientId: string | null }> {
    const { data } = await apiClient.get('/auth/oauth/config');
    return data;
  },

  async googleSignIn(input: { idToken: string; deviceId: string }): Promise<AuthResult> {
    const { data } = await apiClient.post('/auth/oauth/google', input);
    return data;
  },

  async refreshTokens(input: { refreshToken: string }): Promise<AuthResult> {
    const { data } = await apiClient.post('/auth/token/refresh', input, {
      _skipAuthRefresh: true,
    } as AxiosRequestConfig);
    return data;
  },

  async logout(sessionId: string): Promise<{ message: string }> {
    const { data } = await apiClient.post('/auth/logout', { sessionId });
    return data;
  },

  async getSessions(): Promise<{ items: UserSession[] }> {
    const { data } = await apiClient.get('/auth/sessions');
    return data;
  },

  async revokeSession(sessionId: string): Promise<{ message: string }> {
    const { data } = await apiClient.delete(`/auth/sessions/${sessionId}`);
    return data;
  },

  async getMe(): Promise<AuthUser> {
    const { data } = await apiClient.get('/me');
    return data;
  },

  async updateMe(input: { fullName?: string; email?: string }): Promise<AuthUser> {
    const { data } = await apiClient.patch('/me', input);
    return data;
  },

  async getVerification(): Promise<{
    flags: VerificationFlags;
    capabilities: VerificationSummary;
  }> {
    const { data } = await apiClient.get('/me/verification');
    return data;
  },
};

export interface SearchParams {
  lat: number;
  lng: number;
  radiusM?: number;
  start: string;
  end: string;
  vehicleClass?: VehicleClass;
  maxPricePaise?: number;
  ev?: boolean;
  covered?: boolean;
  cctv?: boolean;
  sort?: 'distance' | 'price';
  limit?: number;
  cursor?: string;
}

export const searchApi = {
  async search(params: SearchParams): Promise<{ items: SearchResultItem[]; nextCursor: string | null }> {
    const { data } = await apiClient.get('/search', { params });
    return data;
  },
};

export interface CreateListingInput {
  title: string;
  description?: string;
  parkingType: ParkingType;
  addressLine: string;
  city: string;
  postalCode?: string;
  entryInstructions?: string;
  timezone?: string;
  allowedVehicleClasses: VehicleClass[];
  maxHeightCm?: number;
  maxWidthCm?: number;
  maxLengthCm?: number;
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
  pricingPolicy?: PricingPolicy;
  hourlyRatePaise?: number;
  dailyRatePaise?: number;
  weeklyRatePaise?: number;
  hostGstApplicable?: boolean;
  location: GeoPoint;
}

export type UpdateListingInput = Partial<CreateListingInput> & {
  status?: 'ACTIVE' | 'PAUSED';
};

export const listingsApi = {
  async getListing(id: string): Promise<Listing> {
    const { data } = await apiClient.get(`/listings/${id}`);
    return data;
  },

  async getMyListings(params?: {
    cursor?: string;
    limit?: number;
  }): Promise<{ items: Listing[]; nextCursor: string | null }> {
    const { data } = await apiClient.get('/listings/my', { params });
    return data;
  },

  async createListing(input: CreateListingInput): Promise<Listing> {
    const { data } = await apiClient.post('/listings', input);
    return data;
  },

  async updateListing(id: string, input: UpdateListingInput): Promise<Listing> {
    const { data } = await apiClient.patch(`/listings/${id}`, input);
    return data;
  },

  async submitForReview(id: string): Promise<Listing> {
    const { data } = await apiClient.post(`/listings/${id}/submit`, {});
    return data;
  },

  async deleteListing(id: string): Promise<{ message: string }> {
    const { data } = await apiClient.delete(`/listings/${id}`);
    return data;
  },

  async getSpaces(listingId: string): Promise<{ items: Space[] }> {
    const { data } = await apiClient.get(`/listings/${listingId}/spaces`);
    return data;
  },

  async createSpace(
    listingId: string,
    input: { label: string; isActive?: boolean }
  ): Promise<Space> {
    const { data } = await apiClient.post(`/listings/${listingId}/spaces`, input);
    return data;
  },

  async updateSpace(
    listingId: string,
    spaceId: string,
    input: { label?: string; isActive?: boolean }
  ): Promise<Space> {
    const { data } = await apiClient.patch(`/listings/${listingId}/spaces/${spaceId}`, input);
    return data;
  },

  async deleteSpace(listingId: string, spaceId: string): Promise<{ message: string }> {
    const { data } = await apiClient.delete(`/listings/${listingId}/spaces/${spaceId}`);
    return data;
  },

  async getPhotos(listingId: string): Promise<{ items: ListingPhoto[] }> {
    const { data } = await apiClient.get(`/listings/${listingId}/photos`);
    return data;
  },

  async requestPhotoUploadUrl(
    listingId: string,
    input: { kind: PhotoKind; contentType?: string }
  ): Promise<{
    uploadUrl: string;
    objectKey: string;
    publicUrl: string;
    mode: 'direct' | 'presigned';
    expiresAt: string;
  }> {
    const { data } = await apiClient.post(`/listings/${listingId}/photos/upload-url`, input);
    return data;
  },

  async uploadPhoto(
    listingId: string,
    input: {
      kind: PhotoKind;
      url?: string;
      dataUrl?: string;
      filename?: string;
      objectKey?: string;
      sortOrder?: number;
    }
  ): Promise<ListingPhoto> {
    const { data } = await apiClient.post(`/listings/${listingId}/photos`, input);
    return data;
  },

  async deletePhoto(listingId: string, photoId: string): Promise<{ message: string }> {
    const { data } = await apiClient.delete(`/listings/${listingId}/photos/${photoId}`);
    return data;
  },

  async uploadDocument(
    listingId: string,
    input: { kind: string; objectKey: string }
  ): Promise<unknown> {
    const { data } = await apiClient.post(`/listings/${listingId}/documents`, input);
    return data;
  },

  async getAvailabilityRules(listingId: string): Promise<{ items: AvailabilityRule[] }> {
    const { data } = await apiClient.get(`/listings/${listingId}/availability/rules`);
    return data;
  },

  async createAvailabilityRule(
    listingId: string,
    input: { weekday: number; startMin: number; endMin: number }
  ): Promise<AvailabilityRule> {
    const { data } = await apiClient.post(`/listings/${listingId}/availability/rules`, input);
    return data;
  },

  async deleteAvailabilityRule(listingId: string, ruleId: string): Promise<{ message: string }> {
    const { data } = await apiClient.delete(`/listings/${listingId}/availability/rules/${ruleId}`);
    return data;
  },

  async getAvailabilityExceptions(
    listingId: string
  ): Promise<{ items: AvailabilityException[] }> {
    const { data } = await apiClient.get(`/listings/${listingId}/availability/exceptions`);
    return data;
  },

  async createAvailabilityException(
    listingId: string,
    input: { kind: 'ADD' | 'BLOCK'; periodStart: string; periodEnd: string; reason?: string }
  ): Promise<AvailabilityException> {
    const { data } = await apiClient.post(`/listings/${listingId}/availability/exceptions`, input);
    return data;
  },

  async deleteAvailabilityException(
    listingId: string,
    exceptionId: string
  ): Promise<{ message: string }> {
    const { data } = await apiClient.delete(
      `/listings/${listingId}/availability/exceptions/${exceptionId}`
    );
    return data;
  },
};

export const availabilityApi = {
  async getAvailability(
    listingId: string,
    params: { start: string; end: string }
  ): Promise<{ windows: FreeWindow[] }> {
    const { data } = await apiClient.get(`/availability/${listingId}`, { params });
    return data;
  },

  async getCalendar(
    listingId: string,
    params: { from: string; to: string }
  ): Promise<{
    windows: FreeWindow[];
    bookings: Array<{
      id: string;
      code: string;
      spaceLabel: string;
      startAt: string;
      endAt: string;
      status: BookingStatus;
      renterName: string;
      vehicleRegNo: string;
    }>;
    exceptions: AvailabilityException[];
  }> {
    const { data } = await apiClient.get(`/availability/${listingId}/calendar`, { params });
    return data;
  },
};

export const pricingApi = {
  async getQuote(input: {
    listingId: string;
    startAt: string;
    endAt: string;
    vehicleClass: VehicleClass;
  }): Promise<PricingQuote> {
    const { data } = await apiClient.post('/pricing/quote', input);
    return data;
  },

  async previewRefund(input: {
    bookingId: string;
    cancellationTime?: string;
  }): Promise<RefundPreview> {
    const { data } = await apiClient.post('/pricing/refund-preview', input);
    return data;
  },
};

export const bookingsApi = {
  async createBooking(input: {
    listingId: string;
    vehicleId: string;
    startAt: string;
    endAt: string;
    idempotencyKey: string;
  }): Promise<{ booking: Booking; quoteId: string }> {
    const { data } = await apiClient.post('/bookings', input);
    return data;
  },

  async getMyBookings(params?: {
    cursor?: string;
    limit?: number;
  }): Promise<{ items: Booking[] }> {
    const { data } = await apiClient.get('/bookings', { params });
    return data;
  },

  async getHostBookings(params?: {
    cursor?: string;
    limit?: number;
  }): Promise<{ items: Booking[] }> {
    const { data } = await apiClient.get('/bookings/host', { params });
    return data;
  },

  async getBooking(id: string): Promise<Booking> {
    const { data } = await apiClient.get(`/bookings/${id}`);
    return data;
  },

  async getBookingEvents(id: string): Promise<{ items: BookingEvent[] }> {
    const { data } = await apiClient.get(`/bookings/${id}/events`);
    return data;
  },

  async cancelBooking(id: string, input?: { reason?: string }): Promise<Booking> {
    const { data } = await apiClient.post(`/bookings/${id}/cancel`, input ?? {});
    return data;
  },

  async getIntegrityAudit(): Promise<{
    conflicts: Array<{ booking1: string; booking2: string }>;
    clean: boolean;
  }> {
    const { data } = await apiClient.get('/bookings/integrity-audit');
    return data;
  },
};

export const paymentsApi = {
  async createOrder(input: {
    bookingId: string;
    amountPaise?: number;
    currency?: string;
    useGateway?: boolean;
  }): Promise<{
    orderId: string;
    paymentId?: string;
    keyId: string;
    amount: number;
    currency: string;
  }> {
    const { data } = await apiClient.post('/payments/order', input);
    return data;
  },

  async verifyCheckout(input: {
    bookingId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }): Promise<{
    payment: Payment;
    booking: Booking;
    outcome: 'captured' | 'failed' | 'refunded';
    refunded: boolean;
    refund?: unknown;
  }> {
    const { data } = await apiClient.post('/payments/verify', input);
    return data;
  },

  async demoConfirm(input: {
    bookingId: string;
    paymentId?: string;
    outcome?: 'captured' | 'failed';
  }): Promise<{
    payment: Payment;
    booking: Booking;
    outcome: 'captured' | 'failed' | 'refunded';
    refunded: boolean;
    refund?: unknown;
  }> {
    const { data } = await apiClient.post('/payments/demo-confirm', input);
    return data;
  },

  async initiateRefund(input: {
    bookingId: string;
    paymentId: string;
    amountPaise: number;
    reason: string;
    type: 'CANCELLATION' | 'AUTO_LATE_PAYMENT' | 'ADMIN';
  }): Promise<unknown> {
    const { data } = await apiClient.post('/payments/refund', input);
    return data;
  },

  async reconcileStaleOrders(): Promise<{ reconciled: number; errors: number }> {
    const { data } = await apiClient.post('/payments/reconcile', {});
    return data;
  },
};

export const payoutsApi = {
  async addBankAccount(input: {
    name: string;
    ifsc: string;
    accountNumber: string;
  }): Promise<{ fundAccountId: string; payoutStatus: string }> {
    const { data } = await apiClient.post('/payouts/bank-account', input);
    return data;
  },

  async getEarnings(): Promise<HostEarnings> {
    const { data } = await apiClient.get('/payouts/earnings');
    return data;
  },

  async getPayouts(params?: {
    status?: PayoutStatus;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: Payout[]; nextCursor: string | null }> {
    const { data } = await apiClient.get('/payouts', { params });
    return data;
  },

  async getPayout(id: string): Promise<Payout> {
    const { data } = await apiClient.get(`/payouts/${id}`);
    return data;
  },

  async adminSchedule(): Promise<{ scheduled: number; failed: number }> {
    const { data } = await apiClient.post('/payouts/admin/schedule', {});
    return data;
  },

  async adminProcessBatch(): Promise<{ processed: number; failed: number }> {
    const { data } = await apiClient.post('/payouts/admin/process-batch', {});
    return data;
  },
};

export const disputesApi = {
  async raiseDispute(input: {
    bookingId: string;
    category: DisputeCategory;
    description: string;
    evidence?: Array<{
      type: 'photo' | 'document' | 'screenshot' | 'chat_log' | 'other';
      url: string;
      description: string;
    }>;
  }): Promise<Dispute> {
    const { data } = await apiClient.post('/disputes', input);
    return data;
  },

  async getMyDisputes(params?: {
    status?: DisputeStatus;
    category?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: Dispute[]; nextCursor: string | null }> {
    const { data } = await apiClient.get('/disputes', { params });
    return data;
  },

  async getDispute(id: string): Promise<Dispute> {
    const { data } = await apiClient.get(`/disputes/${id}`);
    return data;
  },

  async addEvidence(
    id: string,
    input: {
      type: 'photo' | 'document' | 'screenshot' | 'chat_log' | 'other';
      url: string;
      description: string;
    }
  ): Promise<unknown> {
    const { data } = await apiClient.post(`/disputes/${id}/evidence`, input);
    return data;
  },

  async adminListDisputes(params?: {
    status?: DisputeStatus;
    category?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: Dispute[]; nextCursor: string | null }> {
    const { data } = await apiClient.get('/disputes/admin', { params });
    return data;
  },

  async adminGetSummary(params?: { status?: string; category?: string }): Promise<{
    total: number;
    open: number;
    underReview: number;
    resolved: number;
    avgResolutionTimeHours: number;
    byCategory: Record<string, number>;
  }> {
    const { data } = await apiClient.get('/disputes/admin/summary', { params });
    return data;
  },

  async adminAssignDispute(id: string): Promise<Dispute> {
    const { data } = await apiClient.post(`/disputes/admin/${id}/assign`, {});
    return data;
  },

  async adminResolveDispute(
    id: string,
    input: {
      decision: DisputeDecision;
      reasoning: string;
      refundAmountPaise?: number;
      hostPenaltyPaise?: number;
    }
  ): Promise<Dispute> {
    const { data } = await apiClient.post(`/disputes/admin/${id}/resolve`, input);
    return data;
  },
};

export const vehiclesApi = {
  async list(): Promise<{ items: Vehicle[] }> {
    const { data } = await apiClient.get('/me/vehicles');
    return data;
  },

  async create(input: {
    registrationNo: string;
    class: VehicleClass;
    heightCm?: number;
    widthCm?: number;
    lengthCm?: number;
  }): Promise<Vehicle> {
    const { data } = await apiClient.post('/me/vehicles', input);
    return data;
  },

  async update(
    id: string,
    input: {
      class?: VehicleClass;
      heightCm?: number;
      widthCm?: number;
      lengthCm?: number;
    }
  ): Promise<Vehicle> {
    const { data } = await apiClient.patch(`/me/vehicles/${id}`, input);
    return data;
  },

  async remove(id: string): Promise<{ message: string }> {
    const { data } = await apiClient.delete(`/me/vehicles/${id}`);
    return data;
  },
};

export const verificationApi = {
  async getStatus(): Promise<{
    allowDemoVerification: boolean;
    phoneVerified: boolean;
    emailVerified: boolean;
    vehicleAdded: boolean;
    kycStatus: string;
    kycVerified: boolean;
    payoutVerified: boolean;
    capabilities: VerificationSummary;
  }> {
    const { data } = await apiClient.get('/verification/status');
    return data;
  },

  async mockVerifyPhone(input: { phone: string }): Promise<{
    verified: boolean;
    user: AuthUser;
    capabilities: VerificationSummary;
  }> {
    const { data } = await apiClient.post('/verification/phone/mock', input);
    return data;
  },

  async mockVerifyEmail(input?: { email?: string }): Promise<{
    verified: boolean;
    user: AuthUser;
    capabilities: VerificationSummary;
  }> {
    const { data } = await apiClient.post('/verification/email/mock', input ?? {});
    return data;
  },

  async mockVerifyKyc(input?: { providerRef?: string }): Promise<{
    verified: boolean;
    kycStatus: string;
    user: AuthUser;
    capabilities: VerificationSummary;
  }> {
    const { data } = await apiClient.post('/verification/kyc/mock', input ?? {});
    return data;
  },

  async mockVerifyVehicle(vehicleId: string): Promise<{
    verified: boolean;
    vehicle: Vehicle;
    capabilities: VerificationSummary;
  }> {
    const { data } = await apiClient.post(`/verification/vehicles/${vehicleId}/mock`, {});
    return data;
  },
};

export interface AdminListingItem {
  id: string;
  hostId: string;
  title: string;
  description: string | null;
  parkingType: ParkingType;
  status: ListingStatus;
  addressLine: string;
  city: string;
  postalCode: string | null;
  pricingPolicy: PricingPolicy;
  hourlyRatePaise: number | null;
  dailyRatePaise: number | null;
  weeklyRatePaise: number | null;
  createdAt: string;
  updatedAt: string;
  spaces: Array<{ id: string; label: string; isActive: boolean }>;
  photos: Array<{ id: string; kind: PhotoKind; objectKey: string; url: string; status: string; sortOrder: number }>;
  documents: Array<{ id: string; kind: string; objectKey: string; reviewStatus: string }>;
  bookingCount: number;
  host: {
    id: string;
    fullName: string | null;
    phoneE164: string | null;
    email: string | null;
    kycStatus: string;
    payoutStatus: string;
    reliabilityScore: number;
  } | null;
}

export interface AdminUserItem {
  id: string;
  phoneE164: string | null;
  email: string | null;
  fullName: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  kycStatus: string;
  status: string;
  payoutStatus: string;
  gstRegistered: boolean;
  reliabilityScore: number;
  counts: { bookings: number; listings: number; vehicles: number };
  createdAt: string;
  updatedAt: string;
}

export const adminApi = {
  async getOverview(): Promise<AdminOverview> {
    const { data } = await apiClient.get('/admin/overview');
    return data;
  },

  async listListings(params?: {
    status?: ListingStatus;
    city?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: AdminListingItem[]; nextCursor: string | null }> {
    const { data } = await apiClient.get('/admin/listings', { params });
    return data;
  },

  async reviewListing(
    id: string,
    input: { decision: 'APPROVE' | 'REJECT'; reason?: string }
  ): Promise<Listing> {
    const { data } = await apiClient.post(`/admin/listings/${id}/review`, input);
    return data;
  },

  async listUsers(params?: {
    status?: string;
    kycStatus?: string;
    search?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: AdminUserItem[]; nextCursor: string | null }> {
    const { data } = await apiClient.get('/admin/users', { params });
    return data;
  },
};

export interface DrivingRoute {
  distanceM: number;
  durationSec: number;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  provider: 'osrm' | 'haversine' | 'google';
}

export const mapsApi = {
  async geocode(address: string): Promise<Coordinates> {
    const { data } = await apiClient.get('/maps/geocode', { params: { address } });
    return data;
  },

  async reverseGeocode(lat: number, lng: number): Promise<{ address: string; coordinates: Coordinates }> {
    const { data } = await apiClient.get('/maps/reverse', { params: { lat, lng } });
    return data;
  },

  async autocomplete(
    input: string,
    sessionToken?: string
  ): Promise<{ predictions: AutocompleteResult[] }> {
    const { data } = await apiClient.get('/maps/autocomplete', {
      params: { input, ...(sessionToken ? { sessionToken } : {}) },
    });
    return data;
  },

  async getPlaceDetails(placeId: string): Promise<PlaceDetails> {
    const { data } = await apiClient.get('/maps/place-details', { params: { placeId } });
    return data;
  },

  async getRoute(origin: Coordinates, destination: Coordinates): Promise<DrivingRoute> {
    const { data } = await apiClient.get('/maps/route', {
      params: {
        fromLat: origin.lat,
        fromLng: origin.lng,
        toLat: destination.lat,
        toLng: destination.lng,
      },
    });
    return data;
  },
};
