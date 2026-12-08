import { Coordinates } from '../utils/contracts/index';

export interface DrivingRoute {
  distanceM: number;
  durationSec: number;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][]; // [lng, lat][]
  };
  provider: 'osrm' | 'haversine' | 'google';
}

export interface MapsAdapter {
  geocode(address: string): Promise<Coordinates | null>;
  reverseGeocode(lat: number, lng: number): Promise<{ address: string; coordinates: Coordinates } | null>;
  autocomplete(input: string, sessionToken?: string): Promise<AutocompleteResult[]>;
  getPlaceDetails(placeId: string): Promise<PlaceDetails | null>;
  getRoute(origin: Coordinates, destination: Coordinates): Promise<DrivingRoute | null>;
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function buildEstimatedRoute(origin: Coordinates, destination: Coordinates): DrivingRoute {
  const distanceKm = haversineDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng);
  const distanceM = Math.max(10, Math.round(distanceKm * 1000));
  // Conservative urban driving estimate (~25 km/h average)
  const durationSec = Math.max(60, Math.round((distanceKm / 25) * 3600));
  return {
    distanceM,
    durationSec,
    geometry: {
      type: 'LineString',
      coordinates: [
        [origin.lng, origin.lat],
        [destination.lng, destination.lat],
      ],
    },
    provider: 'haversine',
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

export class GoogleMapsAdapter implements MapsAdapter {
  private apiKey: string;
  private baseUrl = 'https://maps.googleapis.com/maps/api';

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async geocode(address: string): Promise<Coordinates | null> {
    const url = `${this.baseUrl}/geocode/json?address=${encodeURIComponent(address)}&key=${this.apiKey}`;
    
    const response = await fetch(url);
    const data = (await response.json()) as any;

    if (data.status !== 'OK' || !data.results?.length) {
      return null;
    }

    const location = data.results[0].geometry.location;
    return { lat: location.lat, lng: location.lng };
  }

  async reverseGeocode(lat: number, lng: number): Promise<{ address: string; coordinates: Coordinates } | null> {
    const url = `${this.baseUrl}/geocode/json?latlng=${lat},${lng}&key=${this.apiKey}`;
    
    const response = await fetch(url);
    const data = (await response.json()) as any;

    if (data.status !== 'OK' || !data.results?.length) {
      return null;
    }

    return {
      address: data.results[0].formatted_address,
      coordinates: { lat, lng },
    };
  }

  async autocomplete(input: string, sessionToken?: string): Promise<AutocompleteResult[]> {
    const params = new URLSearchParams({
      input,
      key: this.apiKey,
      types: 'geocode',
      components: 'country:in', // India-only for MVP
    });

    if (sessionToken) {
      params.append('sessiontoken', sessionToken);
    }

    const url = `${this.baseUrl}/place/autocomplete/json?${params.toString()}`;
    
    const response = await fetch(url);
    const data = (await response.json()) as any;

    if (data.status !== 'OK') {
      return [];
    }

    return data.predictions.map((p: any) => ({
      placeId: p.place_id,
      description: p.description,
      structuredFormatting: {
        mainText: p.structured_formatting?.main_text || '',
        secondaryText: p.structured_formatting?.secondary_text || '',
      },
      types: p.types || [],
    }));
  }

  async getPlaceDetails(placeId: string): Promise<PlaceDetails | null> {
    const url = `${this.baseUrl}/place/details/json?place_id=${placeId}&fields=name,formatted_address,geometry,types&key=${this.apiKey}`;
    
    const response = await fetch(url);
    const data = (await response.json()) as any;

    if (data.status !== 'OK' || !data.result) {
      return null;
    }

    const result = data.result;
    return {
      placeId: result.place_id,
      name: result.name,
      formattedAddress: result.formatted_address,
      coordinates: {
        lat: result.geometry.location.lat,
        lng: result.geometry.location.lng,
      },
      types: result.types || [],
    };
  }

  async getRoute(origin: Coordinates, destination: Coordinates): Promise<DrivingRoute | null> {
    // Google Directions API requires billing-enabled API key; keep Google implementation preserved
    // const url = `${this.baseUrl}/directions/json?origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&key=${this.apiKey}`;
    // const response = await fetch(url); ...
    return buildEstimatedRoute(origin, destination);
  }
}

/**
 * Free OpenStreetMap Nominatim + OSRM Adapter Implementation (no API key or billing required)
 */
export class OsmMapsAdapter implements MapsAdapter {
  private osmPlaceCache = new Map<string, PlaceDetails>();

  async geocode(address: string): Promise<Coordinates | null> {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(
        address
      )}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'ParkShare/1.0 (https://parkshare.app)',
          'Accept-Language': 'en',
        },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return null;
      const items = (await res.json()) as Array<{ lat?: string; lon?: string }>;
      const first = items?.[0];
      if (!first?.lat || !first?.lon) return null;
      return { lat: Number(first.lat), lng: Number(first.lon) };
    } catch {
      return null;
    }
  }

  async reverseGeocode(lat: number, lng: number): Promise<{ address: string; coordinates: Coordinates } | null> {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(
        String(lat)
      )}&lon=${encodeURIComponent(String(lng))}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'ParkShare/1.0 (https://parkshare.app)',
          'Accept-Language': 'en',
        },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { display_name?: string };
      if (!data?.display_name) return null;
      return { address: data.display_name, coordinates: { lat, lng } };
    } catch {
      return null;
    }
  }

  async autocomplete(input: string): Promise<AutocompleteResult[]> {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&countrycodes=in&q=${encodeURIComponent(
        input
      )}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'ParkShare/1.0 (https://parkshare.app)',
          'Accept-Language': 'en',
        },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return [];
      const items = (await res.json()) as Array<{
        place_id?: string | number;
        display_name?: string;
        name?: string;
        lat?: string;
        lon?: string;
        type?: string;
      }>;
      if (!Array.isArray(items) || items.length === 0) return [];

      return items
        .filter((item) => item.display_name && item.lat && item.lon)
        .map((item) => {
          const placeId = `osm-${item.place_id}`;
          const parts = (item.display_name || '').split(',').map((s) => s.trim());
          const mainText = item.name || parts[0] || input;
          const secondaryText = parts.slice(1).join(', ') || 'India';
          const coordinates = { lat: Number(item.lat), lng: Number(item.lon) };

          this.osmPlaceCache.set(placeId, {
            placeId,
            name: mainText,
            formattedAddress: item.display_name!,
            coordinates,
            types: [item.type || 'place'],
          });

          return {
            placeId,
            description: item.display_name!,
            structuredFormatting: { mainText, secondaryText },
            types: [item.type || 'place'],
          };
        });
    } catch {
      return [];
    }
  }

  async getPlaceDetails(placeId: string): Promise<PlaceDetails | null> {
    return this.osmPlaceCache.get(placeId) ?? null;
  }

  async getRoute(origin: Coordinates, destination: Coordinates): Promise<DrivingRoute | null> {
    try {
      const url =
        `https://router.project-osrm.org/route/v1/driving/` +
        `${origin.lng},${origin.lat};${destination.lng},${destination.lat}` +
        `?overview=full&geometries=geojson`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'ParkShare/1.0 (https://parkshare.app)' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { type?: string; coordinates?: [number, number][] };
        }>;
      };
      const route = data?.routes?.[0];
      if (!route?.geometry?.coordinates?.length) return null;
      return {
        distanceM: Math.round(Number(route.distance ?? 0)),
        durationSec: Math.round(Number(route.duration ?? 0)),
        geometry: {
          type: 'LineString',
          coordinates: route.geometry.coordinates,
        },
        provider: 'osrm',
      };
    } catch {
      return null;
    }
  }
}

