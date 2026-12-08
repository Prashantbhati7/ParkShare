import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

export interface AuthUser {
  id: string;
  phoneE164: string | null;
  email: string | null;
  fullName: string | null;
  phoneVerifiedAt: string | null;
  emailVerifiedAt: string | null;
  kycStatus: 'NONE' | 'PENDING' | 'VERIFIED' | 'REJECTED' | string;
  status: 'ACTIVE' | 'SUSPENDED' | 'DELETED' | string;
  createdAt: string;
}

export interface VerificationFlags {
  phoneVerified: boolean;
  emailVerified: boolean;
  vehicleAdded: boolean;
  kycVerified: boolean;
  payoutVerified: boolean;
  propertyDoc?: boolean;
}

export interface VerificationSummary {
  canBook: boolean;
  canList: boolean;
  isAdmin?: boolean;
  capabilities?: string[];
  maxBookingValuePaise: number;
  maxActiveBookings: number;
  missingVerifications: string[];
  verificationFlags?: VerificationFlags;
}

export interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  capabilities: string[];
  verification: VerificationSummary | null;
  setAuth: (payload: {
    user: AuthUser;
    accessToken: string;
    refreshToken: string;
    capabilities?: string[];
    verification?: VerificationSummary | null;
  }) => void;
  setUser: (user: AuthUser) => void;
  setCapabilities: (capabilities: string[], verification?: VerificationSummary | null) => void;
  clearAuth: () => void;
}

const memoryFallbackStorage: StateStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

function getBrowserStorage(): StateStorage {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    return window.localStorage;
  }
  return memoryFallbackStorage;
}

function decodeJwtPayload(token: string | null | undefined): Record<string, unknown> | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    if (typeof atob !== 'function') return null;
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Decode capability claims from an EdDSA JWT payload without trusting it for enforcement.
 * Backend remains authoritative via /v1/me/verification and JWT verification.
 */
export function extractCapabilitiesFromJwt(token: string | null | undefined): string[] {
  const payload = decodeJwtPayload(token);
  if (payload && Array.isArray(payload.capabilities)) {
    return payload.capabilities.filter((c): c is string => typeof c === 'string');
  }
  return [];
}

export function extractSessionIdFromJwt(token: string | null | undefined): string | null {
  const payload = decodeJwtPayload(token);
  return typeof payload?.sid === 'string' && payload.sid.length > 0 ? payload.sid : null;
}

export function getOrCreateWebDeviceId(): string {
  const key = 'parkshare_web_device_id';
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return 'parkshare-web-ssr';
  }
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const created =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `web-${crypto.randomUUID()}`
      : `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  window.localStorage.setItem(key, created);
  return created;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      capabilities: [],
      verification: null,

      setAuth: ({ user, accessToken, refreshToken, capabilities, verification }) => {
        const derivedCaps =
          capabilities !== undefined
            ? capabilities
            : extractCapabilitiesFromJwt(accessToken);
        set({
          user,
          accessToken,
          refreshToken,
          capabilities: derivedCaps.length > 0 ? derivedCaps : get().capabilities,
          verification: verification !== undefined ? verification : get().verification,
        });
      },

      setUser: (user) => set({ user }),

      setCapabilities: (capabilities, verification) =>
        set((state) => ({
          capabilities,
          verification: verification !== undefined ? verification : state.verification,
        })),

      clearAuth: () =>
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          capabilities: [],
          verification: null,
        }),
    }),
    {
      name: 'parkshare-auth',
      storage: createJSONStorage(getBrowserStorage),
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        capabilities: state.capabilities,
        verification: state.verification,
      }),
    }
  )
);
