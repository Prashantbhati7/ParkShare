import { existsSync } from 'fs';
import { resolve } from 'path';
import { Prisma, PrismaClient } from '@prisma/client';
import { generateBookingCode, generateId, generateQrSecret } from '../src/utils/ids';

// Load root .env when invoked directly without sourcing environment variables
if (!process.env.DATABASE_URL) {
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../.env'),
    resolve(__dirname, '../../.env'),
  ];
  for (const envPath of candidates) {
    if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envPath);
      break;
    }
  }
}

const prisma = new PrismaClient();

interface SeedListingInput {
  title: string;
  description: string;
  parkingType: 'OPEN' | 'COVERED' | 'GARAGE' | 'BASEMENT' | 'DRIVEWAY' | 'MULTI_LEVEL';
  status: 'DRAFT' | 'PENDING_REVIEW' | 'ACTIVE' | 'PAUSED' | 'REJECTED' | 'ARCHIVED';
  lat: number;
  lng: number;
  addressLine: string;
  postalCode: string;
  entryInstructions: string;
  allowedVehicleClasses: Array<'TWO_WHEELER' | 'HATCHBACK' | 'SEDAN' | 'SUV' | 'LARGE'>;
  maxHeightCm: number | null;
  maxWidthCm: number | null;
  maxLengthCm: number | null;
  hasEvCharging: boolean;
  hasCctv: boolean;
  hasGuard: boolean;
  hasLighting: boolean;
  hasGate: boolean;
  isAccessible: boolean;
  isIndoor: boolean;
  bufferMin: number;
  pricingPolicy: 'HOURLY' | 'DAILY' | 'HYBRID';
  hourlyRatePaise: number;
  dailyRatePaise: number;
  weeklyRatePaise: number;
  photoLabel: string;
  is24x7?: boolean;
}

