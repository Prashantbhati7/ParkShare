import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Circle,
  CircleMarker,
  GeoJSON,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import { Crosshair, ExternalLink, MapPin, Navigation, Route as RouteIcon, X } from 'lucide-react';
import type { Coordinates, DrivingRoute } from '../../services/api';
import { cn, formatDistance, formatPaise } from '../../utils/format';

export interface ParkingMapMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  title: string;
  subtitle?: string;
  parkingType?: string;
  freeSpaces?: number;
  distanceM?: number;
  totalMinor?: number;
  available?: boolean;
}

export interface ParkingMapProps {
  center: Coordinates;
  zoom?: number;
  className?: string;
  markers?: ParkingMapMarker[];
  selectedListingId?: string | null;
  hoveredListingId?: string | null;
  onSelectListing?: (id: string) => void;
  onHoverListing?: (id: string | null) => void;
  onOpenListing?: (id: string) => void;
  radiusMeters?: number;
  fuzzyCircle?: {
    lat: number;
    lng: number;
    radiusMeters?: number;
  } | null;
  exactPin?: {
    lat: number;
    lng: number;
    label?: string;
    subtitle?: string;
  } | null;
  onPickLocation?: (lat: number, lng: number) => void;
  pickedLocation?: Coordinates | null;
  fitToMarkers?: boolean;
  showCenterPin?: boolean;
  userLocation?: Coordinates | null;
  activeRoute?: (DrivingRoute & { targetName?: string }) | null;
  onClearRoute?: () => void;
  onShowRoute?: (listingId: string) => void;
  onNavigateListing?: (listingId: string) => void;
}

// NOTE: CARTO's basemaps.cartocdn.com now serves "API KEY REQUIRED" tiles without a paid key.
// Using standard free OpenStreetMap tiles by default (with OSM HOT fallback).
// const CARTO_DARK_URL = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const OSM_HOT_URL = 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png';
const OSM_HOT_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, Tiles style by Humanitarian OpenStreetMap Team';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createPricePillIcon(
  label: string,
  options: { active: boolean; hasFreeSpaces: boolean }
): L.DivIcon {
  const safeLabel = escapeHtml(label);
  const bg = options.active ? '#E59A24' : '#14191D';
  const color = options.active ? '#0D1012' : '#F4F6F8';
  const border = options.active ? '#F0AD3E' : '#36434E';
  const dotColor = options.active ? '#0D1012' : options.hasFreeSpaces ? '#22A06B' : '#9BA7B4';
  const scale = options.active ? 'scale(1.08)' : 'scale(1)';
  const shadow = options.active
    ? '0 8px 20px rgba(229, 154, 36, 0.35)'
    : '0 6px 16px rgba(0, 0, 0, 0.55)';

  return L.divIcon({
    className: 'parkshare-price-pill-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -18],
    html: `
      <div style="
        transform: translate(-50%, -50%) ${scale};
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 10px;
        border-radius: 9999px;
        background: ${bg};
        color: ${color};
        border: 1.5px solid ${border};
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        font-size: 12px;
        font-weight: 700;
        line-height: 1;
        white-space: nowrap;
        box-shadow: ${shadow};
        cursor: pointer;
        transition: transform 120ms ease, background-color 120ms ease, border-color 120ms ease;
      ">
        <span style="width:6px;height:6px;border-radius:9999px;background:${dotColor};display:inline-block;flex-shrink:0;"></span>
        <span>${safeLabel}</span>
      </div>
    `,
  });
}

