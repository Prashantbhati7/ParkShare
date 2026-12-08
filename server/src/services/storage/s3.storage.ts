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

export interface S3StorageConfig {
  endpoint?: string;
  publicBucket?: string;
  privateBucket?: string;
  accessKey?: string;
  secretKey?: string;
  region?: string;
  presignExpiresSec?: number;
}

export class S3StorageService implements StorageService {
  private readonly endpoint?: string;
  private readonly publicBucket?: string;
  private readonly accessKey?: string;
  private readonly secretKey?: string;
  private readonly region: string;
  private readonly presignExpiresSec: number;

  constructor(cfg: S3StorageConfig) {
    this.endpoint = cfg.endpoint?.replace(/\/+$/, '');
    this.publicBucket = cfg.publicBucket;
    this.accessKey = cfg.accessKey;
    this.secretKey = cfg.secretKey;
    this.region = cfg.region || 'us-east-1';
    this.presignExpiresSec = cfg.presignExpiresSec ?? 900;
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const key = normalizeStorageKey(input.key);

    if (!input.buffer && input.url) {
      return {
        key,
        url: isExternalUrl(input.url) ? input.url : this.getPublicUrl(key),
      };
    }

    if (!input.buffer) {
      throw new Error('S3StorageService.upload requires either buffer or url');
    }

    const { uploadUrl, publicUrl } = await this.getUploadTarget({
      key,
      contentType: input.contentType || 'application/octet-stream',
    });

    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: input.contentType ? { 'Content-Type': input.contentType } : undefined,
      body: new Uint8Array(input.buffer),
    });

    if (!response.ok) {
      throw new Error(`S3 upload failed with status ${response.status}`);
    }

    return { key, url: publicUrl };
  }

  async getUploadTarget(input: StorageUploadTargetInput): Promise<StorageUploadTargetResult> {
    const { endpoint, bucket, accessKey, secretKey } = this.assertCredentialsConfigured();
    const key = normalizeStorageKey(input.key);
    const uploadUrl = this.createPresignedUrl('PUT', endpoint, bucket, key, accessKey, secretKey);

    return {
      uploadUrl,
      key,
      publicUrl: this.getPublicUrl(key),
      mode: 'presigned',
    };
  }

  getPublicUrl(keyOrUrl: string): string {
    if (isExternalUrl(keyOrUrl)) {
      return keyOrUrl;
    }

    const { endpoint, bucket } = this.assertBucketConfigured();
    return `${endpoint}/${bucket}/${normalizeStorageKey(keyOrUrl)}`;
  }

  async delete(keyOrUrl: string): Promise<void> {
    const { endpoint, bucket, accessKey, secretKey } = this.assertCredentialsConfigured();
    const prefix = `${endpoint}/${bucket}/`;

    let key: string;
    if (isExternalUrl(keyOrUrl)) {
      if (!keyOrUrl.startsWith(prefix)) {
        return;
      }
      key = normalizeStorageKey(keyOrUrl.slice(prefix.length));
    } else {
      key = normalizeStorageKey(keyOrUrl);
    }

    const deleteUrl = this.createPresignedUrl('DELETE', endpoint, bucket, key, accessKey, secretKey);
    const response = await fetch(deleteUrl, { method: 'DELETE' });

    if (!response.ok && response.status !== 404) {
      throw new Error(`S3 delete failed with status ${response.status}`);
    }
  }

  private assertBucketConfigured(): { endpoint: string; bucket: string } {
    if (!this.endpoint || !this.publicBucket) {
      throw new Error(
        'S3 storage is not configured: S3_ENDPOINT and S3_BUCKET_PUBLIC are required'
      );
    }
    return { endpoint: this.endpoint, bucket: this.publicBucket };
  }

  private assertCredentialsConfigured(): {
    endpoint: string;
    bucket: string;
    accessKey: string;
    secretKey: string;
  } {
    const { endpoint, bucket } = this.assertBucketConfigured();
    if (!this.accessKey || !this.secretKey) {
      throw new Error(
        'S3 storage is not configured: S3_ACCESS_KEY and S3_SECRET_KEY are required'
      );
    }
    return { endpoint, bucket, accessKey: this.accessKey, secretKey: this.secretKey };
  }

  // Generates SigV4 presigned PUT/DELETE URLs without requiring extra AWS SDK deps
  private createPresignedUrl(
    method: 'PUT' | 'DELETE',
    endpoint: string,
    bucket: string,
    key: string,
    accessKey: string,
    secretKey: string
  ): string {
    const parsedEndpoint = new URL(endpoint);
    const basePath = parsedEndpoint.pathname.replace(/\/+$/, '');
    const encodedKey = key
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    const canonicalUri = `${basePath}/${encodeURIComponent(bucket)}/${encodedKey}`;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;

    const queryParams = new URLSearchParams({
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${accessKey}/${credentialScope}`,
      'X-Amz-Date': amzDate,
      'X-Amz-Expires': String(this.presignExpiresSec),
      'X-Amz-SignedHeaders': 'host',
    });
    queryParams.sort();

    const canonicalQuery = queryParams.toString();
    const canonicalHeaders = `host:${parsedEndpoint.host}\n`;
    const canonicalRequest = [
      method,
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = hmacSha256Hex(kSigning, stringToSign);

    return `${parsedEndpoint.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function hmacSha256Hex(key: Buffer, data: string): string {
  return crypto.createHmac('sha256', key).update(data).digest('hex');
}
