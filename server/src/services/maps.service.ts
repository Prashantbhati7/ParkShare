import { Coordinates } from '../utils/contracts/index';
import { Container } from '../config/container';
import {
  AutocompleteResult,
  DrivingRoute,
  GoogleMapsAdapter,
  OsmMapsAdapter,
  PlaceDetails,
  buildEstimatedRoute,
} from './maps.adapter';

export interface MapsFacade {
  geocode(address: string): Promise<Coordinates | null>;
  reverseGeocode(lat: number, lng: number): Promise<{ address: string; coordinates: Coordinates } | null>;
  autocomplete(input: string, sessionToken?: string): Promise<AutocompleteResult[]>;
  getPlaceDetails(placeId: string): Promise<PlaceDetails | null>;
  getRoute(origin: Coordinates, destination: Coordinates): Promise<DrivingRoute>;
}

export function createMapsFacade(container: Container): MapsFacade {
  const useCases = new MapsUseCases(container);

  return {
    async geocode(address) { return useCases.geocode(address); },
    async reverseGeocode(lat, lng) { return useCases.reverseGeocode(lat, lng); },
    async autocomplete(input, sessionToken) { return useCases.autocomplete(input, sessionToken); },
    async getPlaceDetails(placeId) { return useCases.getPlaceDetails(placeId); },
    async getRoute(origin, destination) { return useCases.getRoute(origin, destination); },
  };
}

interface CityPreset {
  placeId: string;
  name: string;
  formattedAddress: string;
  secondaryText: string;
  coordinates: Coordinates;
  keywords: string[];
}

const CITY_PRESETS: CityPreset[] = [
  {
    placeId: 'preset-blr-koramangala',
    name: 'Koramangala',
    formattedAddress: 'Koramangala, Bengaluru, Karnataka 560034, India',
    secondaryText: 'Bengaluru, Karnataka, India',
    coordinates: { lat: 12.9352, lng: 77.6245 },
    keywords: ['koramangala', 'sony world', '5th block', '4th block'],
  },
  {
    placeId: 'preset-blr-indiranagar',
    name: 'Indiranagar',
    formattedAddress: 'Indiranagar, Bengaluru, Karnataka 560038, India',
    secondaryText: 'Bengaluru, Karnataka, India',
    coordinates: { lat: 12.9784, lng: 77.6408 },
    keywords: ['indiranagar', '100 feet road', 'cmh road'],
  },
  {
    placeId: 'preset-blr-mg-road',
    name: 'MG Road',
    formattedAddress: 'MG Road, Bengaluru, Karnataka 560001, India',
    secondaryText: 'Bengaluru, Karnataka, India',
    coordinates: { lat: 12.9756, lng: 77.6066 },
    keywords: ['mg road', 'mahatma gandhi road', 'brigade road', 'church street'],
  },
  {
    placeId: 'preset-blr-whitefield',
    name: 'Whitefield',
    formattedAddress: 'Whitefield, Bengaluru, Karnataka 560066, India',
    secondaryText: 'Bengaluru, Karnataka, India',
    coordinates: { lat: 12.9698, lng: 77.75 },
    keywords: ['whitefield', 'itpl', 'brookefield'],
  },
  {
    placeId: 'preset-blr-hsr',
    name: 'HSR Layout',
    formattedAddress: 'HSR Layout, Bengaluru, Karnataka 560102, India',
    secondaryText: 'Bengaluru, Karnataka, India',
    coordinates: { lat: 12.9121, lng: 77.6446 },
    keywords: ['hsr', 'hsr layout', '27th main'],
  },
  {
    placeId: 'preset-blr-jayanagar',
    name: 'Jayanagar',
    formattedAddress: 'Jayanagar, Bengaluru, Karnataka 560041, India',
    secondaryText: 'Bengaluru, Karnataka, India',
    coordinates: { lat: 12.9308, lng: 77.5838 },
    keywords: ['jayanagar', '4th block jayanagar'],
  },
  {
    placeId: 'preset-blr-ecity',
    name: 'Electronic City',
    formattedAddress: 'Electronic City, Bengaluru, Karnataka 560100, India',
    secondaryText: 'Bengaluru, Karnataka, India',
    coordinates: { lat: 12.8452, lng: 77.6602 },
    keywords: ['electronic city', 'ecity', 'infosys'],
  },
  {
    placeId: 'preset-blr-hebbal',
    name: 'Hebbal',
    formattedAddress: 'Hebbal, Bengaluru, Karnataka 560024, India',
    secondaryText: 'Bengaluru, Karnataka, India',
    coordinates: { lat: 13.0358, lng: 77.597 },
    keywords: ['hebbal', 'manyata', 'airport road'],
  },
  {
    placeId: 'preset-mumbai',
    name: 'Mumbai',
    formattedAddress: 'Mumbai, Maharashtra 400001, India',
    secondaryText: 'Maharashtra, India',
    coordinates: { lat: 19.076, lng: 72.8777 },
    keywords: ['mumbai', 'bandra', 'andheri', 'bombay'],
  },
  {
    placeId: 'preset-delhi',
    name: 'New Delhi',
    formattedAddress: 'New Delhi, Delhi 110001, India',
    secondaryText: 'Delhi, India',
    coordinates: { lat: 28.6139, lng: 77.209 },
    keywords: ['delhi', 'new delhi', 'connaught place', 'ncr'],
  },
  {
    placeId: 'preset-hyderabad',
    name: 'Hyderabad',
    formattedAddress: 'Hyderabad, Telangana 500001, India',
    secondaryText: 'Telangana, India',
    coordinates: { lat: 17.385, lng: 78.4867 },
    keywords: ['hyderabad', 'hitec', 'gachibowli', 'madhapur'],
  },
  {
    placeId: 'preset-blr-center',
    name: 'Bengaluru City Center',
    formattedAddress: 'Bengaluru, Karnataka 560001, India',
    secondaryText: 'Karnataka, India',
    coordinates: { lat: 12.9716, lng: 77.5946 },
    keywords: ['bengaluru', 'bangalore', 'blr', 'city center'],
  },
];

