import { describe, expect, it, vi } from 'vitest';
import {
  GeolocationLookupError,
  buildGoogleMapsDirectionsUrl,
  distanceKm,
  getCurrentBrowserLocation,
  hasMovedBeyondKm,
  shouldAutoLocateOnMount,
} from '../geolocation';

describe('geolocation utilities', () => {
  it('resolves rounded browser coordinates and accuracy', async () => {
    const mockGeo = {
      getCurrentPosition: vi.fn((success: PositionCallback) => {
        success({
          coords: {
            latitude: 12.93519234,
            longitude: 77.62448091,
            accuracy: 24.7,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
          },
          timestamp: Date.now(),
        } as GeolocationPosition);
      }),
    };

    const result = await getCurrentBrowserLocation(undefined, mockGeo);
    expect(result).toEqual({
      lat: 12.935192,
      lng: 77.624481,
      accuracyM: 25,
    });
  });

  it('rejects with UNSUPPORTED when geolocation API is missing', async () => {
    await expect(getCurrentBrowserLocation(undefined, null)).rejects.toMatchObject({
      name: 'GeolocationLookupError',
      code: 'UNSUPPORTED',
    });
  });

  it('maps permission denied, unavailable, and timeout errors cleanly', async () => {
    const makeErrorGeo = (code: number) => ({
      getCurrentPosition: vi.fn((_s: PositionCallback, error: PositionErrorCallback) => {
        error({ code, message: 'err', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
      }),
    });

    await expect(getCurrentBrowserLocation(undefined, makeErrorGeo(1))).rejects.toBeInstanceOf(
      GeolocationLookupError
    );
    await expect(getCurrentBrowserLocation(undefined, makeErrorGeo(1))).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
    await expect(getCurrentBrowserLocation(undefined, makeErrorGeo(2))).rejects.toMatchObject({
      code: 'POSITION_UNAVAILABLE',
    });
    await expect(getCurrentBrowserLocation(undefined, makeErrorGeo(3))).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
  });

  it('skips auto-locate on mount when geolocation permission is denied', async () => {
    const deniedPerms = {
      query: vi.fn().mockResolvedValue({ state: 'denied' } as PermissionStatus),
    };
    const grantedPerms = {
      query: vi.fn().mockResolvedValue({ state: 'granted' } as PermissionStatus),
    };
    const throwingPerms = {
      query: vi.fn().mockRejectedValue(new Error('not supported')),
    };

    await expect(shouldAutoLocateOnMount(deniedPerms)).resolves.toBe(false);
    await expect(shouldAutoLocateOnMount(grantedPerms)).resolves.toBe(true);
    await expect(shouldAutoLocateOnMount(throwingPerms)).resolves.toBe(true);
    await expect(shouldAutoLocateOnMount(null)).resolves.toBe(true);
  });

  it('computes Haversine distance, 300m move threshold, and keyless Google Maps URL', () => {
    const origin = { lat: 12.9352, lng: 77.6245 };
    const tinyMove = { lat: 12.9355, lng: 77.6248 }; // ~47m
    const bigMove = { lat: 12.9402, lng: 77.6245 }; // ~556m

    expect(distanceKm(origin.lat, origin.lng, origin.lat, origin.lng)).toBe(0);
    expect(hasMovedBeyondKm(origin, tinyMove, 0.3)).toBe(false);
    expect(hasMovedBeyondKm(origin, bigMove, 0.3)).toBe(true);

    expect(buildGoogleMapsDirectionsUrl(12.9784, 77.6408)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=12.9784,77.6408&travelmode=driving'
    );
  });
});
