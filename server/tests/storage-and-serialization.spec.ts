import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Config } from '../src/config/env';
import {
  CloudinaryStorageService,
  LocalStorageService,
  S3StorageService,
  createStorageService,
} from '../src/services/storage/index';
import { jsonBigIntReplacer, serializeJsonSafe } from '../src/utils/serialization';

const baseConfig = {
  NODE_ENV: 'test',
  PORT: 3000,
  LOG_LEVEL: 'error',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/parkshare',
  REDIS_URL: 'redis://localhost:6379',
  JWT_PRIVATE_KEY_PATH: './test-keys/jwt.pem',
  JWT_PUBLIC_KEY_PATH: './test-keys/jwt.pub',
  JWT_ACCESS_TTL_SEC: 900,
  REFRESH_TTL_DAYS: 30,
  OTP_HMAC_SECRET: 'test-secret-key-for-testing-only-32chars!!',
  HOLD_MINUTES: 10,
  RAZORPAY_KEY_ID: 'rzp_test',
  RAZORPAY_KEY_SECRET: 'test',
  RAZORPAY_WEBHOOK_SECRET: 'whsec_test',
  GOOGLE_MAPS_API_KEY: undefined,
  GOOGLE_CLIENT_ID: '',
  APPLE_CLIENT_ID: '',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_BUCKET_PUBLIC: 'parkshare-public',
  S3_BUCKET_PRIVATE: 'parkshare-private',
  S3_ACCESS_KEY: 'minio',
  S3_SECRET_KEY: 'minio12345',
  S3_REGION: 'us-east-1',
  SMS_PROVIDER: 'console',
  EMAIL_SMTP_URL: 'smtp://localhost:1025',
  EXPO_PUSH_ENABLED: false,
  FCM_CREDENTIALS_PATH: '',
  KYC_PROVIDER: 'mock',
  MAPS_PROVIDER: 'mock',
  CORS_ORIGINS: 'http://localhost:3001',
  STORAGE_PROVIDER: 'local',
  CLOUDINARY_CLOUD_NAME: undefined,
  CLOUDINARY_UPLOAD_PRESET: undefined,
  CLOUDINARY_API_KEY: undefined,
  CLOUDINARY_API_SECRET: undefined,
  EXPOSE_DEV_OTP: false,
  ALLOW_DEMO_PAYMENTS: false,
  ALLOW_DEMO_VERIFICATION: false,
  ADMIN_PHONES: '',
  ENABLE_IN_PROCESS_JOBS: false,
  HOST_GST_APPLICABLE: false,
} as Config;

