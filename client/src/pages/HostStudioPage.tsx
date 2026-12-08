import React, { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Edit3,
  IndianRupee,
  Landmark,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import {
  authApi,
  bookingsApi,
  extractApiError,
  listingsApi,
  payoutsApi,
  type Booking,
  type Listing,
} from '../services/api';
import {
  formatRatePill,
  getBookingStatusMeta,
  PARKING_TYPE_LABELS,
  resolveMediaUrl,
} from '../utils/driverUtils';
import { formatDateTime, formatDuration, formatPaise, cn } from '../utils/format';
import { getListingStatusMeta, getPayoutStatusMeta } from '../utils/hostUtils';
import { useAuthStore } from '../stores/authStore';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  Input,
  Spinner,
} from '../components/ui/Primitives';

type HostTab = 'listings' | 'bookings' | 'payouts';

export function HostStudioPage() {
  const location = useLocation();
  const queryClient = useQueryClient();

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const verification = useAuthStore((s) => s.verification);
  const setUser = useAuthStore((s) => s.setUser);
  const setCapabilities = useAuthStore((s) => s.setCapabilities);

  const isAuthenticated = Boolean(accessToken && user);

  const [activeTab, setActiveTab] = useState<HostTab>('listings');
  const [banner, setBanner] = useState<{
    tone: 'success' | 'error' | 'warning';
    title: string;
    message: string;
  } | null>(null);

  const [accountName, setAccountName] = useState(user?.fullName || '');
  const [ifsc, setIfsc] = useState('HDFC0001234');
  const [accountNumber, setAccountNumber] = useState('');
  const [showBankEditor, setShowBankEditor] = useState(false);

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
  const kycVerified = Boolean(flags?.kycVerified || user?.kycStatus === 'VERIFIED');
  const payoutVerified = Boolean(flags?.payoutVerified);
  const canList = Boolean(activeVerification?.canList);

  const myListingsQuery = useQuery({
    queryKey: ['host-listings', user?.id],
    enabled: isAuthenticated,
    queryFn: () => listingsApi.getMyListings({ limit: 50 }),
  });

  const hostBookingsQuery = useQuery({
    queryKey: ['host-bookings', user?.id],
    enabled: isAuthenticated,
    queryFn: () => bookingsApi.getHostBookings({ limit: 50 }),
  });

  const earningsQuery = useQuery({
    queryKey: ['host-earnings', user?.id],
    enabled: isAuthenticated,
    queryFn: () => payoutsApi.getEarnings(),
  });

  const payoutsQuery = useQuery({
    queryKey: ['host-payouts', user?.id],
    enabled: isAuthenticated,
    queryFn: () => payoutsApi.getPayouts({ limit: 50 }),
  });

  const bankMutation = useMutation({
    mutationFn: (payload: { name: string; ifsc: string; accountNumber: string }) =>
      payoutsApi.addBankAccount(payload),
    onSuccess: async (res) => {
      const [me, verif] = await Promise.all([authApi.getMe(), authApi.getVerification()]);
      setUser(me);
      setCapabilities(verif.capabilities.capabilities ?? [], verif.capabilities);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['me-verification'] }),
        queryClient.invalidateQueries({ queryKey: ['host-earnings'] }),
        queryClient.invalidateQueries({ queryKey: ['host-payouts'] }),
      ]);
      setAccountNumber('');
      setShowBankEditor(false);
      setBanner({
        tone: 'success',
        title: 'Payout Bank Account Verified',
        message: `Fund account ${res.fundAccountId} linked (${res.payoutStatus}).`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Bank Account Setup Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const submitListingMutation = useMutation({
    mutationFn: (listingId: string) => listingsApi.submitForReview(listingId),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['host-listings'] });
      setBanner({
        tone: 'success',
        title: 'Submitted for Review',
        message: `"${updated.title}" is now PENDING_REVIEW for Admin approval.`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Cannot Submit Listing Yet',
        message: extractApiError(err).message,
      });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'PAUSED' }) =>
      listingsApi.updateListing(id, { status }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['host-listings'] });
      setBanner({
        tone: 'success',
        title: updated.status === 'ACTIVE' ? 'Listing Resumed' : 'Listing Paused',
        message: `"${updated.title}" is now ${updated.status}.`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Status Update Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const deleteListingMutation = useMutation({
    mutationFn: (id: string) => listingsApi.deleteListing(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['host-listings'] });
      setBanner({
        tone: 'success',
        title: 'Listing Deleted',
        message: 'Draft listing removed from your studio.',
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Delete Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const hostCancelBookingMutation = useMutation({
    mutationFn: (bookingId: string) =>
      bookingsApi.cancelBooking(bookingId, { reason: 'Cancelled by host from Host Studio' }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['host-bookings'] });
      setBanner({
        tone: 'warning',
        title: 'Booking Cancelled',
        message: `Reservation ${updated.code} has been cancelled.`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Cancel Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const listings = myListingsQuery.data?.items ?? [];
  const hostBookings = hostBookingsQuery.data?.items ?? [];
  const earnings = earningsQuery.data;
  const payouts = payoutsQuery.data?.items ?? [];

  const listingStats = useMemo(() => {
    let active = 0;
    let pending = 0;
    let spaces = 0;
    for (const l of listings) {
      if (l.status === 'ACTIVE') active += 1;
      if (l.status === 'PENDING_REVIEW') pending += 1;
      spaces += l.spaces?.length ?? 0;
    }
    return { total: listings.length, active, pending, spaces };
  }, [listings]);

  const handleBankSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const cleanedIfsc = ifsc.trim().toUpperCase();
    const cleanedAcct = accountNumber.trim();
    if (!accountName.trim()) {
      setBanner({
        tone: 'error',
        title: 'Validation Error',
        message: 'Account holder name is required.',
      });
      return;
    }
    if (cleanedIfsc.length !== 11) {
      setBanner({
        tone: 'error',
        title: 'Invalid IFSC',
        message: 'IFSC code must be exactly 11 characters (e.g. HDFC0001234).',
      });
      return;
    }
    if (cleanedAcct.length < 9 || cleanedAcct.length > 18) {
      setBanner({
        tone: 'error',
        title: 'Invalid Account Number',
        message: 'Bank account number must be between 9 and 18 digits.',
      });
      return;
    }
    bankMutation.mutate({
      name: accountName.trim(),
      ifsc: cleanedIfsc,
      accountNumber: cleanedAcct,
    });
  };

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Card className="shadow-panel">
          <CardContent className="space-y-4 p-6 sm:p-8">
            <Badge variant="amber">Host Studio</Badge>
            <h1 className="text-xl font-bold text-[#F4F6F8]">
              Sign in to manage your parking spaces
            </h1>
            <p className="text-sm text-[#9BA7B4]">
              List driveways, covered bays, or commercial parking lots, configure weekly schedules,
              track incoming driver bookings, and settle payouts.
            </p>
            <div className="rounded-lg border border-[#263038] bg-[#0D1012] p-3 text-xs text-[#9BA7B4]">
              Tip: On the sign-in page, pick <strong className="text-[#F4F6F8]">Demo Host</strong>{' '}
              (<code className="font-mono text-[#E59A24]">+918888888888</code>) for pre-verified
              listings and earnings.
            </div>
            <div className="flex flex-wrap gap-3">
              <Link to="/login" state={{ from: location.pathname }}>
                <Button>Sign in with OTP</Button>
              </Link>
              <Link to="/explore">
                <Button variant="outline">Explore Map</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const refreshAll = () => {
    verificationQuery.refetch();
    myListingsQuery.refetch();
    hostBookingsQuery.refetch();
    earningsQuery.refetch();
    payoutsQuery.refetch();
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#F4F6F8]">Host Studio</h1>
            {canList ? (
              <Badge variant="emerald">Host Verified</Badge>
            ) : (
              <Badge variant="amber">Onboarding Incomplete</Badge>
            )}
          </div>
          <p className="mt-1 text-xs text-[#9BA7B4]">
            Manage listings, physical bay labels, incoming reservations, and bank settlements
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={refreshAll}
            loading={myListingsQuery.isFetching || hostBookingsQuery.isFetching}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Refresh
          </Button>
          <Link to="/host/listings/new">
            <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
              New Listing
            </Button>
          </Link>
        </div>
      </div>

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

      {!canList ? (
        <Card className="mt-5 border-[#E59A24]/45 bg-[#14191D]">
          <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-[#E59A24]/25 bg-[#E59A24]/5">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#E59A24]" />
                <CardTitle>Complete Host Onboarding to Publish Listings</CardTitle>
              </div>
              <CardDescription>
                ParkShare requires verified identity KYC and a verified payout bank account before
                creating or publishing bays.
              </CardDescription>
            </div>
            <Link to="/account">
              <Button size="sm" variant="secondary">
                <span>Verify KYC in Account</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
            <div className="space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#9BA7B4]">
                Host Capability Checklist
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-lg border border-[#263038] bg-[#0D1012] px-3.5 py-2.5 text-sm">
                  <span className="flex items-center gap-2">
                    <CheckCircle2
                      className={cn(
                        'h-4 w-4',
                        kycVerified ? 'text-[#22A06B]' : 'text-[#667380]'
                      )}
                    />
                    <span>Identity KYC Verification</span>
                  </span>
                  {kycVerified ? (
                    <Badge variant="emerald">Verified</Badge>
                  ) : (
                    <Link to="/account">
                      <Badge variant="amber">Verify on /account →</Badge>
                    </Link>
                  )}
                </div>

                <div className="flex items-center justify-between rounded-lg border border-[#263038] bg-[#0D1012] px-3.5 py-2.5 text-sm">
                  <span className="flex items-center gap-2">
                    <CheckCircle2
                      className={cn(
                        'h-4 w-4',
                        payoutVerified ? 'text-[#22A06B]' : 'text-[#667380]'
                      )}
                    />
                    <span>Payout Bank Account</span>
                  </span>
                  {payoutVerified ? (
                    <Badge variant="emerald">Verified</Badge>
                  ) : (
                    <Badge variant="amber">Required below</Badge>
                  )}
                </div>
              </div>
            </div>

            {!payoutVerified ? (
              <form onSubmit={handleBankSubmit} className="space-y-3 rounded-xl border border-[#263038] bg-[#0D1012] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#F4F6F8]">
                  <Landmark className="h-4 w-4 text-[#E59A24]" />
                  <span>Link Payout Bank Account</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Account Holder Name" htmlFor="onboard-bank-name">
                    <Input
                      id="onboard-bank-name"
                      value={accountName}
                      onChange={(e) => setAccountName(e.target.value)}
                      placeholder="Asha Rao"
                      required
                    />
                  </Field>
                  <Field label="IFSC Code (11 chars)" htmlFor="onboard-bank-ifsc">
                    <Input
                      id="onboard-bank-ifsc"
                      value={ifsc}
                      onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                      maxLength={11}
                      className="font-mono uppercase"
                      placeholder="HDFC0001234"
                      required
                    />
                  </Field>
                </div>
                <Field label="Bank Account Number (9-18 digits)" htmlFor="onboard-bank-acct">
                  <Input
                    id="onboard-bank-acct"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
                    minLength={9}
                    maxLength={18}
                    className="font-mono"
                    placeholder="50100123456789"
                    required
                  />
                </Field>
                <Button type="submit" loading={bankMutation.isPending} size="sm">
                  Save &amp; Verify Bank Account
                </Button>
              </form>
            ) : (
              <AlertBanner tone="success" title="Bank Account Linked">
                Your payout account is verified. Complete KYC on the Account page to unlock listing
                creation.
              </AlertBanner>
            )}
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
              Listings
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold text-[#F4F6F8] tabular-nums">
                {listingStats.total}
              </span>
              <span className="font-mono text-xs text-[#3CD08E]">
                {listingStats.active} active · {listingStats.pending} review
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
              Physical Bays
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold text-[#F4F6F8] tabular-nums">
                {listingStats.spaces}
              </span>
              <span className="text-xs text-[#9BA7B4]">Across all lots</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
              Incoming Bookings
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold text-[#F4F6F8] tabular-nums">
                {hostBookings.length}
              </span>
              <span className="font-mono text-xs text-[#E59A24]">
                {hostBookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'ACTIVE').length}{' '}
                active/upcoming
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
              Net Host Earnings
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold text-[#3CD08E] tabular-nums">
                {formatPaise(earnings?.totalEarnedPaise ?? 0)}
              </span>
              <span className="font-mono text-xs text-[#9BA7B4] tabular-nums">
                Paid {formatPaise(earnings?.paidOutPaise ?? 0)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div
        className="mt-6 flex flex-wrap gap-2 border-b border-[#263038] pb-3"
        role="tablist"
        aria-label="Host Studio sections"
      >
        {(
          [
            { key: 'listings', label: 'My Listings', count: listings.length, icon: Building2 },
            { key: 'bookings', label: 'Incoming Bookings', count: hostBookings.length, icon: CalendarClock },
            { key: 'payouts', label: 'Earnings & Payouts', count: payouts.length, icon: IndianRupee },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors',
                active
                  ? 'border-[#E59A24] bg-[#E59A24]/15 text-[#F0AD3E]'
                  : 'border-[#263038] bg-[#14191D] text-[#9BA7B4] hover:border-[#36434E] hover:text-[#F4F6F8]'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums',
                  active ? 'bg-[#E59A24]/25 text-[#F4F6F8]' : 'bg-[#0D1012] text-[#667380]'
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-5">
        {activeTab === 'listings' ? (
          myListingsQuery.isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Spinner />
            </div>
          ) : myListingsQuery.isError ? (
            <AlertBanner tone="error" title="Could not load your listings">
              {extractApiError(myListingsQuery.error).message}
            </AlertBanner>
          ) : listings.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-5 w-5" />}
              title="No parking listings yet"
              description="Create your first driveway, basement, or covered parking bay with an interactive pin, bay labels, weekly hours, and photos."
              action={
                <Link to="/host/listings/new">
                  <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                    Create First Listing
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="space-y-3">
              {listings.map((listing) => (
                <HostListingCard
                  key={listing.id}
                  listing={listing}
                  onSubmitForReview={() => submitListingMutation.mutate(listing.id)}
                  onToggleStatus={(status) =>
                    toggleStatusMutation.mutate({ id: listing.id, status })
                  }
                  onDelete={() => {
                    if (window.confirm(`Delete listing "${listing.title}"? This cannot be undone.`)) {
                      deleteListingMutation.mutate(listing.id);
                    }
                  }}
                  busy={
                    submitListingMutation.isPending ||
                    toggleStatusMutation.isPending ||
                    deleteListingMutation.isPending
                  }
                />
              ))}
            </div>
          )
        ) : null}

        {activeTab === 'bookings' ? (
          hostBookingsQuery.isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Spinner />
            </div>
          ) : hostBookingsQuery.isError ? (
            <AlertBanner tone="error" title="Could not load incoming bookings">
              {extractApiError(hostBookingsQuery.error).message}
            </AlertBanner>
          ) : hostBookings.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="h-5 w-5" />}
              title="No incoming driver bookings yet"
              description="Once drivers reserve your active bays, bookings and bay assignments will appear here."
            />
          ) : (
            <div className="space-y-3">
              {hostBookings.map((booking) => (
                <HostBookingCard
                  key={booking.id}
                  booking={booking}
                  onCancel={() => {
                    if (window.confirm(`Cancel reservation ${booking.code}? Renter refund rules will apply.`)) {
                      hostCancelBookingMutation.mutate(booking.id);
                    }
                  }}
                  cancelling={hostCancelBookingMutation.isPending}
                />
              ))}
            </div>
          )
        ) : null}

        {activeTab === 'payouts' ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
                    Total Earned
                  </div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#F4F6F8] tabular-nums">
                    {formatPaise(earnings?.totalEarnedPaise ?? 0)}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
                    Pending / Scheduled
                  </div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#F0AD3E] tabular-nums">
                    {formatPaise(earnings?.pendingPaise ?? 0)}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
                    Eligible Now
                  </div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#F4F6F8] tabular-nums">
                    {formatPaise(earnings?.availablePaise ?? 0)}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
                    Paid Out
                  </div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#3CD08E] tabular-nums">
                    {formatPaise(earnings?.paidOutPaise ?? 0)}
                  </div>
                </CardContent>
              </Card>
            </div>

            {earnings?.nextPayoutEligibleAt ? (
              <AlertBanner tone="info" title="Next Scheduled Settlement">
                <span className="font-mono font-semibold text-[#F4F6F8] tabular-nums">
                  {formatPaise(earnings.nextPayoutAmountPaise)}
                </span>{' '}
                eligible at{' '}
                <span className="font-mono text-[#F4F6F8]">
                  {formatDateTime(earnings.nextPayoutEligibleAt, { includeYear: true })}
                </span>
                .
              </AlertBanner>
            ) : null}

            <Card>
              <CardHeader className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-[#E59A24]" />
                  <div>
                    <CardTitle>Payout Bank Account</CardTitle>
                    <CardDescription>
                      Settlements via Razorpay Route / Demo Settlement Engine
                    </CardDescription>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={payoutVerified ? 'emerald' : 'amber'}>
                    {payoutVerified ? 'Bank Verified' : 'Not Linked'}
                  </Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setShowBankEditor((prev) => !prev)}
                  >
                    {showBankEditor ? 'Close' : payoutVerified ? 'Update Bank' : 'Add Bank'}
                  </Button>
                </div>
              </CardHeader>
              {showBankEditor ? (
                <CardContent>
                  <form onSubmit={handleBankSubmit} className="grid gap-3 sm:grid-cols-3">
                    <Field label="Account Holder Name" htmlFor="tab-bank-name">
                      <Input
                        id="tab-bank-name"
                        value={accountName}
                        onChange={(e) => setAccountName(e.target.value)}
                        placeholder="Asha Rao"
                        required
                      />
                    </Field>
                    <Field label="IFSC Code" htmlFor="tab-bank-ifsc">
                      <Input
                        id="tab-bank-ifsc"
                        value={ifsc}
                        onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                        maxLength={11}
                        className="font-mono uppercase"
                        required
                      />
                    </Field>
                    <Field label="Account Number" htmlFor="tab-bank-acct">
                      <Input
                        id="tab-bank-acct"
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
                        minLength={9}
                        maxLength={18}
                        className="font-mono"
                        placeholder="50100123456789"
                        required
                      />
                    </Field>
                    <div className="sm:col-span-3">
                      <Button type="submit" size="sm" loading={bankMutation.isPending}>
                        Save Bank Account
                      </Button>
                    </div>
                  </form>
                </CardContent>
              ) : null}
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Payout Ledger</CardTitle>
                <CardDescription>
                  Per-booking settlement statuses, eligibility timestamps, and transfer references
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {payoutsQuery.isLoading ? (
                  <div className="flex justify-center py-10">
                    <Spinner />
                  </div>
                ) : payouts.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      icon={<IndianRupee className="h-5 w-5" />}
                      title="No payouts recorded yet"
                      description="Payouts are scheduled once driver bookings complete and Admin runs the payout scheduler."
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#263038] bg-[#0D1012] text-[11px] uppercase tracking-wider text-[#9BA7B4]">
                        <tr>
                          <th className="px-4 py-3">Payout ID</th>
                          <th className="px-4 py-3">Booking</th>
                          <th className="px-4 py-3">Amount</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3">Eligible At</th>
                          <th className="px-4 py-3">Provider Ref</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#263038]">
                        {payouts.map((payout) => {
                          const meta = getPayoutStatusMeta(payout.status);
                          return (
                            <tr key={payout.id} className="hover:bg-[#1B2228]/50">
                              <td className="px-4 py-3 font-mono text-[#F4F6F8]">
                                {payout.id.slice(0, 8)}…
                              </td>
                              <td className="px-4 py-3 font-mono text-[#9BA7B4]">
                                <Link
                                  to={`/bookings/${payout.bookingId}`}
                                  className="hover:text-[#E59A24] underline-offset-2 hover:underline"
                                >
                                  {payout.bookingId.slice(0, 8)}…
                                </Link>
                              </td>
                              <td className="px-4 py-3 font-mono font-semibold text-[#F4F6F8] tabular-nums">
                                {formatPaise(payout.amountPaise)}
                              </td>
                              <td className="px-4 py-3">
                                <Badge variant={meta.variant}>{meta.label}</Badge>
                                {payout.failureReason ? (
                                  <div className="mt-1 text-[11px] text-[#F07171]">
                                    {payout.failureReason}
                                  </div>
                                ) : null}
                              </td>
                              <td className="px-4 py-3 font-mono text-[#9BA7B4]">
                                {formatDateTime(payout.eligibleAt, { includeYear: true })}
                              </td>
                              <td className="px-4 py-3 font-mono text-[#667380]">
                                {payout.providerRef || '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function HostListingCard({
  listing,
  onSubmitForReview,
  onToggleStatus,
  onDelete,
  busy,
}: {
  listing: Listing;
  onSubmitForReview: () => void;
  onToggleStatus: (status: 'ACTIVE' | 'PAUSED') => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const statusMeta = getListingStatusMeta(listing.status);
  const firstPhoto = listing.photos?.[0];
  const photoSrc = firstPhoto ? resolveMediaUrl(firstPhoto.url || firstPhoto.objectKey) : '';
  const activeSpacesCount = (listing.spaces ?? []).filter((s) => s.isActive).length;
  const totalSpacesCount = listing.spaces?.length ?? 0;

  return (
    <Card className="transition-colors hover:border-[#36434E]">
      <CardContent className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-4">
            <div className="h-20 w-28 shrink-0 overflow-hidden rounded-lg border border-[#263038] bg-[#0D1012]">
              {photoSrc ? (
                <img
                  src={photoSrc}
                  alt={listing.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[#667380]">
                  <Building2 className="h-6 w-6" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                <Badge variant="neutral">
                  {PARKING_TYPE_LABELS[listing.parkingType] ?? listing.parkingType}
                </Badge>
                <span className="rounded border border-[#263038] bg-[#0D1012] px-2 py-0.5 font-mono text-xs font-semibold text-[#E59A24] tabular-nums">
                  {formatRatePill(listing)}
                </span>
              </div>

              <div className="truncate text-base font-semibold text-[#F4F6F8]">
                {listing.title}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#9BA7B4]">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#E59A24]" />
                  {listing.addressLine}, {listing.city}
                </span>
                <span className="font-mono text-[#F4F6F8] tabular-nums">
                  {activeSpacesCount}/{totalSpacesCount} bays active
                </span>
                <span className="font-mono tabular-nums">
                  {listing.photos?.length ?? 0} photos · {listing.availabilityRules?.length ?? 0} rules
                </span>
                <span className="font-mono tabular-nums">Buffer {listing.bufferMin}m</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[#263038] pt-3 md:border-t-0 md:pt-0">
            <Link to={`/host/listings/${listing.id}/edit`}>
              <Button size="sm" variant="secondary" leftIcon={<Edit3 className="h-3.5 w-3.5" />}>
                Edit
              </Button>
            </Link>

            {listing.status === 'DRAFT' || listing.status === 'REJECTED' ? (
              <Button
                size="sm"
                onClick={onSubmitForReview}
                disabled={busy}
                leftIcon={<Send className="h-3.5 w-3.5" />}
              >
                Submit for Review
              </Button>
            ) : null}

            {listing.status === 'ACTIVE' ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onToggleStatus('PAUSED')}
                disabled={busy}
                leftIcon={<PauseCircle className="h-3.5 w-3.5" />}
              >
                Pause
              </Button>
            ) : null}

            {listing.status === 'PAUSED' ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onToggleStatus('ACTIVE')}
                disabled={busy}
                leftIcon={<PlayCircle className="h-3.5 w-3.5" />}
              >
                Resume
              </Button>
            ) : null}

            {listing.status !== 'ACTIVE' ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={onDelete}
                disabled={busy}
                aria-label={`Delete ${listing.title}`}
                className="text-[#F07171] hover:bg-[#D94848]/15 hover:text-[#F07171]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function HostBookingCard({
  booking,
  onCancel,
  cancelling,
}: {
  booking: Booking;
  onCancel: () => void;
  cancelling: boolean;
}) {
  const statusMeta = getBookingStatusMeta(booking.status);
  const rawListing = booking.listing as { title?: string; city?: string } | undefined;

  return (
    <Card className="transition-colors hover:border-[#36434E]">
      <CardContent className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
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
              {booking.vehicle?.registrationNo ? (
                <Badge variant="neutral" className="font-mono">
                  {booking.vehicle.registrationNo}
                </Badge>
              ) : null}
            </div>

            <div className="text-sm font-semibold text-[#F4F6F8]">
              {rawListing?.title || 'Parking Listing'}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#9BA7B4]">
              <span className="inline-flex items-center gap-1">
                <User className="h-3.5 w-3.5 text-[#9BA7B4]" />
                {booking.renter?.fullName || booking.renter?.phoneE164 || 'Driver'}
              </span>
              <span className="font-mono text-[#F4F6F8]">
                {formatDateTime(booking.startAt)} → {formatDateTime(booking.endAt)}
              </span>
              <span className="rounded bg-[#1B2228] px-1.5 py-0.5 font-mono text-[11px]">
                {formatDuration(booking.startAt, booking.endAt)}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-4 border-t border-[#263038] pt-3 sm:border-t-0 sm:pt-0">
            <div className="text-left sm:text-right">
              <div className="font-mono text-base font-bold text-[#3CD08E] tabular-nums">
                {formatPaise(booking.hostPayoutPaise)}
              </div>
              <div className="font-mono text-[11px] text-[#667380] tabular-nums">
                Driver paid {formatPaise(booking.totalPaise)}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {booking.status === 'CONFIRMED' ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onCancel}
                  disabled={cancelling}
                  className="text-[#F07171] border-[#D94848]/40 hover:bg-[#D94848]/10"
                >
                  Cancel
                </Button>
              ) : null}
              <Link to={`/bookings/${booking.id}`}>
                <Button size="sm" variant="secondary">
                  Details
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