async function main() {
  console.log('🌱 Seeding database...');

  if (process.env.NODE_ENV !== 'production') {
    await cleanDatabase();
  }

  const now = new Date();

  const renter = await createUser({
    phone: '+919999999999',
    email: 'renter@parkshare.test',
    fullName: 'Demo Renter',
    phoneVerified: true,
    emailVerified: true,
    kycStatus: 'VERIFIED',
  });

  const host = await createUser({
    phone: '+918888888888',
    email: 'host@parkshare.test',
    fullName: 'Demo Host',
    phoneVerified: true,
    emailVerified: true,
    kycStatus: 'VERIFIED',
  });

  const admin = await createUser({
    phone: '+917777777777',
    email: 'admin@parkshare.test',
    fullName: 'Demo Admin',
    phoneVerified: true,
    emailVerified: true,
    kycStatus: 'VERIFIED',
  });

  await prisma.hostProfile.create({
    data: {
      userId: host.id,
      payoutProviderAccountId: 'acc_demo_host_001',
      payoutStatus: 'VERIFIED',
      gstRegistered: false,
      reliabilityScore: 1.0,
    },
  });

  const hatchback = await prisma.vehicle.create({
    data: {
      id: generateId(),
      ownerId: renter.id,
      registrationNo: 'KA01AB1234',
      class: 'HATCHBACK',
      heightCm: 155,
      widthCm: 170,
      lengthCm: 390,
      verifiedAt: now,
    },
  });

  const sedan = await prisma.vehicle.create({
    data: {
      id: generateId(),
      ownerId: renter.id,
      registrationNo: 'KA05CD5678',
      class: 'SEDAN',
      heightCm: 150,
      widthCm: 178,
      lengthCm: 450,
      verifiedAt: now,
    },
  });

  const listingInputs: SeedListingInput[] = [
    {
      title: 'Covered Parking near Koramangala 5th Block',
      description:
        'Secure covered parking space in a gated residential complex. 24/7 CCTV, security guard, and easy entry off 80 Feet Road.',
      parkingType: 'COVERED',
      status: 'ACTIVE',
      lat: 12.9352,
      lng: 77.6245,
      addressLine: '123, 5th Block, Koramangala',
      postalCode: '560095',
      entryInstructions:
        'Enter through Gate 2, show booking code at security booth, take left to bays P-101 to P-103.',
      allowedVehicleClasses: ['TWO_WHEELER', 'HATCHBACK', 'SEDAN'],
      maxHeightCm: 210,
      maxWidthCm: 190,
      maxLengthCm: 500,
      hasEvCharging: false,
      hasCctv: true,
      hasGuard: true,
      hasLighting: true,
      hasGate: true,
      isAccessible: false,
      isIndoor: true,
      bufferMin: 15,
      pricingPolicy: 'HOURLY',
      hourlyRatePaise: 4000,
      dailyRatePaise: 30000,
      weeklyRatePaise: 150000,
      photoLabel: 'Koramangala',
      is24x7: true,
    },
    {
      title: 'Basement EV Spot — 100 Feet Road, Indiranagar',
      description:
        'Shaded basement bay with 7.4kW AC EV charger, boom barrier access, and lift connectivity near 100 Feet Road.',
      parkingType: 'BASEMENT',
      status: 'ACTIVE',
      lat: 12.9784,
      lng: 77.6408,
      addressLine: '48, 100 Feet Road, Indiranagar',
      postalCode: '560038',
      entryInstructions:
        'Take the basement ramp beside the main lobby. Scan QR pass at the barrier.',
      allowedVehicleClasses: ['HATCHBACK', 'SEDAN', 'SUV'],
      maxHeightCm: 220,
      maxWidthCm: 205,
      maxLengthCm: 520,
      hasEvCharging: true,
      hasCctv: true,
      hasGuard: true,
      hasLighting: true,
      hasGate: true,
      isAccessible: true,
      isIndoor: true,
      bufferMin: 15,
      pricingPolicy: 'HYBRID',
      hourlyRatePaise: 5000,
      dailyRatePaise: 35000,
      weeklyRatePaise: 180000,
      photoLabel: 'Indiranagar',
    },
    {
      title: 'Multi-Level Hub near MG Road Metro',
      description:
        'Commercial multi-level parking structure 200m from MG Road Metro station. Supports SUVs and EV charging.',
      parkingType: 'MULTI_LEVEL',
      status: 'ACTIVE',
      lat: 12.9756,
      lng: 77.6066,
      addressLine: '18, Church Street Cross, MG Road',
      postalCode: '560001',
      entryInstructions:
        'Enter via Church Street Cross lane, proceed to Level 2 yellow zone.',
      allowedVehicleClasses: ['TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'LARGE'],
      maxHeightCm: 240,
      maxWidthCm: 220,
      maxLengthCm: 550,
      hasEvCharging: true,
      hasCctv: true,
      hasGuard: true,
      hasLighting: true,
      hasGate: true,
      isAccessible: true,
      isIndoor: true,
      bufferMin: 0,
      pricingPolicy: 'HYBRID',
      hourlyRatePaise: 6000,
      dailyRatePaise: 42000,
      weeklyRatePaise: 210000,
      photoLabel: 'MG+Road',
      is24x7: true,
    },
    {
      title: 'Open Courtyard Parking — HSR Sector 2',
      description:
        'Spacious paved open courtyard with perimeter lighting and night gate lock, ideal for full-day commuters in HSR Layout.',
      parkingType: 'OPEN',
      status: 'ACTIVE',
      lat: 12.9121,
      lng: 77.6446,
      addressLine: '204, 27th Main Road, HSR Layout Sector 2',
      postalCode: '560102',
      entryInstructions:
        'Pull into the side driveway next to the yellow gate and park in marked bay.',
      allowedVehicleClasses: ['TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV'],
      maxHeightCm: null,
      maxWidthCm: 210,
      maxLengthCm: 530,
      hasEvCharging: false,
      hasCctv: true,
      hasGuard: false,
      hasLighting: true,
      hasGate: true,
      isAccessible: false,
      isIndoor: false,
      bufferMin: 15,
      pricingPolicy: 'DAILY',
      hourlyRatePaise: 3000,
      dailyRatePaise: 22000,
      weeklyRatePaise: 110000,
      photoLabel: 'HSR+Layout',
    },
    {
      title: 'Private Garage near ITPL Main Road, Whitefield',
      description:
        'Enclosed private garage minutes from ITPL tech parks with EV socket and CCTV monitoring. Pending admin approval.',
      parkingType: 'GARAGE',
      status: 'PENDING_REVIEW',
      lat: 12.9698,
      lng: 77.75,
      addressLine: '77, ITPL Main Road, Brookefield, Whitefield',
      postalCode: '560066',
      entryInstructions:
        'Call host intercom 101 at main gate to open roller shutter.',
      allowedVehicleClasses: ['HATCHBACK', 'SEDAN', 'SUV'],
      maxHeightCm: 205,
      maxWidthCm: 195,
      maxLengthCm: 500,
      hasEvCharging: true,
      hasCctv: true,
      hasGuard: true,
      hasLighting: true,
      hasGate: true,
      isAccessible: false,
      isIndoor: true,
      bufferMin: 15,
      pricingPolicy: 'HOURLY',
      hourlyRatePaise: 3500,
      dailyRatePaise: 26000,
      weeklyRatePaise: 130000,
      photoLabel: 'Whitefield',
    },
  ];

  const createdListings: Array<{ id: string; spaces: Array<{ id: string; label: string }> }> = [];

  for (const input of listingInputs) {
    const listingId = await createListing(host.id, input);
    const spaces = await createSpaces(listingId);
    await createAvailability(listingId, input.is24x7 ?? false);
    await createPhotos(listingId, input.photoLabel);
    await createApprovedDocument(listingId, admin.id, now);
    createdListings.push({ id: listingId, spaces });
  }

  const koramangala = createdListings[0]!;
  const indiranagar = createdListings[1]!;

  // Upcoming CONFIRMED booking (tomorrow 10:00–12:00 IST = 04:30–06:30 UTC)
  const confirmedStart = utcSlotOffsetDays(1, 4, 30);
  const confirmedEnd = utcSlotOffsetDays(1, 6, 30);
  const confirmedBookingId = await createSeedBooking({
    listingId: koramangala.id,
    spaceId: koramangala.spaces[0]!.id,
    renterId: renter.id,
    vehicleId: hatchback.id,
    startAt: confirmedStart,
    endAt: confirmedEnd,
    bufferMin: 15,
    status: 'CONFIRMED',
    basePaise: 8000,
    serviceFeePaise: 1500,
    gstPaise: 270,
    totalPaise: 9770,
    hostPayoutPaise: 6800,
    strategy: 'HOURLY',
  });

  await prisma.bookingEvent.createMany({
    data: [
      {
        bookingId: confirmedBookingId,
        fromStatus: null,
        toStatus: 'PENDING_PAYMENT',
        actorType: 'RENTER',
        actorId: renter.id,
        reason: 'Booking hold created',
      },
      {
        bookingId: confirmedBookingId,
        fromStatus: 'PENDING_PAYMENT',
        toStatus: 'CONFIRMED',
        actorType: 'SYSTEM',
        actorId: null,
        reason: 'Payment captured',
      },
    ],
  });

  await prisma.payment.create({
    data: {
      id: generateId(),
      bookingId: confirmedBookingId,
      provider: 'RAZORPAY',
      providerOrderId: 'order_demo_confirmed_001',
      providerPaymentId: 'pay_demo_confirmed_001',
      amountPaise: 9770n,
      currency: 'INR',
      status: 'CAPTURED',
      method: 'upi',
      capturedAt: now,
    },
  });

  // Historical COMPLETED booking (3 days ago 10:00–13:00 IST = 04:30–07:30 UTC)
  const completedStart = utcSlotOffsetDays(-3, 4, 30);
  const completedEnd = utcSlotOffsetDays(-3, 7, 30);
  const completedBookingId = await createSeedBooking({
    listingId: indiranagar.id,
    spaceId: indiranagar.spaces[0]!.id,
    renterId: renter.id,
    vehicleId: sedan.id,
    startAt: completedStart,
    endAt: completedEnd,
    bufferMin: 15,
    status: 'COMPLETED',
    basePaise: 15000,
    serviceFeePaise: 1500,
    gstPaise: 270,
    totalPaise: 16770,
    hostPayoutPaise: 12750,
    strategy: 'HYBRID',
  });

  await prisma.bookingEvent.createMany({
    data: [
      {
        bookingId: completedBookingId,
        fromStatus: null,
        toStatus: 'PENDING_PAYMENT',
        actorType: 'RENTER',
        actorId: renter.id,
        reason: 'Booking hold created',
      },
      {
        bookingId: completedBookingId,
        fromStatus: 'PENDING_PAYMENT',
        toStatus: 'CONFIRMED',
        actorType: 'SYSTEM',
        actorId: null,
        reason: 'Payment captured',
      },
      {
        bookingId: completedBookingId,
        fromStatus: 'CONFIRMED',
        toStatus: 'ACTIVE',
        actorType: 'SYSTEM',
        actorId: null,
        reason: 'Booking window started',
      },
      {
        bookingId: completedBookingId,
        fromStatus: 'ACTIVE',
        toStatus: 'COMPLETED',
        actorType: 'SYSTEM',
        actorId: null,
        reason: 'Booking completed',
      },
    ],
  });

  await prisma.payment.create({
    data: {
      id: generateId(),
      bookingId: completedBookingId,
      provider: 'RAZORPAY',
      providerOrderId: 'order_demo_completed_002',
      providerPaymentId: 'pay_demo_completed_002',
      amountPaise: 16770n,
      currency: 'INR',
      status: 'CAPTURED',
      method: 'card',
      capturedAt: completedStart,
    },
  });

  await prisma.dispute.create({
    data: {
      id: generateId(),
      bookingId: completedBookingId,
      raisedBy: renter.id,
      againstUserId: host.id,
      category: 'LISTING_MISMATCH',
      description: 'EV charger bay was temporarily blocked at arrival; delayed check-in by 15 minutes.',
      status: 'OPEN',
    },
  });

  console.log('✅ Seed completed!');
  console.log('Demo accounts:');
  console.log('  Renter: +919999999999 (2 vehicles: KA01AB1234, KA05CD5678)');
  console.log('  Host:   +918888888888 (5 Bengaluru listings: 4 ACTIVE, 1 PENDING_REVIEW)');
  console.log('  Admin:  +917777777777');
}

async function cleanDatabase() {
  const tables = [
    'booking_events', 'bookings', 'payments', 'refunds', 'webhook_events',
    'ledger_entries', 'payouts', 'disputes', 'spaces', 'listing_photos',
    'listing_documents', 'availability_rules', 'availability_exceptions',
    'listings', 'host_profiles', 'vehicles', 'sessions', 'otp_challenges',
    'auth_identities', 'users', 'device_tokens', 'notifications', 'audit_log',
    'consents', 'idempotency_keys', 'outbox_events',
  ];

  for (const table of tables) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${table}" RESTART IDENTITY CASCADE`);
  }
}

