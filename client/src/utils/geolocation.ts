export interface BrowserLocation {
  lat: number;
  lng: number;
  accuracyM: number;
}

export type GeolocationFailureCode =
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'POSITION_UNAVAILABLE'
  | 'TIMEOUT'
  | 'UNKNOWN';

export class GeolocationLookupError extends Error {
  constructor(
    public readonly code: GeolocationFailureCode,
    message: string
  ) {
    super(message);
    this.name = 'GeolocationLookupError';
  }
}

export type MinimalGeolocation = Pick<Geolocation, 'getCurrentPosition'>;
export type MinimalPermissions = Pick<Permissions, 'query'>;

export function getCurrentBrowserLocation(
  options: PositionOptions = {
    enableHighAccuracy: true,
    timeout: 10000,
    maximumAge: 60000,
  },
  geolocationApi?: MinimalGeolocation | null
): Promise<BrowserLocation> {
  const api =
    geolocationApi !== undefined
      ? geolocationApi
      : typeof navigator !== 'undefined'
        ? navigator.geolocation
        : null;

  if (!api || typeof api.getCurrentPosition !== 'function') {
    return Promise.reject(
      new GeolocationLookupError(
        'UNSUPPORTED',
        'Location services are not available in this browser or context.'
      )
    );
  }

  return new Promise<BrowserLocation>((resolve, reject) => {
    api.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude);
        const lng = Number(position.coords.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          reject(
            new GeolocationLookupError(
              'POSITION_UNAVAILABLE',
              'Received invalid GPS coordinates from your device.'
            )
          );
          return;
        }
        resolve({
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          accuracyM: Number.isFinite(position.coords.accuracy)
            ? Math.round(position.coords.accuracy)
            : 0,
        });
      },
      (error) => {
        switch (error?.code) {
          case 1:
            reject(
              new GeolocationLookupError(
                'PERMISSION_DENIED',
                'Location permission was denied. Allow browser location access or search manually.'
              )
            );
            break;
          case 2:
            reject(
              new GeolocationLookupError(
                'POSITION_UNAVAILABLE',
                'Your current location could not be determined right now.'
              )
            );
            break;
          case 3:
            reject(
              new GeolocationLookupError(
                'TIMEOUT',
                'Location lookup timed out. Try again or enter an area manually.'
              )
            );
            break;
          default:
            reject(
              new GeolocationLookupError(
                'UNKNOWN',
                error?.message || 'Unable to detect your current location.'
              )
            );
        }
      },
      options
    );
  });
}

export async function shouldAutoLocateOnMount(
  permissionsApi?: MinimalPermissions | null
): Promise<boolean> {
  const api =
    permissionsApi !== undefined
      ? permissionsApi
      : typeof navigator !== 'undefined'
        ? navigator.permissions
        : null;

  if (!api || typeof api.query !== 'function') {
    return true;
  }

  try {
    const status = await api.query({ name: 'geolocation' as PermissionName });
    return status.state !== 'denied';
  } catch {
    return true;
  }
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function hasMovedBeyondKm(
  prev: { lat: number; lng: number } | null | undefined,
  next: { lat: number; lng: number },
  thresholdKm = 0.3
): boolean {
  if (!prev) return true;
  return distanceKm(prev.lat, prev.lng, next.lat, next.lng) >= thresholdKm;
}

/**
 * Free keyless turn-by-turn Google Maps URL fallback for mobile & web handoff.
 */
export function buildGoogleMapsDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
}

export function watchBrowserLocation(
  onUpdate: (loc: BrowserLocation) => void,
  onError?: (err: GeolocationLookupError) => void,
  options: PositionOptions = { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
): () => void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return () => {};
  }

  const watchId = navigator.geolocation.watchPosition(
    (position) => {
      const lat = Number(position.coords.latitude);
      const lng = Number(position.coords.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      onUpdate({
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        accuracyM: Number.isFinite(position.coords.accuracy)
          ? Math.round(position.coords.accuracy)
          : 0,
      });
    },
    (error) => {
      if (!onError) return;
      const code =
        error?.code === 1
          ? 'PERMISSION_DENIED'
          : error?.code === 2
            ? 'POSITION_UNAVAILABLE'
            : error?.code === 3
              ? 'TIMEOUT'
              : 'UNKNOWN';
      onError(new GeolocationLookupError(code, error?.message || 'Unable to track location.'));
    },
    options
  );

  return () => {
    navigator.geolocation.clearWatch(watchId);
  };
}
