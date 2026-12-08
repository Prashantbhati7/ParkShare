import { Container } from '../config/container';
import { DomainError, ERROR_CODES } from '../utils/errors';
import { addMinutes, addHours, addDays } from '../utils/clock';
import { generateId } from '../utils/ids';
import { hashOtp, verifyOtp as verifyOtpHash, hashToken, verifyToken } from '../utils/crypto';
import { sendOtp, sendEmail } from '../utils/notifications';
import { createAccessToken } from '../utils/jwt';

export interface IdentityFacade {
  requestOtp(input: { phone: string; deviceId?: string }): Promise<{ devOtp?: string }>;
  verifyOtp(input: { phone: string; code: string; deviceId: string; deviceName?: string }): Promise<AuthResult>;
  refreshTokens(input: { refreshToken: string }): Promise<AuthResult>;
  revokeSession(input: { sessionId: string; userId: string }): Promise<void>;
  revokeAllSessions(input: { userId: string }): Promise<void>;
  startEmailVerification(input: { userId: string }): Promise<void>;
  confirmEmailVerification(input: { userId: string; token: string }): Promise<void>;
  startOAuth(input: { provider: 'google' | 'apple'; idToken: string; deviceId: string }): Promise<AuthResult>;
  startAccountRecovery(input: { phone: string; email: string }): Promise<void>;
  confirmAccountRecovery(input: { phone: string; code: string; newPhone?: string }): Promise<AuthResult>;

  getUserProfile(input: { userId: string }): Promise<UserProfile | null>;
  updateUserProfile(input: { userId: string; fullName?: string; email?: string }): Promise<UserProfile>;
  getUserSessions(input: { userId: string; currentSessionId?: string }): Promise<UserSession[]>;
  getCapabilities(input: { userId: string }): Promise<UserCapabilities>;

  createVehicle(input: {
    userId: string;
    registrationNo: string;
    class: 'TWO_WHEELER' | 'HATCHBACK' | 'SEDAN' | 'SUV' | 'LARGE';
    heightCm?: number;
    widthCm?: number;
    lengthCm?: number;
  }): Promise<Vehicle>;
  getVehicles(input: { userId: string }): Promise<Vehicle[]>;
  updateVehicle(input: {
    userId: string;
    vehicleId: string;
    class?: 'TWO_WHEELER' | 'HATCHBACK' | 'SEDAN' | 'SUV' | 'LARGE';
    heightCm?: number;
    widthCm?: number;
    lengthCm?: number;
  }): Promise<Vehicle>;
  deleteVehicle(input: { userId: string; vehicleId: string }): Promise<void>;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: UserProfile;
}

export interface UserProfile {
  id: string;
  phoneE164: string | null;
  email: string | null;
  fullName: string | null;
  phoneVerifiedAt: Date | null;
  emailVerifiedAt: Date | null;
  kycStatus: string;
  status: string;
  createdAt: Date;
}

export interface UserSession {
  id: string;
  familyId?: string;
  isCurrent?: boolean;
  deviceId: string | null;
  deviceName: string | null;
  ip: string | null;
  userAgent: string | null;
  expiresAt: Date;
  createdAt: Date;
  revokedAt: Date | null;
}

export interface UserCapabilities {
  canBook: boolean;
  canList: boolean;
  isAdmin?: boolean;
  capabilities?: string[];
  maxBookingValuePaise: number;
  maxActiveBookings: number;
  missingVerifications: string[];
  verificationFlags?: {
    phoneVerified: boolean;
    emailVerified: boolean;
    vehicleAdded: boolean;
    kycVerified: boolean;
    payoutVerified: boolean;
  };
}

export interface Vehicle {
  id: string;
  ownerId?: string;
  registrationNo: string;
  class: string;
  heightCm: number | null;
  widthCm: number | null;
  lengthCm: number | null;
  verifiedAt: Date | null;
  deletedAt: Date | null;
}

