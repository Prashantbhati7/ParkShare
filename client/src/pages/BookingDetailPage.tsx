import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Flag,
  KeyRound,
  Lock,
  MapPin,
  Navigation,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Timer,
  X,
  XCircle,
} from 'lucide-react';
import {
  bookingsApi,
  disputesApi,
  extractApiError,
  mapsApi,
  paymentsApi,
  pricingApi,
  type BookingEvent,
  type Coordinates,
  type Dispute,
  type DisputeCategory,
  type DrivingRoute,
  type RefundPreview,
} from '../services/api';
import { getCurrentBrowserLocation } from '../utils/geolocation';
import {
  buildDeterministicQrMatrix,
  canCancelBooking,
  canDisputeBooking,
  canRevealPrivateBookingDetails,
  extractCoordinates,
  getBookingStatusMeta,
  PARKING_TYPE_LABELS,
  VEHICLE_CLASS_LABELS,
} from '../utils/driverUtils';
import {
  cn,
  formatCountdown,
  formatDateTime,
  formatDuration,
  formatPaise,
  getRemainingSeconds,
} from '../utils/format';
import { useAuthStore } from '../stores/authStore';
import { ParkingMap } from '../components/map/ParkingMap';
import { PriceBreakdownList } from '../components/driver/PriceBreakdownList';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
  Spinner,
  Textarea,
} from '../components/ui/Primitives';

const DISPUTE_CATEGORIES: Array<{ value: DisputeCategory; label: string }> = [
  { value: 'SPOT_TAKEN', label: 'Bay Occupied / Spot Taken' },
  { value: 'ACCESS_DENIED', label: 'Gate Locked / Access Denied' },
  { value: 'LISTING_MISMATCH', label: 'Listing Mismatch / Clearance Issue' },
  { value: 'OVERCHARGE', label: 'Billing / Overcharge Concern' },
  { value: 'DAMAGE', label: 'Property or Vehicle Damage' },
  { value: 'EARLY_TERMINATION', label: 'Early Termination' },
  { value: 'NO_SHOW', label: 'No Show / Host Absent' },
  { value: 'OTHER', label: 'Other Issue' },
];

