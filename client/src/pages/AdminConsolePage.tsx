import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertOctagon,
  Building2,
  CheckCircle2,
  Database,
  ExternalLink,
  Gavel,
  IndianRupee,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  adminApi,
  bookingsApi,
  disputesApi,
  extractApiError,
  payoutsApi,
  type AdminListingItem,
  type Dispute,
  type DisputeDecision,
  type DisputeStatus,
  type ListingStatus,
} from '../services/api';
import { PARKING_TYPE_LABELS, formatRatePill, resolveMediaUrl } from '../utils/driverUtils';
import { cn, formatDateTime, formatPaise } from '../utils/format';
import {
  getDisputeStatusMeta,
  getListingStatusMeta,
  rupeesInputToPaise,
} from '../utils/hostUtils';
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
  Select,
  Spinner,
  Textarea,
} from '../components/ui/Primitives';

type AdminTab = 'listings' | 'disputes' | 'users' | 'ops';

const DISPUTE_DECISIONS: Array<{ value: DisputeDecision; label: string }> = [
  { value: 'REFUND_RENTER_FULL', label: 'Refund Renter (Full)' },
  { value: 'REFUND_RENTER_PARTIAL', label: 'Refund Renter (Partial)' },
  { value: 'SPLIT_REFUND', label: 'Split Refund' },
  { value: 'NO_REFUND', label: 'No Refund (Close Dispute)' },
  { value: 'HOST_PENALTY', label: 'Host Penalty' },
  { value: 'REFUND_HOST_FULL', label: 'Settle in Favor of Host (Full)' },
  { value: 'REFUND_HOST_PARTIAL', label: 'Settle in Favor of Host (Partial)' },
];