export function createIdentityFacade(container: Container): IdentityFacade {
  const getUseCases = () => {
    return new IdentityUseCases(container);
  };

  return {
    async requestOtp(input) {
      return getUseCases().requestOtp(input);
    },
    async verifyOtp(input) {
      return getUseCases().verifyOtp(input);
    },
    async refreshTokens(input) {
      return getUseCases().refreshTokens(input);
    },
    async revokeSession(input) {
      return getUseCases().revokeSession(input);
    },
    async revokeAllSessions(input) {
      return getUseCases().revokeAllSessions(input);
    },
    async startEmailVerification(input) {
      return getUseCases().startEmailVerification(input);
    },
    async confirmEmailVerification(input) {
      return getUseCases().confirmEmailVerification(input);
    },
    async startOAuth(input) {
      return getUseCases().startOAuth(input);
    },
    async startAccountRecovery(input) {
      return getUseCases().startAccountRecovery(input);
    },
    async confirmAccountRecovery(input) {
      return getUseCases().confirmAccountRecovery(input);
    },

    async getUserProfile(input) {
      return getUseCases().getUserProfile(input);
    },
    async updateUserProfile(input) {
      return getUseCases().updateUserProfile(input);
    },
    async getUserSessions(input) {
      return getUseCases().getUserSessions(input);
    },
    async getCapabilities(input) {
      return getUseCases().getCapabilities(input);
    },

    async createVehicle(input) {
      const { userId, registrationNo, class: vehicleClass, heightCm, widthCm, lengthCm } = input;
      const normalizedReg = registrationNo.trim().toUpperCase();
      const verifiedAt = container.config.ALLOW_DEMO_VERIFICATION ? container.clock.now() : null;

      const existing = await container.prisma.vehicle.findFirst({
        where: { ownerId: userId, registrationNo: normalizedReg },
      });

      if (existing) {
        if (!existing.deletedAt) {
          throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Vehicle with this registration number already exists');
        }
        return container.prisma.vehicle.update({
          where: { id: existing.id },
          data: {
            class: vehicleClass,
            heightCm: heightCm ?? null,
            widthCm: widthCm ?? null,
            lengthCm: lengthCm ?? null,
            deletedAt: null,
            verifiedAt: existing.verifiedAt ?? verifiedAt,
          },
        });
      }

      return container.prisma.vehicle.create({
        data: {
          ownerId: userId,
          registrationNo: normalizedReg,
          class: vehicleClass,
          heightCm: heightCm ?? null,
          widthCm: widthCm ?? null,
          lengthCm: lengthCm ?? null,
          verifiedAt,
        },
      });
    },

    async getVehicles(input) {
      return container.prisma.vehicle.findMany({
        where: { ownerId: input.userId, deletedAt: null },
        orderBy: { registrationNo: 'asc' },
      });
    },

    async updateVehicle(input) {
      const { userId, vehicleId, ...data } = input;
      const vehicle = await container.prisma.vehicle.findFirst({
        where: { id: vehicleId, ownerId: userId, deletedAt: null },
      });
      if (!vehicle) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Vehicle not found');

      return container.prisma.vehicle.update({
        where: { id: vehicleId },
        data,
      });
    },

    async deleteVehicle(input) {
      const { userId, vehicleId } = input;
      const vehicle = await container.prisma.vehicle.findFirst({
        where: { id: vehicleId, ownerId: userId, deletedAt: null },
      });
      if (!vehicle) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Vehicle not found');

      await container.prisma.vehicle.update({
        where: { id: vehicleId },
        data: { deletedAt: container.clock.now() },
      });
    },
  };
}

export class IdentityUseCases {
  constructor(private container: Container) {}

  private get prisma() { return this.container.prisma; }
  private get redis() { return this.container.redis; }
  private get clock() { return this.container.clock; }
  private get config() { return this.container.config; }
  private get logger() { return this.container.logger; }

