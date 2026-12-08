import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Camera,
  Car,
  Check,
  Clock,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Umbrella,
  X,
  Zap,
} from 'lucide-react';
import {
  extractApiError,
  mapsApi,
  searchApi,
  type AutocompleteResult,
  type Coordinates,
  type DrivingRoute,
  type SearchResultItem,
  type VehicleClass,
} from '../services/api';
import {
  BENGALURU_AREAS,
  formatRatePill,
  fromLocalDateTimeInputValue,
  getDefaultBookingWindow,
  PARKING_TYPE_LABELS,
  resolveMediaUrl,
  toLocalDateTimeInputValue,
  VEHICLE_CLASS_LABELS,
} from '../utils/driverUtils';
import {
  buildGoogleMapsDirectionsUrl,
  getCurrentBrowserLocation,
  hasMovedBeyondKm,
  shouldAutoLocateOnMount,
  watchBrowserLocation,
} from '../utils/geolocation';
import { cn, formatDistance, formatDuration, formatPaise } from '../utils/format';
import { ParkingMap, type ParkingMapMarker } from '../components/map/ParkingMap';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Select,
} from '../components/ui/Primitives';

const RADIUS_OPTIONS = [
  { label: '3 km', value: 3000 },
  { label: '5 km', value: 5000 },
  { label: '10 km', value: 10000 },
  { label: '25 km', value: 25000 },
];

