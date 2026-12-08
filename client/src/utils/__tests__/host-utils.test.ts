import { describe, expect, it } from 'vitest';
import {
  evaluateListingReadiness,
  formatMinuteOfDay,
  paiseToRupeesInput,
  PRESET_PARKING_PHOTOS,
  rupeesInputToPaise,
} from '../hostUtils';
import type { Listing } from '../../services/api';

describe('hostUtils', () => {
  it('converts rupee strings cleanly to integer paise without floats', () => {
    expect(rupeesInputToPaise('40')).toBe(4000);
    expect(rupeesInputToPaise('49.99')).toBe(4999);
    expect(rupeesInputToPaise('19.99')).toBe(1999);
    expect(rupeesInputToPaise('  350.5  ')).toBe(35050);
    expect(rupeesInputToPaise('')).toBeUndefined();
    expect(rupeesInputToPaise('-10')).toBeUndefined();
    expect(rupeesInputToPaise('abc')).toBeUndefined();
  });

  it('formats paise back to clean rupee input strings', () => {
    expect(paiseToRupeesInput(4000)).toBe('40');
    expect(paiseToRupeesInput(4550)).toBe('45.5');
    expect(paiseToRupeesInput(null)).toBe('');
    expect(paiseToRupeesInput(0)).toBe('');
  });

  it('formats minute of day into HH:MM', () => {
    expect(formatMinuteOfDay(0)).toBe('00:00');
    expect(formatMinuteOfDay(510)).toBe('08:30');
    expect(formatMinuteOfDay(1440)).toBe('24:00');
  });

  it('provides offline-safe SVG preset parking photos with ENTRANCE and SPACE kinds', () => {
    expect(PRESET_PARKING_PHOTOS.length).toBeGreaterThanOrEqual(3);
    const kinds = PRESET_PARKING_PHOTOS.map((p) => p.kind);
    expect(kinds).toContain('ENTRANCE');
    expect(kinds).toContain('SPACE');
    for (const preset of PRESET_PARKING_PHOTOS) {
      expect(preset.dataUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);
    }
  });

  it('evaluates publish readiness checklist accurately', () => {
    const baseListing: Listing = {
      id: 'listing-1',
      hostId: 'host-1',
      title: 'Koramangala Covered Bay',
      description: 'Safe bay',
      parkingType: 'COVERED',
      status: 'DRAFT',
      publicLocation: { type: 'Point', coordinates: [77.6245, 12.9352] },
      addressLine: '100 Feet Road, Koramangala',
      city: 'Bengaluru',
      postalCode: '560034',
      timezone: 'Asia/Kolkata',
      allowedVehicleClasses: ['HATCHBACK', 'SEDAN'],
      maxHeightCm: null,
      maxWidthCm: null,
      maxLengthCm: null,
      hasEvCharging: false,
      hasCctv: true,
      hasGuard: false,
      hasLighting: true,
      hasGate: true,
      isAccessible: false,
      isIndoor: true,
      minDurationMin: 60,
      maxDurationMin: 10080,
      advanceLimitDays: 60,
      minNoticeMin: 15,
      bufferMin: 15,
      pricingPolicy: 'HOURLY',
      hourlyRatePaise: 5000,
      dailyRatePaise: null,
      weeklyRatePaise: null,
      hostGstApplicable: false,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      spaces: [{ id: 's1', listingId: 'listing-1', label: 'P-101', isActive: true }],
      availabilityRules: [{ id: 'r1', listingId: 'listing-1', weekday: 1, startMin: 480, endMin: 1320 }],
      photos: [
        { id: 'p1', listingId: 'listing-1', kind: 'ENTRANCE', objectKey: 'a.svg', status: 'READY', sortOrder: 0 },
        { id: 'p2', listingId: 'listing-1', kind: 'SPACE', objectKey: 'b.svg', status: 'READY', sortOrder: 1 },
        { id: 'p3', listingId: 'listing-1', kind: 'STREET', objectKey: 'c.svg', status: 'READY', sortOrder: 2 },
      ],
    };

    const ready = evaluateListingReadiness(baseListing, { kycVerified: true, payoutVerified: true });
    expect(ready.canSubmit).toBe(true);

    const missingPhoto = evaluateListingReadiness(
      { ...baseListing, photos: baseListing.photos!.slice(0, 2) },
      { kycVerified: true, payoutVerified: true }
    );
    expect(missingPhoto.canSubmit).toBe(false);
    expect(missingPhoto.items.find((i) => i.key === 'photo-count')?.satisfied).toBe(false);
  });
});
