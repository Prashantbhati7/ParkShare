import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarPlus,
  Camera,
  CheckCircle2,
  Circle,
  Clock,
  Crosshair,
  ImagePlus,
  Link2,
  LocateFixed,
  MapPin,
  ParkingSquare,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  authApi,
  extractApiError,
  listingsApi,
  mapsApi,
  type CreateListingInput,
  type ParkingType,
  type PhotoKind,
  type PricingPolicy,
  type Space,
  type UpdateListingInput,
  type VehicleClass,
} from '../services/api';
import {
  BENGALURU_AREAS,
  extractCoordinates,
  fromLocalDateTimeInputValue,
  PARKING_TYPE_LABELS,
  resolveMediaUrl,
  toLocalDateTimeInputValue,
  VEHICLE_CLASS_LABELS,
} from '../utils/driverUtils';
import { getCurrentBrowserLocation } from '../utils/geolocation';
import { cn, formatDateTime, formatPaise } from '../utils/format';
import {
  evaluateListingReadiness,
  formatMinuteOfDay,
  getListingStatusMeta,
  paiseToRupeesInput,
  PHOTO_KIND_LABELS,
  PRESET_PARKING_PHOTOS,
  QUARTER_HOUR_OPTIONS,
  rupeesInputToPaise,
  WEEKDAY_OPTIONS,
} from '../utils/hostUtils';
import { useAuthStore } from '../stores/authStore';
import { ParkingMap } from '../components/map/ParkingMap';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
  Spinner,
  Textarea,
} from '../components/ui/Primitives';

const VEHICLE_CLASSES: VehicleClass[] = [
  'TWO_WHEELER',
  'HATCHBACK',
  'SEDAN',
  'SUV',
  'LARGE',
];

const PARKING_TYPES: ParkingType[] = [
  'COVERED',
  'OPEN',
  'GARAGE',
  'BASEMENT',
  'DRIVEWAY',
  'MULTI_LEVEL',
];

const PHOTO_KINDS: PhotoKind[] = [
  'ENTRANCE',
  'SPACE',
  'STREET',
  'LANDMARK',
  'RESTRICTION',
];

const AMENITY_FLAGS: Array<{
  key:
    | 'hasEvCharging'
    | 'hasCctv'
    | 'hasGuard'
    | 'hasLighting'
    | 'hasGate'
    | 'isAccessible'
    | 'isIndoor'
    | 'hostGstApplicable';
  label: string;
}> = [
  { key: 'hasCctv', label: '24×7 CCTV' },
  { key: 'hasGuard', label: 'Security Guard' },
  { key: 'hasGate', label: 'Gated Access' },
  { key: 'hasLighting', label: 'Night Lighting' },
  { key: 'hasEvCharging', label: 'EV Charging' },
  { key: 'isIndoor', label: 'Indoor Bay' },
  { key: 'isAccessible', label: 'Wheelchair Accessible' },
  { key: 'hostGstApplicable', label: 'Host GST Applicable' },
];

