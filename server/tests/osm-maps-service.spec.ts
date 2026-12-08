import { OsmMapsAdapter, haversineDistanceKm } from '../src/services/maps.adapter';
import { MapsUseCases } from '../src/services/maps.service';

describe('OsmMapsAdapter & OSRM driving route service', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('computes accurate haversineDistanceKm between Koramangala and Indiranagar', () => {
    const km = haversineDistanceKm(12.9352, 77.6245, 12.9784, 77.6408);
    expect(km).toBeGreaterThan(4.5);
    expect(km).toBeLessThan(6.0);
  });

  it('implements MapsAdapter geocode, reverseGeocode, autocomplete, getPlaceDetails, and OSRM getRoute', async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('router.project-osrm.org/route/v1/driving')) {
        return {
          ok: true,
          json: async () => ({
            code: 'Ok',
            routes: [
              {
                distance: 5120,
                duration: 840,
                geometry: {
                  type: 'LineString',
                  coordinates: [
                    [77.6245, 12.9352],
                    [77.632, 12.955],
                    [77.6408, 12.9784],
                  ],
                },
              },
            ],
          }),
        } as Response;
      }

      if (url.includes('nominatim.openstreetmap.org/reverse')) {
        return {
          ok: true,
          json: async () => ({ display_name: 'Koramangala 4th Block, Bengaluru' }),
        } as Response;
      }

      return {
        ok: true,
        json: async () => [
          {
            place_id: 9001,
            display_name: 'Indiranagar, Bengaluru, Karnataka, India',
            name: 'Indiranagar',
            lat: '12.9784',
            lon: '77.6408',
            type: 'suburb',
          },
        ],
      } as Response;
    }) as any;

    const adapter = new OsmMapsAdapter();

    const coords = await adapter.geocode('Indiranagar');
    expect(coords).toEqual({ lat: 12.9784, lng: 77.6408 });

    const rev = await adapter.reverseGeocode(12.9352, 77.6245);
    expect(rev).toEqual({
      address: 'Koramangala 4th Block, Bengaluru',
      coordinates: { lat: 12.9352, lng: 77.6245 },
    });

    const predictions = await adapter.autocomplete('Indiranagar');
    expect(predictions[0]?.placeId).toBe('osm-9001');

    const details = await adapter.getPlaceDetails('osm-9001');
    expect(details?.coordinates).toEqual({ lat: 12.9784, lng: 77.6408 });

    const route = await adapter.getRoute(
      { lat: 12.9352, lng: 77.6245 },
      { lat: 12.9784, lng: 77.6408 }
    );
    expect(route).toEqual({
      distanceM: 5120,
      durationSec: 840,
      geometry: {
        type: 'LineString',
        coordinates: [
          [77.6245, 12.9352],
          [77.632, 12.955],
          [77.6408, 12.9784],
        ],
      },
      provider: 'osrm',
    });
  });

  it('falls back cleanly to estimated straight-line route when OSRM fails', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('network unreachable')) as any;

    const container: any = {
      config: { MAPS_PROVIDER: 'osm', GOOGLE_MAPS_API_KEY: '' },
      logger: { warn: jest.fn(), debug: jest.fn(), info: jest.fn(), error: jest.fn() },
    };
    const maps = new MapsUseCases(container);

    const route = await maps.getRoute(
      { lat: 12.9352, lng: 77.6245 },
      { lat: 12.9784, lng: 77.6408 }
    );

    expect(route.provider).toBe('haversine');
    expect(route.distanceM).toBeGreaterThan(4500);
    expect(route.durationSec).toBeGreaterThan(300);
    expect(route.geometry.type).toBe('LineString');
    expect(route.geometry.coordinates).toEqual([
      [77.6245, 12.9352],
      [77.6408, 12.9784],
    ]);
  });
});
