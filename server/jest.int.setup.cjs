// Integration test setup - uses real database via Testcontainers
const { GenericContainer } = require('testcontainers');
const { PrismaClient } = require('@prisma/client');

// Set ALL required environment variables BEFORE any module imports
process.env.NODE_ENV = 'test';
process.env.PORT = '3001';
process.env.LOG_LEVEL = 'error';
process.env.JWT_PRIVATE_KEY_PATH = './test-keys/private.pem';
process.env.JWT_PUBLIC_KEY_PATH = './test-keys/public.pem';
process.env.JWT_ACCESS_TTL_SEC = '900';
process.env.REFRESH_TTL_DAYS = '30';
process.env.OTP_HMAC_SECRET = 'test-hmac-secret-32-bytes-long!!';
process.env.HOLD_MINUTES = '10';
process.env.RAZORPAY_KEY_ID = 'rzp_test_dummy';
process.env.RAZORPAY_KEY_SECRET = 'dummy';
process.env.RAZORPAY_WEBHOOK_SECRET = 'dummy';
process.env.RAZORPAY_ROUTE_ACCOUNT_ID = 'dummy';
process.env.GOOGLE_MAPS_API_KEY = 'dummy';
process.env.GOOGLE_CLIENT_ID = 'dummy';
process.env.APPLE_CLIENT_ID = 'dummy';
process.env.APPLE_TEAM_ID = 'dummy';
process.env.APPLE_KEY_ID = 'dummy';
process.env.APPLE_PRIVATE_KEY_PATH = './test-keys/apple.p8';
process.env.S3_ENDPOINT = 'http://localhost:9000';
process.env.S3_BUCKET_PUBLIC = 'parkshare-public';
process.env.S3_BUCKET_PRIVATE = 'parkshare-private';
process.env.S3_ACCESS_KEY = 'minioadmin';
process.env.S3_SECRET_KEY = 'minioadmin';
process.env.S3_REGION = 'us-east-1';
process.env.FCM_CREDENTIALS_PATH = './test-keys/fcm.json';
process.env.SMS_PROVIDER = 'console';
process.env.EMAIL_SMTP_URL = 'smtp://localhost:1025';
process.env.KYC_PROVIDER = 'mock';
process.env.EXPO_PUSH_ENABLED = 'false';

// Global test containers
let postgresContainer;
let redisContainer;
let prisma;

beforeAll(async () => {
  // Start PostgreSQL with PostGIS
  postgresContainer = await new GenericContainer('postgis/postgis:16-3.4')
    .withEnvironment({
      POSTGRES_USER: 'parkshare',
      POSTGRES_PASSWORD: 'parkshare',
      POSTGRES_DB: 'parkshare',
    })
    .withExposedPorts(5432)
    .withHealthCheck({
      test: ['CMD-SHELL', 'pg_isready -U parkshare'],
      interval: 5000,
      timeout: 5000,
      retries: 10,
    })
    .start();

  // Start Redis
  redisContainer = await new GenericContainer('redis:7-alpine')
    .withExposedPorts(6379)
    .withHealthCheck({
      test: ['CMD', 'redis-cli', 'ping'],
      interval: 5000,
      timeout: 3000,
      retries: 10,
    })
    .start();

  // Set environment variables for tests
  process.env.DATABASE_URL = `postgresql://parkshare:parkshare@${postgresContainer.getHost()}:${postgresContainer.getMappedPort(5432)}/parkshare`;
  process.env.REDIS_URL = `redis://${redisContainer.getHost()}:${redisContainer.getMappedPort(6379)}`;

  // Initialize Prisma
  prisma = new PrismaClient();
  await prisma.$connect();

  // Run db push to sync schema
  const { execSync } = require('child_process');
  execSync('pnpm prisma db push --accept-data-loss', { 
    cwd: __dirname, 
    stdio: 'inherit',
    env: process.env
  });
}, 120000);

afterAll(async () => {
  await prisma.$disconnect();
  await postgresContainer.stop();
  await redisContainer.stop();
});

// Export for use in tests
module.exports = { prisma, postgresContainer, redisContainer };