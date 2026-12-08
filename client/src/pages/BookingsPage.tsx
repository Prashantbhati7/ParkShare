import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarCheck,
  Car,
  Clock,
  Compass,
  MapPin,
  QrCode,
  RefreshCw,
  Timer,
} from 'lucide-react';
import { bookingsApi, extractApiError, type Booking } from '../services/api';
import {
  canRevealPrivateBookingDetails,
  getBookingStatusMeta,
  matchesBookingTab,
  PARKING_TYPE_LABELS,
  type BookingTab,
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
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Spinner,
} from '../components/ui/Primitives';

const BOOKING_TABS: Array<{ key: BookingTab; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'UPCOMING', label: 'Upcoming' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'CANCELLED_EXPIRED', label: 'Cancelled/Expired' },
];

export function BookingsPage() {
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const isAuthenticated = Boolean(accessToken && user);

  const [activeTab, setActiveTab] = useState<BookingTab>('ALL');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const bookingsQuery = useQuery({
    queryKey: ['my-bookings', user?.id],
    enabled: isAuthenticated,
    queryFn: () => bookingsApi.getMyBookings({ limit: 50 }),
  });

  const bookings = bookingsQuery.data?.items ?? [];

  const hasPendingHold = useMemo(
    () => bookings.some((b) => b.status === 'PENDING_PAYMENT' && b.holdExpiresAt),
    [bookings]
  );

  useEffect(() => {
    if (!hasPendingHold) return;
    setNowMs(Date.now());
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [hasPendingHold]);

  const tabCounts = useMemo(() => {
    const counts: Record<BookingTab, number> = {
      ALL: bookings.length,
      UPCOMING: 0,
      ACTIVE: 0,
      COMPLETED: 0,
      CANCELLED_EXPIRED: 0,
    };
    for (const b of bookings) {
      if (matchesBookingTab(b.status, 'UPCOMING')) counts.UPCOMING += 1;
      if (matchesBookingTab(b.status, 'ACTIVE')) counts.ACTIVE += 1;
      if (matchesBookingTab(b.status, 'COMPLETED')) counts.COMPLETED += 1;
      if (matchesBookingTab(b.status, 'CANCELLED_EXPIRED')) counts.CANCELLED_EXPIRED += 1;
    }
    return counts;
  }, [bookings]);

  const filteredBookings = useMemo(
    () => bookings.filter((b) => matchesBookingTab(b.status, activeTab)),
    [bookings, activeTab]
  );

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Card className="shadow-panel">
          <CardContent className="space-y-4 p-6 sm:p-8">
            <Badge variant="amber">Driver Trips</Badge>
            <h1 className="text-xl font-bold text-[#F4F6F8]">Sign in to view your bookings</h1>
            <p className="text-sm text-[#9BA7B4]">
              Manage active parking holds, unlock QR gate passes, preview cancellation refunds,
              and review past receipts.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/login" state={{ from: location.pathname }}>
                <Button>Sign in with OTP</Button>
              </Link>
              <Link to="/explore">
                <Button variant="outline">Explore Bays</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F4F6F8]">My Bookings</h1>
          <p className="mt-1 text-xs text-[#9BA7B4]">
            Active parking passes, pending payment holds, and trip receipts
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => bookingsQuery.refetch()}
            loading={bookingsQuery.isFetching}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Refresh
          </Button>
          <Link to="/explore">
            <Button size="sm" leftIcon={<Compass className="h-3.5 w-3.5" />}>
              Find Parking
            </Button>
          </Link>
        </div>
      </div>

      <div
        className="mt-5 flex flex-wrap gap-1.5 border-b border-[#263038] pb-3"
        role="tablist"
        aria-label="Filter bookings by status"
      >
        {BOOKING_TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                active
                  ? 'border-[#E59A24] bg-[#E59A24]/15 text-[#F0AD3E]'
                  : 'border-[#263038] bg-[#14191D] text-[#9BA7B4] hover:border-[#36434E] hover:text-[#F4F6F8]'
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums',
                  active ? 'bg-[#E59A24]/25 text-[#F4F6F8]' : 'bg-[#0D1012] text-[#667380]'
                )}
              >
                {tabCounts[tab.key]}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-5">
        {bookingsQuery.isLoading ? (
          <div className="flex items-center justify-center py-16">
            <div className="flex items-center gap-2.5 text-sm text-[#9BA7B4]">
              <Spinner />
              <span>Loading your bookings...</span>
            </div>
          </div>
        ) : bookingsQuery.isError ? (
          <AlertBanner
            tone="error"
            title="Could not load bookings"
            action={
              <Button size="sm" variant="secondary" onClick={() => bookingsQuery.refetch()}>
                Retry
              </Button>
            }
          >
            {extractApiError(bookingsQuery.error).message}
          </AlertBanner>
        ) : filteredBookings.length === 0 ? (
          <EmptyState
            icon={<CalendarCheck className="h-5 w-5" />}
            title={
              bookings.length === 0
                ? 'No parking bookings yet'
                : `No bookings in ${BOOKING_TABS.find((t) => t.key === activeTab)?.label}`
            }
            description="Search available Bengaluru parking bays on the map and reserve your spot with a 10-minute hold."
            action={
              <Link to="/explore">
                <Button size="sm">Explore Parking Bays</Button>
              </Link>
            }
          />
        ) : (
          <div className="space-y-3">
            {filteredBookings.map((booking) => (
              <BookingCard key={booking.id} booking={booking} nowMs={nowMs} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function BookingCard({ booking, nowMs }: { booking: Booking; nowMs: number }) {
  const statusMeta = getBookingStatusMeta(booking.status);
  const unlocked = canRevealPrivateBookingDetails(booking.status);
  const remainingSec = getRemainingSeconds(booking.holdExpiresAt, nowMs);

  const rawListing = booking.listing as
    | {
        title?: string;
        parkingType?: string;
        addressLine?: string;
        city?: string;
      }
    | undefined;

  const title = rawListing?.title || 'Parking Reservation';
  const city = rawListing?.city || 'Bengaluru';
  const addressPreview = unlocked && rawListing?.addressLine ? `${rawListing.addressLine}, ${city}` : city;
  const parkingType =
    rawListing?.parkingType &&
    PARKING_TYPE_LABELS[rawListing.parkingType as keyof typeof PARKING_TYPE_LABELS]
      ? PARKING_TYPE_LABELS[rawListing.parkingType as keyof typeof PARKING_TYPE_LABELS]
      : null;

  return (
    <Card className="transition-colors hover:border-[#36434E]">
      <CardContent className="p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-[#263038] bg-[#0D1012] px-2 py-0.5 font-mono text-xs font-bold text-[#E59A24]">
                {booking.code}
              </span>
              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
              {booking.space?.label ? (
                <Badge variant="neutral" className="font-mono">
                  Bay {booking.space.label}
                </Badge>
              ) : null}
              {parkingType ? <Badge variant="neutral">{parkingType}</Badge> : null}
              {booking.status === 'PENDING_PAYMENT' && booking.holdExpiresAt ? (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                    remainingSec > 120
                      ? 'border-[#E59A24]/40 bg-[#E59A24]/10 text-[#F0AD3E]'
                      : 'border-[#D94848]/40 bg-[#D94848]/10 text-[#F07171]'
                  )}
                >
                  <Timer className="h-3 w-3" />
                  {remainingSec > 0 ? formatCountdown(booking.holdExpiresAt, nowMs) : 'Expired'}
                </span>
              ) : null}
            </div>

            <div>
              <Link
                to={`/bookings/${booking.id}`}
                className="text-base font-semibold text-[#F4F6F8] hover:text-[#E59A24] transition-colors"
              >
                {title}
              </Link>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[#9BA7B4]">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#E59A24]" />
                  {addressPreview}
                </span>
                {booking.vehicle?.registrationNo ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[#F4F6F8]">
                    <Car className="h-3.5 w-3.5 text-[#9BA7B4]" />
                    {booking.vehicle.registrationNo}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BA7B4]">
              <Clock className="h-3.5 w-3.5 text-[#667380]" />
              <span className="font-mono text-[#F4F6F8]">{formatDateTime(booking.startAt)}</span>
              <span>→</span>
              <span className="font-mono text-[#F4F6F8]">{formatDateTime(booking.endAt)}</span>
              <span className="rounded bg-[#1B2228] px-1.5 py-0.5 font-mono text-[11px] text-[#9BA7B4]">
                {formatDuration(booking.startAt, booking.endAt)}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-row items-center justify-between gap-3 border-t border-[#263038] pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
            <div className="text-left sm:text-right">
              <div className="font-mono text-lg font-bold text-[#F4F6F8] tabular-nums">
                {formatPaise(booking.totalPaise)}
              </div>
              <div className="text-[11px] text-[#667380]">Total paid / quoted</div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {booking.status === 'PENDING_PAYMENT' ? (
                <Link to={`/bookings/${booking.id}`}>
                  <Button size="sm">
                    <span>Complete Payment</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              ) : unlocked ? (
                <Link to={`/bookings/${booking.id}`}>
                  <Button size="sm" leftIcon={<QrCode className="h-3.5 w-3.5" />}>
                    Entry Pass
                  </Button>
                </Link>
              ) : (
                <>
                  <Link to={`/listings/${booking.listingId}`}>
                    <Button size="sm" variant="outline">
                      Book Again
                    </Button>
                  </Link>
                  <Link to={`/bookings/${booking.id}`}>
                    <Button size="sm" variant="secondary">
                      <span>{booking.status === 'EXPIRED' ? 'Retry / View' : 'Receipt'}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
