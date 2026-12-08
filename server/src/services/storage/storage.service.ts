export interface StorageUploadInput {
  key: string;
  buffer?: Buffer;
  url?: string;
  contentType?: string;
}

export interface StorageUploadResult {
  key: string;
  url: string;
}

export interface StorageUploadTargetInput {
  key: string;
  contentType: string;
}

export interface StorageUploadTargetResult {
  uploadUrl: string;
  key: string;
  publicUrl: string;
  mode: 'direct' | 'presigned';
}

export interface StorageService {
  upload(input: StorageUploadInput): Promise<StorageUploadResult>;
  getUploadTarget(input: StorageUploadTargetInput): Promise<StorageUploadTargetResult>;
  getPublicUrl(keyOrUrl: string): string;
  delete(keyOrUrl: string): Promise<void>;
}

export function isExternalUrl(value: string): boolean {
  return /^https?:\/\//i.test(value) || value.startsWith('data:');
}

/**
 * Normalize and validate a storage object key to prevent path traversal.
 */
export function normalizeStorageKey(key: string): string {
  const normalized = key.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) {
    throw new Error('Invalid storage key: key cannot be empty');
  }
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    throw new Error(`Invalid storage key: "${key}"`);
  }
  return normalized;
}
