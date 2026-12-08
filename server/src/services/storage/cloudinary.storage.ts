import crypto from 'node:crypto';
import {
  isExternalUrl,
  normalizeStorageKey,
  StorageService,
  StorageUploadInput,
  StorageUploadResult,
  StorageUploadTargetInput,
  StorageUploadTargetResult,
} from './storage.service';

export interface CloudinaryStorageConfig {
  cloudName?: string;
  uploadPreset?: string;
  apiKey?: string;
  apiSecret?: string;
}

export class CloudinaryStorageService implements StorageService {
  private readonly cloudName?: string;
  private readonly uploadPreset?: string;
  private readonly apiKey?: string;
  private readonly apiSecret?: string;

  constructor(cfg: CloudinaryStorageConfig) {
    this.cloudName = cfg.cloudName;
    this.uploadPreset = cfg.uploadPreset;
    this.apiKey = cfg.apiKey;
    this.apiSecret = cfg.apiSecret;
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const { cloudName, uploadPreset } = this.assertUploadConfigured();
    const key = normalizeStorageKey(input.key);

    if (!input.buffer && !input.url) {
      throw new Error('CloudinaryStorageService.upload requires either buffer or url');
    }

    const formData = new FormData();
    formData.append('upload_preset', uploadPreset);
    formData.append('public_id', key);

    if (input.buffer) {
      const mimeType = input.contentType || 'application/octet-stream';
      formData.append('file', new Blob([new Uint8Array(input.buffer)], { type: mimeType }), key);
    } else if (input.url) {
      formData.append('file', input.url);
    }

    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Cloudinary upload failed with status ${response.status}`);
    }

    const payload = (await response.json()) as { public_id?: string; secure_url?: string };
    const resultKey = payload.public_id || key;
    return {
      key: resultKey,
      url: payload.secure_url || this.getPublicUrl(resultKey),
    };
  }

  async getUploadTarget(input: StorageUploadTargetInput): Promise<StorageUploadTargetResult> {
    const { cloudName } = this.assertUploadConfigured();
    const key = normalizeStorageKey(input.key);

    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`,
      key,
      publicUrl: this.getPublicUrl(key),
      mode: 'presigned',
    };
  }

  getPublicUrl(keyOrUrl: string): string {
    if (isExternalUrl(keyOrUrl)) {
      return keyOrUrl;
    }

    const cloudName = this.assertCloudNameConfigured();
    return `https://res.cloudinary.com/${cloudName}/image/upload/${normalizeStorageKey(keyOrUrl)}`;
  }

  async delete(keyOrUrl: string): Promise<void> {
    const cloudName = this.assertCloudNameConfigured();
    if (!this.apiKey || !this.apiSecret) {
      throw new Error(
        'Cloudinary delete requires CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET'
      );
    }

    const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/`;
    if (isExternalUrl(keyOrUrl) && !keyOrUrl.startsWith(prefix)) {
      return;
    }

    const rawKey = keyOrUrl.startsWith(prefix) ? keyOrUrl.slice(prefix.length) : keyOrUrl;
    const publicId = normalizeStorageKey(rawKey);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = crypto
      .createHash('sha1')
      .update(`public_id=${publicId}&timestamp=${timestamp}${this.apiSecret}`)
      .digest('hex');

    const formData = new FormData();
    formData.append('public_id', publicId);
    formData.append('timestamp', String(timestamp));
    formData.append('api_key', this.apiKey);
    formData.append('signature', signature);

    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Cloudinary delete failed with status ${response.status}`);
    }
  }

  private assertCloudNameConfigured(): string {
    if (!this.cloudName) {
      throw new Error('Cloudinary storage is not configured: CLOUDINARY_CLOUD_NAME is required');
    }
    return this.cloudName;
  }

  private assertUploadConfigured(): { cloudName: string; uploadPreset: string } {
    const cloudName = this.assertCloudNameConfigured();
    if (!this.uploadPreset) {
      throw new Error(
        'Cloudinary storage is not configured: CLOUDINARY_UPLOAD_PRESET is required'
      );
    }
    return { cloudName, uploadPreset: this.uploadPreset };
  }
}