async function createUser(data: {
  phone: string;
  email: string;
  fullName: string;
  phoneVerified: boolean;
  emailVerified: boolean;
  kycStatus: 'NONE' | 'PENDING' | 'VERIFIED' | 'REJECTED';
}) {
  const now = new Date();
  return prisma.user.create({
    data: {
      id: generateId(),
      phoneE164: data.phone,
      email: data.email,
      fullName: data.fullName,
      phoneVerifiedAt: data.phoneVerified ? now : null,
      emailVerifiedAt: data.emailVerified ? now : null,
      kycStatus: data.kycStatus,
      kycVerifiedAt: data.kycStatus === 'VERIFIED' ? now : null,
      status: 'ACTIVE',
    },
  });
}

async function createListing(hostId: string, input: SeedListingInput): Promise<string> {
  const id = generateId();
  // Deterministic ~135m offset for public fuzzed coordinates
  const publicLng = input.lng + 0.0011;
  const publicLat = input.lat + 0.0008;
  const vehicleClassFragments = input.allowedVehicleClasses.map(
    (vc) => Prisma.sql`${vc}::"VehicleClass"`
  );

  await prisma.$executeRaw`
    INSERT INTO "listings" (
      "id",
      "host_id",
      "title",
      "description",
      "parkingType",
      "status",
      "location",
      "public_location",
      "entrance_location",
      "address_line",
      "city",
      "postal_code",
      "entry_instructions",
      "timezone",
      "allowedVehicleClasses",
      "max_height_cm",
      "max_width_cm",
      "max_length_cm",
      "has_ev_charging",
      "has_cctv",
      "has_guard",
      "has_lighting",
      "has_gate",
      "is_accessible",
      "is_indoor",
      "min_duration_min",
      "max_duration_min",
      "advance_limit_days",
      "min_notice_min",
      "buffer_min",
      "pricing_policy",
      "hourly_rate_paise",
      "daily_rate_paise",
      "weekly_rate_paise",
      "host_gst_applicable",
      "created_at",
      "updated_at"
    ) VALUES (
      ${id},
      ${hostId},
      ${input.title},
      ${input.description},
      ${input.parkingType}::"ParkingType",
      ${input.status}::"ListingStatus",
      ST_SetSRID(ST_MakePoint(${input.lng}::double precision, ${input.lat}::double precision), 4326)::geography,
      ST_SetSRID(ST_MakePoint(${publicLng}::double precision, ${publicLat}::double precision), 4326)::geography,
      ST_SetSRID(ST_MakePoint(${input.lng}::double precision, ${input.lat}::double precision), 4326)::geography,
      ${input.addressLine},
      'Bengaluru',
      ${input.postalCode},
      ${input.entryInstructions},
      'Asia/Kolkata',
      ARRAY[${Prisma.join(vehicleClassFragments)}],
      ${input.maxHeightCm},
      ${input.maxWidthCm},
      ${input.maxLengthCm},
      ${input.hasEvCharging},
      ${input.hasCctv},
      ${input.hasGuard},
      ${input.hasLighting},
      ${input.hasGate},
      ${input.isAccessible},
      ${input.isIndoor},
      60,
      10080,
      60,
      15,
      ${input.bufferMin},
      ${input.pricingPolicy}::"PricingPolicy",
      ${BigInt(input.hourlyRatePaise)},
      ${BigInt(input.dailyRatePaise)},
      ${BigInt(input.weeklyRatePaise)},
      false,
      NOW(),
      NOW()
    )
  `;

  return id;
}