const VEHICLE_CLASSES: VehicleClass[] = ['TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'LARGE'];

export function ExplorePage() {
  const navigate = useNavigate();

  const initialWindow = useMemo(() => getDefaultBookingWindow(), []);
  const defaultArea = BENGALURU_AREAS[0]!; // Koramangala

  const [locationQuery, setLocationQuery] = useState(`${defaultArea.label}, Bengaluru`);
  const [activeAreaLabel, setActiveAreaLabel] = useState<string | null>(defaultArea.label);
  const [searchCenter, setSearchCenter] = useState<Coordinates>({
    lat: defaultArea.lat,
    lng: defaultArea.lng,
  });

  const [startLocal, setStartLocal] = useState(() =>
    toLocalDateTimeInputValue(initialWindow.startIso)
  );
  const [endLocal, setEndLocal] = useState(() =>
    toLocalDateTimeInputValue(initialWindow.endIso)
  );

  const [vehicleClass, setVehicleClass] = useState<VehicleClass | ''>('');
  const [radiusM, setRadiusM] = useState<number>(10000);
  const [filterCovered, setFilterCovered] = useState(false);
  const [filterEv, setFilterEv] = useState(false);
  const [filterCctv, setFilterCctv] = useState(false);
  const [sortBy, setSortBy] = useState<'distance' | 'price'>('distance');

  const [mobileView, setMobileView] = useState<'list' | 'map'>('list');
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [hoveredListingId, setHoveredListingId] = useState<string | null>(null);

  const [predictions, setPredictions] = useState<AutocompleteResult[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [locating, setLocating] = useState(false);
  const [liveUserLocation, setLiveUserLocation] = useState<Coordinates | null>(null);
  const [activeRoute, setActiveRoute] = useState<(DrivingRoute & { targetName?: string }) | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const manualLocationChosenRef = useRef(false);
  const lastLiveFetchRef = useRef<Coordinates | null>(null);

  const sessionTokenRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `map-${Date.now()}`
  );
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const startIso = useMemo(() => fromLocalDateTimeInputValue(startLocal), [startLocal]);
  const endIso = useMemo(() => fromLocalDateTimeInputValue(endLocal), [endLocal]);

  const timeRangeError = useMemo(() => {
    if (!startIso || !endIso) return 'Select valid start and end times.';
    if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      return 'End time must be after start time.';
    }
    return null;
  }, [startIso, endIso]);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const trimmed = locationQuery.trim();
    if (!showDropdown || trimmed.length < 2) {
      setPredictions([]);
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const res = await mapsApi.autocomplete(trimmed, sessionTokenRef.current);
        if (active) {
          setPredictions(res.predictions ?? []);
        }
      } catch {
        if (active) setPredictions([]);
      }
    }, 260);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [locationQuery, showDropdown]);

  const searchQuery = useQuery({
    queryKey: [
      'explore-search',
      searchCenter.lat,
      searchCenter.lng,
      radiusM,
      startIso,
      endIso,
      vehicleClass,
      filterCovered,
      filterEv,
      filterCctv,
      sortBy,
    ],
    enabled: Boolean(startIso && endIso && !timeRangeError),
    queryFn: () =>
      searchApi.search({
        lat: searchCenter.lat,
        lng: searchCenter.lng,
        radiusM,
        start: startIso!,
        end: endIso!,
        ...(vehicleClass ? { vehicleClass } : {}),
        ...(filterCovered ? { covered: true } : {}),
        ...(filterEv ? { ev: true } : {}),
        ...(filterCctv ? { cctv: true } : {}),
        sort: sortBy,
        limit: 40,
      }),
  });

  const items = searchQuery.data?.items ?? [];

  const detectCurrentLocation = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    setLocating(true);
    if (!silent) {
      manualLocationChosenRef.current = false;
      setGeoError(null);
      setShowDropdown(false);
    }

    try {
      const pos = await getCurrentBrowserLocation({
        enableHighAccuracy: !silent,
        timeout: silent ? 6000 : 10000,
        maximumAge: silent ? 120000 : 30000,
      });

      if (silent && manualLocationChosenRef.current) return;

      const coords = { lat: pos.lat, lng: pos.lng };
      setLiveUserLocation(coords);
      lastLiveFetchRef.current = coords;
      setSearchCenter(coords);
      setSortBy('distance');
      setActiveAreaLabel('NEAR_ME');
      setLocationQuery(`Near Me (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`);

      try {
        const rev = await mapsApi.reverseGeocode(pos.lat, pos.lng);
        if (rev?.address && !(silent && manualLocationChosenRef.current)) {
          setLocationQuery(rev.address);
        }
      } catch {
        // Keep coordinate label if reverse geocoding is unavailable
      }
    } catch (err) {
      if (!silent) {
        setGeoError(
          err instanceof Error ? err.message : 'Unable to detect your current location.'
        );
      }
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const allowed = await shouldAutoLocateOnMount();
      if (!active || !allowed || manualLocationChosenRef.current) return;
      await detectCurrentLocation({ silent: true });
    })();
    return () => {
      active = false;
    };
  }, [detectCurrentLocation]);

  useEffect(() => {
    if (!liveUserLocation) return;
    return watchBrowserLocation((pos) => {
      const nextCoords = { lat: pos.lat, lng: pos.lng };
      setLiveUserLocation(nextCoords);
      if (
        activeAreaLabel === 'NEAR_ME' &&
        !manualLocationChosenRef.current &&
        hasMovedBeyondKm(lastLiveFetchRef.current, nextCoords, 0.3)
      ) {
        lastLiveFetchRef.current = nextCoords;
        setSearchCenter(nextCoords);
      }
    });
  }, [Boolean(liveUserLocation), activeAreaLabel]);

  const handleSelectPrediction = async (prediction: AutocompleteResult) => {
    manualLocationChosenRef.current = true;
    setGeoError(null);
    setShowDropdown(false);
    setLocationQuery(prediction.description);
    setActiveAreaLabel(null);
    setGeocoding(true);
    try {
      const details = await mapsApi.getPlaceDetails(prediction.placeId);
      setSearchCenter(details.coordinates);
    } catch {
      try {
        const coords = await mapsApi.geocode(prediction.description);
        setSearchCenter(coords);
      } catch (err) {
        setGeoError(extractApiError(err).message);
      }
    } finally {
      setGeocoding(false);
    }
  };

  const handleGeocodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = locationQuery.trim();
    if (!trimmed) return;
    manualLocationChosenRef.current = true;
    setGeoError(null);
    setShowDropdown(false);
    setActiveAreaLabel(null);
    setGeocoding(true);
    try {
      const coords = await mapsApi.geocode(trimmed);
      setSearchCenter(coords);
    } catch (err) {
      setGeoError(extractApiError(err).message);
    } finally {
      setGeocoding(false);
    }
  };

  const handlePickPreset = (preset: (typeof BENGALURU_AREAS)[number]) => {
    manualLocationChosenRef.current = true;
    setGeoError(null);
    setShowDropdown(false);
    setActiveAreaLabel(preset.label);
    setLocationQuery(`${preset.label}, Bengaluru`);
    setSearchCenter({ lat: preset.lat, lng: preset.lng });
  };

  const buildListingUrl = useCallback(
    (listingId: string) => {
      const params = new URLSearchParams();
      if (startIso) params.set('start', startIso);
      if (endIso) params.set('end', endIso);
      if (vehicleClass) params.set('vehicleClass', vehicleClass);
      const qs = params.toString();
      return qs ? `/listings/${listingId}?${qs}` : `/listings/${listingId}`;
    },
    [startIso, endIso, vehicleClass]
  );

  const handleSelectFromMap = useCallback((listingId: string) => {
    setSelectedListingId(listingId);
    const el = cardRefs.current[listingId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, []);

  const handleShowRoute = useCallback(
    async (listingId: string) => {
      const target = items.find((i) => i.listingId === listingId);
      if (!target) return;
      const origin = liveUserLocation ?? searchCenter;
      setGeoError(null);
      try {
        const route = await mapsApi.getRoute(origin, target.listing.publicLocation);
        setSelectedListingId(listingId);
        setActiveRoute({ ...route, targetName: target.listing.title });
      } catch (err) {
        setGeoError(extractApiError(err).message);
      }
    },
    [items, liveUserLocation, searchCenter]
  );

  const handleNavigateListing = useCallback(
    (listingId: string) => {
      const target = items.find((i) => i.listingId === listingId);
      if (!target) return;
      window.open(
        buildGoogleMapsDirectionsUrl(
          target.listing.publicLocation.lat,
          target.listing.publicLocation.lng
        ),
        '_blank',
        'noopener,noreferrer'
      );
    },
    [items]
  );

  const mapMarkers = useMemo<ParkingMapMarker[]>(
    () =>
      items.map((item) => ({
        id: item.listingId,
        lat: item.listing.publicLocation.lat,
        lng: item.listing.publicLocation.lng,
        label: formatRatePill(item.listing),
        title: item.listing.title,
        subtitle: startIso && endIso ? `${formatDuration(startIso, endIso)} window` : undefined,
        parkingType: PARKING_TYPE_LABELS[item.listing.parkingType] ?? item.listing.parkingType,
        freeSpaces: item.freeSpaces,
        distanceM: item.distanceM,
        totalMinor: item.price.totalMinor,
        available: item.available,
      })),
    [items, startIso, endIso]
  );

  const mapZoom = useMemo(() => {
    if (radiusM <= 3000) return 14;
    if (radiusM <= 5000) return 13;
    if (radiusM <= 10000) return 12;
    return 11;
  }, [radiusM]);

  const resetFilters = () => {
    setVehicleClass('');
    setFilterCovered(false);
    setFilterEv(false);
    setFilterCctv(false);
    setRadiusM(25000);
  };

  const hasActiveFilters = Boolean(vehicleClass || filterCovered || filterEv || filterCctv);

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#0D1012]">
      <section className="sticky top-16 z-30 border-b-2 border-[#263038] bg-[#14191D]">
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
          <form
            onSubmit={handleGeocodeSubmit}
            className="grid gap-2.5 lg:grid-cols-[1.5fr_1fr_1fr_auto_auto] lg:items-center"
          >
            <div ref={searchBoxRef} className="relative">
              <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#E59A24]" />
              <Input
                value={locationQuery}
                onFocus={() => setShowDropdown(true)}
                onChange={(e) => {
                  manualLocationChosenRef.current = true;
                  setLocationQuery(e.target.value);
                  setShowDropdown(true);
                  setActiveAreaLabel(null);
                }}
                placeholder="Search area, street, landmark, or use Near Me..."
                aria-label="Search parking location"
                className="pl-9 pr-24"
              />
              <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                {locationQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      manualLocationChosenRef.current = true;
                      setLocationQuery('');
                      setPredictions([]);
                    }}
                    aria-label="Clear location"
                    className="rounded p-1 text-[#667380] hover:bg-[#1B2228] hover:text-[#F4F6F8]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void detectCurrentLocation({ silent: false })}
                  disabled={locating}
                  title="Use my current location"
                  aria-label="Use my current location"
                  className={cn(
                    'rounded p-1.5 transition-colors',
                    activeAreaLabel === 'NEAR_ME'
                      ? 'bg-[#E59A24]/15 text-[#E59A24]'
                      : 'text-[#9BA7B4] hover:bg-[#1B2228] hover:text-[#E59A24]',
                    locating && 'animate-pulse opacity-60'
                  )}
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                </button>
                <Button type="submit" size="sm" loading={geocoding} className="h-7 px-2.5">
                  <Search className="h-3.5 w-3.5" />
                </Button>
              </div>

              {showDropdown && predictions.length > 0 ? (
                <div className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-[#36434E] bg-[#14191D] shadow-panel">
                  <ul role="listbox" className="max-h-64 divide-y divide-[#263038] overflow-y-auto">
                    {predictions.map((pred) => (
                      <li key={pred.placeId}>
                        <button
                          type="button"
                          onClick={() => handleSelectPrediction(pred)}
                          className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[#1B2228]"
                        >
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E59A24]" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-[#F4F6F8]">
                              {pred.structuredFormatting.mainText}
                            </div>
                            <div className="truncate text-[11px] text-[#9BA7B4]">
                              {pred.structuredFormatting.secondaryText || pred.description}
                            </div>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold uppercase tracking-wider text-[#667380]">
                In
              </span>
              <Input
                type="datetime-local"
                step={900}
                value={startLocal}
                onChange={(e) => setStartLocal(e.target.value)}
                aria-label="Parking start time"
                className="pl-9 font-mono text-xs"
              />
            </div>

            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-semibold uppercase tracking-wider text-[#667380]">
                Out
              </span>
              <Input
                type="datetime-local"
                step={900}
                value={endLocal}
                onChange={(e) => setEndLocal(e.target.value)}
                aria-label="Parking end time"
                className="pl-11 font-mono text-xs"
              />
            </div>

            <Select
              value={vehicleClass}
              onChange={(e) => setVehicleClass(e.target.value as VehicleClass | '')}
              aria-label="Vehicle class filter"
              className="lg:w-36"
            >
              <option value="">All Vehicles</option>
              {VEHICLE_CLASSES.map((vc) => (
                <option key={vc} value={vc}>
                  {VEHICLE_CLASS_LABELS[vc]}
                </option>
              ))}
            </Select>

            <Select
              value={String(radiusM)}
              onChange={(e) => setRadiusM(Number(e.target.value))}
              aria-label="Search radius"
              className="lg:w-28 font-mono text-xs"
            >
              {RADIUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  Within {opt.label}
                </option>
              ))}
            </Select>
          </form>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void detectCurrentLocation({ silent: false })}
                disabled={locating}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                  activeAreaLabel === 'NEAR_ME'
                    ? 'border-[#E59A24] bg-[#E59A24]/20 text-[#F0AD3E]'
                    : 'border-[#36434E] bg-[#14191D] text-[#F4F6F8] hover:border-[#E59A24]/60 hover:text-[#E59A24]',
                  locating && 'opacity-70'
                )}
              >
                <LocateFixed className={cn('h-3 w-3', locating && 'animate-spin')} />
                <span>{locating ? 'Locating...' : 'Near Me'}</span>
              </button>

              <span className="mx-0.5 hidden h-4 w-px bg-[#263038] sm:inline-block" />

              <span className="mr-1 hidden text-[11px] font-medium uppercase tracking-wider text-[#667380] sm:inline">
                Areas:
              </span>
              {BENGALURU_AREAS.map((area) => {
                const active = activeAreaLabel === area.label;
                return (
                  <button
                    key={area.label}
                    type="button"
                    onClick={() => handlePickPreset(area)}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'border-[#E59A24] bg-[#E59A24]/15 text-[#F0AD3E]'
                        : 'border-[#263038] bg-[#0D1012] text-[#9BA7B4] hover:border-[#36434E] hover:text-[#F4F6F8]'
                    )}
                  >
                    {area.label}
                  </button>
                );
              })}

              <span className="mx-1 hidden h-4 w-px bg-[#263038] sm:inline-block" />

              <FilterPill
                active={filterCovered}
                onClick={() => setFilterCovered((prev) => !prev)}
                icon={Umbrella}
                label="Covered"
              />
              <FilterPill
                active={filterEv}
                onClick={() => setFilterEv((prev) => !prev)}
                icon={Zap}
                label="EV"
              />
              <FilterPill
                active={filterCctv}
                onClick={() => setFilterCctv((prev) => !prev)}
                icon={Camera}
                label="CCTV"
              />
            </div>

            <div className="flex items-center gap-2">
              <div
                className="inline-flex rounded-lg border border-[#263038] bg-[#0D1012] p-0.5"
                role="group"
                aria-label="Sort results"
              >
                <button
                  type="button"
                  onClick={() => setSortBy('distance')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    sortBy === 'distance'
                      ? 'bg-[#1B2228] text-[#F4F6F8]'
                      : 'text-[#9BA7B4] hover:text-[#F4F6F8]'
                  )}
                >
                  Distance
                </button>
                <button
                  type="button"
                  onClick={() => setSortBy('price')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    sortBy === 'price'
                      ? 'bg-[#1B2228] text-[#F4F6F8]'
                      : 'text-[#9BA7B4] hover:text-[#F4F6F8]'
                  )}
                >
                  Price
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-[#263038] bg-[#0D1012] p-0.5 lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobileView('list')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium',
                    mobileView === 'list'
                      ? 'bg-[#E59A24] text-[#0D1012]'
                      : 'text-[#9BA7B4] hover:text-[#F4F6F8]'
                  )}
                >
                  <List className="h-3.5 w-3.5" />
                  <span>List ({items.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileView('map')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium',
                    mobileView === 'map'
                      ? 'bg-[#E59A24] text-[#0D1012]'
                      : 'text-[#9BA7B4] hover:text-[#F4F6F8]'
                  )}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  <span>Map</span>
                </button>
              </div>
            </div>
          </div>

          {geoError ? (
            <AlertBanner tone="warning" className="mt-2.5">
              {geoError}
            </AlertBanner>
          ) : null}

          {timeRangeError ? (
            <AlertBanner tone="error" className="mt-2.5">
              {timeRangeError}
            </AlertBanner>
          ) : null}
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        <div className="grid gap-5 lg:grid-cols-[minmax(440px,1fr)_1.15fr] lg:items-start">
          <div className={cn('space-y-3', mobileView === 'map' && 'hidden lg:block')}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9BA7B4]">
              <div className="flex items-center gap-2">
                <span className="font-mono font-semibold text-[#F4F6F8] tabular-nums">
                  {searchQuery.isLoading ? '...' : items.length}
                </span>
                <span>
                  available {items.length === 1 ? 'bay' : 'bays'} within{' '}
                  <span className="font-mono text-[#F4F6F8]">{radiusM / 1000} km</span>
                </span>
                {startIso && endIso && !timeRangeError ? (
                  <span className="inline-flex items-center gap-1 rounded border border-[#263038] bg-[#14191D] px-2 py-0.5 font-mono text-[11px] text-[#9BA7B4]">
                    <Clock className="h-3 w-3 text-[#E59A24]" />
                    {formatDuration(startIso, endIso)}
                  </span>
                ) : null}
              </div>

              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 font-medium text-[#E59A24] hover:text-[#F0AD3E]"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>Reset filters</span>
                </button>
              ) : null}
            </div>

            {searchQuery.isError ? (
              <AlertBanner
                tone="error"
                title="Unable to search parking bays"
                action={
                  <Button size="sm" variant="secondary" onClick={() => searchQuery.refetch()}>
                    Retry
                  </Button>
                }
              >
                {extractApiError(searchQuery.error).message}
              </AlertBanner>
            ) : null}

            {searchQuery.isLoading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((skeleton) => (
                  <Card key={skeleton} className="animate-pulse p-4">
                    <div className="flex gap-4">
                      <div className="h-28 w-36 shrink-0 rounded-lg bg-[#1B2228]" />
                      <div className="flex-1 space-y-2.5">
                        <div className="h-4 w-2/3 rounded bg-[#1B2228]" />
                        <div className="h-3 w-1/2 rounded bg-[#1B2228]" />
                        <div className="h-6 w-1/3 rounded bg-[#1B2228]" />
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            ) : items.length === 0 && !timeRangeError ? (
              <EmptyState
                icon={<Car className="h-5 w-5" />}
                title="No matching bays for this window"
                description="Try expanding your search radius, clearing amenity filters, or selecting a daytime parking window."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {radiusM < 25000 ? (
                      <Button size="sm" onClick={() => setRadiusM(25000)}>
                        Expand to 25 km
                      </Button>
                    ) : null}
                    {activeAreaLabel === 'NEAR_ME' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handlePickPreset(BENGALURU_AREAS[0]!)}
                      >
                        Browse Bengaluru
                      </Button>
                    ) : null}
                    {hasActiveFilters ? (
                      <Button size="sm" variant="outline" onClick={resetFilters}>
                        Clear Filters
                      </Button>
                    ) : null}
                  </div>
                }
              />
            ) : (
              <div className="space-y-3">
                {items.map((item) => (
                  <SearchSpaceCard
                    key={item.listingId}
                    item={item}
                    detailUrl={buildListingUrl(item.listingId)}
                    selected={selectedListingId === item.listingId}
                    hovered={hoveredListingId === item.listingId}
                    imageBroken={Boolean(brokenImages[item.listingId])}
                    onImageError={() =>
                      setBrokenImages((prev) => ({ ...prev, [item.listingId]: true }))
                    }
                    onHover={(active) =>
                      setHoveredListingId(active ? item.listingId : null)
                    }
                    onSelect={() => setSelectedListingId(item.listingId)}
                    onInspect={() => navigate(buildListingUrl(item.listingId))}
                    cardRef={(el) => {
                      cardRefs.current[item.listingId] = el;
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          <div
            className={cn(
              'lg:sticky lg:top-[11.25rem]',
              mobileView === 'list' && 'hidden lg:block'
            )}
          >
            <ParkingMap
              center={searchCenter}
              zoom={mapZoom}
              radiusMeters={radiusM}
              showCenterPin
              userLocation={liveUserLocation}
              activeRoute={activeRoute}
              onClearRoute={() => setActiveRoute(null)}
              onShowRoute={handleShowRoute}
              onNavigateListing={handleNavigateListing}
              markers={mapMarkers}
              selectedListingId={selectedListingId}
              hoveredListingId={hoveredListingId}
              onSelectListing={handleSelectFromMap}
              onHoverListing={setHoveredListingId}
              onOpenListing={(listingId) => navigate(buildListingUrl(listingId))}
              className="h-[68vh] min-h-[420px] lg:h-[calc(100vh-12.5rem)]"
            />
            <div className="mt-2 flex items-center justify-between px-1 text-[11px] text-[#667380]">
              <span>
                Pins show approximate zones (~150m privacy offset). Exact bay reveals after confirmation.
              </span>
              <span className="font-mono">
                {searchCenter.lat.toFixed(4)}, {searchCenter.lng.toFixed(4)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function FilterPill({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
        active
          ? 'border-[#E59A24] bg-[#E59A24] text-[#0D1012]'
          : 'border-[#263038] bg-[#1B2228] text-[#9BA7B4] hover:border-[#36434E] hover:text-[#F4F6F8]'
      )}
    >
      <Icon className="h-3 w-3" />
      <span>{label}</span>
      {active ? <Check className="h-3 w-3" /> : null}
    </button>
  );
}

function SearchSpaceCard({
  item,
  detailUrl,
  selected,
  hovered,
  imageBroken,
  onImageError,
  onHover,
  onSelect,
  onInspect,
  cardRef,
}: {
  item: SearchResultItem;
  detailUrl: string;
  selected: boolean;
  hovered: boolean;
  imageBroken: boolean;
  onImageError: () => void;
  onHover: (active: boolean) => void;
  onSelect: () => void;
  onInspect: () => void;
  cardRef: (el: HTMLDivElement | null) => void;
}) {
  const { listing } = item;
  const thumbUrl = !imageBroken && listing.photos[0] ? resolveMediaUrl(listing.photos[0]) : '';
  const typeLabel = PARKING_TYPE_LABELS[listing.parkingType] ?? listing.parkingType;

  return (
    <div
      ref={cardRef}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onClick={onSelect}
      className={cn(
        'group rounded-xl border bg-[#14191D] p-3.5 transition-all cursor-pointer',
        selected
          ? 'border-[#E59A24] ring-1 ring-[#E59A24]/40 bg-[#1B2228]/75'
          : hovered
            ? 'border-[#36434E] bg-[#1B2228]/50'
            : 'border-[#263038] hover:border-[#36434E]'
      )}
    >
      <div className="flex flex-col gap-3.5 sm:flex-row">
        <div className="relative h-36 w-full shrink-0 overflow-hidden rounded-lg border border-[#263038] bg-[#0D1012] sm:h-28 sm:w-40">
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={listing.title}
              onError={onImageError}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-[#667380]">
              <Car className="h-6 w-6 text-[#E59A24]/70" />
              <span className="font-mono text-[10px] uppercase tracking-wider">{typeLabel}</span>
            </div>
          )}
          <span className="absolute left-2 top-2 rounded border border-[#263038] bg-[#0D1012]/85 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#F4F6F8] backdrop-blur">
            {typeLabel}
          </span>
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
          <div>
            <div className="flex items-start justify-between gap-2">
              <Link
                to={detailUrl}
                onClick={(e) => e.stopPropagation()}
                className="line-clamp-2 text-sm font-semibold text-[#F4F6F8] hover:text-[#E59A24] transition-colors"
              >
                {listing.title}
              </Link>
              <Badge variant="emerald" className="shrink-0 font-mono tabular-nums">
                {item.freeSpaces} free
              </Badge>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#9BA7B4]">
              <span className="inline-flex items-center gap-1 font-mono text-[#F4F6F8] tabular-nums">
                <MapPin className="h-3 w-3 text-[#E59A24]" />
                {formatDistance(item.distanceM)}
              </span>
              <span className="text-[#36434E]">•</span>
              <span className="font-mono text-[11px]">{formatRatePill(listing)}</span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {listing.features.covered ? (
                <AmenityTag icon={Umbrella} label="Covered" />
              ) : null}
              {listing.features.evCharging ? (
                <AmenityTag icon={Zap} label="EV" accent="emerald" />
              ) : null}
              {listing.features.cctv ? <AmenityTag icon={Camera} label="CCTV" /> : null}
              {listing.features.guard ? <AmenityTag icon={Shield} label="Guard" /> : null}
              {listing.features.gate ? <AmenityTag icon={Sparkles} label="Gated" /> : null}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[#263038] pt-2.5">
            <div>
              <div className="font-mono text-base font-bold text-[#F4F6F8] tabular-nums">
                {formatPaise(item.price.totalMinor)}
              </div>
              <div className="text-[11px] text-[#667380]">incl. fee &amp; GST</div>
            </div>

            <Button
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onInspect();
              }}
            >
              <span>Inspect &amp; Hold</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AmenityTag({
  icon: Icon,
  label,
  accent = 'neutral',
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  accent?: 'neutral' | 'emerald';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium',
        accent === 'emerald'
          ? 'border-[#22A06B]/40 bg-[#22A06B]/10 text-[#3CD08E]'
          : 'border-[#263038] bg-[#0D1012] text-[#9BA7B4]'
      )}
    >
      <Icon className="h-2.5 w-2.5" />
      <span>{label}</span>
    </span>
  );
}
