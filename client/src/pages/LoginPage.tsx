import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, KeyRound, Phone, Shield, Sparkles, UserCheck, Car } from 'lucide-react';
import { authApi, extractApiError, type AuthResult } from '../services/api';
import { getOrCreateWebDeviceId, useAuthStore } from '../stores/authStore';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
import {
  AlertBanner,
  Badge,
  BrandMark,
  Button,
  Card,
  CardContent,
  Field,
  Input,
} from '../components/ui/Primitives';

interface DemoAccount {
  label: string;
  role: string;
  phone: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    label: 'Demo Renter',
    role: 'Driver',
    phone: '+919999999999',
    hint: 'Verified phone/email + 2 vehicles',
    icon: Car,
  },
  {
    label: 'Demo Host',
    role: 'Host',
    phone: '+918888888888',
    hint: 'Verified payout + Bengaluru listings',
    icon: UserCheck,
  },
  {
    label: 'Demo Admin',
    role: 'Ops Admin',
    phone: '+917777777777',
    hint: 'Listing moderation + integrity audit',
    icon: Shield,
  },
];

const E164_REGEX = /^\+[1-9]\d{1,14}$/;
const OTP_REGEX = /^\d{6}$/;

function normalizePhoneInput(raw: string): string {
  const compact = raw.replace(/[\s()-]/g, '');
  if (/^\d{10}$/.test(compact)) {
    return `+91${compact}`;
  }
  return compact;
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setAuth = useAuthStore((s) => s.setAuth);
  const setCapabilities = useAuthStore((s) => s.setCapabilities);

  const returnTo =
    (location.state as { from?: string } | null)?.from || '/explore';

  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phoneInput, setPhoneInput] = useState('+919999999999');
  const [activePhone, setActivePhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [demoLoadingPhone, setDemoLoadingPhone] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const finalizeAuthSession = async (authResult: AuthResult) => {
    setAuth({
      user: authResult.user,
      accessToken: authResult.accessToken,
      refreshToken: authResult.refreshToken,
    });

    try {
      const verification = await authApi.getVerification();
      const caps = verification.capabilities.capabilities ?? [];
      setCapabilities(caps, verification.capabilities);
    } catch {
      // Token claims still provide initial capabilities if verification fetch fails transiently
    }

    navigate(returnTo, { replace: true });
  };

  const completeSignIn = async (
    phone: string,
    code: string,
    deviceName = 'ParkShare Web'
  ) => {
    const deviceId = getOrCreateWebDeviceId();
    const authResult = await authApi.verifyOtp({
      phone,
      code,
      deviceId,
      deviceName,
    });
    await finalizeAuthSession(authResult);
  };

  const handleGoogleCredential = async (idToken: string) => {
    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      const deviceId = getOrCreateWebDeviceId();
      const authResult = await authApi.googleSignIn({ idToken, deviceId });
      await finalizeAuthSession(authResult);
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const normalized = normalizePhoneInput(phoneInput);

    if (!E164_REGEX.test(normalized)) {
      setErrorMsg('Enter a valid E.164 phone number (e.g. +919999999999).');
      return;
    }

    setLoading(true);
    try {
      const deviceId = getOrCreateWebDeviceId();
      const res = await authApi.requestOtp({ phone: normalized, deviceId });
      setActivePhone(normalized);
      setPhoneInput(normalized);
      setDevOtp(res.devOtp ?? null);
      setOtpCode(res.devOtp ?? '');
      setStep('otp');
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanedOtp = otpCode.trim();

    if (!OTP_REGEX.test(cleanedOtp)) {
      setErrorMsg('Enter the 6-digit numeric OTP code.');
      return;
    }

    setLoading(true);
    try {
      await completeSignIn(activePhone, cleanedOtp);
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async (account: DemoAccount) => {
    setErrorMsg(null);
    setDemoLoadingPhone(account.phone);
    try {
      const deviceId = getOrCreateWebDeviceId();
      const res = await authApi.requestOtp({ phone: account.phone, deviceId });

      if (res.devOtp) {
        await completeSignIn(account.phone, res.devOtp, `ParkShare Web (${account.label})`);
        return;
      }

      // If EXPOSE_DEV_OTP is disabled in a deployed environment, drop into OTP step
      setActivePhone(account.phone);
      setPhoneInput(account.phone);
      setDevOtp(null);
      setOtpCode('');
      setStep('otp');
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setDemoLoadingPhone(null);
    }
  };

  return (
    <div className="asphalt-grid min-h-[calc(100vh-4rem)] px-4 py-10 sm:px-6">
      <div className="mx-auto grid max-w-4xl gap-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
        <Card className="shadow-panel">
          <CardContent className="p-6 sm:p-7">
            <div className="flex items-center gap-3">
              <BrandMark className="h-9 w-9" />
              <div>
                <h1 className="text-xl font-bold tracking-tight text-[#F4F6F8]">
                  Sign in to ParkShare
                </h1>
                <p className="text-xs text-[#9BA7B4]">
                  Passwordless phone OTP or Google OAuth sign-in with rotating EdDSA sessions.
                </p>
              </div>
            </div>

            {errorMsg ? (
              <AlertBanner tone="error" className="mt-5">
                {errorMsg}
              </AlertBanner>
            ) : null}

            {step === 'phone' ? (
              <form onSubmit={handleRequestOtp} className="mt-6 space-y-4">
                <Field
                  label="Mobile Number (E.164)"
                  htmlFor="login-phone"
                  hint="Include country code, e.g. +91 followed by 10 digits."
                >
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667380]" />
                    <Input
                      id="login-phone"
                      type="tel"
                      autoComplete="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+919999999999"
                      className="pl-9 font-mono"
                      required
                    />
                  </div>
                </Field>

                <Button
                  type="submit"
                  className="w-full"
                  size="lg"
                  loading={loading}
                  leftIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Send 6-Digit OTP
                </Button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
                <div className="flex items-center justify-between rounded-lg border border-[#263038] bg-[#0D1012] px-3.5 py-2.5 text-xs">
                  <div>
                    <span className="text-[#9BA7B4]">Verification code sent to </span>
                    <span className="font-mono font-semibold text-[#F4F6F8]">{activePhone}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('phone');
                      setOtpCode('');
                      setDevOtp(null);
                      setErrorMsg(null);
                    }}
                    className="font-medium text-[#E59A24] hover:text-[#F0AD3E]"
                  >
                    Change
                  </button>
                </div>

                {devOtp ? (
                  <AlertBanner
                    tone="warning"
                    title="Development OTP Exposed"
                    action={
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setOtpCode(devOtp)}
                      >
                        Use {devOtp}
                      </Button>
                    }
                  >
                    API returned <span className="font-mono font-semibold text-[#F4F6F8]">{devOtp}</span>{' '}
                    (<code className="font-mono">EXPOSE_DEV_OTP=true</code>).
                  </AlertBanner>
                ) : null}

                <Field
                  label="6-Digit OTP Code"
                  htmlFor="login-otp"
                  hint="Enter the 6-digit verification code (valid for 5 minutes)."
                >
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667380]" />
                    <Input
                      id="login-otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="pl-9 font-mono text-base tracking-[0.28em]"
                      required
                    />
                  </div>
                </Field>

                <div className="flex gap-2.5">
                  <Button
                    type="submit"
                    className="flex-1"
                    size="lg"
                    loading={loading}
                  >
                    Verify &amp; Continue
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={loading}
                    onClick={handleRequestOtp}
                  >
                    Resend
                  </Button>
                </div>
              </form>
            )}

            <div className="my-5 flex items-center gap-3">
              <span className="h-px flex-1 bg-[#263038]" />
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#667380]">
                or continue with
              </span>
              <span className="h-px flex-1 bg-[#263038]" />
            </div>

            <GoogleSignInButton
              disabled={loading || googleLoading || Boolean(demoLoadingPhone)}
              onCredential={handleGoogleCredential}
              onError={(msg) => setErrorMsg(msg)}
            />
            {googleLoading ? (
              <p className="mt-2 text-center text-xs text-[#9BA7B4]">
                Verifying Google session...
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#E59A24]" />
                <h2 className="text-sm font-semibold text-[#F4F6F8]">
                  One-Click Demo Personas
                </h2>
              </div>
              <Badge variant="amber">Live OTP Flow</Badge>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-[#9BA7B4]">
              Each shortcut calls the real{' '}
              <code className="font-mono text-[#F4F6F8]">/v1/auth/otp/request</code> and{' '}
              <code className="font-mono text-[#F4F6F8]">/v1/auth/otp/verify</code> endpoints
              using seeded database accounts.
            </p>

            <div className="mt-4 space-y-2.5">
              {DEMO_ACCOUNTS.map((account) => {
                const Icon = account.icon;
                const isBusy = demoLoadingPhone === account.phone;
                return (
                  <button
                    key={account.phone}
                    type="button"
                    disabled={Boolean(demoLoadingPhone) || loading}
                    onClick={() => handleDemoLogin(account)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-[#263038] bg-[#0D1012] px-3.5 py-3 text-left transition-colors hover:border-[#E59A24]/60 hover:bg-[#1B2228] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#263038] bg-[#14191D] text-[#E59A24]">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#F4F6F8]">
                            {account.label}
                          </span>
                          <span className="rounded border border-[#263038] bg-[#14191D] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#9BA7B4]">
                            {account.role}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-[#9BA7B4]">
                          {account.phone}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#667380]">{account.hint}</div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-medium text-[#E59A24]">
                      {isBusy ? 'Signing in...' : 'Enter →'}
                    </span>
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
