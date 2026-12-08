import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Calendar,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  Info,
  KeyRound,
  Lock,
  Plus,
  Ruler,
  Shield,
  ShieldCheck,
  Sparkles,
  Umbrella,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  authApi,
  availabilityApi,
  bookingsApi,
  extractApiError,
  listingsApi,
  pricingApi,
  vehiclesApi,
  type AvailabilityRule,
  type Vehicle,
  type VehicleClass,
} from '../services/api';
import {
  extractCoordinates,
  formatRatePill,
  fromLocalDateTimeInputValue,
  getDefaultBookingWindow,
  isQuarterHourAligned,
  PARKING_TYPE_LABELS,
  resolveMediaUrl,
  snapEndToQuarterHour,
  toLocalDateTimeInputValue,
  VEHICLE_CLASS_LABELS,
} from '../utils/driverUtils';
import { cn, formatDuration } from '../utils/format';
import { useAuthStore } from '../stores/authStore';
import { ParkingMap } from '../components/map/ParkingMap';
import { PriceBreakdownList } from '../components/driver/PriceBreakdownList';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
  Spinner,
} from '../components/ui/Primitives';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatMinuteOfDay(min: number): string {
  const clamped = Math.max(0, Math.min(1440, min));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function summarizeAvailabilityRules(rules: AvailabilityRule[] | undefined): Array<{
  day: string;
  window: string;
}> {
  if (!rules || rules.length === 0) return [];
  const byDay = new Map<number, AvailabilityRule[]>();
  for (const r of rules) {
    const arr = byDay.get(r.weekday) ?? [];
    arr.push(r);
    byDay.set(r.weekday, arr);
  }

  return [1, 2, 3, 4, 5, 6, 0].map((weekday) => {
    const dayRules = (byDay.get(weekday) ?? []).sort((a, b) => a.startMin - b.startMin);
    if (dayRules.length === 0) {
      return { day: WEEKDAYS[weekday]!, window: 'Closed' };
    }
    const text = dayRules
      .map((r) =>
        r.startMin === 0 && r.endMin === 1440
          ? '24 hours'
          : `${formatMinuteOfDay(r.startMin)} – ${formatMinuteOfDay(r.endMin)}`
      )
      .join(', ');
    return { day: WEEKDAYS[weekday]!, window: text };
  });
}

function getVehicleCompatibilityError(
  vehicle: Vehicle | null,
  listing: {
    allowedVehicleClasses: VehicleClass[];
    maxHeightCm: number | null;
    maxWidthCm: number | null;
    maxLengthCm: number | null;
  }
): string | null {
  if (!vehicle) return null;
  if (!listing.allowedVehicleClasses.includes(vehicle.class)) {
    return `${VEHICLE_CLASS_LABELS[vehicle.class]} is not permitted at this parking bay.`;
  }
  if (listing.maxHeightCm && vehicle.heightCm && vehicle.heightCm > listing.maxHeightCm) {
    return `Vehicle height (${vehicle.heightCm} cm) exceeds bay clearance (${listing.maxHeightCm} cm).`;
  }
  if (listing.maxWidthCm && vehicle.widthCm && vehicle.widthCm > listing.maxWidthCm) {
    return `Vehicle width (${vehicle.widthCm} cm) exceeds bay limit (${listing.maxWidthCm} cm).`;
  }
  if (listing.maxLengthCm && vehicle.lengthCm && vehicle.lengthCm > listing.maxLengthCm) {
    return `Vehicle length (${vehicle.lengthCm} cm) exceeds bay limit (${listing.maxLengthCm} cm).`;
  }
  return null;
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `bk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ListingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const verification = useAuthStore((s) => s.verification);
  const setCapabilities = useAuthStore((s) => s.setCapabilities);
  const isAuthenticated = Boolean(accessToken && user);

  const fallbackWindow = useMemo(() => getDefaultBookingWindow(), []);
  const initialStartIso = useMemo(() => {
    const param = searchParams.get('start');
    if (param && !Number.isNaN(new Date(param).getTime())) return param;
    return fallbackWindow.startIso;
  }, [searchParams, fallbackWindow.startIso]);

  const initialEndIso = useMemo(() => {
    const param = searchParams.get('end');
    if (param && !Number.isNaN(new Date(param).getTime())) return param;
    return fallbackWindow.endIso;
  }, [searchParams, fallbackWindow.endIso]);

  const [startLocal, setStartLocal] = useState(() =>
    toLocalDateTimeInputValue(initialStartIso)
  );
  const [endLocal, setEndLocal] = useState(() => toLocalDateTimeInputValue(initialEndIso));

  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [brokenPhotoIds, setBrokenPhotoIds] = useState<Record<string, boolean>>({});
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [guestVehicleClass, setGuestVehicleClass] = useState<VehicleClass>(
    (searchParams.get('vehicleClass') as VehicleClass) || 'HATCHBACK'
  );
  const [showAddVehicleModal, setShowAddVehicleModal] = useState(false);

  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const startIso = useMemo(() => fromLocalDateTimeInputValue(startLocal), [startLocal]);
  const endIso = useMemo(() => fromLocalDateTimeInputValue(endLocal), [endLocal]);

  const listingQuery = useQuery({
    queryKey: ['listing-detail', id],
    enabled: Boolean(id),
    queryFn: () => listingsApi.getListing(id!),
  });

  const listing = listingQuery.data;

  useEffect(() => {
    if (!listing || listing.allowedVehicleClasses.length === 0) return;
    if (!listing.allowedVehicleClasses.includes(guestVehicleClass)) {
      setGuestVehicleClass(listing.allowedVehicleClasses[0]!);
    }
  }, [listing, guestVehicleClass]);

  const vehiclesQuery = useQuery({
    queryKey: ['my-vehicles', user?.id],
    enabled: isAuthenticated,
    queryFn: () => vehiclesApi.list(),
  });

  const vehicles = useMemo(
    () => (vehiclesQuery.data?.items ?? []).filter((v) => !v.deletedAt),
    [vehiclesQuery.data]
  );

  useEffect(() => {
    if (vehicles.length === 0) {
      setSelectedVehicleId('');
      return;
    }
    if (selectedVehicleId && vehicles.some((v) => v.id === selectedVehicleId)) {
      return;
    }
    const compatible = listing
      ? vehicles.find((v) => getVehicleCompatibilityError(v, listing) === null)
      : vehicles[0];
    setSelectedVehicleId((compatible ?? vehicles[0]!).id);
  }, [vehicles, listing, selectedVehicleId]);

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) ?? null,
    [vehicles, selectedVehicleId]
  );

  const effectiveVehicleClass: VehicleClass = selectedVehicle?.class ?? guestVehicleClass;

  const durationValid = useMemo(() => {
    if (!startIso || !endIso) return false;
    return new Date(endIso).getTime() > new Date(startIso).getTime();
  }, [startIso, endIso]);

  const quarterAligned = useMemo(() => {
    if (!startIso || !endIso) return false;
    return isQuarterHourAligned(startIso, endIso);
  }, [startIso, endIso]);

  const availabilityQuery = useQuery({
    queryKey: ['listing-availability', id, startIso, endIso],
    enabled: Boolean(id && startIso && endIso && durationValid),
    queryFn: () =>
      availabilityApi.getAvailability(id!, {
        start: startIso!,
        end: endIso!,
      }),
  });

  const matchingWindow = useMemo(() => {
    const windows = availabilityQuery.data?.windows ?? [];
    if (!startIso || !endIso) return null;
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();
    return (
      windows.find(
        (w) =>
          w.freeSpaces > 0 &&
          new Date(w.start).getTime() <= startMs &&
          new Date(w.end).getTime() >= endMs
      ) ?? null
    );
  }, [availabilityQuery.data, startIso, endIso]);

  const quoteQuery = useQuery({
    queryKey: ['pricing-quote', id, startIso, endIso, effectiveVehicleClass],
    enabled: Boolean(id && listing && startIso && endIso && durationValid),
    retry: false,
    queryFn: () =>
      pricingApi.getQuote({
        listingId: id!,
        startAt: startIso!,
        endAt: endIso!,
        vehicleClass: effectiveVehicleClass,
      }),
  });

  const vehicleCompatibilityError = useMemo(() => {
    if (!listing || !selectedVehicle) return null;
    return getVehicleCompatibilityError(selectedVehicle, listing);
  }, [listing, selectedVehicle]);

  const handleDurationPreset = (hours: number) => {
    if (!startIso) return;
    const startMs = new Date(startIso).getTime();
    const nextEnd = new Date(startMs + hours * 60 * 60 * 1000);
    setEndLocal(toLocalDateTimeInputValue(nextEnd));
  };

  const handleSnapQuarterHour = () => {
    if (!startIso || !endIso) return;
    const snapped = snapEndToQuarterHour(startIso, endIso, listing?.minDurationMin ?? 60);
    setEndLocal(toLocalDateTimeInputValue(snapped));
  };

  const handleReserve = async () => {
    if (!listing || !selectedVehicle || !startIso || !endIso) return;
    setBookingError(null);

    const signature = `${listing.id}|${selectedVehicle.id}|${startIso}|${endIso}`;
    if (!idempotencyRef.current || idempotencyRef.current.signature !== signature) {
      idempotencyRef.current = { signature, key: makeIdempotencyKey() };
    }

    setBookingLoading(true);
    try {
      const res = await bookingsApi.createBooking({
        listingId: listing.id,
        vehicleId: selectedVehicle.id,
        startAt: startIso,
        endAt: endIso,
        idempotencyKey: idempotencyRef.current.key,
      });
      navigate(`/bookings/${res.booking.id}`);
    } catch (err) {
      setBookingError(extractApiError(err).message);
    } finally {
      setBookingLoading(false);
    }
  };

  if (listingQuery.isLoading) {
    return (
      <div className="mx-auto flex max-w-6xl items-center justify-center px-4 py-20">
        <div className="flex items-center gap-3 text-sm text-[#9BA7B4]">
          <Spinner />
          <span>Loading parking bay details...</span>
        </div>
      </div>
    );
  }

  if (listingQuery.isError || !listing) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <AlertBanner
          tone="error"
          title="Unable to load parking bay"
          action={
            <Link to="/explore">
              <Button size="sm" variant="secondary">
                Back to Explore
              </Button>
            </Link>
          }
        >
          {listingQuery.error
            ? extractApiError(listingQuery.error).message
            : 'This parking listing could not be found.'}
        </AlertBanner>
      </div>
    );
  }

  const photos = listing.photos ?? [];
  const activePhoto = photos[activePhotoIndex] ?? photos[0];
  const exactCoords = extractCoordinates(listing.location);
  const publicCoords = extractCoordinates(listing.publicLocation) ?? {
    lat: 12.9716,
    lng: 77.5946,
  };
  const mapCenter = exactCoords ?? publicCoords;
  const scheduleRows = summarizeAvailabilityRules(listing.availabilityRules);
  const typeLabel = PARKING_TYPE_LABELS[listing.parkingType] ?? listing.parkingType;

  const canAttemptBooking = Boolean(
    isAuthenticated &&
      verification?.canBook &&
      selectedVehicle &&
      selectedVehicle.verifiedAt &&
      !vehicleCompatibilityError &&
      durationValid &&
      quarterAligned &&
      matchingWindow &&
      quoteQuery.data &&
      listing.status === 'ACTIVE'
  );

  const amenityList = [
    { enabled: listing.isIndoor || listing.parkingType !== 'OPEN', label: 'Covered / Sheltered', icon: Umbrella },
    { enabled: listing.hasEvCharging, label: 'EV Charging', icon: Zap },
    { enabled: listing.hasCctv, label: '24/7 CCTV', icon: Camera },
    { enabled: listing.hasGuard, label: 'Security Guard', icon: Shield },
    { enabled: listing.hasGate, label: 'Gated Access', icon: KeyRound },
    { enabled: listing.hasLighting, label: 'Night Lighting', icon: Sparkles },
    { enabled: listing.isAccessible, label: 'Accessible Bay', icon: CheckCircle2 },
  ].filter((a) => a.enabled);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex items-center justify-between">
        <Link
          to="/explore"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9BA7B4] hover:text-[#F4F6F8]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Explore</span>
        </Link>
        <Badge variant={listing.status === 'ACTIVE' ? 'emerald' : 'amber'}>
          {listing.status}
        </Badge>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_0.9fr] lg:items-start">
        <div className="space-y-5">
          <Card className="overflow-hidden">
            <div className="relative aspect-[16/9] w-full bg-[#0D1012]">
              {activePhoto && !brokenPhotoIds[activePhoto.id] ? (
                <img
                  src={resolveMediaUrl(activePhoto.url ?? activePhoto.objectKey)}
                  alt={`${listing.title} (${activePhoto.kind})`}
                  onError={() =>
                    setBrokenPhotoIds((prev) => ({ ...prev, [activePhoto.id]: true }))
                  }
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#667380]">
                  <Car className="h-10 w-10 text-[#E59A24]/70" />
                  <span className="text-xs">{typeLabel} Parking Bay</span>
                </div>
              )}
              {activePhoto ? (
                <span className="absolute left-3 top-3 rounded-md border border-[#263038] bg-[#0D1012]/85 px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-[#F4F6F8] backdrop-blur">
                  {activePhoto.kind}
                </span>
              ) : null}
              <span className="absolute right-3 top-3 rounded-md border border-[#263038] bg-[#0D1012]/85 px-2.5 py-1 font-mono text-xs font-bold text-[#E59A24] backdrop-blur">
                {formatRatePill(listing)}
              </span>
            </div>

            {photos.length > 1 ? (
              <div className="flex gap-2 overflow-x-auto border-t border-[#263038] bg-[#0D1012] p-3">
                {photos.map((photo, idx) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => setActivePhotoIndex(idx)}
                    className={cn(
                      'relative h-16 w-24 shrink-0 overflow-hidden rounded-lg border transition-all',
                      idx === activePhotoIndex
                        ? 'border-[#E59A24] ring-1 ring-[#E59A24]'
                        : 'border-[#263038] opacity-70 hover:opacity-100'
                    )}
                  >
                    {!brokenPhotoIds[photo.id] ? (
                      <img
                        src={resolveMediaUrl(photo.url ?? photo.objectKey)}
                        alt={photo.kind}
                        onError={() =>
                          setBrokenPhotoIds((prev) => ({ ...prev, [photo.id]: true }))
                        }
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[#14191D] text-[10px] text-[#667380]">
                        {photo.kind}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            ) : null}
          </Card>

          <Card>
            <CardContent className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="amber">{typeLabel}</Badge>
                    <Badge variant="neutral">{listing.city}</Badge>
                    {listing.host?.propertyBadge ? (
                      <Badge variant="emerald">
                        <ShieldCheck className="h-3 w-3" />
                        Verified Host
                      </Badge>
                    ) : null}
                  </div>
                  <h1 className="mt-2.5 text-xl font-bold tracking-tight text-[#F4F6F8] sm:text-2xl">
                    {listing.title}
                  </h1>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[#9BA7B4]">
                    {exactCoords ? (
                      <span>{listing.addressLine}, {listing.city}</span>
                    ) : (
                      <>
                        <Lock className="h-3 w-3 text-[#E59A24]" />
                        <span>
                          {listing.city} • Exact street address &amp; gate code unlock after payment confirmation
                        </span>
                      </>
                    )}
                  </p>
                </div>

                {listing.host ? (
                  <div className="rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2 text-right">
                    <div className="flex items-center justify-end gap-1.5 text-xs font-medium text-[#F4F6F8]">
                      <UserCheck className="h-3.5 w-3.5 text-[#22A06B]" />
                      <span>{listing.host.fullName || 'ParkShare Host'}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#9BA7B4]">
                      Reliability {Math.round(listing.host.reliabilityScore * 100)}%
                    </div>
                  </div>
                ) : null}
              </div>

              {listing.description ? (
                <p className="text-sm leading-relaxed text-[#9BA7B4]">{listing.description}</p>
              ) : null}

              <div className="flex flex-wrap gap-2 pt-1">
                {amenityList.map((amenity) => {
                  const Icon = amenity.icon;
                  return (
                    <span
                      key={amenity.label}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#263038] bg-[#1B2228] px-2.5 py-1 text-xs font-medium text-[#F4F6F8]"
                    >
                      <Icon className="h-3.5 w-3.5 text-[#E59A24]" />
                      <span>{amenity.label}</span>
                    </span>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Ruler className="h-4 w-4 text-[#E59A24]" />
                <span>Physical Clearance &amp; Booking Rules</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-[#9BA7B4]">
                  Allowed Vehicle Classes
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {listing.allowedVehicleClasses.map((vc) => (
                    <Badge key={vc} variant="neutral">
                      {VEHICLE_CLASS_LABELS[vc] ?? vc}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <DimensionTile label="Max Height" value={listing.maxHeightCm ? `${listing.maxHeightCm} cm` : 'Open'} />
                <DimensionTile label="Max Width" value={listing.maxWidthCm ? `${listing.maxWidthCm} cm` : 'Standard'} />
                <DimensionTile label="Max Length" value={listing.maxLengthCm ? `${listing.maxLengthCm} cm` : 'Standard'} />
              </div>

              <div className="grid grid-cols-3 gap-2.5 border-t border-[#263038] pt-3 text-xs">
                <div>
                  <div className="text-[#667380]">Min Stay</div>
                  <div className="mt-0.5 font-mono font-semibold text-[#F4F6F8]">
                    {listing.minDurationMin} min
                  </div>
                </div>
                <div>
                  <div className="text-[#667380]">Turnaround Buffer</div>
                  <div className="mt-0.5 font-mono font-semibold text-[#F4F6F8]">
                    {listing.bufferMin} min
                  </div>
                </div>
                <div>
                  <div className="text-[#667380]">Advance Notice</div>
                  <div className="mt-0.5 font-mono font-semibold text-[#F4F6F8]">
                    {listing.minNoticeMin} min
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-5 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Calendar className="h-4 w-4 text-[#E59A24]" />
                  <span>Weekly Access Hours</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {scheduleRows.length > 0 ? (
                  scheduleRows.map((row) => (
                    <div key={row.day} className="flex items-center justify-between py-0.5">
                      <span className="text-[#9BA7B4]">{row.day}</span>
                      <span
                        className={cn(
                          'font-mono tabular-nums',
                          row.window === 'Closed' ? 'text-[#667380]' : 'text-[#F4F6F8]'
                        )}
                      >
                        {row.window}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-[#9BA7B4]">Schedule configured per booking window.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Info className="h-4 w-4 text-[#22A06B]" />
                  <span>Cancellation Policy</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs leading-relaxed text-[#9BA7B4]">
                <p className="font-medium text-[#F4F6F8]">
                  100% refundable up to 24 hours before check-in.
                </p>
                <p>
                  Includes base parking fee, platform service fee, and GST when cancelled at least
                  24h before your start time. Refunds are automatically previewed before you cancel.
                </p>
                <p className="text-[11px] text-[#667380]">
                  Unpaid holds expire automatically without charge.
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm">
                  {exactCoords ? 'Exact Bay Location' : 'Approximate Parking Zone (~150m)'}
                </CardTitle>
                <p className="mt-0.5 text-xs text-[#9BA7B4]">
                  {exactCoords
                    ? 'Exact coordinates unlocked for your confirmed access.'
                    : 'Shown as a privacy-fuzzed 150m zone until payment confirmation.'}
                </p>
              </div>
              <Badge variant={exactCoords ? 'emerald' : 'amber'}>
                {exactCoords ? 'Exact Pin' : 'Privacy Zone'}
              </Badge>
            </CardHeader>
            <CardContent className="p-3">
              <ParkingMap
                center={mapCenter}
                zoom={15}
                fuzzyCircle={exactCoords ? null : { lat: publicCoords.lat, lng: publicCoords.lng, radiusMeters: 150 }}
                exactPin={
                  exactCoords
                    ? {
                        lat: exactCoords.lat,
                        lng: exactCoords.lng,
                        label: listing.title,
                        subtitle: listing.addressLine,
                      }
                    : null
                }
                className="h-64"
              />
            </CardContent>
          </Card>
        </div>

        <div className="lg:sticky lg:top-20">
          <Card className="shadow-panel">
            <CardHeader className="flex items-center justify-between">
              <div>
                <CardTitle>Reserve &amp; Hold Bay</CardTitle>
                <p className="mt-0.5 text-xs text-[#9BA7B4]">
                  10-minute checkout hold • Instant bay assignment
                </p>
              </div>
              {availabilityQuery.isFetching ? (
                <Spinner className="h-4 w-4" />
              ) : matchingWindow ? (
                <Badge variant="emerald" className="font-mono tabular-nums">
                  {matchingWindow.freeSpaces} free
                </Badge>
              ) : durationValid ? (
                <Badge variant="crimson">Full</Badge>
              ) : null}
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="grid gap-3">
                <Field label="Check-in Time" htmlFor="booking-start">
                  <Input
                    id="booking-start"
                    type="datetime-local"
                    step={900}
                    value={startLocal}
                    onChange={(e) => setStartLocal(e.target.value)}
                    className="font-mono text-xs"
                  />
                </Field>
                <Field label="Check-out Time" htmlFor="booking-end">
                  <Input
                    id="booking-end"
                    type="datetime-local"
                    step={900}
                    value={endLocal}
                    onChange={(e) => setEndLocal(e.target.value)}
                    className="font-mono text-xs"
                  />
                </Field>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {[2, 4, 8, 24].map((hrs) => (
                      <button
                        key={hrs}
                        type="button"
                        onClick={() => handleDurationPreset(hrs)}
                        className="rounded-md border border-[#263038] bg-[#0D1012] px-2 py-1 font-mono text-[11px] text-[#9BA7B4] hover:border-[#E59A24]/60 hover:text-[#F4F6F8]"
                      >
                        +{hrs}h
                      </button>
                    ))}
                  </div>
                  {startIso && endIso && durationValid ? (
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-[#9BA7B4]">
                      <Clock className="h-3 w-3 text-[#E59A24]" />
                      {formatDuration(startIso, endIso)}
                    </span>
                  ) : null}
                </div>
              </div>

              {!durationValid ? (
                <AlertBanner tone="error">
                  Check-out time must be later than check-in time.
                </AlertBanner>
              ) : !quarterAligned ? (
                <AlertBanner
                  tone="warning"
                  action={
                    <Button size="sm" variant="secondary" onClick={handleSnapQuarterHour}>
                      Snap 15m
                    </Button>
                  }
                >
                  Booking duration must be aligned to 15-minute intervals.
                </AlertBanner>
              ) : null}

              {isAuthenticated ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="vehicle-select"
                      className="text-xs font-medium uppercase tracking-wider text-[#9BA7B4]"
                    >
                      Your Vehicle
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAddVehicleModal(true)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#E59A24] hover:text-[#F0AD3E]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Vehicle</span>
                    </button>
                  </div>

                  {vehiclesQuery.isLoading ? (
                    <div className="flex items-center gap-2 rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2.5 text-xs text-[#9BA7B4]">
                      <Spinner className="h-3.5 w-3.5" />
                      <span>Loading vehicles...</span>
                    </div>
                  ) : vehicles.length === 0 ? (
                    <AlertBanner
                      tone="warning"
                      title="No vehicle in your garage"
                      action={
                        <Button size="sm" onClick={() => setShowAddVehicleModal(true)}>
                          Add Vehicle
                        </Button>
                      }
                    >
                      Add your vehicle registration number and class to hold this parking bay.
                    </AlertBanner>
                  ) : (
                    <Select
                      id="vehicle-select"
                      value={selectedVehicleId}
                      onChange={(e) => setSelectedVehicleId(e.target.value)}
                      className="font-mono text-xs"
                    >
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.registrationNo} • {VEHICLE_CLASS_LABELS[v.class]}
                          {v.verifiedAt ? '' : ' (Unverified)'}
                        </option>
                      ))}
                    </Select>
                  )}

                  {vehicleCompatibilityError ? (
                    <AlertBanner tone="error">{vehicleCompatibilityError}</AlertBanner>
                  ) : selectedVehicle && !selectedVehicle.verifiedAt ? (
                    <AlertBanner
                      tone="warning"
                      action={
                        <Link to="/account">
                          <Button size="sm" variant="secondary">
                            Verify
                          </Button>
                        </Link>
                      }
                    >
                      Selected vehicle must be verified before booking.
                    </AlertBanner>
                  ) : null}
                </div>
              ) : (
                <Field label="Vehicle Class (Quote Preview)" htmlFor="guest-vehicle-class">
                  <Select
                    id="guest-vehicle-class"
                    value={guestVehicleClass}
                    onChange={(e) => setGuestVehicleClass(e.target.value as VehicleClass)}
                  >
                    {listing.allowedVehicleClasses.map((vc) => (
                      <option key={vc} value={vc}>
                        {VEHICLE_CLASS_LABELS[vc] ?? vc}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}

              <div className="rounded-xl border border-[#263038] bg-[#0D1012] p-4">
                {quoteQuery.isLoading ? (
                  <div className="flex items-center gap-2 text-xs text-[#9BA7B4]">
                    <Spinner className="h-4 w-4" />
                    <span>Calculating server quote...</span>
                  </div>
                ) : quoteQuery.isError ? (
                  <AlertBanner tone="warning">
                    {extractApiError(quoteQuery.error).message}
                  </AlertBanner>
                ) : quoteQuery.data ? (
                  <PriceBreakdownList
                    breakdown={quoteQuery.data.priceBreakdown}
                    totalPaiseOverride={quoteQuery.data.totalPaise}
                  />
                ) : (
                  <div className="text-xs text-[#667380]">
                    Select a valid parking window for live quote calculation.
                  </div>
                )}
              </div>

              {durationValid && !availabilityQuery.isLoading && !matchingWindow ? (
                <AlertBanner tone="error">
                  No continuous bay availability for this entire window. Adjust your check-in or
                  check-out times.
                </AlertBanner>
              ) : null}

              {isAuthenticated && verification && !verification.canBook ? (
                <AlertBanner
                  tone="warning"
                  title="Verification required before booking"
                  action={
                    <Link to="/account">
                      <Button size="sm" variant="secondary">
                        Verify Account
                      </Button>
                    </Link>
                  }
                >
                  Missing:{' '}
                  <span className="font-mono text-[#F4F6F8]">
                    {verification.missingVerifications
                      .filter((m) => m === 'phone' || m === 'email' || m === 'vehicle')
                      .join(', ') || 'account verification'}
                  </span>
                </AlertBanner>
              ) : null}

              {bookingError ? <AlertBanner tone="error">{bookingError}</AlertBanner> : null}

              {!isAuthenticated ? (
                <Link
                  to="/login"
                  state={{ from: `${location.pathname}${location.search}` }}
                  className="block"
                >
                  <Button className="w-full" size="lg">
                    Sign in with OTP to Reserve &amp; Hold
                  </Button>
                </Link>
              ) : (
                <Button
                  className="w-full"
                  size="lg"
                  loading={bookingLoading}
                  disabled={!canAttemptBooking}
                  onClick={handleReserve}
                >
                  Reserve &amp; Hold Spot
                </Button>
              )}

              <p className="text-center text-[11px] text-[#667380]">
                Exclusivity enforced via PostgreSQL GiST exclusion constraints. No double-booking.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      {showAddVehicleModal ? (
        <AddVehicleModal
          defaultClass={listing.allowedVehicleClasses[0] ?? 'HATCHBACK'}
          onClose={() => setShowAddVehicleModal(false)}
          onCreated={async (created) => {
            setShowAddVehicleModal(false);
            setSelectedVehicleId(created.id);
            await queryClient.invalidateQueries({ queryKey: ['my-vehicles', user?.id] });
            try {
              const verif = await authApi.getVerification();
              setCapabilities(verif.capabilities.capabilities ?? [], verif.capabilities);
            } catch {
              // ignore transient refresh failure
            }
          }}
        />
      ) : null}
    </div>
  );
}

function DimensionTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[#263038] bg-[#0D1012] p-2.5">
      <div className="text-[10px] font-medium uppercase tracking-wider text-[#667380]">
        {label}
      </div>
      <div className="mt-1 font-mono text-xs font-semibold text-[#F4F6F8] tabular-nums">
        {value}
      </div>
    </div>
  );
}

function AddVehicleModal({
  defaultClass,
  onClose,
  onCreated,
}: {
  defaultClass: VehicleClass;
  onClose: () => void;
  onCreated: (vehicle: Vehicle) => Promise<void>;
}) {
  const [registrationNo, setRegistrationNo] = useState('');
  const [vehicleClass, setVehicleClass] = useState<VehicleClass>(defaultClass);
  const [heightCm, setHeightCm] = useState('');
  const [widthCm, setWidthCm] = useState('');
  const [lengthCm, setLengthCm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const reg = registrationNo.trim().toUpperCase();
    if (!reg) {
      setErrorMsg('Enter a vehicle registration number (e.g. KA01AB1234).');
      return;
    }

    setSubmitting(true);
    try {
      const created = await vehiclesApi.create({
        registrationNo: reg,
        class: vehicleClass,
        ...(heightCm ? { heightCm: Number(heightCm) } : {}),
        ...(widthCm ? { widthCm: Number(widthCm) } : {}),
        ...(lengthCm ? { lengthCm: Number(lengthCm) } : {}),
      });
      await onCreated(created);
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-vehicle-title"
    >
      <Card className="w-full max-w-md shadow-panel">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle id="add-vehicle-title">Add Vehicle to Garage</CardTitle>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-[#9BA7B4] hover:bg-[#1B2228] hover:text-[#F4F6F8]"
          >
            <X className="h-4 w-4" />
          </button>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg ? <AlertBanner tone="error">{errorMsg}</AlertBanner> : null}

            <Field
              label="Registration Number"
              htmlFor="new-veh-reg"
              hint="Indian plate format without spaces works best (e.g. KA01MJ4321)."
            >
              <Input
                id="new-veh-reg"
                value={registrationNo}
                onChange={(e) => setRegistrationNo(e.target.value.toUpperCase())}
                placeholder="KA01MJ4321"
                className="font-mono uppercase"
                maxLength={20}
                required
              />
            </Field>

            <Field label="Vehicle Class" htmlFor="new-veh-class">
              <Select
                id="new-veh-class"
                value={vehicleClass}
                onChange={(e) => setVehicleClass(e.target.value as VehicleClass)}
              >
                {(Object.keys(VEHICLE_CLASS_LABELS) as VehicleClass[]).map((vc) => (
                  <option key={vc} value={vc}>
                    {VEHICLE_CLASS_LABELS[vc]}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="grid grid-cols-3 gap-2.5">
              <Field label="Height (cm)" htmlFor="new-veh-h">
                <Input
                  id="new-veh-h"
                  type="number"
                  min={50}
                  max={300}
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  placeholder="155"
                  className="font-mono text-xs"
                />
              </Field>
              <Field label="Width (cm)" htmlFor="new-veh-w">
                <Input
                  id="new-veh-w"
                  type="number"
                  min={50}
                  max={300}
                  value={widthCm}
                  onChange={(e) => setWidthCm(e.target.value)}
                  placeholder="175"
                  className="font-mono text-xs"
                />
              </Field>
              <Field label="Length (cm)" htmlFor="new-veh-l">
                <Input
                  id="new-veh-l"
                  type="number"
                  min={100}
                  max={600}
                  value={lengthCm}
                  onChange={(e) => setLengthCm(e.target.value)}
                  placeholder="400"
                  className="font-mono text-xs"
                />
              </Field>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" loading={submitting}>
                Save Vehicle
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
