import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeCheck,
  Car,
  CheckCircle2,
  Edit3,
  KeyRound,
  Laptop,
  MailCheck,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  authApi,
  extractApiError,
  vehiclesApi,
  verificationApi,
  type Vehicle,
  type VehicleClass,
} from '../services/api';
import { VEHICLE_CLASS_LABELS } from '../utils/driverUtils';
import { cn, formatDateTime, formatPaise } from '../utils/format';
import { extractSessionIdFromJwt, useAuthStore } from '../stores/authStore';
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
} from '../components/ui/Primitives';

const VEHICLE_CLASSES: VehicleClass[] = [
  'TWO_WHEELER',
  'HATCHBACK',
  'SEDAN',
  'SUV',
  'LARGE',
];

export function AccountPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const verification = useAuthStore((s) => s.verification);
  const setUser = useAuthStore((s) => s.setUser);
  const setCapabilities = useAuthStore((s) => s.setCapabilities);
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const isAuthenticated = Boolean(accessToken && user);
  const currentSessionId = extractSessionIdFromJwt(accessToken);

  const [banner, setBanner] = useState<{
    tone: 'success' | 'error' | 'warning' | 'info';
    title: string;
    message: string;
  } | null>(null);

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phoneVerifyInput, setPhoneVerifyInput] = useState(user?.phoneE164 ?? '+91');

  const [regNo, setRegNo] = useState('');
  const [vehicleClass, setVehicleClass] = useState<VehicleClass>('HATCHBACK');
  const [heightCm, setHeightCm] = useState('');
  const [widthCm, setWidthCm] = useState('');
  const [lengthCm, setLengthCm] = useState('');

  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [editClass, setEditClass] = useState<VehicleClass>('HATCHBACK');
  const [editHeightCm, setEditHeightCm] = useState('');
  const [editWidthCm, setEditWidthCm] = useState('');
  const [editLengthCm, setEditLengthCm] = useState('');

  const syncAuthStore = async () => {
    const [me, verif] = await Promise.all([authApi.getMe(), authApi.getVerification()]);
    setUser(me);
    setCapabilities(verif.capabilities.capabilities ?? [], verif.capabilities);
    return { me, verif };
  };

  const statusQuery = useQuery({
    queryKey: ['account-verification-status', user?.id],
    enabled: isAuthenticated,
    queryFn: async () => {
      const [me, verif, status] = await Promise.all([
        authApi.getMe(),
        authApi.getVerification(),
        verificationApi.getStatus(),
      ]);
      setUser(me);
      setCapabilities(verif.capabilities.capabilities ?? [], verif.capabilities);
      return { me, verif, status };
    },
  });

  useEffect(() => {
    if (!statusQuery.data?.me) return;
    setFullName(statusQuery.data.me.fullName ?? '');
    setEmail(statusQuery.data.me.email ?? '');
  }, [statusQuery.data?.me]);

  const vehiclesQuery = useQuery({
    queryKey: ['my-vehicles', user?.id],
    enabled: isAuthenticated,
    queryFn: () => vehiclesApi.list(),
  });

  const sessionsQuery = useQuery({
    queryKey: ['my-sessions', user?.id],
    enabled: isAuthenticated,
    queryFn: () => authApi.getSessions(),
  });

  const updateProfileMutation = useMutation({
    mutationFn: (input: { fullName?: string; email?: string }) => authApi.updateMe(input),
    onSuccess: async (updatedUser) => {
      setUser(updatedUser);
      await syncAuthStore();
      await queryClient.invalidateQueries({ queryKey: ['account-verification-status'] });
      setBanner({
        tone: 'success',
        title: 'Profile Updated',
        message: 'Your name and email address have been saved.',
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Profile Update Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const mockPhoneMutation = useMutation({
    mutationFn: () => {
      const candidatePhone = phoneVerifyInput.trim() || user?.phoneE164?.trim() || '';
      if (!/^\+[1-9]\d{1,14}$/.test(candidatePhone)) {
        return Promise.reject(new Error('Enter a valid E.164 phone number (e.g. +919876543210)'));
      }
      return verificationApi.mockVerifyPhone({ phone: candidatePhone });
    },
    onSuccess: async () => {
      await syncAuthStore();
      await queryClient.invalidateQueries({ queryKey: ['account-verification-status'] });
      setBanner({
        tone: 'success',
        title: 'Phone Verified',
        message: 'Phone number linked and verified via mock verifier.',
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Phone Verification Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const mockEmailMutation = useMutation({
    mutationFn: () => {
      const candidateEmail = email.trim() || user?.email?.trim() || '';
      if (!candidateEmail) {
        return Promise.reject(new Error('Please enter an email address before verifying'));
      }
      return verificationApi.mockVerifyEmail({ email: candidateEmail });
    },
    onSuccess: async () => {
      await syncAuthStore();
      await queryClient.invalidateQueries({ queryKey: ['account-verification-status'] });
      setBanner({
        tone: 'success',
        title: 'Email Verified',
        message: 'Email verification completed via mock verifier and capabilities refreshed.',
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Email Verification Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const mockKycMutation = useMutation({
    mutationFn: () => verificationApi.mockVerifyKyc(),
    onSuccess: async () => {
      await syncAuthStore();
      await queryClient.invalidateQueries({ queryKey: ['account-verification-status'] });
      setBanner({
        tone: 'success',
        title: 'Identity KYC Verified',
        message: 'KYC status is now VERIFIED. Higher booking limits and Host eligibility unlocked.',
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'KYC Verification Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const createVehicleMutation = useMutation({
    mutationFn: (input: {
      registrationNo: string;
      class: VehicleClass;
      heightCm?: number;
      widthCm?: number;
      lengthCm?: number;
    }) => vehiclesApi.create(input),
    onSuccess: async (created) => {
      setRegNo('');
      setHeightCm('');
      setWidthCm('');
      setLengthCm('');
      await syncAuthStore();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-vehicles'] }),
        queryClient.invalidateQueries({ queryKey: ['account-verification-status'] }),
      ]);
      setBanner({
        tone: 'success',
        title: 'Vehicle Added',
        message: `${created.registrationNo} added to your garage.`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Could Not Add Vehicle',
        message: extractApiError(err).message,
      });
    },
  });

  const updateVehicleMutation = useMutation({
    mutationFn: ({
      vehicleId,
      input,
    }: {
      vehicleId: string;
      input: { class?: VehicleClass; heightCm?: number; widthCm?: number; lengthCm?: number };
    }) => vehiclesApi.update(vehicleId, input),
    onSuccess: async (updated) => {
      setEditingVehicleId(null);
      await queryClient.invalidateQueries({ queryKey: ['my-vehicles'] });
      setBanner({
        tone: 'success',
        title: 'Vehicle Updated',
        message: `Updated ${updated.registrationNo}.`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Vehicle Update Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const deleteVehicleMutation = useMutation({
    mutationFn: (vehicleId: string) => vehiclesApi.remove(vehicleId),
    onSuccess: async () => {
      await syncAuthStore();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-vehicles'] }),
        queryClient.invalidateQueries({ queryKey: ['account-verification-status'] }),
      ]);
      setBanner({
        tone: 'info',
        title: 'Vehicle Removed',
        message: 'Vehicle removed from your garage.',
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Delete Vehicle Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const mockVerifyVehicleMutation = useMutation({
    mutationFn: (vehicleId: string) => verificationApi.mockVerifyVehicle(vehicleId),
    onSuccess: async (res) => {
      await syncAuthStore();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-vehicles'] }),
        queryClient.invalidateQueries({ queryKey: ['account-verification-status'] }),
      ]);
      setBanner({
        tone: 'success',
        title: 'Vehicle Verified',
        message: `${res.vehicle.registrationNo} marked as verified.`,
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Vehicle Verification Failed',
        message: extractApiError(err).message,
      });
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => authApi.revokeSession(sessionId),
    onSuccess: async (_data, sessionId) => {
      const revokedRow = (sessionsQuery.data?.items ?? []).find((s) => s.id === sessionId);
      const revokedCurrent = Boolean(
        revokedRow?.isCurrent ||
          (currentSessionId &&
            (revokedRow?.familyId === currentSessionId || sessionId === currentSessionId))
      );

      if (revokedCurrent) {
        clearAuth();
        queryClient.clear();
        navigate('/login', { replace: true });
        return;
      }

      await queryClient.invalidateQueries({ queryKey: ['my-sessions'] });
      setBanner({
        tone: 'info',
        title: 'Session Revoked',
        message: 'Selected device session has been revoked.',
      });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Revoke Failed',
        message: extractApiError(err).message,
      });
    },
  });

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Card className="shadow-panel">
          <CardContent className="space-y-4 p-6 sm:p-8">
            <Badge variant="amber">Account &amp; Garage</Badge>
            <h1 className="text-xl font-bold text-[#F4F6F8]">
              Sign in to manage verification &amp; vehicles
            </h1>
            <p className="text-sm text-[#9BA7B4]">
              Edit your profile, complete email or KYC verification, manage registered vehicles, and
              review active sessions.
            </p>
            <Link to="/login" state={{ from: location.pathname }}>
              <Button>Sign in with OTP</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const verifStatus = statusQuery.data?.status;
  const activeCap = statusQuery.data?.verif.capabilities ?? verification;
  const phoneVerified = Boolean(
    verifStatus?.phoneVerified ?? activeCap?.verificationFlags?.phoneVerified ?? user?.phoneVerifiedAt
  );
  const emailVerified = Boolean(
    verifStatus?.emailVerified ?? activeCap?.verificationFlags?.emailVerified ?? user?.emailVerifiedAt
  );
  const vehicleAdded = Boolean(
    verifStatus?.vehicleAdded ?? activeCap?.verificationFlags?.vehicleAdded
  );
  const kycVerified = Boolean(
    verifStatus?.kycVerified ?? activeCap?.verificationFlags?.kycVerified ?? user?.kycStatus === 'VERIFIED'
  );
  const payoutVerified = Boolean(
    verifStatus?.payoutVerified ?? activeCap?.verificationFlags?.payoutVerified
  );
  const canBook = Boolean(verifStatus?.capabilities.canBook ?? activeCap?.canBook);
  const canList = Boolean(verifStatus?.capabilities.canList ?? activeCap?.canList);
  const allowDemoVerification = Boolean(verifStatus?.allowDemoVerification ?? true);

  const vehicles = vehiclesQuery.data?.items ?? [];
  const sessions = sessionsQuery.data?.items ?? [];

  const parseDim = (raw: string): number | undefined => {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return undefined;
    return Math.round(num);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const payload: { fullName?: string; email?: string } = {};
    if (fullName.trim()) payload.fullName = fullName.trim();
    if (email.trim()) payload.email = email.trim();
    if (!payload.fullName && !payload.email) {
      setBanner({
        tone: 'error',
        title: 'Nothing to Update',
        message: 'Enter a name or valid email address.',
      });
      return;
    }
    updateProfileMutation.mutate(payload);
  };

  const handleAddVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const cleanReg = regNo.trim().toUpperCase();
    if (!cleanReg) {
      setBanner({
        tone: 'error',
        title: 'Registration Required',
        message: 'Enter a vehicle registration number (e.g. KA01AB1234).',
      });
      return;
    }
    createVehicleMutation.mutate({
      registrationNo: cleanReg,
      class: vehicleClass,
      ...(parseDim(heightCm) ? { heightCm: parseDim(heightCm) } : {}),
      ...(parseDim(widthCm) ? { widthCm: parseDim(widthCm) } : {}),
      ...(parseDim(lengthCm) ? { lengthCm: parseDim(lengthCm) } : {}),
    });
  };

  const startEditVehicle = (v: Vehicle) => {
    setEditingVehicleId(v.id);
    setEditClass(v.class);
    setEditHeightCm(v.heightCm ? String(v.heightCm) : '');
    setEditWidthCm(v.widthCm ? String(v.widthCm) : '');
    setEditLengthCm(v.lengthCm ? String(v.lengthCm) : '');
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#F4F6F8]">
            Account, Verification &amp; Garage
          </h1>
          <p className="mt-1 text-xs text-[#9BA7B4]">
            Profile details, capability checklist, vehicle garage, and active EdDSA sessions
          </p>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            statusQuery.refetch();
            vehiclesQuery.refetch();
            sessionsQuery.refetch();
          }}
          loading={statusQuery.isFetching || vehiclesQuery.isFetching || sessionsQuery.isFetching}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
        >
          Refresh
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

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#E59A24]" />
                <CardTitle>Profile Details</CardTitle>
              </div>
              <Badge variant={user?.status === 'ACTIVE' ? 'emerald' : 'crimson'}>
                {user?.status ?? 'ACTIVE'}
              </Badge>
            </div>
            <CardDescription>
              Registered mobile number and driver/host identity contact details
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#667380]">
                    Verified Phone
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#F4F6F8]">
                    {user?.phoneE164 || '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#667380]">
                    Member Since
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-[#9BA7B4]">
                    {formatDateTime(user?.createdAt, { includeYear: true })}
                  </div>
                </div>
              </div>

              <Field label="Full Name" htmlFor="profile-fullname">
                <Input
                  id="profile-fullname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Rohan Mehta"
                />
              </Field>

              <Field label="Email Address" htmlFor="profile-email">
                <Input
                  id="profile-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="driver@example.com"
                />
              </Field>

              <Button
                type="submit"
                loading={updateProfileMutation.isPending}
                leftIcon={<Save className="h-4 w-4" />}
              >
                Save Profile
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#E59A24]" />
                <CardTitle>Verification &amp; Capabilities</CardTitle>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge variant={canBook ? 'emerald' : 'amber'}>
                  {canBook ? 'canBook' : 'Booking Locked'}
                </Badge>
                <Badge variant={canList ? 'emerald' : 'neutral'}>
                  {canList ? 'canList' : 'Host Locked'}
                </Badge>
              </div>
            </div>
            <CardDescription>
              Unlock instant booking (`phone + email + vehicle`) and hosting (`KYC + payout`).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!allowDemoVerification && (!phoneVerified || !emailVerified || !vehicleAdded || !kycVerified) ? (
              <div className="rounded-lg border border-[#E59A24]/30 bg-[#E59A24]/10 px-3 py-2 text-xs text-[#F4D08A]">
                Self-serve demo verification is currently disabled on the API (`ALLOW_DEMO_VERIFICATION=false`).
                Enable `ALLOW_DEMO_VERIFICATION=true` in `.env` and restart the server to verify phone, vehicles, and KYC here.
              </div>
            ) : null}

            <div className="space-y-2">
              <VerificationRow
                label="Phone OTP Verified"
                verified={phoneVerified}
                detail={user?.phoneE164 || 'Add & verify mobile number to enable bookings'}
                action={
                  !phoneVerified && allowDemoVerification ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={phoneVerifyInput}
                        onChange={(e) => setPhoneVerifyInput(e.target.value)}
                        placeholder="+919876543210"
                        aria-label="Mock verification phone number"
                        className="h-8 w-36 font-mono text-xs"
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={mockPhoneMutation.isPending}
                        onClick={() => mockPhoneMutation.mutate()}
                      >
                        Verify Phone (Mock)
                      </Button>
                    </div>
                  ) : null
                }
              />

              <VerificationRow
                label="Email Verified"
                verified={emailVerified}
                detail={
                  email.trim() || user?.email?.trim()
                    ? email.trim() || user?.email || ''
                    : 'Enter an email address in Profile Details before verifying'
                }
                action={
                  !emailVerified && allowDemoVerification ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={mockEmailMutation.isPending}
                      disabled={!email.trim() && !user?.email?.trim()}
                      onClick={() => {
                        const candidateEmail = email.trim() || user?.email?.trim() || '';
                        if (!candidateEmail) {
                          setBanner({
                            tone: 'error',
                            title: 'Email Required',
                            message: 'Please enter an email address before verifying.',
                          });
                          return;
                        }
                        mockEmailMutation.mutate();
                      }}
                      leftIcon={<MailCheck className="h-3.5 w-3.5 text-[#E59A24]" />}
                    >
                      Verify Email (Mock)
                    </Button>
                  ) : null
                }
              />

              <VerificationRow
                label="Verified Vehicle Added"
                verified={vehicleAdded}
                detail={
                  vehicleAdded
                    ? `${vehicles.length} vehicle(s) in garage`
                    : vehicles.some((v) => !v.verifiedAt)
                      ? `${vehicles.length} unverified vehicle(s) — verify below`
                      : 'Add a vehicle in your garage below'
                }
                action={(() => {
                  const firstUnverified = vehicles.find((v) => !v.verifiedAt);
                  if (!vehicleAdded && firstUnverified && allowDemoVerification) {
                    return (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={mockVerifyVehicleMutation.isPending}
                        onClick={() => mockVerifyVehicleMutation.mutate(firstUnverified.id)}
                      >
                        Verify Vehicle (Mock)
                      </Button>
                    );
                  }
                  return null;
                })()}
              />

              <VerificationRow
                label="Identity KYC"
                verified={kycVerified}
                detail={`Status: ${verifStatus?.kycStatus ?? user?.kycStatus ?? 'NONE'}`}
                action={
                  !kycVerified && allowDemoVerification ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={mockKycMutation.isPending}
                      onClick={() => mockKycMutation.mutate()}
                      leftIcon={<BadgeCheck className="h-3.5 w-3.5 text-[#E59A24]" />}
                    >
                      Complete KYC (Mock)
                    </Button>
                  ) : null
                }
              />

              <VerificationRow
                label="Host Payout Bank Account"
                verified={payoutVerified}
                detail={payoutVerified ? 'Fund account verified' : 'Link bank in Host Studio'}
                action={
                  !payoutVerified ? (
                    <Link to="/host">
                      <Button size="sm" variant="outline">
                        Setup Bank →
                      </Button>
                    </Link>
                  ) : null
                }
              />
            </div>

            {activeCap ? (
              <div className="grid grid-cols-2 gap-2.5 border-t border-[#263038] pt-3 text-xs">
                <div className="rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-[#667380]">
                    Max Booking Value
                  </div>
                  <div className="mt-0.5 font-mono font-semibold text-[#F4F6F8] tabular-nums">
                    {formatPaise(activeCap.maxBookingValuePaise)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#263038] bg-[#0D1012] px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-[#667380]">
                    Max Active Bookings
                  </div>
                  <div className="mt-0.5 font-mono font-semibold text-[#F4F6F8] tabular-nums">
                    {activeCap.maxActiveBookings} concurrent
                  </div>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Car className="h-4 w-4 text-[#E59A24]" />
            <CardTitle>Vehicle Garage</CardTitle>
          </div>
          <CardDescription>
            Manage vehicles used for booking holds, clearance matching, and entry passes
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <form
            onSubmit={handleAddVehicle}
            className="grid gap-3 rounded-xl border border-[#263038] bg-[#0D1012] p-4 sm:grid-cols-6 sm:items-end"
          >
            <div className="sm:col-span-2">
              <Field label="Registration No." htmlFor="veh-reg">
                <Input
                  id="veh-reg"
                  value={regNo}
                  onChange={(e) => setRegNo(e.target.value.toUpperCase())}
                  placeholder="KA01AB1234"
                  maxLength={20}
                  className="font-mono uppercase"
                  required
                />
              </Field>
            </div>
            <div>
              <Field label="Class" htmlFor="veh-class">
                <Select
                  id="veh-class"
                  value={vehicleClass}
                  onChange={(e) => setVehicleClass(e.target.value as VehicleClass)}
                >
                  {VEHICLE_CLASSES.map((vc) => (
                    <option key={vc} value={vc}>
                      {VEHICLE_CLASS_LABELS[vc]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div>
              <Field label="Height (cm)" htmlFor="veh-h">
                <Input
                  id="veh-h"
                  type="number"
                  min={50}
                  max={300}
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  placeholder="155"
                  className="font-mono"
                />
              </Field>
            </div>
            <div>
              <Field label="Width (cm)" htmlFor="veh-w">
                <Input
                  id="veh-w"
                  type="number"
                  min={50}
                  max={300}
                  value={widthCm}
                  onChange={(e) => setWidthCm(e.target.value)}
                  placeholder="175"
                  className="font-mono"
                />
              </Field>
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <Field label="Length (cm)" htmlFor="veh-l">
                  <Input
                    id="veh-l"
                    type="number"
                    min={100}
                    max={600}
                    value={lengthCm}
                    onChange={(e) => setLengthCm(e.target.value)}
                    placeholder="400"
                    className="font-mono"
                  />
                </Field>
              </div>
              <Button
                type="submit"
                loading={createVehicleMutation.isPending}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                Add
              </Button>
            </div>
          </form>

          {vehiclesQuery.isLoading ? (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          ) : vehicles.length === 0 ? (
            <EmptyState
              icon={<Car className="h-5 w-5" />}
              title="No vehicles in your garage"
              description="Add your car or two-wheeler above to unlock parking reservations."
            />
          ) : (
            <div className="space-y-2.5">
              {vehicles.map((v) => {
                const isEditing = editingVehicleId === v.id;
                return (
                  <div
                    key={v.id}
                    className="rounded-lg border border-[#263038] bg-[#0D1012] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="rounded border border-[#263038] bg-[#14191D] px-2.5 py-1 font-mono text-sm font-bold text-[#E59A24]">
                          {v.registrationNo}
                        </span>
                        <Badge variant="neutral">{VEHICLE_CLASS_LABELS[v.class]}</Badge>
                        {v.verifiedAt ? (
                          <Badge variant="emerald">Verified</Badge>
                        ) : (
                          <Badge variant="amber">Unverified</Badge>
                        )}
                        {v.heightCm || v.widthCm || v.lengthCm ? (
                          <span className="font-mono text-xs text-[#9BA7B4]">
                            {v.heightCm ?? '—'}H × {v.widthCm ?? '—'}W × {v.lengthCm ?? '—'}L cm
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!v.verifiedAt && allowDemoVerification ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={mockVerifyVehicleMutation.isPending}
                            onClick={() => mockVerifyVehicleMutation.mutate(v.id)}
                          >
                            Verify (Mock)
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => (isEditing ? setEditingVehicleId(null) : startEditVehicle(v))}
                          leftIcon={isEditing ? <X className="h-3.5 w-3.5" /> : <Edit3 className="h-3.5 w-3.5" />}
                        >
                          {isEditing ? 'Cancel' : 'Edit'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            if (window.confirm(`Remove vehicle ${v.registrationNo}?`)) {
                              deleteVehicleMutation.mutate(v.id);
                            }
                          }}
                          disabled={deleteVehicleMutation.isPending}
                          aria-label={`Delete ${v.registrationNo}`}
                          className="text-[#F07171] hover:bg-[#D94848]/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="mt-3 grid gap-2.5 border-t border-[#263038] pt-3 sm:grid-cols-5 sm:items-end">
                        <Field label="Class" htmlFor={`edit-cls-${v.id}`}>
                          <Select
                            id={`edit-cls-${v.id}`}
                            value={editClass}
                            onChange={(e) => setEditClass(e.target.value as VehicleClass)}
                          >
                            {VEHICLE_CLASSES.map((vc) => (
                              <option key={vc} value={vc}>
                                {VEHICLE_CLASS_LABELS[vc]}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Height (cm)" htmlFor={`edit-h-${v.id}`}>
                          <Input
                            id={`edit-h-${v.id}`}
                            type="number"
                            value={editHeightCm}
                            onChange={(e) => setEditHeightCm(e.target.value)}
                            className="font-mono"
                          />
                        </Field>
                        <Field label="Width (cm)" htmlFor={`edit-w-${v.id}`}>
                          <Input
                            id={`edit-w-${v.id}`}
                            type="number"
                            value={editWidthCm}
                            onChange={(e) => setEditWidthCm(e.target.value)}
                            className="font-mono"
                          />
                        </Field>
                        <Field label="Length (cm)" htmlFor={`edit-l-${v.id}`}>
                          <Input
                            id={`edit-l-${v.id}`}
                            type="number"
                            value={editLengthCm}
                            onChange={(e) => setEditLengthCm(e.target.value)}
                            className="font-mono"
                          />
                        </Field>
                        <Button
                          size="md"
                          loading={updateVehicleMutation.isPending}
                          onClick={() =>
                            updateVehicleMutation.mutate({
                              vehicleId: v.id,
                              input: {
                                class: editClass,
                                ...(parseDim(editHeightCm) ? { heightCm: parseDim(editHeightCm) } : {}),
                                ...(parseDim(editWidthCm) ? { widthCm: parseDim(editWidthCm) } : {}),
                                ...(parseDim(editLengthCm) ? { lengthCm: parseDim(editLengthCm) } : {}),
                              },
                            })
                          }
                        >
                          Save
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#E59A24]" />
            <CardTitle>Active &amp; Recent Sessions</CardTitle>
          </div>
          <CardDescription>
            EdDSA rotating refresh-token sessions bound to your device IDs
          </CardDescription>
        </CardHeader>
        <CardContent>
          {sessionsQuery.isLoading ? (
            <div className="flex justify-center py-6">
              <Spinner />
            </div>
          ) : sessions.length === 0 ? (
            <div className="text-xs text-[#9BA7B4]">No sessions found.</div>
          ) : (
            <div className="space-y-2">
              {sessions.map((s) => {
                const isRevoked = Boolean(s.revokedAt);
                const isCurrent = Boolean(
                  s.isCurrent ||
                    (currentSessionId &&
                      (s.familyId === currentSessionId || s.id === currentSessionId))
                );
                return (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#263038] bg-[#0D1012] px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-start gap-3">
                      <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-[#9BA7B4]" />
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#F4F6F8]">
                            {s.deviceName || 'Web Session'}
                          </span>
                          <Badge variant={isRevoked ? 'crimson' : 'emerald'}>
                            {isRevoked ? 'Revoked' : 'Active'}
                          </Badge>
                          {isCurrent && !isRevoked ? (
                            <Badge variant="amber">Current Device</Badge>
                          ) : null}
                          {s.deviceId ? (
                            <span className="font-mono text-[11px] text-[#667380]">
                              {s.deviceId}
                            </span>
                          ) : null}
                        </div>
                        <div className="font-mono text-[11px] text-[#9BA7B4]">
                          Created {formatDateTime(s.createdAt, { includeYear: true })} · Expires{' '}
                          {formatDateTime(s.expiresAt, { includeYear: true })}
                          {s.ip ? ` · IP ${s.ip}` : ''}
                        </div>
                      </div>
                    </div>

                    {!isRevoked ? (
                      <Button
                        size="sm"
                        variant="outline"
                        loading={revokeSessionMutation.isPending}
                        onClick={() => revokeSessionMutation.mutate(s.id)}
                        className="text-[#F07171] border-[#D94848]/40 hover:bg-[#D94848]/10"
                      >
                        {isCurrent ? 'Revoke & Sign Out' : 'Revoke'}
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function VerificationRow({
  label,
  verified,
  detail,
  action,
}: {
  label: string;
  verified: boolean;
  detail: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#263038] bg-[#0D1012] px-3.5 py-2.5">
      <div className="flex items-center gap-2.5">
        <CheckCircle2
          className={cn('h-4 w-4 shrink-0', verified ? 'text-[#22A06B]' : 'text-[#667380]')}
        />
        <div>
          <div className="text-xs font-semibold text-[#F4F6F8]">{label}</div>
          <div className="text-[11px] text-[#9BA7B4]">{detail}</div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {action}
        <Badge variant={verified ? 'emerald' : 'neutral'}>
          {verified ? 'Verified' : 'Pending'}
        </Badge>
      </div>
    </div>
  );
}