export function AdminConsolePage() {
  const location = useLocation();
  const queryClient = useQueryClient();

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const capabilities = useAuthStore((s) => s.capabilities);
  const verification = useAuthStore((s) => s.verification);

  const isAuthenticated = Boolean(accessToken && user);
  const isAdmin =
    isAuthenticated &&
    (capabilities.includes('admin') ||
      Boolean(verification?.isAdmin) ||
      Boolean(verification?.capabilities?.includes('admin')));

  const [activeTab, setActiveTab] = useState<AdminTab>('listings');
  const [banner, setBanner] = useState<{
    tone: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message: string;
  } | null>(null);

  const [listingStatusFilter, setListingStatusFilter] = useState<'ALL' | ListingStatus>(
    'PENDING_REVIEW'
  );
  const [listingCityFilter, setListingCityFilter] = useState('');
  const [rejectingListing, setRejectingListing] = useState<AdminListingItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectModalError, setRejectModalError] = useState<string | null>(null);

  const [disputeStatusFilter, setDisputeStatusFilter] = useState<'ALL' | DisputeStatus>('ALL');
  const [resolvingDispute, setResolvingDispute] = useState<Dispute | null>(null);
  const [decision, setDecision] = useState<DisputeDecision>('REFUND_RENTER_PARTIAL');
  const [reasoning, setReasoning] = useState('');
  const [refundRupees, setRefundRupees] = useState('');
  const [penaltyRupees, setPenaltyRupees] = useState('');
  const [resolveModalError, setResolveModalError] = useState<string | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [userKycFilter, setUserKycFilter] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');

  const [scheduleResult, setScheduleResult] = useState<{ scheduled: number; failed: number } | null>(
    null
  );
  const [batchResult, setBatchResult] = useState<{ processed: number; failed: number } | null>(null);
  const [auditResult, setAuditResult] = useState<{
    conflicts: Array<{ booking1: string; booking2: string }>;
    clean: boolean;
    checkedAt: string;
  } | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    enabled: isAdmin,
    queryFn: () => adminApi.getOverview(),
  });

  const listingsQuery = useQuery({
    queryKey: ['admin-listings', listingStatusFilter, listingCityFilter],
    enabled: isAdmin,
    queryFn: () =>
      adminApi.listListings({
        ...(listingStatusFilter !== 'ALL' ? { status: listingStatusFilter } : {}),
        ...(listingCityFilter.trim() ? { city: listingCityFilter.trim() } : {}),
        limit: 50,
      }),
  });

  const disputesQuery = useQuery({
    queryKey: ['admin-disputes', disputeStatusFilter],
    enabled: isAdmin,
    queryFn: () =>
      disputesApi.adminListDisputes({
        ...(disputeStatusFilter !== 'ALL' ? { status: disputeStatusFilter } : {}),
        limit: 50,
      }),
  });

  const disputeSummaryQuery = useQuery({
    queryKey: ['admin-disputes-summary'],
    enabled: isAdmin,
    queryFn: () => disputesApi.adminGetSummary(),
  });

  const usersQuery = useQuery({
    queryKey: ['admin-users', userSearch, userKycFilter, userStatusFilter],
    enabled: isAdmin,
    queryFn: () =>
      adminApi.listUsers({
        ...(userSearch.trim() ? { search: userSearch.trim() } : {}),
        ...(userKycFilter ? { kycStatus: userKycFilter } : {}),
        ...(userStatusFilter ? { status: userStatusFilter } : {}),
        limit: 50,
      }),
  });

  const reviewListingMutation = useMutation({
    mutationFn: ({
      id,
      decision: reviewDecision,
      reason,
    }: {
      id: string;
      decision: 'APPROVE' | 'REJECT';
      reason?: string;
    }) => adminApi.reviewListing(id, { decision: reviewDecision, ...(reason ? { reason } : {}) }),
    onSuccess: async (updated, vars) => {
      setRejectingListing(null);
      setRejectReason('');
      setRejectModalError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-listings'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
      ]);
      setBanner({
        tone: vars.decision === 'APPROVE' ? 'success' : 'warning',
        title: vars.decision === 'APPROVE' ? 'Listing Approved' : 'Listing Rejected',
        message: `"${updated.title}" transitioned to ${updated.status}.`,
      });
    },
    onError: (err, vars) => {
      const msg = extractApiError(err).message;
      if (vars.decision === 'REJECT' && rejectingListing) {
        setRejectModalError(msg);
        return;
      }
      setBanner({
        tone: 'error',
        title: 'Moderation Action Failed',
        message: msg,
      });
    },
  });

  const assignDisputeMutation = useMutation({
    mutationFn: (disputeId: string) => disputesApi.adminAssignDispute(disputeId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-disputes'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-disputes-summary'] }),
      ]);
      setBanner({
        tone: 'info',
        title: 'Dispute Assigned',
        message: 'Dispute moved to UNDER_REVIEW and assigned to you.',
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Assignment Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const resolveDisputeMutation = useMutation({
    mutationFn: (input: {
      disputeId: string;
      decision: DisputeDecision;
      reasoning: string;
      refundAmountPaise?: number;
      hostPenaltyPaise?: number;
    }) =>
      disputesApi.adminResolveDispute(input.disputeId, {
        decision: input.decision,
        reasoning: input.reasoning,
        ...(input.refundAmountPaise ? { refundAmountPaise: input.refundAmountPaise } : {}),
        ...(input.hostPenaltyPaise ? { hostPenaltyPaise: input.hostPenaltyPaise } : {}),
      }),
    onSuccess: async (resolved) => {
      setResolvingDispute(null);
      setReasoning('');
      setRefundRupees('');
      setPenaltyRupees('');
      setResolveModalError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-disputes'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-disputes-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
      ]);
      setBanner({
        tone: 'success',
        title: 'Dispute Resolved',
        message: `Dispute ${resolved.id.slice(0, 8)}… resolved as ${resolved.status}.`,
      });
    },
    onError: (err) => {
      const msg = extractApiError(err).message;
      if (resolvingDispute) {
        setResolveModalError(msg);
        return;
      }
      setBanner({
        tone: 'error',
        title: 'Dispute Resolution Failed',
        message: msg,
      });
    },
  });

  const schedulePayoutsMutation = useMutation({
    mutationFn: () => payoutsApi.adminSchedule(),
    onSuccess: async (res) => {
      setScheduleResult(res);
      await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      setBanner({
        tone: 'success',
        title: 'Payout Scheduler Executed',
        message: `Scheduled ${res.scheduled} payout(s) (${res.failed} skipped/failed).`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Payout Scheduling Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const processBatchMutation = useMutation({
    mutationFn: () => payoutsApi.adminProcessBatch(),
    onSuccess: async (res) => {
      setBatchResult(res);
      await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      setBanner({
        tone: 'success',
        title: 'Payout Batch Processed',
        message: `Processed ${res.processed} payout(s) (${res.failed} failed).`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Batch Processing Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const integrityAuditMutation = useMutation({
    mutationFn: () => bookingsApi.getIntegrityAudit(),
    onSuccess: (res) => {
      setAuditResult({ ...res, checkedAt: new Date().toISOString() });
      setBanner({
        tone: res.clean ? 'success' : 'error',
        title: res.clean ? 'Integrity Audit Clean' : 'Overlapping Bookings Detected',
        message: res.clean
          ? 'PostgreSQL GiST exclusion integrity check passed with zero overlapping active bays.'
          : `Found ${res.conflicts.length} conflict pair(s).`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Integrity Audit Failed',
        message: extractApiError(err).message,
      });
    },
  });

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Card className="border-[#E59A24]/40 shadow-panel">
          <CardContent className="space-y-4 p-6 sm:p-8">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-[#E59A24]" />
              <Badge variant="amber">Admin Access Required</Badge>
            </div>
            <h1 className="text-xl font-bold text-[#F4F6F8]">
              {isAuthenticated
                ? 'Your current session lacks Ops Admin privileges'
                : 'Sign in as an Ops Admin to access the Operations Console'}
            </h1>
            <p className="text-sm text-[#9BA7B4]">
              Listing moderation, dispute mediation, batch payouts, and DB overlap audits require
              an account listed in <code className="font-mono text-[#F4F6F8]">ADMIN_PHONES</code>{' '}
              with the <code className="font-mono text-[#E59A24]">admin</code> capability.
            </p>
            <div className="rounded-lg border border-[#263038] bg-[#0D1012] p-3.5 text-xs text-[#9BA7B4]">
              <strong className="text-[#F4F6F8]">Demo Admin Shortcut:</strong> Visit the sign-in
              page and select <strong className="text-[#E59A24]">Demo Admin</strong> (
              <code className="font-mono text-[#F4F6F8]">+917777777777</code>) to authenticate via
              live OTP.
            </div>
            <div className="flex flex-wrap gap-3">
              <Link to="/login" state={{ from: location.pathname }}>
                <Button>{isAuthenticated ? 'Switch to Demo Admin' : 'Sign in as Admin'}</Button>
              </Link>
              <Link to="/explore">
                <Button variant="outline">Back to Explore</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const overview = overviewQuery.data;
  const listings = listingsQuery.data?.items ?? [];
  const disputes = disputesQuery.data?.items ?? [];
  const disputeSummary = disputeSummaryQuery.data;
  const users = usersQuery.data?.items ?? [];

  const refreshAll = () => {
    overviewQuery.refetch();
    listingsQuery.refetch();
    disputesQuery.refetch();
    disputeSummaryQuery.refetch();
    usersQuery.refetch();
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#F4F6F8]">
              Admin Operations Console
            </h1>
            <Badge variant="amber">Ops Admin</Badge>
          </div>
          <p className="mt-1 text-xs text-[#9BA7B4]">
            Platform telemetry, listing moderation queue, dispute mediation, payout batches, and
            GiST overlap audit
          </p>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={refreshAll}
          loading={overviewQuery.isFetching}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
        >
          Refresh Telemetry
        </Button>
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

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
              Registered Users
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-[#F4F6F8] tabular-nums">
              {overview?.users.total ?? '—'}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
              Listings Queue
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold text-[#F4F6F8] tabular-nums">
                {overview?.listings.active ?? '—'}
              </span>
              <span className="font-mono text-xs text-[#E59A24] tabular-nums">
                {overview?.listings.pendingReview ?? 0} pending / {overview?.listings.total ?? 0} total
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
              Total Bookings
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold text-[#F4F6F8] tabular-nums">
                {overview?.bookings.total ?? '—'}
              </span>
              <span className="font-mono text-xs text-[#3CD08E] tabular-nums">
                {(overview?.bookings.byStatus?.['CONFIRMED'] ?? 0) +
                  (overview?.bookings.byStatus?.['ACTIVE'] ?? 0)}{' '}
                live
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
              Open Disputes
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-[#F07171] tabular-nums">
              {overview?.disputes.open ?? '—'}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9BA7B4]">
              Captured / Paid Out
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-[#3CD08E] tabular-nums">
              {overview ? formatPaise(overview.revenue.totalCapturedRevenuePaise) : '—'}
            </div>
            <div className="font-mono text-[11px] text-[#9BA7B4] tabular-nums">
              Host payouts:{' '}
              {overview ? formatPaise(overview.revenue.totalHostPayoutsPaise) : '—'}
            </div>
          </CardContent>
        </Card>
      </div>

      <div
        className="mt-6 flex flex-wrap gap-2 border-b border-[#263038] pb-3"
        role="tablist"
        aria-label="Admin Console sections"
      >
        {(
          [
            {
              key: 'listings',
              label: 'Listing Moderation',
              badge: overview?.listings.pendingReview ?? listings.length,
              icon: Building2,
            },
            {
              key: 'disputes',
              label: 'Disputes Queue',
              badge: overview?.disputes.open ?? disputes.length,
              icon: Gavel,
            },
            {
              key: 'users',
              label: 'Users Directory',
              badge: overview?.users.total ?? users.length,
              icon: Users,
            },
            {
              key: 'ops',
              label: 'Payout Batch & Integrity Audit',
              badge: null,
              icon: Database,
            },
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
              {tab.badge !== null ? (
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums',
                    active ? 'bg-[#E59A24]/25 text-[#F4F6F8]' : 'bg-[#0D1012] text-[#667380]'
                  )}
                >
                  {tab.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="mt-5">
        {activeTab === 'listings' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[#263038] bg-[#14191D] p-3.5">
              <div className="w-48">
                <Field label="Status Filter" htmlFor="mod-status">
                  <Select
                    id="mod-status"
                    value={listingStatusFilter}
                    onChange={(e) => setListingStatusFilter(e.target.value as 'ALL' | ListingStatus)}
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="PENDING_REVIEW">Pending Review</option>
                    <option value="ACTIVE">Active</option>
                    <option value="REJECTED">Rejected</option>
                    <option value="DRAFT">Draft</option>
                    <option value="PAUSED">Paused</option>
                  </Select>
                </Field>
              </div>
              <div className="w-56">
                <Field label="City Filter" htmlFor="mod-city">
                  <Input
                    id="mod-city"
                    value={listingCityFilter}
                    onChange={(e) => setListingCityFilter(e.target.value)}
                    placeholder="Bengaluru"
                  />
                </Field>
              </div>
            </div>

            {listingsQuery.isLoading ? (
              <div className="flex justify-center py-12">
                <Spinner />
              </div>
            ) : listingsQuery.isError ? (
              <AlertBanner tone="error" title="Could not load moderation queue">
                {extractApiError(listingsQuery.error).message}
              </AlertBanner>
            ) : listings.length === 0 ? (
              <EmptyState
                icon={<Building2 className="h-5 w-5" />}
                title="No listings match this filter"
                description="Switch the status filter to All Statuses to inspect active, draft, or rejected listings."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#263038] bg-[#14191D]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#263038] bg-[#0D1012] text-[11px] uppercase tracking-wider text-[#9BA7B4]">
                    <tr>
                      <th className="px-4 py-3">Listing</th>
                      <th className="px-4 py-3">Host</th>
                      <th className="px-4 py-3">Inventory &amp; Media</th>
                      <th className="px-4 py-3">Rate</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Moderation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#263038]">
                    {listings.map((item) => {
                      const statusMeta = getListingStatusMeta(item.status);
                      const thumb = item.photos[0]
                        ? resolveMediaUrl(item.photos[0].url || item.photos[0].objectKey)
                        : '';
                      return (
                        <tr key={item.id} className="hover:bg-[#1B2228]/50">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="h-11 w-14 shrink-0 overflow-hidden rounded border border-[#263038] bg-[#0D1012]">
                                {thumb ? (
                                  <img
                                    src={thumb}
                                    alt={item.title}
                                    className="h-full w-full object-cover"
                                  />
                                ) : null}
                              </div>
                              <div>
                                <div className="font-semibold text-[#F4F6F8]">{item.title}</div>
                                <div className="text-[11px] text-[#9BA7B4]">
                                  {item.addressLine}, {item.city} ·{' '}
                                  {PARKING_TYPE_LABELS[item.parkingType]}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-[#F4F6F8]">
                              {item.host?.fullName || 'Unnamed Host'}
                            </div>
                            <div className="font-mono text-[11px] text-[#9BA7B4]">
                              {item.host?.phoneE164 || '—'}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#667380]">
                              KYC: {item.host?.kycStatus ?? '—'} · Payout:{' '}
                              {item.host?.payoutStatus ?? '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[#9BA7B4] tabular-nums">
                            <div>{item.spaces.length} bays</div>
                            <div>
                              {item.photos.length} photos · {item.documents.length} docs
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-[#E59A24] tabular-nums">
                            {formatRatePill(item)}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {item.status === 'PENDING_REVIEW' ? (
                              <div className="inline-flex items-center gap-2">
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    reviewListingMutation.mutate({
                                      id: item.id,
                                      decision: 'APPROVE',
                                    })
                                  }
                                  loading={reviewListingMutation.isPending}
                                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                                >
                                  Approve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => {
                                    setRejectingListing(item);
                                    setRejectReason('');
                                    setRejectModalError(null);
                                  }}
                                  leftIcon={<XCircle className="h-3.5 w-3.5" />}
                                >
                                  Reject
                                </Button>
                              </div>
                            ) : (
                              <Link
                                to={`/listings/${item.id}`}
                                className="inline-flex items-center gap-1 text-xs text-[#9BA7B4] hover:text-[#E59A24]"
                              >
                                <span>View</span>
                                <ExternalLink className="h-3 w-3" />
                              </Link>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {activeTab === 'disputes' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#263038] bg-[#14191D] p-3.5">
              <div className="w-52">
                <Field label="Dispute Status" htmlFor="disp-status">
                  <Select
                    id="disp-status"
                    value={disputeStatusFilter}
                    onChange={(e) =>
                      setDisputeStatusFilter(e.target.value as 'ALL' | DisputeStatus)
                    }
                  >
                    <option value="ALL">All Disputes</option>
                    <option value="OPEN">Open</option>
                    <option value="UNDER_REVIEW">Under Review</option>
                    <option value="RESOLVED_RENTER">Resolved (Renter)</option>
                    <option value="RESOLVED_HOST">Resolved (Host)</option>
                    <option value="RESOLVED_SPLIT">Resolved (Split)</option>
                  </Select>
                </Field>
              </div>

              {disputeSummary ? (
                <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-[#9BA7B4] tabular-nums">
                  <span>Total: {disputeSummary.total}</span>
                  <span className="text-[#F07171]">Open: {disputeSummary.open}</span>
                  <span className="text-[#F0AD3E]">Review: {disputeSummary.underReview}</span>
                  <span className="text-[#3CD08E]">Resolved: {disputeSummary.resolved}</span>
                  <span>Avg: {disputeSummary.avgResolutionTimeHours.toFixed(1)}h</span>
                </div>
              ) : null}
            </div>

            {disputesQuery.isLoading ? (
              <div className="flex justify-center py-12">
                <Spinner />
              </div>
            ) : disputes.length === 0 ? (
              <EmptyState
                icon={<Gavel className="h-5 w-5" />}
                title="No disputes in queue"
                description="All raised disputes and evidence submissions will appear here for mediation."
              />
            ) : (
              <div className="space-y-3">
                {disputes.map((d) => {
                  const meta = getDisputeStatusMeta(d.status);
                  const canResolve = d.status === 'OPEN' || d.status === 'UNDER_REVIEW';
                  return (
                    <Card key={d.id}>
                      <CardContent className="p-4 sm:p-5">
                        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={meta.variant}>{meta.label}</Badge>
                              <Badge variant="neutral" className="font-mono">
                                {d.category}
                              </Badge>
                              <span className="font-mono text-xs text-[#9BA7B4]">
                                Dispute {d.id.slice(0, 8)}…
                              </span>
                              <Link
                                to={`/bookings/${d.bookingId}`}
                                className="inline-flex items-center gap-1 font-mono text-xs text-[#E59A24] hover:underline"
                              >
                                <span>Booking {d.bookingId.slice(0, 8)}…</span>
                                <ExternalLink className="h-3 w-3" />
                              </Link>
                            </div>

                            <p className="text-sm text-[#F4F6F8]">{d.description}</p>

                            <div className="font-mono text-[11px] text-[#667380]">
                              Raised {formatDateTime(d.createdAt, { includeYear: true })} ·
                              RaisedBy: {d.raisedBy.slice(0, 8)}… · Against:{' '}
                              {d.againstUserId.slice(0, 8)}…
                            </div>

                            {d.evidence.length > 0 ? (
                              <div className="space-y-1 pt-1">
                                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9BA7B4]">
                                  Evidence ({d.evidence.length})
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {d.evidence.map((ev, idx) => (
                                    <a
                                      key={`${ev.url}-${idx}`}
                                      href={ev.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1.5 rounded border border-[#263038] bg-[#0D1012] px-2.5 py-1 text-xs text-[#F0AD3E] hover:border-[#E59A24]"
                                    >
                                      <span className="font-mono uppercase">[{ev.type}]</span>
                                      <span className="max-w-[200px] truncate">
                                        {ev.description || ev.url}
                                      </span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ))}
                                </div>
                              </div>
                            ) : null}

                            {d.resolution ? (
                              <div className="rounded-lg border border-[#22A06B]/30 bg-[#22A06B]/10 p-3 text-xs">
                                <div className="font-semibold text-[#3CD08E]">
                                  Resolution: {d.resolution.decision}
                                </div>
                                <p className="mt-0.5 text-[#F4F6F8]">{d.resolution.reasoning}</p>
                                <div className="mt-1 flex flex-wrap gap-3 font-mono text-[11px] text-[#9BA7B4]">
                                  {d.resolution.refundAmountPaise ? (
                                    <span>
                                      Refund: {formatPaise(d.resolution.refundAmountPaise)}
                                    </span>
                                  ) : null}
                                  {d.resolution.hostPenaltyPaise ? (
                                    <span>
                                      Host Penalty: {formatPaise(d.resolution.hostPenaltyPaise)}
                                    </span>
                                  ) : null}
                                  <span>
                                    Decided {formatDateTime(d.resolution.decidedAt, { includeYear: true })}
                                  </span>
                                </div>
                              </div>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            {d.status === 'OPEN' ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={assignDisputeMutation.isPending}
                                onClick={() => assignDisputeMutation.mutate(d.id)}
                              >
                                Assign to Me
                              </Button>
                            ) : null}
                            {canResolve ? (
                              <Button
                                size="sm"
                                onClick={() => {
                                  setResolvingDispute(d);
                                  setDecision('REFUND_RENTER_PARTIAL');
                                  setReasoning('');
                                  setRefundRupees('');
                                  setPenaltyRupees('');
                                  setResolveModalError(null);
                                }}
                                leftIcon={<Gavel className="h-3.5 w-3.5" />}
                              >
                                Resolve
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {activeTab === 'users' ? (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-xl border border-[#263038] bg-[#14191D] p-3.5 sm:grid-cols-3">
              <Field label="Search Name / Phone / Email" htmlFor="usr-search">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667380]" />
                  <Input
                    id="usr-search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Rohan or +91..."
                    className="pl-8"
                  />
                </div>
              </Field>
              <Field label="KYC Filter" htmlFor="usr-kyc">
                <Select
                  id="usr-kyc"
                  value={userKycFilter}
                  onChange={(e) => setUserKycFilter(e.target.value)}
                >
                  <option value="">All KYC Statuses</option>
                  <option value="VERIFIED">VERIFIED</option>
                  <option value="PENDING">PENDING</option>
                  <option value="NONE">NONE</option>
                  <option value="REJECTED">REJECTED</option>
                </Select>
              </Field>
              <Field label="Account Status" htmlFor="usr-status">
                <Select
                  id="usr-status"
                  value={userStatusFilter}
                  onChange={(e) => setUserStatusFilter(e.target.value)}
                >
                  <option value="">All Account Statuses</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="DELETED">DELETED</option>
                </Select>
              </Field>
            </div>

            {usersQuery.isLoading ? (
              <div className="flex justify-center py-12">
                <Spinner />
              </div>
            ) : users.length === 0 ? (
              <EmptyState
                icon={<Users className="h-5 w-5" />}
                title="No users match your search"
                description="Clear filters to inspect all registered drivers and hosts."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#263038] bg-[#14191D]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#263038] bg-[#0D1012] text-[11px] uppercase tracking-wider text-[#9BA7B4]">
                    <tr>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Verifications</th>
                      <th className="px-4 py-3">Host Payout</th>
                      <th className="px-4 py-3">Activity</th>
                      <th className="px-4 py-3">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#263038]">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-[#1B2228]/50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#F4F6F8]">
                            {u.fullName || 'Unnamed User'}
                          </div>
                          <div className="font-mono text-[11px] text-[#9BA7B4]">
                            {u.phoneE164 || '—'} · {u.email || 'no email'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            <Badge variant={u.phoneVerified ? 'emerald' : 'neutral'}>Phone</Badge>
                            <Badge variant={u.emailVerified ? 'emerald' : 'neutral'}>Email</Badge>
                            <Badge
                              variant={
                                u.kycStatus === 'VERIFIED'
                                  ? 'emerald'
                                  : u.kycStatus === 'REJECTED'
                                    ? 'crimson'
                                    : 'amber'
                              }
                            >
                              KYC: {u.kycStatus}
                            </Badge>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={u.payoutStatus === 'VERIFIED' ? 'emerald' : 'neutral'}>
                            {u.payoutStatus}
                          </Badge>
                          <div className="mt-1 font-mono text-[11px] text-[#667380]">
                            Reliability: {u.reliabilityScore.toFixed(2)}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#9BA7B4] tabular-nums">
                          {u.counts.bookings} bookings · {u.counts.listings} listings ·{' '}
                          {u.counts.vehicles} vehicles
                        </td>
                        <td className="px-4 py-3 font-mono text-[#667380]">
                          {formatDateTime(u.createdAt, { includeYear: true })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {activeTab === 'ops' ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <IndianRupee className="h-4 w-4 text-[#E59A24]" />
                  <CardTitle>Host Payout Scheduler &amp; Batch Runner</CardTitle>
                </div>
                <CardDescription>
                  Create payout ledger items for completed bookings and settle eligible transfers.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-3">
                  <Button
                    onClick={() => schedulePayoutsMutation.mutate()}
                    loading={schedulePayoutsMutation.isPending}
                    leftIcon={<Play className="h-4 w-4" />}
                  >
                    Schedule Completed Payouts
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => processBatchMutation.mutate()}
                    loading={processBatchMutation.isPending}
                    leftIcon={<Activity className="h-4 w-4 text-[#22A06B]" />}
                  >
                    Process Eligible Batch
                  </Button>
                </div>

                {scheduleResult ? (
                  <div className="rounded-lg border border-[#263038] bg-[#0D1012] p-3 text-xs">
                    <div className="font-semibold text-[#F4F6F8]">Last Schedule Run</div>
                    <div className="mt-1 flex gap-4 font-mono tabular-nums">
                      <span className="text-[#3CD08E]">Scheduled: {scheduleResult.scheduled}</span>
                      <span className="text-[#9BA7B4]">Skipped/Failed: {scheduleResult.failed}</span>
                    </div>
                  </div>
                ) : null}

                {batchResult ? (
                  <div className="rounded-lg border border-[#263038] bg-[#0D1012] p-3 text-xs">
                    <div className="font-semibold text-[#F4F6F8]">Last Batch Execution</div>
                    <div className="mt-1 flex gap-4 font-mono tabular-nums">
                      <span className="text-[#3CD08E]">Processed: {batchResult.processed}</span>
                      <span className="text-[#F07171]">Failed: {batchResult.failed}</span>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#22A06B]" />
                  <CardTitle>PostgreSQL Overlap Integrity Audit</CardTitle>
                </div>
                <CardDescription>
                  Verifies zero overlapping active/confirmed/held bookings per physical bay (
                  <code className="font-mono">EXCLUDE USING gist</code>).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Button
                  onClick={() => integrityAuditMutation.mutate()}
                  loading={integrityAuditMutation.isPending}
                  leftIcon={<Database className="h-4 w-4" />}
                >
                  Run Overlap Integrity Audit
                </Button>

                {auditResult ? (
                  auditResult.clean ? (
                    <AlertBanner tone="success" title="Zero Overlapping Bookings Found">
                      Database invariant verified at{' '}
                      <span className="font-mono">
                        {formatDateTime(auditResult.checkedAt, { includeYear: true })}
                      </span>
                      . 0 conflicting bay intervals.
                    </AlertBanner>
                  ) : (
                    <AlertBanner tone="error" title="Overlap Conflicts Detected">
                      <div className="space-y-1">
                        {auditResult.conflicts.map((c, idx) => (
                          <div key={idx} className="flex items-center gap-2 font-mono text-xs">
                            <AlertOctagon className="h-3.5 w-3.5 text-[#F07171]" />
                            <span>
                              {c.booking1} ↔ {c.booking2}
                            </span>
                          </div>
                        ))}
                      </div>
                    </AlertBanner>
                  )
                ) : (
                  <div className="rounded-lg border border-dashed border-[#263038] p-4 text-xs text-[#667380]">
                    Run the audit to query <code className="font-mono">/v1/bookings/integrity-audit</code>.
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>

      {rejectingListing ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-modal-title"
        >
          <Card className="w-full max-w-md border-[#D94848]/50 shadow-panel">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle id="reject-modal-title">Reject Listing</CardTitle>
                <CardDescription>{rejectingListing.title}</CardDescription>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRejectingListing(null);
                  setRejectModalError(null);
                }}
                className="text-[#9BA7B4] hover:text-[#F4F6F8]"
                aria-label="Close reject dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4">
              {rejectModalError ? (
                <AlertBanner tone="error" title="Could Not Reject Listing">
                  {rejectModalError}
                </AlertBanner>
              ) : null}
              <Field label="Rejection Reason (optional)" htmlFor="reject-reason">
                <Textarea
                  id="reject-reason"
                  value={rejectReason}
                  onChange={(e) => {
                    setRejectReason(e.target.value);
                    if (rejectModalError) setRejectModalError(null);
                  }}
                  placeholder="Entrance gate photo is blurry; please upload a clear daytime photo."
                />
              </Field>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setRejectingListing(null);
                    setRejectModalError(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  loading={reviewListingMutation.isPending}
                  onClick={() => {
                    setRejectModalError(null);
                    reviewListingMutation.mutate({
                      id: rejectingListing.id,
                      decision: 'REJECT',
                      ...(rejectReason.trim() ? { reason: rejectReason.trim() } : {}),
                    });
                  }}
                >
                  Confirm Rejection
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {resolvingDispute ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="resolve-modal-title"
        >
          <Card className="w-full max-w-lg border-[#E59A24]/50 shadow-panel">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle id="resolve-modal-title">Resolve Dispute</CardTitle>
                <CardDescription>
                  Dispute {resolvingDispute.id.slice(0, 8)}… · {resolvingDispute.category}
                </CardDescription>
              </div>
              <button
                type="button"
                onClick={() => {
                  setResolvingDispute(null);
                  setResolveModalError(null);
                }}
                className="text-[#9BA7B4] hover:text-[#F4F6F8]"
                aria-label="Close resolve dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="space-y-4">
              {resolveModalError ? (
                <AlertBanner tone="error" title="Could Not Resolve Dispute">
                  {resolveModalError}
                </AlertBanner>
              ) : null}

              <div className="rounded-lg border border-[#263038] bg-[#0D1012] p-3 text-xs text-[#9BA7B4]">
                {resolvingDispute.description}
              </div>

              <Field label="Resolution Decision" htmlFor="res-decision">
                <Select
                  id="res-decision"
                  value={decision}
                  onChange={(e) => {
                    setDecision(e.target.value as DisputeDecision);
                    if (resolveModalError) setResolveModalError(null);
                  }}
                >
                  {DISPUTE_DECISIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Renter Refund (₹)"
                  htmlFor="res-refund"
                  hint={
                    rupeesInputToPaise(refundRupees)
                      ? `= ${rupeesInputToPaise(refundRupees)} paise`
                      : 'Optional'
                  }
                >
                  <Input
                    id="res-refund"
                    type="number"
                    min={0}
                    step="1"
                    value={refundRupees}
                    onChange={(e) => {
                      setRefundRupees(e.target.value);
                      if (resolveModalError) setResolveModalError(null);
                    }}
                    placeholder="100"
                    className="font-mono"
                  />
                </Field>

                <Field
                  label="Host Penalty (₹)"
                  htmlFor="res-penalty"
                  hint={
                    rupeesInputToPaise(penaltyRupees)
                      ? `= ${rupeesInputToPaise(penaltyRupees)} paise`
                      : 'Optional'
                  }
                >
                  <Input
                    id="res-penalty"
                    type="number"
                    min={0}
                    step="1"
                    value={penaltyRupees}
                    onChange={(e) => {
                      setPenaltyRupees(e.target.value);
                      if (resolveModalError) setResolveModalError(null);
                    }}
                    placeholder="50"
                    className="font-mono"
                  />
                </Field>
              </div>

              <Field
                label="Mediator Reasoning (min 10 chars)"
                htmlFor="res-reasoning"
              >
                <Textarea
                  id="res-reasoning"
                  value={reasoning}
                  onChange={(e) => {
                    setReasoning(e.target.value);
                    if (resolveModalError) setResolveModalError(null);
                  }}
                  hasError={Boolean(resolveModalError && reasoning.trim().length < 10)}
                  placeholder="Reviewed gate timestamp logs and host photo evidence; partial refund approved."
                />
              </Field>

              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setResolvingDispute(null);
                    setResolveModalError(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  loading={resolveDisputeMutation.isPending}
                  onClick={() => {
                    if (reasoning.trim().length < 10) {
                      setResolveModalError(
                        'Provide at least 10 characters of resolution reasoning.'
                      );
                      return;
                    }
                    setResolveModalError(null);
                    resolveDisputeMutation.mutate({
                      disputeId: resolvingDispute.id,
                      decision,
                      reasoning: reasoning.trim(),
                      refundAmountPaise: rupeesInputToPaise(refundRupees),
                      hostPenaltyPaise: rupeesInputToPaise(penaltyRupees),
                    });
                  }}
                >
                  Submit Decision
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