export function HostListingEditorPage() {
  const { id } = useParams<{ id: string }>();
  const isEditMode = Boolean(id);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const verification = useAuthStore((s) => s.verification);
  const setUser = useAuthStore((s) => s.setUser);
  const setCapabilities = useAuthStore((s) => s.setCapabilities);
  const isAuthenticated = Boolean(accessToken && user);

  const [banner, setBanner] = useState<{
    tone: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message: string;
  } | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [parkingType, setParkingType] = useState<ParkingType>('COVERED');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [postalCode, setPostalCode] = useState('');
  const [entryInstructions, setEntryInstructions] = useState('');
  const [allowedVehicleClasses, setAllowedVehicleClasses] = useState<VehicleClass[]>([
    'HATCHBACK',
    'SEDAN',
    'SUV',
  ]);
  const [maxHeightCm, setMaxHeightCm] = useState('');
  const [maxWidthCm, setMaxWidthCm] = useState('');
  const [maxLengthCm, setMaxLengthCm] = useState('');
  const [amenities, setAmenities] = useState({
    hasEvCharging: false,
    hasCctv: true,
    hasGuard: false,
    hasLighting: true,
    hasGate: true,
    isAccessible: false,
    isIndoor: false,
    hostGstApplicable: false,
  });

  // Defaults to Koramangala, Bengaluru
  const [lat, setLat] = useState(12.9352);
  const [lng, setLng] = useState(77.6245);
  const [geocoding, setGeocoding] = useState(false);
  const [locatingCurrent, setLocatingCurrent] = useState(false);

  const [pricingPolicy, setPricingPolicy] = useState<PricingPolicy>('HOURLY');
  const [hourlyRateRupees, setHourlyRateRupees] = useState('50');
  const [dailyRateRupees, setDailyRateRupees] = useState('300');
  const [weeklyRateRupees, setWeeklyRateRupees] = useState('');
  const [bufferMin, setBufferMin] = useState('15');
  const [minDurationMin, setMinDurationMin] = useState('60');
  const [maxDurationMin, setMaxDurationMin] = useState('10080');
  const [minNoticeMin, setMinNoticeMin] = useState('15');
  const [advanceLimitDays, setAdvanceLimitDays] = useState('60');

  const [newSpaceLabel, setNewSpaceLabel] = useState('P-101');
  const [ruleWeekday, setRuleWeekday] = useState<number>(1);
  const [ruleStartMin, setRuleStartMin] = useState<number>(480); // 08:00
  const [ruleEndMin, setRuleEndMin] = useState<number>(1320); // 22:00

  const defaultExStart = useMemo(
    () => toLocalDateTimeInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000)),
    []
  );
  const defaultExEnd = useMemo(
    () => toLocalDateTimeInputValue(new Date(Date.now() + 28 * 60 * 60 * 1000)),
    []
  );
  const [exKind, setExKind] = useState<'BLOCK' | 'ADD'>('BLOCK');
  const [exStartLocal, setExStartLocal] = useState(defaultExStart);
  const [exEndLocal, setExEndLocal] = useState(defaultExEnd);
  const [exReason, setExReason] = useState('');

  const [photoKind, setPhotoKind] = useState<PhotoKind>('ENTRANCE');
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const verificationQuery = useQuery({
    queryKey: ['me-verification', user?.id],
    enabled: isAuthenticated,
    queryFn: async () => {
      const [me, verif] = await Promise.all([authApi.getMe(), authApi.getVerification()]);
      setUser(me);
      setCapabilities(verif.capabilities.capabilities ?? [], verif.capabilities);
      return verif;
    },
  });

  const activeVerification = verificationQuery.data?.capabilities ?? verification;
  const flags = verificationQuery.data?.flags ?? activeVerification?.verificationFlags;
  const canList = Boolean(activeVerification?.canList);
  const kycVerified = Boolean(flags?.kycVerified || user?.kycStatus === 'VERIFIED');
  const payoutVerified = Boolean(flags?.payoutVerified);

  const listingQuery = useQuery({
    queryKey: ['host-listing-edit', id],
    enabled: isAuthenticated && isEditMode && Boolean(id),
    queryFn: () => listingsApi.getListing(id!),
  });

  const listing = listingQuery.data;
  const hydratedListingIdRef = useRef<string | null>(null);

  useEffect(() => {
    hydratedListingIdRef.current = null;
  }, [id]);

  // Hydrate form once per loaded listing ID so sub-resource refetches never overwrite unsaved edits
  useEffect(() => {
    if (!listing) return;
    if (hydratedListingIdRef.current === listing.id) return;
    hydratedListingIdRef.current = listing.id;
    setTitle(listing.title);
    setDescription(listing.description ?? '');
    setParkingType(listing.parkingType);
    setAddressLine(listing.addressLine);
    setCity(listing.city);
    setPostalCode(listing.postalCode ?? '');
    setEntryInstructions(listing.entryInstructions ?? '');
    setAllowedVehicleClasses(
      listing.allowedVehicleClasses?.length > 0 ? listing.allowedVehicleClasses : ['HATCHBACK', 'SEDAN']
    );
    setMaxHeightCm(listing.maxHeightCm ? String(listing.maxHeightCm) : '');
    setMaxWidthCm(listing.maxWidthCm ? String(listing.maxWidthCm) : '');
    setMaxLengthCm(listing.maxLengthCm ? String(listing.maxLengthCm) : '');
    setAmenities({
      hasEvCharging: listing.hasEvCharging,
      hasCctv: listing.hasCctv,
      hasGuard: listing.hasGuard,
      hasLighting: listing.hasLighting,
      hasGate: listing.hasGate,
      isAccessible: listing.isAccessible,
      isIndoor: listing.isIndoor,
      hostGstApplicable: listing.hostGstApplicable,
    });

    const coords =
      extractCoordinates(listing.location) ?? extractCoordinates(listing.publicLocation);
    if (coords) {
      setLat(coords.lat);
      setLng(coords.lng);
    }

    setPricingPolicy(listing.pricingPolicy);
    setHourlyRateRupees(paiseToRupeesInput(listing.hourlyRatePaise));
    setDailyRateRupees(paiseToRupeesInput(listing.dailyRatePaise));
    setWeeklyRateRupees(paiseToRupeesInput(listing.weeklyRatePaise));
    setBufferMin(String(listing.bufferMin ?? 0));
    setMinDurationMin(String(listing.minDurationMin ?? 60));
    setMaxDurationMin(String(listing.maxDurationMin ?? 10080));
    setMinNoticeMin(String(listing.minNoticeMin ?? 15));
    setAdvanceLimitDays(String(listing.advanceLimitDays ?? 60));
  }, [listing]);

  const refreshListing = async () => {
    if (!id) return;
    await queryClient.invalidateQueries({ queryKey: ['host-listing-edit', id] });
    await queryClient.invalidateQueries({ queryKey: ['host-listings'] });
  };

  const buildPayload = (): CreateListingInput | null => {
    const cleanTitle = title.trim();
    const cleanAddress = addressLine.trim();
    const cleanCity = city.trim();

    if (cleanTitle.length < 3) {
      setBanner({
        tone: 'error',
        title: 'Invalid Title',
        message: 'Listing title must be at least 3 characters.',
      });
      return null;
    }
    if (cleanAddress.length < 5) {
      setBanner({
        tone: 'error',
        title: 'Invalid Address',
        message: 'Street address must be at least 5 characters.',
      });
      return null;
    }
    if (cleanCity.length < 2) {
      setBanner({
        tone: 'error',
        title: 'Invalid City',
        message: 'City name must be at least 2 characters.',
      });
      return null;
    }
    if (allowedVehicleClasses.length === 0) {
      setBanner({
        tone: 'error',
        title: 'Vehicle Class Required',
        message: 'Select at least one allowed vehicle class.',
      });
      return null;
    }

    const hourlyRatePaise = rupeesInputToPaise(hourlyRateRupees);
    const dailyRatePaise = rupeesInputToPaise(dailyRateRupees);
    const weeklyRatePaise = rupeesInputToPaise(weeklyRateRupees);

    if (pricingPolicy === 'HOURLY' && !hourlyRatePaise) {
      setBanner({
        tone: 'error',
        title: 'Hourly Rate Required',
        message: 'Enter a positive hourly rate in ₹ for HOURLY pricing.',
      });
      return null;
    }
    if (pricingPolicy === 'DAILY' && !dailyRatePaise) {
      setBanner({
        tone: 'error',
        title: 'Daily Rate Required',
        message: 'Enter a positive daily rate in ₹ for DAILY pricing.',
      });
      return null;
    }
    if (pricingPolicy === 'HYBRID' && (!hourlyRatePaise || !dailyRatePaise)) {
      setBanner({
        tone: 'error',
        title: 'Hourly & Daily Rates Required',
        message: 'HYBRID pricing requires both positive hourly and daily rates in ₹.',
      });
      return null;
    }

    const parseOptionalPositiveInt = (raw: string, max: number): number | undefined => {
      const n = Number(raw.trim());
      if (!raw.trim() || !Number.isFinite(n) || n <= 0) return undefined;
      return Math.min(max, Math.round(n));
    };

    const parsedBuffer = Math.max(0, Math.round(Number(bufferMin) || 0));
    const parsedMinDur = Math.max(15, Math.round(Number(minDurationMin) || 60));
    const parsedMaxDur = Math.max(parsedMinDur, Math.round(Number(maxDurationMin) || 10080));
    const parsedNotice = Math.max(1, Math.round(Number(minNoticeMin) || 15));
    const parsedAdvance = Math.max(1, Math.round(Number(advanceLimitDays) || 60));

    return {
      title: cleanTitle,
      ...(description.trim() ? { description: description.trim() } : {}),
      parkingType,
      addressLine: cleanAddress,
      city: cleanCity,
      ...(postalCode.trim() ? { postalCode: postalCode.trim() } : {}),
      ...(entryInstructions.trim() ? { entryInstructions: entryInstructions.trim() } : {}),
      timezone: 'Asia/Kolkata',
      allowedVehicleClasses,
      ...(parseOptionalPositiveInt(maxHeightCm, 300)
        ? { maxHeightCm: parseOptionalPositiveInt(maxHeightCm, 300) }
        : {}),
      ...(parseOptionalPositiveInt(maxWidthCm, 300)
        ? { maxWidthCm: parseOptionalPositiveInt(maxWidthCm, 300) }
        : {}),
      ...(parseOptionalPositiveInt(maxLengthCm, 600)
        ? { maxLengthCm: parseOptionalPositiveInt(maxLengthCm, 600) }
        : {}),
      ...amenities,
      minDurationMin: parsedMinDur,
      maxDurationMin: parsedMaxDur,
      advanceLimitDays: parsedAdvance,
      minNoticeMin: parsedNotice,
      bufferMin: parsedBuffer,
      pricingPolicy,
      ...(hourlyRatePaise ? { hourlyRatePaise } : {}),
      ...(dailyRatePaise ? { dailyRatePaise } : {}),
      ...(weeklyRatePaise ? { weeklyRatePaise } : {}),
      location: {
        type: 'Point',
        coordinates: [Number(lng.toFixed(6)), Number(lat.toFixed(6))],
      },
    };
  };

  const saveListingMutation = useMutation({
    mutationFn: async () => {
      const payload = buildPayload();
      if (!payload) {
        throw new Error('VALIDATION_ABORTED');
      }
      if (isEditMode && id) {
        const updatePayload: UpdateListingInput = payload;
        return listingsApi.updateListing(id, updatePayload);
      }
      return listingsApi.createListing(payload);
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ['host-listings'] });
      if (!isEditMode) {
        setBanner({
          tone: 'success',
          title: 'Draft Listing Created',
          message: 'Now add physical bays, weekly availability hours, and at least 3 photos.',
        });
        navigate(`/host/listings/${saved.id}/edit`, { replace: true });
      } else {
        hydratedListingIdRef.current = null;
        await refreshListing();
        setBanner({
          tone: 'success',
          title: 'Changes Saved',
          message: `"${saved.title}" details, pin coordinates, and ₹ pricing updated.`,
        });
      }
    },
    onError: (err) => {
      if (err instanceof Error && err.message === 'VALIDATION_ABORTED') return;
      setBanner({
        tone: 'error',
        title: isEditMode ? 'Failed to Save Listing' : 'Failed to Create Listing',
        message: extractApiError(err).message,
      });
    },
  });

  const createSpaceMutation = useMutation({
    mutationFn: (label: string) => listingsApi.createSpace(id!, { label, isActive: true }),
    onSuccess: async () => {
      setNewSpaceLabel('');
      await refreshListing();
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Could Not Add Space',
        message: extractApiError(err).message,
      });
    },
  });

  const toggleSpaceMutation = useMutation({
    mutationFn: (space: Space) =>
      listingsApi.updateSpace(id!, space.id, { isActive: !space.isActive }),
    onSuccess: refreshListing,
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Space Update Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const deleteSpaceMutation = useMutation({
    mutationFn: (spaceId: string) => listingsApi.deleteSpace(id!, spaceId),
    onSuccess: refreshListing,
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Could Not Delete Space',
        message: extractApiError(err).message,
      });
    },
  });

  const addRuleMutation = useMutation({
    mutationFn: (input: { weekday: number; startMin: number; endMin: number }) =>
      listingsApi.createAvailabilityRule(id!, input),
    onSuccess: refreshListing,
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Could Not Add Schedule Rule',
        message: extractApiError(err).message,
      });
    },
  });

  const addWeekPresetMutation = useMutation({
    mutationFn: async (weekdays: number[]) => {
      for (const wd of weekdays) {
        await listingsApi.createAvailabilityRule(id!, {
          weekday: wd,
          startMin: ruleStartMin,
          endMin: ruleEndMin,
        });
      }
    },
    onSuccess: async () => {
      await refreshListing();
      setBanner({
        tone: 'success',
        title: 'Weekly Schedule Added',
        message: 'Availability rules saved for selected days.',
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Preset Schedule Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (ruleId: string) => listingsApi.deleteAvailabilityRule(id!, ruleId),
    onSuccess: refreshListing,
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Delete Rule Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const addExceptionMutation = useMutation({
    mutationFn: (input: {
      kind: 'ADD' | 'BLOCK';
      periodStart: string;
      periodEnd: string;
      reason?: string;
    }) => listingsApi.createAvailabilityException(id!, input),
    onSuccess: async () => {
      setExReason('');
      await refreshListing();
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Could Not Add Date Exception',
        message: extractApiError(err).message,
      });
    },
  });

  const deleteExceptionMutation = useMutation({
    mutationFn: (exceptionId: string) => listingsApi.deleteAvailabilityException(id!, exceptionId),
    onSuccess: refreshListing,
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Delete Exception Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const deletePhotoMutation = useMutation({
    mutationFn: (photoId: string) => listingsApi.deletePhoto(id!, photoId),
    onSuccess: refreshListing,
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Could Not Delete Photo',
        message: extractApiError(err).message,
      });
    },
  });

  const submitReviewMutation = useMutation({
    mutationFn: () => listingsApi.submitForReview(id!),
    onSuccess: async (updated) => {
      await refreshListing();
      setBanner({
        tone: 'success',
        title: 'Listing Submitted for Review',
        message: `"${updated.title}" is now PENDING_REVIEW. An Ops Admin can approve it from /admin.`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Submission Checklist Not Met',
        message: extractApiError(err).message,
      });
    },
  });

  const handleGeocodeAddress = async () => {
    const query = [addressLine.trim(), city.trim()].filter(Boolean).join(', ');
    if (!query) return;
    setGeocoding(true);
    try {
      const coords = await mapsApi.geocode(query);
      if (Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
        setLat(Number(coords.lat.toFixed(6)));
        setLng(Number(coords.lng.toFixed(6)));
      }
    } catch (err) {
      setBanner({
        tone: 'warning',
        title: 'Address Lookup Unavailable',
        message: `${extractApiError(err).message} Click directly on the map to set the pin.`,
      });
    } finally {
      setGeocoding(false);
    }
  };

  const handleUseCurrentLocation = async () => {
    setLocatingCurrent(true);
    try {
      const pos = await getCurrentBrowserLocation();
      setLat(pos.lat);
      setLng(pos.lng);
      if (!addressLine.trim()) {
        try {
          const rev = await mapsApi.reverseGeocode(pos.lat, pos.lng);
          if (rev?.address) {
            setAddressLine(rev.address);
          }
        } catch {
          // Reverse geocoding address fill is optional
        }
      }
    } catch (err) {
      setBanner({
        tone: 'warning',
        title: 'Location Unavailable',
        message: err instanceof Error ? err.message : 'Could not detect your current GPS position.',
      });
    } finally {
      setLocatingCurrent(false);
    }
  };

  const handleUploadPresetPhoto = async (preset: (typeof PRESET_PARKING_PHOTOS)[number]) => {
    if (!id) return;
    setUploadingPhoto(true);
    setBanner(null);
    try {
      await listingsApi.uploadPhoto(id, {
        kind: preset.kind,
        dataUrl: preset.dataUrl,
        filename: preset.filename,
        sortOrder: listing?.photos?.length ?? 0,
      });
      await refreshListing();
    } catch (err) {
      setBanner({
        tone: 'error',
        title: 'Preset Photo Upload Failed',
        message: extractApiError(err).message,
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleUploadStarterPack = async () => {
    if (!id) return;
    setUploadingPhoto(true);
    setBanner(null);
    try {
      const baseOrder = listing?.photos?.length ?? 0;
      for (let i = 0; i < 3; i += 1) {
        const preset = PRESET_PARKING_PHOTOS[i]!;
        await listingsApi.uploadPhoto(id, {
          kind: preset.kind,
          dataUrl: preset.dataUrl,
          filename: preset.filename,
          sortOrder: baseOrder + i,
        });
      }
      await refreshListing();
      setBanner({
        tone: 'success',
        title: 'Starter Photos Uploaded',
        message: 'Added Entrance, Parking Bay, and Street View preset photos via StorageService.',
      });
    } catch (err) {
      setBanner({
        tone: 'error',
        title: 'Photo Upload Failed',
        message: extractApiError(err).message,
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleUploadPhotoUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    const trimmed = photoUrlInput.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      setBanner({
        tone: 'error',
        title: 'Invalid URL',
        message: 'Enter an http:// or https:// image URL.',
      });
      return;
    }
    setUploadingPhoto(true);
    setBanner(null);
    try {
      await listingsApi.uploadPhoto(id, {
        kind: photoKind,
        url: trimmed,
        sortOrder: listing?.photos?.length ?? 0,
      });
      setPhotoUrlInput('');
      await refreshListing();
    } catch (err) {
      setBanner({
        tone: 'error',
        title: 'Photo URL Upload Failed',
        message: extractApiError(err).message,
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !id) return;

    if (file.size > 5 * 1024 * 1024) {
      setBanner({
        tone: 'error',
        title: 'File Too Large',
        message: 'Please choose an image file smaller than 5 MB.',
      });
      e.target.value = '';
      return;
    }

    setUploadingPhoto(true);
    setBanner(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl.startsWith('data:')) {
          throw new Error('Could not read file as data URL');
        }
        await listingsApi.uploadPhoto(id, {
          kind: photoKind,
          dataUrl,
          filename: file.name,
          sortOrder: listing?.photos?.length ?? 0,
        });
        await refreshListing();
        setBanner({
          tone: 'success',
          title: 'Photo Uploaded',
          message: `"${file.name}" saved as ${PHOTO_KIND_LABELS[photoKind]}.`,
        });
      } catch (err) {
        setBanner({
          tone: 'error',
          title: 'File Upload Failed',
          message: extractApiError(err).message,
        });
      } finally {
        setUploadingPhoto(false);
        e.target.value = '';
      }
    };
    reader.onerror = () => {
      setUploadingPhoto(false);
      setBanner({
        tone: 'error',
        title: 'File Read Error',
        message: 'Failed to read the selected image file.',
      });
    };
    reader.readAsDataURL(file);
  };

  const toggleVehicleClass = (vc: VehicleClass) => {
    setAllowedVehicleClasses((prev) =>
      prev.includes(vc) ? prev.filter((item) => item !== vc) : [...prev, vc]
    );
  };

  const readiness = useMemo(
    () => evaluateListingReadiness(listing, { kycVerified, payoutVerified }),
    [listing, kycVerified, payoutVerified]
  );

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Card>
          <CardContent className="space-y-4 p-6">
            <Badge variant="amber">Host Listing Editor</Badge>
            <h1 className="text-xl font-bold text-[#F4F6F8]">Sign in to create or edit listings</h1>
            <Link to="/login" state={{ from: location.pathname }}>
              <Button>Sign in with OTP</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isEditMode && listingQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner />
      </div>
    );
  }

  if (isEditMode && listingQuery.isError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <AlertBanner tone="error" title="Could not load listing">
          {extractApiError(listingQuery.error).message}
        </AlertBanner>
        <div className="mt-4">
          <Link to="/host">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Host Studio
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const listingStatusMeta = listing ? getListingStatusMeta(listing.status) : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            to="/host"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9BA7B4] hover:text-[#F4F6F8]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Host Studio</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#F4F6F8]">
              {isEditMode ? listing?.title || 'Edit Parking Listing' : 'Create Parking Listing'}
            </h1>
            {listingStatusMeta ? (
              <Badge variant={listingStatusMeta.variant}>{listingStatusMeta.label}</Badge>
            ) : (
              <Badge variant="neutral">New Draft</Badge>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => saveListingMutation.mutate()}
            loading={saveListingMutation.isPending}
            leftIcon={<Save className="h-4 w-4" />}
          >
            {isEditMode ? 'Save Changes' : 'Create Draft Listing'}
          </Button>
          {isEditMode &&
          listing &&
          (listing.status === 'DRAFT' || listing.status === 'REJECTED') ? (
            <Button
              variant="secondary"
              onClick={() => submitReviewMutation.mutate()}
              loading={submitReviewMutation.isPending}
              leftIcon={<Send className="h-4 w-4 text-[#E59A24]" />}
            >
              Submit for Review
            </Button>
          ) : null}
        </div>
      </div>

      {!canList && !isEditMode ? (
        <AlertBanner
          tone="warning"
          title="Host Onboarding Required Before Creating Listings"
          className="mt-4"
          action={
            <Link to="/host">
              <Button size="sm" variant="secondary">
                Complete Onboarding
              </Button>
            </Link>
          }
        >
          Complete KYC on <Link to="/account" className="underline text-[#F0AD3E]">/account</Link> and
          add a payout bank account on <Link to="/host" className="underline text-[#F0AD3E]">/host</Link>{' '}
          before saving this draft.
        </AlertBanner>
      ) : null}

      {banner ? (
        <AlertBanner
          tone={banner.tone}
          title={banner.title}
          className="mt-4"
          action={
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs text-[#9BA7B4] hover:text-[#F4F6F8]"
            >
              Dismiss
            </button>
          }
        >
          {banner.message}
        </AlertBanner>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>1. Basics &amp; Amenities</CardTitle>
              <CardDescription>
                Property details, vehicle clearances, and security features visible to drivers
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Listing Title" htmlFor="listing-title">
                  <Input
                    id="listing-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Indiranagar Covered Driveway"
                    required
                  />
                </Field>
                <Field label="Parking Type" htmlFor="listing-type">
                  <Select
                    id="listing-type"
                    value={parkingType}
                    onChange={(e) => setParkingType(e.target.value as ParkingType)}
                  >
                    {PARKING_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {PARKING_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <Field label="Description" htmlFor="listing-desc">
                <Textarea
                  id="listing-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Shaded stilt parking off 100 Feet Road with CCTV and easy turnaround."
                />
              </Field>

              <div className="grid gap-4 sm:grid-cols-[1.4fr_0.8fr_0.6fr]">
                <Field label="Street Address" htmlFor="listing-address">
                  <Input
                    id="listing-address"
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                    placeholder="42, 12th Main Road, HAL 2nd Stage"
                    required
                  />
                </Field>
                <Field label="City" htmlFor="listing-city">
                  <Input
                    id="listing-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Bengaluru"
                    required
                  />
                </Field>
                <Field label="Postal Code" htmlFor="listing-postal">
                  <Input
                    id="listing-postal"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="560038"
                    className="font-mono"
                  />
                </Field>
              </div>

              <Field
                label="Private Entry Instructions"
                htmlFor="listing-entry"
                hint="Redacted publicly until a driver booking is confirmed."
              >
                <Textarea
                  id="listing-entry"
                  value={entryInstructions}
                  onChange={(e) => setEntryInstructions(e.target.value)}
                  placeholder="Ring security intercom #102 at main gate; bay P-101 is on the left pillar."
                  className="min-h-[68px]"
                />
              </Field>

              <div className="space-y-2">
                <div className="text-xs font-medium uppercase tracking-wider text-[#9BA7B4]">
                  Allowed Vehicle Classes
                </div>
                <div className="flex flex-wrap gap-2">
                  {VEHICLE_CLASSES.map((vc) => {
                    const selected = allowedVehicleClasses.includes(vc);
                    return (
                      <button
                        key={vc}
                        type="button"
                        onClick={() => toggleVehicleClass(vc)}
                        className={cn(
                          'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                          selected
                            ? 'border-[#E59A24] bg-[#E59A24]/15 text-[#F0AD3E]'
                            : 'border-[#263038] bg-[#0D1012] text-[#9BA7B4] hover:border-[#36434E]'
                        )}
                      >
                        {VEHICLE_CLASS_LABELS[vc]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Max Height (cm)" htmlFor="max-height" hint="Optional (max 300)">
                  <Input
                    id="max-height"
                    type="number"
                    min={100}
                    max={300}
                    value={maxHeightCm}
                    onChange={(e) => setMaxHeightCm(e.target.value)}
                    placeholder="210"
                    className="font-mono"
                  />
                </Field>
                <Field label="Max Width (cm)" htmlFor="max-width" hint="Optional (max 300)">
                  <Input
                    id="max-width"
                    type="number"
                    min={100}
                    max={300}
                    value={maxWidthCm}
                    onChange={(e) => setMaxWidthCm(e.target.value)}
                    placeholder="220"
                    className="font-mono"
                  />
                </Field>
                <Field label="Max Length (cm)" htmlFor="max-length" hint="Optional (max 600)">
                  <Input
                    id="max-length"
                    type="number"
                    min={150}
                    max={600}
                    value={maxLengthCm}
                    onChange={(e) => setMaxLengthCm(e.target.value)}
                    placeholder="500"
                    className="font-mono"
                  />
                </Field>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium uppercase tracking-wider text-[#9BA7B4]">
                  Bay Amenities &amp; Tax Settings
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {AMENITY_FLAGS.map((item) => {
                    const checked = amenities[item.key];
                    return (
                      <label
                        key={item.key}
                        className={cn(
                          'flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors',
                          checked
                            ? 'border-[#22A06B]/50 bg-[#22A06B]/10 text-[#F4F6F8]'
                            : 'border-[#263038] bg-[#0D1012] text-[#9BA7B4]'
                        )}
                      >
                        <span>{item.label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setAmenities((prev) => ({ ...prev, [item.key]: e.target.checked }))
                          }
                          className="h-4 w-4 accent-[#E59A24]"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>2. Interactive Location Pin Picker</CardTitle>
                <CardDescription>
                  Click anywhere on the map or drag the amber pin. Public search shows an
                  approximate ~150m zone until confirmed.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleUseCurrentLocation}
                  loading={locatingCurrent}
                  leftIcon={<LocateFixed className="h-3.5 w-3.5 text-[#E59A24]" />}
                >
                  Use Current Location
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleGeocodeAddress}
                  loading={geocoding}
                  leftIcon={<MapPin className="h-3.5 w-3.5" />}
                >
                  Locate Address
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] uppercase tracking-wider text-[#667380]">
                  Quick Jump:
                </span>
                {BENGALURU_AREAS.map((area) => (
                  <button
                    key={area.label}
                    type="button"
                    onClick={() => {
                      setLat(area.lat);
                      setLng(area.lng);
                    }}
                    className="rounded-md border border-[#263038] bg-[#0D1012] px-2.5 py-1 text-xs text-[#9BA7B4] hover:border-[#E59A24]/60 hover:text-[#F4F6F8]"
                  >
                    {area.label}
                  </button>
                ))}
              </div>

              <ParkingMap
                center={{ lat, lng }}
                zoom={15}
                className="h-[320px]"
                pickedLocation={{ lat, lng }}
                onPickLocation={(pickedLat, pickedLng) => {
                  setLat(pickedLat);
                  setLng(pickedLng);
                }}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Latitude" htmlFor="pin-lat">
                  <div className="relative">
                    <Crosshair className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#E59A24]" />
                    <Input
                      id="pin-lat"
                      type="number"
                      step="0.000001"
                      value={lat}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) setLat(val);
                      }}
                      className="pl-8 font-mono tabular-nums"
                    />
                  </div>
                </Field>
                <Field label="Longitude" htmlFor="pin-lng">
                  <div className="relative">
                    <Crosshair className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#E59A24]" />
                    <Input
                      id="pin-lng"
                      type="number"
                      step="0.000001"
                      value={lng}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) setLng(val);
                      }}
                      className="pl-8 font-mono tabular-nums"
                    />
                  </div>
                </Field>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>3. Pricing &amp; Turnaround Buffer</CardTitle>
              <CardDescription>
                Enter rates in ₹ (converted accurately to integer paise without floating-point drift)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Pricing Policy" htmlFor="pricing-policy">
                  <Select
                    id="pricing-policy"
                    value={pricingPolicy}
                    onChange={(e) => setPricingPolicy(e.target.value as PricingPolicy)}
                  >
                    <option value="HOURLY">HOURLY (Per Hour)</option>
                    <option value="DAILY">DAILY (24h Day Cap)</option>
                    <option value="HYBRID">HYBRID (Hourly + Daily Cap)</option>
                  </Select>
                </Field>

                <Field
                  label="Turnaround Buffer (minutes)"
                  htmlFor="buffer-min"
                  hint="Gap reserved between consecutive bookings."
                >
                  <Input
                    id="buffer-min"
                    type="number"
                    min={0}
                    max={240}
                    step={5}
                    value={bufferMin}
                    onChange={(e) => setBufferMin(e.target.value)}
                    className="font-mono"
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field
                  label="Hourly Rate (₹)"
                  htmlFor="hourly-rate"
                  hint={
                    rupeesInputToPaise(hourlyRateRupees)
                      ? `= ${rupeesInputToPaise(hourlyRateRupees)} paise (${formatPaise(rupeesInputToPaise(hourlyRateRupees))})`
                      : pricingPolicy === 'DAILY'
                        ? 'Optional for DAILY'
                        : 'Required'
                  }
                >
                  <Input
                    id="hourly-rate"
                    type="number"
                    min={1}
                    step="0.5"
                    value={hourlyRateRupees}
                    onChange={(e) => setHourlyRateRupees(e.target.value)}
                    placeholder="50"
                    className="font-mono"
                  />
                </Field>

                <Field
                  label="Daily Rate (₹)"
                  htmlFor="daily-rate"
                  hint={
                    rupeesInputToPaise(dailyRateRupees)
                      ? `= ${rupeesInputToPaise(dailyRateRupees)} paise (${formatPaise(rupeesInputToPaise(dailyRateRupees))})`
                      : pricingPolicy === 'HOURLY'
                        ? 'Optional for HOURLY'
                        : 'Required'
                  }
                >
                  <Input
                    id="daily-rate"
                    type="number"
                    min={1}
                    step="1"
                    value={dailyRateRupees}
                    onChange={(e) => setDailyRateRupees(e.target.value)}
                    placeholder="300"
                    className="font-mono"
                  />
                </Field>

                <Field
                  label="Weekly Rate (₹)"
                  htmlFor="weekly-rate"
                  hint={
                    rupeesInputToPaise(weeklyRateRupees)
                      ? `= ${rupeesInputToPaise(weeklyRateRupees)} paise`
                      : 'Optional'
                  }
                >
                  <Input
                    id="weekly-rate"
                    type="number"
                    min={1}
                    step="1"
                    value={weeklyRateRupees}
                    onChange={(e) => setWeeklyRateRupees(e.target.value)}
                    placeholder="1500"
                    className="font-mono"
                  />
                </Field>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Min Duration (m)" htmlFor="min-dur">
                  <Input
                    id="min-dur"
                    type="number"
                    min={15}
                    step={15}
                    value={minDurationMin}
                    onChange={(e) => setMinDurationMin(e.target.value)}
                    className="font-mono"
                  />
                </Field>
                <Field label="Max Duration (m)" htmlFor="max-dur">
                  <Input
                    id="max-dur"
                    type="number"
                    min={60}
                    step={60}
                    value={maxDurationMin}
                    onChange={(e) => setMaxDurationMin(e.target.value)}
                    className="font-mono"
                  />
                </Field>
                <Field label="Min Notice (m)" htmlFor="min-notice">
                  <Input
                    id="min-notice"
                    type="number"
                    min={1}
                    value={minNoticeMin}
                    onChange={(e) => setMinNoticeMin(e.target.value)}
                    className="font-mono"
                  />
                </Field>
                <Field label="Advance (days)" htmlFor="advance-days">
                  <Input
                    id="advance-days"
                    type="number"
                    min={1}
                    max={365}
                    value={advanceLimitDays}
                    onChange={(e) => setAdvanceLimitDays(e.target.value)}
                    className="font-mono"
                  />
                </Field>
              </div>

              <div className="flex justify-end pt-2">
                <Button
                  onClick={() => saveListingMutation.mutate()}
                  loading={saveListingMutation.isPending}
                  leftIcon={<Save className="h-4 w-4" />}
                >
                  {isEditMode ? 'Save Listing Details' : 'Create Draft & Continue'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          {isEditMode && listing ? (
            <Card className="border-[#E59A24]/35">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Publish Checklist</CardTitle>
                  <Badge variant={readiness.canSubmit ? 'emerald' : 'amber'}>
                    {readiness.canSubmit ? 'Ready for Review' : 'Action Needed'}
                  </Badge>
                </div>
                <CardDescription>
                  Complete every requirement before submitting for admin approval.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {readiness.items.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center gap-2.5 rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2 text-xs"
                  >
                    {item.satisfied ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22A06B]" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-[#667380]" />
                    )}
                    <span className={item.satisfied ? 'text-[#F4F6F8]' : 'text-[#9BA7B4]'}>
                      {item.label}
                    </span>
                  </div>
                ))}

                {listing.status === 'DRAFT' || listing.status === 'REJECTED' ? (
                  <Button
                    className="mt-2 w-full"
                    disabled={!readiness.canSubmit}
                    loading={submitReviewMutation.isPending}
                    onClick={() => submitReviewMutation.mutate()}
                    leftIcon={<Send className="h-4 w-4" />}
                  >
                    Submit Listing for Review
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <AlertBanner tone="info" title="Step 1: Save Your Draft First">
              Fill out Basics, Pin Location, and Pricing on the left, then click{' '}
              <strong className="text-[#F4F6F8]">Create Draft &amp; Continue</strong> to unlock
              Physical Bays, Weekly Schedule, and Photos Manager.
            </AlertBanner>
          )}

          <Card className={!isEditMode ? 'opacity-60 pointer-events-none' : undefined}>
            <CardHeader>
              <div className="flex items-center gap-2">
                <ParkingSquare className="h-4 w-4 text-[#E59A24]" />
                <CardTitle>4. Physical Spaces Manager</CardTitle>
              </div>
              <CardDescription>
                Define individual bays (e.g. P-101, P-102). Bookings lock one bay per interval.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const label = newSpaceLabel.trim();
                  if (!label || !id) return;
                  createSpaceMutation.mutate(label);
                }}
                className="flex gap-2"
              >
                <Input
                  value={newSpaceLabel}
                  onChange={(e) => setNewSpaceLabel(e.target.value)}
                  placeholder="P-101"
                  maxLength={20}
                  className="font-mono"
                />
                <Button
                  type="submit"
                  size="md"
                  loading={createSpaceMutation.isPending}
                  leftIcon={<Plus className="h-4 w-4" />}
                >
                  Add Bay
                </Button>
              </form>

              <div className="space-y-2">
                {(listing?.spaces ?? []).length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#263038] p-3 text-center text-xs text-[#667380]">
                    No bays added yet. Add at least one bay (e.g. P-101).
                  </div>
                ) : (
                  (listing?.spaces ?? []).map((space) => (
                    <div
                      key={space.id}
                      className="flex items-center justify-between rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-sm font-semibold text-[#F4F6F8]">
                          {space.label}
                        </span>
                        <Badge variant={space.isActive ? 'emerald' : 'neutral'}>
                          {space.isActive ? 'Active' : 'Disabled'}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => toggleSpaceMutation.mutate(space)}
                          disabled={toggleSpaceMutation.isPending}
                        >
                          {space.isActive ? 'Disable' : 'Enable'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => deleteSpaceMutation.mutate(space.id)}
                          disabled={deleteSpaceMutation.isPending}
                          aria-label={`Delete space ${space.label}`}
                          className="text-[#F07171] hover:bg-[#D94848]/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>

          <Card className={!isEditMode ? 'opacity-60 pointer-events-none' : undefined}>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#E59A24]" />
                <CardTitle>5. Weekly Schedule &amp; Date Exceptions</CardTitle>
              </div>
              <CardDescription>
                15-minute aligned recurring hours (Mon–Sun) plus specific date blocks or extras.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="Weekday" htmlFor="rule-weekday">
                    <Select
                      id="rule-weekday"
                      value={ruleWeekday}
                      onChange={(e) => setRuleWeekday(Number(e.target.value))}
                    >
                      {WEEKDAY_OPTIONS.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Start" htmlFor="rule-start">
                    <Select
                      id="rule-start"
                      value={ruleStartMin}
                      onChange={(e) => setRuleStartMin(Number(e.target.value))}
                      className="font-mono"
                    >
                      {QUARTER_HOUR_OPTIONS.slice(0, -1).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="End" htmlFor="rule-end">
                    <Select
                      id="rule-end"
                      value={ruleEndMin}
                      onChange={(e) => setRuleEndMin(Number(e.target.value))}
                      className="font-mono"
                    >
                      {QUARTER_HOUR_OPTIONS.slice(1).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    loading={addRuleMutation.isPending}
                    onClick={() => {
                      if (ruleStartMin >= ruleEndMin) {
                        setBanner({
                          tone: 'error',
                          title: 'Invalid Time Range',
                          message: 'End time must be after start time.',
                        });
                        return;
                      }
                      addRuleMutation.mutate({
                        weekday: ruleWeekday,
                        startMin: ruleStartMin,
                        endMin: ruleEndMin,
                      });
                    }}
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                  >
                    Add Day Rule
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={addWeekPresetMutation.isPending}
                    onClick={() => {
                      if (ruleStartMin >= ruleEndMin) return;
                      addWeekPresetMutation.mutate([1, 2, 3, 4, 5]);
                    }}
                  >
                    Apply to Mon–Fri
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={addWeekPresetMutation.isPending}
                    onClick={() => {
                      if (ruleStartMin >= ruleEndMin) return;
                      addWeekPresetMutation.mutate([0, 1, 2, 3, 4, 5, 6]);
                    }}
                  >
                    Apply All 7 Days
                  </Button>
                </div>

                <div className="space-y-1.5">
                  {(listing?.availabilityRules ?? []).length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#263038] p-3 text-center text-xs text-[#667380]">
                      No weekly hours set yet.
                    </div>
                  ) : (
                    [...(listing?.availabilityRules ?? [])]
                      .sort((a, b) => a.weekday - b.weekday || a.startMin - b.startMin)
                      .map((rule) => {
                        const dayLabel =
                          WEEKDAY_OPTIONS.find((d) => d.value === rule.weekday)?.short ?? 'Day';
                        return (
                          <div
                            key={rule.id}
                            className="flex items-center justify-between rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-1.5 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <Badge variant="neutral" className="font-mono">
                                {dayLabel}
                              </Badge>
                              <span className="font-mono text-[#F4F6F8] tabular-nums">
                                {formatMinuteOfDay(rule.startMin)} – {formatMinuteOfDay(rule.endMin)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => deleteRuleMutation.mutate(rule.id)}
                              disabled={deleteRuleMutation.isPending}
                              className="text-[#9BA7B4] hover:text-[#F07171]"
                              aria-label="Delete rule"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })
                  )}
                </div>
              </div>

              <div className="border-t border-[#263038] pt-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9BA7B4]">
                  <CalendarPlus className="h-3.5 w-3.5 text-[#E59A24]" />
                  <span>Date Exceptions (Blocks / Extra Open Windows)</span>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Kind" htmlFor="ex-kind">
                    <Select
                      id="ex-kind"
                      value={exKind}
                      onChange={(e) => setExKind(e.target.value as 'BLOCK' | 'ADD')}
                    >
                      <option value="BLOCK">BLOCK (Maintenance / Unavailable)</option>
                      <option value="ADD">ADD (Special Open Window)</option>
                    </Select>
                  </Field>
                  <Field label="Reason" htmlFor="ex-reason">
                    <Input
                      id="ex-reason"
                      value={exReason}
                      onChange={(e) => setExReason(e.target.value)}
                      placeholder="Society maintenance"
                    />
                  </Field>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Start" htmlFor="ex-start">
                    <Input
                      id="ex-start"
                      type="datetime-local"
                      value={exStartLocal}
                      onChange={(e) => setExStartLocal(e.target.value)}
                      className="font-mono text-xs"
                    />
                  </Field>
                  <Field label="End" htmlFor="ex-end">
                    <Input
                      id="ex-end"
                      type="datetime-local"
                      value={exEndLocal}
                      onChange={(e) => setExEndLocal(e.target.value)}
                      className="font-mono text-xs"
                    />
                  </Field>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  loading={addExceptionMutation.isPending}
                  onClick={() => {
                    const startIso = fromLocalDateTimeInputValue(exStartLocal);
                    const endIso = fromLocalDateTimeInputValue(exEndLocal);
                    if (!startIso || !endIso || new Date(startIso) >= new Date(endIso)) {
                      setBanner({
                        tone: 'error',
                        title: 'Invalid Exception Window',
                        message: 'Exception end timestamp must be after start timestamp.',
                      });
                      return;
                    }
                    addExceptionMutation.mutate({
                      kind: exKind,
                      periodStart: startIso,
                      periodEnd: endIso,
                      ...(exReason.trim() ? { reason: exReason.trim() } : {}),
                    });
                  }}
                >
                  Add Date Exception
                </Button>

                {(listing?.availabilityExceptions ?? []).length > 0 ? (
                  <div className="space-y-1.5">
                    {(listing?.availabilityExceptions ?? []).map((ex) => (
                      <div
                        key={ex.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <Badge variant={ex.kind === 'BLOCK' ? 'crimson' : 'emerald'}>
                              {ex.kind}
                            </Badge>
                            {ex.reason ? (
                              <span className="truncate text-[#F4F6F8]">{ex.reason}</span>
                            ) : null}
                          </div>
                          <div className="font-mono text-[11px] text-[#9BA7B4]">
                            {formatDateTime(ex.period.start)} → {formatDateTime(ex.period.end)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteExceptionMutation.mutate(ex.id)}
                          disabled={deleteExceptionMutation.isPending}
                          className="text-[#9BA7B4] hover:text-[#F07171]"
                          aria-label="Delete exception"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card className={!isEditMode ? 'opacity-60 pointer-events-none' : undefined}>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Camera className="h-4 w-4 text-[#E59A24]" />
                  <CardTitle>6. Photos Manager</CardTitle>
                </div>
                <Badge variant="neutral" className="font-mono">
                  {listing?.photos?.length ?? 0} READY
                </Badge>
              </div>
              <CardDescription>
                Add at least 3 photos (must include Entrance and Parking Bay) via curated presets,
                image URL, or local file upload.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium uppercase tracking-wider text-[#9BA7B4]">
                    Curated Parking Presets
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={uploadingPhoto}
                    onClick={handleUploadStarterPack}
                    leftIcon={<Sparkles className="h-3.5 w-3.5 text-[#E59A24]" />}
                  >
                    Add 3 Starter Photos
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {PRESET_PARKING_PHOTOS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => handleUploadPresetPhoto(preset)}
                      className="flex items-center gap-2.5 rounded-lg border border-[#263038] bg-[#0D1012] p-2 text-left transition-colors hover:border-[#E59A24]/60 hover:bg-[#1B2228] disabled:opacity-50"
                    >
                      <img
                        src={preset.dataUrl}
                        alt={preset.label}
                        className="h-10 w-14 shrink-0 rounded border border-[#263038] object-cover"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[#F4F6F8]">
                          {preset.label}
                        </div>
                        <div className="font-mono text-[10px] text-[#E59A24]">+{preset.kind}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 border-t border-[#263038] pt-3">
                <Field label="Photo Category for URL / File Upload" htmlFor="photo-kind">
                  <Select
                    id="photo-kind"
                    value={photoKind}
                    onChange={(e) => setPhotoKind(e.target.value as PhotoKind)}
                  >
                    {PHOTO_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {PHOTO_KIND_LABELS[k]} ({k})
                      </option>
                    ))}
                  </Select>
                </Field>

                <form onSubmit={handleUploadPhotoUrl} className="flex gap-2">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667380]" />
                    <Input
                      value={photoUrlInput}
                      onChange={(e) => setPhotoUrlInput(e.target.value)}
                      placeholder="https://images.unsplash.com/..."
                      className="pl-8 text-xs"
                    />
                  </div>
                  <Button type="submit" size="md" variant="secondary" loading={uploadingPhoto}>
                    Add URL
                  </Button>
                </form>

                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#36434E] bg-[#0D1012] px-4 py-3 text-xs font-medium text-[#F4F6F8] hover:border-[#E59A24] hover:bg-[#1B2228]">
                  <Upload className="h-4 w-4 text-[#E59A24]" />
                  <span>{uploadingPhoto ? 'Uploading to StorageService...' : 'Choose Local Image File'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadFile}
                    disabled={uploadingPhoto}
                    className="sr-only"
                  />
                </label>
              </div>

              {(listing?.photos ?? []).length > 0 ? (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  {(listing?.photos ?? []).map((photo) => {
                    const src = resolveMediaUrl(photo.url || photo.objectKey);
                    return (
                      <div
                        key={photo.id}
                        className="group relative overflow-hidden rounded-lg border border-[#263038] bg-[#0D1012]"
                      >
                        <img
                          src={src}
                          alt={photo.kind}
                          className="h-28 w-full object-cover"
                        />
                        <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11px]">
                          <Badge variant="neutral" className="font-mono text-[10px]">
                            {photo.kind}
                          </Badge>
                          <button
                            type="button"
                            onClick={() => deletePhotoMutation.mutate(photo.id)}
                            disabled={deletePhotoMutation.isPending}
                            className="text-[#9BA7B4] hover:text-[#F07171]"
                            aria-label={`Delete ${photo.kind} photo`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#263038] p-4 text-xs text-[#667380]">
                  <ImagePlus className="h-4 w-4" />
                  <span>No photos uploaded yet</span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
