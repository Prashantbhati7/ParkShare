import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const normalizedLine = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIdx = normalizedLine.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }

    const key = normalizedLine.slice(0, eqIdx).trim();
    if (!key) {
      continue;
    }

    let rawValue = normalizedLine.slice(eqIdx + 1).trim();
    if (
      (rawValue.startsWith('"') && rawValue.endsWith('"') && rawValue.length >= 2) ||
      (rawValue.startsWith("'") && rawValue.endsWith("'") && rawValue.length >= 2)
    ) {
      const quote = rawValue[0];
      rawValue = rawValue.slice(1, -1);
      if (quote === '"') {
        rawValue = rawValue.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\"/g, '"');
      }
    } else {
      const commentIdx = rawValue.search(/\s+#/);
      if (commentIdx !== -1) {
        rawValue = rawValue.slice(0, commentIdx).trim();
      }
    }

    result[key] = rawValue;
  }

  return result;
}

export function loadEnvFile(envPath: string, options: { override?: boolean } = {}): boolean {
  if (!fs.existsSync(envPath)) {
    return false;
  }

  const parsed = parseEnvContent(fs.readFileSync(envPath, 'utf-8'));
  const override = options.override ?? false;

  for (const [key, value] of Object.entries(parsed)) {
    if (override || process.env[key] === undefined) {
      process.env[key] = value;
    }
  }

  return true;
}

function loadDefaultEnvFiles(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../.env'),
    path.resolve(__dirname, '../../../.env'),
  ];

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) {
      continue;
    }
    seen.add(candidate);
    if (loadEnvFile(candidate, { override: false })) {
      break;
    }
  }
}

loadDefaultEnvFiles();

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());
const optionalStringWithDefault = (defaultValue: string) =>
  z.preprocess(emptyToUndefined, z.string().optional()).transform((v) => v ?? defaultValue);

const booleanEnv = (defaultValue: boolean) =>
  z.preprocess((val) => {
    if (val === undefined || val === '') return defaultValue;
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') {
      const normalized = val.trim().toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
      if (['false', '0', 'no', 'off'].includes(normalized)) return false;
    }
    return val;
  }, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error']).default('info'),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  JWT_PRIVATE_KEY_PATH: z.string(),
  JWT_PUBLIC_KEY_PATH: z.string(),
  JWT_ACCESS_TTL_SEC: z.coerce.number().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().default(30),
  OTP_HMAC_SECRET: z.string().min(32),

  HOLD_MINUTES: z.coerce.number().default(10),

  RAZORPAY_KEY_ID: z.string(),
  RAZORPAY_KEY_SECRET: z.string(),
  RAZORPAY_WEBHOOK_SECRET: z.string(),
  RAZORPAY_ROUTE_ACCOUNT_ID: optionalString,

  GOOGLE_MAPS_API_KEY: optionalString,
  GOOGLE_CLIENT_ID: optionalStringWithDefault(''),
  APPLE_CLIENT_ID: optionalStringWithDefault(''),

  S3_ENDPOINT: optionalUrl,
  S3_BUCKET_PUBLIC: optionalString,
  S3_BUCKET_PRIVATE: optionalString,
  S3_ACCESS_KEY: optionalString,
  S3_SECRET_KEY: optionalString,
  S3_REGION: z.string().default('us-east-1'),

  STORAGE_PROVIDER: z.enum(['local', 's3', 'cloudinary']).default('local'),
  CLOUDINARY_CLOUD_NAME: optionalString,
  CLOUDINARY_UPLOAD_PRESET: optionalString,
  CLOUDINARY_API_KEY: optionalString,
  CLOUDINARY_API_SECRET: optionalString,

  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3001,http://localhost:8081,http://localhost:19006,http://localhost:5173'),
  EXPOSE_DEV_OTP: booleanEnv(false),
  ALLOW_DEMO_PAYMENTS: booleanEnv(false),
  ALLOW_DEMO_VERIFICATION: booleanEnv(false),
  ADMIN_PHONES: z.string().default(''),
  ENABLE_IN_PROCESS_JOBS: booleanEnv(false),

  SMS_PROVIDER: z.enum(['console', 'msg91', 'twilio']).default('console'),
  EMAIL_SMTP_URL: z.string().url(),
  EXPO_PUSH_ENABLED: booleanEnv(false),
  FCM_CREDENTIALS_PATH: optionalString,
  KYC_PROVIDER: z.enum(['mock', 'digilocker', 'karza']).default('mock'),
  MAPS_PROVIDER: z.enum(['mock', 'osm', 'google']).default('osm'),

  PLATFORM_FEE_PAISE: z.coerce.number().optional(),
  PLATFORM_FEE_GST_RATE: z.coerce.number().optional(),
  HOST_COMMISSION_RATE: z.coerce.number().optional(),
  HOST_GST_APPLICABLE: booleanEnv(false),
  HOST_GST_RATE: z.coerce.number().optional(),

  AWS_SES_CONFIG: optionalString,
  AWS_SES_REGION: optionalString,
  AWS_SES_ACCESS_KEY_ID: optionalString,
  AWS_SES_SECRET_ACCESS_KEY: optionalString,
  AWS_SES_FROM_EMAIL: optionalString,
  AWS_SES_FROM_NAME: optionalString,
  TWILIO_ACCOUNT_SID: optionalString,
  TWILIO_AUTH_TOKEN: optionalString,
  TWILIO_FROM_NUMBER: optionalString,
});

let configCache: z.infer<typeof envSchema> | null = null;

export function getConfig(): z.infer<typeof envSchema> {
  if (!configCache) {
    configCache = envSchema.parse(process.env);
  }
  return configCache;
}

export function resetConfigCache(): void {
  configCache = null;
}

// Lazy proxy so test suites can set env vars before schema validation runs
export const config = new Proxy({} as z.infer<typeof envSchema>, {
  get(_target, prop: string) {
    return getConfig()[prop as keyof z.infer<typeof envSchema>];
  },
  has(_target, prop: string) {
    return prop in getConfig();
  },
  ownKeys() {
    return Object.keys(getConfig());
  },
  getOwnPropertyDescriptor(_target, prop: string) {
    const value = getConfig()[prop as keyof z.infer<typeof envSchema>];
    return { value, enumerable: true, configurable: true };
  },
});

export type Config = z.infer<typeof envSchema>;
