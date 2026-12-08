import { z } from 'zod';

export const OtpRequestSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{1,14}$/), // E.164
  deviceId: z.string().min(1).max(100).optional(),
});

export type OtpRequest = z.infer<typeof OtpRequestSchema>;

export const OtpVerifySchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{1,14}$/),
  code: z.string().regex(/^\d{6}$/),
  deviceId: z.string().min(1).max(100),
  deviceName: z.string().max(100).optional(),
});

export type OtpVerify = z.infer<typeof OtpVerifySchema>;

export const TokenRefreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export type TokenRefresh = z.infer<typeof TokenRefreshSchema>;

export const OAuthStartSchema = z.object({
  idToken: z.string().min(1),
  deviceId: z.string().min(1).max(100),
});

export type OAuthStart = z.infer<typeof OAuthStartSchema>;

export const EmailVerifyRequestSchema = z.object({
  email: z.string().email(),
});

export type EmailVerifyRequest = z.infer<typeof EmailVerifyRequestSchema>;

export const EmailVerifyConfirmSchema = z.object({
  token: z.string().min(1),
});

export type EmailVerifyConfirm = z.infer<typeof EmailVerifyConfirmSchema>;

export const RecoveryStartSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{1,14}$/),
  email: z.string().email(),
});

export type RecoveryStart = z.infer<typeof RecoveryStartSchema>;

export const RecoveryConfirmSchema = z.object({
  phone: z.string().regex(/^\+[1-9]\d{1,14}$/),
  code: z.string().regex(/^\d{6}$/),
  newPhone: z.string().regex(/^\+[1-9]\d{1,14}$/).optional(),
});

export type RecoveryConfirm = z.infer<typeof RecoveryConfirmSchema>;

export const AuthResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  user: z.object({
    id: z.string().uuid(),
    phoneE164: z.string().nullable(),
    email: z.string().nullable(),
    fullName: z.string().nullable(),
    phoneVerifiedAt: z.string().datetime().nullable(),
    emailVerifiedAt: z.string().datetime().nullable(),
    kycStatus: z.enum(['NONE', 'PENDING', 'VERIFIED', 'REJECTED']),
    status: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']),
    createdAt: z.string().datetime(),
  }),
});

export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  phoneE164: z.string().nullable(),
  email: z.string().nullable(),
  fullName: z.string().nullable(),
  phoneVerifiedAt: z.string().datetime().nullable(),
  emailVerifiedAt: z.string().datetime().nullable(),
  kycStatus: z.enum(['NONE', 'PENDING', 'VERIFIED', 'REJECTED']),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']),
  createdAt: z.string().datetime(),
});

export type UserProfile = z.infer<typeof UserProfileSchema>;

export const UserSessionSchema = z.object({
  id: z.string().uuid(),
  deviceId: z.string().nullable(),
  deviceName: z.string().nullable(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  revokedAt: z.string().datetime().nullable(),
});

export type UserSession = z.infer<typeof UserSessionSchema>;

export const UserCapabilitiesSchema = z.object({
  canBook: z.boolean(),
  canList: z.boolean(),
  maxBookingValuePaise: z.number().int().nonnegative(),
  maxActiveBookings: z.number().int().positive(),
  missingVerifications: z.array(z.string()),
});

export type UserCapabilities = z.infer<typeof UserCapabilitiesSchema>;

export const VehicleSchema = z.object({
  id: z.string().uuid(),
  registrationNo: z.string(),
  class: z.enum(['TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'LARGE']),
  heightCm: z.number().int().positive().nullable(),
  widthCm: z.number().int().positive().nullable(),
  lengthCm: z.number().int().positive().nullable(),
  verifiedAt: z.string().datetime().nullable(),
  deletedAt: z.string().datetime().nullable(),
});

export type Vehicle = z.infer<typeof VehicleSchema>;

export const CreateVehicleSchema = z.object({
  registrationNo: z.string().min(1).max(20).toUpperCase(),
  class: z.enum(['TWO_WHEELER', 'HATCHBACK', 'SEDAN', 'SUV', 'LARGE']),
  heightCm: z.number().int().positive().max(300).optional(),
  widthCm: z.number().int().positive().max(300).optional(),
  lengthCm: z.number().int().positive().max(600).optional(),
});

export type CreateVehicle = z.infer<typeof CreateVehicleSchema>;

export const RegisterDeviceSchema = z.object({
  token: z.string().min(1),
  platform: z.enum(['ios', 'android', 'web']),
});

export type RegisterDevice = z.infer<typeof RegisterDeviceSchema>;