// Jest setup for API tests

const TEST_JWT_PRIVATE_KEY_PATH =
  process.env.PARKSHARE_TEST_JWT_PRIVATE_KEY_PATH || './test-keys/jwt.pem';
const TEST_JWT_PUBLIC_KEY_PATH =
  process.env.PARKSHARE_TEST_JWT_PUBLIC_KEY_PATH || './test-keys/jwt.pub';

jest.mock('./src/config/env', () => ({
  config: {
    NODE_ENV: 'test',
    PORT: 3000,
    LOG_LEVEL: 'error',
    DATABASE_URL: 'postgresql://test',
    REDIS_URL: 'redis://test',
    JWT_PRIVATE_KEY_PATH: TEST_JWT_PRIVATE_KEY_PATH,
    JWT_PUBLIC_KEY_PATH: TEST_JWT_PUBLIC_KEY_PATH,
    JWT_ACCESS_TTL_SEC: 900,
    REFRESH_TTL_DAYS: 30,
    OTP_HMAC_SECRET: 'test-secret-key-for-testing-only-32chars!!',
    HOLD_MINUTES: 10,
    RAZORPAY_KEY_ID: 'rzp_test',
    RAZORPAY_KEY_SECRET: 'test',
    RAZORPAY_WEBHOOK_SECRET: 'whsec_test',
    GOOGLE_MAPS_API_KEY: 'test',
    S3_ENDPOINT: 'http://localhost:9000',
    S3_BUCKET_PUBLIC: 'test',
    S3_BUCKET_PRIVATE: 'test',
    S3_ACCESS_KEY: 'test',
    S3_SECRET_KEY: 'test',
    SMS_PROVIDER: 'console',
    EMAIL_SMTP_URL: 'smtp://localhost:1025',
    FCM_CREDENTIALS_PATH: '',
    KYC_PROVIDER: 'mock',
    MAPS_PROVIDER: 'mock',
    GOOGLE_CLIENT_ID: 'test-google-client-id',
    APPLE_CLIENT_ID: 'test-apple-client-id',
    S3_REGION: 'us-east-1',
    STORAGE_PROVIDER: 'local',
    CORS_ORIGINS: 'http://localhost:3001,http://localhost:8081',
    EXPOSE_DEV_OTP: false,
    ALLOW_DEMO_PAYMENTS: false,
    ALLOW_DEMO_VERIFICATION: false,
    ADMIN_PHONES: '',
    ENABLE_IN_PROCESS_JOBS: false,
    EXPO_PUSH_ENABLED: false,
    HOST_GST_APPLICABLE: false,
  },
}));

jest.mock('@prisma/client', () => ({
  PrismaClient: jest.fn().mockImplementation(() => ({
    users: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    sessions: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    otp_challenges: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    auth_identities: { findUnique: jest.fn(), create: jest.fn() },
    vehicles: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
    host_profiles: { findUnique: jest.fn() },
    $transaction: jest.fn(),
    $disconnect: jest.fn(),
  })),
}));

jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => ({
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(true),
    zremrangebyscore: jest.fn().mockResolvedValue(0),
    zcard: jest.fn().mockResolvedValue(0),
    zadd: jest.fn().mockResolvedValue(1),
    zrem: jest.fn().mockResolvedValue(1),
    ttl: jest.fn().mockResolvedValue(60),
    multi: jest.fn(() => ({
      zremrangebyscore: jest.fn().mockReturnThis(),
      zcard: jest.fn().mockReturnThis(),
      zadd: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([[null, 0], [null, 0], [null, 1], [null, true]]),
    })),
    quit: jest.fn().mockResolvedValue(true),
    on: jest.fn(),
  }));
});

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation(() => ({
    add: jest.fn().mockResolvedValue({}),
    close: jest.fn().mockResolvedValue(true),
    on: jest.fn(),
  })),
  Worker: jest.fn().mockImplementation(() => ({
    on: jest.fn(),
    close: jest.fn().mockResolvedValue(true),
  })),
}));

jest.mock('jose', () => ({
  SignJWT: jest.fn().mockImplementation(() => ({
    setProtectedHeader: jest.fn().mockReturnThis(),
    setIssuedAt: jest.fn().mockReturnThis(),
    setExpirationTime: jest.fn().mockReturnThis(),
    setJti: jest.fn().mockReturnThis(),
    sign: jest.fn().mockResolvedValue('mock-access-token'),
  })),
  jwtVerify: jest.fn().mockResolvedValue({ payload: { sub: 'user-1', sid: 'family-1', capabilities: ['booking'] } }),
  importPKCS8: jest.fn().mockResolvedValue({}),
  importSPKI: jest.fn().mockResolvedValue({}),
  createRemoteJWKSet: jest.fn().mockReturnValue({}),
}));

jest.mock('pino', () => {
  return jest.fn(() => ({
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    trace: jest.fn(),
    fatal: jest.fn(),
    child: jest.fn().mockReturnThis(),
  }));
});

global.console = {
  ...global.console,
  log: jest.fn(),
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};