export class MapsUseCases {
  private googleAdapter: GoogleMapsAdapter | null;
  private osmAdapter: OsmMapsAdapter;

  constructor(private container: Container) {
    const apiKey = container.config.GOOGLE_MAPS_API_KEY;
    // Active free alternative: OsmMapsAdapter (Nominatim + OSRM, zero API key required).
    // When ready to switch back to Google Maps billing, set MAPS_PROVIDER=google + GOOGLE_MAPS_API_KEY.
    this.osmAdapter = new OsmMapsAdapter();
    this.googleAdapter =
      container.config.MAPS_PROVIDER === 'google' && apiKey ? new GoogleMapsAdapter(apiKey) : null;
  }

  private get logger() {
    return this.container.logger;
  }

  async geocode(address: string): Promise<Coordinates | null> {
    if (this.googleAdapter) {
      try {
        const res = await this.googleAdapter.geocode(address);
        if (res) return res;
      } catch (err) {
        this.logger.warn({ err, address }, 'Google geocode failed; falling back to OsmMapsAdapter/presets');
      }
    }

    const nominatim = await this.osmAdapter.geocode(address);
    if (nominatim) return nominatim;

    const preset = this.findPresetByQuery(address);
    return preset ? preset.coordinates : this.getDefaultPreset().coordinates;
  }

  async reverseGeocode(
    lat: number,
    lng: number
  ): Promise<{ address: string; coordinates: Coordinates } | null> {
    if (this.googleAdapter) {
      try {
        const res = await this.googleAdapter.reverseGeocode(lat, lng);
        if (res) return res;
      } catch (err) {
        this.logger.warn({ err, lat, lng }, 'Google reverseGeocode failed; falling back to OsmMapsAdapter/presets');
      }
    }

    const nominatim = await this.osmAdapter.reverseGeocode(lat, lng);
    if (nominatim) return nominatim;

    const nearest = this.findNearestPreset(lat, lng);
    return {
      address: `${nearest.name}, ${nearest.secondaryText}`,
      coordinates: { lat, lng },
    };
  }

