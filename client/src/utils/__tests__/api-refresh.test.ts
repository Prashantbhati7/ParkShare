import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { apiClient } from '../../services/api';
import { useAuthStore, type AuthUser } from '../../stores/authStore';

const mockUser: AuthUser = {
  id: '11111111-1111-4111-8111-111111111111',
  phoneE164: '+919999999999',
  email: 'renter@parkshare.test',
  fullName: 'Demo Renter',
  phoneVerifiedAt: '2026-01-01T00:00:00.000Z',
  emailVerifiedAt: '2026-01-01T00:00:00.000Z',
  kycStatus: 'VERIFIED',
  status: 'ACTIVE',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function makeResponse<T>(
  config: InternalAxiosRequestConfig,
  status: number,
  data: T
): AxiosResponse<T> {
  return {
    data,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: {},
    config,
  };
}

function makeAxiosError(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  const err = new Error(`Request failed with status code ${status}`) as Error & {
    isAxiosError: boolean;
    config: InternalAxiosRequestConfig;
    response: AxiosResponse;
  };
  err.isAxiosError = true;
  err.config = config;
  err.response = makeResponse(config, status, data);
  return err;
}

describe('apiClient 401 token refresh interceptor', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    useAuthStore.getState().setAuth({
      user: mockUser,
      accessToken: 'expired-access-token',
      refreshToken: 'valid-refresh-token',
      capabilities: ['booking'],
    });
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    useAuthStore.getState().clearAuth();
  });

  it('triggers a single /v1/auth/token/refresh call on 401 and retries original request with new Bearer token', async () => {
    const calls: Array<{ url: string; authHeader?: string }> = [];
    let refreshCount = 0;

    const mockAdapter: AxiosAdapter = async (config) => {
      const url = `${config.baseURL ?? ''}${config.url ?? ''}`;
      const authHeader = config.headers?.Authorization as string | undefined;
      calls.push({ url, authHeader });

      if (url.endsWith('/auth/token/refresh')) {
        refreshCount += 1;
        return makeResponse(config, 200, {
          accessToken: 'fresh-access-token',
          refreshToken: 'fresh-refresh-token',
          user: mockUser,
        });
      }

      if (authHeader === 'Bearer expired-access-token') {
        throw makeAxiosError(config, 401, {
          status: 401,
          code: 'UNAUTHENTICATED',
          title: 'Unauthenticated',
          detail: 'Access token expired',
        });
      }

      if (authHeader === 'Bearer fresh-access-token') {
        return makeResponse(config, 200, { id: mockUser.id, phoneE164: mockUser.phoneE164 });
      }

      throw makeAxiosError(config, 401, { status: 401, detail: 'Unexpected auth header' });
    };

    apiClient.defaults.adapter = mockAdapter;

    const [meRes, bookingsRes] = await Promise.all([
      apiClient.get('/me'),
      apiClient.get('/bookings'),
    ]);

    expect(meRes.status).toBe(200);
    expect(bookingsRes.status).toBe(200);
    expect(refreshCount).toBe(1);

    expect(useAuthStore.getState().accessToken).toBe('fresh-access-token');
    expect(useAuthStore.getState().refreshToken).toBe('fresh-refresh-token');

    const retriedCalls = calls.filter(
      (c) => !c.url.endsWith('/auth/token/refresh') && c.authHeader === 'Bearer fresh-access-token'
    );
    expect(retriedCalls).toHaveLength(2);
  });

  it('calls clearAuth() when refresh fails and does not attempt a second refresh retry', async () => {
    let refreshCount = 0;
    let meCalls = 0;

    const mockAdapter: AxiosAdapter = async (config) => {
      const url = `${config.baseURL ?? ''}${config.url ?? ''}`;

      if (url.endsWith('/auth/token/refresh')) {
        refreshCount += 1;
        throw makeAxiosError(config, 401, {
          status: 401,
          code: 'UNAUTHENTICATED',
          title: 'Unauthenticated',
          detail: 'Refresh token revoked',
        });
      }

      meCalls += 1;
      throw makeAxiosError(config, 401, {
        status: 401,
        code: 'UNAUTHENTICATED',
        title: 'Unauthenticated',
        detail: 'Access token expired',
      });
    };

    apiClient.defaults.adapter = mockAdapter;

    await expect(apiClient.get('/me')).rejects.toThrow();

    expect(refreshCount).toBe(1);
    expect(meCalls).toBe(1);
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().refreshToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().capabilities).toEqual([]);
  });
});