interface PaymentBannerState {
  tone: 'success' | 'warning' | 'error';
  title: string;
  message: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on?: (event: string, callback: (payload: any) => void) => void;
    };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);

  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function BookingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const queryClient = useQueryClient();

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const isAuthenticated = Boolean(accessToken && user);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [payingDemo, setPayingDemo] = useState(false);
  const [payingRazorpay, setPayingRazorpay] = useState(false);
  const [paymentBanner, setPaymentBanner] = useState<PaymentBannerState | null>(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showDisputeModal, setShowDisputeModal] = useState(false);
  const [liveUserLocation, setLiveUserLocation] = useState<Coordinates | null>(null);
  const [activeRoute, setActiveRoute] = useState<(DrivingRoute & { targetName?: string }) | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);

  const razorpayKeyId = import.meta.env.VITE_RAZORPAY_KEY_ID?.trim() || '';

  const bookingQuery = useQuery({
    queryKey: ['booking-detail', id],
    enabled: Boolean(id && isAuthenticated),
    queryFn: () => bookingsApi.getBooking(id!),
  });

  const eventsQuery = useQuery({
    queryKey: ['booking-events', id],
    enabled: Boolean(id && isAuthenticated),
    queryFn: () => bookingsApi.getBookingEvents(id!),
  });

  const disputesQuery = useQuery({
    queryKey: ['my-disputes', user?.id],
    enabled: isAuthenticated,
    queryFn: () => disputesApi.getMyDisputes({ limit: 50 }),
  });

  const booking = bookingQuery.data;
  const events = eventsQuery.data?.items ?? [];

  const bookingDisputes = useMemo<Dispute[]>(() => {
    if (!booking) return [];
    return (disputesQuery.data?.items ?? []).filter((d) => d.bookingId === booking.id);
  }, [disputesQuery.data, booking]);

  const hasOpenDispute = useMemo(
    () => bookingDisputes.some((d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW'),
    [bookingDisputes]
  );

  useEffect(() => {
    if (!booking || booking.status !== 'PENDING_PAYMENT' || !booking.holdExpiresAt) {
      return;
    }
    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [booking?.id, booking?.status, booking?.holdExpiresAt]);

  const refreshBookingData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['booking-detail', id] }),
      queryClient.invalidateQueries({ queryKey: ['booking-events', id] }),
      queryClient.invalidateQueries({ queryKey: ['my-bookings'] }),
      queryClient.invalidateQueries({ queryKey: ['my-disputes'] }),
    ]);
  };

  const applyCaptureOutcome = async (
    res: { refunded?: boolean; outcome?: string; refund?: unknown },
    priorStatus: string
  ) => {
    await refreshBookingData();

    if (res.refunded || res.outcome === 'refunded') {
      const refundObj = res.refund as { amountPaise?: number; reason?: string; type?: string } | undefined;
      const refundedPaise =
        typeof refundObj?.amountPaise === 'number' ? refundObj.amountPaise : booking!.totalPaise;
      setPaymentBanner({
        tone: 'error',
        title: 'Slot Taken — Automatic Refund Processed (AUTO_LATE_PAYMENT)',
        message:
          `Your payment hold had expired and bay ${booking!.space?.label ?? ''} was claimed by another driver (23P01 overlap protection). ` +
          `An automatic refund of ${formatPaise(refundedPaise)} has been initiated to your original payment method.`,
      });
      return;
    }

    if (res.outcome === 'failed') {
      setPaymentBanner({
        tone: 'error',
        title: 'Payment Failed',
        message: 'The payment attempt failed. Your hold remains unchanged until it expires.',
      });
      return;
    }

    setPaymentBanner({
      tone: 'success',
      title:
        priorStatus === 'EXPIRED'
          ? 'Late Payment Revived & Confirmed'
          : 'Payment Confirmed — Entry Pass Unlocked',
      message:
        priorStatus === 'EXPIRED'
          ? 'The bay was still unbooked, so your late payment revived the reservation and unlocked your entry pass.'
          : 'Exact bay coordinates, navigation directions, and your QR entry pass are now active.',
    });
  };

  const handleDemoConfirm = async () => {
    if (!booking) return;
    const priorStatus = booking.status;
    setPayingDemo(true);
    setPaymentBanner(null);

    try {
      const res = await paymentsApi.demoConfirm({
        bookingId: booking.id,
        outcome: 'captured',
      });
      await applyCaptureOutcome(res, priorStatus);
    } catch (err) {
      setPaymentBanner({
        tone: 'error',
        title: 'Payment confirmation failed',
        message: extractApiError(err).message,
      });
    } finally {
      setPayingDemo(false);
    }
  };

  const handleRazorpayCheckout = async () => {
    if (!booking) return;
    const priorStatus = booking.status;
    setPayingRazorpay(true);
    setPaymentBanner(null);

    try {
      const [loaded, order] = await Promise.all([
        loadRazorpayScript(),
        paymentsApi.createOrder({ bookingId: booking.id, useGateway: true }),
      ]);

      if (!loaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay Checkout SDK.');
      }

      const checkoutKey = order.keyId || razorpayKeyId;
      if (!checkoutKey) {
        throw new Error('Razorpay key ID is not configured on the server.');
      }

      const rz = new window.Razorpay({
        key: checkoutKey,
        amount: order.amount,
        currency: order.currency,
        name: 'ParkShare',
        description: `Parking Reservation ${booking.code}`,
        order_id: order.orderId,
        prefill: {
          name: user?.fullName || undefined,
          email: user?.email || undefined,
          contact: user?.phoneE164 || undefined,
        },
        theme: { color: '#E59A24' },
        modal: {
          ondismiss: () => {
            setPayingRazorpay(false);
          },
        },
        handler: async (response: {
          razorpay_order_id?: string;
          razorpay_payment_id?: string;
          razorpay_signature?: string;
        }) => {
          try {
            if (
              !response.razorpay_order_id ||
              !response.razorpay_payment_id ||
              !response.razorpay_signature
            ) {
              throw new Error('Incomplete payment response received from Razorpay.');
            }
            const verified = await paymentsApi.verifyCheckout({
              bookingId: booking.id,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            await applyCaptureOutcome(verified, priorStatus);
          } catch (err) {
            setPaymentBanner({
              tone: 'error',
              title: 'Payment Verification Failed',
              message: extractApiError(err).message,
            });
          } finally {
            setPayingRazorpay(false);
          }
        },
      });

      rz.on?.('payment.failed', (failureResp) => {
        setPayingRazorpay(false);
        setPaymentBanner({
          tone: 'error',
          title: 'Razorpay Payment Failed',
          message:
            failureResp?.error?.description ||
            failureResp?.error?.reason ||
            'Payment was declined in Razorpay Checkout.',
        });
      });

      rz.open();
    } catch (err) {
      setPayingRazorpay(false);
      setPaymentBanner({
        tone: 'error',
        title: 'Unable to open Razorpay Checkout',
        message: extractApiError(err).message,
      });
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Card className="shadow-panel">
          <CardContent className="space-y-4 p-6 sm:p-8">
            <Badge variant="amber">Authentication Required</Badge>
            <h1 className="text-xl font-bold text-[#F4F6F8]">
              Sign in to view booking checkout &amp; entry pass
            </h1>
            <p className="text-sm text-[#9BA7B4]">
              Your booking reservation, payment confirmation, and private entry pass are tied to your
              verified driver account.
            </p>
            <Link to="/login" state={{ from: location.pathname }}>
              <Button>Sign in with OTP</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (bookingQuery.isLoading) {
    return (
      <div className="mx-auto flex max-w-5xl items-center justify-center px-4 py-20">
        <div className="flex items-center gap-3 text-sm text-[#9BA7B4]">
          <Spinner />
          <span>Loading booking details...</span>
        </div>
      </div>
    );
  }

  if (bookingQuery.isError || !booking) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <AlertBanner
          tone="error"
          title="Booking not accessible"
          action={
            <Link to="/bookings">
              <Button size="sm" variant="secondary">
                My Bookings
              </Button>
            </Link>
          }
        >
          {bookingQuery.error
            ? extractApiError(bookingQuery.error).message
            : 'We could not find this booking for your account.'}
        </AlertBanner>
      </div>
    );
  }

  const statusMeta = getBookingStatusMeta(booking.status);
  const unlocked = canRevealPrivateBookingDetails(booking.status);
  const remainingSec = getRemainingSeconds(booking.holdExpiresAt, nowMs);

  const rawListing = booking.listing as
    | {
        id?: string;
        title?: string;
        parkingType?: string;
        addressLine?: string;
        city?: string;
        publicLocation?: unknown;
        entryInstructions?: string | null;
      }
    | undefined;

  const listingTitle = rawListing?.title || 'Reserved Parking Bay';
  const listingCity = rawListing?.city || 'Bengaluru';
  const listingType =
    rawListing?.parkingType &&
    PARKING_TYPE_LABELS[rawListing.parkingType as keyof typeof PARKING_TYPE_LABELS]
      ? PARKING_TYPE_LABELS[rawListing.parkingType as keyof typeof PARKING_TYPE_LABELS]
      : rawListing?.parkingType || 'Parking';

  const exactCoords: Coordinates | null = unlocked
    ? booking.entranceLocation ??
      booking.exactLocation ??
      extractCoordinates(booking.location) ??
      null
    : null;

  const publicCoords =
    extractCoordinates(rawListing?.publicLocation as never) ?? { lat: 12.9716, lng: 77.5946 };

  const mapCenter = exactCoords ?? publicCoords;
  const entryInstructions = unlocked
    ? booking.entryInstructions ?? rawListing?.entryInstructions ?? null
    : null;
  const exactAddressLine = unlocked ? rawListing?.addressLine ?? null : null;

  const qrPayload =
    unlocked && booking.pass?.qrPayload
      ? booking.pass.qrPayload
      : unlocked
        ? `parkshare://pass/${booking.id}/${booking.code}`
        : null;

  const googleMapsUrl = exactCoords
    ? `https://www.google.com/maps/dir/?api=1&destination=${exactCoords.lat},${exactCoords.lng}`
    : null;
  const osmDirectionsUrl = exactCoords
    ? `https://www.openstreetmap.org/directions?to=${exactCoords.lat},${exactCoords.lng}`
    : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/bookings"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9BA7B4] hover:text-[#F4F6F8]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>All Bookings</span>
        </Link>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => refreshBookingData()}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Refresh
          </Button>
          <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
        </div>
      </div>

      {paymentBanner ? (
        <AlertBanner tone={paymentBanner.tone} title={paymentBanner.title} className="mb-5">
          {paymentBanner.message}
        </AlertBanner>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <div className="space-y-5">
          <Card>
            <CardContent className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-[#E59A24]/40 bg-[#E59A24]/15 px-2.5 py-0.5 font-mono text-xs font-bold text-[#F0AD3E]">
                      {booking.code}
                    </span>
                    {booking.space?.label ? (
                      <Badge variant="neutral" className="font-mono">
                        Bay {booking.space.label}
                      </Badge>
                    ) : null}
                    <Badge variant="neutral">{listingType}</Badge>
                  </div>
                  <h1 className="mt-2.5 text-xl font-bold tracking-tight text-[#F4F6F8] sm:text-2xl">
                    {listingTitle}
                  </h1>
                  <p className="mt-1 text-xs text-[#9BA7B4]">{statusMeta.description}</p>
                </div>

                {booking.vehicle ? (
                  <div className="rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2 text-right">
                    <div className="flex items-center justify-end gap-1.5 font-mono text-xs font-semibold text-[#F4F6F8]">
                      <Car className="h-3.5 w-3.5 text-[#E59A24]" />
                      <span>{booking.vehicle.registrationNo}</span>
                    </div>
                    {booking.vehicle.class ? (
                      <div className="mt-0.5 text-[11px] text-[#9BA7B4]">
                        {VEHICLE_CLASS_LABELS[booking.vehicle.class] ?? booking.vehicle.class}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="grid gap-3 rounded-xl border border-[#263038] bg-[#0D1012] p-4 sm:grid-cols-3">
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#667380]">
                    Check-in
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-[#F4F6F8]">
                    {formatDateTime(booking.startAt, { includeYear: true })}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#667380]">
                    Check-out
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-[#F4F6F8]">
                    {formatDateTime(booking.endAt, { includeYear: true })}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#667380]">
                    Duration
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-[#E59A24]">
                    {formatDuration(booking.startAt, booking.endAt)}
                    {booking.bufferMin > 0 ? ` (+${booking.bufferMin}m buffer)` : ''}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {booking.status === 'PENDING_PAYMENT' ? (
            <Card className="border-[#E59A24]/45 shadow-panel">
              <CardHeader className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Timer className="h-4 w-4 text-[#E59A24]" />
                  <CardTitle>Complete Payment to Confirm Bay</CardTitle>
                </div>
                <div
                  className={cn(
                    'rounded-lg border px-3 py-1 font-mono text-sm font-bold tabular-nums',
                    remainingSec > 120
                      ? 'border-[#E59A24]/45 bg-[#E59A24]/15 text-[#F0AD3E]'
                      : 'border-[#D94848]/45 bg-[#D94848]/15 text-[#F07171]'
                  )}
                >
                  {remainingSec > 0
                    ? `Hold expires in ${formatCountdown(booking.holdExpiresAt, nowMs)}`
                    : 'Hold Window Elapsed'}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs leading-relaxed text-[#9BA7B4]">
                  Bay <span className="font-mono font-semibold text-[#F4F6F8]">{booking.space?.label || 'assigned'}</span>{' '}
                  is exclusively held for you until{' '}
                  <span className="font-mono text-[#F4F6F8]">
                    {formatDateTime(booking.holdExpiresAt)}
                  </span>
                  . Exact gate instructions and your QR pass unlock immediately after capture.
                </p>

                {remainingSec === 0 ? (
                  <AlertBanner tone="warning">
                    Your 10-minute hold timer has elapsed. Completing payment now will attempt late-payment
                    revival — if another driver has already booked the slot, an automatic full refund will
                    be processed immediately.
                  </AlertBanner>
                ) : null}

                <div className="flex flex-wrap gap-3">
                  <Button
                    size="lg"
                    loading={payingRazorpay}
                    disabled={payingDemo}
                    onClick={handleRazorpayCheckout}
                    leftIcon={<CreditCard className="h-4 w-4" />}
                    className="flex-1 sm:flex-none"
                  >
                    Pay with Razorpay ({formatPaise(booking.totalPaise)})
                  </Button>

                  <Button
                    size="lg"
                    variant="secondary"
                    loading={payingDemo}
                    disabled={payingRazorpay}
                    onClick={handleDemoConfirm}
                    leftIcon={<CheckCircle2 className="h-4 w-4" />}
                  >
                    Instant Demo Capture
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {booking.status === 'EXPIRED' ? (
            <Card className="border-[#D94848]/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-[#F07171]">
                  <AlertTriangle className="h-4 w-4" />
                  <span>Hold Expired</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs leading-relaxed text-[#9BA7B4]">
                  This hold expired at{' '}
                  <span className="font-mono text-[#F4F6F8]">
                    {formatDateTime(booking.holdExpiresAt)}
                  </span>
                  . If the bay is still unbooked, attempting payment now revives the booking; if
                  another booking claimed the time window (<code className="font-mono">23P01</code>),
                  ParkShare automatically triggers an <code className="font-mono">AUTO_LATE_PAYMENT</code>{' '}
                  full refund.
                </p>

                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="secondary"
                    loading={payingDemo}
                    onClick={handleDemoConfirm}
                    leftIcon={<RefreshCw className="h-4 w-4" />}
                  >
                    Attempt Late Payment Revival ({formatPaise(booking.totalPaise)})
                  </Button>
                  <Link to={`/listings/${booking.listingId}`}>
                    <Button variant="outline">Start Fresh Search</Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {unlocked && qrPayload ? (
            <Card className="border-[#22A06B]/45 shadow-panel">
              <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-[#22A06B]" />
                  <CardTitle>Verified Entry Pass &amp; Access Details</CardTitle>
                </div>
                <Badge variant="emerald" className="font-mono">
                  {booking.pass?.code || booking.code}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
                  <EntryPassQrCard
                    payload={qrPayload}
                    code={booking.pass?.code || booking.code}
                    spaceLabel={booking.space?.label}
                  />

                  <div className="space-y-3">
                    <div>
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[#667380]">
                        Exact Street Address
                      </div>
                      <div className="mt-1 flex items-start gap-2 text-sm font-semibold text-[#F4F6F8]">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#22A06B]" />
                        <span>
                          {exactAddressLine ? `${exactAddressLine}, ${listingCity}` : listingCity}
                        </span>
                      </div>
                    </div>

                    {entryInstructions ? (
                      <div className="rounded-lg border border-[#22A06B]/30 bg-[#22A06B]/10 p-3">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#3CD08E]">
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Host Entry Instructions</span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#F4F6F8]">
                          {entryInstructions}
                        </p>
                      </div>
                    ) : null}

                    {googleMapsUrl && osmDirectionsUrl ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <a href={googleMapsUrl} target="_blank" rel="noreferrer">
                          <Button size="sm" leftIcon={<Navigation className="h-3.5 w-3.5" />}>
                            Google Maps Directions
                          </Button>
                        </a>
                        <a href={osmDirectionsUrl} target="_blank" rel="noreferrer">
                          <Button
                            size="sm"
                            variant="outline"
                            leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
                          >
                            OSM Directions
                          </Button>
                        </a>
                        {exactCoords ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={loadingRoute}
                            onClick={async () => {
                              setLoadingRoute(true);
                              try {
                                const pos = await getCurrentBrowserLocation();
                                const origin = { lat: pos.lat, lng: pos.lng };
                                setLiveUserLocation(origin);
                                const route = await mapsApi.getRoute(origin, exactCoords);
                                setActiveRoute({ ...route, targetName: listingTitle });
                              } catch (err) {
                                setPaymentBanner({
                                  tone: 'warning',
                                  title: 'Live Route Unavailable',
                                  message:
                                    err instanceof Error
                                      ? err.message
                                      : 'Allow browser location to preview driving directions.',
                                });
                              } finally {
                                setLoadingRoute(false);
                              }
                            }}
                          >
                            Show Route on Map
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : (
            <AlertBanner tone="info" title="Private Entry Details Protected">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-[#E59A24]" />
                Exact street address, gate instructions, turn-by-turn directions, and QR entry pass are
                only revealed while status is <code className="font-mono text-[#F4F6F8]">CONFIRMED</code>{' '}
                or <code className="font-mono text-[#F4F6F8]">ACTIVE</code>.
              </span>
            </AlertBanner>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm">
                  {exactCoords ? 'Exact Bay Pin' : 'Approximate Zone (~150m)'}
                </CardTitle>
                <p className="mt-0.5 text-xs text-[#9BA7B4]">
                  {exactCoords
                    ? `${listingCity} • Exact coordinates unlocked for check-in`
                    : `${listingCity} • Privacy zone displayed until confirmed`}
                </p>
              </div>
              <Badge variant={exactCoords ? 'emerald' : 'amber'}>
                {exactCoords ? 'Exact Location' : 'Fuzzed Zone'}
              </Badge>
            </CardHeader>
            <CardContent className="p-3">
              <ParkingMap
                center={mapCenter}
                zoom={exactCoords ? 16 : 15}
                userLocation={liveUserLocation}
                activeRoute={activeRoute}
                onClearRoute={() => setActiveRoute(null)}
                exactPin={
                  exactCoords
                    ? {
                        lat: exactCoords.lat,
                        lng: exactCoords.lng,
                        label: `${listingTitle} (Bay ${booking.space?.label || ''})`,
                        subtitle: exactAddressLine || listingCity,
                      }
                    : null
                }
                fuzzyCircle={
                  exactCoords
                    ? null
                    : { lat: publicCoords.lat, lng: publicCoords.lng, radiusMeters: 150 }
                }
                className="h-64"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Clock className="h-4 w-4 text-[#E59A24]" />
                <span>Booking Timeline</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {eventsQuery.isLoading ? (
                <div className="flex items-center gap-2 text-xs text-[#9BA7B4]">
                  <Spinner className="h-4 w-4" />
                  <span>Loading event log...</span>
                </div>
              ) : events.length === 0 ? (
                <p className="text-xs text-[#667380]">No state transitions recorded yet.</p>
              ) : (
                <ol className="space-y-3 border-l border-[#263038] pl-4">
                  {events.map((event) => (
                    <TimelineItem key={event.id} event={event} />
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5 lg:sticky lg:top-20">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Price Snapshot</CardTitle>
              <p className="mt-0.5 text-xs text-[#9BA7B4]">
                Locked server calculation at reservation time
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <PriceBreakdownList
                breakdown={booking.priceSnapshot}
                totalPaiseOverride={booking.totalPaise}
              />

              {booking.cancellationPolicySnapshot ? (
                <div className="rounded-lg border border-[#263038] bg-[#0D1012] p-3 text-xs text-[#9BA7B4]">
                  <div className="font-semibold text-[#F4F6F8]">Policy Snapshot</div>
                  <p className="mt-1">
                    {booking.cancellationPolicySnapshot.refundPercent}% refund up to{' '}
                    <span className="font-mono text-[#F4F6F8]">
                      {booking.cancellationPolicySnapshot.refundBeforeStartHours}h
                    </span>{' '}
                    before check-in
                    {booking.cancellationPolicySnapshot.feeRefundable
                      ? ' (platform fee & GST refundable).'
                      : '.'}
                  </p>
                </div>
              ) : null}

              {booking.cancelledAt ? (
                <AlertBanner tone="warning" title="Cancellation Recorded">
                  Cancelled on {formatDateTime(booking.cancelledAt, { includeYear: true })}
                  {booking.cancelReason ? ` — "${booking.cancelReason}"` : ''}
                </AlertBanner>
              ) : null}

              <div className="space-y-2 border-t border-[#263038] pt-3">
                {canCancelBooking(booking.status) ? (
                  <Button
                    variant="outline"
                    className="w-full border-[#D94848]/45 text-[#F07171] hover:bg-[#D94848]/10 hover:text-[#F07171]"
                    onClick={() => setShowCancelModal(true)}
                    leftIcon={<XCircle className="h-4 w-4" />}
                  >
                    Cancel Booking
                  </Button>
                ) : null}

                {canDisputeBooking(booking.status) && !hasOpenDispute ? (
                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={() => setShowDisputeModal(true)}
                    leftIcon={<Flag className="h-4 w-4 text-[#E59A24]" />}
                  >
                    Report Issue / Raise Dispute
                  </Button>
                ) : null}

                <Link to={`/listings/${booking.listingId}`} className="block">
                  <Button variant="ghost" className="w-full">
                    View Listing Details
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>

          {bookingDisputes.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <ShieldAlert className="h-4 w-4 text-[#E59A24]" />
                  <span>Dispute History</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {bookingDisputes.map((dispute) => (
                  <div
                    key={dispute.id}
                    className="rounded-lg border border-[#263038] bg-[#0D1012] p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#F4F6F8]">
                        {dispute.category}
                      </span>
                      <Badge
                        variant={
                          dispute.status === 'OPEN' || dispute.status === 'UNDER_REVIEW'
                            ? 'amber'
                            : 'emerald'
                        }
                      >
                        {dispute.status}
                      </Badge>
                    </div>
                    <p className="text-[#9BA7B4]">{dispute.description}</p>
                    {dispute.resolution ? (
                      <div className="rounded border border-[#22A06B]/30 bg-[#22A06B]/10 p-2 text-[11px] text-[#F4F6F8]">
                        <div className="font-semibold text-[#3CD08E]">
                          Resolution: {dispute.resolution.decision}
                        </div>
                        <p className="mt-0.5 text-[#9BA7B4]">{dispute.resolution.reasoning}</p>
                        {typeof dispute.resolution.refundAmountPaise === 'number' ? (
                          <div className="mt-1 font-mono text-[#3CD08E]">
                            Refund: {formatPaise(dispute.resolution.refundAmountPaise)}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      {showCancelModal ? (
        <CancelBookingModal
          bookingId={booking.id}
          bookingStatus={booking.status}
          onClose={() => setShowCancelModal(false)}
          onCancelled={async () => {
            setShowCancelModal(false);
            await refreshBookingData();
          }}
        />
      ) : null}

      {showDisputeModal ? (
        <DisputeModal
          bookingId={booking.id}
          onClose={() => setShowDisputeModal(false)}
          onSubmitted={async () => {
            setShowDisputeModal(false);
            await refreshBookingData();
          }}
        />
      ) : null}
    </div>
  );
}

function EntryPassQrCard({
  payload,
  code,
  spaceLabel,
}: {
  payload: string;
  code: string;
  spaceLabel?: string;
}) {
  const matrix = useMemo(() => buildDeterministicQrMatrix(payload, 21), [payload]);
  const size = matrix.length;

  return (
    <div className="ps-ticket-cut flex flex-col items-center border border-[#36434E] bg-[#0D1012] p-4 shadow-[4px_4px_0_rgba(34,160,107,0.2)]">
      <div className="mb-2 w-full text-center font-mono text-[10px] uppercase tracking-[0.2em] text-[#9BA7B4]">
        PARKSHARE GATE PASS
      </div>
      <div className="bg-[#F4F6F8] p-2.5">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="h-36 w-36"
          role="img"
          aria-label={`Entry pass QR code for ${code}`}
        >
          <rect width={size} height={size} fill="#F4F6F8" />
          {matrix.map((row, r) =>
            row.map((filled, c) =>
              filled ? (
                <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0D1012" />
              ) : null
            )
          )}
        </svg>
      </div>
      <div className="mt-3 w-full border-t border-dashed border-[#36434E] pt-2.5 text-center">
        <div className="font-mono text-sm font-bold tracking-wider text-[#F4F6F8]">{code}</div>
        {spaceLabel ? (
          <div className="font-mono text-[11px] text-[#3CD08E]">Assigned Bay {spaceLabel}</div>
        ) : null}
      </div>
    </div>
  );
}

function TimelineItem({ event }: { event: BookingEvent }) {
  return (
    <li className="relative">
      <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[#0D1012] bg-[#E59A24]" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#F4F6F8]">
          {event.fromStatus ? (
            <>
              <span className="text-[#9BA7B4]">{event.fromStatus}</span>
              <span className="text-[#667380]">→</span>
            </>
          ) : null}
          <span className="text-[#E59A24]">{event.toStatus}</span>
        </div>
        <span className="font-mono text-[11px] text-[#667380]">
          {formatDateTime(event.createdAt)}
        </span>
      </div>
      <div className="mt-0.5 text-xs text-[#9BA7B4]">
        {event.reason || 'Status updated'} •{' '}
        <span className="font-mono text-[11px] text-[#667380]">{event.actorType}</span>
      </div>
    </li>
  );
}

function CancelBookingModal({
  bookingId,
  bookingStatus,
  onClose,
  onCancelled,
}: {
  bookingId: string;
  bookingStatus: string;
  onClose: () => void;
  onCancelled: () => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<RefundPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingPreview(true);
    setPreviewError(null);

    pricingApi
      .previewRefund({ bookingId })
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch((err) => {
        if (active) setPreviewError(extractApiError(err).message);
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });

    return () => {
      active = false;
    };
  }, [bookingId]);

  const handleConfirmCancel = async () => {
    setCancelling(true);
    setCancelError(null);
    try {
      await bookingsApi.cancelBooking(bookingId, reason.trim() ? { reason: reason.trim() } : {});
      await onCancelled();
    } catch (err) {
      setCancelError(extractApiError(err).message);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-booking-title"
    >
      <Card className="w-full max-w-md shadow-panel">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle id="cancel-booking-title">Cancel Booking &amp; Refund Preview</CardTitle>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-[#9BA7B4] hover:bg-[#1B2228] hover:text-[#F4F6F8]"
          >
            <X className="h-4 w-4" />
          </button>
        </CardHeader>
        <CardContent className="space-y-4">
          {loadingPreview ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#263038] bg-[#0D1012] p-3 text-xs text-[#9BA7B4]">
              <Spinner className="h-4 w-4" />
              <span>Calculating refund eligibility...</span>
            </div>
          ) : previewError ? (
            <AlertBanner tone="warning">{previewError}</AlertBanner>
          ) : preview ? (
            <div className="space-y-2 rounded-xl border border-[#263038] bg-[#0D1012] p-4 text-xs">
              {bookingStatus === 'PENDING_PAYMENT' ? (
                <p className="text-[#9BA7B4]">
                  No payment has been captured yet. Cancelling releases your temporary hold
                  immediately with zero charge.
                </p>
              ) : (
                <>
                  <div className="flex justify-between text-[#9BA7B4]">
                    <span>Base Parking Refund</span>
                    <span className="font-mono text-[#F4F6F8] tabular-nums">
                      {formatPaise(preview.refundBreakdown.baseRefundPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#9BA7B4]">
                    <span>Platform Fee Refund</span>
                    <span className="font-mono text-[#F4F6F8] tabular-nums">
                      {formatPaise(preview.refundBreakdown.feeRefundPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#9BA7B4]">
                    <span>GST Refund</span>
                    <span className="font-mono text-[#F4F6F8] tabular-nums">
                      {formatPaise(preview.refundBreakdown.gstRefundPaise)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#263038] pt-2">
                    <span className="font-semibold text-[#F4F6F8]">Estimated Total Refund</span>
                    <span className="font-mono text-base font-bold text-[#3CD08E] tabular-nums">
                      {formatPaise(preview.refundPaise)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#667380]">
                    Policy: {preview.policy.refundPercent}% refundable before{' '}
                    {preview.policy.refundBeforeStartHours}h prior to start.
                  </div>
                </>
              )}
            </div>
          ) : null}

          <Field label="Reason (Optional)" htmlFor="cancel-reason">
            <Textarea
              id="cancel-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Plans changed / found closer parking..."
              maxLength={500}
            />
          </Field>

          {cancelError ? <AlertBanner tone="error">{cancelError}</AlertBanner> : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={onClose} disabled={cancelling}>
              Keep Booking
            </Button>
            <Button variant="danger" loading={cancelling} onClick={handleConfirmCancel}>
              Confirm Cancellation
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function DisputeModal({
  bookingId,
  onClose,
  onSubmitted,
}: {
  bookingId: string;
  onClose: () => void;
  onSubmitted: () => Promise<void>;
}) {
  const [category, setCategory] = useState<DisputeCategory>('SPOT_TAKEN');
  const [description, setDescription] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = description.trim();
    if (trimmed.length < 10) {
      setErrorMsg('Please describe the issue in at least 10 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await disputesApi.raiseDispute({
        bookingId,
        category,
        description: trimmed,
        ...(evidenceUrl.trim()
          ? {
              evidence: [
                {
                  type: 'photo',
                  url: evidenceUrl.trim(),
                  description: evidenceNote.trim() || 'Driver photo evidence',
                },
              ],
            }
          : {}),
      });
      await onSubmitted();
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dispute-modal-title"
    >
      <Card className="w-full max-w-md shadow-panel">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle id="dispute-modal-title">Report Issue / Open Dispute</CardTitle>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-[#9BA7B4] hover:bg-[#1B2228] hover:text-[#F4F6F8]"
          >
            <X className="h-4 w-4" />
          </button>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg ? <AlertBanner tone="error">{errorMsg}</AlertBanner> : null}

            <Field label="Issue Category" htmlFor="dispute-category">
              <Select
                id="dispute-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as DisputeCategory)}
              >
                {DISPUTE_CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              label="What Happened?"
              htmlFor="dispute-desc"
              hint="Minimum 10 characters. Reviewed by ParkShare Operations."
            >
              <Textarea
                id="dispute-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe bay condition, blockage, or access issue..."
                minLength={10}
                maxLength={2000}
                required
              />
            </Field>

            <Field label="Photo / Screenshot URL (Optional)" htmlFor="dispute-evidence-url">
              <Input
                id="dispute-evidence-url"
                type="url"
                value={evidenceUrl}
                onChange={(e) => setEvidenceUrl(e.target.value)}
                placeholder="https://..."
              />
            </Field>

            {evidenceUrl.trim() ? (
              <Field label="Evidence Caption" htmlFor="dispute-evidence-note">
                <Input
                  id="dispute-evidence-note"
                  value={evidenceNote}
                  onChange={(e) => setEvidenceNote(e.target.value)}
                  placeholder="Photo of occupied parking bay"
                  maxLength={500}
                />
              </Field>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" loading={submitting}>
                Submit Dispute
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