function createPinIcon(variant: 'exact' | 'pick' | 'center'): L.DivIcon {
  const fill = variant === 'exact' ? '#22A06B' : variant === 'pick' ? '#E59A24' : '#9BA7B4';
  const ring =
    variant === 'exact'
      ? 'rgba(34, 160, 107, 0.25)'
      : variant === 'pick'
        ? 'rgba(229, 154, 36, 0.28)'
        : 'rgba(155, 167, 180, 0.2)';

  if (variant === 'center') {
    return L.divIcon({
      className: 'parkshare-center-icon',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      html: `
        <div style="transform: translate(-50%, -50%); width: 16px; height: 16px; border-radius: 9999px; background: ${ring}; display:flex; align-items:center; justify-content:center;">
          <div style="width: 7px; height: 7px; border-radius: 9999px; background: #F4F6F8; border: 1.5px solid #0D1012;"></div>
        </div>
      `,
    });
  }

  return L.divIcon({
    className: 'parkshare-pin-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -24],
    html: `
      <div style="transform: translate(-50%, -85%); display:flex; flex-direction:column; align-items:center;">
        <div style="
          width: 30px;
          height: 30px;
          border-radius: 9999px;
          background: ${ring};
          display: flex;
          align-items: center;
          justify-content: center;
        ">
          <div style="
            width: 18px;
            height: 18px;
            border-radius: 9999px;
            background: ${fill};
            border: 2.5px solid #0D1012;
            box-shadow: 0 4px 12px rgba(0,0,0,0.6);
          "></div>
        </div>
        <div style="width: 2px; height: 8px; background: ${fill}; margin-top: -4px; border-radius: 2px;"></div>
      </div>
    `,
  });
}

function MapViewportManager({
  center,
  zoom,
  markers,
  fitToMarkers,
}: {
  center: Coordinates;
  zoom: number;
  markers: ParkingMapMarker[];
  fitToMarkers: boolean;
}) {
  const map = useMap();
  const prevCenterRef = useRef<string>('');
  const prevZoomRef = useRef<number | null>(null);
  const prevMarkerKeyRef = useRef<string>('');

  useEffect(() => {
    const container = map.getContainer();
    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 60);

    if (typeof ResizeObserver === 'undefined') {
      return () => window.clearTimeout(timer);
    }

    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(container);

    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [map]);

  useEffect(() => {
    const centerKey = `${center.lat.toFixed(5)},${center.lng.toFixed(5)}`;
    const zoomChanged = prevZoomRef.current !== zoom;
    if (prevCenterRef.current === centerKey && !zoomChanged) return;

    const targetZoom =
      prevCenterRef.current && !zoomChanged ? map.getZoom() : zoom;
    prevCenterRef.current = centerKey;
    prevZoomRef.current = zoom;
    map.setView([center.lat, center.lng], targetZoom, { animate: true });
  }, [map, center.lat, center.lng, zoom]);

  useEffect(() => {
    if (!fitToMarkers || markers.length === 0) return;
    const key = markers.map((m) => `${m.id}:${m.lat.toFixed(4)},${m.lng.toFixed(4)}`).join('|');
    if (prevMarkerKeyRef.current === key) return;
    prevMarkerKeyRef.current = key;

    if (markers.length === 1) {
      const m = markers[0]!;
      map.setView([m.lat, m.lng], Math.max(zoom, 14), { animate: true });
      return;
    }

    const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng] as [number, number]));
    bounds.extend([center.lat, center.lng]);
    map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15, animate: true });
  }, [map, markers, fitToMarkers, center.lat, center.lng, zoom]);

  return null;
}

function MapClickPicker({ onPickLocation }: { onPickLocation: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(event) {
      const lat = Number(event.latlng.lat.toFixed(6));
      const lng = Number(event.latlng.lng.toFixed(6));
      onPickLocation(lat, lng);
    },
  });
  return null;
}

function RouteBoundsFitter({ route }: { route: DrivingRoute | null | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (!route?.geometry?.coordinates?.length) return;
    try {
      const bounds = L.geoJSON(route.geometry as GeoJSON.GeoJsonObject).getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [44, 44], maxZoom: 16, animate: true });
      }
    } catch {
      // Ignore invalid bounds during transient unmount
    }
  }, [route, map]);
  return null;
}

