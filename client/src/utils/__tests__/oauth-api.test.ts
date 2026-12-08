import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { apiClient, authApi, verificationApi } from '../../services/api';
import { useAuthStore, type AuthUser } from '../../stores/authStore';

const googleUser: AuthUser = {
  id: '22222222-2222-4222-8222-222222222222',
  phoneE164: null,
  email: 'driver.google@gmail.com',
  fullName: 'Google Driver',
  phoneVerifiedAt: null,
  emailVerifiedAt: '2026-12-06T00:00:00.000Z',
  kycStatus: 'NONE',
  status: 'ACTIVE',
  createdAt: '2026-12-06T00:00:00.000Z',
};

function okResponse<T>(config: InternalAxiosRequestConfig, data: T): AxiosResponse<T> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  };
}

describe('Google OAuth & Phone Mock Verification API client', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    useAuthStore.getState().clearAuth();
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    useAuthStore.getState().clearAuth();
  });

  it('fetches public OAuth config and posts idToken to /auth/oauth/google', async () => {
    const calls: Array<{ method?: string; url?: string; data?: unknown }> = [];

    const mockAdapter: AxiosAdapter = async (config) => {
      const parsedBody =
        typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
      calls.push({ method: config.method, url: config.url, data: parsedBody });

      if (config.url === '/auth/oauth/config') {
        return okResponse(config, {
          googleEnabled: true,
          googleClientId: 'demo-client-id.apps.googleusercontent.com',
        });
      }

      if (config.url === '/auth/oauth/google') {
        return okResponse(config, {
          accessToken: 'jwt-access-1',
          refreshToken: 'jwt-refresh-1',
          user: googleUser,
        });
      }

      return okResponse(config, {});
    };

    apiClient.defaults.adapter = mockAdapter;

    const oauthCfg = await authApi.getOAuthConfig();
    expect(oauthCfg.googleEnabled).toBe(true);
    expect(oauthCfg.googleClientId).toBe('demo-client-id.apps.googleusercontent.com');

    const session = await authApi.googleSignIn({
      idToken: 'google-id-token-xyz',
      deviceId: 'web-device-1',
    });
    expect(session.accessToken).toBe('jwt-access-1');
    expect(session.user.email).toBe('driver.google@gmail.com');

    expect(calls).toEqual([
      { method: 'get', url: '/auth/oauth/config', data: undefined },
      {
        method: 'post',
        url: '/auth/oauth/google',
        data: { idToken: 'google-id-token-xyz', deviceId: 'web-device-1' },
      },
    ]);
  });

  it('posts E.164 phone number to /verification/phone/mock with bearer auth', async () => {
    let seenUrl: string | undefined;
    let seenAuth: unknown;
    let seenBody: unknown;

    useAuthStore.getState().setAuth({
      user: googleUser,
      accessToken: 'google-access-token',
      refreshToken: 'google-refresh-token',
      capabilities: [],
    });

    const mockAdapter: AxiosAdapter = async (config) => {
      seenUrl = config.url;
      seenAuth = config.headers?.Authorization;
      seenBody = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;

      return okResponse(config, {
        verified: true,
        user: { ...googleUser, phoneE164: '+919876543210' },
        capabilities: {
          canBook: false,
          canList: false,
          maxBookingValuePaise: 50000,
          maxActiveBookings: 2,
          missingVerifications: ['vehicle'],
        },
      });
    };

    apiClient.defaults.adapter = mockAdapter;

    const res = await verificationApi.mockVerifyPhone({ phone: '+919876543210' });
    expect(seenUrl).toBe('/verification/phone/mock');
    expect(seenAuth).toBe('Bearer google-access-token');
    expect(seenBody).toEqual({ phone: '+919876543210' });
    expect(res.verified).toBe(true);
    expect(res.user.phoneE164).toBe('+919876543210');
  });
});
