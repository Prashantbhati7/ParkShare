import type {
  DisputeStatus,
  Listing,
  ListingStatus,
  PayoutStatus,
  PhotoKind,
} from '../services/api';

export const WEEKDAY_OPTIONS: Array<{ value: number; label: string; short: string }> = [
  { value: 1, label: 'Monday', short: 'Mon' },
  { value: 2, label: 'Tuesday', short: 'Tue' },
  { value: 3, label: 'Wednesday', short: 'Wed' },
  { value: 4, label: 'Thursday', short: 'Thu' },
  { value: 5, label: 'Friday', short: 'Fri' },
  { value: 6, label: 'Saturday', short: 'Sat' },
  { value: 0, label: 'Sunday', short: 'Sun' },
];

export const PHOTO_KIND_LABELS: Record<PhotoKind, string> = {
  ENTRANCE: 'Entrance / Gate',
  SPACE: 'Parking Bay',
  STREET: 'Street View',
  LANDMARK: 'Nearby Landmark',
  RESTRICTION: 'Signage / Clearance',
};

export function rupeesInputToPaise(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.round(parsed * 100);
}

export function paiseToRupeesInput(paise: number | null | undefined): string {
  if (typeof paise !== 'number' || !Number.isFinite(paise) || paise <= 0) {
    return '';
  }
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function formatMinuteOfDay(min: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(min)));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function buildQuarterHourOptions(): Array<{ value: number; label: string }> {
  const options: Array<{ value: number; label: string }> = [];
  for (let min = 0; min <= 1440; min += 15) {
    options.push({ value: min, label: formatMinuteOfDay(min) });
  }
  return options;
}

export const QUARTER_HOUR_OPTIONS = buildQuarterHourOptions();

export function getListingStatusMeta(status: ListingStatus): {
  label: string;
  variant: 'neutral' | 'amber' | 'emerald' | 'crimson';
} {
  switch (status) {
    case 'ACTIVE':
      return { label: 'Active', variant: 'emerald' };
    case 'PENDING_REVIEW':
      return { label: 'Pending Review', variant: 'amber' };
    case 'DRAFT':
      return { label: 'Draft', variant: 'neutral' };
    case 'PAUSED':
      return { label: 'Paused', variant: 'neutral' };
    case 'REJECTED':
      return { label: 'Rejected', variant: 'crimson' };
    case 'ARCHIVED':
      return { label: 'Archived', variant: 'neutral' };
  }
}

export function getPayoutStatusMeta(status: PayoutStatus): {
  label: string;
  variant: 'neutral' | 'amber' | 'emerald' | 'crimson';
} {
  switch (status) {
    case 'PAID':
      return { label: 'Paid', variant: 'emerald' };
    case 'ELIGIBLE':
      return { label: 'Eligible', variant: 'amber' };
    case 'SCHEDULED':
      return { label: 'Scheduled', variant: 'neutral' };
    case 'PROCESSING':
      return { label: 'Processing', variant: 'amber' };
    case 'ON_HOLD':
      return { label: 'On Hold', variant: 'amber' };
    case 'FAILED':
      return { label: 'Failed', variant: 'crimson' };
    case 'REVERSED':
      return { label: 'Reversed', variant: 'crimson' };
  }
}

export function getDisputeStatusMeta(status: DisputeStatus): {
  label: string;
  variant: 'neutral' | 'amber' | 'emerald' | 'crimson';
} {
  switch (status) {
    case 'OPEN':
      return { label: 'Open', variant: 'crimson' };
    case 'UNDER_REVIEW':
      return { label: 'Under Review', variant: 'amber' };
    case 'RESOLVED_RENTER':
      return { label: 'Resolved (Renter)', variant: 'emerald' };
    case 'RESOLVED_HOST':
      return { label: 'Resolved (Host)', variant: 'emerald' };
    case 'RESOLVED_SPLIT':
      return { label: 'Resolved (Split)', variant: 'neutral' };
  }
}

export interface PublishChecklistItem {
  key: string;
  label: string;
  satisfied: boolean;
}