export function ParkingMap({
  center,
  zoom = 13,
  className,
  markers = [],
  selectedListingId,
  hoveredListingId,
  onSelectListing,
  onHoverListing,
  onOpenListing,
  radiusMeters,
  fuzzyCircle,
  exactPin,
  onPickLocation,
  pickedLocation,
  fitToMarkers = false,
  showCenterPin = false,
  userLocation = null,
  activeRoute = null,
  onClearRoute,
  onShowRoute,
  onNavigateListing,
}: ParkingMapProps) {
  const [useOsmFallback, setUseOsmFallback] = useState(false);
  const tileErrorCountRef = useRef(0);
  const markerRefs = useRef<Record<string, L.Marker | null>>({});

  useEffect(() => {
    if (!selectedListingId) return;
    const targetMarker = markerRefs.current[selectedListingId];
    if (targetMarker) {
      targetMarker.openPopup();
    }
  }, [selectedListingId]);

  const exactPinIcon = useMemo(() => createPinIcon('exact'), []);
  const pickPinIcon = useMemo(() => createPinIcon('pick'), []);
  const centerPinIcon = useMemo(() => createPinIcon('center'), []);

  const effectivePickPoint = useMemo(() => {
    if (!onPickLocation) return null;
    return pickedLocation ?? center;
  }, [onPickLocation, pickedLocation, center]);

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border border-[#263038] bg-[#0D1012]',
        onPickLocation && 'cursor-crosshair',
        className
      )}
    >
      <MapContainer
        center={[center.lat, center.lng]}
        zoom={zoom}
        scrollWheelZoom
        className="ps-map-dark-tiles h-full w-full min-h-[300px]"
        style={{ background: '#0D1012' }}
      >
        <MapViewportManager
          center={center}
          zoom={zoom}
          markers={markers}
          fitToMarkers={fitToMarkers}
        />

        {useOsmFallback ? (
          <TileLayer url={OSM_HOT_URL} attribution={OSM_HOT_ATTR} />
        ) : (
          <TileLayer
            url={OSM_URL}
            attribution={OSM_ATTR}
            eventHandlers={{
              tileerror: () => {
                tileErrorCountRef.current += 1;
                if (tileErrorCountRef.current >= 3) {
                  setUseOsmFallback(true);
                }
              },
            }}
          />
        )}

        {onPickLocation ? <MapClickPicker onPickLocation={onPickLocation} /> : null}

        {radiusMeters && radiusMeters > 0 ? (
          <Circle
            center={[center.lat, center.lng]}
            radius={radiusMeters}
            pathOptions={{
              color: '#36434E',
              weight: 1.25,
              dashArray: '5 6',
              fillColor: '#1B2228',
              fillOpacity: 0.12,
            }}
          />
        ) : null}

        {showCenterPin ? (
          <Marker position={[center.lat, center.lng]} icon={centerPinIcon} interactive={false} />
        ) : null}

        {userLocation ? (
          <>
            <CircleMarker
              center={[userLocation.lat, userLocation.lng]}
              radius={18}
              pathOptions={{
                color: '#3B82F6',
                weight: 1,
                fillColor: '#3B82F6',
                fillOpacity: 0.16,
              }}
              interactive={false}
            />
            <CircleMarker
              center={[userLocation.lat, userLocation.lng]}
              radius={8}
              pathOptions={{
                color: '#FFFFFF',
                weight: 3,
                fillColor: '#2563EB',
                fillOpacity: 1,
              }}
            >
              <Popup>
                <div className="p-0.5 text-xs font-semibold text-[#F4F6F8]">You are here</div>
              </Popup>
            </CircleMarker>
          </>
        ) : null}

        {activeRoute ? (
          <>
            <GeoJSON
              key={`${activeRoute.distanceM}-${activeRoute.durationSec}-${activeRoute.geometry.coordinates.length}`}
              data={activeRoute.geometry as GeoJSON.GeoJsonObject}
              style={{ color: '#3B82F6', weight: 5, opacity: 0.92 }}
            />
            <RouteBoundsFitter route={activeRoute} />
          </>
        ) : null}

        {fuzzyCircle ? (
          <>
            <Circle
              center={[fuzzyCircle.lat, fuzzyCircle.lng]}
              radius={fuzzyCircle.radiusMeters ?? 150}
              pathOptions={{
                color: '#E59A24',
                weight: 1.75,
                dashArray: '6 5',
                fillColor: '#E59A24',
                fillOpacity: 0.14,
              }}
            />
            <Marker position={[fuzzyCircle.lat, fuzzyCircle.lng]} icon={centerPinIcon}>
              <Popup>
                <div className="min-w-[190px] space-y-1 p-0.5 text-xs">
                  <div className="font-semibold text-[#F4F6F8]">Approximate Zone (~150m)</div>
                  <p className="text-[#9BA7B4]">
                    Exact bay coordinates &amp; gate instructions unlock after booking confirmation.
                  </p>
                </div>
              </Popup>
            </Marker>
          </>
        ) : null}

        {exactPin ? (
          <Marker position={[exactPin.lat, exactPin.lng]} icon={exactPinIcon} zIndexOffset={900}>
            <Popup>
              <div className="min-w-[180px] space-y-1 p-0.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#3CD08E]">
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{exactPin.label || 'Exact Bay Location'}</span>
                </div>
                {exactPin.subtitle ? (
                  <p className="text-[#9BA7B4]">{exactPin.subtitle}</p>
                ) : null}
                <div className="font-mono text-[11px] text-[#667380]">
                  {exactPin.lat.toFixed(5)}, {exactPin.lng.toFixed(5)}
                </div>
              </div>
            </Popup>
          </Marker>
        ) : null}

        {effectivePickPoint && onPickLocation ? (
          <Marker
            position={[effectivePickPoint.lat, effectivePickPoint.lng]}
            icon={pickPinIcon}
            draggable
            zIndexOffset={950}
            eventHandlers={{
              dragend: (event) => {
                const target = event.target as L.Marker;
                const pos = target.getLatLng();
                onPickLocation(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
              },
            }}
          >
            <Popup>
              <div className="space-y-1 p-0.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#F0AD3E]">
                  <Crosshair className="h-3.5 w-3.5" />
                  <span>Selected Entrance Pin</span>
                </div>
                <div className="font-mono text-[11px] text-[#9BA7B4]">
                  {effectivePickPoint.lat.toFixed(6)}, {effectivePickPoint.lng.toFixed(6)}
                </div>
              </div>
            </Popup>
          </Marker>
        ) : null}

        {markers.map((marker) => {
          const isActive =
            selectedListingId === marker.id || hoveredListingId === marker.id;
          const icon = createPricePillIcon(marker.label, {
            active: isActive,
            hasFreeSpaces: (marker.freeSpaces ?? 1) > 0,
          });

          return (
            <Marker
              key={marker.id}
              position={[marker.lat, marker.lng]}
              icon={icon}
              zIndexOffset={isActive ? 1000 : 200}
              ref={(instance) => {
                markerRefs.current[marker.id] = instance;
              }}
              eventHandlers={{
                click: () => onSelectListing?.(marker.id),
                mouseover: () => onHoverListing?.(marker.id),
                mouseout: () => onHoverListing?.(null),
              }}
            >
              <Popup>
                <div className="min-w-[210px] space-y-2 p-0.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold leading-snug text-[#F4F6F8]">
                      {marker.title}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9BA7B4]">
                    {marker.parkingType ? (
                      <span className="rounded border border-[#263038] bg-[#1B2228] px-1.5 py-0.5 font-medium text-[#F4F6F8]">
                        {marker.parkingType}
                      </span>
                    ) : null}
                    {typeof marker.freeSpaces === 'number' ? (
                      <span className="rounded border border-[#22A06B]/40 bg-[#22A06B]/15 px-1.5 py-0.5 font-mono text-[#3CD08E]">
                        {marker.freeSpaces} free
                      </span>
                    ) : null}
                    {typeof marker.distanceM === 'number' ? (
                      <span className="font-mono">{formatDistance(marker.distanceM)}</span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#263038] pt-2">
                    <div>
                      <div className="font-mono text-xs font-bold text-[#E59A24] tabular-nums">
                        {typeof marker.totalMinor === 'number'
                          ? `${formatPaise(marker.totalMinor)} total`
                          : marker.label}
                      </div>
                      {marker.subtitle ? (
                        <div className="text-[11px] text-[#667380]">{marker.subtitle}</div>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onShowRoute ? (
                        <button
                          type="button"
                          onClick={() => onShowRoute(marker.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#36434E] bg-[#1B2228] px-2 py-1 text-[11px] font-medium text-[#F4F6F8] hover:border-[#3B82F6] hover:text-[#93C5FD]"
                          title="Show driving route on map"
                        >
                          <RouteIcon className="h-3 w-3" />
                          <span>Route</span>
                        </button>
                      ) : null}
                      {onNavigateListing ? (
                        <button
                          type="button"
                          onClick={() => onNavigateListing(marker.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#36434E] bg-[#1B2228] px-2 py-1 text-[11px] font-medium text-[#F4F6F8] hover:border-[#22A06B] hover:text-[#3CD08E]"
                          title="Open Google Maps turn-by-turn navigation"
                        >
                          <Navigation className="h-3 w-3" />
                          <span>Go</span>
                        </button>
                      ) : null}
                      {onOpenListing ? (
                        <button
                          type="button"
                          onClick={() => onOpenListing(marker.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#E59A24] px-2.5 py-1 text-[11px] font-semibold text-[#0D1012] hover:bg-[#F0AD3E]"
                        >
                          <span>Inspect</span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      <div className="pointer-events-none absolute left-3 top-3 z-[400] flex flex-wrap items-center gap-2">
        {onPickLocation ? (
          <div className="rounded-md border border-[#E59A24]/45 bg-[#0D1012]/90 px-2.5 py-1 text-[11px] font-medium text-[#F0AD3E] backdrop-blur">
            Click map or drag pin to set bay location
          </div>
        ) : null}
        {useOsmFallback ? (
          <div className="rounded-md border border-[#36434E] bg-[#0D1012]/90 px-2 py-0.5 font-mono text-[10px] text-[#9BA7B4]">
            OSM Tile Fallback
          </div>
        ) : null}
      </div>

      {activeRoute ? (
        <div className="absolute bottom-3 left-3 right-3 z-[400] flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#3B82F6]/45 bg-[#0D1012]/95 px-3 py-2 text-xs shadow-panel backdrop-blur">
          <div className="flex items-center gap-2 text-[#F4F6F8]">
            <RouteIcon className="h-3.5 w-3.5 text-[#3B82F6]" />
            <span>
              {activeRoute.targetName ? `To ${activeRoute.targetName}: ` : 'Route: '}
              <strong className="font-mono">{(activeRoute.distanceM / 1000).toFixed(1)} km</strong>
              {' · '}
              <span className="font-mono text-[#9BA7B4]">
                ~{Math.max(1, Math.round(activeRoute.durationSec / 60))} min
              </span>
              {activeRoute.provider === 'haversine' ? (
                <span className="ml-1.5 text-[10px] text-[#667380]">(est.)</span>
              ) : null}
            </span>
          </div>
          {onClearRoute ? (
            <button
              type="button"
              onClick={onClearRoute}
              className="inline-flex items-center gap-1 rounded border border-[#263038] bg-[#14191D] px-2 py-0.5 text-[11px] text-[#9BA7B4] hover:border-[#36434E] hover:text-[#F4F6F8]"
            >
              <X className="h-3 w-3" />
              <span>Clear</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