async function createSpaces(listingId: string) {
  const labels = ['P-101', 'P-102', 'P-103'];
  const spaces = [];
  for (const label of labels) {
    const space = await prisma.space.create({
      data: {
        id: generateId(),
        listingId,
        label,
        isActive: true,
      },
    });
    spaces.push(space);
  }
  return spaces;
}

async function createAvailability(listingId: string, is24x7: boolean) {
  const rules = is24x7
    ? [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        id: generateId(),
        listingId,
        weekday,
        startMin: 0,
        endMin: 1440,
      }))
    : [
        { weekday: 1, startMin: 360, endMin: 1320 },
        { weekday: 2, startMin: 360, endMin: 1320 },
        { weekday: 3, startMin: 360, endMin: 1320 },
        { weekday: 4, startMin: 360, endMin: 1320 },
        { weekday: 5, startMin: 360, endMin: 1320 },
        { weekday: 6, startMin: 480, endMin: 1200 },
        { weekday: 0, startMin: 480, endMin: 1200 },
      ].map((r) => ({ id: generateId(), listingId, ...r }));

  await prisma.availabilityRule.createMany({ data: rules });
}

async function createPhotos(listingId: string, label: string) {
  await prisma.listingPhoto.createMany({
    data: [
      {
        id: generateId(),
        listingId,
        kind: 'ENTRANCE',
        objectKey: `https://placehold.co/800x500/14191D/E59A24.png?text=${label}+Entrance`,
        sortOrder: 0,
        status: 'READY',
      },
      {
        id: generateId(),
        listingId,
        kind: 'SPACE',
        objectKey: `https://placehold.co/800x500/1B2228/F4F6F8.png?text=${label}+Bay+P-101`,
        sortOrder: 1,
        status: 'READY',
      },
      {
        id: generateId(),
        listingId,
        kind: 'STREET',
        objectKey: `https://placehold.co/800x500/14191D/9BA7B4.png?text=${label}+Street+Access`,
        sortOrder: 2,
        status: 'READY',
      },
    ],
  });
}