  async requestOtp(input: { phone: string; deviceId?: string }): Promise<{ devOtp?: string }> {
    const { phone, deviceId } = input;

    const rateLimitKey = `otp:rate:${phone}`;
    const ip = deviceId ? `otp:ip:${deviceId}` : null;

    const [phoneCount, ipCount] = await Promise.all([
      this.redis.incr(rateLimitKey),
      ip ? this.redis.incr(ip) : Promise.resolve(0),
    ]);

    if (phoneCount === 1) await this.redis.expire(rateLimitKey, 3600);
    if (ip && ipCount === 1) await this.redis.expire(ip, 3600);

    if (phoneCount > 3) throw new DomainError(ERROR_CODES.RATE_LIMITED, 'Too many OTP requests for this phone');
    if (ipCount > 10) throw new DomainError(ERROR_CODES.RATE_LIMITED, 'Too many OTP requests from this device');

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const codeHash = await hashOtp(code, this.config.OTP_HMAC_SECRET);

    await this.prisma.otpChallenge.create({
      data: {
        target: phone,
        channel: 'sms',
        codeHash,
        expiresAt: addMinutes(this.clock.now(), 5),
      },
    });

    sendOtp(phone, code, this.container).catch(err =>
      this.logger.error({ err, phone }, 'Failed to send OTP')
    );

    return this.config.EXPOSE_DEV_OTP ? { devOtp: code } : {};
  }