  async autocomplete(input: string, sessionToken?: string): Promise<AutocompleteResult[]> {
    if (this.googleAdapter) {
      try {
        const res = await this.googleAdapter.autocomplete(input, sessionToken);
        if (res.length > 0) return res;
      } catch (err) {
        this.logger.warn({ err, input }, 'Google autocomplete failed; falling back to OsmMapsAdapter/presets');
      }
    }

    const nominatim = await this.osmAdapter.autocomplete(input);
    if (nominatim.length > 0) return nominatim;

    return this.presetAutocomplete(input);
  }

  async getRoute(origin: Coordinates, destination: Coordinates): Promise<DrivingRoute> {
    // When Google Maps API billing is enabled:
    // if (this.googleAdapter) {
    //   const googleRoute = await this.googleAdapter.getRoute(origin, destination);
    //   if (googleRoute) return googleRoute;
    // }
    const osrmRoute = await this.osmAdapter.getRoute(origin, destination);
    if (osrmRoute) return osrmRoute;

    return buildEstimatedRoute(origin, destination);
  }

  private getDefaultPreset(): CityPreset {
    return CITY_PRESETS.find((p) => p.placeId === 'preset-blr-center') ?? CITY_PRESETS[0]!;
  }

  async getPlaceDetails(placeId: string): Promise<PlaceDetails | null> {
    if (placeId.startsWith('preset-')) {
      const preset = CITY_PRESETS.find((p) => p.placeId === placeId);
      if (preset) {
        return {
          placeId: preset.placeId,
          name: preset.name,
          formattedAddress: preset.formattedAddress,
          coordinates: preset.coordinates,
          types: ['locality', 'political'],
        };
      }
    }

    const cachedOsm = await this.osmAdapter.getPlaceDetails(placeId);
    if (cachedOsm) {
      return cachedOsm;
    }

    if (placeId.startsWith('osm-')) {
      return null;
    }

    if (this.googleAdapter && !placeId.startsWith('osm-')) {
      try {
        const res = await this.googleAdapter.getPlaceDetails(placeId);
        if (res) return res;
      } catch (err) {
        this.logger.warn({ err, placeId }, 'Google placeDetails failed; falling back to preset');
      }
    }

    const fallback = this.getDefaultPreset();
    return {
      placeId,
      name: fallback.name,
      formattedAddress: fallback.formattedAddress,
      coordinates: fallback.coordinates,
      types: ['locality'],
    };
  }

  private findPresetByQuery(query: string): CityPreset | null {
    const q = query.trim().toLowerCase();
    if (!q) return this.getDefaultPreset();

    // Pass 1: Match specific neighborhoods/cities by exact name or dedicated keywords before generic city center
    const directMatch = CITY_PRESETS.find(
      (p) =>
        q.includes(p.name.toLowerCase()) ||
        p.name.toLowerCase().includes(q) ||
        p.keywords.some((kw) => q.includes(kw))
    );
    if (directMatch) return directMatch;

    return (
      CITY_PRESETS.find(
        (p) =>
          p.formattedAddress.toLowerCase().includes(q) ||
          p.keywords.some((kw) => kw.includes(q))
      ) ?? null
    );
  }

  private findNearestPreset(lat: number, lng: number): CityPreset {
    let best = CITY_PRESETS[0]!;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const preset of CITY_PRESETS) {
      const dLat = preset.coordinates.lat - lat;
      const dLng = preset.coordinates.lng - lng;
      const dist = dLat * dLat + dLng * dLng;
      if (dist < bestDist) {
        bestDist = dist;
        best = preset;
      }
    }
    return best;
  }

  private presetAutocomplete(input: string): AutocompleteResult[] {
    const q = input.trim().toLowerCase();
    const matches = CITY_PRESETS.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.formattedAddress.toLowerCase().includes(q) ||
        p.keywords.some((kw) => kw.includes(q) || q.includes(kw))
    );

    const list = matches.length > 0 ? matches : CITY_PRESETS.slice(0, 3);
    return list.map((p) => ({
      placeId: p.placeId,
      description: p.formattedAddress,
      structuredFormatting: {
        mainText: p.name,
        secondaryText: p.secondaryText,
      },
      types: ['locality', 'political'],
    }));
  }
}