async function createApprovedDocument(listingId: string, adminId: string, reviewedAt: Date) {
  await prisma.listingDocument.create({
    data: {
      id: generateId(),
      listingId,
      kind: 'PROPERTY_PROOF',
      objectKey: 'https://placehold.co/800x600/14191D/22A06B.png?text=Property+Ownership+Approved',
      reviewStatus: 'APPROVED',
      reviewedBy: adminId,
      reviewedAt,
    },
  });
}

async function createSeedBooking(input: {
  listingId: string;
  spaceId: string;
  renterId: string;
  vehicleId: string;
  startAt: Date;
  endAt: Date;
  bufferMin: number;
  status: 'CONFIRMED' | 'COMPLETED';
  basePaise: number;
  serviceFeePaise: number;
  gstPaise: number;
  totalPaise: number;
  hostPayoutPaise: number;
  strategy: string;
}): Promise<string> {
  const id = generateId();
  const code = generateBookingCode();
  const qrSecret = generateQrSecret();
  const priceSnapshot = {
    baseMinor: input.basePaise,
    serviceFeeMinor: input.serviceFeePaise,
    gstMinor: input.gstPaise,
    discountMinor: 0,
    totalMinor: input.totalPaise,
    lines: [
      { name: 'Parking', amountMinor: input.basePaise, type: 'BASE' },
      { name: 'Platform Fee', amountMinor: input.serviceFeePaise, type: 'FEE' },
      { name: 'GST on Platform Fee (18%)', amountMinor: input.gstPaise, type: 'GST' },
    ],
    strategy: input.strategy,
    version: 1,
  };
  const cancellationPolicySnapshot = {
    type: 'PLATFORM',
    refundBeforeStartHours: 24,
    refundPercent: 100,
    feeRefundable: true,
  };

  await prisma.$executeRaw`
    INSERT INTO "bookings" (
      "id",
      "code",
      "listing_id",
      "space_id",
      "renter_id",
      "vehicle_id",
      "start_at",
      "end_at",
      "buffer_min",
      "blocked_range",
      "status",
      "hold_expires_at",
      "price_snapshot",
      "total_paise",
      "host_payout_paise",
      "cancellation_policy_snapshot",
      "cancelled_at",
      "cancel_reason",
      "qr_secret",
      "version",
      "created_at",
      "updated_at"
    ) VALUES (
      ${id},
      ${code},
      ${input.listingId},
      ${input.spaceId},
      ${input.renterId},
      ${input.vehicleId},
      ${input.startAt},
      ${input.endAt},
      ${input.bufferMin},
      tstzrange(${input.startAt.toISOString()}::timestamptz, ${input.endAt.toISOString()}::timestamptz + make_interval(mins => ${input.bufferMin}::int), '[)'),
      ${input.status}::"BookingStatus",
      NULL,
      ${JSON.stringify(priceSnapshot)}::jsonb,
      ${BigInt(input.totalPaise)},
      ${BigInt(input.hostPayoutPaise)},
      ${JSON.stringify(cancellationPolicySnapshot)}::jsonb,
      NULL,
      NULL,
      ${qrSecret},
      1,
      NOW(),
      NOW()
    )
  `;

  return id;
}

function utcSlotOffsetDays(daysOffset: number, utcHour: number, utcMinute: number): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysOffset);
  d.setUTCHours(utcHour, utcMinute, 0, 0);
  return d;
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
