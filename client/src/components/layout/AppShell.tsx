import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarCheck,
  Compass,
  Home,
  LogIn,
  LogOut,
  Menu,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { authApi } from '../../services/api';
import { extractSessionIdFromJwt, useAuthStore } from '../../stores/authStore';
import { cn } from '../../utils/format';
import { BrandMark, Button } from '../ui/Primitives';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

export function AppShell({ children }: { children?: React.ReactNode }) {
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const capabilities = useAuthStore((s) => s.capabilities);
  const verification = useAuthStore((s) => s.verification);
  const clearAuth = useAuthStore((s) => s.clearAuth);

  const isAuthenticated = Boolean(accessToken && user);
  const isAdmin = capabilities.includes('admin') || Boolean(verification?.isAdmin);

  const navItems: NavItem[] = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/explore', label: 'Explore', icon: Compass },
    { to: '/bookings', label: 'Bookings', icon: CalendarCheck },
    { to: '/host', label: 'Host Studio', icon: Building2 },
    ...(isAdmin ? [{ to: '/admin', label: 'Admin', icon: ShieldCheck }] : []),
  ];

  const handleLogout = () => {
    const currentSid = extractSessionIdFromJwt(accessToken);
    if (currentSid) {
      void authApi.logout(currentSid).catch(() => {});
    }
    clearAuth();
    setMobileMenuOpen(false);
    navigate('/login');
  };

  const displayIdentity =
    user?.fullName?.trim() || user?.phoneE164 || user?.email || 'Account';

  return (
    <div className="min-h-screen flex flex-col bg-[#0D1012] text-[#F4F6F8]">
      <header className="sticky top-0 z-40 h-16 border-b-2 border-[#263038] bg-transparent">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              to="/"
              className="flex items-center gap-2.5 text-[#F4F6F8] hover:opacity-90 transition-opacity"
              onClick={() => setMobileMenuOpen(false)}
            >
              <BrandMark />
              <div className="flex items-baseline gap-2">
                <span className="text-base font-bold tracking-tight">ParkShare</span>
                <span className="hidden sm:inline-block rounded-[2px] border border-[#36434E] bg-[#14191D] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-widest text-[#9BA7B4]">
                  BAYS
                </span>
              </div>
            </Link>

            <nav className="hidden md:flex items-center gap-1" aria-label="Main navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        'inline-flex min-h-[40px] items-center gap-2 rounded-[2px] border-b-2 px-3 py-2 text-sm font-medium transition-colors',
                        isActive
                          ? 'border-[#f23716] bg-[#14191D] text-[#F4F6F8]'
                          : 'border-transparent text-[#9BA7B4] hover:text-[#F4F6F8] hover:bg-[#14191D]'
                      )
                    }
                  >
                    <Icon className="h-4 w-4 text-[#f2621a]" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {isAuthenticated ? (
              <div className="hidden md:flex items-center gap-2">
                <NavLink
                  to="/account"
                  className={({ isActive }) =>
                    cn(
                      'inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors',
                      isActive
                        ? 'border-[#E59A24]/60 bg-[#1B2228] text-[#F4F6F8]'
                        : 'border-[#263038] bg-[#14191D] text-[#F4F6F8] hover:border-[#36434E] hover:bg-[#1B2228]'
                    )
                  }
                >
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      verification?.canBook ? 'bg-[#22A06B]' : 'bg-[#E59A24]'
                    )}
                    title={verification?.canBook ? 'Booking verified' : 'Verification incomplete'}
                  />
                  <UserCheck className="h-3.5 w-3.5 text-[#9BA7B4]" />
                  <span className="max-w-[160px] truncate font-medium">{displayIdentity}</span>
                  {isAdmin ? (
                    <span className="rounded bg-[#E59A24]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#F0AD3E]">
                      Admin
                    </span>
                  ) : null}
                </NavLink>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleLogout}
                  leftIcon={<LogOut className="h-3.5 w-3.5" />}
                  aria-label="Sign out"
                >
                  Sign out
                </Button>
              </div>
            ) : (
              <div className="hidden  md:flex items-center">
                <Link to="/login">
                  <Button size="sm" leftIcon={<LogIn className="h-3.5 w-3.5" />}>
                    Sign in
                  </Button>
                </Link>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-[3px] border border-[#263038] bg-[#14191D] text-[#F4F6F8] hover:bg-[#1B2228] md:hidden"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <div className="border-b border-[#263038] bg-[#14191D] px-4 py-3 md:hidden">
            <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium',
                        isActive
                          ? 'bg-[#1B2228] text-[#F4F6F8] border border-[#36434E]'
                          : 'text-[#9BA7B4] hover:bg-[#1B2228] hover:text-[#F4F6F8]'
                      )
                    }
                  >
                    <Icon className="h-4 w-4 text-[#E59A24]" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}

              <div className="my-1.5 border-t border-[#263038]" />

              {isAuthenticated ? (
                <>
                  <NavLink
                    to="/account"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-[#F4F6F8] hover:bg-[#1B2228]"
                  >
                    <span className="flex items-center gap-2.5">
                      <UserCheck className="h-4 w-4 text-[#22A06B]" />
                      <span className="truncate">{displayIdentity}</span>
                    </span>
                    <span className="text-xs text-[#9BA7B4]">Account</span>
                  </NavLink>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-[#F07171] hover:bg-[#1B2228]"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sign out</span>
                  </button>
                </>
              ) : (
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-center gap-2 rounded-lg bg-[#E59A24] px-3 py-2.5 text-sm font-semibold text-[#0D1012]"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Sign in with OTP</span>
                </Link>
              )}
            </nav>
          </div>
        ) : null}
      </header>

      <main className="flex-1">{children ?? <Outlet />}</main>
    </div>
  );
}