  async verifyOtp(input: { phone: string; code: string; deviceId: string; deviceName?: string }): Promise<AuthResult> {
    const { phone, code, deviceId, deviceName } = input;

    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        target: phone,
        channel: 'sms',
        consumedAt: null,
        expiresAt: { gt: this.clock.now() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Invalid or expired OTP');

    const valid = await verifyOtpHash(code, Buffer.from(challenge.codeHash), this.config.OTP_HMAC_SECRET);
    if (!valid) {
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      if (challenge.attempts >= 4) {
        await this.prisma.otpChallenge.update({ where: { id: challenge.id }, data: { consumedAt: this.clock.now() } });
      }
      throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Invalid OTP');
    }

    await this.prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: this.clock.now() },
    });

    let user = await this.prisma.user.findUnique({ where: { phoneE164: phone } });
    if (!user) {
      user = await this.prisma.user.create({
        data: { phoneE164: phone, phoneVerifiedAt: this.clock.now() },
      });
    } else if (!user.phoneVerifiedAt) {
      user = await this.prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: this.clock.now() } });
    }

    const familyId = generateId();
    const refreshToken = generateId();
    const refreshHash = await hashToken(refreshToken, this.config.OTP_HMAC_SECRET);

    await this.prisma.session.create({
      data: {
        userId: user.id,
        familyId,
        refreshHash,
        deviceId,
        deviceName,
        expiresAt: addDays(this.clock.now(), this.config.REFRESH_TTL_DAYS),
      },
    });

    const capabilities = await this.computeCapabilities(user.id, user);

    const accessToken = await createAccessToken({
      sub: user.id,
      sid: familyId,
      aud: capabilities.includes('admin') ? 'admin' : 'app',
      capabilities,
    }, this.config.JWT_PRIVATE_KEY_PATH, this.config.JWT_ACCESS_TTL_SEC);

    return {
      accessToken,
      refreshToken,
      user: await this.mapUserProfile(user),
    };
  }

  async refreshTokens(input: { refreshToken: string }): Promise<AuthResult> {
    const { refreshToken } = input;
    const refreshHash = await hashToken(refreshToken, this.config.OTP_HMAC_SECRET);

    const session = await this.prisma.session.findUnique({ where: { refreshHash } });
    if (!session || session.revokedAt || session.expiresAt < this.clock.now()) {
      throw new DomainError(ERROR_CODES.UNAUTHENTICATED, 'Invalid or expired refresh token');
    }

    const newRefreshToken = generateId();
    const newRefreshHash = await hashToken(newRefreshToken, this.config.OTP_HMAC_SECRET);

    await this.prisma.$transaction([
      this.prisma.session.create({
        data: {
          userId: session.userId,
          familyId: session.familyId,
          refreshHash: newRefreshHash,
          deviceId: session.deviceId,
          deviceName: session.deviceName,
          rotatedAt: this.clock.now(),
          expiresAt: addDays(this.clock.now(), this.config.REFRESH_TTL_DAYS),
        },
      }),
      this.prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: this.clock.now() },
      }),
    ]);

    const user = await this.prisma.user.findUnique({ where: { id: session.userId } });
    if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

    const capabilities = await this.computeCapabilities(user.id, user);

    const accessToken = await createAccessToken({
      sub: user.id,
      sid: session.familyId,
      aud: capabilities.includes('admin') ? 'admin' : 'app',
      capabilities,
    }, this.config.JWT_PRIVATE_KEY_PATH, this.config.JWT_ACCESS_TTL_SEC);

    return {
      accessToken,
      refreshToken: newRefreshToken,
      user: await this.mapUserProfile(user),
    };
  }

  async revokeSession(input: { sessionId: string; userId: string }): Promise<void> {
    let session = await this.prisma.session.findUnique({ where: { id: input.sessionId } });
    if (!session && typeof this.prisma.session.findFirst === 'function') {
      session = await this.prisma.session.findFirst({
        where: { familyId: input.sessionId, userId: input.userId, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      });
    }
    if (!session || session.userId !== input.userId) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, 'Session not found');
    }

    await this.prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: this.clock.now() },
    });

    if (session.familyId && typeof this.redis?.set === 'function') {
      const ttlSec = Math.max(60, Number(this.config?.JWT_ACCESS_TTL_SEC ?? 900));
      await this.redis
        .set(`revoked:session:family:${session.familyId}`, '1', 'EX', ttlSec)
        .catch(() => {});
    }
  }

  async revokeAllSessions(input: { userId: string }): Promise<void> {
    const activeSessions =
      typeof this.prisma.session.findMany === 'function'
        ? await this.prisma.session.findMany({
            where: { userId: input.userId, revokedAt: null },
            select: { familyId: true },
          })
        : [];

    await this.prisma.session.updateMany({
      where: { userId: input.userId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });

    if (typeof this.redis?.set === 'function' && activeSessions.length > 0) {
      const ttlSec = Math.max(60, Number(this.config?.JWT_ACCESS_TTL_SEC ?? 900));
      const familyIds = Array.from(new Set(activeSessions.map((s: any) => s.familyId).filter(Boolean)));
      await Promise.all(
        familyIds.map((famId) =>
          this.redis.set(`revoked:session:family:${famId}`, '1', 'EX', ttlSec).catch(() => {})
        )
      );
    }
  }

  async startEmailVerification(input: { userId: string }): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
    if (!user || !user.email) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User or email not found');
    if (user.emailVerifiedAt) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Email already verified');

    const token = generateId();
    const tokenHash = await hashToken(token, this.config.OTP_HMAC_SECRET);

    await this.prisma.otpChallenge.create({
      data: {
        target: user.email,
        channel: 'email',
        codeHash: tokenHash,
        expiresAt: addHours(this.clock.now(), 24),
      },
    });

    const verifyUrl = `${process.env['APP_URL'] || 'http://localhost:3000'}/verify-email?token=${token}`;
    await sendEmail(
      user.email,
      'Verify your ParkShare email',
      `<p>Click <a href="${verifyUrl}">here</a> to verify your email. Link expires in 24 hours.</p>`,
      this.container
    ).catch(err => this.logger.error({ err, email: user.email }, 'Failed to send verification email'));
  }

  async confirmEmailVerification(input: { userId: string; token: string }): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
    if (!user || !user.email) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        target: user.email,
        channel: 'email',
        consumedAt: null,
        expiresAt: { gt: this.clock.now() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Invalid or expired token');

    const valid = await verifyToken(input.token, Buffer.from(challenge.codeHash), this.config.OTP_HMAC_SECRET);
    if (!valid) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Invalid token');

    await this.prisma.$transaction([
      this.prisma.otpChallenge.update({ where: { id: challenge.id }, data: { consumedAt: this.clock.now() } }),
      this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: this.clock.now() } }),
    ]);
  }

  async startOAuth(input: { provider: 'google' | 'apple'; idToken: string; deviceId: string }): Promise<AuthResult> {
    const { provider, idToken, deviceId } = input;

    let email: string;
    let subject: string;
    let name: string | null = null;

    if (provider === 'google') {
      if (!this.config.GOOGLE_CLIENT_ID) {
        throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Google Sign-In is not configured');
      }
      const { verifyGoogleIdToken } = await import('../utils/oauth');
      let payload;
      try {
        payload = await verifyGoogleIdToken(idToken, this.config.GOOGLE_CLIENT_ID);
      } catch {
        throw new DomainError(ERROR_CODES.UNAUTHENTICATED, 'Invalid or expired Google ID token');
      }
      if (payload.email_verified === false) {
        throw new DomainError(ERROR_CODES.UNAUTHENTICATED, 'Google account email is not verified');
      }
      email = payload.email;
      subject = payload.sub;
      name = payload.name ?? null;
    } else {
      if (!this.config.APPLE_CLIENT_ID) {
        throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Apple Sign-In is not configured');
      }
      const { verifyAppleIdToken } = await import('../utils/oauth');
      let payload;
      try {
        payload = await verifyAppleIdToken(idToken, this.config.APPLE_CLIENT_ID);
      } catch {
        throw new DomainError(ERROR_CODES.UNAUTHENTICATED, 'Invalid or expired Apple ID token');
      }
      email = payload.email;
      subject = payload.sub;
    }

    if (!email) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Email not provided by OAuth provider');

    const providerEnum = provider.toUpperCase() as 'GOOGLE' | 'APPLE';

    const authIdentity = await this.prisma.authIdentity.findUnique({
      where: { provider_subject: { provider: providerEnum, subject } },
    });

    let user: any;
    if (authIdentity) {
      user = await this.prisma.user.findUnique({ where: { id: authIdentity.userId } });
      if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'Linked user not found');
    } else {
      user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
      if (!user) {
        user = await this.prisma.user.create({
          data: {
            email: email.toLowerCase(),
            fullName: name,
            emailVerifiedAt: this.clock.now(),
          },
        });
      } else if (!user.emailVerifiedAt) {
        user = await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: this.clock.now() } });
      }

      await this.prisma.authIdentity.create({
        data: {
          userId: user.id,
          provider: providerEnum,
          subject,
        },
      });
    }

    const familyId = generateId();
    const refreshToken = generateId();
    const refreshHash = await hashToken(refreshToken, this.config.OTP_HMAC_SECRET);

    await this.prisma.session.create({
      data: {
        userId: user.id,
        familyId,
        refreshHash,
        deviceId,
        expiresAt: addDays(this.clock.now(), this.config.REFRESH_TTL_DAYS),
      },
    });

    const capabilities = await this.computeCapabilities(user.id, user);

    const accessToken = await createAccessToken({
      sub: user.id,
      sid: familyId,
      aud: capabilities.includes('admin') ? 'admin' : 'app',
      capabilities,
    }, this.config.JWT_PRIVATE_KEY_PATH, this.config.JWT_ACCESS_TTL_SEC);

    return {
      accessToken,
      refreshToken,
      user: await this.mapUserProfile(user),
    };
  }

  async startAccountRecovery(input: { phone: string; email: string }): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { phoneE164: input.phone, email: input.email.toLowerCase() },
    });
    if (!user) {
      // Don't reveal if account exists
      return;
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const codeHash = await hashOtp(code, this.config.OTP_HMAC_SECRET);

    await this.prisma.otpChallenge.create({
      data: {
        target: input.phone,
        channel: 'sms_recovery',
        codeHash,
        expiresAt: addMinutes(this.clock.now(), 10),
      },
    });

    await sendOtp(input.phone, `Recovery code: ${code}`, this.container);
  }

  async confirmAccountRecovery(input: { phone: string; code: string; newPhone?: string }): Promise<AuthResult> {
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        target: input.phone,
        channel: 'sms_recovery',
        consumedAt: null,
        expiresAt: { gt: this.clock.now() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Invalid or expired recovery code');

    const valid = await verifyOtpHash(input.code, Buffer.from(challenge.codeHash), this.config.OTP_HMAC_SECRET);
    if (!valid) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Invalid recovery code');

    await this.prisma.otpChallenge.update({ where: { id: challenge.id }, data: { consumedAt: this.clock.now() } });

    let user = await this.prisma.user.findUnique({ where: { phoneE164: input.phone } });
    if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

    if (input.newPhone && input.newPhone !== input.phone) {
      const existing = await this.prisma.user.findUnique({ where: { phoneE164: input.newPhone } });
      if (existing) throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Phone number already in use');
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { phoneE164: input.newPhone, phoneVerifiedAt: this.clock.now() },
      });
    }

    await this.revokeAllSessions({ userId: user.id });

    const familyId = generateId();
    const refreshToken = generateId();
    const refreshHash = await hashToken(refreshToken, this.config.OTP_HMAC_SECRET);

    await this.prisma.session.create({
      data: {
        userId: user.id,
        familyId,
        refreshHash,
        expiresAt: addDays(this.clock.now(), this.config.REFRESH_TTL_DAYS),
      },
    });

    const capabilities = await this.computeCapabilities(user.id, user);

    const accessToken = await createAccessToken({
      sub: user.id,
      sid: familyId,
      aud: capabilities.includes('admin') ? 'admin' : 'app',
      capabilities,
    }, this.config.JWT_PRIVATE_KEY_PATH, this.config.JWT_ACCESS_TTL_SEC);

    return {
      accessToken,
      refreshToken,
      user: await this.mapUserProfile(user),
    };
  }

  async getUserProfile(input: { userId: string }): Promise<UserProfile | null> {
    const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
    return user ? this.mapUserProfile(user) : null;
  }

  async updateUserProfile(input: { userId: string; fullName?: string; email?: string }): Promise<UserProfile> {
    const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
    if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

    const updateData: { fullName?: string; email?: string; emailVerifiedAt?: Date | null } = {};
    if (input.fullName !== undefined) {
      updateData.fullName = input.fullName.trim();
    }
    if (input.email !== undefined) {
      const normalizedEmail = input.email.trim().toLowerCase();
      if (normalizedEmail !== user.email) {
        const existing = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
        if (existing && existing.id !== user.id) {
          throw new DomainError(ERROR_CODES.VALIDATION_FAILED, 'Email already in use');
        }
        updateData.email = normalizedEmail;
        updateData.emailVerifiedAt = null;
      }
    }

    if (Object.keys(updateData).length === 0) {
      return this.mapUserProfile(user);
    }

    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: updateData,
    });
    return this.mapUserProfile(updated);
  }

  async getUserSessions(input: { userId: string; currentSessionId?: string }): Promise<UserSession[]> {
    const sessions = await this.prisma.session.findMany({
      where: { userId: input.userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return sessions.map((s: any) => ({
      id: s.id,
      familyId: s.familyId,
      isCurrent: Boolean(
        input.currentSessionId &&
          (s.familyId === input.currentSessionId || s.id === input.currentSessionId)
      ),
      deviceId: s.deviceId,
      deviceName: s.deviceName,
      ip: s.ip ?? null,
      userAgent: s.userAgent ?? null,
      expiresAt: s.expiresAt,
      createdAt: s.createdAt,
      revokedAt: s.revokedAt,
    }));
  }

  async getCapabilities(input: { userId: string }): Promise<UserCapabilities> {
    const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
    if (!user) throw new DomainError(ERROR_CODES.NOT_FOUND, 'User not found');

    const [hostProfile, vehicle] = await Promise.all([
      this.prisma.hostProfile.findUnique({ where: { userId: user.id } }),
      this.prisma.vehicle.findFirst({ where: { ownerId: user.id, deletedAt: null, verifiedAt: { not: null } } }),
    ]);

    const flags = {
      phoneVerified: Boolean(user.phoneVerifiedAt),
      emailVerified: Boolean(user.emailVerifiedAt),
      vehicleAdded: Boolean(vehicle?.verifiedAt),
      kycVerified: user.kycStatus === 'VERIFIED',
      payoutVerified: hostProfile?.payoutStatus === 'VERIFIED',
    };

    const isAdmin = this.isAdminPhone(user.phoneE164);
    const canBook = flags.phoneVerified && flags.emailVerified && flags.vehicleAdded;
    const canList = flags.kycVerified && flags.payoutVerified;

    const capabilities: string[] = [];
    if (canBook) capabilities.push('booking');
    if (canList) capabilities.push('listing');
    if (flags.kycVerified) capabilities.push('kyc');
    if (isAdmin) capabilities.push('admin');

    const missingVerifications: string[] = [];
    if (!flags.phoneVerified) missingVerifications.push('phone');
    if (!flags.emailVerified) missingVerifications.push('email');
    if (!flags.vehicleAdded) missingVerifications.push('vehicle');
    if (!flags.kycVerified) missingVerifications.push('kyc');
    if (!flags.payoutVerified) missingVerifications.push('payout');

    return {
      canBook,
      canList,
      isAdmin,
      capabilities,
      maxBookingValuePaise: flags.kycVerified ? 10_000_000 : 50_000, // ₹1L vs ₹500
      maxActiveBookings: flags.kycVerified ? 10 : 2,
      missingVerifications,
      verificationFlags: flags,
    };
  }

  private isAdminPhone(phoneE164?: string | null): boolean {
    if (!phoneE164) return false;
    const raw = this.config.ADMIN_PHONES || '';
    const adminPhones = raw.split(',').map((p) => p.trim()).filter(Boolean);
    return adminPhones.includes(phoneE164.trim());
  }

  private async computeCapabilities(userId: string, fallbackUser?: any): Promise<string[]> {
    const user = (await this.prisma.user.findUnique({ where: { id: userId } })) ?? fallbackUser;
    if (!user) return [];

    const [vehicle, hostProfile] = await Promise.all([
      this.prisma.vehicle.findFirst({ where: { ownerId: userId, deletedAt: null, verifiedAt: { not: null } } }),
      this.prisma.hostProfile.findUnique({ where: { userId } }),
    ]);

    const caps: string[] = [];
    if (user.phoneVerifiedAt && user.emailVerifiedAt && vehicle?.verifiedAt) {
      caps.push('booking');
    }
    if (hostProfile?.payoutStatus === 'VERIFIED' && user.kycStatus === 'VERIFIED') {
      caps.push('listing');
    }
    if (user.kycStatus === 'VERIFIED') {
      caps.push('kyc');
    }
    if (this.isAdminPhone(user.phoneE164)) {
      caps.push('admin');
    }

    return caps;
  }

  private async mapUserProfile(user: any): Promise<UserProfile> {
    return {
      id: user.id,
      phoneE164: user.phoneE164 ?? null,
      email: user.email ?? null,
      fullName: user.fullName ?? null,
      phoneVerifiedAt: user.phoneVerifiedAt ?? null,
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      kycStatus: user.kycStatus,
      status: user.status,
      createdAt: user.createdAt,
    };
  }
}