export class MockMapsAdapter implements MapsAdapter {
  async geocode(address: string): Promise<Coordinates | null> {
    if (address.toLowerCase().includes('bangalore') || address.toLowerCase().includes('bengaluru')) {
      return { lat: 12.9716, lng: 77.5946 };
    }
    if (address.toLowerCase().includes('mumbai')) {
      return { lat: 19.0760, lng: 72.8777 };
    }
    if (address.toLowerCase().includes('delhi')) {
      return { lat: 28.7041, lng: 77.1025 };
    }
    return { lat: 12.9716, lng: 77.5946 };
  }

  async reverseGeocode(lat: number, lng: number): Promise<{ address: string; coordinates: Coordinates } | null> {
    return {
      address: `Mock address near ${lat}, ${lng}`,
      coordinates: { lat, lng },
    };
  }

  async autocomplete(input: string): Promise<AutocompleteResult[]> {
    const suggestions = [
      { placeId: 'mock-1', description: `${input}, Bangalore, Karnataka, India`, structuredFormatting: { mainText: input, secondaryText: 'Bangalore, Karnataka, India' }, types: ['locality', 'political'] },
      { placeId: 'mock-2', description: `${input}, Mumbai, Maharashtra, India`, structuredFormatting: { mainText: input, secondaryText: 'Mumbai, Maharashtra, India' }, types: ['locality', 'political'] },
      { placeId: 'mock-3', description: `${input}, Delhi, India`, structuredFormatting: { mainText: input, secondaryText: 'Delhi, India' }, types: ['locality', 'political'] },
    ];
    return suggestions.filter(s => s.description.toLowerCase().includes(input.toLowerCase()));
  }

  async getPlaceDetails(placeId: string): Promise<PlaceDetails | null> {
    return {
      placeId,
      name: 'Mock Place',
      formattedAddress: 'Mock Address, Bangalore, Karnataka, India',
      coordinates: { lat: 12.9716, lng: 77.5946 },
      types: ['establishment'],
    };
  }

  async getRoute(origin: Coordinates, destination: Coordinates): Promise<DrivingRoute | null> {
    return buildEstimatedRoute(origin, destination);
  }
}

export function createMapsAdapter(config: { provider: 'google' | 'osm' | 'mock'; apiKey?: string }): MapsAdapter {
  // Commented Google priority fallback when no Google API billing is enabled:
  // Switch MAPS_PROVIDER=google and provide GOOGLE_MAPS_API_KEY in .env to enable GoogleMapsAdapter.
  if (config.provider === 'google' && config.apiKey) {
    return new GoogleMapsAdapter(config.apiKey);
  }
  if (config.provider === 'osm') {
    return new OsmMapsAdapter();
  }
  return new MockMapsAdapter();
}