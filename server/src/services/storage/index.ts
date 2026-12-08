import type { Config } from '../../config/env';
import { CloudinaryStorageService } from './cloudinary.storage';
import { DEFAULT_LOCAL_UPLOAD_DIR, LocalStorageService } from './local.storage';
import { S3StorageService } from './s3.storage';
import type { StorageService } from './storage.service';

export * from './storage.service';
export * from './local.storage';
export * from './s3.storage';
export * from './cloudinary.storage';

export function createStorageService(cfg: Config): StorageService {
  switch (cfg.STORAGE_PROVIDER) {
    case 'local':
      return new LocalStorageService(DEFAULT_LOCAL_UPLOAD_DIR);
    case 's3':
      return new S3StorageService({
        endpoint: cfg.S3_ENDPOINT,
        publicBucket: cfg.S3_BUCKET_PUBLIC,
        privateBucket: cfg.S3_BUCKET_PRIVATE,
        accessKey: cfg.S3_ACCESS_KEY,
        secretKey: cfg.S3_SECRET_KEY,
        region: cfg.S3_REGION,
      });
    case 'cloudinary':
      return new CloudinaryStorageService({
        cloudName: cfg.CLOUDINARY_CLOUD_NAME,
        uploadPreset: cfg.CLOUDINARY_UPLOAD_PRESET,
        apiKey: cfg.CLOUDINARY_API_KEY,
        apiSecret: cfg.CLOUDINARY_API_SECRET,
      });
    default:
      throw new Error(`Unsupported STORAGE_PROVIDER: ${String(cfg.STORAGE_PROVIDER)}`);
  }
}