describe('StorageService & BigInt Serialization', () => {
  describe('LocalStorageService', () => {
    let tempDir: string;
    let storage: LocalStorageService;

    beforeEach(async () => {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'parkshare-storage-'));
      storage = new LocalStorageService(tempDir);
    });

    afterEach(async () => {
      await fs.rm(tempDir, { recursive: true, force: true });
    });

    it('writes uploaded buffer to disk and returns key and /uploads url', async () => {
      const result = await storage.upload({
        key: 'listings/a.png',
        buffer: Buffer.from('test'),
        contentType: 'image/png',
      });

      expect(result).toEqual({
        key: 'listings/a.png',
        url: '/uploads/listings/a.png',
      });

      const diskContent = await fs.readFile(path.join(tempDir, 'listings/a.png'), 'utf-8');
      expect(diskContent).toBe('test');
    });

    it('passes external URLs through unchanged while prefixing local keys with /uploads/', () => {
      expect(storage.getPublicUrl('https://cdn.example.com/listings/a.png')).toBe(
        'https://cdn.example.com/listings/a.png'
      );
      expect(storage.getPublicUrl('http://localhost:9000/bucket/a.png')).toBe(
        'http://localhost:9000/bucket/a.png'
      );
      expect(storage.getPublicUrl('listings/a.png')).toBe('/uploads/listings/a.png');
      expect(storage.getPublicUrl('/uploads/listings/a.png')).toBe('/uploads/listings/a.png');
    });

    it('returns a direct upload target and deletes stored files', async () => {
      const target = await storage.getUploadTarget({
        key: 'listings/b.png',
        contentType: 'image/png',
      });

      expect(target).toEqual({
        uploadUrl: '/uploads/listings/b.png',
        key: 'listings/b.png',
        publicUrl: '/uploads/listings/b.png',
        mode: 'direct',
      });

      await storage.upload({ key: 'listings/b.png', buffer: Buffer.from('hello') });
      await storage.delete('listings/b.png');

      await expect(fs.stat(path.join(tempDir, 'listings/b.png'))).rejects.toThrow();
      await expect(storage.delete('listings/missing.png')).resolves.toBeUndefined();
    });

    it('rejects path traversal keys', async () => {
      await expect(
        storage.upload({ key: '../../etc/passwd', buffer: Buffer.from('bad') })
      ).rejects.toThrow(/Invalid storage key/i);
    });
  });

  describe('createStorageService', () => {
    it('returns LocalStorageService when STORAGE_PROVIDER is local', () => {
      const service = createStorageService({ ...baseConfig, STORAGE_PROVIDER: 'local' });
      expect(service).toBeInstanceOf(LocalStorageService);
    });

    it('returns S3StorageService when STORAGE_PROVIDER is s3', async () => {
      const service = createStorageService({ ...baseConfig, STORAGE_PROVIDER: 's3' });
      expect(service).toBeInstanceOf(S3StorageService);

      expect(service.getPublicUrl('https://external.example.com/a.png')).toBe(
        'https://external.example.com/a.png'
      );
      expect(service.getPublicUrl('listings/a.png')).toBe(
        'http://localhost:9000/parkshare-public/listings/a.png'
      );

      const target = await service.getUploadTarget({
        key: 'listings/a.png',
        contentType: 'image/png',
      });
      expect(target.mode).toBe('presigned');
      expect(target.key).toBe('listings/a.png');
      expect(target.publicUrl).toBe('http://localhost:9000/parkshare-public/listings/a.png');
      expect(target.uploadUrl).toContain('X-Amz-Signature=');
    });

    it('returns CloudinaryStorageService when STORAGE_PROVIDER is cloudinary and validates config', async () => {
      const unconfigured = createStorageService({
        ...baseConfig,
        STORAGE_PROVIDER: 'cloudinary',
      });
      expect(unconfigured).toBeInstanceOf(CloudinaryStorageService);

      await expect(
        unconfigured.getUploadTarget({ key: 'listings/a.png', contentType: 'image/png' })
      ).rejects.toThrow(/CLOUDINARY_CLOUD_NAME/i);

      const configured = createStorageService({
        ...baseConfig,
        STORAGE_PROVIDER: 'cloudinary',
        CLOUDINARY_CLOUD_NAME: 'demo-cloud',
        CLOUDINARY_UPLOAD_PRESET: 'parkshare_unsigned',
      });

      const target = await configured.getUploadTarget({
        key: 'listings/a.png',
        contentType: 'image/png',
      });
      expect(target).toEqual({
        uploadUrl: 'https://api.cloudinary.com/v1_1/demo-cloud/auto/upload',
        key: 'listings/a.png',
        publicUrl: 'https://res.cloudinary.com/demo-cloud/image/upload/listings/a.png',
        mode: 'presigned',
      });
    });
  });

  describe('serializeJsonSafe', () => {
    it('converts BigInt values recursively to numbers so JSON.stringify succeeds', () => {
      const input = {
        hourlyRatePaise: 4000n,
        nested: [{ totalPaise: 12000n }],
      };

      const serialized = serializeJsonSafe(input);

      expect(serialized).toEqual({
        hourlyRatePaise: 4000,
        nested: [{ totalPaise: 12000 }],
      });
      expect(() => JSON.stringify(serialized)).not.toThrow();
      expect(JSON.parse(JSON.stringify(serialized))).toEqual({
        hourlyRatePaise: 4000,
        nested: [{ totalPaise: 12000 }],
      });
    });

    it('preserves Date instances, nulls, and primitives', () => {
      const now = new Date('2026-01-01T00:00:00.000Z');
      const result = serializeJsonSafe({
        createdAt: now,
        empty: null,
        count: 5n,
        label: 'ok',
        active: true,
      });

      expect(result.createdAt).toBe(now);
      expect(result.empty).toBeNull();
      expect(result.count).toBe(5);
      expect(result.label).toBe('ok');
      expect(result.active).toBe(true);
    });

    it('provides jsonBigIntReplacer for Express json replacer', () => {
      const json = JSON.stringify(
        { hourlyRatePaise: 4000n, nested: [{ totalPaise: 12000n }] },
        jsonBigIntReplacer
      );
      expect(JSON.parse(json)).toEqual({
        hourlyRatePaise: 4000,
        nested: [{ totalPaise: 12000 }],
      });
    });
  });
});
