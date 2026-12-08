import fs from 'node:fs/promises';
import path from 'node:path';
import {
  isExternalUrl,
  normalizeStorageKey,
  StorageService,
  StorageUploadInput,
  StorageUploadResult,
  StorageUploadTargetInput,
  StorageUploadTargetResult,
} from './storage.service';

export const DEFAULT_LOCAL_UPLOAD_DIR = process.env['LOCAL_UPLOAD_DIR']?.trim()
  ? path.resolve(process.env['LOCAL_UPLOAD_DIR'].trim())
  : path.resolve(__dirname, '../../../uploads');

/**
 * Local filesystem-backed StorageService for development and single-node deployments.
 */
export class LocalStorageService implements StorageService {
  private readonly baseDir: string;
  private readonly publicBaseUrl: string;

  constructor(baseDir = DEFAULT_LOCAL_UPLOAD_DIR, publicBaseUrl = '/uploads') {
    this.baseDir = path.resolve(baseDir);
    this.publicBaseUrl = publicBaseUrl.replace(/\/+$/, '') || '/uploads';
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const key = normalizeStorageKey(input.key);

    if (input.buffer) {
      const targetPath = this.resolveSafePath(key);
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, input.buffer);
      return { key, url: this.getPublicUrl(key) };
    }

    if (input.url) {
      return {
        key,
        url: isExternalUrl(input.url) ? input.url : this.getPublicUrl(key),
      };
    }

    throw new Error('LocalStorageService.upload requires either buffer or url');
  }

  async getUploadTarget(input: StorageUploadTargetInput): Promise<StorageUploadTargetResult> {
    const key = normalizeStorageKey(input.key);
    const publicUrl = this.getPublicUrl(key);
    return {
      uploadUrl: publicUrl,
      key,
      publicUrl,
      mode: 'direct',
    };
  }

  getPublicUrl(keyOrUrl: string): string {
    if (isExternalUrl(keyOrUrl)) {
      return keyOrUrl;
    }

    const prefix = `${this.publicBaseUrl}/`;
    if (keyOrUrl.startsWith(prefix)) {
      const clean = normalizeStorageKey(keyOrUrl.slice(prefix.length));
      return `${prefix}${clean}`;
    }

    return `${prefix}${normalizeStorageKey(keyOrUrl)}`;
  }

  async delete(keyOrUrl: string): Promise<void> {
    if (isExternalUrl(keyOrUrl)) {
      return;
    }

    const prefix = `${this.publicBaseUrl}/`;
    const rawKey = keyOrUrl.startsWith(prefix) ? keyOrUrl.slice(prefix.length) : keyOrUrl;
    const key = normalizeStorageKey(rawKey);
    const targetPath = this.resolveSafePath(key);

    await fs.unlink(targetPath).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'ENOENT') {
        throw err;
      }
    });
  }

  private resolveSafePath(key: string): string {
    const targetPath = path.resolve(this.baseDir, key);
    if (!targetPath.startsWith(`${this.baseDir}${path.sep}`)) {
      throw new Error(`Invalid storage key: "${key}" escapes upload directory`);
    }
    return targetPath;
  }
}