export function evaluateListingReadiness(
  listing: Listing | null | undefined,
  flags: { kycVerified: boolean; payoutVerified: boolean }
): { canSubmit: boolean; items: PublishChecklistItem[] } {
  if (!listing) {
    return { canSubmit: false, items: [] };
  }

  const readyPhotos = (listing.photos ?? []).filter((p) => p.status === 'READY');
  const hasEntrance = readyPhotos.some((p) => p.kind === 'ENTRANCE');
  const hasSpacePhoto = readyPhotos.some((p) => p.kind === 'SPACE');
  const activeSpaces = (listing.spaces ?? []).filter((s) => s.isActive);
  const rules = listing.availabilityRules ?? [];

  const hasValidPricing =
    (listing.pricingPolicy === 'HOURLY' && Boolean(listing.hourlyRatePaise && listing.hourlyRatePaise > 0)) ||
    (listing.pricingPolicy === 'DAILY' && Boolean(listing.dailyRatePaise && listing.dailyRatePaise > 0)) ||
    (listing.pricingPolicy === 'HYBRID' &&
      Boolean(
        listing.hourlyRatePaise &&
          listing.hourlyRatePaise > 0 &&
          listing.dailyRatePaise &&
          listing.dailyRatePaise > 0
      ));

  const items: PublishChecklistItem[] = [
    {
      key: 'spaces',
      label: 'At least 1 active physical bay (e.g. P-101)',
      satisfied: activeSpaces.length >= 1,
    },
    {
      key: 'rules',
      label: 'At least 1 weekly availability schedule rule',
      satisfied: rules.length >= 1,
    },
    {
      key: 'photo-kinds',
      label: 'Entrance & Parking Bay photos uploaded',
      satisfied: hasEntrance && hasSpacePhoto,
    },
    {
      key: 'photo-count',
      label: `Minimum 3 photos ready (${readyPhotos.length}/3)`,
      satisfied: readyPhotos.length >= 3,
    },
    {
      key: 'pricing',
      label: `Valid rate configured for ${listing.pricingPolicy} policy`,
      satisfied: hasValidPricing,
    },
    {
      key: 'kyc',
      label: 'Host identity KYC verified',
      satisfied: flags.kycVerified,
    },
    {
      key: 'payout',
      label: 'Host payout bank account verified',
      satisfied: flags.payoutVerified,
    },
  ];

  return {
    canSubmit: items.every((item) => item.satisfied),
    items,
  };
}

function toUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return globalThis.btoa(binary);
}

function buildParkingPresetSvgDataUrl(opts: {
  title: string;
  tag: string;
  accent: string;
  bayLabel: string;
}): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
  <rect width="800" height="500" fill="#0D1012"/>
  <rect x="28" y="28" width="744" height="444" rx="20" fill="#14191D" stroke="#263038" stroke-width="3"/>
  <g stroke="#263038" stroke-width="4" stroke-dasharray="14 10">
    <line x1="180" y1="90" x2="180" y2="410"/>
    <line x1="620" y1="90" x2="620" y2="410"/>
  </g>
  <rect x="220" y="120" width="360" height="240" rx="16" fill="#1B2228" stroke="${opts.accent}" stroke-width="3"/>
  <text x="400" y="218" text-anchor="middle" fill="${opts.accent}" font-family="monospace" font-size="56" font-weight="700">${opts.bayLabel}</text>
  <text x="400" y="268" text-anchor="middle" fill="#F4F6F8" font-family="sans-serif" font-size="24" font-weight="600">${opts.title}</text>
  <rect x="315" y="294" width="170" height="34" rx="17" fill="${opts.accent}" fill-opacity="0.16" stroke="${opts.accent}" stroke-width="1.5"/>
  <text x="400" y="317" text-anchor="middle" fill="${opts.accent}" font-family="monospace" font-size="14" font-weight="700">${opts.tag}</text>
  <text x="56" y="72" fill="#9BA7B4" font-family="monospace" font-size="15">PARKSHARE VERIFIED BAY VIEW</text>
</svg>`;
  return `data:image/svg+xml;base64,${toUtf8Base64(svg)}`;
}

export interface PresetParkingPhoto {
  id: string;
  label: string;
  kind: PhotoKind;
  filename: string;
  dataUrl: string;
}

export const PRESET_PARKING_PHOTOS: PresetParkingPhoto[] = [
  {
    id: 'preset-entrance',
    label: 'Gated Entry Ramp',
    kind: 'ENTRANCE',
    filename: 'preset-entrance-gate.svg',
    dataUrl: buildParkingPresetSvgDataUrl({
      title: 'Gated Security Entrance',
      tag: 'ENTRANCE GATE',
      accent: '#E59A24',
      bayLabel: 'GATE A',
    }),
  },
  {
    id: 'preset-covered-bay',
    label: 'Covered Bay P-101',
    kind: 'SPACE',
    filename: 'preset-covered-bay.svg',
    dataUrl: buildParkingPresetSvgDataUrl({
      title: 'Covered Reserved Bay',
      tag: 'PARKING SPACE',
      accent: '#22A06B',
      bayLabel: 'P-101',
    }),
  },
  {
    id: 'preset-street-approach',
    label: 'Street Approach View',
    kind: 'STREET',
    filename: 'preset-street-approach.svg',
    dataUrl: buildParkingPresetSvgDataUrl({
      title: 'Main Road Approach',
      tag: 'STREET VIEW',
      accent: '#9BA7B4',
      bayLabel: '100 FT',
    }),
  },
  {
    id: 'preset-landmark',
    label: 'Basement Pillar Marker',
    kind: 'LANDMARK',
    filename: 'preset-landmark-pillar.svg',
    dataUrl: buildParkingPresetSvgDataUrl({
      title: 'CCTV & Pillar Landmark',
      tag: 'LANDMARK',
      accent: '#F0AD3E',
      bayLabel: 'B1-04',
    }),
  },
];
